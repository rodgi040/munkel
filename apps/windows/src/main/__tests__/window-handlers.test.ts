import { describe, expect, it } from 'bun:test';
import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';
import { DEFAULT_PALETTE_HOTKEY } from '../../shared/accelerator';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import { registerWindowHandlers, type WindowHandlersDeps } from '../window-handlers';

type SenderRole = 'menu' | 'palette' | 'notch' | 'foreign' | 'null';

function createHarness(options: { isDev?: boolean; nullWindows?: boolean } = {}) {
	const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
	const called = new Map<string, number>();
	const bump = (name: string) => {
		called.set(name, (called.get(name) ?? 0) + 1);
	};

	const menuSender = { id: 'menu-wc' } as unknown as WebContents;
	const paletteSender = { id: 'palette-wc' } as unknown as WebContents;
	const notchSender = { id: 'notch-wc' } as unknown as WebContents;
	const foreignSender = { id: 'foreign-wc' } as unknown as WebContents;
	const nullSender = { id: 'null-wc' } as unknown as WebContents;

	const hiddenCalls = { menu: 0, palette: 0, notch: 0, foreign: 0 };
	const menuWindow = { hide: () => { hiddenCalls.menu += 1; } } as unknown as BrowserWindow;
	const paletteWindow = { hide: () => { hiddenCalls.palette += 1; } } as unknown as BrowserWindow;
	const notchWindow = { hide: () => { hiddenCalls.notch += 1; } } as unknown as BrowserWindow;
	const foreignWindow = { hide: () => { hiddenCalls.foreign += 1; } } as unknown as BrowserWindow;

	const senderMap = new Map<WebContents, BrowserWindow>([
		[menuSender, menuWindow],
		[paletteSender, paletteWindow],
		[notchSender, notchWindow],
		[foreignSender, foreignWindow],
	]);

	const deps: WindowHandlersDeps = {
		windows: {
			getMenuWindow: () => (options.nullWindows ? null : menuWindow),
			getPaletteWindow: () => (options.nullWindows ? null : paletteWindow),
			getNotchWindow: () => (options.nullWindows ? null : notchWindow),
			fromWebContents: (sender) => (options.nullWindows ? null : (senderMap.get(sender) ?? null)),
		},
		ipcMain: {
			handle: (channel, listener) => {
				handlers.set(channel, listener as (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown);
			},
		},
		isDev: options.isDev ?? true,
		showPalette: () => bump(IPC_CHANNELS.SHOW_PALETTE),
		toggleMenu: () => bump(IPC_CHANNELS.TOGGLE_MENU),
		setPickerOpen: () => bump(IPC_CHANNELS.MENU_PICKER_STATE),
		quitApp: () => bump(IPC_CHANNELS.QUIT_APP),
		focusNotchForReply: () => bump(IPC_CHANNELS.NOTCH_BEGIN_REPLY),
		unfocusNotchAfterReply: () => bump(IPC_CHANNELS.NOTCH_END_REPLY),
		setNotchInteractive: () => bump(IPC_CHANNELS.NOTCH_SET_INTERACTIVE),
		requestNotchHide: () => bump(IPC_CHANNELS.NOTCH_EMPTY),
		resizeNotchToContent: () => bump(IPC_CHANNELS.NOTCH_RESIZE),
		setHoverCopyActive: () => {
			bump(IPC_CHANNELS.NOTCH_SET_HOVER_COPY);
			return true;
		},
		loadFullImage: async () => {
			bump(IPC_CHANNELS.NOTCH_LOAD_FULL_IMAGE);
			return new Uint8Array([1, 2, 3]);
		},
		setNotchPreviewActive: () => bump(IPC_CHANNELS.NOTCH_SET_PREVIEW_ACTIVE),
		startGitHubLogin: () => bump(IPC_CHANNELS.START_GITHUB_LOGIN),
		cancelGitHubLogin: () => bump(IPC_CHANNELS.CANCEL_GITHUB_LOGIN),
		checkForUpdates: () => {
			bump(IPC_CHANNELS.CHECK_FOR_UPDATES);
			return { ok: true };
		},
		installUpdate: () => {
			bump(IPC_CHANNELS.INSTALL_UPDATE);
			return { ok: true };
		},
		confirmInstallUpdate: () => {
			bump(IPC_CHANNELS.CONFIRM_INSTALL_UPDATE);
			return { ok: true };
		},
		cancelInstallUpdate: () => {
			bump(IPC_CHANNELS.CANCEL_INSTALL_UPDATE);
			return { ok: true };
		},
		getLaunchAtLogin: () => {
			bump(IPC_CHANNELS.GET_LAUNCH_AT_LOGIN);
			return true;
		},
		setLaunchAtLogin: () => {
			bump(IPC_CHANNELS.SET_LAUNCH_AT_LOGIN);
			return true;
		},
		getAutoUpdateCheck: () => {
			bump(IPC_CHANNELS.GET_AUTO_UPDATE_CHECK);
			return false;
		},
		setAutoUpdateCheck: () => {
			bump(IPC_CHANNELS.SET_AUTO_UPDATE_CHECK);
			return true;
		},
		getLastPaletteTarget: () => {
			bump(IPC_CHANNELS.GET_LAST_PALETTE_TARGET);
			return { channel: 'blue-table-42', member: 'm-1' };
		},
		setLastPaletteTarget: () => bump(IPC_CHANNELS.SET_LAST_PALETTE_TARGET),
		getPaletteHotkey: () => {
			bump(IPC_CHANNELS.GET_PALETTE_HOTKEY);
			return 'Ctrl+Alt+M';
		},
		setPaletteHotkey: () => {
			bump(IPC_CHANNELS.SET_PALETTE_HOTKEY);
			return { ok: true, accelerator: 'Ctrl+Alt+K' };
		},
		getAllowInScreenshots: () => {
			bump(IPC_CHANNELS.GET_ALLOW_IN_SCREENSHOTS);
			return true;
		},
		setAllowInScreenshots: () => {
			bump(IPC_CHANNELS.SET_ALLOW_IN_SCREENSHOTS);
			return true;
		},
		getDevEchoBroadcasts: () => {
			bump(IPC_CHANNELS.GET_DEV_ECHO_BROADCASTS);
			return true;
		},
		setDevEchoBroadcasts: () => {
			bump(IPC_CHANNELS.SET_DEV_ECHO_BROADCASTS);
			return true;
		},
	};

	registerWindowHandlers(deps);

	const senderFor = (role: SenderRole): WebContents => {
		switch (role) {
			case 'menu':
				return menuSender;
			case 'palette':
				return paletteSender;
			case 'notch':
				return notchSender;
			case 'foreign':
				return foreignSender;
			case 'null':
				return nullSender;
		}
	};

	const invoke = (channel: string, role: SenderRole, ...args: unknown[]) => {
		const handler = handlers.get(channel);
		if (!handler) throw new Error(`Missing handler for ${channel}`);
		return handler({ sender: senderFor(role) } as IpcMainInvokeEvent, ...args);
	};

	return { handlers, called, hiddenCalls, invoke };
}

interface ChannelCase {
	channel: string;
	args: unknown[];
	allowedRoles: SenderRole[];
	expectedAllowedResult?: unknown;
	expectedRejectedResult?: unknown;
}

const CHANNEL_MATRIX: ChannelCase[] = [
	{ channel: IPC_CHANNELS.SHOW_PALETTE, args: [], allowedRoles: ['menu'] },
	{ channel: IPC_CHANNELS.TOGGLE_MENU, args: [], allowedRoles: ['menu', 'palette', 'notch'] },
	{ channel: IPC_CHANNELS.MENU_PICKER_STATE, args: [true], allowedRoles: ['menu'] },
	{ channel: IPC_CHANNELS.QUIT_APP, args: [], allowedRoles: ['menu'] },
	{ channel: IPC_CHANNELS.NOTCH_BEGIN_REPLY, args: [], allowedRoles: ['notch'] },
	{ channel: IPC_CHANNELS.NOTCH_END_REPLY, args: [], allowedRoles: ['notch'] },
	{ channel: IPC_CHANNELS.NOTCH_SET_INTERACTIVE, args: [true], allowedRoles: ['notch'] },
	{ channel: IPC_CHANNELS.NOTCH_EMPTY, args: [], allowedRoles: ['notch'] },
	{ channel: IPC_CHANNELS.NOTCH_RESIZE, args: [120], allowedRoles: ['notch'] },
	{
		channel: IPC_CHANNELS.NOTCH_SET_HOVER_COPY,
		args: [true],
		allowedRoles: ['notch'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
	{
		channel: IPC_CHANNELS.NOTCH_LOAD_FULL_IMAGE,
		args: ['blue-table-42', 'r2-key'],
		allowedRoles: ['notch'],
		expectedAllowedResult: { ok: true, data: 'AQID' },
		expectedRejectedResult: { ok: false },
	},
	{ channel: IPC_CHANNELS.NOTCH_SET_PREVIEW_ACTIVE, args: [true], allowedRoles: ['notch'] },
	{ channel: IPC_CHANNELS.START_GITHUB_LOGIN, args: [], allowedRoles: ['menu'] },
	{ channel: IPC_CHANNELS.CANCEL_GITHUB_LOGIN, args: [], allowedRoles: ['menu'] },
	{
		channel: IPC_CHANNELS.CHECK_FOR_UPDATES,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: { ok: true },
		expectedRejectedResult: { ok: false },
	},
	{
		channel: IPC_CHANNELS.INSTALL_UPDATE,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: { ok: true },
		expectedRejectedResult: { ok: false },
	},
	{
		channel: IPC_CHANNELS.CONFIRM_INSTALL_UPDATE,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: { ok: true },
		expectedRejectedResult: { ok: false },
	},
	{
		channel: IPC_CHANNELS.CANCEL_INSTALL_UPDATE,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: { ok: true },
		expectedRejectedResult: { ok: false },
	},
	{
		channel: IPC_CHANNELS.GET_LAUNCH_AT_LOGIN,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
	{
		channel: IPC_CHANNELS.SET_LAUNCH_AT_LOGIN,
		args: [true],
		allowedRoles: ['menu'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
	{
		channel: IPC_CHANNELS.GET_AUTO_UPDATE_CHECK,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: false,
		expectedRejectedResult: true,
	},
	{
		channel: IPC_CHANNELS.SET_AUTO_UPDATE_CHECK,
		args: [false],
		allowedRoles: ['menu'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
	{
		channel: IPC_CHANNELS.GET_LAST_PALETTE_TARGET,
		args: [],
		allowedRoles: ['palette'],
		expectedAllowedResult: { channel: 'blue-table-42', member: 'm-1' },
		expectedRejectedResult: { channel: null, member: null },
	},
	{ channel: IPC_CHANNELS.SET_LAST_PALETTE_TARGET, args: [{ channel: 'c', member: null }], allowedRoles: ['palette'] },
	{
		channel: IPC_CHANNELS.GET_PALETTE_HOTKEY,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: 'Ctrl+Alt+M',
		expectedRejectedResult: DEFAULT_PALETTE_HOTKEY,
	},
	{
		channel: IPC_CHANNELS.SET_PALETTE_HOTKEY,
		args: ['Ctrl+Alt+K'],
		allowedRoles: ['menu'],
		expectedAllowedResult: { ok: true, accelerator: 'Ctrl+Alt+K' },
		expectedRejectedResult: { ok: false, accelerator: 'Ctrl+Alt+M', error: 'registration-failed' },
	},
	{
		channel: IPC_CHANNELS.GET_ALLOW_IN_SCREENSHOTS,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
	{
		channel: IPC_CHANNELS.SET_ALLOW_IN_SCREENSHOTS,
		args: [true],
		allowedRoles: ['menu'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
	{
		channel: IPC_CHANNELS.GET_DEV_ECHO_BROADCASTS,
		args: [],
		allowedRoles: ['menu'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
	{
		channel: IPC_CHANNELS.SET_DEV_ECHO_BROADCASTS,
		args: [true],
		allowedRoles: ['menu'],
		expectedAllowedResult: true,
		expectedRejectedResult: false,
	},
];

describe('window-handlers sender matrix', () => {
	const roles: SenderRole[] = ['menu', 'palette', 'notch', 'foreign', 'null'];

	it('registers all 33 window-scoped IPC channels', () => {
		const h = createHarness();
		expect(h.handlers.size).toBe(33);
	});

	it.each(CHANNEL_MATRIX)(
		'enforces sender guard for $channel across all roles and null window state',
		async (entry) => {
			for (const role of roles) {
				const h = createHarness();
				const result = await h.invoke(entry.channel, role, ...entry.args);
				const shouldAllow = entry.allowedRoles.includes(role);
				expect(h.called.get(entry.channel) ?? 0).toBe(shouldAllow ? 1 : 0);
				if (shouldAllow && entry.expectedAllowedResult !== undefined) {
					expect(result).toEqual(entry.expectedAllowedResult);
				}
				if (!shouldAllow && entry.expectedRejectedResult !== undefined) {
					expect(result).toEqual(entry.expectedRejectedResult);
				}
			}

			const nullWindowHarness = createHarness({ nullWindows: true });
			for (const role of roles) {
				const result = await nullWindowHarness.invoke(entry.channel, role, ...entry.args);
				expect(nullWindowHarness.called.get(entry.channel) ?? 0).toBe(0);
				if (entry.expectedRejectedResult !== undefined) {
					expect(result).toEqual(entry.expectedRejectedResult);
				}
			}
		},
	);

	it('resolves GET_WINDOW_TYPE and HIDE_WINDOW across all roles and null window state', async () => {
		const h = createHarness();
		expect(await h.invoke(IPC_CHANNELS.GET_WINDOW_TYPE, 'menu')).toBe('menu');
		expect(await h.invoke(IPC_CHANNELS.GET_WINDOW_TYPE, 'palette')).toBe('palette');
		expect(await h.invoke(IPC_CHANNELS.GET_WINDOW_TYPE, 'notch')).toBe('notch');
		expect(await h.invoke(IPC_CHANNELS.GET_WINDOW_TYPE, 'foreign')).toBe('menu');
		expect(await h.invoke(IPC_CHANNELS.GET_WINDOW_TYPE, 'null')).toBe('menu');

		await h.invoke(IPC_CHANNELS.HIDE_WINDOW, 'menu');
		await h.invoke(IPC_CHANNELS.HIDE_WINDOW, 'palette');
		await h.invoke(IPC_CHANNELS.HIDE_WINDOW, 'notch');
		await h.invoke(IPC_CHANNELS.HIDE_WINDOW, 'foreign');
		await h.invoke(IPC_CHANNELS.HIDE_WINDOW, 'null');
		expect(h.hiddenCalls).toEqual({ menu: 1, palette: 1, notch: 1, foreign: 0 });

		const nullH = createHarness({ nullWindows: true });
		expect(await nullH.invoke(IPC_CHANNELS.GET_WINDOW_TYPE, 'menu')).toBe('menu');
		expect(await nullH.invoke(IPC_CHANNELS.GET_WINDOW_TYPE, 'notch')).toBe('menu');
		await nullH.invoke(IPC_CHANNELS.HIDE_WINDOW, 'menu');
		expect(nullH.hiddenCalls).toEqual({ menu: 0, palette: 0, notch: 0, foreign: 0 });
	});

	it('returns GET_IS_DEV matching isDev and gates dev-only channels when !isDev', async () => {
		const devHarness = createHarness({ isDev: true });
		expect(await devHarness.invoke(IPC_CHANNELS.GET_IS_DEV, 'menu')).toBe(true);
		expect(await devHarness.invoke(IPC_CHANNELS.GET_IS_DEV, 'foreign')).toBe(true);

		const prodHarness = createHarness({ isDev: false });
		expect(await prodHarness.invoke(IPC_CHANNELS.GET_IS_DEV, 'menu')).toBe(false);
		expect(await prodHarness.invoke(IPC_CHANNELS.GET_IS_DEV, 'foreign')).toBe(false);

		const devChannels = [
			{ channel: IPC_CHANNELS.GET_ALLOW_IN_SCREENSHOTS, args: [] },
			{ channel: IPC_CHANNELS.SET_ALLOW_IN_SCREENSHOTS, args: [true] },
			{ channel: IPC_CHANNELS.GET_DEV_ECHO_BROADCASTS, args: [] },
			{ channel: IPC_CHANNELS.SET_DEV_ECHO_BROADCASTS, args: [true] },
		];

		for (const { channel, args } of devChannels) {
			for (const role of roles) {
				expect(await prodHarness.invoke(channel, role, ...args)).toBe(false);
				expect(prodHarness.called.get(channel) ?? 0).toBe(0);
			}
		}
	});
});
