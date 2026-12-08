import * as electron from 'electron';
import type {
	BrowserWindow,
	IpcMainInvokeEvent,
	NativeImage,
	OpenDialogOptions,
	OpenDialogReturnValue,
	WebContents,
} from 'electron';
import { rmdirSync, unlinkSync } from 'node:fs';
import { lstat, mkdtemp, readdir, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clampMessageText } from '@munkel/shared-wire/message-limits';
import type { AppState } from './session-store';
import type { GitHubLoginService } from './github-login';
import type { PresenceMonitor } from './presence-monitor';
import type { PresenceStatus } from '../shared/types';
import {
	addOwnedClipboardTempPath,
	cleanupClipboardTempPaths,
	createClipboardTempDir,
	discardClipboardTempPath,
	removeOwnedClipboardTempFilesSync,
	saveClipboardImageToTemp,
	sweepClipboardTempFiles,
} from './clipboard-image-save';
import { IPC_CHANNELS } from '../shared/ipc-channels';

const MAX_AVATAR_DATA_CHARS = 256 * 1024;

export interface SessionWindowGetters {
	getMenuWindow: () => BrowserWindow | null;
	getPaletteWindow: () => BrowserWindow | null;
	getNotchWindow: () => BrowserWindow | null;
	fromWebContents?: (sender: WebContents) => BrowserWindow | null;
}

export interface SessionSenderGuards {
	isMenuSender: (sender: WebContents) => boolean;
	isNotchSender: (sender: WebContents) => boolean;
	isImagePasteSender: (sender: WebContents) => boolean;
	isAppWindowSender: (sender: WebContents) => boolean;
}

export function createSessionSenderGuards(windows: SessionWindowGetters): SessionSenderGuards {
	const resolveWindow = windows.fromWebContents ?? ((sender: WebContents) => electron.BrowserWindow.fromWebContents(sender));
	const isMenuSender = (sender: WebContents): boolean => {
		const menu = windows.getMenuWindow();
		return menu !== null && resolveWindow(sender) === menu;
	};
	const isNotchSender = (sender: WebContents): boolean => {
		const notch = windows.getNotchWindow();
		return notch !== null && resolveWindow(sender) === notch;
	};
	const isImagePasteSender = (sender: WebContents): boolean => {
		const win = resolveWindow(sender);
		if (win === null) return false;
		const menu = windows.getMenuWindow();
		const palette = windows.getPaletteWindow();
		return (menu !== null && win === menu) || (palette !== null && win === palette);
	};
	const isAppWindowSender = (sender: WebContents): boolean => {
		const win = resolveWindow(sender);
		if (win === null) return false;
		const menu = windows.getMenuWindow();
		const palette = windows.getPaletteWindow();
		const notch = windows.getNotchWindow();
		return (
			(menu !== null && win === menu) ||
			(palette !== null && win === palette) ||
			(notch !== null && win === notch)
		);
	};
	return { isMenuSender, isNotchSender, isImagePasteSender, isAppWindowSender };
}

function isPresenceStatus(value: unknown): value is PresenceStatus {
	return value === 'online' || value === 'dnd' || value === 'away';
}

export interface SessionHandlerOptions {
	isImagePasteSender?: (sender: WebContents) => boolean;
	isMenuSender?: (sender: WebContents) => boolean;
	isNotchSender?: (sender: WebContents) => boolean;
	isAppWindowSender?: (sender: WebContents) => boolean;
	windows?: SessionWindowGetters;
	ipcMain?: {
		handle: (channel: string, listener: (event: IpcMainInvokeEvent, ...args: never[]) => unknown) => void;
	};
	app?: {
		on: (event: 'will-quit', listener: () => void) => void;
	};
	dialog?: {
		showOpenDialog: (options: OpenDialogOptions) => Promise<OpenDialogReturnValue>;
	};
	clipboard?: {
		readImage: () => NativeImage;
	};
}

export function registerSessionHandlers(
	appState: AppState,
	githubLoginService: GitHubLoginService,
	presenceMonitor: PresenceMonitor,
	options: SessionHandlerOptions,
): void {
	const guards = options.windows ? createSessionSenderGuards(options.windows) : null;
	const isMenuSender = options.isMenuSender ?? guards?.isMenuSender ?? (() => false);
	const isNotchSender = options.isNotchSender ?? guards?.isNotchSender ?? (() => false);
	const isImagePasteSender = options.isImagePasteSender ?? guards?.isImagePasteSender ?? (() => false);
	const isAppWindowSender = options.isAppWindowSender ?? guards?.isAppWindowSender ?? (() => false);
	const ipcMainImpl = options.ipcMain ?? electron.ipcMain;
	const appImpl = options.app ?? electron.app;
	const dialogImpl = options.dialog ?? electron.dialog;
	const clipboardImpl = options.clipboard ?? electron.clipboard;

	const ownedClipboardTempPaths = new Set<string>();
	const privateDirs = new Set<string>();
	const clipboardTempDir = createClipboardTempDir({ tmpdir: () => os.tmpdir(), join: path.join, mkdtemp });

	appImpl.on('will-quit', () => {
		removeOwnedClipboardTempFilesSync(ownedClipboardTempPaths, privateDirs, {
			unlinkSync,
			rmdirSync,
			resolve: path.resolve,
			sep: path.sep,
		});
	});

	void sweepClipboardTempFiles({ tmpdir: () => os.tmpdir(), join: path.join, readdir, stat, lstat, unlink, rmdir });

	ipcMainImpl.handle(IPC_CHANNELS.JOIN_CIRCLE, async (event, code: string, relayUrl?: string) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected join-circle from unauthorized sender');
			return;
		}
		await appState.joinCircle(code, relayUrl);
	});

	ipcMainImpl.handle(IPC_CHANNELS.LEAVE_CIRCLE, async (event, code: string) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected leave-circle from unauthorized sender');
			return;
		}
		await appState.leaveCircle(code);
	});

	ipcMainImpl.handle(IPC_CHANNELS.SEND_CHAT, async (event, code: string, text: string, to?: string) => {
		if (!isAppWindowSender(event.sender)) {
			console.warn('[munkel] rejected send-chat from unauthorized sender');
			return { ok: false, error: 'Not allowed from this window' };
		}
		const source = isNotchSender(event.sender) ? 'notch-reply' : 'gui';
		return appState.sendChat(code, text, to, source);
	});

	ipcMainImpl.handle(IPC_CHANNELS.SEND_IMAGES, async (event, code: string, paths: string[], caption: string, to?: string) => {
		if (!isImagePasteSender(event.sender)) {
			console.warn('[munkel] rejected send-images from unauthorized sender');
			return { ok: false, error: 'Not allowed from this window' };
		}
		const result = await appState.sendImages(code, paths, caption, to, 'gui');
		if (result.ok) {
			await cleanupClipboardTempPaths(paths, ownedClipboardTempPaths, {
				unlink,
				rootDirs: () => privateDirs,
				resolve: path.resolve,
				sep: path.sep,
			});
		}
		return result;
	});

	ipcMainImpl.handle(IPC_CHANNELS.UPDATE_PROFILE, async (event, displayName: unknown, avatar?: unknown) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected update-profile from unauthorized sender');
			return;
		}
		if (typeof displayName !== 'string') {
			console.warn('[munkel] rejected update-profile with non-string displayName');
			return;
		}
		if (avatar !== undefined && (typeof avatar !== 'string' || avatar.length > MAX_AVATAR_DATA_CHARS)) {
			console.warn('[munkel] rejected update-profile with invalid avatar');
			return;
		}
		const safeDisplayName = clampMessageText(displayName);
		appState.updateIdentity(avatar === undefined ? { displayName: safeDisplayName } : { displayName: safeDisplayName, avatar });
	});

	ipcMainImpl.handle(IPC_CHANNELS.SET_PRESENCE_STATUS, async (event, status: unknown) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-presence-status from unauthorized sender');
			return;
		}
		if (!isPresenceStatus(status)) {
			console.warn('[munkel] rejected set-presence-status with invalid status');
			return;
		}
		presenceMonitor.chooseStatus(status);
	});

	ipcMainImpl.handle(IPC_CHANNELS.SET_RELAY_URL, async (event, code: string, relayUrl: string) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-relay-url from unauthorized sender');
			return;
		}
		await appState.setRelayUrl(code, relayUrl);
	});

	ipcMainImpl.handle(IPC_CHANNELS.GET_STATE, async (event) => {
		if (!isAppWindowSender(event.sender)) {
			console.warn('[munkel] rejected get-state from unauthorized sender');
			throw new Error('Not allowed from this window');
		}
		return appState.getState();
	});

	ipcMainImpl.handle(IPC_CHANNELS.SELECT_IMAGES, async (event) => {
		if (!isImagePasteSender(event.sender)) {
			console.warn('[munkel] rejected select-images from unauthorized sender');
			return undefined;
		}
		const result = await dialogImpl.showOpenDialog({
			properties: ['openFile', 'multiSelections'],
			filters: [
				{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp'] },
				{ name: 'All files', extensions: ['*'] },
			],
		});
		return result.canceled ? undefined : result.filePaths;
	});

	ipcMainImpl.handle(IPC_CHANNELS.SAVE_CLIPBOARD_IMAGE, async (event) => {
		if (!isImagePasteSender(event.sender)) {
			console.warn('[munkel] rejected save-clipboard-image from unauthorized sender');
			return null;
		}
		const tempPath = await saveClipboardImageToTemp(clipboardImpl.readImage(), {
			ensureDir: async () => {
				const dir = await clipboardTempDir.ensure();
				privateDirs.add(dir);
				return dir;
			},
			resetDir: clipboardTempDir.reset,
			join: path.join,
			writeFile: (file, data) => writeFile(file, data, { mode: 0o600 }),
		});
		if (tempPath) addOwnedClipboardTempPath(ownedClipboardTempPaths, tempPath);
		return tempPath;
	});

	ipcMainImpl.handle(IPC_CHANNELS.DISCARD_CLIPBOARD_IMAGE, async (event, filePath: unknown) => {
		if (!isImagePasteSender(event.sender)) {
			console.warn('[munkel] rejected discard-clipboard-image from unauthorized sender');
			return false;
		}
		if (typeof filePath !== 'string') {
			return false;
		}
		return discardClipboardTempPath(filePath, ownedClipboardTempPaths, {
			unlink,
			rootDirs: () => privateDirs,
			resolve: path.resolve,
			sep: path.sep,
		});
	});

	ipcMainImpl.handle(IPC_CHANNELS.GITHUB_LOGOUT, async (event) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected github-logout from unauthorized sender');
			return;
		}
		githubLoginService.logoutGitHub();
	});

	ipcMainImpl.handle(IPC_CHANNELS.FETCH_FULL_IMAGE, async (event, code: string, r2Key: string) => {
		if (!isAppWindowSender(event.sender)) {
			console.warn('[munkel] rejected fetch-full-image from unauthorized sender');
			return { ok: false, error: 'Not allowed from this window' };
		}
		const result = await appState.fetchFullImage(code, r2Key);
		if (!result.ok) return result;
		return { ok: true, data: Buffer.from(result.data).toString('base64'), mime: result.mime };
	});
}
