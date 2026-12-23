import type { BrowserWindow, Rectangle } from 'electron';

export function applyBounds(win: BrowserWindow, bounds: Rectangle): void {
	win.setResizable(true);
	win.setBounds(bounds);
	win.setResizable(false);
}
