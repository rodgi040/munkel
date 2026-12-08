import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { BrowserWindow } from 'electron';
import { FakeTimers } from '../../test-support/fake-timers';

const mockDisplay = {
	workArea: { x: 0, y: 0, width: 1920, height: 1040 },
	workAreaSize: { width: 1440, height: 1040 },
};

mock.module('electron', () => ({
	app: { on: () => {} },
	BrowserWindow: class BrowserWindow {},
	clipboard: { readImage: () => ({ isEmpty: () => true }) },
	dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
	ipcMain: { handle: () => {} },
	screen: {
		getPrimaryDisplay: () => mockDisplay,
		getDisplayNearestPoint: () => mockDisplay,
	},
}));

const { showPalette, hidePalette } = await import('../palette-window');

function createMockPaletteWindow() {
	const calls: string[] = [];
	let destroyed = false;
	return {
		calls,
		setDestroyed(value: boolean) {
			destroyed = value;
		},
		isDestroyed: () => destroyed,
		show: () => calls.push('show'),
		focus: () => calls.push('focus'),
		hide: () => calls.push('hide'),
		webContents: {
			send: (channel: string) => calls.push(`send:${channel}`),
		},
	};
}

describe('palette-window', () => {
	let timers: FakeTimers;

	beforeEach(() => {
		timers = new FakeTimers();
		timers.install();
	});

	afterEach(() => {
		timers.restore();
	});

	it('showPalette cancels pendingPaletteHide so a rapid reopen is not hidden', () => {
		const win = createMockPaletteWindow();

		hidePalette(win as unknown as BrowserWindow);
		timers.advance(75);
		showPalette(win as unknown as BrowserWindow);
		timers.advance(500);

		expect(win.calls).toEqual(['send:palette-hide', 'show', 'focus', 'send:palette-show']);
	});

	it('hidePalette hides the window after 150ms when still alive', () => {
		const win = createMockPaletteWindow();

		hidePalette(win as unknown as BrowserWindow);
		expect(win.calls).toEqual(['send:palette-hide']);

		timers.advance(149);
		expect(win.calls).toEqual(['send:palette-hide']);

		timers.advance(1);
		expect(win.calls).toEqual(['send:palette-hide', 'hide']);
	});

	it('hidePalette skips hide when window is destroyed before timer fires', () => {
		const win = createMockPaletteWindow();

		hidePalette(win as unknown as BrowserWindow);
		win.setDestroyed(true);
		timers.advance(200);

		expect(win.calls).toEqual(['send:palette-hide']);
	});

	it('showPalette and hidePalette are no-ops for null or already-destroyed windows', () => {
		const win = createMockPaletteWindow();
		win.setDestroyed(true);

		showPalette(null);
		hidePalette(null);
		showPalette(win as unknown as BrowserWindow);
		hidePalette(win as unknown as BrowserWindow);
		timers.advance(200);

		expect(win.calls).toEqual([]);
	});
});
