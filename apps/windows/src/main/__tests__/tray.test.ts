import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import fs from 'node:fs';
import type { Tray } from 'electron';
import type { UpdatePhase } from '../../shared/types';

const createdIcons: string[] = [];

const mockDisplay = {
	id: 1,
	workArea: { x: 0, y: 0, width: 1920, height: 1040 },
	workAreaSize: { width: 1440, height: 1040 },
};

mock.module('electron', () => ({
	app: { on: () => {} },
	BrowserWindow: class BrowserWindow {},
	clipboard: { readImage: () => ({ isEmpty: () => true }) },
	dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
	ipcMain: { handle: () => {} },
	Menu: { buildFromTemplate: () => ({}) },
	nativeImage: {
		createFromPath: (iconPath: string) => {
			createdIcons.push(iconPath);
			return { isEmpty: () => false, path: iconPath };
		},
	},
	Tray: class MockTray {},
	screen: {
		getPrimaryDisplay: () => mockDisplay,
		getDisplayNearestPoint: () => mockDisplay,
		getAllDisplays: () => [mockDisplay],
	},
}));

const { isUpdateBadgePhase, setTrayUpdateBadge } = await import('../tray');

describe('tray update badge (M3)', () => {
	const originalExistsSync = fs.existsSync;

	beforeEach(() => {
		fs.existsSync = ((p: fs.PathLike) => {
			const str = String(p);
			if (str.includes('src\\assets\\') || str.includes('src/assets/')) {
				return originalExistsSync(str.replace(/src[/\\]assets/, 'assets'));
			}
			return originalExistsSync(p);
		}) as typeof fs.existsSync;
	});

	afterEach(() => {
		fs.existsSync = originalExistsSync;
	});
	it('flags available, downloaded, and confirm phases as badge-worthy', () => {
		const badgePhases: UpdatePhase[] = ['available', 'downloaded', 'confirm'];
		const nonBadgePhases: UpdatePhase[] = ['idle', 'checking', 'downloading', 'error'];

		for (const phase of badgePhases) {
			expect(isUpdateBadgePhase(phase)).toBe(true);
		}
		for (const phase of nonBadgePhases) {
			expect(isUpdateBadgePhase(phase)).toBe(false);
		}
	});

	it('switches between badged and unbadged tray icons only when badge state changes', () => {
		const setImages: unknown[] = [];
		const tray = {
			isDestroyed: () => false,
			setImage: (img: unknown) => setImages.push(img),
		} as unknown as Tray;

		setTrayUpdateBadge(tray, 'available');
		expect(setImages).toHaveLength(1);
		expect((setImages[0] as { path: string }).path).toMatch(/tray-icon-badge/);

		setTrayUpdateBadge(tray, 'downloaded');
		expect(setImages).toHaveLength(1);

		setTrayUpdateBadge(tray, 'idle');
		expect(setImages).toHaveLength(2);
		expect((setImages[1] as { path: string }).path).not.toMatch(/tray-icon-badge/);
	});

	it('is a no-op for null or destroyed trays', () => {
		const setImages: unknown[] = [];
		const destroyedTray = {
			isDestroyed: () => true,
			setImage: (img: unknown) => setImages.push(img),
		} as unknown as Tray;

		setTrayUpdateBadge(null, 'available');
		setTrayUpdateBadge(destroyedTray, 'available');
		expect(setImages).toHaveLength(0);
	});
});
