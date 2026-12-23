import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getWindowUrl } from './window-url';
import { hardenWindowNavigation } from './window-security';
import { shouldReopenMenu } from './menu-dismiss';
import { getMenuAnchor, getMenuBounds, MENU_WINDOW_HEIGHT, MENU_WINDOW_WIDTH } from './menu-placement';
import { applyBounds } from './window-bounds';
import type { RendererReadyGate } from './window-ready';
import { PUSH_CHANNELS } from '../shared/ipc-channels';
import { debugMenu } from './logger';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let menuHiddenByBlurAt = 0;
let lastHideWasBlur = false;

export function createMenuWindow(opts: { isDismissSuppressed?: () => boolean } = {}): BrowserWindow {
	const win = new BrowserWindow({
		width: MENU_WINDOW_WIDTH,
		height: MENU_WINDOW_HEIGHT,
		show: false,
		frame: false,
		resizable: false,
		skipTaskbar: true,
		alwaysOnTop: true,
		transparent: true,
		backgroundColor: '#00000000',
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
	win.setAlwaysOnTop(true, 'pop-up-menu');

	const windowUrl = getWindowUrl('/menu');
	hardenWindowNavigation(win, windowUrl);
	win.loadURL(windowUrl);

	win.on('blur', () => {
		if (win.isDestroyed()) return;
		if (!win.isVisible()) return;
		if (opts.isDismissSuppressed?.()) return;
		menuHiddenByBlurAt = Date.now();
		lastHideWasBlur = true;
		win.hide();
	});

	return win;
}

export function toggleMenuWindow(win: BrowserWindow | null, whenReady: RendererReadyGate['whenReady']): void {
	if (!win) {
		debugMenu('toggleMenuWindow: win is null');
		return;
	}

	const visible = win.isVisible();
	debugMenu('toggleMenuWindow: visible=', visible, 'lastHideWasBlur=', lastHideWasBlur);

	if (visible) {
		win.hide();
		return;
	}

	const shouldShow = shouldReopenMenu({
		visible: false,
		lastHideWasBlur,
		hiddenByBlurAt: menuHiddenByBlurAt,
		now: Date.now(),
	});

	debugMenu('toggleMenuWindow: shouldShow=', shouldShow);

	if (shouldShow) {
		showMenuWindow(win, whenReady);
	} else {
		debugMenu('toggleMenuWindow: guard consumed, resetting lastHideWasBlur');
		lastHideWasBlur = false;
	}
}

function placeMenuWindow(win: BrowserWindow): void {
	const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
	applyBounds(win, getMenuBounds(display));
	win.webContents.send(PUSH_CHANNELS.MENU_SHOW, getMenuAnchor(display));
}

export function showMenuWindow(win: BrowserWindow | null, whenReady: RendererReadyGate['whenReady']): void {
	if (!win) return;
	debugMenu('showMenuWindow: showing and focusing');
	lastHideWasBlur = false;
	whenReady(win, () => {
		if (win.isMinimized()) win.restore();
		placeMenuWindow(win);
		win.show();
		win.focus();
	});
}
