import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import * as core from '../../core';
import { MAX_SOURCE_BYTES } from '../../core';
import { fileTooLargeReason } from '../../shared/send-result';
import { prepareImageAlbum, READ_CONCURRENCY, ReadLimiter } from '../image-album-send';

const installedStubs: Array<{ mockRestore(): void }> = [];

function stubCoreForAlbum(): void {
	let keySeq = 0;
	installedStubs.push(
		spyOn(core, 'isSourceSafe').mockImplementation(() => true),
		spyOn(core.imageCodec, 'prepareFull').mockImplementation(async () => ({
			data: new Uint8Array(8),
			width: 1,
			height: 1,
		})),
		spyOn(core.imageCodec, 'makeThumbnail').mockImplementation(async () => ({ data: new Uint8Array(8) })),
		spyOn(core, 'sealRaw').mockImplementation(async () => new Uint8Array(8)),
		spyOn(core, 'uploadBlob').mockImplementation(async () => ({ ok: true as const })),
		spyOn(core, 'generateBlobKey').mockImplementation(() => `key-${String(++keySeq).padStart(12, '0')}`),
	);
}

function restoreCoreStubs(): void {
	while (installedStubs.length > 0) {
		installedStubs.pop()?.mockRestore();
	}
}

async function testMessageKey(): Promise<CryptoKey> {
	return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

describe('ReadLimiter', () => {
	it(`caps concurrent acquisitions at ${READ_CONCURRENCY}`, async () => {
		const limiter = new ReadLimiter(READ_CONCURRENCY);
		let active = 0;
		let maxActive = 0;

		await Promise.all(
			Array.from({ length: 4 }, () =>
				(async () => {
					await limiter.acquire();
					active++;
					maxActive = Math.max(maxActive, active);
					await Promise.resolve();
					active--;
					limiter.release();
				})(),
			),
		);

		expect(maxActive).toBe(READ_CONCURRENCY);
	});

	it('never exceeds limit when a fresh acquire() interleaves right after release() wakes a queued waiter', async () => {
		const limiter = new ReadLimiter(2);
		let active = 0;
		let maxActive = 0;
		const enter = () => {
			active++;
			maxActive = Math.max(maxActive, active);
		};
		const leave = () => {
			active--;
			limiter.release();
		};

		await limiter.acquire();
		enter();
		await limiter.acquire();
		enter();

		let thirdEntered = false;
		let fourthEntered = false;
		const third = limiter.acquire().then(() => {
			thirdEntered = true;
			enter();
		});

		leave();
		const fourth = limiter.acquire().then(() => {
			fourthEntered = true;
			enter();
		});

		await third;
		expect(thirdEntered).toBe(true);
		expect(fourthEntered).toBe(false);
		expect(maxActive).toBe(2);

		leave();
		leave();
		await fourth;
		leave();

		expect(maxActive).toBe(2);
		expect(active).toBe(0);
	});
});

describe('prepareImageAlbum', () => {
	beforeEach(() => {
		stubCoreForAlbum();
	});

	afterEach(() => {
		restoreCoreStubs();
	});

	it('rejects oversized files from stat without reading them', async () => {
		const readFile = mock(async () => {
			throw new Error('readFile must not be called for oversized files');
		});
		const stat = mock(async (path: string) => ({
			isFile: () => true,
			size: MAX_SOURCE_BYTES + 1,
			path,
		}));

		const { items, skipped } = await prepareImageAlbum(
			['C:/album/huge.png'],
			await testMessageKey(),
			'ws://relay.invalid/ws',
			'group-id',
			{ stat, readFile },
		);

		expect(items).toHaveLength(0);
		expect(skipped).toEqual([
			{
				path: 'C:/album/huge.png',
				reason: fileTooLargeReason('C:/album/huge.png', MAX_SOURCE_BYTES + 1, MAX_SOURCE_BYTES),
			},
		]);
		expect(readFile).not.toHaveBeenCalled();
	});

	it('preserves input order for surviving items and skipped entries', async () => {
		const readFile = mock(async (path: string) => Buffer.from(`payload-${path}`));
		const stat = mock(async (path: string) => ({
			isFile: () => true,
			size: path.includes('skip') ? MAX_SOURCE_BYTES + 1 : 128,
			path,
		}));

		const { items, skipped, fullImages } = await prepareImageAlbum(
			['first.png', 'skip.png', 'third.png'],
			await testMessageKey(),
			'ws://relay.invalid/ws',
			'group-id',
			{ stat, readFile },
		);

		expect(skipped.map((s) => s.path)).toEqual(['skip.png']);
		expect(readFile.mock.calls.map((call) => call[0])).toEqual(['first.png', 'third.png']);
		expect(items).toHaveLength(2);
		expect(fullImages.size).toBe(2);
		expect(fullImages.get(items[0]!.r2Key)).toEqual(new Uint8Array(8));
	});

	it('releases limiter slots in finally when prepareFull throws and respects READ_CONCURRENCY', async () => {
		let active = 0;
		let maxActive = 0;
		let releaseSecond!: () => void;
		const secondGate = new Promise<void>((resolve) => {
			releaseSecond = resolve;
		});
		let callIndex = 0;

		installedStubs.push(
			spyOn(core.imageCodec, 'prepareFull').mockImplementation(async () => {
				const idx = callIndex++;
				active++;
				maxActive = Math.max(maxActive, active);
				try {
					if (idx === 0) {
						throw new Error('prepareFull boom');
					}
					if (idx === 1) {
						await secondGate;
					}
					return { data: new Uint8Array(8), width: 1, height: 1 };
				} finally {
					active--;
				}
			}),
		);

		const readFile = mock(async (path: string) => Buffer.from(`payload-${path}`));
		const stat = mock(async (path: string) => ({
			isFile: () => true,
			size: 128,
			path,
		}));

		const albumPromise = prepareImageAlbum(
			['one.png', 'two.png', 'three.png'],
			await testMessageKey(),
			'ws://relay.invalid/ws',
			'group-id',
			{ stat, readFile },
		);

		await expect(albumPromise).rejects.toThrow('prepareFull boom');
		releaseSecond();
		await Promise.resolve();
		await Promise.resolve();
		expect(maxActive).toBeLessThanOrEqual(READ_CONCURRENCY);
	});
});
