import { app, ipcMain, BrowserWindow, IpcMainInvokeEvent, Tray, globalShortcut, safeStorage, dialog, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { createMenuWindow, showMenuWindow, toggleMenuWindow } from './menu-window';
import {
	createNotchWindow,
	showNotch,
	requestNotchHide,
	updateNotch,
	resizeNotchToContent,
	setNotchPreviewActive,
	repositionNotchWindow,
} from './notch-window';
import {
	setNotchInteractive,
	getNotchInteractive,
	setPreviewActive,
	syncNotchMouseInteractiveState,
} from './notch-interactive-state';
import { focusNotchForReply, unfocusNotchAfterReply } from './notch-focus';
import { createPaletteWindow, showPalette, hidePalette, positionPaletteWindow } from './palette-window';
import { createTray, setTrayUpdateBadge } from './tray';
import { createFakeNotchInjector } from './fake-notch-injector';
import { unregisterShortcuts } from './shortcuts';
import {
	createHoverCopyController,
	handleNotchSetInteractive,
	wireHoverCopyDisarm,
	type HoverCopyWindowLike,
} from './hover-copy-shortcut';
import { registerPaletteHotkey, rebindPaletteHotkey } from './palette-hotkey';
import { DEFAULT_PALETTE_HOTKEY } from '../shared/accelerator';
import { IdentityStore } from './identity-store';
import { createSafeStorageCodec } from './safe-storage-codec';
import { applyLaunchAtLogin, setLaunchAtLoginPreference } from './login-item';
import { applyContentProtection } from './content-protection';
import { deriveGroupKeys } from '@munkel/shared-wire/crypto';
import { AppState } from './session-store';
import { registerSessionHandlers } from './session-handlers';
import { GitHubLoginService } from './github-login';
import { PresenceMonitor } from './presence-monitor';
import { ElectronIdleTimeSource } from './electron-idle-source';
import { buildControlHandler } from './control-handlers';
import { createControlServer } from '@munkel/shared-wire/transport';
import { generatePipeName, getControlPipePath, writeControlPipeName } from '@munkel/shared-wire/control';
import { broadcastStateUpdate } from './broadcast-state';
import { isDismissSuppressed, isGitHubLoginActive } from './menu-dismiss';
import { initUpdateService } from './update-service';
import type { DisplayInfo, NotchMessage, UpdateState } from '../shared/types';
import { IPC_CHANNELS, PUSH_CHANNELS } from '../shared/ipc-channels';

const startupT0 = Date.now();
function startupMark(label: string): void {
	if (process.env.MUNKEL_STARTUP_MARKS === '0') return;
	console.error(`[startup] ${label} +${Date.now() - startupT0}ms`);
}
startupMark('requires.done');

app.setName('munkel');
try {
	const pkgPath = path.join(app.getAppPath(), 'package.json');
	const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
	const pinned = raw.version;
	if (typeof pinned === 'string' && /^\d+\.\d+\.\d+/.test(pinned) && app.getVersion() === '0.0') {
		app.getVersion = () => pinned;
	}
} catch {
}
const pinnedUserData = path.join(app.getPath('appData'), 'munkel');
fs.mkdirSync(pinnedUserData, { recursive: true });
app.setPath('userData', pinnedUserData);
app.setAppUserModelId('app.munkel.windows');

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
	app.quit();
	process.exit(0);
}

let menuWindow: BrowserWindow | null = null;
let notchWindow: BrowserWindow | null = null;
let paletteWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let controlServer: { close(): Promise<void> } | null = null;
let controlPipeName: string | null = null;
let updateService: ReturnType<typeof initUpdateService> | null = null;
let fakeNotchInjector: ReturnType<typeof createFakeNotchInjector> | null = null;
let hoverCopyController: ReturnType<typeof createHoverCopyController> | null = null;
let disposeHoverCopyDisarm: (() => void) | null = null;
let activeAppState: AppState | null = null;
let activePresenceMonitor: PresenceMonitor | null = null;
let disposeDisplayListeners: (() => void) | null = null;
let currentPaletteHotkey: string | null = null;
let githubLoginActive = false;
const isDev = !app.isPackaged;
const allowFakeInjector = process.env.NODE_ENV === 'development' && !app.isPackaged;

let reapplyPersistedContentProtection: () => void = () => {};

function makeMenuWindow(): BrowserWindow {
	return createMenuWindow({
		isDismissSuppressed: () =>
			isDismissSuppressed({
				pickerOpen: false,
				githubLoginActive,
				devToolsOpen: menuWindow?.webContents.isDevToolsOpened() ?? false,
				isDev,
			}),
	});
}

function ensureMenuWindow(): BrowserWindow {
	if (!menuWindow || menuWindow.isDestroyed()) {
		menuWindow = makeMenuWindow();
		startupMark('window.menu.created');
		reapplyPersistedContentProtection();
	}
	return menuWindow;
}

function ensureNotchWindow(): BrowserWindow {
	if (!notchWindow || notchWindow.isDestroyed()) {
		notchWindow = createNotchWindow(() => activeAppState?.getPreferredDisplayId() ?? null);
		startupMark('window.notch.created');
		reapplyPersistedContentProtection();
	}
	return notchWindow;
}

function ensurePaletteWindow(): BrowserWindow {
	if (!paletteWindow || paletteWindow.isDestroyed()) {
		paletteWindow = createPaletteWindow(() => activeAppState?.getPreferredDisplayId() ?? null);
		startupMark('window.palette.created');
		reapplyPersistedContentProtection();
	}
	return paletteWindow;
}

function whenWindowReady(win: BrowserWindow, run: () => void): void {
	if (win.isDestroyed()) return;
	if (win.webContents.isLoading()) {
		const onFinish = () => {
			cleanup();
			if (!win.isDestroyed()) run();
		};
		const onFail = (
			_event: Electron.Event,
			errorCode: number,
			errorDescription: string,
			_validatedURL: string,
			isMainFrame: boolean,
		) => {
			if (!isMainFrame) return;
			cleanup();
			console.error(`[munkel] window failed to load (${errorCode}): ${errorDescription}`);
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

app.on('second-instance', () => {
	showMenuWindow(ensureMenuWindow());
});

function isMenuSender(sender: Electron.WebContents): boolean {
	return menuWindow !== null && BrowserWindow.fromWebContents(sender) === menuWindow;
}

function isNotchSender(sender: Electron.WebContents): boolean {
	return notchWindow !== null && BrowserWindow.fromWebContents(sender) === notchWindow;
}

function isPaletteSender(sender: Electron.WebContents): boolean {
	return paletteWindow !== null && BrowserWindow.fromWebContents(sender) === paletteWindow;
}

function parseSafeExternalUrl(raw: unknown): string | null {
	if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return null;
	if (/[\u0000-\u001f\u007f\s]/.test(raw) || raw.includes('\\\\')) return null;
	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
	if (parsed.username || parsed.password) return null;
	if (!parsed.hostname || parsed.hostname.startsWith('\\')) return null;
	return parsed.href;
}

function togglePalette() {
	const win = ensurePaletteWindow();
	if (win.isVisible()) {
		hidePalette(win);
	} else {
		whenWindowReady(win, () => {
			positionPaletteWindow(win, activeAppState?.getPreferredDisplayId() ?? null);
			showPalette(win);
		});
	}
}

function broadcastState(update: ReturnType<AppState['getState']>): void {
	broadcastStateUpdate(update, {
		menu: menuWindow?.webContents ?? null,
		palette: paletteWindow?.webContents ?? null,
		notch: notchWindow?.webContents ?? null,
	});
}

function showNotchMessage(message: NotchMessage, opts?: { silent?: boolean }): void {
	const win = ensureNotchWindow();
	if (message.silent) {
		whenWindowReady(win, () => {
			win.webContents.send(PUSH_CHANNELS.NOTCH_MESSAGE, message);
		});
		return;
	}
	const payload: NotchMessage = { ...message, silent: opts?.silent ?? false };
	whenWindowReady(win, () => {
		updateNotch(win, payload);
		showNotch(win);
		win.webContents.send(PUSH_CHANNELS.NOTCH_MESSAGE, payload);
	});
}

function relayError(message: string): void {
	menuWindow?.webContents.send(PUSH_CHANNELS.RELAY_ERROR, message);
	paletteWindow?.webContents.send(PUSH_CHANNELS.RELAY_ERROR, message);
}

function pushGitHubLoginState(state: import('../shared/types').GitHubLoginState): void {
	githubLoginActive = isGitHubLoginActive(state.phase);
	menuWindow?.webContents.send(PUSH_CHANNELS.GITHUB_LOGIN_STATE, state);
}

function pushUpdateState(state: UpdateState): void {
	setTrayUpdateBadge(tray, state.phase);
	menuWindow?.webContents.send(PUSH_CHANNELS.UPDATE_STATE, state);
	paletteWindow?.webContents.send(PUSH_CHANNELS.UPDATE_STATE, state);
}

app.whenReady().then(async () => {
	startupMark('whenReady');

	if (allowFakeInjector) {
		fakeNotchInjector = createFakeNotchInjector({ inject: showNotchMessage });
	}

	try {
		tray = createTray({
			toggleMenu: () => toggleMenuWindow(ensureMenuWindow()),
			showPalette: () => {
				const win = ensurePaletteWindow();
				whenWindowReady(win, () => {
					positionPaletteWindow(win, activeAppState?.getPreferredDisplayId() ?? null);
					showPalette(win);
				});
			},
			checkForUpdates: () => updateService?.check(),
			quit: () => app.quit(),
			...(fakeNotchInjector
				? {
						toggleFakeNotchInjector: () => {
							if (!fakeNotchInjector) return;
							if (fakeNotchInjector.isRunning()) fakeNotchInjector.stop();
							else fakeNotchInjector.start();
						},
						fakeNotchInjectorRunning: () => fakeNotchInjector?.isRunning() ?? false,
					}
				: {}),
		});
		startupMark('tray');
	} catch (err) {
		console.error('[munkel] failed to create tray icon:', err);
	}

	menuWindow = makeMenuWindow();
	startupMark('window.menu');

	hoverCopyController = createHoverCopyController(
		() => notchWindow?.webContents.send(PUSH_CHANNELS.NOTCH_COPY_HOVERED),
		globalShortcut,
		{
			canArm: () => !!notchWindow?.isVisible() && getNotchInteractive(),
		},
	);
	disposeHoverCopyDisarm = wireHoverCopyDisarm(
		hoverCopyController,
		ensureNotchWindow() as unknown as HoverCopyWindowLike,
	);

	console.error('[munkel] userData path:', app.getPath('userData'));
	const identityStore = new IdentityStore(app.getPath('userData'), createSafeStorageCodec(safeStorage));
	const persisted = identityStore.load();
	let presenceMonitor: PresenceMonitor;
	const appState = new AppState(
		identityStore,
		broadcastState,
		(message) =>
			showNotchMessage(message, {
				silent: message.isOwn ? message.silent : presenceMonitor?.effectiveStatus !== 'online',
			}),
		relayError,
		{ isDev },
	);
	activeAppState = appState;
	const repositionWindowsForDisplay = () => {
		const preferredDisplayId = appState.getPreferredDisplayId();
		if (notchWindow && !notchWindow.isDestroyed()) {
			repositionNotchWindow(notchWindow, preferredDisplayId);
		}
		if (paletteWindow && !paletteWindow.isDestroyed()) {
			positionPaletteWindow(paletteWindow, preferredDisplayId);
		}
	};
	repositionWindowsForDisplay();
	screen.on('display-added', repositionWindowsForDisplay);
	screen.on('display-removed', repositionWindowsForDisplay);
	screen.on('display-metrics-changed', repositionWindowsForDisplay);
	disposeDisplayListeners = () => {
		screen.removeListener('display-added', repositionWindowsForDisplay);
		screen.removeListener('display-removed', repositionWindowsForDisplay);
		screen.removeListener('display-metrics-changed', repositionWindowsForDisplay);
	};
	const githubLoginService = new GitHubLoginService(appState, pushGitHubLoginState);
	const idleSource = new ElectronIdleTimeSource();
	presenceMonitor = new PresenceMonitor({
		idleSource,
		sessionStore: appState,
		initialStatus: persisted.presenceStatus,
		onStatusChange: (status) => {
			appState.broadcastPresenceStatus(status);
		},
	});
	activePresenceMonitor = presenceMonitor;

	applyLaunchAtLogin(app, persisted.launchAtLogin);

	reapplyPersistedContentProtection = () => {
		applyContentProtection(
			[menuWindow, notchWindow, paletteWindow],
			isDev && identityStore.load().allowInScreenshots,
		);
	};
	reapplyPersistedContentProtection();

	currentPaletteHotkey = registerPaletteHotkey(globalShortcut, persisted.paletteHotkey, togglePalette)
		? persisted.paletteHotkey
		: null;

	registerSessionHandlers(appState, githubLoginService, presenceMonitor, {
		windows: {
			getMenuWindow: () => menuWindow,
			getPaletteWindow: () => paletteWindow,
			getNotchWindow: () => notchWindow,
		},
	});

	updateService = initUpdateService(pushUpdateState, { isDev, autoCheckEnabled: persisted.autoUpdateCheck });

	ipcMain.handle(IPC_CHANNELS.HIDE_WINDOW, (event: IpcMainInvokeEvent) => {
		BrowserWindow.fromWebContents(event.sender)?.hide();
	});
	ipcMain.handle(IPC_CHANNELS.SHOW_PALETTE, (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		const win = ensurePaletteWindow();
		whenWindowReady(win, () => {
			positionPaletteWindow(win, appState.getPreferredDisplayId());
			showPalette(win);
		});
	});
	ipcMain.handle(IPC_CHANNELS.QUIT_APP, (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		app.quit();
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_BEGIN_REPLY, (event) => {
		if (!isNotchSender(event.sender)) return;
		focusNotchForReply(notchWindow);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_END_REPLY, (event) => {
		if (!isNotchSender(event.sender)) return;
		unfocusNotchAfterReply(notchWindow);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_SET_INTERACTIVE, (event, interactive: boolean) => {
		if (!isNotchSender(event.sender)) return;
		setNotchInteractive(!!interactive);
		syncNotchMouseInteractiveState(notchWindow);
		handleNotchSetInteractive(hoverCopyController, !!interactive);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_EMPTY, (event) => {
		if (!isNotchSender(event.sender)) return;
		requestNotchHide(notchWindow);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_RESIZE, (event, contentHeight: number) => {
		if (!isNotchSender(event.sender)) return;
		resizeNotchToContent(notchWindow, contentHeight);
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_SET_HOVER_COPY, (event, active: boolean) => {
		if (!isNotchSender(event.sender)) {
			console.warn('[munkel] rejected notch-set-hover-copy from non-notch sender');
			return false;
		}
		return hoverCopyController?.setActive(!!active) ?? false;
	});
	ipcMain.handle(IPC_CHANNELS.OPEN_EXTERNAL_URL, async (event: IpcMainInvokeEvent, rawUrl: unknown) => {
		if (!isNotchSender(event.sender) && !isMenuSender(event.sender)) {
			console.warn('[munkel] rejected open-external-url from unauthorized sender');
			return false;
		}
		const safeHref = parseSafeExternalUrl(rawUrl);
		if (!safeHref) {
			console.warn('[munkel] rejected unsafe external URL');
			return false;
		}
		try {
			await shell.openExternal(safeHref);
			return true;
		} catch (err) {
			console.error('[munkel] shell.openExternal failed:', err);
			return false;
		}
	});
	ipcMain.handle(IPC_CHANNELS.NOTCH_SET_PREVIEW_ACTIVE, (event, active: boolean) => {
		if (!isNotchSender(event.sender)) return;
		setPreviewActive(!!active);
		try {
			setNotchPreviewActive(notchWindow, !!active);
		} finally {
			syncNotchMouseInteractiveState(notchWindow);
		}
	});
	ipcMain.handle(IPC_CHANNELS.START_GITHUB_LOGIN, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		githubLoginService.startGitHubLogin();
	});
	ipcMain.handle(IPC_CHANNELS.CANCEL_GITHUB_LOGIN, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		githubLoginService.cancelGitHubLogin();
	});
	ipcMain.handle(IPC_CHANNELS.CHECK_FOR_UPDATES, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return updateService?.check() ?? { ok: false };
	});
	ipcMain.handle(IPC_CHANNELS.INSTALL_UPDATE, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return updateService?.install() ?? { ok: false };
	});
	ipcMain.handle(IPC_CHANNELS.CONFIRM_INSTALL_UPDATE, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return updateService?.confirmInstall() ?? { ok: false };
	});
	ipcMain.handle(IPC_CHANNELS.CANCEL_INSTALL_UPDATE, async (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return { ok: false };
		return updateService?.cancelInstall() ?? { ok: false };
	});
	ipcMain.handle(IPC_CHANNELS.GET_LAUNCH_AT_LOGIN, (event) => {
		if (!isMenuSender(event.sender)) return false;
		return identityStore.load().launchAtLogin;
	});
	ipcMain.handle(IPC_CHANNELS.SET_LAUNCH_AT_LOGIN, (event, enabled: boolean) => {
		if (!isMenuSender(event.sender)) return false;
		return setLaunchAtLoginPreference(app, identityStore, enabled);
	});
	ipcMain.handle(IPC_CHANNELS.GET_AUTO_UPDATE_CHECK, (event) => {
		if (!isMenuSender(event.sender)) return true;
		return identityStore.load().autoUpdateCheck;
	});
	ipcMain.handle(IPC_CHANNELS.SET_AUTO_UPDATE_CHECK, (event, enabled: boolean) => {
		if (!isMenuSender(event.sender)) return false;
		const value = !!enabled;
		identityStore.patch({ autoUpdateCheck: value });
		updateService?.setAutoCheckEnabled(value);
		return true;
	});
	ipcMain.handle(IPC_CHANNELS.GET_LAST_PALETTE_TARGET, (event) => {
		if (!isPaletteSender(event.sender)) return { channel: null, member: null };
		const state = identityStore.load();
		return { channel: state.lastPaletteChannel, member: state.lastPaletteMember };
	});
	ipcMain.handle(IPC_CHANNELS.SET_LAST_PALETTE_TARGET, (event, target: unknown) => {
		if (!isPaletteSender(event.sender)) {
			console.warn('[munkel] rejected set-last-palette-target from non-palette sender');
			return;
		}
		identityStore.setLastPaletteTarget(target);
	});
	ipcMain.handle(IPC_CHANNELS.GET_PALETTE_HOTKEY, (event) => {
		if (!isMenuSender(event.sender)) return DEFAULT_PALETTE_HOTKEY;
		return currentPaletteHotkey;
	});
	ipcMain.handle(IPC_CHANNELS.SET_PALETTE_HOTKEY, (event, accelerator: unknown) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-palette-hotkey from non-menu sender');
			return { ok: false, accelerator: currentPaletteHotkey, error: 'registration-failed' };
		}
		const result = rebindPaletteHotkey(globalShortcut, currentPaletteHotkey, accelerator, togglePalette);
		currentPaletteHotkey = result.accelerator;
		if (result.accelerator !== null) identityStore.patch({ paletteHotkey: result.accelerator });
		return result;
	});

	ipcMain.handle(IPC_CHANNELS.GET_IS_DEV, () => isDev);

	ipcMain.handle(IPC_CHANNELS.GET_ALLOW_IN_SCREENSHOTS, (event) => {
		if (!isDev) return false;
		if (!isMenuSender(event.sender)) return false;
		return identityStore.load().allowInScreenshots;
	});
	ipcMain.handle(IPC_CHANNELS.SET_ALLOW_IN_SCREENSHOTS, (event, enabled: boolean) => {
		if (!isDev) return false;
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-allow-in-screenshots from non-menu sender');
			return false;
		}
		const value = !!enabled;
		identityStore.patch({ allowInScreenshots: value });
		applyContentProtection([menuWindow, notchWindow, paletteWindow], value);
		return true;
	});

	ipcMain.handle(IPC_CHANNELS.GET_SHOW_OWN_MESSAGES, (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return true;
		return appState.getShowOwnNotchMessages();
	});
	ipcMain.handle(IPC_CHANNELS.SET_SHOW_OWN_MESSAGES, (event: IpcMainInvokeEvent, enabled: unknown) => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-show-own-messages from non-menu sender');
			return false;
		}
		appState.setShowOwnNotchMessages(Boolean(enabled));
		return true;
	});
	ipcMain.handle(IPC_CHANNELS.GET_DISPLAYS, (event: IpcMainInvokeEvent): DisplayInfo[] => {
		if (!isMenuSender(event.sender)) return [];
		const primaryId = screen.getPrimaryDisplay().id;
		return screen.getAllDisplays().map((display, index) => ({
			id: display.id,
			label: display.label && display.label.trim().length > 0 ? display.label : `Display ${index + 1}`,
			isPrimary: display.id === primaryId,
		}));
	});
	ipcMain.handle(IPC_CHANNELS.GET_PREFERRED_DISPLAY, (event: IpcMainInvokeEvent): number | null => {
		if (!isMenuSender(event.sender)) return null;
		return appState.getPreferredDisplayId();
	});
	ipcMain.handle(IPC_CHANNELS.SET_PREFERRED_DISPLAY, (event: IpcMainInvokeEvent, displayId: unknown): boolean => {
		if (!isMenuSender(event.sender)) {
			console.warn('[munkel] rejected set-preferred-display from non-menu sender');
			return false;
		}
		if (displayId !== null && (typeof displayId !== 'number' || !Number.isFinite(displayId))) {
			return false;
		}
		appState.setPreferredDisplayId(displayId);
		repositionWindowsForDisplay();
		return true;
	});
	ipcMain.handle(IPC_CHANNELS.SHOW_ABOUT, (event: IpcMainInvokeEvent) => {
		if (!isMenuSender(event.sender)) return;
		menuWindow?.hide();
		void dialog.showMessageBox({
			type: 'info',
			title: 'About Munkel',
			message: `Munkel ${app.getVersion()}`,
			detail: 'Ephemeral, end-to-end encrypted messages between friends.\n\nLicense: MIT\nhttps://github.com/limehq/munkel',
			buttons: ['OK'],
		});
	});

	controlPipeName = generatePipeName();
	try {
		controlServer = await createControlServer(
			controlPipeName,
			buildControlHandler(appState),
		);
		writeControlPipeName(controlPipeName);
		startupMark('control');
		if (isDev) {
			console.log(`[munkel] control pipe: ${controlPipeName.slice(0, 12)}…`);
		}
	} catch (err) {
		controlPipeName = null;
		console.error('[munkel] control pipe failed to start:', err);
	}

	await appState.restoreCircles();
	startupMark('restoreCircles');
	appState.broadcast();

	if (isDev) {
		const { groupId } = await deriveGroupKeys('blue-table-42');
		console.log('[munkel-smoke] deriveGroupKeys(blue-table-42) =', groupId);
		if (groupId !== 'aaf5dc7308fe4bede46cdebc9390813d') {
			console.error('[munkel-smoke] GOLDEN VECTOR MISMATCH');
		}
	}
	startupMark('whenReady.done');
});

app.on('window-all-closed', () => {
});

app.on('before-quit', () => {
	fakeNotchInjector?.dispose();
	fakeNotchInjector = null;
	hoverCopyController?.dispose();
	hoverCopyController = null;
	disposeHoverCopyDisarm?.();
	disposeHoverCopyDisarm = null;
	disposeDisplayListeners?.();
	disposeDisplayListeners = null;
	unregisterShortcuts();
	void controlServer?.close();
	controlServer = null;
	updateService?.dispose();
	updateService = null;
	activePresenceMonitor?.dispose();
	activePresenceMonitor = null;
	activeAppState?.dispose();
	activeAppState = null;
	try {
		fs.unlinkSync(getControlPipePath());
	} catch {
	}
	if (controlPipeName && process.platform !== 'win32') {
		try {
			fs.unlinkSync(controlPipeName);
		} catch {
		}
	}
	controlPipeName = null;
});
