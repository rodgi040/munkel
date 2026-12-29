import { beforeEach, describe, expect, it } from 'bun:test';
import type { NotchPreviewMode } from '../../shared/types';
import {
	resetNotchInteractiveState,
	setNotchInteractive,
	setPreviewMode,
	syncNotchMouseInteractiveState,
} from '../notch-interactive-state';

function mockNotchWindow(options: { destroyed?: boolean; visible?: boolean } = {}) {
	const calls: unknown[][] = [];
	const win = {
		isDestroyed: () => options.destroyed ?? false,
		isVisible: () => options.visible ?? true,
		setIgnoreMouseEvents: (...args: unknown[]) => calls.push(args),
	} as unknown as Electron.BrowserWindow;
	return { win, calls };
}

describe('notch-interactive-state', () => {
	beforeEach(resetNotchInteractiveState);

	const cases: Array<{ mode: NotchPreviewMode; interactive: boolean; ignore: boolean }> = [
		{ mode: 'off', interactive: false, ignore: true },
		{ mode: 'off', interactive: true, ignore: false },
		{ mode: 'hover', interactive: false, ignore: true },
		{ mode: 'hover', interactive: true, ignore: false },
		{ mode: 'lightbox', interactive: false, ignore: false },
		{ mode: 'lightbox', interactive: true, ignore: false },
	];

	it.each(cases)('preview $mode, pointer on the shape $interactive: click-through $ignore', (entry) => {
		const { win, calls } = mockNotchWindow();
		setPreviewMode(entry.mode);
		setNotchInteractive(entry.interactive);
		syncNotchMouseInteractiveState(win);
		expect(calls).toEqual([[entry.ignore, { forward: entry.ignore }]]);
	});

	it('installs no system-wide mouse hook while the notch is hidden', () => {
		const { win, calls } = mockNotchWindow({ visible: false });
		syncNotchMouseInteractiveState(win);
		expect(calls).toEqual([[true, { forward: false }]]);
	});

	it('returns to click-through after the lightbox closes and the pointer is gone', () => {
		const { win, calls } = mockNotchWindow();
		setPreviewMode('lightbox');
		syncNotchMouseInteractiveState(win);
		setPreviewMode('off');
		syncNotchMouseInteractiveState(win);
		expect(calls.map(([ignore]) => ignore)).toEqual([false, true]);
	});

	it('stays hittable when a preview ends while the pointer is still on the shape', () => {
		const { win, calls } = mockNotchWindow();
		setNotchInteractive(true);
		setPreviewMode('lightbox');
		syncNotchMouseInteractiveState(win);
		setPreviewMode('off');
		syncNotchMouseInteractiveState(win);
		expect(calls.map(([ignore]) => ignore)).toEqual([false, false]);
	});

	it('is a no-op when the window is null or destroyed', () => {
		const { win, calls } = mockNotchWindow({ destroyed: true });
		expect(() => syncNotchMouseInteractiveState(null)).not.toThrow();
		expect(() => syncNotchMouseInteractiveState(win)).not.toThrow();
		expect(calls).toHaveLength(0);
	});
});
