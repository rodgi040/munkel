import { afterEach, describe, expect, it } from 'bun:test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo, LookupFunction } from 'node:net';
import { createPublicLookup, isPublicAddress, isPublicHttpUrl, publicFetch } from '../public-fetch';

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
		'http://fritz.box/',
		'http://[fd00::1]/',
		'http://[::ffff:127.0.0.1]/',
		'https://user:pw@example.com/',
		'file:///C:/secret.txt',
		'nonsense',
	])('refuses %s', (url) => expect(isPublicHttpUrl(url)).toBe(false));

	it('accepts ordinary sites', () => {
		expect(isPublicHttpUrl('https://munkel.app/release')).toBe(true);
		expect(isPublicHttpUrl('http://172.32.0.1/')).toBe(true);
	});
});

describe('createPublicLookup', () => {
	const lookupOf = (...addresses: string[]) => {
		const lookup = createPublicLookup((_host, done) =>
			done(null, addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))),
		);
		return new Promise((resolve) =>
			lookup('name.example', { all: true }, (error, found) => resolve(error ? error.message : found)),
		);
	};

	it('refuses a public name that points into the local network', async () => {
		expect(await lookupOf('192.168.178.1')).toBe('Address is not public');
		expect(await lookupOf('127.0.0.1', '::1', 'fe80::1', '::ffff:10.0.0.1')).toBe('Address is not public');
	});

	it('connects only to the public addresses of a name', async () => {
		expect(await lookupOf('10.0.0.1', '93.184.216.34')).toEqual([{ address: '93.184.216.34', family: 4 }]);
		expect(isPublicAddress('2606:4700::1111')).toBe(true);
	});
});

describe('publicFetch', () => {
	let server: Server | null = null;
	afterEach(() => {
		server?.closeAllConnections();
		server?.close();
		server = null;
	});

	it('returns redirects unfollowed and reads bodies', async () => {
		const started = createServer((req, res) => {
			if (req.url === '/old') res.writeHead(302, { location: '/new' }).end();
			else res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'id=1' }).end('hello');
		});
		server = started;
		await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve));
		const { port } = started.address() as AddressInfo;
		const toTestServer: LookupFunction = (_host, options, callback) =>
			options.all ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4);
		const get = (path: string) =>
			publicFetch(
				`http://site.example:${port}${path}`,
				{ signal: new AbortController().signal, headers: {} },
				toTestServer,
			);

		const redirect = await get('/old');
		expect([redirect.status, redirect.headers.get('location')]).toEqual([302, '/new']);
		const page = await get('/new');
		expect(page.headers.get('set-cookie')).toBeNull();
		expect(await page.text()).toBe('hello');
	});

	it('never opens a connection to a local address', async () => {
		const request = publicFetch('http://127.0.0.1:9/', { signal: new AbortController().signal, headers: {} });
		await expect(request).rejects.toThrow('Address is not public');
	});
});
