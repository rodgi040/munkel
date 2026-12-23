import type { BrowserWindow } from 'electron';
import type { NotchMessage } from '../shared/types';

export interface NotchDispatchDeps {
	ensureNotchWindow: () => BrowserWindow;
	whenNotchReady: (win: BrowserWindow, fn: () => void) => void;
	showNotch: (win: BrowserWindow) => void;
	sendNotchMessage: (win: BrowserWindow, data: NotchMessage) => void;
}

export function showNotchMessage(
	message: NotchMessage,
	deps: NotchDispatchDeps,
	opts?: { silent?: boolean },
): void {
	const win = deps.ensureNotchWindow();
	if (message.silent) {
		deps.whenNotchReady(win, () => deps.sendNotchMessage(win, message));
		return;
	}
	const payload: NotchMessage = { ...message, silent: opts?.silent ?? false };
	deps.whenNotchReady(win, () => {
		deps.showNotch(win);
		deps.sendNotchMessage(win, payload);
	});
}
