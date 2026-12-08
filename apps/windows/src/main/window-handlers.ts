import type { BrowserWindow, IpcMain, IpcMainInvokeEvent, WebContents } from 'electron';
import { createSessionSenderGuards, type SessionWindowGetters } from './session-handlers';
import { DEFAULT_PALETTE_HOTKEY } from '../shared/accelerator';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import type { WindowType } from '../shared/types';
import type { PaletteHotkeyResult } from './palette-hotkey';

export interface WindowHandlersDeps {
	windows: SessionWindowGetters & {
		fromWebContents: (sender: WebContents) => BrowserWindow | null;
	};
	ipcMain: Pick<IpcMain, 'handle'>;
	isDev: boolean;
	showPalette: () => void;
	toggleMenu: () => void;
	setPickerOpen: (open: boolean) => void;
	quitApp: () => void;
	focusNotchForReply: () => void;
	unfocusNotchAfterReply: () => void;
	setNotchInteractive: (interactive: boolean) => void;
	requestNotchHide: () => void;
	resizeNotchToContent: (contentHeight: number) => void;
	setHoverCopyActive: (active: boolean) => boolean;
	loadFullImage: (group: string, r2Key: string) => Promise<Uint8Array | null>;
	setNotchPreviewActive: (active: boolean) => void;
	startGitHubLogin: () => void;
	cancelGitHubLogin: () => void;
	checkForUpdates: () => { ok: boolean } | Promise<{ ok: boolean }>;
	installUpdate: () => { ok: boolean } | Promise<{ ok: boolean }>;
	confirmInstallUpdate: () => { ok: boolean } | Promise<{ ok: boolean }>;
	cancelInstallUpdate: () => { ok: boolean } | Promise<{ ok: boolean }>;
	getLaunchAtLogin: () => boolean;
	setLaunchAtLogin: (enabled: boolean) => boolean;
	getAutoUpdateCheck: () => boolean;
	setAutoUpdateCheck: (enabled: boolean) => boolean;
	getLastPaletteTarget: () => { channel: string | null; member: string | null };
	setLastPaletteTarget: (target: unknown) => void;
	getPaletteHotkey: () => string | null;
	setPaletteHotkey: (accelerator: unknown) => PaletteHotkeyResult;
	getAllowInScreenshots: () => boolean;
	setAllowInScreenshots: (enabled: boolean) => boolean;
	getDevEchoBroadcasts: () => boolean;
	setDevEchoBroadcasts: (enabled: boolean) => boolean;
}

export function registerWindowHandlers(deps: WindowHandlersDeps): void {
	const { isMenuSender, isAppWindowSender } = createSessionSenderGuards(deps.windows);
	const resolveWindow = deps.windows.fromWebContents;
	const isNotchSender = (sender: WebContents): boolean => {
		const notch = deps.windows.getNotchWindow();
		return notch !== null && resolveWindow(sender) === notch;
	};
	const isPaletteSender = (sender: WebContents): boolean => {
		const palette = deps.windows.getPaletteWindow();
		return palette !== null && resolveWindow(sender) === palette;
	};
	const getWindowType = (sender: WebContents): WindowType => {
		const win = resolveWindow(sender);
		if (win !== null) {
			if (win === deps.windows.getMenuWindow()) return 'menu';
			if (win === deps.windows.getNotchWindow()) return 'notch';
			if (win === deps.windows.getPaletteWindow()) return 'palette';
		}
		return 'menu';
	};

	const { ipcMain } = deps;

	ipcMain.handle(IPC_CHANNELS.GET_WINDOW_TYPE, (event: IpcMainInvokeEvent) => getWindowType(event.sender));
	ipcMain.handle(IPC_CHANNELS.HIDE_WINDOW, (event: IpcMainInvokeEvent) => {
		if (!isAppWindowSender(event.sender)) return;
		resolveWindow(event.sender)?.hide();
	});
	ipcMain.handle(IPC_CHANNELS.SHOW_PALETTE, (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		deps.showPalette();
	});
	ipcMain.handle(IPC_CHANNELS.TOGGLE_MENU, (event: IpcMainInvokeEvent) => {
		if (!isAppWindowSender(event.sender)) return;
		deps.toggleMenu();
	});
	ipcMain.handle(IPC_CHANNELS.MENU_PICKER_STATE, (event: IpcMainInvokeEvent, open: boolean) => {
		if (!isMenuSender(event.sender)) return;
		deps.setPickerOpen(!!open);
	});
	ipcMain.handle(IPC_CHANNELS.QUIT_APP, (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		deps.quitApp();
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_BEGIN_REPLY, (event) => {
		if (!isNotchSender(event.sender)) return;
		deps.focusNotchForReply();
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_END_REPLY, (event) => {
		if (!isNotchSender(event.sender)) return;
		deps.unfocusNotchAfterReply();
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_SET_INTERACTIVE, (event, interactive: boolean) => {
		if (!isNotchSender(event.sender)) return;
		deps.setNotchInteractive(!!interactive);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_EMPTY, (event) => {
		if (!isNotchSender(event.sender)) return;
		deps.requestNotchHide();
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_RESIZE, (event, contentHeight: number) => {
		if (!isNotchSender(event.sender)) return;
		deps.resizeNotchToContent(contentHeight);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_SET_HOVER_COPY, (event, active: boolean) => {
		if (!isNotchSender(event.sender)) {
			console.warn('[munkel] rejected notch-set-hover-copy from non-notch sender');
			return false;
		}
		return deps.setHoverCopyActive(!!active);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_LOAD_FULL_IMAGE, async (event, group: string, r2Key: string) => {
		if (!isNotchSender(event.sender)) {
			console.warn('[munkel] rejected notch-load-full-image from non-notch sender');
			return { ok: false };
		}
		const bytes = await deps.loadFullImage(group, r2Key);
		if (!bytes) return { ok: false };
		return { ok: true, data: Buffer.from(bytes).toString('base64') };
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_SET_PREVIEW_ACTIVE, (event, active: boolean) => {
		if (!isNotchSender(event.sender)) return;
		deps.setNotchPreviewActive(!!active);
	});
	ipcMain.handle(IPC_CHANNELS.START_GITHUB_LOGIN, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		deps.startGitHubLogin();
	});
	ipcMain.handle(IPC_CHANNELS.CANCEL_GITHUB_LOGIN, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		deps.cancelGitHubLogin();
	});
	ipcMain.handle(IPC_CHANNELS.CHECK_FOR_UPDATES, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return deps.checkForUpdates();
	});
	ipcMain.handle(IPC_CHANNELS.INSTALL_UPDATE, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return deps.installUpdate();
	});
	ipcMain.handle(IPC_CHANNELS.CONFIRM_INSTALL_UPDATE, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return deps.confirmInstallUpdate();
	});
	ipcMain.handle(IPC_CHANNELS.CANCEL_INSTALL_UPDATE, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return deps.cancelInstallUpdate();
	});
	ipcMain.handle(IPC_CHANNELS.GET_LAUNCH_AT_LOGIN, (event) => {
		if (!isMenuSender(event.sender)) return false;
		return deps.getLaunchAtLogin();
	});
	ipcMain.handle(IPC_CHANNELS.SET_LAUNCH_AT_LOGIN, (event, enabled: boolean) => {
		if (!isMenuSender(event.sender)) return false;
		return deps.setLaunchAtLogin(enabled);
	});
	ipcMain.handle(IPC_CHANNELS.GET_AUTO_UPDATE_CHECK, (event) => {
		if (!isMenuSender(event.sender)) return true;
		return deps.getAutoUpdateCheck();
	});
	ipcMain.handle(IPC_CHANNELS.SET_AUTO_UPDATE_CHECK, (event, enabled: boolean) => {
		if (!isMenuSender(event.sender)) return false;
		return deps.setAutoUpdateCheck(!!enabled);
	});
	ipcMain.handle(IPC_CHANNELS.GET_LAST_PALETTE_TARGET, (event) => {
		if (!isPaletteSender(event.sender)) return { channel: null, member: null };
		return deps.getLastPaletteTarget();
	});
	ipcMain.handle(IPC_CHANNELS.SET_LAST_PALETTE_TARGET, (event, target: unknown) => {
		if (!isPaletteSender(event.sender)) {
			console.warn('[munkel] rejected set-last-palette-target from non-palette sender');
			return;
		}
		deps.setLastPaletteTarget(target);
	});
	ipcMain.handle(IPC_CHANNELS.GET_PALETTE_HOTKEY, (event) => {
		if (!isMenuSender(event.sender)) return DEFAULT_PALETTE_HOTKEY;
		return deps.getPaletteHotkey();
	});
	ipcMain.handle(IPC_CHANNELS.SET_PALETTE_HOTKEY, (event, accelerator: unknown) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-palette-hotkey from non-menu sender');
			return { ok: false, accelerator: deps.getPaletteHotkey(), error: 'registration-failed' };
		}
		return deps.setPaletteHotkey(accelerator);
	});
	ipcMain.handle(IPC_CHANNELS.GET_IS_DEV, () => deps.isDev);
	ipcMain.handle(IPC_CHANNELS.GET_ALLOW_IN_SCREENSHOTS, (event) => {
		if (!deps.isDev) return false;
		if (!isMenuSender(event.sender)) return false;
		return deps.getAllowInScreenshots();
	});
	ipcMain.handle(IPC_CHANNELS.SET_ALLOW_IN_SCREENSHOTS, (event, enabled: boolean) => {
		if (!deps.isDev) return false;
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-allow-in-screenshots from non-menu sender');
			return false;
		}
		return deps.setAllowInScreenshots(!!enabled);
	});
	ipcMain.handle(IPC_CHANNELS.GET_DEV_ECHO_BROADCASTS, (event) => {
		if (!deps.isDev) return false;
		if (!isMenuSender(event.sender)) return false;
		return deps.getDevEchoBroadcasts();
	});
	ipcMain.handle(IPC_CHANNELS.SET_DEV_ECHO_BROADCASTS, (event, enabled: boolean) => {
		if (!deps.isDev) return false;
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-dev-echo-broadcasts from non-menu sender');
			return false;
		}
		return deps.setDevEchoBroadcasts(!!enabled);
	});
}
