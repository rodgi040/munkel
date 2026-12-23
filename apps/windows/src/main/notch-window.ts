import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getWindowUrl } from './window-url';
import { hardenWindowNavigation } from './window-security';
import { focusNotch, releaseNotchFocus } from './notch-focus';
import {
	getNotchInteractive,
	getPreviewMode,
	isNotchReplying,
	resetNotchInteractiveState,
	setPreviewMode,
	syncNotchMouseInteractiveState,
} from './notch-interactive-state';
import type { NotchMessage, NotchPreviewMode } from '../shared/types';
import { PUSH_CHANNELS } from '../shared/ipc-channels';

export interface NotchWindowDisplay {
	id: number;
	bounds?: Electron.Rectangle;
	workArea: Electron.Rectangle;
}

export interface NotchWindowScreen {
	getPrimaryDisplay(): NotchWindowDisplay;
	getAllDisplays?(): NotchWindowDisplay[];
	getDisplayNearestPoint?(point: { x: number; y: number }): NotchWindowDisplay;
	getCursorScreenPoint?(): { x: number; y: number };
}

export type WindowFactory = (options: BrowserWindowConstructorOptions) => BrowserWindow;

export interface NotchWindowDeps {
	screen: NotchWindowScreen;
	createWindow: WindowFactory;
}

type ScreenDeps = Pick<NotchWindowDeps, 'screen'>;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * The window never follows the content. It is a fixed, click-through canvas:
 * the 340px card plus its 10px ears and room for the shadow on each side. The
 * card grows and shrinks inside it, so nothing can be cut off mid-animation.
 */
export const NOTCH_WINDOW_WIDTH = 420;
export const NOTCH_WINDOW_HEIGHT = 540;
const NOTCH_HIDE_DELAY_MS = 250;

let pendingHide: ReturnType<typeof setTimeout> | null = null;

function clearPendingHide(): void {
	if (!pendingHide) return;
	clearTimeout(pendingHide);
	pendingHide = null;
}

function findDisplay(displayId: number | null | undefined, deps: ScreenDeps): NotchWindowDisplay | undefined {
	if (typeof displayId !== 'number' || !Number.isFinite(displayId)) return undefined;
	return deps.screen.getAllDisplays?.().find((display) => display.id === displayId);
}

export function resolveTargetDisplay(
	preferredDisplayId: number | null | undefined,
	deps: ScreenDeps,
): NotchWindowDisplay {
	return findDisplay(preferredDisplayId, deps) ?? deps.screen.getPrimaryDisplay();
}

/** The chosen display, or — on "Auto" — the one the user is working on, like `NSScreen.main`. */
export function resolveNotchDisplay(
	preferredDisplayId: number | null | undefined,
	deps: ScreenDeps,
): NotchWindowDisplay {
	const chosen = findDisplay(preferredDisplayId, deps);
	if (chosen) return chosen;
	const cursor = deps.screen.getCursorScreenPoint?.();
	const active = cursor && deps.screen.getDisplayNearestPoint?.(cursor);
	return active ?? deps.screen.getPrimaryDisplay();
}

/** Centered on the physical display so a side taskbar does not push it off-center. */
function notchCenterX(display: NotchWindowDisplay): number {
	const { x, width } = display.bounds ?? display.workArea;
	return x + width / 2;
}

export function getNotchBounds(display: NotchWindowDisplay): Electron.Rectangle {
	const { workArea } = display;
	const width = Math.min(NOTCH_WINDOW_WIDTH, workArea.width);
	const height = Math.min(NOTCH_WINDOW_HEIGHT, workArea.height);
	const centered = Math.round(notchCenterX(display) - width / 2);
	const rightmost = workArea.x + workArea.width - width;
	return { x: Math.min(Math.max(centered, workArea.x), rightmost), y: workArea.y, width, height };
}

/**
 * The widest part of the work area that shares the compact window's center and
 * top edge. The card must not move under the pointer when a preview opens,
 * otherwise the hover ends at once and the preview flaps open and shut.
 */
export function getNotchPreviewBounds(display: NotchWindowDisplay): Electron.Rectangle {
	const { workArea } = display;
	const compact = getNotchBounds(display);
	const center = compact.x + compact.width / 2;
	const halfWidth = Math.floor(Math.min(center - workArea.x, workArea.x + workArea.width - center));
	return { x: center - halfWidth, y: workArea.y, width: halfWidth * 2, height: workArea.height };
}

function displayUnderNotch(win: BrowserWindow, deps: ScreenDeps): NotchWindowDisplay {
	const { x, y, width } = win.getBounds();
	return (
		deps.screen.getDisplayNearestPoint?.({ x: Math.round(x + width / 2), y }) ?? deps.screen.getPrimaryDisplay()
	);
}

function placeNotch(win: BrowserWindow, display: NotchWindowDisplay): void {
	win.setBounds(getPreviewMode() === 'off' ? getNotchBounds(display) : getNotchPreviewBounds(display));
}

/** Re-anchors after a display or preference change; "Auto" stays on its current display. */
export function repositionNotchWindow(
	win: BrowserWindow | null,
	preferredDisplayId: number | null | undefined,
	deps: ScreenDeps,
): void {
	if (!win || win.isDestroyed()) return;
	placeNotch(win, findDisplay(preferredDisplayId, deps) ?? displayUnderNotch(win, deps));
}

/** Moves the notch to where the user is, unless they are in the middle of using it. */
export function placeNotchForArrival(
	win: BrowserWindow | null,
	preferredDisplayId: number | null | undefined,
	deps: ScreenDeps,
): void {
	if (!win || win.isDestroyed()) return;
	const inUse = win.isVisible() && (getNotchInteractive() || isNotchReplying() || getPreviewMode() !== 'off');
	if (inUse) return;
	placeNotch(win, resolveNotchDisplay(preferredDisplayId, deps));
}

export function setNotchPreviewMode(win: BrowserWindow | null, mode: NotchPreviewMode, deps: ScreenDeps): void {
	if (!win || win.isDestroyed()) return;
	const previous = getPreviewMode();
	if (mode === previous) return;
	setPreviewMode(mode);
	if ((mode === 'off') !== (previous === 'off')) placeNotch(win, displayUnderNotch(win, deps));
	syncNotchMouseInteractiveState(win);
	if (mode === 'lightbox') focusNotch(win);
	else if (previous === 'lightbox' && !isNotchReplying()) releaseNotchFocus(win);
}

export function createNotchWindow(
	getPreferredDisplayId: (() => number | null) | undefined,
	deps: NotchWindowDeps,
): BrowserWindow {
	clearPendingHide();
	resetNotchInteractiveState();

	const win = deps.createWindow({
		...getNotchBounds(resolveNotchDisplay(getPreferredDisplayId?.() ?? null, deps)),
		show: false,
		frame: false,
		transparent: true,
		backgroundColor: '#00000000',
		alwaysOnTop: true,
		skipTaskbar: true,
		resizable: false,
		focusable: false,
		hasShadow: false,
		thickFrame: false,
		webPreferences: {
			preload: path.join(__dirname, 'preload.cjs'),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
		},
	});

	win.setContentProtection(true);
	syncNotchMouseInteractiveState(win);

	const windowUrl = getWindowUrl('/notch');
	hardenWindowNavigation(win, windowUrl);
	win.loadURL(windowUrl);
	return win;
}

/** A crashed renderer never draws again, so the window is dropped and the next message builds a new one. */
export function onNotchRendererGone(win: BrowserWindow, onGone: () => void): void {
	win.webContents.on('render-process-gone', (_event, details) => {
		console.error(`[munkel] notch renderer gone (${details?.reason ?? 'unknown'}), replacing the window`);
		onGone();
		if (!win.isDestroyed()) win.destroy();
	});
}

export function showNotch(win: BrowserWindow | null): void {
	if (!win || win.isDestroyed?.()) return;
	clearPendingHide();
	win.showInactive();
}

export function requestNotchHide(win: BrowserWindow | null): void {
	if (!win || win.isDestroyed?.()) return;
	releaseNotchFocus(win);
	if (!win.webContents.isDestroyed?.()) {
		win.webContents.send(PUSH_CHANNELS.NOTCH_HIDE);
	}
	clearPendingHide();
	pendingHide = setTimeout(() => {
		pendingHide = null;
		if (!win.isDestroyed?.()) win.hide();
	}, NOTCH_HIDE_DELAY_MS);
}

export interface NotchDelivery {
	send(win: BrowserWindow, message: NotchMessage): void;
	/** True when the renderer has seen every message sent to it, so "empty" is still current. */
	isUpToDate(win: BrowserWindow | null, receivedCount: unknown): boolean;
}

export function createNotchDelivery(): NotchDelivery {
	const sentCounts = new WeakMap<BrowserWindow, number>();
	return {
		send(win, message) {
			if (win.isDestroyed() || win.webContents.isDestroyed()) return;
			sentCounts.set(win, (sentCounts.get(win) ?? 0) + 1);
			win.webContents.send(PUSH_CHANNELS.NOTCH_MESSAGE, message);
		},
		isUpToDate(win, receivedCount) {
			return win !== null && receivedCount === (sentCounts.get(win) ?? 0);
		},
	};
}
