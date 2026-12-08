import type { BrowserWindow } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface NormalizedTarget {
	origin: string;
	pathname: string;
	hash: string;
}

function normalizeNavigationTarget(rawUrl: string): NormalizedTarget | null {
	try {
		const parsed = new URL(rawUrl);
		if (parsed.protocol === 'file:') {
			const fileUrl = pathToFileURL(fileURLToPath(parsed));
			let pathname = fileUrl.pathname;
			if (process.platform === 'win32') {
				pathname = pathname.replace(/^\/([a-z]):/i, (_, drive: string) => `/${drive.toUpperCase()}:`);
			}
			return {
				origin: 'file://',
				pathname,
				hash: parsed.hash,
			};
		}
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			return {
				origin: parsed.origin,
				pathname: parsed.pathname,
				hash: parsed.hash,
			};
		}
		return null;
	} catch {
		return null;
	}
}

export function isAllowedNavigation(targetUrl: string, allowedUrl: string): boolean {
	const target = normalizeNavigationTarget(targetUrl);
	const allowed = normalizeNavigationTarget(allowedUrl);
	if (!target || !allowed) return false;
	return (
		target.origin === allowed.origin &&
		target.pathname === allowed.pathname &&
		target.hash === allowed.hash
	);
}

export function hardenWindowNavigation(win: BrowserWindow, allowedUrl: string): void {
	win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
	win.webContents.on('will-navigate', (event, targetUrl) => {
		if (!isAllowedNavigation(targetUrl, allowedUrl)) {
			event.preventDefault();
		}
	});
}
