import { app, ipcMain, BrowserWindow, session, Tray, Menu, nativeImage, clipboard, ClipboardItem, globalShortcut, safeStorage, dialog, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { createMenuWindow, showMenuWindow, toggleMenuWindow } from './menu-window';
import {
	createNotchDelivery,
	createNotchWindow,
	onNotchRendererGone,
	placeNotchForArrival,
	repositionNotchWindow,
	requestNotchHide,
	setNotchPreviewMode,
	showNotch,
} from './notch-window';
import {
	setNotchInteractive,
	getNotchInteractive,
	getPreviewMode,
	setNotchReplying,
	syncNotchMouseInteractiveState,
} from './notch-interactive-state';
import { focusNotch, releaseNotchFocus } from './notch-focus';
import { createNotchPointerWatch } from './notch-pointer-watch';
import { copyNotchImage, copyNotchText, type NotchClipboard } from './notch-clipboard';
import { createPaletteWindow, showPalette, hidePalette, positionPaletteWindow } from './palette-window';
import { createTray, setTrayUpdateBadge } from './tray';
import { disposeWhenIdle } from './idle-window-disposer';
import { createLinkPreviews } from './link-preview';
import { createFakeNotchInjector } from './fake-notch-injector';
import {
	createHoverCopyController,
	handleNotchSetInteractive,
	wireHoverCopyDisarm,
	type HoverCopyWindowLike,
} from './hover-copy-shortcut';
import { registerPaletteHotkey, rebindPaletteHotkey } from './palette-hotkey';
import { IdentityStore } from './identity-store';
import { createSafeStorageCodec } from './safe-storage-codec';
import { createImagePreview } from './image-preview';
import { applyLaunchAtLogin, setLaunchAtLoginPreference } from './login-item';
import { applyContentProtection } from './content-protection';
import { deriveGroupKeys } from '@munkel/shared-wire/crypto';
import { AppState } from './session-store';
import { registerSessionHandlers } from './session-handlers';
import { registerWindowHandlers } from './window-handlers';
import { installRendererCsp } from './window-security';
import { GitHubLoginService } from './github-login';
import { PresenceMonitor } from './presence-monitor';
import { ElectronIdleTimeSource } from './electron-idle-source';
import { buildControlHandler } from './control-handlers';
import { createControlServer } from '@munkel/shared-wire/transport';
import { generatePipeName, getControlPipePath, writeControlPipeName } from '@munkel/shared-wire/control';
import { broadcastStateUpdate } from './broadcast-state';
import { isDismissSuppressed, isGitHubLoginActive } from './menu-dismiss';
import { initUpdateService } from './update-service';
import { createRendererReadyGate, whenWindowReady } from './window-ready';
import { showNotchMessage, type NotchDispatchDeps } from './notch-dispatch';
import type { GitHubLoginState, NotchMessage, UpdateState } from '../shared/types';
import { PUSH_CHANNELS } from '../shared/ipc-channels';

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
let fileDialogOpen = false;
const isDev = !app.isPackaged;
const allowFakeInjector = process.env.NODE_ENV === 'development' && !app.isPackaged;

const NOTCH_IDLE_MS = 2 * 60_000;
const PALETTE_IDLE_MS = 5 * 60_000;
const MENU_IDLE_MS = 10 * 60_000;
const NOTCH_HISTORY_KEPT_MS = 60_000;

const notchWindowDeps = {
	screen,
	createWindow: (options: Electron.BrowserWindowConstructorOptions) => new BrowserWindow(options),
};
const paletteWindowDeps = notchWindowDeps;
const rendererReadyGate = createRendererReadyGate();
const notchDelivery = createNotchDelivery();
const heldWindows = new WeakSet<Electron.WebContents>();
let lastNotchDeliveryAt = 0;
const notchPointerWatch = createNotchPointerWatch({
	getWindow: () => notchWindow,
	getCursor: () => screen.getCursorScreenPoint(),
	onPointer: (pointer) => sendToWindow(notchWindow, PUSH_CHANNELS.NOTCH_POINTER_CHECK, pointer),
});
const notchClipboard: NotchClipboard = {
	writeText: (text) => clipboard.writeText(text),
	writePng: (png) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]),
};
const trayDeps = {
	nativeImage,
	createTray: (icon: Electron.NativeImage) => new Tray(icon),
	buildMenuFromTemplate: (template: Electron.MenuItemConstructorOptions[]) => Menu.buildFromTemplate(template),
};

let reapplyPersistedContentProtection: () => void = () => {};

let updateState: UpdateState | null = null;
let githubLoginState: GitHubLoginState | null = null;
let lastRelayError: string | null = null;

function makeMenuWindow(): BrowserWindow {
	const win = createMenuWindow({
		isDismissSuppressed: () =>
			isDismissSuppressed({
				githubLoginActive,
				fileDialogOpen,
				devToolsOpen: menuWindow?.webContents.isDevToolsOpened() ?? false,
				isDev,
			}),
	});
	disposeWhenIdle(win, {
		idleMs: MENU_IDLE_MS,
		canDispose: () => !githubLoginActive && !fileDialogOpen && !heldWindows.has(win.webContents),
		onClosed: () => {
			if (menuWindow === win) menuWindow = null;
		},
	});
	return win;
}

function catchUpMenu(win: BrowserWindow | null): void {
	if (!win || win !== menuWindow) return;
	if (updateState) sendToWindow(win, PUSH_CHANNELS.UPDATE_STATE, updateState);
	if (githubLoginState) sendToWindow(win, PUSH_CHANNELS.GITHUB_LOGIN_STATE, githubLoginState);
	const offline = activeAppState?.getState().circles.some((circle) => !circle.isConnected);
	if (lastRelayError && offline) sendToWindow(win, PUSH_CHANNELS.RELAY_ERROR, lastRelayError);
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
		const win = createNotchWindow(() => activeAppState?.getPreferredDisplayId() ?? null, notchWindowDeps);
		notchWindow = win;
		disposeHoverCopyDisarm?.();
		disposeHoverCopyDisarm = hoverCopyController
			? wireHoverCopyDisarm(hoverCopyController, win as unknown as HoverCopyWindowLike)
			: null;
		const forget = () => {
			if (notchWindow === win) notchWindow = null;
		};
		onNotchRendererGone(win, forget);
		disposeWhenIdle(win, {
			idleMs: NOTCH_IDLE_MS,
			canDispose: () => Date.now() - lastNotchDeliveryAt > NOTCH_HISTORY_KEPT_MS,
			onClosed: forget,
		});
		startupMark('window.notch.created');
		reapplyPersistedContentProtection();
	}
	return notchWindow;
}

function ensurePaletteWindow(): BrowserWindow {
	if (!paletteWindow || paletteWindow.isDestroyed()) {
		paletteWindow = createPaletteWindow(() => activeAppState?.getPreferredDisplayId() ?? null, paletteWindowDeps, {
			isDismissSuppressed: () => fileDialogOpen,
		});
		const win = paletteWindow;
		disposeWhenIdle(win, {
			idleMs: PALETTE_IDLE_MS,
			canDispose: () => !fileDialogOpen && !heldWindows.has(win.webContents),
			onClosed: () => {
				if (paletteWindow === win) paletteWindow = null;
			},
		});
		startupMark('window.palette.created');
		reapplyPersistedContentProtection();
	}
	return paletteWindow;
}

app.on('second-instance', () => {
	showMenuWindow(ensureMenuWindow(), rendererReadyGate.whenReady);
});

function togglePalette() {
	if (fileDialogOpen) return;
	const win = ensurePaletteWindow();
	if (win.isVisible()) {
		hidePalette(win);
	} else {
		whenWindowReady(win, () => {
			positionPaletteWindow(win, activeAppState?.getPreferredDisplayId() ?? null, paletteWindowDeps);
			showPalette(win);
		});
	}
}

function safeWebContents(win: BrowserWindow | null) {
	if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return null;
	return win.webContents;
}

function sendToWindow(win: BrowserWindow | null, channel: string, ...args: unknown[]): void {
	safeWebContents(win)?.send(channel, ...args);
}

function broadcastState(update: ReturnType<AppState['getState']>): void {
	broadcastStateUpdate(update, {
		menu: safeWebContents(menuWindow),
		palette: safeWebContents(paletteWindow),
		notch: safeWebContents(notchWindow),
	});
}

const notchDispatchDeps: NotchDispatchDeps = {
	ensureNotchWindow,
	whenNotchReady: rendererReadyGate.whenReady,
	showNotch: (win) => {
		placeNotchForArrival(win, activeAppState?.getPreferredDisplayId() ?? null, notchWindowDeps);
		showNotch(win);
	},
	sendNotchMessage: (win, message) => {
		lastNotchDeliveryAt = Date.now();
		notchDelivery.send(win, message);
	},
};

function dispatchNotchMessage(message: NotchMessage, opts?: { silent?: boolean }): void {
	showNotchMessage(message, notchDispatchDeps, opts);
}

function relayError(message: string): void {
	lastRelayError = message;
	sendToWindow(menuWindow, PUSH_CHANNELS.RELAY_ERROR, message);
	sendToWindow(paletteWindow, PUSH_CHANNELS.RELAY_ERROR, message);
}

function pushGitHubLoginState(state: GitHubLoginState): void {
	githubLoginState = state;
	githubLoginActive = isGitHubLoginActive(state.phase);
	sendToWindow(menuWindow, PUSH_CHANNELS.GITHUB_LOGIN_STATE, state);
}

function pushUpdateState(state: UpdateState): void {
	updateState = state;
	setTrayUpdateBadge(tray, state.phase, trayDeps);
	sendToWindow(menuWindow, PUSH_CHANNELS.UPDATE_STATE, state);
	sendToWindow(paletteWindow, PUSH_CHANNELS.UPDATE_STATE, state);
}

app.whenReady().then(async () => {
	startupMark('whenReady');
	installRendererCsp(session.defaultSession, process.env.VITE_DEV_SERVER_URL);

	if (allowFakeInjector) {
		fakeNotchInjector = createFakeNotchInjector({ inject: dispatchNotchMessage });
	}

	try {
		tray = createTray({
			toggleMenu: () => {
				if (!fileDialogOpen) toggleMenuWindow(ensureMenuWindow(), rendererReadyGate.whenReady);
			},
			showPalette: () => {
				const win = ensurePaletteWindow();
				whenWindowReady(win, () => {
					positionPaletteWindow(win, activeAppState?.getPreferredDisplayId() ?? null, paletteWindowDeps);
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
		}, trayDeps);
		startupMark('tray');
	} catch (err) {
		console.error('[munkel] failed to create tray icon:', err);
	}

	hoverCopyController = createHoverCopyController(
		() => sendToWindow(notchWindow, PUSH_CHANNELS.NOTCH_COPY_HOVERED),
		globalShortcut,
		{
			canArm: () => !!notchWindow?.isVisible() && getNotchInteractive(),
		},
	);

	console.error('[munkel] userData path:', app.getPath('userData'));
	const identityStore = new IdentityStore(app.getPath('userData'), createSafeStorageCodec(safeStorage));
	const persisted = identityStore.load();
	let presenceMonitor: PresenceMonitor;
	const appState = new AppState(
		identityStore,
		broadcastState,
		(message) =>
			dispatchNotchMessage(message, {
				silent: message.isOwn ? message.silent : presenceMonitor?.effectiveStatus !== 'online',
			}),
		relayError,
		{ isDev },
	);
	activeAppState = appState;
	const repositionWindowsForDisplay = () => {
		sendToWindow(menuWindow, PUSH_CHANNELS.DISPLAYS_CHANGED);
		const preferredDisplayId = appState.getPreferredDisplayId();
		if (notchWindow && !notchWindow.isDestroyed()) {
			repositionNotchWindow(notchWindow, preferredDisplayId, notchWindowDeps);
		}
		if (paletteWindow && !paletteWindow.isDestroyed()) {
			positionPaletteWindow(paletteWindow, preferredDisplayId, paletteWindowDeps);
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
			fromWebContents: (sender) => BrowserWindow.fromWebContents(sender),
		},
		ipcMain,
		app,
		dialog: {
			showOpenDialog: async (owner, options) => {
				fileDialogOpen = true;
				try {
					return await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
				} finally {
					fileDialogOpen = false;
					if (owner && !owner.isDestroyed()) owner.focus();
				}
			},
		},
		createImagePreview,
		clipboard: {
			readImage: async () => {
				try {
					const items = await clipboard.read();
					for (const item of items) {
						const imgType = item.types.find((t) => t.startsWith('image/'));
						if (!imgType) continue;
						const blob = await item.getType(imgType);
						if (blob instanceof Blob) {
							const img = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
							if (!img.isEmpty()) return img;
						}
					}
				} catch {
				}
				return nativeImage.createEmpty();
			},
		},
	});

	updateService = initUpdateService(pushUpdateState, { isDev, autoCheckEnabled: persisted.autoUpdateCheck });

	registerWindowHandlers({
		windows: {
			getMenuWindow: () => menuWindow,
			getPaletteWindow: () => paletteWindow,
			getNotchWindow: () => notchWindow,
			fromWebContents: (sender) => BrowserWindow.fromWebContents(sender),
		},
		ipcMain,
		isDev,
		showPalette: () => {
			const win = ensurePaletteWindow();
			whenWindowReady(win, () => {
				positionPaletteWindow(win, appState.getPreferredDisplayId(), paletteWindowDeps);
				showPalette(win);
			});
		},
		hidePalette: () => hidePalette(paletteWindow),
		quitApp: () => app.quit(),
		rendererReady: (win) => {
			catchUpMenu(win);
			rendererReadyGate.markReady(win);
		},
		beginNotchReply: () => {
			setNotchReplying(true);
			focusNotch(notchWindow);
		},
		endNotchReply: () => {
			setNotchReplying(false);
			if (getPreviewMode() !== 'lightbox') releaseNotchFocus(notchWindow);
		},
		setNotchInteractive: (interactive) => {
			setNotchInteractive(interactive);
			syncNotchMouseInteractiveState(notchWindow);
			notchPointerWatch.setActive(interactive);
			handleNotchSetInteractive(hoverCopyController, interactive);
		},
		notchEmpty: (receivedCount) => {
			if (notchDelivery.isUpToDate(notchWindow, receivedCount)) requestNotchHide(notchWindow);
		},
		setHoverCopyActive: (active) => hoverCopyController?.setActive(active) ?? false,
		setNotchPreviewMode: (mode) => setNotchPreviewMode(notchWindow, mode, notchWindowDeps),
		copyNotchText: (text) => copyNotchText(text, notchClipboard),
		copyNotchImage: (png) => copyNotchImage(png, notchClipboard),
		openExternal: (url) => shell.openExternal(url),
		fetchLinkPreview: createLinkPreviews(),
		setWindowHeld: (contents, held) => {
			if (held) heldWindows.add(contents);
			else heldWindows.delete(contents);
		},
		startGitHubLogin: () => githubLoginService.startGitHubLogin(),
		cancelGitHubLogin: () => githubLoginService.cancelGitHubLogin(),
		checkForUpdates: () => updateService?.check() ?? { ok: false },
		installUpdate: () => updateService?.install() ?? { ok: false },
		confirmInstallUpdate: () => updateService?.confirmInstall() ?? { ok: false },
		cancelInstallUpdate: () => updateService?.cancelInstall() ?? { ok: false },
		getLaunchAtLogin: () => identityStore.load().launchAtLogin,
		setLaunchAtLogin: (enabled) => setLaunchAtLoginPreference(app, identityStore, enabled),
		getAutoUpdateCheck: () => identityStore.load().autoUpdateCheck,
		setAutoUpdateCheck: (enabled) => {
			identityStore.patch({ autoUpdateCheck: enabled });
			updateService?.setAutoCheckEnabled(enabled);
			return true;
		},
		getLastPaletteTarget: () => identityStore.getLastPaletteTarget(),
		setLastPaletteTarget: (target) => identityStore.setLastPaletteTarget(target),
		getPaletteHotkey: () => currentPaletteHotkey,
		setPaletteHotkey: (accelerator) => {
			const result = rebindPaletteHotkey(globalShortcut, currentPaletteHotkey, accelerator, togglePalette);
			currentPaletteHotkey = result.accelerator;
			if (result.accelerator !== null) identityStore.patch({ paletteHotkey: result.accelerator });
			return result;
		},
		getAllowInScreenshots: () => identityStore.load().allowInScreenshots,
		setAllowInScreenshots: (enabled) => {
			identityStore.patch({ allowInScreenshots: enabled });
			applyContentProtection([menuWindow, notchWindow, paletteWindow], enabled);
			return true;
		},
		getShowOwnMessages: () => appState.getShowOwnNotchMessages(),
		setShowOwnMessages: (enabled) => {
			appState.setShowOwnNotchMessages(enabled);
			return true;
		},
		getDisplays: () => {
			const primaryId = screen.getPrimaryDisplay().id;
			return screen.getAllDisplays().map((display, index) => ({
				id: display.id,
				label: display.label && display.label.trim().length > 0 ? display.label : `Display ${index + 1}`,
				isPrimary: display.id === primaryId,
			}));
		},
		getPreferredDisplay: () => appState.getPreferredDisplayId(),
		setPreferredDisplay: (displayId) => {
			appState.setPreferredDisplayId(displayId);
			repositionWindowsForDisplay();
			return true;
		},
		showAbout: () => {
			menuWindow?.hide();
			void dialog.showMessageBox({
				type: 'info',
				title: 'About Munkel',
				message: `Munkel ${app.getVersion()}`,
				detail: 'Ephemeral, end-to-end encrypted messages between friends.\n\nLicense: MIT\nhttps://github.com/limehq/munkel',
				buttons: ['OK'],
			});
		},
	});

	controlPipeName = generatePipeName();
	try {
		controlServer = await createControlServer(
			controlPipeName,
			buildControlHandler(appState),
		);
		writeControlPipeName(controlPipeName);
		if (process.platform !== 'win32') {
			const sockDir = path.dirname(controlPipeName);
			const ownSock = path.basename(controlPipeName);
			try {
				for (const entry of fs.readdirSync(sockDir)) {
					if (entry !== ownSock && entry.startsWith('control-') && entry.endsWith('.sock')) {
						try {
							fs.unlinkSync(path.join(sockDir, entry));
						} catch {
						}
					}
				}
			} catch {
			}
		}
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
	globalShortcut.unregisterAll();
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
