import { BlockList, isIP, type LookupFunction } from 'node:net';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';

const LOCAL_NAME = /\.(local|localhost|internal|lan|home|box|arpa)$/;

const privateAddresses = new BlockList();
for (const [network, prefix] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['224.0.0.0', 3],
] as const) {
	privateAddresses.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
	['2001::', 32],
	['2002::', 16],
] as const) {
	privateAddresses.addSubnet(network, prefix, 'ipv6');
}
const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return !privateAddresses.check(address, 'ipv4');
	if (family === 6) return globalIpv6.check(address, 'ipv6') && !privateAddresses.check(address, 'ipv6');
	return false;
}

export function isPublicHttpUrl(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
	if (url.username || url.password) return false;
	const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
	if (isIP(host)) return isPublicAddress(host);
	return host.includes('.') && !LOCAL_NAME.test(host);
}

type ResolveAll = (host: string, done: (error: Error | null, addresses: LookupAddress[]) => void) => void;

const resolveAll: ResolveAll = (host, done) => dnsLookup(host, { all: true }, done);

export function createPublicLookup(resolve: ResolveAll = resolveAll): LookupFunction {
	return (host, options, callback) => {
		resolve(host, (error, addresses) => {
			const safe = error ? [] : addresses.filter(({ address }) => isPublicAddress(address));
			if (safe.length === 0) {
				callback(error ?? new Error('Address is not public'), '', 0);
				return;
			}
			if (options.all) callback(null, safe);
			else callback(null, safe[0]!.address, safe[0]!.family);
		});
	};
}

export function publicFetch(
	raw: string,
	init: { signal: AbortSignal; headers: Record<string, string> },
	lookup: LookupFunction = createPublicLookup(),
): Promise<Response> {
	return new Promise((resolve, reject) => {
		if (!isPublicHttpUrl(raw)) {
			reject(new Error('Address is not public'));
			return;
		}
		const url = new URL(raw);
		const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
		const request = send(
			url,
			{ lookup, signal: init.signal, agent: false, headers: { ...init.headers, 'Accept-Encoding': 'identity' } },
			(incoming) => {
				const headers = new Headers();
				for (const name of ['content-type', 'location'] as const) {
					const value = incoming.headers[name];
					if (value) headers.set(name, value);
				}
				const status = incoming.statusCode ?? 502;
				if (status < 200 || status > 599 || [204, 205, 304].includes(status)) {
					incoming.destroy();
					resolve(new Response(null, { status: 204, headers }));
					return;
				}
				incoming.on('error', () => {});
				resolve(new Response(Readable.toWeb(incoming) as unknown as ReadableStream, { status, headers }));
			},
		);
		request.on('error', reject);
		request.end();
	});
}
