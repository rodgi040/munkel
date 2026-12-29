import type { LinkPreview } from '../shared/types';
import { imageCodec, MAX_SOURCE_BYTES } from '../core/image-codec';

const TIMEOUT_MS = 8_000;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = Math.min(8 * 1024 * 1024, MAX_SOURCE_BYTES);
const MAX_THUMB_BYTES = 12 * 1024;
const MAX_TITLE_CHARS = 300;
const MAX_REDIRECTS = 5;
const MAX_CACHED = 20;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface LinkPreviewDeps {
	fetch: FetchLike;
	makeThumbnail?: (bytes: Uint8Array, maxBytes: number) => Promise<{ data: Uint8Array } | null>;
}

const PRIVATE_IPV4 = /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./;

export function isPublicHttpUrl(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
	if (url.username || url.password) return false;
	const host = url.hostname.toLowerCase().replace(/\.$/, '');
	if (!host.includes('.') || host.startsWith('[')) return false;
	if (/\.(local|localhost|internal|lan|home|arpa)$/.test(host)) return false;
	return !PRIVATE_IPV4.test(host);
}

async function readCapped(response: Response, maxBytes: number, truncate: boolean): Promise<Uint8Array | null> {
	const reader = response.body?.getReader();
	if (!reader) return null;
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		size += value.byteLength;
		if (size < maxBytes) continue;
		await reader.cancel();
		if (!truncate) return null;
		break;
	}
	return new Uint8Array(Buffer.concat(chunks).subarray(0, maxBytes));
}

async function get(url: string, accept: string, deps: LinkPreviewDeps): Promise<{ response: Response; url: string } | null> {
	const signal = AbortSignal.timeout(TIMEOUT_MS);
	let current = url;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		if (!isPublicHttpUrl(current)) return null;
		const response = await deps.fetch(current, {
			signal,
			redirect: 'manual',
			credentials: 'omit',
			cache: 'no-store',
			headers: { 'User-Agent': USER_AGENT, Accept: accept },
		});
		const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
		if (!location) return response.ok ? { response, url: current } : null;
		await response.body?.cancel();
		current = new URL(location, current).href;
	}
	return null;
}

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
	return text
		.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (whole, decimal, hex, name) => {
			if (name) return NAMED_ENTITIES[String(name).toLowerCase()] ?? whole;
			const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		})
		.replace(/\s+/g, ' ')
		.trim();
}

function attribute(tag: string, name: string): string | null {
	const match = new RegExp(`\\s${name}\\s{0,9}=\\s{0,9}(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
	return match ? (match[1] ?? match[2] ?? '') : null;
}

export function parseLinkPreview(html: string, base: string): Omit<LinkPreview, 'image'> & { imageUrl?: string } | null {
	const metas = new Map<string, string>();
	for (const [tag] of html.matchAll(/<meta\b[^<>]*>/gi)) {
		const key = (attribute(tag, 'property') ?? attribute(tag, 'name'))?.toLowerCase();
		const content = attribute(tag, 'content');
		if (key && content && !metas.has(key)) metas.set(key, decodeEntities(content));
	}
	const pageTitle = /<title[^<>]*>([^<]*)<\/title>/i.exec(html)?.[1];
	const title = metas.get('og:title') ?? metas.get('twitter:title') ?? (pageTitle ? decodeEntities(pageTitle) : '');
	if (!title) return null;
	const image = metas.get('og:image') ?? metas.get('twitter:image');
	let imageUrl: string | undefined;
	try {
		imageUrl = image ? new URL(image, base).href : undefined;
	} catch {
		imageUrl = undefined;
	}
	return { url: base, title: title.slice(0, MAX_TITLE_CHARS), siteName: metas.get('og:site_name'), imageUrl };
}

function decodeHtml(bytes: Uint8Array, contentType: string): string {
	const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8';
	try {
		return new TextDecoder(charset).decode(bytes);
	} catch {
		return new TextDecoder().decode(bytes);
	}
}

async function loadImage(url: string, deps: LinkPreviewDeps): Promise<string | undefined> {
	try {
		const result = await get(url, 'image/*', deps);
		const bytes = result && (await readCapped(result.response, MAX_IMAGE_BYTES, false));
		if (!bytes) return undefined;
		const thumb = await (deps.makeThumbnail ?? imageCodec.makeThumbnail)(bytes, MAX_THUMB_BYTES);
		return thumb ? `data:image/avif;base64,${Buffer.from(thumb.data).toString('base64')}` : undefined;
	} catch {
		return undefined;
	}
}

async function load(url: string, deps: LinkPreviewDeps): Promise<LinkPreview | null> {
	try {
		const result = await get(url, 'text/html,application/xhtml+xml', deps);
		if (!result) return null;
		const contentType = result.response.headers.get('content-type') ?? '';
		if (contentType && !contentType.toLowerCase().includes('html')) {
			await result.response.body?.cancel();
			return null;
		}
		const bytes = await readCapped(result.response, MAX_HTML_BYTES, true);
		const parsed = bytes && parseLinkPreview(decodeHtml(bytes, contentType), result.url);
		if (!parsed) return null;
		const { imageUrl, ...preview } = parsed;
		return { ...preview, image: imageUrl ? await loadImage(imageUrl, deps) : undefined };
	} catch {
		return null;
	}
}

export function createLinkPreviews(deps: LinkPreviewDeps): (url: string) => Promise<LinkPreview | null> {
	const cache = new Map<string, Promise<LinkPreview | null>>();
	return (url) => {
		const cached = cache.get(url);
		if (cached) return cached;
		const pending = load(url, deps);
		cache.set(url, pending);
		if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
		return pending;
	};
}
