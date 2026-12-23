import type { BrowserWindow } from 'electron';

const POINTER_CHECK_MS = 400;

export interface NotchPointerWatch {
	setActive(active: boolean): void;
}

/**
 * Windows reports no mouse-leave when the pointer has already left by the time
 * click-through is switched off, which would leave the card open for good.
 * While the notch counts as hovered, the real cursor position settles it.
 */
export function createNotchPointerWatch(deps: {
	getWindow: () => BrowserWindow | null;
	getCursor: () => { x: number; y: number };
	onPointerLeft: () => void;
}): NotchPointerWatch {
	let timer: ReturnType<typeof setInterval> | null = null;

	function stop(): void {
		if (timer) clearInterval(timer);
		timer = null;
	}

	function check(): void {
		const win = deps.getWindow();
		if (!win || win.isDestroyed() || !win.isVisible()) {
			stop();
			return;
		}
		const { x, y, width, height } = win.getBounds();
		const cursor = deps.getCursor();
		const inside = cursor.x >= x && cursor.x < x + width && cursor.y >= y && cursor.y < y + height;
		if (!inside) deps.onPointerLeft();
	}

	return {
		setActive(active) {
			stop();
			if (active) timer = setInterval(check, POINTER_CHECK_MS);
		},
	};
}
