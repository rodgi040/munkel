import { app, ipcMain, BrowserWindow, session, Tray, globalShortcut, safeStorage } from 'electron';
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
} from './notch-window';
import {
	setNotchInteractive,
	getNotchInteractive,
	setPreviewActive,
	syncNotchMouseInteractiveState,
} from './notch-interactive-state';
import { focusNotchForReply, unfocusNotchAfterReply } from './notch-focus';
import { createPaletteWindow, showPalette, hidePalette } from './palette-window';
import { createTray } from './tray';
import { createFakeNotchInjector } from './fake-notch-injector';
import { unregisterShortcuts } from './shortcuts';
import {
	createHoverCopyController,
	handleNotchSetInteractive,
	wireHoverCopyDisarm,
	type HoverCopyWindowLike,
} from './hover-copy-shortcut';
import { registerPaletteHotkey, rebindPaletteHotkey } from './palette-hotkey';
import { IdentityStore } from './identity-store';
import { createSafeStorageCodec } from './safe-storage-codec';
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
import type { NotchMessage, UpdateState } from '../shared/types';
import { PUSH_CHANNELS } from '../shared/ipc-channels';

// Plan 15 (Startup performance) — startup marks (stderr so they show next to
// Electron logs). Suppress with MUNKEL_STARTUP_MARKS=0.
const startupT0 = Date.now();
function startupMark(label: string): void {
	if (process.env.MUNKEL_STARTUP_MARKS === '0') return;
	console.error(`[startup] ${label} +${Date.now() - startupT0}ms`);
}
startupMark('requires.done');

// Pin the app name BEFORE anything reads userData. Without this, `electron`
// launched directly in dev falls back to the generic "Electron" name, so dev
// and packaged builds read DIFFERENT state.json stores (userData mismatch) —
// the root cause of persisted circles silently not loading (presence bug H-D).
app.setName('munkel');
// Electron on Linux (unpackaged `dist/main.cjs`) can report getVersion() as
// `"0.0"` after setName, which makes electron-updater throw
// ERR_UPDATER_INVALID_VERSION and abort whenReady before IPC registers.
// Prefer the version from dist/package.json (scripts/write-dist-package.mjs).
try {
	const pkgPath = path.join(app.getAppPath(), 'package.json');
	const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
	const pinned = raw.version;
	if (typeof pinned === 'string' && /^\d+\.\d+\.\d+/.test(pinned) && app.getVersion() === '0.0') {
		app.getVersion = () => pinned;
	}
} catch {
	// packaged builds already have a valid version; ignore missing dist pkg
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
// Interactive flag lives in notch-interactive-state.ts so click-through can
// be shared with the preview overlay (see syncNotchMouseInteractiveState).
// Combined with `notchWindow?.isVisible()` this is the "visible + interactive"
// gate the hover-copy controller's `canArm` checks.
// Rebindable palette-toggle hotkey (Plan 12 P3.1): the accelerator string
// whose `globalShortcut` registration is CONFIRMED right now, or `null`
// while the hotkey is unbound (startup registration failed, or the rare
// rebind double-failure — see palette-hotkey.ts's confirmed-binding
// invariant, Kimi-Review of 24d6340). Kept in sync by the
// `set-palette-hotkey` handler, which always mirrors `rebindPaletteHotkey`'s
// actual outcome (rollback or heal-to-default on a failed rebind) rather
// than whatever the renderer requested. Never set to a value that isn't
// actually registered — the renderer displays this and must not claim a
// binding that doesn't exist.
let currentPaletteHotkey: string | null = null;
// Menu click-away-to-dismiss suppression state (Plan 06).
let pickerOpen = false;
let githubLoginActive = false;
// Dev-feature gate (Plan 13 items 5–6). MUST be `!app.isPackaged`, NOT an
// env var: `process.env.NODE_ENV` can be set by any launcher/shortcut/wrapper
// (the ELECTRON_RUN_AS_NODE-class leak), which would expose the dev toggles —
// and let a user turn OFF capture protection — in a shipped release build.
// `app.isPackaged` reflects the actual build shape and cannot be spoofed via
// the environment. Every dev-gated consumer (`get-is-dev`, the AppState echo
// fold, the startup + recreate content-protection apply) reads this one const.
const isDev = !app.isPackaged;
// Dev-only fake-notch injector is gated by the same `!app.isPackaged` posture
// (never active in a packaged/release build) plus the NODE_ENV=development
// signal that the launcher scripts set for actual bun-dev sessions.
const allowFakeInjector = process.env.NODE_ENV === 'development' && !app.isPackaged;

// Re-applies the persisted "Allow in screenshots" preference (Plan 13 item 5)
// to the current window set. Assigned inside `app.whenReady()` once the
// identity store and windows exist; a no-op before then. Kept as a
// module-level handle so the `second-instance` recreate path (below) can
// re-apply it to a freshly recreated menu window. In a packaged build `isDev`
// is false, so this always resolves to "protected" regardless of the
// persisted value.
let reapplyPersistedContentProtection: () => void = () => {};

/**
 * Creates the menu window with the Plan-06 click-away-dismiss suppression
 * callback wired in. Extracted so BOTH the initial `app.whenReady()` create
 * and the `second-instance` recreate below produce an identically-configured
 * window — the recreate previously called `createMenuWindow()` with no
 * options, silently dropping the dismiss guard.
 */
function makeMenuWindow(): BrowserWindow {
	return createMenuWindow({
		isDismissSuppressed: () =>
			isDismissSuppressed({
				pickerOpen,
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
		// Restore the persisted capture-protection state on the new window
		// (default-protected regardless, but keep dev flips consistent).
		reapplyPersistedContentProtection();
	}
	return menuWindow;
}

function ensureNotchWindow(): BrowserWindow {
	if (!notchWindow || notchWindow.isDestroyed()) {
		notchWindow = createNotchWindow();
		startupMark('window.notch.created');
		reapplyPersistedContentProtection();
	}
	return notchWindow;
}

function ensurePaletteWindow(): BrowserWindow {
	if (!paletteWindow || paletteWindow.isDestroyed()) {
		paletteWindow = createPaletteWindow();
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

function togglePalette() {
	const win = ensurePaletteWindow();
	if (win.isVisible()) {
		hidePalette(win);
	} else {
		whenWindowReady(win, () => showPalette(win));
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
	if (message.isOwn && message.isDirect) {
		const historyWin = ensureNotchWindow();
		whenWindowReady(historyWin, () => historyWin.webContents.send(PUSH_CHANNELS.NOTCH_MESSAGE, message));
		return;
	}
	const win = ensureNotchWindow();
	whenWindowReady(win, () => {
		updateNotch(win, message);
		showNotch(win);
		win.webContents.send(PUSH_CHANNELS.NOTCH_MESSAGE, { ...message, silent: opts?.silent ?? false });
	});
}

function relayError(message: string): void {
	menuWindow?.webContents.send(PUSH_CHANNELS.RELAY_ERROR, message);
	paletteWindow?.webContents.send(PUSH_CHANNELS.RELAY_ERROR, message);
}

function pushGitHubLoginState(state: import('../shared/types').GitHubLoginState): void {
	// Keep the menu open while the user may be in the browser entering the code.
	githubLoginActive = isGitHubLoginActive(state.phase);
	menuWindow?.webContents.send(PUSH_CHANNELS.GITHUB_LOGIN_STATE, state);
}

function pushUpdateState(state: UpdateState): void {
	menuWindow?.webContents.send(PUSH_CHANNELS.UPDATE_STATE, state);
	paletteWindow?.webContents.send(PUSH_CHANNELS.UPDATE_STATE, state);
}

app.whenReady().then(async () => {
	startupMark('whenReady');
	installRendererCsp(session.defaultSession, process.env.VITE_DEV_SERVER_URL);

	// Plan 15 Phase 1 — fake-notch injector uses `showNotchMessage` (which
	// lazily ensures the notch window), so it can be constructed before any
	// BrowserWindow exists. Create it BEFORE the tray so the tray's dev
	// callbacks can bind to a real injector handle from the start.
	if (allowFakeInjector) {
		fakeNotchInjector = createFakeNotchInjector({ inject: showNotchMessage });
	}

	// Plan 15 Phase 1 — tray first so the app signals life in the shell
	// before any Chromium window is spun up. Tray callbacks use `ensure*`
	// so lazy windows still work when opened via the tray.
	try {
		tray = createTray({
			toggleMenu: () => toggleMenuWindow(ensureMenuWindow()),
			showPalette: () => {
				const win = ensurePaletteWindow();
				whenWindowReady(win, () => showPalette(win));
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

	// Menu window is needed for many IPC handlers below (sender guards) and
	// for the `second-instance` recreate path, so create it eagerly right
	// after the tray. Notch and palette stay lazy via `ensure*`.
	menuWindow = makeMenuWindow();
	startupMark('window.menu');

	// Palette-toggle hotkey registration (Plan 12 P3.1) happens below, once
	// the persisted accelerator is known — see `currentPaletteHotkey`.
	// Hover-"C" copy (Plan 12 P3.2): the notch renderer arms this (and keeps
	// it alive via mousemove activity pings) over NOTCH_SET_HOVER_COPY, but
	// the MAIN process owns the disarm lifecycle — controller-internal idle
	// timeout plus the hide / renderer-gone / destroyed / non-interactive
	// paths wired here. See hover-copy-shortcut.ts for the full rationale.
	hoverCopyController = createHoverCopyController(
		() => notchWindow?.webContents.send(PUSH_CHANNELS.NOTCH_COPY_HOVERED),
		globalShortcut,
		{
			// Late-Ping-Race gate (Iteration-5 re-review follow-up): only accept
			// a fresh arm while the notch window is actually visible AND the
			// renderer-reported `interactive` flag is current — rejects a late
			// activity ping that arrives after the notch already hid or went
			// non-interactive.
			canArm: () => !!notchWindow?.isVisible() && getNotchInteractive(),
		},
	);
	// The hover-copy disarm wiring needs a real BrowserWindow (it listens for
	// hide/render-process-gone/destroyed on the notch). Ensure the notch
	// window is created now — after the tray+menu are already up — so it
	// stays out of the tray-appear critical path but before any user action
	// could arm the hover-copy shortcut.
	//
	// BrowserWindow's overloaded `on` signatures don't structurally satisfy
	// the minimal HoverCopyWindowLike slice, hence the cast; the helper only
	// uses on('hide') and webContents.on('render-process-gone'|'destroyed').
	disposeHoverCopyDisarm = wireHoverCopyDisarm(
		hoverCopyController,
		ensureNotchWindow() as unknown as HoverCopyWindowLike,
	);

	// Phase-0 diagnostics (presence bug, H-D): the actual userData dir the app
	// reads state.json from. A mismatch vs the inspected file would mean persisted
	// circles never load → 0 sessions → 0 relay connections.
	console.error('[munkel] userData path:', app.getPath('userData'));
	const identityStore = new IdentityStore(app.getPath('userData'), createSafeStorageCodec(safeStorage));
	const persisted = identityStore.load();
	let presenceMonitor: PresenceMonitor;
	const appState = new AppState(
		identityStore,
		broadcastState,
		(message) => showNotchMessage(message, { silent: presenceMonitor?.effectiveStatus !== 'online' }),
		relayError,
		{ isDev },
	);
	activeAppState = appState;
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

	// Apply the persisted opt-in autostart choice (Plan 12 P2.1). Unlike the
	// macOS release, which auto-registers once on first launch, Windows never
	// auto-registers — this only ever re-applies what the user chose last.
	applyLaunchAtLogin(app, persisted.launchAtLogin);

	// Dev-only "Allow in screenshots" (Plan 13 item 5): only ever apply the
	// persisted opt-in outside protection when this IS a dev build (`isDev` =
	// `!app.isPackaged`) — a packaged release launched against a dev-populated
	// userData folder must still start fully capture-protected, matching macOS
	// having no such code path at all in release builds. Defined here (once the
	// store + windows exist) so the `second-instance` recreate path can reuse
	// it; reads the persisted value live so a runtime toggle flip is reflected
	// on a later recreate.
	reapplyPersistedContentProtection = () => {
		applyContentProtection(
			[menuWindow, notchWindow, paletteWindow],
			isDev && identityStore.load().allowInScreenshots,
		);
	};
	reapplyPersistedContentProtection();

	// Rebindable palette-toggle hotkey (Plan 12 P3.1): register the persisted
	// accelerator (default Ctrl+Shift+M). A startup registration failure
	// (e.g. another app already owns the combo) is logged but never fatal —
	// and `currentPaletteHotkey` then stays `null` (unbound) rather than
	// pretending the intended accelerator is bound (confirmed-binding
	// invariant): the settings recorder shows "Not bound" and a later
	// successful rebind heals the state without a restart.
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
			whenWindowReady(win, () => showPalette(win));
		},
		toggleMenu: () => toggleMenuWindow(ensureMenuWindow()),
		setPickerOpen: (open) => {
			pickerOpen = open;
		},
		quitApp: () => app.quit(),
		focusNotchForReply: () => focusNotchForReply(notchWindow),
		unfocusNotchAfterReply: () => unfocusNotchAfterReply(notchWindow),
		setNotchInteractive: (interactive) => {
			setNotchInteractive(interactive);
			syncNotchMouseInteractiveState(notchWindow);
			handleNotchSetInteractive(hoverCopyController, interactive);
		},
		requestNotchHide: () => requestNotchHide(notchWindow),
		resizeNotchToContent: (contentHeight) => resizeNotchToContent(notchWindow, contentHeight),
		setHoverCopyActive: (active) => hoverCopyController?.setActive(active) ?? false,
		loadFullImage: (group, r2Key) => appState.loadFullImage(group, r2Key),
		setNotchPreviewActive: (active) => {
			setPreviewActive(active);
			try {
				setNotchPreviewActive(notchWindow, active);
			} finally {
				syncNotchMouseInteractiveState(notchWindow);
			}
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
		getLastPaletteTarget: () => {
			const state = identityStore.load();
			return { channel: state.lastPaletteChannel, member: state.lastPaletteMember };
		},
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
		getDevEchoBroadcasts: () => appState.getDevEchoBroadcasts(),
		setDevEchoBroadcasts: (enabled) => {
			appState.setDevEchoBroadcasts(enabled);
			return true;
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

	// Dev diagnostic only — gate on the same unspoofable `isDev`
	// (`!app.isPackaged`) as everything else, so a release never prints the
	// smoke log even if launched with NODE_ENV=development.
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
	// The app lives in the tray; windows are only hidden.
});

app.on('before-quit', () => {
	fakeNotchInjector?.dispose();
	fakeNotchInjector = null;
	// Disarm before the blanket unregisterAll so the controller's internal
	// state (and pending idle timer) is cleaned up, not just the OS binding.
	hoverCopyController?.dispose();
	hoverCopyController = null;
	disposeHoverCopyDisarm?.();
	disposeHoverCopyDisarm = null;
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
