import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getWindowUrl } from './window-url';
import { applyBounds } from './window-bounds';
import { hardenWindowNavigation } from './window-security';
import {
	resolveTargetDisplay,
	type NotchWindowDeps,
	type NotchWindowDisplay,
} from './notch-window';
import { PUSH_CHANNELS } from '../shared/ipc-channels';

export type PaletteWindowDeps = NotchWindowDeps;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 420px panel plus 32px on each side for its shadow. */
export const PALETTE_WINDOW_WIDTH = 484;
export const PALETTE_WINDOW_HEIGHT = 600;
/** Room above the panel, matches the top padding of `.palette-stage`. */
const PALETTE_TOP_GUTTER = 24;
/**
 * The panel hangs from a fixed line instead of being centered: its height
 * follows the content, and a centered panel would jump while you type.
 */
const PANEL_TOP_SHARE = 0.32;

function createElectronWindow(
	options: BrowserWindowConstructorOptions,
	deps: Pick<PaletteWindowDeps, 'createWindow'>,
): BrowserWindow {
	return deps.createWindow(options);
}

export function getPaletteBounds({ workArea }: NotchWindowDisplay): Rectangle {
	const width = Math.min(PALETTE_WINDOW_WIDTH, workArea.width);
	const height = Math.min(PALETTE_WINDOW_HEIGHT, workArea.height);
	const preferredTop = Math.round(workArea.height * PANEL_TOP_SHARE) - PALETTE_TOP_GUTTER;
	return {
		x: Math.round(workArea.x + (workArea.width - width) / 2),
		y: workArea.y + Math.max(0, Math.min(preferredTop, workArea.height - height)),
		width,
		height,
	};
}

export function positionPaletteWindow(
	win: BrowserWindow | null,
	preferredDisplayId: number | null | undefined,
	deps: Pick<PaletteWindowDeps, 'screen'>,
): void {
	if (!win || win.isDestroyed()) return;
	applyBounds(win, getPaletteBounds(resolveTargetDisplay(preferredDisplayId, deps)));
}

export function createPaletteWindow(
	getPreferredDisplayId: (() => number | null) | undefined,
	deps: PaletteWindowDeps,
	opts: { isDismissSuppressed?: () => boolean } = {},
): BrowserWindow {
	const win = createElectronWindow(
		{
			width: PALETTE_WINDOW_WIDTH,
			height: PALETTE_WINDOW_HEIGHT,
			show: false,
			frame: false,
			transparent: true,
			backgroundColor: '#00000000',
			alwaysOnTop: true,
			skipTaskbar: true,
			resizable: false,
			// The panel is smaller than the window, so it draws its own shadow.
			hasShadow: false,
			thickFrame: false,
			webPreferences: {
				preload: path.join(__dirname, 'preload.cjs'),
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true,
			},
		},
		deps,
	);

	win.setContentProtection(true);
	positionPaletteWindow(win, getPreferredDisplayId?.() ?? null, deps);

	const windowUrl = getWindowUrl('/palette');
	hardenWindowNavigation(win, windowUrl);
	win.loadURL(windowUrl);
	win.on('blur', () => {
		if (win.isDestroyed() || !win.isVisible() || opts.isDismissSuppressed?.()) return;
		hidePalette(win);
	});
	return win;
}

let pendingPaletteHide: ReturnType<typeof setTimeout> | null = null;

function clearPendingPaletteHide(): void {
	if (!pendingPaletteHide) return;
	clearTimeout(pendingPaletteHide);
	pendingPaletteHide = null;
}

export function showPalette(win: BrowserWindow | null): void {
	if (!win || win.isDestroyed()) return;
	clearPendingPaletteHide();
	win.show();
	win.focus();
	if (!win.webContents.isDestroyed?.()) {
		win.webContents.send(PUSH_CHANNELS.PALETTE_SHOW);
	}
}

export function hidePalette(win: BrowserWindow | null): void {
	if (!win || win.isDestroyed()) return;
	clearPendingPaletteHide();
	if (!win.webContents.isDestroyed?.()) {
		win.webContents.send(PUSH_CHANNELS.PALETTE_HIDE);
	}
	pendingPaletteHide = setTimeout(() => {
		pendingPaletteHide = null;
		if (!win.isDestroyed()) win.hide();
	}, 150);
}
