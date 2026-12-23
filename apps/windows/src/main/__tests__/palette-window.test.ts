import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { BrowserWindow } from 'electron';
import { FakeTimers } from '../../test-support/fake-timers';
import {
	createPaletteWindow,
	getPaletteBounds,
	hidePalette,
	PALETTE_WINDOW_WIDTH,
	positionPaletteWindow,
	showPalette,
	type PaletteWindowDeps,
} from '../palette-window';

const mockDisplay = {
	id: 1,
	workArea: { x: 0, y: 0, width: 1920, height: 1040 },
};

const secondaryDisplay = {
	id: 2,
	workArea: { x: 1920, y: 40, width: 2560, height: 1400 },
};

const paletteDeps: Pick<PaletteWindowDeps, 'screen'> = {
	screen: {
		getPrimaryDisplay: () => mockDisplay,
		getDisplayNearestPoint: () => mockDisplay,
		getAllDisplays: () => [mockDisplay, secondaryDisplay],
	},
};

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

	it('centers the window and hangs the panel slightly above the middle', () => {
		for (const { workArea } of [mockDisplay, secondaryDisplay]) {
			const bounds = getPaletteBounds({ id: 1, workArea });
			expect(bounds.x).toBe(Math.round(workArea.x + (workArea.width - PALETTE_WINDOW_WIDTH) / 2));
			const panelTop = bounds.y - workArea.y + 24;
			expect(panelTop).toBe(Math.round(workArea.height * 0.32));
		}
	});

	it('keeps the whole window inside a small work area', () => {
		const workArea = { x: 0, y: 40, width: 460, height: 640 };
		expect(getPaletteBounds({ id: 1, workArea })).toEqual({ x: 0, y: 80, width: 460, height: 600 });
		const tiny = { x: 0, y: 40, width: 460, height: 500 };
		expect(getPaletteBounds({ id: 1, workArea: tiny })).toEqual(tiny);
	});

	it('positionPaletteWindow places the window on the preferred display or ignores null/destroyed windows', () => {
		const applied: unknown[] = [];
		let destroyed = false;
		const win = {
			isDestroyed: () => destroyed,
			setResizable: () => {},
			setBounds: (bounds: unknown) => applied.push(bounds),
		};

		positionPaletteWindow(win as unknown as BrowserWindow, 2, paletteDeps);
		expect(applied).toEqual([getPaletteBounds(secondaryDisplay)]);

		destroyed = true;
		positionPaletteWindow(win as unknown as BrowserWindow, 1, paletteDeps);
		positionPaletteWindow(null, 1, paletteDeps);
		expect(applied).toHaveLength(1);
	});

	it('opens on the display with the mouse pointer when no display is preferred', () => {
		const applied: unknown[] = [];
		const win = { isDestroyed: () => false, setResizable: () => {}, setBounds: (bounds: unknown) => applied.push(bounds) };
		const screen = {
			...paletteDeps.screen,
			getCursorScreenPoint: () => ({ x: secondaryDisplay.workArea.x + 5, y: secondaryDisplay.workArea.y + 5 }),
			getDisplayNearestPoint: () => secondaryDisplay,
		};
		positionPaletteWindow(win as unknown as BrowserWindow, null, { ...paletteDeps, screen });
		expect(applied).toEqual([getPaletteBounds(secondaryDisplay)]);
	});

	it('closes on focus loss, but not while its file dialog is open', () => {
		const listeners = new Map<string, () => void>();
		let dialogOpen = true;
		const win = {
			...createMockPaletteWindow(),
			isVisible: () => true,
			setContentProtection: () => {},
			setResizable: () => {},
			setBounds: () => {},
			loadURL: () => {},
			on: (event: string, listener: () => void) => listeners.set(event, listener),
		};
		Object.assign(win.webContents, { on: () => {}, setWindowOpenHandler: () => {} });
		createPaletteWindow(
			undefined,
			{ ...paletteDeps, createWindow: () => win as unknown as BrowserWindow },
			{ isDismissSuppressed: () => dialogOpen },
		);

		listeners.get('blur')!();
		expect(win.calls).toEqual([]);

		dialogOpen = false;
		listeners.get('blur')!();
		timers.advance(150);
		expect(win.calls).toEqual(['send:palette-hide', 'hide']);
	});
});
