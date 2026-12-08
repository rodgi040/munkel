import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getWindowUrl } from './window-url';
import { hardenWindowNavigation } from './window-security';
import { PUSH_CHANNELS } from '../shared/ipc-channels';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PALETTE_WIDTH = 640;
const PALETTE_HEIGHT = 440;

export function createPaletteWindow(): BrowserWindow {
	const { width, height } = screen.getPrimaryDisplay().workAreaSize;

	const win = new BrowserWindow({
		width: PALETTE_WIDTH,
		height: PALETTE_HEIGHT,
		show: false,
		frame: false,
		transparent: true,
		backgroundColor: '#00000000',
		alwaysOnTop: true,
		skipTaskbar: true,
		resizable: false,
		hasShadow: true,
		thickFrame: true,
		webPreferences: {
			preload: path.join(__dirname, 'preload.cjs'),
			contextIsolation: true,
			nodeIntegration: false,
		},
	});

	win.setContentProtection(true);

	const x = Math.round((width - PALETTE_WIDTH) / 2);
	const y = Math.round((height - PALETTE_HEIGHT) / 2);
	win.setPosition(x, y);

	const windowUrl = getWindowUrl('/palette');
	hardenWindowNavigation(win, windowUrl);
	win.loadURL(windowUrl);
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
	win.webContents.send(PUSH_CHANNELS.PALETTE_SHOW);
}

export function hidePalette(win: BrowserWindow | null): void {
	if (!win || win.isDestroyed()) return;
	clearPendingPaletteHide();
	win.webContents.send('palette-hide');
	pendingPaletteHide = setTimeout(() => {
		pendingPaletteHide = null;
		if (!win.isDestroyed()) win.hide();
	}, 150);
}
