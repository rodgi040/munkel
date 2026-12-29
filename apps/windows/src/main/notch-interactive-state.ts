import type { BrowserWindow } from 'electron';
import type { NotchPreviewMode } from '../shared/types';

const state: { notchInteractive: boolean; replying: boolean; previewMode: NotchPreviewMode } = {
	notchInteractive: false,
	replying: false,
	previewMode: 'off',
};

export function setNotchInteractive(value: boolean): void {
	state.notchInteractive = value;
}

export function getNotchInteractive(): boolean {
	return state.notchInteractive;
}

export function setNotchReplying(value: boolean): void {
	state.replying = value;
}

export function isNotchReplying(): boolean {
	return state.replying;
}

export function setPreviewMode(value: NotchPreviewMode): void {
	state.previewMode = value;
}

export function getPreviewMode(): NotchPreviewMode {
	return state.previewMode;
}

export function resetNotchInteractiveState(): void {
	state.notchInteractive = false;
	state.replying = false;
	state.previewMode = 'off';
}

export function syncNotchMouseInteractiveState(notchWindow: BrowserWindow | null): void {
	if (!notchWindow || notchWindow.isDestroyed()) return;
	const ignore = state.previewMode !== 'lightbox' && !state.notchInteractive;
	try {
		notchWindow.setIgnoreMouseEvents(ignore, { forward: ignore && notchWindow.isVisible() });
	} catch (err) {
		console.error('[munkel] setIgnoreMouseEvents failed:', err);
	}
}
