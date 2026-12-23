import type { BrowserWindow } from 'electron';

const POINTER_CHECK_MS = 400;

export interface NotchPointerWatch {
	setActive(active: boolean): void;
}

export function createNotchPointerWatch(deps: {
	getWindow: () => BrowserWindow | null;
	getCursor: () => { x: number; y: number };
	onPointer: (positionInWindow: { x: number; y: number }) => void;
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
		const { x, y } = win.getBounds();
		const cursor = deps.getCursor();
		deps.onPointer({ x: cursor.x - x, y: cursor.y - y });
	}

	return {
		setActive(active) {
			stop();
			if (active) timer = setInterval(check, POINTER_CHECK_MS);
		},
	};
}
