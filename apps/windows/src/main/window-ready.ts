import type { BrowserWindow, Event } from 'electron';

export function whenWindowReady(win: BrowserWindow, run: () => void): void {
	if (win.isDestroyed()) return;
	if (win.webContents.isLoading()) {
		const onFinish = () => {
			cleanup();
			if (!win.isDestroyed()) run();
		};
		const onFail = (
			_event: Event,
			errorCode: number,
			errorDescription: string,
			_validatedURL: string,
			isMainFrame: boolean,
		) => {
			if (!isMainFrame || errorCode === -3) return;
			cleanup();
			console.error(`[munkel] window failed to load (${errorCode}): ${errorDescription}`);
			if (!win.isDestroyed()) win.destroy();
		};
		const onDestroyed = () => {
			cleanup();
		};
		const cleanup = () => {
			win.webContents.removeListener('did-finish-load', onFinish);
			win.webContents.removeListener('did-fail-load', onFail);
			win.webContents.removeListener('destroyed', onDestroyed);
		};
		win.webContents.once('did-finish-load', onFinish);
		win.webContents.on('did-fail-load', onFail);
		win.webContents.once('destroyed', onDestroyed);
		return;
	}
	run();
}

export interface RendererReadyGate {
	whenReady(win: BrowserWindow, run: () => void): void;
	markReady(win: BrowserWindow | null): void;
}

/**
 * `did-finish-load` fires before React has attached its IPC listeners, so
 * anything pushed at that moment is lost. This gate holds work back until the
 * renderer itself reports that it is listening.
 */
export function createRendererReadyGate(): RendererReadyGate {
	const ready = new WeakSet<BrowserWindow>();
	const pending = new WeakMap<BrowserWindow, Array<() => void>>();
	return {
		whenReady(win, run) {
			if (win.isDestroyed()) return;
			if (ready.has(win)) {
				run();
				return;
			}
			const queue = pending.get(win);
			if (queue) {
				queue.push(run);
				return;
			}
			pending.set(win, [run]);
			whenWindowReady(win, () => {});
		},
		markReady(win) {
			if (!win || win.isDestroyed()) return;
			ready.add(win);
			const queue = pending.get(win) ?? [];
			pending.delete(win);
			for (const run of queue) run();
		},
	};
}
