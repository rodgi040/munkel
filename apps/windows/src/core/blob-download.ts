import { BLOB_KEY_REGEX, MAX_BLOB_BYTES } from '@munkel/shared-wire/wire-constants';
import { blobBaseUrl } from './blob-upload.js';

export interface DownloadResult {
	ok: boolean;
	status?: number;
	body?: Uint8Array;
	error?: string;
}

export const BLOB_DOWNLOAD_TIMEOUT_MS = 30_000;

export interface DownloadTimers<T = unknown> {
	setTimeout: (fn: () => void, ms: number) => T;
	clearTimeout: (id: T) => void;
}

export async function downloadBlob<T = unknown>(
	relayUrl: string,
	groupId: string,
	r2Key: string,
	maxBytes: number = MAX_BLOB_BYTES,
	fetchImpl: typeof fetch = fetch,
	timeoutMs: number = BLOB_DOWNLOAD_TIMEOUT_MS,
	timers?: DownloadTimers<T>,
): Promise<DownloadResult> {
	if (!groupId || !r2Key) {
		return { ok: false, error: 'Missing groupId or r2Key' };
	}
	if (!BLOB_KEY_REGEX.test(r2Key)) {
		return { ok: false, error: 'Invalid r2Key' };
	}
	if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
		return { ok: false, error: 'Invalid maxBytes' };
	}

	const url = `${blobBaseUrl(relayUrl)}blob/${groupId}/${r2Key}`;
	const controller = new AbortController();
	const scheduleTimeout =
		timers?.setTimeout ?? ((fn: () => void, ms: number) => globalThis.setTimeout(fn, ms) as unknown as T);
	const cancelTimeout =
		timers?.clearTimeout ??
		((id: T) => globalThis.clearTimeout(id as unknown as ReturnType<typeof setTimeout>));
	let timer: T | undefined;

	async function run(): Promise<DownloadResult> {
		let res: Response;
		try {
			res = await fetchImpl(url, { method: 'GET', signal: controller.signal });
		} catch (err) {
			if (controller.signal.aborted) {
				return { ok: false, error: 'Blob download timed out' };
			}
			return {
				ok: false,
				error: `Blob download failed: ${err instanceof Error ? err.message : String(err)}`,
			};
		}

		if (res.status !== 200) {
			const text = await res.text().catch(() => '');
			return {
				ok: false,
				status: res.status,
				error: `Blob download failed (${res.status}): ${text || res.statusText}`,
			};
		}

		const declared = Number(res.headers.get('content-length'));
		if (Number.isFinite(declared) && declared > maxBytes) {
			return {
				ok: false,
				status: res.status,
				error: `Blob too large (declared ${declared} bytes; max ${maxBytes})`,
			};
		}

		let buf: ArrayBuffer;
		try {
			buf = await res.arrayBuffer();
		} catch (err) {
			if (controller.signal.aborted) {
				return { ok: false, status: res.status, error: 'Blob download timed out' };
			}
			return {
				ok: false,
				status: res.status,
				error: `Blob download read failed: ${err instanceof Error ? err.message : String(err)}`,
			};
		}

		if (buf.byteLength === 0) {
			return { ok: false, status: res.status, error: 'Empty blob body' };
		}
		if (buf.byteLength > maxBytes) {
			return {
				ok: false,
				status: res.status,
				error: `Blob too large (${buf.byteLength} bytes; max ${maxBytes})`,
			};
		}

		return { ok: true, status: res.status, body: new Uint8Array(buf) };
	}

	try {
		const timeout = new Promise<never>((_, reject) => {
			timer = scheduleTimeout(() => {
				controller.abort();
				reject(new Error('Blob download timed out'));
			}, timeoutMs);
		});
		return await Promise.race([run(), timeout]);
	} catch {
		return { ok: false, error: 'Blob download timed out' };
	} finally {
		if (timer !== undefined) {
			cancelTimeout(timer);
		}
	}
}
