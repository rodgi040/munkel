import { describe, expect, it } from 'bun:test';
import { createLinkPreviews, isPublicHttpUrl, parseLinkPreview } from '../link-preview';

const html = (body: string, headers: Record<string, string> = {}) =>
	new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });

function previews(pages: Record<string, () => Response>) {
	const asked: Array<{ url: string; init: RequestInit }> = [];
	const preview = createLinkPreviews({
		fetch: async (url, init) => {
			asked.push({ url, init });
			const page = pages[url];
			if (!page) throw new Error('unreachable');
			return page();
		},
		makeThumbnail: async (bytes) => ({ data: bytes }),
	});
	return { preview, asked };
}

describe('parseLinkPreview', () => {
	it('prefers Open Graph over the page title and resolves the picture', () => {
		const page = `<title>Plain</title><meta property="og:title" content="Tom &amp; Jerry &#39;24">
			<meta content='Site' name='og:site_name'><meta property="og:image" content="/cover.png">`;
		expect(parseLinkPreview(page, 'https://a.example/x/y')).toEqual({
			url: 'https://a.example/x/y',
			title: "Tom & Jerry '24",
			siteName: 'Site',
			imageUrl: 'https://a.example/cover.png',
		});
	});

	it('falls back to the page title and gives up without one', () => {
		expect(parseLinkPreview('<title>\n Hello\n world </title>', 'https://a.example')?.title).toBe('Hello world');
		expect(parseLinkPreview('<p>nothing</p>', 'https://a.example')).toBeNull();
	});
});

describe('parseLinkPreview with a hostile page', () => {
	it.each(['<meta ', '<title ', '<meta property="', "<meta content='", '&#1', '<meta property ', '<title>'])(
		'reads 512 KB of %s without stalling the app',
		(piece) => {
			const page = piece.repeat(Math.ceil((512 * 1024) / piece.length));
			const start = performance.now();
			parseLinkPreview(page, 'https://a.example');
			expect(performance.now() - start).toBeLessThan(500);
		},
	);
});

describe('isPublicHttpUrl', () => {
	it.each([
		'http://localhost/',
		'http://127.0.0.1/',
		'http://2130706433/',
		'http://10.1.2.3/',
		'http://172.20.0.1/',
		'http://192.168.178.1/',
		'http://169.254.169.254/latest/meta-data',
		'http://100.64.0.1/',
		'http://[::1]/',
		'http://fritz.box.local/',
		'http://router/',
		'https://user:pw@example.com/',
		'file:///C:/secret.txt',
		'nonsense',
	])('refuses %s', (url) => expect(isPublicHttpUrl(url)).toBe(false));

	it('accepts ordinary sites', () => {
		expect(isPublicHttpUrl('https://munkel.app/release')).toBe(true);
		expect(isPublicHttpUrl('http://172.32.0.1/')).toBe(true);
	});
});

describe('createLinkPreviews', () => {
	it('loads page and picture once, without cookies or disk cache', async () => {
		const { preview, asked } = previews({
			'https://a.example/': () => html('<meta property="og:title" content="A"><meta property="og:image" content="/i.png">'),
			'https://a.example/i.png': () => new Response(new Uint8Array([1, 2, 3])),
		});
		const expected = { url: 'https://a.example/', title: 'A', siteName: undefined, image: 'data:image/avif;base64,AQID' };
		expect(await preview('https://a.example/')).toEqual(expected);
		expect(await preview('https://a.example/')).toEqual(expected);
		expect(asked).toHaveLength(2);
		for (const { init } of asked) expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'manual' });
	});

	it('follows redirects but never into the local network', async () => {
		const to = (location: string) => () => new Response(null, { status: 302, headers: { location } });
		const { preview, asked } = previews({
			'https://short.example/ok': to('https://long.example/page'),
			'https://long.example/page': () => html('<title>Long</title>'),
			'https://short.example/bad': to('http://192.168.0.1/admin'),
		});
		expect(await preview('https://short.example/ok')).toMatchObject({ url: 'https://long.example/page', title: 'Long' });
		expect(await preview('https://short.example/bad')).toBeNull();
		expect(asked.map(({ url }) => url)).not.toContain('http://192.168.0.1/admin');
	});

	it('gives up on redirect loops, errors, other file types and unreachable sites', async () => {
		const { preview, asked } = previews({
			'https://loop.example/': () => new Response(null, { status: 301, headers: { location: 'https://loop.example/' } }),
			'https://gone.example/': () => new Response('no', { status: 404 }),
			'https://pdf.example/': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
		});
		for (const host of ['loop', 'gone', 'pdf', 'down']) expect(await preview(`https://${host}.example/`)).toBeNull();
		expect(asked.filter(({ url }) => url.includes('loop'))).toHaveLength(6);
	});

	it('keeps the text when the picture cannot be loaded, and reads only the start of huge pages', async () => {
		const { preview } = previews({
			'https://big.example/': () =>
				html(`<title>Big</title><meta property="og:image" content="/missing.png">${'x'.repeat(2_000_000)}`),
		});
		expect(await preview('https://big.example/')).toMatchObject({ title: 'Big', image: undefined });
	});
});
