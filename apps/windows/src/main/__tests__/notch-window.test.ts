import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';
import type { NotchMessage } from '../../shared/types';
import { FakeTimers } from '../../test-support/fake-timers';
import { focusNotch, releaseNotchFocus } from '../notch-focus';
import {
	getNotchInteractive,
	getPreviewMode,
	isNotchReplying,
	resetNotchInteractiveState,
	setNotchInteractive,
	setNotchReplying,
} from '../notch-interactive-state';
import {
	createNotchDelivery,
	createNotchWindow,
	getNotchBounds,
	getNotchPreviewBounds,
	NOTCH_WINDOW_HEIGHT,
	NOTCH_WINDOW_WIDTH,
	onNotchRendererGone,
	placeNotchForArrival,
	repositionNotchWindow,
	requestNotchHide,
	resolveNotchDisplay,
	setNotchPreviewMode,
	showNotch,
	type NotchWindowDeps,
	type NotchWindowDisplay,
} from '../notch-window';

const primary: NotchWindowDisplay = {
	id: 1,
	bounds: { x: 0, y: 0, width: 1920, height: 1080 },
	workArea: { x: 0, y: 0, width: 1920, height: 1040 },
};
const secondary: NotchWindowDisplay = {
	id: 2,
	bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
	workArea: { x: 1920, y: 40, width: 2560, height: 1400 },
};
const sideTaskbar: NotchWindowDisplay = {
	id: 3,
	bounds: { x: 0, y: 0, width: 2560, height: 1600 },
	workArea: { x: 48, y: 0, width: 2512, height: 1600 },
};

let cursor = { x: 100, y: 100 };

function displayAt(point: { x: number }): NotchWindowDisplay {
	return point.x >= 1920 ? secondary : primary;
}

const screen = {
	getPrimaryDisplay: () => primary,
	getAllDisplays: () => [primary, secondary],
	getDisplayNearestPoint: displayAt,
	getCursorScreenPoint: () => cursor,
};

function fakeWindow(options: { visible?: boolean; bounds?: Electron.Rectangle } = {}) {
	const calls: string[] = [];
	const boundsSet: Electron.Rectangle[] = [];
	const contentsListeners = new Map<string, (...args: unknown[]) => void>();
	let bounds = options.bounds ?? getNotchBounds(primary);
	let destroyed = false;
	let focusable = false;
	let focused = false;
	const win = {
		isDestroyed: () => destroyed,
		destroy: () => {
			destroyed = true;
			calls.push('destroy');
		},
		isVisible: () => options.visible ?? true,
		isFocusable: () => focusable,
		isFocused: () => focused,
		loseFocus: () => {
			focused = false;
		},
		setFocusable: (value: boolean) => {
			focusable = value;
			calls.push(`setFocusable:${value}`);
		},
		setSkipTaskbar: (value: boolean) => calls.push(`setSkipTaskbar:${value}`),
		setIgnoreMouseEvents: (value: boolean) => calls.push(`setIgnoreMouseEvents:${value}`),
		setContentProtection: (value: boolean) => calls.push(`setContentProtection:${value}`),
		show: () => calls.push('show'),
		showInactive: () => calls.push('showInactive'),
		hide: () => calls.push('hide'),
		focus: () => {
			focused = true;
			calls.push('focus');
		},
		blur: () => {
			focused = false;
			calls.push('blur');
		},
		getBounds: () => ({ ...bounds }),
		setBounds: (next: Electron.Rectangle) => {
			bounds = { ...next };
			boundsSet.push({ ...next });
		},
		loadURL: () => Promise.resolve(),
		on: () => {},
		webContents: {
			isDestroyed: () => destroyed,
			setWindowOpenHandler: () => {},
			on: (event: string, listener: (...args: unknown[]) => void) => contentsListeners.set(event, listener),
			send: (channel: string) => calls.push(`send:${channel}`),
		},
	};
	return {
		win: win as unknown as BrowserWindow,
		calls,
		boundsSet,
		emitContents: (event: string, ...args: unknown[]) => contentsListeners.get(event)?.(...args),
	};
}

function fakeDeps(): NotchWindowDeps & { created: BrowserWindowConstructorOptions[]; last: ReturnType<typeof fakeWindow> } {
	const created: BrowserWindowConstructorOptions[] = [];
	const last = fakeWindow();
	return {
		created,
		last,
		screen,
		createWindow: (options) => {
			created.push(options);
			return last.win;
		},
	};
}

const deps = { screen };

let timers: FakeTimers;

beforeEach(() => {
	cursor = { x: 100, y: 100 };
	resetNotchInteractiveState();
	timers = new FakeTimers();
	timers.install();
});

afterEach(() => {
	timers.restore();
	resetNotchInteractiveState();
});

describe('notch-focus', () => {
	it('focusNotch activates the window without putting it into the taskbar', () => {
		const { win, calls } = fakeWindow();
		focusNotch(win);
		expect(calls).toEqual(['setFocusable:true', 'setSkipTaskbar:true', 'show', 'focus']);
	});

	it('releaseNotchFocus gives focus back and makes the window unfocusable again', () => {
		const { win, calls } = fakeWindow();
		focusNotch(win);
		calls.length = 0;
		releaseNotchFocus(win);
		expect(calls).toEqual(['blur', 'setFocusable:false']);
	});

	it('releaseNotchFocus activates no other window when the user already clicked elsewhere', () => {
		const { win, calls } = fakeWindow();
		focusNotch(win);
		win.loseFocus();
		calls.length = 0;
		releaseNotchFocus(win);
		expect(calls).toEqual(['setFocusable:false']);
	});

	it('releaseNotchFocus leaves a window alone that never took the focus', () => {
		const { win, calls } = fakeWindow();
		releaseNotchFocus(win);
		expect(calls).toEqual([]);
	});

	it('both are no-ops for null', () => {
		expect(() => focusNotch(null)).not.toThrow();
		expect(() => releaseNotchFocus(null)).not.toThrow();
	});
});

describe('notch bounds', () => {
	it('centers the window on the display and pins it to the top edge', () => {
		expect(getNotchBounds(primary)).toEqual({
			x: (1920 - NOTCH_WINDOW_WIDTH) / 2,
			y: 0,
			width: NOTCH_WINDOW_WIDTH,
			height: NOTCH_WINDOW_HEIGHT,
		});
	});

	it('starts below a taskbar at the top of the screen', () => {
		expect(getNotchBounds(secondary)).toMatchObject({ x: 1920 + (2560 - NOTCH_WINDOW_WIDTH) / 2, y: 40 });
	});

	it('is centered on the physical screen, not on the work area, with a side taskbar', () => {
		const { x, width } = getNotchBounds(sideTaskbar);
		expect(x + width / 2).toBe(1280);
	});

	it('stays inside the work area and shrinks with a small screen', () => {
		const small: NotchWindowDisplay = {
			id: 9,
			bounds: { x: 0, y: 0, width: 400, height: 320 },
			workArea: { x: 48, y: 0, width: 352, height: 320 },
		};
		expect(getNotchBounds(small)).toEqual({ x: 48, y: 0, width: 352, height: 320 });
	});

	it.each([primary, secondary, sideTaskbar])(
		'keeps the center and the top edge when a preview enlarges the window (display $id)',
		(display) => {
			const compact = getNotchBounds(display);
			const wide = getNotchPreviewBounds(display);
			expect(wide.x + wide.width / 2).toBe(compact.x + compact.width / 2);
			expect(wide.y).toBe(compact.y);
			expect(wide.height).toBe(display.workArea.height);
			expect(wide.x).toBeGreaterThanOrEqual(display.workArea.x);
			expect(wide.x + wide.width).toBeLessThanOrEqual(display.workArea.x + display.workArea.width);
		},
	);
});

describe('display choice', () => {
	it('"Auto" follows the pointer, a chosen display wins over it', () => {
		cursor = { x: 2500, y: 300 };
		expect(resolveNotchDisplay(null, deps)).toBe(secondary);
		expect(resolveNotchDisplay(999, deps)).toBe(secondary);
		expect(resolveNotchDisplay(1, deps)).toBe(primary);
	});

	it('moves to the display with the pointer when a message arrives', () => {
		const { win, boundsSet } = fakeWindow();
		cursor = { x: 2500, y: 300 };
		placeNotchForArrival(win, null, deps);
		expect(boundsSet).toEqual([getNotchBounds(secondary)]);
	});

	it.each([
		['hovered', () => setNotchInteractive(true)],
		['used for a reply', () => setNotchReplying(true)],
	])('does not jump to another display while it is %s', (_label, use) => {
		const { win, boundsSet } = fakeWindow();
		use();
		cursor = { x: 2500, y: 300 };
		placeNotchForArrival(win, null, deps);
		expect(boundsSet).toEqual([]);
	});

	it('re-anchors on its current display after a display change, or on the chosen one', () => {
		const { win, boundsSet } = fakeWindow({ bounds: getNotchBounds(secondary) });
		repositionNotchWindow(win, null, deps);
		repositionNotchWindow(win, 1, deps);
		expect(boundsSet).toEqual([getNotchBounds(secondary), getNotchBounds(primary)]);
	});

	it('keeps the enlarged bounds when the display changes during a preview', () => {
		const { win, boundsSet } = fakeWindow();
		setNotchPreviewMode(win, 'hover', deps);
		boundsSet.length = 0;
		repositionNotchWindow(win, 2, deps);
		expect(boundsSet).toEqual([getNotchPreviewBounds(secondary)]);
	});
});

describe('setNotchPreviewMode', () => {
	it('enlarges for a hover preview without taking focus or blocking clicks', () => {
		const { win, calls, boundsSet } = fakeWindow();
		setNotchPreviewMode(win, 'hover', deps);
		expect(getPreviewMode()).toBe('hover');
		expect(boundsSet).toEqual([getNotchPreviewBounds(primary)]);
		expect(calls).toEqual(['setIgnoreMouseEvents:true']);
	});

	it('takes clicks and focus for the lightbox and gives both back on close', () => {
		const { win, calls, boundsSet } = fakeWindow();
		setNotchPreviewMode(win, 'lightbox', deps);
		expect(calls).toEqual([
			'setIgnoreMouseEvents:false',
			'setFocusable:true',
			'setSkipTaskbar:true',
			'show',
			'focus',
		]);

		calls.length = 0;
		setNotchPreviewMode(win, 'off', deps);
		expect(calls).toEqual(['setIgnoreMouseEvents:true', 'blur', 'setFocusable:false']);
		expect(boundsSet.at(-1)).toEqual(getNotchBounds(primary));
	});

	it('closes to fresh bounds when the display changed in the meantime, not to remembered ones', () => {
		const { win, boundsSet } = fakeWindow();
		setNotchPreviewMode(win, 'lightbox', deps);
		repositionNotchWindow(win, 2, deps);
		setNotchPreviewMode(win, 'off', deps);
		expect(boundsSet.at(-1)).toEqual(getNotchBounds(secondary));
	});

	it('does not resize again when a click turns the hover preview into the lightbox', () => {
		const { win, boundsSet } = fakeWindow();
		setNotchPreviewMode(win, 'hover', deps);
		setNotchPreviewMode(win, 'lightbox', deps);
		expect(boundsSet).toHaveLength(1);
	});

	it('leaves the focus with an open reply when the lightbox closes', () => {
		const { win, calls } = fakeWindow();
		setNotchReplying(true);
		setNotchPreviewMode(win, 'lightbox', deps);
		calls.length = 0;
		setNotchPreviewMode(win, 'off', deps);
		expect(calls).not.toContain('blur');
	});

	it('is a no-op for the current mode, a missing window and a destroyed window', () => {
		const { win, boundsSet } = fakeWindow();
		setNotchPreviewMode(win, 'off', deps);
		setNotchPreviewMode(null, 'hover', deps);
		win.destroy();
		setNotchPreviewMode(win, 'hover', deps);
		expect(boundsSet).toEqual([]);
		expect(getPreviewMode()).toBe('off');
	});
});

describe('createNotchWindow', () => {
	it('opens click-through, without shadow or resize frame, on the chosen display', () => {
		const d = fakeDeps();
		createNotchWindow(() => 2, d);
		expect(d.created[0]).toMatchObject({
			...getNotchBounds(secondary),
			show: false,
			transparent: true,
			focusable: false,
			resizable: false,
			hasShadow: false,
			thickFrame: false,
		});
		expect(d.last.calls).toEqual(['setContentProtection:true', 'setIgnoreMouseEvents:true']);
	});

	it('starts from a clean state after a crash mid-preview or mid-reply', () => {
		setNotchInteractive(true);
		setNotchReplying(true);
		setNotchPreviewMode(fakeWindow().win, 'lightbox', deps);
		createNotchWindow(undefined, fakeDeps());
		expect(getNotchInteractive()).toBe(false);
		expect(isNotchReplying()).toBe(false);
		expect(getPreviewMode()).toBe('off');
	});

	it('drops the window when its renderer crashes, so the next message builds a new one', () => {
		const errorSpy = spyOn(console, 'error').mockImplementation(() => {});
		const { win, calls, emitContents } = fakeWindow();
		let gone = 0;
		onNotchRendererGone(win, () => {
			gone += 1;
		});
		emitContents('render-process-gone', {}, { reason: 'crashed' });
		expect(gone).toBe(1);
		expect(calls).toEqual(['destroy']);
		errorSpy.mockRestore();
	});
});

describe('show and hide', () => {
	it('a message arriving during the hide delay keeps the window visible', () => {
		const { win, calls } = fakeWindow();
		requestNotchHide(win);
		timers.advance(100);
		showNotch(win);
		timers.advance(500);
		expect(calls).toContain('send:notch-hide');
		expect(calls).toContain('showInactive');
		expect(calls).not.toContain('hide');
	});

	it('hides after the exit animation', () => {
		const { win, calls } = fakeWindow();
		requestNotchHide(win);
		expect(calls).not.toContain('hide');
		timers.advance(250);
		expect(calls).toContain('hide');
	});

	it('survives a window that is destroyed during the delay', () => {
		const { win, calls } = fakeWindow();
		requestNotchHide(win);
		win.destroy();
		timers.advance(250);
		expect(calls).not.toContain('hide');
	});
});

describe('createNotchDelivery', () => {
	const message = { text: 'hi' } as NotchMessage;

	it('treats "empty" as outdated while a newer message is still on its way', () => {
		const delivery = createNotchDelivery();
		const { win } = fakeWindow();
		delivery.send(win, message);
		expect(delivery.isUpToDate(win, 1)).toBe(true);
		delivery.send(win, message);
		expect(delivery.isUpToDate(win, 1)).toBe(false);
		expect(delivery.isUpToDate(win, 2)).toBe(true);
	});

	it('counts per window, so a replacement after a crash starts at zero', () => {
		const delivery = createNotchDelivery();
		delivery.send(fakeWindow().win, message);
		expect(delivery.isUpToDate(fakeWindow().win, 0)).toBe(true);
	});

	it('rejects junk counts and missing windows, and does not send to a destroyed one', () => {
		const delivery = createNotchDelivery();
		const { win, calls } = fakeWindow();
		expect(delivery.isUpToDate(win, '0')).toBe(false);
		expect(delivery.isUpToDate(win, undefined)).toBe(false);
		expect(delivery.isUpToDate(null, 0)).toBe(false);
		win.destroy();
		calls.length = 0;
		delivery.send(win, message);
		expect(calls).toEqual([]);
	});
});
