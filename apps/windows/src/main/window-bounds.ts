import type { BrowserWindow, Rectangle } from 'electron';

/** Windows ignores size changes on a non-resizable window, so lift that briefly. */
export function applyBounds(win: BrowserWindow, bounds: Rectangle): void {
	win.setResizable(true);
	win.setBounds(bounds);
	win.setResizable(false);
}
