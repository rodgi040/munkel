import { describe, it, expect } from 'bun:test';
import { MAX_BLOB_BYTES } from '@munkel/shared-wire/wire-constants';
import { downloadBlob, type DownloadTimers } from '../blob-download';

const VALID_KEY = 'keyabcd123456789';

function createFakeDownloadTimers() {
	let nextId = 1;
	const pending = new Map<number, () => void>();
	const timers: DownloadTimers = {
		setTimeout: (fn) => {
			const id = nextId++;
			pending.set(id, fn);
			return id;
		},
		clearTimeout: (id: never) => {
			pending.delete(id as unknown as number);
		},
	};
	return {
		timers,
		fireAll: () => {
			for (const [id, fn] of [...pending.entries()]) {
				pending.delete(id);
				fn();
			}
		},
		pendingCount: () => pending.size,
	};
}

describe('downloadBlob', () => {
	function mockFetch(responder: (url: string, init: RequestInit) => Promise<Response> | Response): typeof fetch {
		return (async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = typeof input === 'string' ? input : input.toString();
			return responder(url, init ?? {});
		}) as typeof fetch;
	}

	it('GETs <base>/blob/<group>/<key> and returns the body', async () => {
		let captured: { url: string; method: string } | null = null;
		const payload = new Uint8Array([9, 8, 7, 6]);
		const fetchImpl = mockFetch(async (url, init) => {
			captured = { url, method: init.method ?? 'GET' };
			return new Response(payload, { status: 200 });
		});

		const result = await downloadBlob(
			'ws://relay/ws?group=g&member=m',
			'gid1234',
			VALID_KEY,
			MAX_BLOB_BYTES,
			fetchImpl,
		);
		expect(result.ok).toBe(true);
		expect(result.status).toBe(200);
		expect(Array.from(result.body!)).toEqual([9, 8, 7, 6]);
		expect(captured).toEqual({
			url: `http://relay/blob/gid1234/${VALID_KEY}`,
			method: 'GET',
		});
	});

	it('returns ok:false on 404', async () => {
		const fetchImpl = mockFetch(async () => new Response('Not found', { status: 404 }));
		const result = await downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl);
		expect(result.ok).toBe(false);
		expect(result.status).toBe(404);
		expect(result.error).toMatch(/404/);
	});

	it('returns ok:false on network error', async () => {
		const fetchImpl = mockFetch(async () => {
			throw new Error('ECONNREFUSED');
		});
		const result = await downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl);
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/ECONNREFUSED/);
	});

	it('returns ok:false on empty body', async () => {
		const fetchImpl = mockFetch(async () => new Response(new Uint8Array(0), { status: 200 }));
		const result = await downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl);
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/Empty/);
	});

	it('returns ok:false when body exceeds maxBytes', async () => {
		const fetchImpl = mockFetch(async () => new Response(new Uint8Array(11), { status: 200 }));
		const result = await downloadBlob('ws://relay/ws', 'gid', VALID_KEY, 10, fetchImpl);
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/too large/);
	});

	it('rejects early when Content-Length exceeds maxBytes', async () => {
		let readBody = false;
		const fetchImpl = mockFetch(async () => {
			const res = new Response(new Uint8Array(100), {
				status: 200,
				headers: { 'content-length': '999999' },
			});
			const orig = res.arrayBuffer.bind(res);
			res.arrayBuffer = async () => {
				readBody = true;
				return orig();
			};
			return res;
		});
		const result = await downloadBlob('ws://relay/ws', 'gid', VALID_KEY, 100, fetchImpl);
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/declared/);
		expect(readBody).toBe(false);
	});

	it('returns ok:false for missing ids', async () => {
		const fetchImpl = mockFetch(async () => new Response(new Uint8Array([1]), { status: 200 }));
		expect((await downloadBlob('ws://relay/ws', '', VALID_KEY, MAX_BLOB_BYTES, fetchImpl)).ok).toBe(false);
		expect((await downloadBlob('ws://relay/ws', 'gid', '', MAX_BLOB_BYTES, fetchImpl)).ok).toBe(false);
	});

	it('rejects r2Key failing BLOB_KEY_REGEX without calling fetch', async () => {
		let called = false;
		const fetchImpl = mockFetch(async () => {
			called = true;
			return new Response(new Uint8Array([1]), { status: 200 });
		});
		for (const badKey of ['../etc/passwd0000', 'validprefix1234?a=b', 'short', 'a'.repeat(129)]) {
			const result = await downloadBlob('ws://relay/ws', 'gid', badKey, MAX_BLOB_BYTES, fetchImpl);
			expect(result.ok).toBe(false);
			expect(result.error).toBe('Invalid r2Key');
		}
		expect(called).toBe(false);
	});

	it('times out instead of hanging forever when fetch never settles', async () => {
		const fake = createFakeDownloadTimers();
		const fetchImpl = mockFetch(() => new Promise<Response>(() => {}));
		const promise = downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl, 30_000, fake.timers);
		fake.fireAll();
		const result = await promise;
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/timed out/);
		expect(fake.pendingCount()).toBe(0);
	});

	it('still succeeds when fetch resolves before the timeout', async () => {
		const fake = createFakeDownloadTimers();
		const payload = new Uint8Array([1, 2, 3]);
		const fetchImpl = mockFetch(async () => new Response(payload, { status: 200 }));
		const result = await downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl, 30_000, fake.timers);
		expect(result.ok).toBe(true);
		expect(Array.from(result.body!)).toEqual([1, 2, 3]);
		expect(fake.pendingCount()).toBe(0);
	});

	it('still reports a network error (not a timeout) when fetch rejects', async () => {
		const fake = createFakeDownloadTimers();
		const fetchImpl = mockFetch(async () => {
			throw new Error('ECONNREFUSED');
		});
		const result = await downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl, 30_000, fake.timers);
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/failed/);
		expect(result.error).not.toMatch(/timed out/);
		expect(fake.pendingCount()).toBe(0);
	});

	it('times out when the body stalls after the headers arrive', async () => {
		const fake = createFakeDownloadTimers();
		const fetchImpl = mockFetch(async () => {
			const res = new Response(new Uint8Array([1, 2, 3]), { status: 200 });
			res.arrayBuffer = () => new Promise<ArrayBuffer>(() => {});
			return res;
		});
		const promise = downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl, 30_000, fake.timers);
		await Promise.resolve();
		await Promise.resolve();
		fake.fireAll();
		const result = await promise;
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/timed out/);
		expect(fake.pendingCount()).toBe(0);
	});

	it('keeps the timeout result even when a late response arrives after it', async () => {
		const fake = createFakeDownloadTimers();
		let resolveLate!: (res: Response) => void;
		const fetchImpl = mockFetch(
			() =>
				new Promise<Response>((resolve) => {
					resolveLate = resolve;
				}),
		);
		const promise = downloadBlob('ws://relay/ws', 'gid', VALID_KEY, MAX_BLOB_BYTES, fetchImpl, 30_000, fake.timers);
		fake.fireAll();
		const result = await promise;
		resolveLate(new Response(new Uint8Array([1]), { status: 200 }));
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/timed out/);
		expect(fake.pendingCount()).toBe(0);
	});
});
