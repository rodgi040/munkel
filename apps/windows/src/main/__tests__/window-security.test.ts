import { describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { hardenWindowNavigation, isAllowedNavigation } from '../window-security';

describe('isAllowedNavigation', () => {
	it('allows matching http/https dev URLs with identical origin, pathname, and hash', () => {
		expect(
			isAllowedNavigation('http://localhost:5173/#/menu', 'http://localhost:5173/#/menu'),
		).toBe(true);
		expect(
			isAllowedNavigation('http://localhost:5173/index.html#/palette', 'http://localhost:5173/index.html#/palette'),
		).toBe(true);
	});

	it('rejects mismatched hash routes, paths, or origins on dev URLs', () => {
		const allowed = 'http://localhost:5173/#/menu';
		expect(isAllowedNavigation('http://localhost:5173/#/palette', allowed)).toBe(false);
		expect(isAllowedNavigation('http://localhost:5173/other#/menu', allowed)).toBe(false);
		expect(isAllowedNavigation('http://localhost:9999/#/menu', allowed)).toBe(false);
		expect(isAllowedNavigation('https://evil.example.com/#/menu', allowed)).toBe(false);
	});

	it('allows equivalent file URLs across Windows file:///C:/... and file://C:\\... forms', () => {
		const winStyle = 'file://C:\\Program Files\\Munkel\\renderer\\index.html#/notch';
		const normalized = 'file:///C:/Program%20Files/Munkel/renderer/index.html#/notch';
		const lowercaseDrive = 'file:///c:/Program%20Files/Munkel/renderer/index.html#/notch';

		if (process.platform === 'win32') {
			expect(isAllowedNavigation(normalized, winStyle)).toBe(true);
			expect(isAllowedNavigation(winStyle, normalized)).toBe(true);
			expect(isAllowedNavigation(lowercaseDrive, normalized)).toBe(true);
		} else {
			expect(
				isAllowedNavigation('file:///opt/munkel/renderer/index.html#/notch', 'file:///opt/munkel/renderer/index.html#/notch'),
			).toBe(true);
		}
	});

	it('rejects mismatched file paths, mismatched hashes, javascript:, data:, and invalid URLs', () => {
		const allowed =
			process.platform === 'win32'
				? 'file:///C:/app/renderer/index.html#/menu'
				: 'file:///app/renderer/index.html#/menu';
		const otherFile =
			process.platform === 'win32'
				? 'file:///C:/app/renderer/other.html#/menu'
				: 'file:///app/renderer/other.html#/menu';
		const otherHash =
			process.platform === 'win32'
				? 'file:///C:/app/renderer/index.html#/palette'
				: 'file:///app/renderer/index.html#/palette';

		expect(isAllowedNavigation(otherFile, allowed)).toBe(false);
		expect(isAllowedNavigation(otherHash, allowed)).toBe(false);
		expect(isAllowedNavigation('https://example.com/#/menu', allowed)).toBe(false);
		expect(isAllowedNavigation('javascript:alert(1)', allowed)).toBe(false);
		expect(isAllowedNavigation('data:text/html,<h1>x</h1>', allowed)).toBe(false);
		expect(isAllowedNavigation('not a valid url', allowed)).toBe(false);
	});
});

describe('hardenWindowNavigation', () => {
	it('denies window.open and prevents unauthorized navigation while allowing app URL reloads', () => {
		const webContents = new EventEmitter() as EventEmitter & {
			openHandler?: () => { action: string };
			setWindowOpenHandler: (fn: () => { action: string }) => void;
		};
		webContents.setWindowOpenHandler = (fn) => {
			webContents.openHandler = fn;
		};

		const fakeWindow = { webContents } as unknown as BrowserWindow;
		const allowedUrl = 'http://localhost:5173/#/menu';
		hardenWindowNavigation(fakeWindow, allowedUrl);

		expect(webContents.openHandler).toBeDefined();
		expect(webContents.openHandler!()).toEqual({ action: 'deny' });

		let preventedAllowed = false;
		webContents.emit('will-navigate', { preventDefault: () => { preventedAllowed = true; } }, allowedUrl);
		expect(preventedAllowed).toBe(false);

		for (const badUrl of [
			'https://evil.example.com/',
			'http://localhost:5173/#/palette',
			'javascript:alert(1)',
		]) {
			let prevented = false;
			webContents.emit('will-navigate', { preventDefault: () => { prevented = true; } }, badUrl);
			expect(prevented).toBe(true);
		}
	});
});
