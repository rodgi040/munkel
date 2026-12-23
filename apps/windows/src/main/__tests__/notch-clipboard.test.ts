import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { MAX_MESSAGE_CHARS } from '@munkel/shared-wire/message-limits';
import { copyNotchImage, copyNotchText, MAX_COPY_PNG_BYTES, type NotchClipboard } from '../notch-clipboard';

function fakeClipboard(options: { fails?: boolean } = {}) {
	const written: unknown[] = [];
	const write = async (value: unknown) => {
		if (options.fails) throw new Error('clipboard is busy');
		written.push(value);
	};
	const clipboard: NotchClipboard = { writeText: write, writePng: write };
	return { clipboard, written };
}

function png(byteLength = 16): Uint8Array {
	const bytes = new Uint8Array(byteLength);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	return bytes;
}

describe('notch clipboard', () => {
	let errorSpy: ReturnType<typeof spyOn>;
	beforeEach(() => {
		errorSpy = spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => errorSpy.mockRestore());

	it('writes text and PNG bytes and reports success', async () => {
		const { clipboard, written } = fakeClipboard();
		const image = png();
		expect(await copyNotchText('hello', clipboard)).toBe(true);
		expect(await copyNotchImage(image, clipboard)).toBe(true);
		expect(written).toEqual(['hello', image]);
	});

	it('clamps text to the message limit', async () => {
		const { clipboard, written } = fakeClipboard();
		await copyNotchText('x'.repeat(MAX_MESSAGE_CHARS + 500), clipboard);
		expect((written[0] as string).length).toBeLessThanOrEqual(MAX_MESSAGE_CHARS);
	});

	it('reports failure instead of success when the write fails', async () => {
		const { clipboard } = fakeClipboard({ fails: true });
		expect(await copyNotchText('hello', clipboard)).toBe(false);
		expect(await copyNotchImage(png(), clipboard)).toBe(false);
	});

	it.each([undefined, null, '', 42, { text: 'x' }])('rejects %p as text', async (raw) => {
		const { clipboard, written } = fakeClipboard();
		expect(await copyNotchText(raw, clipboard)).toBe(false);
		expect(written).toEqual([]);
	});

	it('rejects anything that is not a PNG of a plausible size', async () => {
		const { clipboard, written } = fakeClipboard();
		for (const raw of [undefined, 'iVBORw0KGgo=', new Uint8Array(), new Uint8Array(16), png(MAX_COPY_PNG_BYTES + 1)]) {
			expect(await copyNotchImage(raw, clipboard)).toBe(false);
		}
		expect(written).toEqual([]);
	});
});
