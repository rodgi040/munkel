import { globalShortcut } from 'electron';

export function unregisterShortcuts(): void {
	globalShortcut.unregisterAll();
}

