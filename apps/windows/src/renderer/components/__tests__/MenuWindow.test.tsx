import { describe, expect, it, beforeEach, afterEach, spyOn } from 'bun:test';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { AppProvider } from '../../store/app-store';
import MenuWindow, { CODE_COPY_FEEDBACK_MS } from '../MenuWindow';
import type { MenuAnchor, StateUpdate, UpdateState } from '../../../shared/types';
import { FakeTimers } from '../../../test-support/fake-timers';
import { SENT_FEEDBACK_MS } from '../menu/useChannelComposers';
import { UP_TO_DATE_NOTICE_MS } from '../menu/useUpdateCheck';

type TestNode = ReturnType<typeof create>['root'];

function textOf(node: TestNode): string {
	return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function iconOf(node: TestNode): string {
	return node.findByType('svg').props['data-icon'];
}

function createMockElectronApi(initialState: StateUpdate) {
	let stateUpdateCb: ((update: StateUpdate) => void) | null = null;
	let githubLoginStateCb: ((state: unknown) => void) | null = null;
	let updateStateCb: ((state: UpdateState) => void) | null = null;
	let relayErrorCb: ((message: string) => void) | null = null;
	let menuShowCb: ((anchor: MenuAnchor) => void) | null = null;
	let displaysChangedCb: (() => void) | null = null;

	const api = {
		hideWindow: () => Promise.resolve(),
		showPalette: () => Promise.resolve(),
		quitApp: () => Promise.resolve(),
		rendererReady: () => Promise.resolve(),
		joinCircle: (_code: string, _relayUrl?: string) => Promise.resolve(),
		leaveCircle: (_code: string) => Promise.resolve(),
		sendChat: (_code: string, _text: string, _to?: string) => Promise.resolve({ ok: true }),
		sendImages: (_code: string, _paths: string[], _caption: string, _to?: string) =>
			Promise.resolve({ ok: true }),
		updateProfile: (_displayName: string, _avatar?: string) => Promise.resolve(),
		setPresenceStatus: (_status: 'online' | 'dnd' | 'away') => Promise.resolve(),
		setRelayUrl: (_code: string, _relayUrl: string) => Promise.resolve(),
		getState: () => Promise.resolve(initialState),
		startGitHubLogin: () => Promise.resolve(),
		cancelGitHubLogin: () => Promise.resolve(),
		githubLogout: () => Promise.resolve(),
		checkForUpdates: () => Promise.resolve({ ok: true }),
		installUpdate: () => Promise.resolve({ ok: true }),
		confirmInstallUpdate: () => Promise.resolve({ ok: true }),
		cancelInstallUpdate: () => Promise.resolve({ ok: true }),
		getLaunchAtLogin: () => Promise.resolve(false),
		setLaunchAtLogin: (_enabled: boolean) => Promise.resolve(true),
		getAutoUpdateCheck: () => Promise.resolve(true),
		setAutoUpdateCheck: (_enabled: boolean) => Promise.resolve(true),
		getPaletteHotkey: () => Promise.resolve('Ctrl+Shift+M'),
		setPaletteHotkey: (accelerator: string) => Promise.resolve({ ok: true, accelerator }),
		isDev: () => Promise.resolve(false),
		getAllowInScreenshots: () => Promise.resolve(false),
		setAllowInScreenshots: (_enabled: boolean) => Promise.resolve(true),
		getShowOwnMessages: () => Promise.resolve(true),
		setShowOwnMessages: (_enabled: boolean) => Promise.resolve(true),
		getDisplays: () => Promise.resolve([] as Array<{ id: number; label: string; isPrimary: boolean }>),
		getPreferredDisplay: () => Promise.resolve(null as number | null),
		setPreferredDisplay: (_displayId: number | null) => Promise.resolve(true),
		showAbout: () => Promise.resolve(),
		openExternalUrl: (_url: string) => Promise.resolve({ ok: true }),
		selectImages: () => Promise.resolve(undefined as string[] | undefined),
		saveClipboardImage: () => Promise.resolve(null as string | null),
		getImagePreview: (_filePath: string) => Promise.resolve(null as string | null),
		discardClipboardImage: (_filePath: string) => Promise.resolve(),
		beginNotchReply: () => Promise.resolve(),
		endNotchReply: () => Promise.resolve(),
		notchSetInteractive: (_interactive: boolean) => Promise.resolve(),
		notchEmpty: () => Promise.resolve(),
		notchResize: (_contentHeight: number) => Promise.resolve(),
		onStateUpdate: (cb: (update: StateUpdate) => void) => {
			stateUpdateCb = cb;
			return () => {
				stateUpdateCb = null;
			};
		},
		onGitHubLoginState: (cb: (state: unknown) => void) => {
			githubLoginStateCb = cb;
			return () => {
				githubLoginStateCb = null;
			};
		},
		onUpdateState: (cb: (state: UpdateState) => void) => {
			updateStateCb = cb;
			return () => {
				updateStateCb = null;
			};
		},
		onNotchMessage: (_cb: unknown) => () => {},
		onRelayError: (cb: (message: string) => void) => {
			relayErrorCb = cb;
			return () => {
				relayErrorCb = null;
			};
		},
		onNotchShow: (_cb: unknown) => () => {},
		onNotchHide: (_cb: unknown) => () => {},
		onNotchUpdate: (_cb: unknown) => () => {},
		onNotchReopen: (_cb: unknown) => () => {},
		setWindowHeld: (_held: boolean) => Promise.resolve(),
		onMenuShow: (cb: (anchor: MenuAnchor) => void) => {
			menuShowCb = cb;
			return () => {
				menuShowCb = null;
			};
		},
		onDisplaysChanged: (cb: () => void) => {
			displaysChangedCb = cb;
			return () => {
				displaysChangedCb = null;
			};
		},
		onPaletteShow: (_cb: unknown) => () => {},
		onPaletteHide: (_cb: unknown) => () => {},

		simulateStateUpdate: (update: StateUpdate) => stateUpdateCb?.(update),
		simulateGitHubLoginState: (state: unknown) => githubLoginStateCb?.(state),
		simulateUpdateState: (state: UpdateState) => updateStateCb?.(state),
		simulateRelayError: (message: string) => relayErrorCb?.(message),
		simulateMenuShow: (anchor: MenuAnchor) => menuShowCb?.(anchor),
		simulateDisplaysChanged: () => displaysChangedCb?.(),
	};

	return api;
}

function makeState(circles: StateUpdate['circles']): StateUpdate {
	return {
		identity: { memberId: 'test-member', displayName: 'Test User' },
		circles,
	};
}

const keydownListeners = new Set<(event: { key: string }) => void>();

function installWindow(electronAPI: ReturnType<typeof createMockElectronApi>) {
	keydownListeners.clear();
	(globalThis as unknown as { document: unknown }).document = { activeElement: null };
	(globalThis as unknown as { window: unknown }).window = {
		electronAPI,
		addEventListener: (_type: string, listener: (event: { key: string }) => void) => keydownListeners.add(listener),
		removeEventListener: (_type: string, listener: (event: { key: string }) => void) =>
			keydownListeners.delete(listener),
	};
}

function pressKey(key: string) {
	for (const listener of [...keydownListeners]) listener({ key });
}

type MenuRoot = ReturnType<typeof create>;

async function openSettings(root: MenuRoot) {
	if (root.root.findAllByProps({ 'data-testid': 'settings-menu' }).length > 0) return;
	await act(async () => {
		root.root.findByProps({ 'data-testid': 'settings-button' }).props.onClick();
		await Promise.resolve();
	});
}

async function settingsRow(root: MenuRoot, testId: string) {
	await openSettings(root);
	return root.root.findByProps({ 'data-testid': testId });
}

async function chooseSetting(root: MenuRoot, testId: string) {
	const row = await settingsRow(root, testId);
	await act(async () => {
		row.props.onClick();
		await Promise.resolve();
	});
}

async function pasteImage(root: MenuRoot) {
	await act(async () => {
		root.root.findByProps({ 'data-testid': 'message-input' }).props.onPaste({
			clipboardData: { types: ['image/png', 'Files'], getData: () => '' },
			preventDefault: () => {},
		});
		await Promise.resolve();
		await Promise.resolve();
	});
}

const mountedRoots = new Set<ReturnType<typeof create>>();

function mountTree(element: React.ReactElement) {
	const root = create(element);
	mountedRoots.add(root);
	const originalUnmount = root.unmount.bind(root);
	root.unmount = () => {
		mountedRoots.delete(root);
		originalUnmount();
	};
	return root;
}

afterEach(async () => {
	for (const root of [...mountedRoots]) {
		await act(async () => {
			root.unmount();
		});
	}
	mountedRoots.clear();
	delete (globalThis as unknown as { document?: unknown }).document;
});

describe('MenuWindow circle leave confirmation', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenu() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	it('clicking the leave button opens the confirmation dialog without calling leaveCircle', async () => {
		const leaveCircleSpy = spyOn(electronApi, 'leaveCircle');
		const root = await renderMenu();

		const leaveButton = root.root.findByProps({ 'data-testid': 'leave-circle-button' });
		expect(leaveButton).toBeDefined();

		await act(async () => {
			leaveButton.props.onClick();
		});

		expect(leaveCircleSpy).toHaveBeenCalledTimes(0);
		const dialog = root.root.findByProps({ 'data-testid': 'leave-dialog-overlay' });
		expect(dialog).toBeDefined();
	});

	it('clicking Cancel closes the dialog without calling leaveCircle', async () => {
		const leaveCircleSpy = spyOn(electronApi, 'leaveCircle');
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		const cancelButton = root.root.findByProps({ 'data-testid': 'leave-dialog-cancel' });
		await act(async () => {
			cancelButton.props.onClick();
		});

		expect(leaveCircleSpy).toHaveBeenCalledTimes(0);
		expect(root.root.findAllByProps({ 'data-testid': 'leave-dialog-overlay' }).length).toBe(0);
	});

	it('pressing Escape closes the dialog without calling leaveCircle', async () => {
		const leaveCircleSpy = spyOn(electronApi, 'leaveCircle');
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		const overlay = root.root.findByProps({ 'data-testid': 'leave-dialog-overlay' });
		await act(async () => {
			overlay.props.onKeyDown({ key: 'Escape', stopPropagation: () => {} });
		});

		expect(leaveCircleSpy).toHaveBeenCalledTimes(0);
		expect(root.root.findAllByProps({ 'data-testid': 'leave-dialog-overlay' }).length).toBe(0);
	});

	it('gives the focus back to the button that opened the dialog', async () => {
		const root = await renderMenu();
		let refocused = 0;
		(globalThis as unknown as { document: unknown }).document = {
			activeElement: {
				focus: () => {
					refocused += 1;
				},
			},
		};
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});
		expect(refocused).toBe(0);
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-dialog-cancel' }).props.onClick();
		});
		expect(refocused).toBe(1);
	});

	it('Escape leaves the settings first and closes the menu after that', async () => {
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const root = await renderMenu();
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'settings-button' }).props.onClick();
		});
		await act(async () => pressKey('Escape'));
		expect(root.root.findAllByProps({ 'data-testid': 'settings-menu' })).toHaveLength(0);
		expect(hideSpy).not.toHaveBeenCalled();
		await act(async () => pressKey('Escape'));
		expect(hideSpy).toHaveBeenCalledTimes(1);
	});

	it('Escape closes only the leave dialog, even when its text has the focus', async () => {
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const root = await renderMenu();
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});
		await act(async () => pressKey('Escape'));
		expect(root.root.findAllByProps({ 'data-testid': 'leave-dialog-overlay' })).toHaveLength(0);
		expect(hideSpy).not.toHaveBeenCalled();
	});

	it('drops a pasted picture whose channel was left while the clipboard was being read', async () => {
		let save: ((path: string) => void) | undefined;
		electronApi.saveClipboardImage = () => new Promise((resolve) => (save = resolve));
		const discardSpy = spyOn(electronApi, 'discardClipboardImage');
		const joined = makeState([
			{ code: 'blue-table-42', groupId: 'group-1', isConnected: true, members: [], relayUrl: 'wss://relay.example' },
		]);
		const root = await renderMenu();
		await pasteImage(root);
		await act(async () => electronApi.simulateStateUpdate(makeState([])));
		await act(async () => {
			save?.('C:\\temp\\late.png');
			await Promise.resolve();
			await Promise.resolve();
		});
		await act(async () => electronApi.simulateStateUpdate(joined));
		expect(root.root.findAllByProps({ className: 'image-attachment-chip' })).toHaveLength(0);
		expect(discardSpy).toHaveBeenCalledWith('C:\\temp\\late.png');
	});

	it('clicking the backdrop closes the dialog without calling leaveCircle', async () => {
		const leaveCircleSpy = spyOn(electronApi, 'leaveCircle');
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		const overlay = root.root.findByProps({ 'data-testid': 'leave-dialog-overlay' });
		await act(async () => {
			overlay.props.onClick({ target: overlay, currentTarget: overlay, stopPropagation: () => {} });
		});

		expect(leaveCircleSpy).toHaveBeenCalledTimes(0);
		expect(root.root.findAllByProps({ 'data-testid': 'leave-dialog-overlay' }).length).toBe(0);
	});

	it('clicking Leave calls leaveCircle(code) exactly once and closes the dialog', async () => {
		const leaveCircleSpy = spyOn(electronApi, 'leaveCircle');
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		const confirmButton = root.root.findByProps({ 'data-testid': 'leave-dialog-confirm' });
		await act(async () => {
			confirmButton.props.onClick();
		});

		expect(leaveCircleSpy).toHaveBeenCalledTimes(1);
		expect(leaveCircleSpy).toHaveBeenCalledWith('blue-table-42');
		expect(root.root.findAllByProps({ 'data-testid': 'leave-dialog-overlay' }).length).toBe(0);
	});

	it('exposes modal ARIA attributes on the dialog', async () => {
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		const dialog = root.root.findByProps({ 'data-testid': 'leave-dialog-overlay' });
		expect(dialog).toBeDefined();

		const card = dialog.children.find(
			(child: { props?: { role?: string } }) => child.props?.role === 'dialog',
		);
		expect(card).toBeDefined();
		expect(card.props['aria-modal']).toBe('true');
		expect(card.props['aria-labelledby']).toBeDefined();
		expect(card.props['aria-labelledby']).toContain('leave-dialog-title-');
	});

	it('auto-closes the dialog when the circle is removed from state', async () => {
		const leaveCircleSpy = spyOn(electronApi, 'leaveCircle');
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		expect(root.root.findAllByProps({ 'data-testid': 'leave-dialog-overlay' }).length).toBe(1);

		await act(async () => {
			electronApi.simulateStateUpdate(makeState([]));
		});

		expect(leaveCircleSpy).toHaveBeenCalledTimes(0);
		expect(root.root.findAllByProps({ 'data-testid': 'leave-dialog-overlay' }).length).toBe(0);
	});

	it('wraps Tab focus from the last button back to the first', async () => {
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		const overlay = root.root.findByProps({ 'data-testid': 'leave-dialog-overlay' });
		const confirmButton = root.root.findByProps({ 'data-testid': 'leave-dialog-confirm' });
		let prevented = false;

		await act(async () => {
			overlay.props.onKeyDown({
				target: confirmButton,
				key: 'Tab',
				shiftKey: false,
				preventDefault: () => {
					prevented = true;
				},
				stopPropagation: () => {},
			});
		});

		expect(prevented).toBe(true);
	});

	it('wraps Shift+Tab focus from the first button back to the last', async () => {
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});

		const overlay = root.root.findByProps({ 'data-testid': 'leave-dialog-overlay' });
		const cancelButton = root.root.findByProps({ 'data-testid': 'leave-dialog-cancel' });
		let prevented = false;

		await act(async () => {
			overlay.props.onKeyDown({
				target: cancelButton,
				key: 'Tab',
				shiftKey: true,
				preventDefault: () => {
					prevented = true;
				},
				stopPropagation: () => {},
			});
		});

		expect(prevented).toBe(true);
	});
});

describe('MenuWindow settings display-name Enter save (P1.2)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenuWithNameField() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		await chooseSetting(root!, 'change-name-button');

		return root!;
	}

	it('pressing Enter in the display-name field commits the new name exactly once', async () => {
		const updateProfileSpy = spyOn(electronApi, 'updateProfile');
		const root = await renderMenuWithNameField();

		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});

		let prevented = false;
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {
					prevented = true;
				},
				stopPropagation: () => {},
			});
		});

		expect(prevented).toBe(true);
		expect(updateProfileSpy).toHaveBeenCalledTimes(1);
		expect(updateProfileSpy).toHaveBeenCalledWith('New Name', undefined);
	});

	it('a blur that follows the Enter commit does not re-submit the same name', async () => {
		const updateProfileSpy = spyOn(electronApi, 'updateProfile');
		const root = await renderMenuWithNameField();

		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});

		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});

		expect(root.root.findAllByProps({ 'data-testid': 'display-name-input' })).toHaveLength(0);
		await chooseSetting(root, 'change-name-button');
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'display-name-input' }).props.onBlur();
		});

		expect(updateProfileSpy).toHaveBeenCalledTimes(1);
		expect(updateProfileSpy).toHaveBeenCalledWith('New Name', undefined);
	});

	it('does not call updateProfile when Enter is pressed without changing the name', async () => {
		const updateProfileSpy = spyOn(electronApi, 'updateProfile');
		const root = await renderMenuWithNameField();

		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});

		expect(updateProfileSpy).toHaveBeenCalledTimes(0);
	});

	it('does not call updateProfile when Enter is pressed with a whitespace-only name', async () => {
		const updateProfileSpy = spyOn(electronApi, 'updateProfile');
		const root = await renderMenuWithNameField();

		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: '   ' } });
		});

		let prevented = false;
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {
					prevented = true;
				},
				stopPropagation: () => {},
			});
		});

		expect(prevented).toBe(true);
		expect(root.root.findAllByProps({ 'data-testid': 'display-name-input' })).toHaveLength(0);
		expect(updateProfileSpy).toHaveBeenCalledTimes(0);
	});

	it('Escape drops the typed name and closes only the field', async () => {
		const updateProfileSpy = spyOn(electronApi, 'updateProfile');
		const root = await renderMenuWithNameField();
		const input = () => root.root.findByProps({ 'data-testid': 'display-name-input' });
		await act(async () => {
			input().props.onChange({ target: { value: 'Half a na' } });
		});
		let stopped = false;
		await act(async () => {
			input().props.onKeyDown({ key: 'Escape', preventDefault: () => {}, stopPropagation: () => (stopped = true) });
		});
		expect(stopped).toBe(true);
		expect(root.root.findAllByProps({ 'data-testid': 'display-name-input' })).toHaveLength(0);
		await chooseSetting(root, 'change-name-button');
		expect(input().props.value).toBe('Test User');
		expect(updateProfileSpy).not.toHaveBeenCalled();
	});

	it('ignores other keys in the display-name field', async () => {
		const updateProfileSpy = spyOn(electronApi, 'updateProfile');
		const root = await renderMenuWithNameField();

		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});

		let prevented = false;
		await act(async () => {
			input.props.onKeyDown({
				key: 'a',
				preventDefault: () => {
					prevented = true;
				},
				stopPropagation: () => {},
			});
		});

		expect(prevented).toBe(false);
		expect(updateProfileSpy).toHaveBeenCalledTimes(0);
	});

	// Regression test for a MAJOR review finding: updateName() used to set
	// lastSavedNameRef.current = name *before* the `void updateProfile(name)`
	// promise settled. If the IPC call rejected (relay/main-process error),
	// the ref was already updated to the failed name, so a later retry with
	// the same text was treated as "unchanged" and silently dropped. Fixed by
	// only committing the ref inside updateProfile(name).then(...).
	it('retries the same name after a failed updateProfile instead of silently dropping it', async () => {
		let rejectNext = true;
		const failingUpdateProfile = (_name: string) =>
			rejectNext ? Promise.reject(new Error('relay offline')) : Promise.resolve();
		electronApi.updateProfile = failingUpdateProfile;
		const updateProfileSpy = spyOn(electronApi, 'updateProfile');
		const root = await renderMenuWithNameField();

		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});

		// First Enter: the IPC call rejects.
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
			await Promise.resolve().catch(() => {});
		});

		expect(updateProfileSpy).toHaveBeenCalledTimes(1);

		// Second Enter with the *same* unchanged text should retry, since the
		// first attempt never actually succeeded.
		rejectNext = false;
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});

		expect(updateProfileSpy).toHaveBeenCalledTimes(2);
	});

	// Regression test for a MAJOR review finding: updateName() had no
	// generation guard, so if two submits (A then B) resolved out of order
	// (B first, then a late A), the stale A resolve could overwrite
	// lastSavedNameRef back to A's name even though B was the most recent
	// submit. Fixed by only letting the settle whose generation matches the
	// latest submit mutate lastSavedNameRef.
	it('when submit A resolves after submit B, only B is committed as the saved name', async () => {
		let resolveA: (() => void) | undefined;
		let resolveB: (() => void) | undefined;
		const calls: string[] = [];
		electronApi.updateProfile = (name: string) => {
			calls.push(name);
			if (calls.length === 1) {
				return new Promise<void>((resolve) => {
					resolveA = resolve;
				});
			}
			return new Promise<void>((resolve) => {
				resolveB = resolve;
			});
		};
		const root = await renderMenuWithNameField();
		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		// Submit A ("Name A") via Enter, then submit B ("Name B") via Enter
		// before A has resolved — both IPC calls are now in flight.
		await act(async () => {
			input.props.onChange({ target: { value: 'Name A' } });
		});
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});
		await act(async () => {
			input.props.onChange({ target: { value: 'Name B' } });
		});
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});

		expect(calls).toEqual(['Name A', 'Name B']);

		// B resolves first (out of order).
		await act(async () => {
			resolveB?.();
			await Promise.resolve();
		});

		// Then the stale A resolves late.
		await act(async () => {
			resolveA?.();
			await Promise.resolve();
		});

		// Retyping "Name A" and pressing Enter again must be treated as a real
		// change (i.e. lastSavedNameRef points at "Name B", not "Name A"),
		// proving the late A-resolve never overwrote it.
		await chooseSetting(root, 'change-name-button');
		const reopened = root.root.findByProps({ 'data-testid': 'display-name-input' });
		await act(async () => {
			reopened.props.onChange({ target: { value: 'Name A' } });
		});
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'display-name-input' }).props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});

		expect(calls).toEqual(['Name A', 'Name B', 'Name A']);
	});

	// Regression test for a CRITICAL review finding: lastSavedNameRef is only
	// committed once the updateProfile promise *resolves*, so the blur that
	// synchronously follows an Enter commit (Enter commits, then blurs the
	// input) still saw the name as unsaved and started a second, duplicate
	// updateProfile call under a new generation. A deferred (manually
	// resolvable) promise is essential here: with a Promise.resolve() mock,
	// act() flushes the resolve before onBlur runs and the bug is masked.
	// Fixed by the synchronously-set inFlightNameRef.
	it('a blur firing while the Enter-triggered save is still in flight does not double-submit', async () => {
		let resolveSave: (() => void) | undefined;
		const calls: string[] = [];
		electronApi.updateProfile = (name: string) => {
			calls.push(name);
			return new Promise<void>((resolve) => {
				resolveSave = resolve;
			});
		};
		const root = await renderMenuWithNameField();
		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});

		// Enter commits (save now in flight, promise NOT yet settled), then the
		// blur handler runs synchronously via the Enter handler's blur() call —
		// exactly the real DOM event order.
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});

		expect(calls).toEqual(['New Name']);

		await act(async () => {
			input.props.onBlur();
		});
		expect(calls).toEqual(['New Name']);

		await act(async () => {
			resolveSave?.();
			await Promise.resolve();
		});
		expect(root.root.findAllByProps({ 'data-testid': 'display-name-input' })).toHaveLength(0);

		expect(calls).toEqual(['New Name']);
	});

	// After a failed save, an immediate Enter on the *same* name must retry:
	// the in-flight slot is released on rejection, so the duplicate-submit
	// guard must not swallow the retry.
	it('an Enter retry of the same name straight after a rejected save goes through', async () => {
		let rejectSave: ((err: Error) => void) | undefined;
		const calls: string[] = [];
		electronApi.updateProfile = (name: string) => {
			calls.push(name);
			return new Promise<void>((_resolve, reject) => {
				rejectSave = reject;
			});
		};
		const root = await renderMenuWithNameField();
		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});
		expect(calls).toEqual(['New Name']);

		await act(async () => {
			rejectSave?.(new Error('relay offline'));
			await Promise.resolve().catch(() => {});
		});

		// Immediate retry with the unchanged name.
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});

		expect(calls).toEqual(['New Name', 'New Name']);
	});
});

describe('MenuWindow settings display-name save error feedback', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenuWithNameField() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		await chooseSetting(root!, 'change-name-button');

		return root!;
	}

	it('shows an error hint when updateProfile rejects, and clears it on the next successful save', async () => {
		let reject = true;
		electronApi.updateProfile = (_name: string) =>
			reject ? Promise.reject(new Error('relay offline')) : Promise.resolve();
		const root = await renderMenuWithNameField();
		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});

		expect(root.root.findAllByProps({ 'data-testid': 'display-name-error' }).length).toBe(0);

		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
			await Promise.resolve().catch(() => {});
		});

		const errorHint = root.root.findByProps({ 'data-testid': 'display-name-error' });
		expect(errorHint).toBeDefined();

		// The field stays editable — the same input node is still present and
		// accepts further changes.
		await act(async () => {
			input.props.onChange({ target: { value: 'New Name Retry' } });
		});

		reject = false;
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
			await Promise.resolve();
		});

		expect(root.root.findAllByProps({ 'data-testid': 'display-name-error' }).length).toBe(0);
	});

	// A late REJECT of a stale generation must not surface the error hint
	// when a newer submit has already succeeded — the user's latest intent
	// was saved, so showing "Saving failed" would be wrong.
	it('does not show the error hint when a stale save rejects after a newer save succeeded', async () => {
		let rejectA: ((err: Error) => void) | undefined;
		let resolveB: (() => void) | undefined;
		const calls: string[] = [];
		electronApi.updateProfile = (name: string) => {
			calls.push(name);
			if (calls.length === 1) {
				return new Promise<void>((_resolve, reject) => {
					rejectA = reject;
				});
			}
			return new Promise<void>((resolve) => {
				resolveB = resolve;
			});
		};
		const root = await renderMenuWithNameField();
		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		// Submit A, then B while A is still pending.
		await act(async () => {
			input.props.onChange({ target: { value: 'Name A' } });
		});
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});
		await act(async () => {
			input.props.onChange({ target: { value: 'Name B' } });
		});
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
		});
		expect(calls).toEqual(['Name A', 'Name B']);

		// Newer save B succeeds first…
		await act(async () => {
			resolveB?.();
			await Promise.resolve();
		});

		// …then the stale A rejects late. No error hint may appear.
		await act(async () => {
			rejectA?.(new Error('relay offline'));
			await Promise.resolve().catch(() => {});
		});

		expect(root.root.findAllByProps({ 'data-testid': 'display-name-error' }).length).toBe(0);
	});

	// The 4s auto-hide timer must not fire against an unmounted component
	// (cleanup effect clears it on unmount).
	it('unmounting while the error-hint timer is pending does not throw or update state', async () => {
		electronApi.updateProfile = (_name: string) => Promise.reject(new Error('relay offline'));
		const root = await renderMenuWithNameField();
		const input = root.root.findByProps({ 'data-testid': 'display-name-input' });

		await act(async () => {
			input.props.onChange({ target: { value: 'New Name' } });
		});
		await act(async () => {
			input.props.onKeyDown({
				key: 'Enter',
				preventDefault: () => {},
				stopPropagation: () => {},
			});
			await Promise.resolve().catch(() => {});
		});

		expect(root.root.findAllByProps({ 'data-testid': 'display-name-error' }).length).toBe(1);

		// Unmount while the 4s auto-hide timeout is still pending.
		await act(async () => {
			root.unmount();
		});
	});
});

describe('MenuWindow launch-at-login toggle (P2.1)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenuWithSettingsOpen() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		const settingsButton = root!.root.findByProps({ 'data-testid': 'settings-button' });
		await act(async () => {
			settingsButton.props.onClick({ stopPropagation: () => {} });
			await Promise.resolve();
		});

		return root!;
	}

	it('defaults to unchecked when no launch-at-login preference is persisted', async () => {
		const root = await renderMenuWithSettingsOpen();
		const checkbox = await settingsRow(root, 'launch-at-login-checkbox');
		expect(checkbox.props['aria-checked']).toBe(false);
	});

	it('reflects a persisted true preference fetched on mount', async () => {
		electronApi.getLaunchAtLogin = () => Promise.resolve(true);
		const root = await renderMenuWithSettingsOpen();
		const checkbox = await settingsRow(root, 'launch-at-login-checkbox');
		expect(checkbox.props['aria-checked']).toBe(true);
	});

	it('toggling calls setLaunchAtLogin(true) and reflects the new checked state', async () => {
		const setSpy = spyOn(electronApi, 'setLaunchAtLogin');
		const root = await renderMenuWithSettingsOpen();

		await chooseSetting(root, 'launch-at-login-checkbox');

		expect(setSpy).toHaveBeenCalledTimes(1);
		expect(setSpy).toHaveBeenCalledWith(true);
		const checkbox = await settingsRow(root, 'launch-at-login-checkbox');
		expect(checkbox.props['aria-checked']).toBe(true);
	});

	it('toggling off calls setLaunchAtLogin(false) when currently enabled', async () => {
		electronApi.getLaunchAtLogin = () => Promise.resolve(true);
		const setSpy = spyOn(electronApi, 'setLaunchAtLogin');
		const root = await renderMenuWithSettingsOpen();

		await chooseSetting(root, 'launch-at-login-checkbox');

		expect(setSpy).toHaveBeenCalledWith(false);
	});

	it('snaps the checkbox back to its previous state when setLaunchAtLogin fails', async () => {
		electronApi.setLaunchAtLogin = (_enabled: boolean) => Promise.resolve(false);
		const root = await renderMenuWithSettingsOpen();

		await chooseSetting(root, 'launch-at-login-checkbox');

		const checkbox = await settingsRow(root, 'launch-at-login-checkbox');
		expect(checkbox.props['aria-checked']).toBe(false);
	});

	// In-flight guard: a rapid double-click must not fire a second IPC call
	// while the first is still unresolved (analogous to inFlightNameRef on
	// the display-name save). A deferred promise is essential here — with a
	// Promise.resolve() mock, act() would settle call #1 before click #2.
	it('ignores a second toggle while the first setLaunchAtLogin call is still in flight', async () => {
		let resolveFirst: ((ok: boolean) => void) | undefined;
		const calls: boolean[] = [];
		electronApi.setLaunchAtLogin = (enabled: boolean) => {
			calls.push(enabled);
			return new Promise<boolean>((resolve) => {
				resolveFirst = resolve;
			});
		};
		const root = await renderMenuWithSettingsOpen();

		// Two clicks in the same interaction burst; the first promise is
		// still pending when the second click lands.
		await chooseSetting(root, 'launch-at-login-checkbox');
		await chooseSetting(root, 'launch-at-login-checkbox');

		expect(calls).toEqual([true]);

		// After the first call settles, toggling works again.
		await act(async () => {
			resolveFirst?.(true);
			await Promise.resolve();
		});
		await chooseSetting(root, 'launch-at-login-checkbox');

		expect(calls).toEqual([true, false]);
	});
});

describe('MenuWindow M3 parity and hardening', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;
	let root: ReturnType<typeof create> | undefined;
	let timers: FakeTimers;

	beforeEach(() => {
		timers = new FakeTimers();
		timers.install();
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [{ memberId: 'peer-1', displayName: 'Alice', joinedAt: '2026-01-01T00:00:00.000Z' }],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(async () => {
		timers.restore();
		if (root) {
			await act(async () => {
				root!.unmount();
			});
			root = undefined;
		}
		delete (globalThis as unknown as { window?: unknown }).window;
		delete (globalThis as unknown as { navigator?: unknown }).navigator;
	});

	async function renderMenu() {
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	function offlineState(): StateUpdate {
		return makeState([
			{ code: 'blue-table-42', groupId: 'group-1', isConnected: false, members: [], relayUrl: 'wss://relay.example' },
		]);
	}

	it('clears the offline notice on its own once every channel is connected again', async () => {
		electronApi.getState = () => Promise.resolve(offlineState());
		const menu = await renderMenu();
		await act(async () => {
			electronApi.simulateRelayError('connect ECONNREFUSED 127.0.0.1:8787');
		});
		expect(menu.root.findAllByProps({ 'data-testid': 'relay-error-banner' })).toHaveLength(1);

		const online = offlineState();
		online.circles[0].isConnected = true;
		await act(async () => {
			electronApi.simulateStateUpdate(online);
		});
		await act(async () => {
			electronApi.simulateStateUpdate(offlineState());
		});
		expect(menu.root.findAllByProps({ 'data-testid': 'relay-error-banner' })).toHaveLength(0);
	});

	it('names the channel when only one of several is offline', async () => {
		const mixed = offlineState();
		mixed.circles.push({ ...mixed.circles[0], code: 'amber-fox-7', groupId: 'group-2', isConnected: true });
		electronApi.getState = () => Promise.resolve(mixed);
		const menu = await renderMenu();
		await act(async () => {
			electronApi.simulateRelayError('socket hang up');
		});
		expect(textOf(menu.root.findByProps({ 'data-testid': 'relay-error-banner' }))).toBe(
			'blue-table-42 is offline. Reconnecting…',
		);
	});

	it('shows the custom relay field from the settings menu and passes it on when joining', async () => {
		const joinSpy = spyOn(electronApi, 'joinCircle');
		const menu = await renderMenu();
		expect(menu.root.findAllByProps({ 'data-testid': 'relay-url-input' })).toHaveLength(0);

		await chooseSetting(menu, 'custom-relay-button');
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'relay-url-input' }).props.onChange({ target: { value: 'wss://my.relay' } });
			menu.root.findByProps({ 'data-testid': 'join-code-input' }).props.onChange({ target: { value: 'my-room' } });
		});
		await act(async () => {
			menu.root.findByProps({ className: 'join-area' }).props.onSubmit({ preventDefault: () => {} });
			await Promise.resolve();
		});
		expect(joinSpy).toHaveBeenCalledWith('my-room', 'wss://my.relay');
		expect(menu.root.findAllByProps({ 'data-testid': 'relay-url-input' })).toHaveLength(0);
	});

	it('forgets a typed relay when the field is hidden again', async () => {
		const joinSpy = spyOn(electronApi, 'joinCircle');
		const menu = await renderMenu();
		await chooseSetting(menu, 'custom-relay-button');
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'relay-url-input' }).props.onChange({ target: { value: 'wss://my.relay' } });
		});
		expect((await settingsRow(menu, 'custom-relay-button')).props['aria-checked']).toBe(true);
		await chooseSetting(menu, 'custom-relay-button');
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'join-code-input' }).props.onChange({ target: { value: 'my-room' } });
		});
		await act(async () => {
			menu.root.findByProps({ className: 'join-area' }).props.onSubmit({ preventDefault: () => {} });
			await Promise.resolve();
		});
		expect(joinSpy).toHaveBeenCalledWith('my-room', undefined);
	});

	it('closes the menu on a click in the empty rest of the window, but not on the panel', async () => {
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const menu = await renderMenu();
		const stage = menu.root.findByProps({ 'data-testid': 'menu-stage' });
		await act(async () => {
			stage.props.onClick({ target: 'panel', currentTarget: 'stage' });
		});
		expect(hideSpy).not.toHaveBeenCalled();
		await act(async () => {
			stage.props.onClick({ target: 'stage', currentTarget: 'stage' });
		});
		expect(hideSpy).toHaveBeenCalledTimes(1);
	});

	it('opens on the main view and hugs the reported taskbar corner', async () => {
		const menu = await renderMenu();
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'settings-button' }).props.onClick();
		});
		expect(menu.root.findAllByProps({ 'data-testid': 'settings-menu' })).toHaveLength(1);

		await act(async () => {
			electronApi.simulateMenuShow({ vertical: 'top', horizontal: 'left' });
		});
		expect(menu.root.findAllByProps({ 'data-testid': 'settings-menu' })).toHaveLength(0);
		expect(menu.root.findByProps({ 'data-testid': 'menu-stage' }).props.className).toBe(
			'menu-stage menu-stage-top menu-stage-left',
		);
	});

	it('refreshes the display list while the settings are open', async () => {
		let displays = [{ id: 1, label: 'Built-in Display', isPrimary: true }];
		electronApi.getDisplays = () => Promise.resolve(displays);
		const menu = await renderMenu();
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'settings-button' }).props.onClick();
			await Promise.resolve();
		});
		await chooseSetting(menu, 'preferred-display-button');
		expect(menu.root.findAllByProps({ 'data-testid': 'preferred-display-1' })).toHaveLength(1);
		expect(menu.root.findAllByProps({ 'data-testid': 'preferred-display-2' })).toHaveLength(0);

		displays = [...displays, { id: 2, label: 'DELL', isPrimary: false }];
		await act(async () => {
			electronApi.simulateDisplaysChanged();
			await Promise.resolve();
		});
		expect(menu.root.findAllByProps({ 'data-testid': 'preferred-display-2' })).toHaveLength(1);
	});

	it('opens without the status list that was left open last time', async () => {
		const menu = await renderMenu();
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'status-picker' }).props.onClick();
		});
		expect(menu.root.findAllByProps({ role: 'menu' })).toHaveLength(1);
		await act(async () => {
			electronApi.simulateMenuShow({ vertical: 'bottom', horizontal: 'right' });
		});
		expect(menu.root.findAllByProps({ role: 'menu' })).toHaveLength(0);
	});

	it('keeps its window alive while something is typed', async () => {
		const heldSpy = spyOn(electronApi, 'setWindowHeld');
		const menu = await renderMenu();
		const typeCode = (value: string) =>
			act(async () => {
				menu.root.findByProps({ 'data-testid': 'join-code-input' }).props.onChange({ target: { value } });
			});
		await typeCode('red-door');
		expect(heldSpy).toHaveBeenLastCalledWith(true);
		await typeCode('');
		expect(heldSpy).toHaveBeenLastCalledWith(false);
	});

	it('changes the presence status from the footer', async () => {
		const setSpy = spyOn(electronApi, 'setPresenceStatus');
		const menu = await renderMenu();
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'status-picker' }).props.onClick();
		});
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'status-option-dnd' }).props.onClick();
			await Promise.resolve();
		});
		expect(setSpy).toHaveBeenCalledWith('dnd');
		expect(menu.root.findAllByProps({ role: 'menu' })).toHaveLength(0);
	});

	it('M4: displays and dismisses relayError banner', async () => {
		electronApi.getState = () => Promise.resolve(offlineState());
		const menu = await renderMenu();
		expect(menu.root.findAllByProps({ 'data-testid': 'relay-error-banner' })).toHaveLength(0);

		await act(async () => {
			electronApi.simulateRelayError('getaddrinfo ENOTFOUND relay.munkel.app');
		});
		const banner = menu.root.findByProps({ 'data-testid': 'relay-error-banner' });
		expect(textOf(banner)).toBe('Offline. Reconnecting…');

		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'relay-error-dismiss' }).props.onClick();
		});
		expect(menu.root.findAllByProps({ 'data-testid': 'relay-error-banner' })).toHaveLength(0);
	});

	it('M5: surfaces join and leave errors inline without crashing', async () => {
		electronApi.joinCircle = () => Promise.reject(new Error('Invalid relay host'));
		electronApi.leaveCircle = () => Promise.reject(new Error('Failed to disconnect'));
		const menu = await renderMenu();

		const joinInput = menu.root.findByProps({ placeholder: 'Your channel' });
		await act(async () => {
			joinInput.props.onChange({ target: { value: 'bad-room-11' } });
		});
		const form = menu.root.findByProps({ className: 'join-area' });
		await act(async () => {
			form.props.onSubmit({ preventDefault: () => {} });
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(menu.root.findByProps({ 'data-testid': 'join-error' }).props.children).toBe('Invalid relay host');

		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'leave-dialog-confirm' }).props.onClick();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(menu.root.findByProps({ 'data-testid': 'leave-error' }).props.children).toBe('Failed to disconnect');
	});

	it('strips Electron IPC invoke prefix from join and leave errors', async () => {
		electronApi.joinCircle = () =>
			Promise.reject(new Error("Error invoking remote method 'join-circle': Error: Relay URL must use wss://"));
		electronApi.leaveCircle = () =>
			Promise.reject(new Error("Error invoking remote method 'leave-circle': Network error"));
		const menu = await renderMenu();

		const joinInput = menu.root.findByProps({ placeholder: 'Your channel' });
		await act(async () => {
			joinInput.props.onChange({ target: { value: 'bad-room-11' } });
		});
		await act(async () => {
			menu.root.findByProps({ className: 'join-area' }).props.onSubmit({ preventDefault: () => {} });
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(menu.root.findByProps({ 'data-testid': 'join-error' }).props.children).toBe('Relay URL must use wss://');

		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'leave-circle-button' }).props.onClick();
		});
		await act(async () => {
			menu.root.findByProps({ 'data-testid': 'leave-dialog-confirm' }).props.onClick();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(menu.root.findByProps({ 'data-testid': 'leave-error' }).props.children).toBe('Network error');
	});

	it('L1: protects focused displayName input from external state updates and syncs when unfocused', async () => {
		const menu = await renderMenu();
		await chooseSetting(menu, 'change-name-button');

		const input = () => menu.root.findByProps({ 'data-testid': 'display-name-input' });
		await act(async () => {
			input().props.onFocus();
			input().props.onChange({ target: { value: 'Typing Draft' } });
		});
		await act(async () => {
			electronApi.simulateStateUpdate({
				identity: { memberId: 'test-member', displayName: 'Remote Update' },
				circles: [],
			});
		});
		expect(input().props.value).toBe('Typing Draft');

		await act(async () => {
			input().props.onBlur();
			await Promise.resolve();
		});
		await act(async () => {
			electronApi.simulateStateUpdate({
				identity: { memberId: 'test-member', displayName: 'Synced Name' },
				circles: [],
			});
		});
		await chooseSetting(menu, 'change-name-button');
		expect(input().props.value).toBe('Synced Name');
	});

	it('rolls a valid word-word-NN code when clicking the random code button', async () => {
		const menu = await renderMenu();
		const rollButton = menu.root.findByProps({ 'data-testid': 'roll-code-button' });
		await act(async () => {
			rollButton.props.onClick();
		});
		const joinInput = menu.root.findByProps({ placeholder: 'Your channel' });
		expect(joinInput.props.value).toMatch(/^[a-z]+-[a-z]+-[a-z]+-[a-z]+-[1-9][0-9]$/);
	});

	it('lists the displays in a submenu, updates the preferred one, and triggers About Munkel', async () => {
		electronApi.getDisplays = () =>
			Promise.resolve([
				{ id: 1, label: 'Display 1 (Primary)', isPrimary: true },
				{ id: 2, label: 'Display 2', isPrimary: false },
			]);
		const setPreferredSpy = spyOn(electronApi, 'setPreferredDisplay');
		const showAboutSpy = spyOn(electronApi, 'showAbout');
		const menu = await renderMenu();

		await chooseSetting(menu, 'preferred-display-button');
		expect(menu.root.findByProps({ 'data-testid': 'preferred-display-auto' }).props['aria-checked']).toBe(true);
		await chooseSetting(menu, 'preferred-display-2');
		expect(setPreferredSpy).toHaveBeenCalledWith(2);
		expect(menu.root.findAllByProps({ role: 'menu' })).toHaveLength(0);

		await chooseSetting(menu, 'preferred-display-button');
		expect(menu.root.findByProps({ 'data-testid': 'preferred-display-2' }).props['aria-checked']).toBe(true);

		await chooseSetting(menu, 'about-munkel-button');
		expect(showAboutSpy).toHaveBeenCalledTimes(1);
	});

	it('drives the settings menu with the keyboard', async () => {
		electronApi.getDisplays = () => Promise.resolve([{ id: 7, label: 'DELL', isPrimary: true }]);
		const setPreferredSpy = spyOn(electronApi, 'setPreferredDisplay');
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const menu = await renderMenu();
		await openSettings(menu);
		const menus = () => menu.root.findAllByProps({ role: 'menu' });
		const press = async (key: string) => {
			let handled = false;
			await act(async () => {
				menus()[menus().length - 1].props.onKeyDown({
					key,
					preventDefault: () => {},
					stopPropagation: () => {
						handled = true;
					},
				});
				await Promise.resolve();
			});
			return handled;
		};
		const highlighted = () =>
			menu.root.findAllByProps({ className: 'popup-row active' }).map((row) => row.props['data-testid']);

		expect(highlighted()).toEqual([]);
		await press('ArrowDown');
		expect(highlighted()).toEqual(['about-munkel-button']);
		await press('ArrowUp');
		expect(highlighted()).toEqual(['quit-button']);

		await press('Home');
		for (let i = 0; i < 5; i += 1) await press('ArrowDown');
		expect(highlighted()).toEqual(['preferred-display-button']);
		await press('ArrowRight');
		expect(highlighted()).toEqual(['preferred-display-button', 'preferred-display-auto']);
		await press('ArrowLeft');
		expect(highlighted()).toEqual(['preferred-display-button']);
		await press('Enter');
		await press('ArrowDown');
		await press('Enter');
		expect(setPreferredSpy).toHaveBeenCalledWith(7);
		expect(menus()).toHaveLength(0);

		await openSettings(menu);
		expect(await press('Escape')).toBe(true);
		expect(menus()).toHaveLength(0);
		expect(hideSpy).not.toHaveBeenCalled();
	});

	it('opens the display submenu on hover and closes it when another row is hovered', async () => {
		const menu = await renderMenu();
		const hover = async (testId: string) => {
			const row = await settingsRow(menu, testId);
			await act(async () => row.props.onMouseEnter());
		};
		await hover('preferred-display-button');
		expect(menu.root.findAllByProps({ role: 'menu' })).toHaveLength(2);
		await hover('quit-button');
		expect(menu.root.findAllByProps({ role: 'menu' })).toHaveLength(1);
	});

	it('offers signing out only to a signed-in user', async () => {
		const logoutSpy = spyOn(electronApi, 'githubLogout');
		const menu = await renderMenu();
		await openSettings(menu);
		expect(menu.root.findAllByProps({ 'data-testid': 'sign-out-button' })).toHaveLength(0);
		await act(async () => {
			electronApi.simulateStateUpdate({
				identity: {
					memberId: 'test-member',
					displayName: 'Test User',
					githubLogin: 'test',
					presenceStatus: 'online',
					effectiveStatus: 'online',
				},
				circles: [],
			});
		});
		await chooseSetting(menu, 'sign-out-button');
		expect(logoutSpy).toHaveBeenCalledTimes(1);
	});

	it('copies GitHub device user code via the Copy button and shows Copied feedback', async () => {
		const copied: string[] = [];
		(globalThis as unknown as { navigator: unknown }).navigator = {
			clipboard: {
				writeText: (text: string) => {
					copied.push(text);
					return Promise.resolve();
				},
			},
		};
		const menu = await renderMenu();
		await act(async () => {
			electronApi.simulateGitHubLoginState({
				phase: 'awaiting',
				userCode: 'ABCD-1234',
				verificationUri: 'https://github.com/login/device',
			});
		});

		const copyBtn = () => menu.root.findByProps({ 'data-testid': 'github-copy-code-button' });
		expect(copyBtn().props['aria-label']).toBe('Copy code');
		await act(async () => {
			copyBtn().props.onClick();
			await Promise.resolve();
		});
		expect(copied).toEqual(['ABCD-1234']);
		expect(copyBtn().props['aria-label']).toBe('Copied');
		expect(iconOf(copyBtn())).toBe('check');
	});

	it('calls discardClipboardImage when removing an attached image', async () => {
		electronApi.saveClipboardImage = () => Promise.resolve('C:\\temp\\clip-1.png');
		const discardSpy = spyOn(electronApi, 'discardClipboardImage');
		const menu = await renderMenu();

		expect(menu.root.findAllByProps({ 'data-testid': 'attach-images-button' })).toHaveLength(0);
		await pasteImage(menu);
		const removeBtn = menu.root.findByProps({ 'aria-label': 'Remove clip-1.png' });
		await act(async () => {
			removeBtn.props.onClick();
		});
		expect(discardSpy).toHaveBeenCalledWith('C:\\temp\\clip-1.png');
	});
});

describe('MenuWindow auto-update "Check Automatically" toggle (P3.7)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenuWithSettingsOpen() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		const settingsButton = root!.root.findByProps({ 'data-testid': 'settings-button' });
		await act(async () => {
			settingsButton.props.onClick({ stopPropagation: () => {} });
			await Promise.resolve();
		});

		return root!;
	}

	it('defaults to checked (today\'s unconditional-check behavior) before the persisted value loads', async () => {
		// getAutoUpdateCheck never resolves in this test, so the component's
		// initial `true` default is what renders.
		electronApi.getAutoUpdateCheck = () => new Promise(() => {});
		const root = await renderMenuWithSettingsOpen();
		const checkbox = await settingsRow(root, 'auto-update-check-checkbox');
		expect(checkbox.props['aria-checked']).toBe(true);
	});

	it('reflects a persisted false preference fetched on mount', async () => {
		electronApi.getAutoUpdateCheck = () => Promise.resolve(false);
		const root = await renderMenuWithSettingsOpen();
		const checkbox = await settingsRow(root, 'auto-update-check-checkbox');
		expect(checkbox.props['aria-checked']).toBe(false);
	});

	it('toggling off calls setAutoUpdateCheck(false) and reflects the new checked state', async () => {
		const setSpy = spyOn(electronApi, 'setAutoUpdateCheck');
		const root = await renderMenuWithSettingsOpen();

		await chooseSetting(root, 'auto-update-check-checkbox');

		expect(setSpy).toHaveBeenCalledTimes(1);
		expect(setSpy).toHaveBeenCalledWith(false);
		const checkbox = await settingsRow(root, 'auto-update-check-checkbox');
		expect(checkbox.props['aria-checked']).toBe(false);
	});

	it('toggling on calls setAutoUpdateCheck(true) when currently disabled', async () => {
		electronApi.getAutoUpdateCheck = () => Promise.resolve(false);
		const setSpy = spyOn(electronApi, 'setAutoUpdateCheck');
		const root = await renderMenuWithSettingsOpen();

		await chooseSetting(root, 'auto-update-check-checkbox');

		expect(setSpy).toHaveBeenCalledWith(true);
	});

	it('snaps the checkbox back to its previous state when setAutoUpdateCheck fails', async () => {
		electronApi.setAutoUpdateCheck = (_enabled: boolean) => Promise.resolve(false);
		const root = await renderMenuWithSettingsOpen();

		await chooseSetting(root, 'auto-update-check-checkbox');

		const checkbox = await settingsRow(root, 'auto-update-check-checkbox');
		expect(checkbox.props['aria-checked']).toBe(true);
	});

	// In-flight guard, same rationale as the launch-at-login toggle above: a
	// rapid double-click must not fire a second IPC call while the first is
	// still unresolved.
	it('ignores a second toggle while the first setAutoUpdateCheck call is still in flight', async () => {
		let resolveFirst: ((ok: boolean) => void) | undefined;
		const calls: boolean[] = [];
		electronApi.setAutoUpdateCheck = (enabled: boolean) => {
			calls.push(enabled);
			return new Promise<boolean>((resolve) => {
				resolveFirst = resolve;
			});
		};
		const root = await renderMenuWithSettingsOpen();

		await chooseSetting(root, 'auto-update-check-checkbox');
		await chooseSetting(root, 'auto-update-check-checkbox');

		expect(calls).toEqual([false]);

		await act(async () => {
			resolveFirst?.(true);
			await Promise.resolve();
		});
		await chooseSetting(root, 'auto-update-check-checkbox');

		expect(calls).toEqual([false, true]);
	});
});

describe('MenuWindow rebindable palette hotkey recorder (P3.1)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenuWithSettingsOpen() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		const settingsButton = root!.root.findByProps({ 'data-testid': 'settings-button' });
		await act(async () => {
			settingsButton.props.onClick({ stopPropagation: () => {} });
			await Promise.resolve();
		});

		return root!;
	}

	function recorder(root: ReturnType<typeof create>) {
		return root.root.findByProps({ 'data-testid': 'palette-hotkey-recorder' });
	}

	function pressKey(
		root: ReturnType<typeof create>,
		overrides: Partial<{ key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }>,
	) {
		return recorder(root).props.onKeyDown({
			key: 'a',
			ctrlKey: false,
			altKey: false,
			shiftKey: false,
			metaKey: false,
			preventDefault: () => {},
			currentTarget: { blur: () => {} },
			...overrides,
		});
	}

	it('defaults to the persisted hotkey (Ctrl+Shift+M) before/after mount', async () => {
		const root = await renderMenuWithSettingsOpen();
		expect(recorder(root).props.children).toBe('Ctrl + Shift + M');
	});

	it('reflects a persisted non-default hotkey fetched on mount', async () => {
		electronApi.getPaletteHotkey = () => Promise.resolve('Ctrl+Alt+P');
		const root = await renderMenuWithSettingsOpen();
		expect(recorder(root).props.children).toBe('Ctrl + Alt + P');
	});

	it('shows a recording placeholder on focus', async () => {
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});
		expect(recorder(root).props.children).toBe('Press Shortcut');
	});

	it('commits a captured combo via setPaletteHotkey and displays the confirmed value', async () => {
		const setSpy = spyOn(electronApi, 'setPaletteHotkey');
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		await act(async () => {
			pressKey(root, { key: 'p', ctrlKey: true, altKey: true });
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(setSpy).toHaveBeenCalledTimes(1);
		expect(setSpy).toHaveBeenCalledWith('Ctrl+Alt+P');
		expect(recorder(root).props.children).toBe('Ctrl + Alt + P');
	});

	it('ignores a bare modifier press and keeps recording (no IPC call)', async () => {
		const setSpy = spyOn(electronApi, 'setPaletteHotkey');
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		await act(async () => {
			pressKey(root, { key: 'Control', ctrlKey: true });
		});

		expect(setSpy).not.toHaveBeenCalled();
		expect(recorder(root).props.children).toBe('Press Shortcut');
	});

	it('Escape cancels recording without committing a change', async () => {
		const setSpy = spyOn(electronApi, 'setPaletteHotkey');
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		let blurred = false;
		await act(async () => {
			recorder(root).props.onKeyDown({
				key: 'Escape',
				ctrlKey: false,
				altKey: false,
				shiftKey: false,
				metaKey: false,
				preventDefault: () => {},
				currentTarget: {
					blur: () => {
						blurred = true;
					},
				},
			});
		});

		expect(blurred).toBe(true);
		expect(setSpy).not.toHaveBeenCalled();

		// Blur (simulated separately, since the fake event's blur() above does
		// not trigger React's onBlur) ends the recording UI state.
		await act(async () => {
			recorder(root).props.onBlur();
		});
		expect(recorder(root).props.children).toBe('Ctrl + Shift + M');
	});

	it('snaps back to the accelerator the main process reports on a failed rebind (rollback)', async () => {
		electronApi.setPaletteHotkey = (_accelerator: string) =>
			Promise.resolve({ ok: false, accelerator: 'Ctrl+Shift+M', error: 'registration-failed' });
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		await act(async () => {
			pressKey(root, { key: 'p', ctrlKey: true, altKey: true });
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(recorder(root).props.children).toBe('Ctrl + Shift + M');
		expect(root.root.findByProps({ 'data-testid': 'palette-hotkey-error' })).toBeTruthy();

		// The failed rebind above armed a 4s auto-clear timer for the error
		// hint (see useHotkeyRecorder.ts); unmount here so
		// its cleanup effect clears the timer instead of it firing later,
		// outside any act(), during a subsequent test in this file.
		await act(async () => {
			root.unmount();
		});
	});

	it('shows an invalid-accelerator hint distinct from the registration-failed hint', async () => {
		electronApi.setPaletteHotkey = (_accelerator: string) =>
			Promise.resolve({ ok: false, accelerator: 'Ctrl+Shift+M', error: 'invalid-accelerator' });
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		await act(async () => {
			pressKey(root, { key: 'p', ctrlKey: true });
			await Promise.resolve();
			await Promise.resolve();
		});

		const error = root.root.findByProps({ 'data-testid': 'palette-hotkey-error' });
		expect(error.props.children).toContain('Hold Ctrl, Alt or Win');

		// Same rationale as above: clear the armed auto-clear timer.
		await act(async () => {
			root.unmount();
		});
	});

	it('ignores a second key capture while the first setPaletteHotkey call is still in flight', async () => {
		let resolveFirst: ((result: { ok: boolean; accelerator: string }) => void) | undefined;
		const calls: string[] = [];
		electronApi.setPaletteHotkey = (accelerator: string) => {
			calls.push(accelerator);
			return new Promise((resolve) => {
				resolveFirst = resolve;
			});
		};
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		await act(async () => {
			pressKey(root, { key: 'p', ctrlKey: true });
		});
		await act(async () => {
			pressKey(root, { key: 'q', ctrlKey: true });
		});

		expect(calls).toEqual(['Ctrl+P']);

		await act(async () => {
			resolveFirst?.({ ok: true, accelerator: 'Ctrl+P' });
			await Promise.resolve();
		});

		expect(calls).toEqual(['Ctrl+P']);
	});

	it('the reset button restores the default hotkey via setPaletteHotkey', async () => {
		electronApi.getPaletteHotkey = () => Promise.resolve('Ctrl+Alt+P');
		const setSpy = spyOn(electronApi, 'setPaletteHotkey');
		const root = await renderMenuWithSettingsOpen();

		const resetButton = root.root.findByProps({ 'data-testid': 'palette-hotkey-reset' });
		await act(async () => {
			resetButton.props.onClick();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(setSpy).toHaveBeenCalledWith('Ctrl+Shift+M');
		expect(recorder(root).props.children).toBe('Ctrl + Shift + M');
	});

	// Rollback-failed double failure (Kimi-Review of 24d6340): the main
	// process reports accelerator: null when the new combo failed AND the
	// rollback (and default fallback) could not be re-registered — the
	// recorder must show "unbound" reality plus a distinct hint, never the
	// dead old combo, and a later successful capture must heal the state.
	it('shows the unbound state and a rollback-failed hint when the main process reports accelerator: null', async () => {
		electronApi.setPaletteHotkey = (_accelerator: string) =>
			Promise.resolve({ ok: false, accelerator: null, error: 'rollback-failed' });
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		await act(async () => {
			pressKey(root, { key: 'p', ctrlKey: true, altKey: true });
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(recorder(root).props.children).toBe('Record Shortcut');
		const error = root.root.findByProps({ 'data-testid': 'palette-hotkey-error' });
		expect(error.props.children).toContain("Couldn't set the shortcut");

		await act(async () => {
			root.unmount();
		});
	});

	it('displays the healed default when a rollback-failed rebind fell back to the default combo', async () => {
		electronApi.setPaletteHotkey = (_accelerator: string) =>
			Promise.resolve({ ok: false, accelerator: 'Ctrl+Shift+M', error: 'rollback-failed' });
		electronApi.getPaletteHotkey = () => Promise.resolve('Ctrl+Alt+Q');
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});

		await act(async () => {
			pressKey(root, { key: 'p', ctrlKey: true, altKey: true });
			await Promise.resolve();
			await Promise.resolve();
		});

		// Not the requested Ctrl+Alt+P and not the dead old Ctrl+Alt+Q — the
		// display mirrors what the main process confirmed is actually bound.
		expect(recorder(root).props.children).toBe('Ctrl + Shift + M');
		expect(root.root.findByProps({ 'data-testid': 'palette-hotkey-error' })).toBeTruthy();

		await act(async () => {
			root.unmount();
		});
	});

	it('a retry capture from the unbound state heals it without a restart', async () => {
		// First set: double failure → unbound. Second set: succeeds.
		let call = 0;
		electronApi.setPaletteHotkey = (accelerator: string) => {
			call += 1;
			return call === 1
				? Promise.resolve({ ok: false, accelerator: null, error: 'rollback-failed' })
				: Promise.resolve({ ok: true, accelerator });
		};
		const root = await renderMenuWithSettingsOpen();
		await act(async () => {
			recorder(root).props.onFocus();
		});
		await act(async () => {
			pressKey(root, { key: 'p', ctrlKey: true, altKey: true });
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(recorder(root).props.children).toBe('Record Shortcut');

		// Retry with a fresh combo — the null state must not block the commit
		// (no early-out, no leftover in-flight lock) and the success must both
		// update the display and clear the error hint.
		await act(async () => {
			recorder(root).props.onFocus();
		});
		await act(async () => {
			pressKey(root, { key: 'r', ctrlKey: true, altKey: true });
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(call).toBe(2);
		expect(recorder(root).props.children).toBe('Ctrl + Alt + R');
		expect(root.root.findAllByProps({ 'data-testid': 'palette-hotkey-error' }).length).toBe(0);

		await act(async () => {
			root.unmount();
		});
	});
});

describe('MenuWindow recipient avatar chips (P2.4)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	function stateWithMembers(): StateUpdate {
		return makeState([
			{
				code: 'blue-table-42',
				groupId: 'group-1',
				isConnected: true,
				members: [
					{ memberId: 'member-1', displayName: 'Ada Lovelace', joinedAt: '2026-01-01T00:00:00.000Z' },
					{ memberId: 'member-2', displayName: 'Grace Hopper', joinedAt: '2026-01-01T00:00:00.000Z' },
				],
				relayUrl: 'wss://relay.example',
			},
		]);
	}

	beforeEach(() => {
		electronApi = createMockElectronApi(stateWithMembers());
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenu() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	it('renders an "All" chip plus one chip per member', async () => {
		const root = await renderMenu();

		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-all' })).toBeDefined();
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' })).toBeDefined();
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-member-2' })).toBeDefined();
	});

	it('the "All" chip is selected by default', async () => {
		const root = await renderMenu();

		const allChip = root.root.findByProps({ 'data-testid': 'recipient-chip-all' });
		expect(allChip.props['aria-checked']).toBe(true);
		expect(allChip.props.className).toContain('selected');

		const memberChip = root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' });
		expect(memberChip.props['aria-checked']).toBe(false);
	});

	it('clicking a member chip selects it and deselects "All"', async () => {
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.onClick();
		});

		const memberChip = root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' });
		expect(memberChip.props['aria-checked']).toBe(true);
		expect(memberChip.props.className).toContain('selected');

		const allChip = root.root.findByProps({ 'data-testid': 'recipient-chip-all' });
		expect(allChip.props['aria-checked']).toBe(false);
	});

	it('clicking a member chip then sending routes the message to that member (same selection contract as the old select)', async () => {
		const sendChatSpy = spyOn(electronApi, 'sendChat');
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-2' }).props.onClick();
		});

		const messageInput = root.root.findByProps({ 'data-testid': 'message-input' });
		await act(async () => {
			messageInput.props.onChange({ target: { value: 'hello' } });
		});
		await act(async () => {
			messageInput.props.onKeyDown({ key: 'Enter' });
		});

		expect(sendChatSpy).toHaveBeenCalledWith('blue-table-42', 'hello', 'member-2');
	});

	it('clicking the "All" chip after selecting a member sends without a recipient (broadcast)', async () => {
		const sendChatSpy = spyOn(electronApi, 'sendChat');
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.onClick();
		});
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props.onClick();
		});

		const messageInput = root.root.findByProps({ 'data-testid': 'message-input' });
		await act(async () => {
			messageInput.props.onChange({ target: { value: 'hi everyone' } });
		});
		await act(async () => {
			messageInput.props.onKeyDown({ key: 'Enter' });
		});

		expect(sendChatSpy).toHaveBeenCalledWith('blue-table-42', 'hi everyone', undefined);
	});

	it('names each chip for screen readers and never uses a native title tooltip', async () => {
		const root = await renderMenu();

		const memberChip = root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' });
		expect(memberChip.props['aria-label']).toBe('Ada Lovelace');
		expect(root.root.findAll((node) => typeof node.type === 'string' && node.props.title !== undefined)).toHaveLength(0);
	});

	it('shows the member name in an in-window tooltip on hover', async () => {
		const timers = new FakeTimers();
		timers.install();
		try {
			const box = { left: 10, right: 36, top: 40, width: 26 };
			let root: ReturnType<typeof create>;
			await act(async () => {
				root = create(
					<AppProvider>
						<MenuWindow />
					</AppProvider>,
					{ createNodeMock: () => ({ getBoundingClientRect: () => box, focus: () => {} }) },
				);
				mountedRoots.add(root);
				await Promise.resolve();
				await Promise.resolve();
			});
			const chip = root!.root.findByProps({ 'data-testid': 'recipient-chip-member-1' });
			await act(async () => {
				chip.props.onMouseEnter({ currentTarget: { getBoundingClientRect: () => box } });
				timers.advance(120);
			});
			expect(textOf(root!.root.findByProps({ role: 'tooltip' }))).toBe('Ada Lovelace');
			await act(async () => {
				chip.props.onMouseLeave();
			});
			expect(root!.root.findAllByProps({ role: 'tooltip' })).toHaveLength(0);
		} finally {
			timers.restore();
		}
	});

	it('drops the name tooltip when the hovered member leaves, since no mouseleave follows', async () => {
		const timers = new FakeTimers();
		timers.install();
		try {
			const box = { left: 10, right: 36, top: 40, width: 26 };
			let root: ReturnType<typeof create>;
			await act(async () => {
				root = create(
					<AppProvider>
						<MenuWindow />
					</AppProvider>,
					{ createNodeMock: () => ({ getBoundingClientRect: () => box, focus: () => {} }) },
				);
				mountedRoots.add(root);
				await Promise.resolve();
				await Promise.resolve();
			});
			await act(async () => {
				root!.root
					.findByProps({ 'data-testid': 'recipient-chip-member-1' })
					.props.onMouseEnter({ currentTarget: { getBoundingClientRect: () => box } });
				timers.advance(120);
			});
			expect(root!.root.findAllByProps({ role: 'tooltip' })).toHaveLength(1);

			const alone = stateWithMembers();
			alone.circles[0].members = [];
			await act(async () => {
				electronApi.simulateStateUpdate(alone);
			});
			expect(root!.root.findAllByProps({ role: 'tooltip' })).toHaveLength(0);
		} finally {
			timers.restore();
		}
	});

	it('blocks sending a draft when its recipient goes offline instead of rerouting it to everyone', async () => {
		const sendChatSpy = spyOn(electronApi, 'sendChat');
		const root = await renderMenu();
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.onClick();
		});
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'message-input' }).props.onChange({ target: { value: 'just for you' } });
		});
		const alone = stateWithMembers();
		alone.circles[0].members = [alone.circles[0].members[1]];
		await act(async () => {
			electronApi.simulateStateUpdate(alone);
		});
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'message-input' }).props.onKeyDown({ key: 'Enter' });
		});

		expect(sendChatSpy).not.toHaveBeenCalled();
		expect(root.root.findByProps({ 'data-testid': 'send-button' }).props.disabled).toBe(true);
		expect(root.root.findAllByProps({ 'data-testid': 'recipient-left' })).toHaveLength(1);

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props.onClick();
		});
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'message-input' }).props.onKeyDown({ key: 'Enter' });
		});
		expect(sendChatSpy).toHaveBeenCalledWith('blue-table-42', 'just for you', undefined);
	});

	it('falls back to everyone when the recipient goes offline and nothing is typed', async () => {
		const root = await renderMenu();
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.onClick();
		});
		const alone = stateWithMembers();
		alone.circles[0].members = [];
		await act(async () => {
			electronApi.simulateStateUpdate(alone);
		});
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props['aria-checked']).toBe(true);
	});

	it('confirms a sent message with a check mark, then returns to the send icon', async () => {
		const timers = new FakeTimers();
		timers.install();
		try {
			const root = await renderMenu();
			const button = () => root.root.findByProps({ 'data-testid': 'send-button' });
			await act(async () => {
				root.root.findByProps({ 'data-testid': 'message-input' }).props.onChange({ target: { value: 'hi' } });
			});
			await act(async () => {
				button().props.onClick();
				await Promise.resolve();
			});
			expect(iconOf(button())).toBe('check');
			await act(async () => {
				timers.advance(SENT_FEEDBACK_MS);
			});
			expect(iconOf(button())).toBe('send');
		} finally {
			timers.restore();
		}
	});

	it('shows "No one else online" text when a circle has no other members', async () => {
		electronApi = createMockElectronApi(makeState([
			{
				code: 'blue-table-42',
				groupId: 'group-1',
				isConnected: true,
				members: [],
				relayUrl: 'wss://relay.example',
			},
		]));
		installWindow(electronApi);

		const root = await renderMenu();

		const emptyHint = root.root.findByProps({ className: 'caption recipient-empty' });
		expect(emptyHint.children).toContain('No one else online');
		expect(root.root.findAllByProps({ 'data-testid': 'recipient-chip-member-1' }).length).toBe(0);
	});

	it('exposes WAI-ARIA radiogroup semantics (radiogroup row, radio chips)', async () => {
		const root = await renderMenu();

		const row = root.root.findByProps({ 'data-testid': 'recipient-row' });
		expect(row.props.role).toBe('radiogroup');
		expect(row.props['aria-label']).toBe('Recipient');

		for (const testid of ['recipient-chip-all', 'recipient-chip-member-1', 'recipient-chip-member-2']) {
			expect(root.root.findByProps({ 'data-testid': testid }).props.role).toBe('radio');
		}
	});

	it('uses a roving tabindex: only the selected chip is a Tab stop', async () => {
		const root = await renderMenu();

		// Default: "All" selected → tabIndex 0, members -1.
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props.tabIndex).toBe(0);
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.tabIndex).toBe(-1);

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.onClick();
		});

		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props.tabIndex).toBe(-1);
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.tabIndex).toBe(0);
	});

	it('ArrowRight moves the selection to the next chip, wrapping at the end', async () => {
		const root = await renderMenu();
		const keyEvent = (key: string) => {
			let prevented = false;
			return {
				event: {
					key,
					preventDefault: () => {
						prevented = true;
					},
				},
				wasPrevented: () => prevented,
			};
		};

		// All → member-1
		const e1 = keyEvent('ArrowRight');
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props.onKeyDown(e1.event);
		});
		expect(e1.wasPrevented()).toBe(true);
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props['aria-checked']).toBe(true);

		// member-1 → member-2 → wraps back to All
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-1' }).props.onKeyDown(keyEvent('ArrowRight').event);
		});
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-member-2' }).props['aria-checked']).toBe(true);

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-member-2' }).props.onKeyDown(keyEvent('ArrowRight').event);
		});
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props['aria-checked']).toBe(true);
	});

	it('ArrowLeft moves the selection backwards, wrapping from All to the last chip', async () => {
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props.onKeyDown({
				key: 'ArrowLeft',
				preventDefault: () => {},
			});
		});

		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-member-2' }).props['aria-checked']).toBe(true);
	});

	it('non-arrow keys on a chip do not change the selection or prevent default', async () => {
		const root = await renderMenu();
		let prevented = false;

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props.onKeyDown({
				key: 'Tab',
				preventDefault: () => {
					prevented = true;
				},
			});
		});

		expect(prevented).toBe(false);
		expect(root.root.findByProps({ 'data-testid': 'recipient-chip-all' }).props['aria-checked']).toBe(true);
	});
});

describe('MenuWindow copy circle code button', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;
	let clipboardCalls: string[];
	let timers: FakeTimers;
	let root: ReturnType<typeof create> | undefined;

	function twoCircleState(): StateUpdate {
		return makeState([
			{
				code: 'blue-table-42',
				groupId: 'group-1',
				isConnected: true,
				members: [],
				relayUrl: 'wss://relay.example',
			},
			{
				code: 'amber-fox-7',
				groupId: 'group-2',
				isConnected: true,
				members: [],
				relayUrl: 'wss://relay.example',
			},
		]);
	}

	beforeEach(() => {
		electronApi = createMockElectronApi(twoCircleState());
		installWindow(electronApi);
		clipboardCalls = [];
		(globalThis as unknown as { navigator: unknown }).navigator = {
			clipboard: {
				writeText: (text: string) => {
					clipboardCalls.push(text);
					return Promise.resolve();
				},
			},
		};
		timers = new FakeTimers();
		timers.install();
	});

	afterEach(async () => {
		if (root) {
			await act(async () => {
				root!.unmount();
			});
			root = undefined;
		}
		timers.restore();
		delete (globalThis as unknown as { window?: unknown }).window;
		delete (globalThis as unknown as { navigator?: unknown }).navigator;
	});

	async function renderMenu() {
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	it('renders a copy-code button for every circle card', async () => {
		const root = await renderMenu();

		expect(root.root.findByProps({ 'data-testid': 'copy-code-button-blue-table-42' })).toBeDefined();
		expect(root.root.findByProps({ 'data-testid': 'copy-code-button-amber-fox-7' })).toBeDefined();
	});

	it('clicking a circle\'s copy button copies that circle\'s own code, not another one\'s', async () => {
		const root = await renderMenu();

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'copy-code-button-amber-fox-7' }).props.onClick({ stopPropagation: () => {} });
			await Promise.resolve();
		});

		expect(clipboardCalls).toEqual(['amber-fox-7']);
	});

	it('shows a checkmark after copying, then reverts to the clipboard glyph', async () => {
		const root = await renderMenu();
		const button = () => root.root.findByProps({ 'data-testid': 'copy-code-button-blue-table-42' });

		expect(iconOf(button())).toBe('copy');

		await act(async () => {
			button().props.onClick({ stopPropagation: () => {} });
			await Promise.resolve();
		});

		expect(iconOf(button())).toBe('check');

		await act(async () => {
			timers.advance(CODE_COPY_FEEDBACK_MS);
		});

		expect(iconOf(button())).toBe('copy');
	});

	it('stops the click from bubbling (so the settings popover / card handlers do not fire)', async () => {
		const root = await renderMenu();
		let stopped = false;

		await act(async () => {
			root.root.findByProps({ 'data-testid': 'copy-code-button-blue-table-42' }).props.onClick({
				stopPropagation: () => {
					stopped = true;
				},
			});
			await Promise.resolve();
		});

		expect(stopped).toBe(true);
	});

	it('does not show a checkmark when the clipboard write is rejected', async () => {
		// Replace the clipboard with one that always rejects.
		(globalThis as unknown as { navigator: unknown }).navigator = {
			clipboard: { writeText: () => Promise.reject(new Error('denied')) },
		};
		const root = await renderMenu();
		const button = () => root.root.findByProps({ 'data-testid': 'copy-code-button-blue-table-42' });

		expect(iconOf(button())).toBe('copy');

		await act(async () => {
			button().props.onClick({ stopPropagation: () => {} });
			await Promise.resolve();
			await Promise.resolve();
		});

		// Still the clipboard glyph — no false success feedback.
		expect(iconOf(button())).toBe('copy');
	});

	it('exposes an aria-label naming the channel code for screen readers', async () => {
		const root = await renderMenu();

		const button = root.root.findByProps({ 'data-testid': 'copy-code-button-blue-table-42' });
		expect(button.props['aria-label']).toBe('Copy channel code blue-table-42');
	});
});

describe('MenuWindow message character limit (2048)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenu() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	it('sets maxLength=2048 on the compose input (native browser clamp)', async () => {
		const root = await renderMenu();
		const messageInput = root.root.findByProps({ 'data-testid': 'message-input' });
		expect(messageInput.props.maxLength).toBe(2048);
	});

	it('clamps a pasted/typed value over 2048 characters to exactly 2048', async () => {
		const root = await renderMenu();
		const messageInput = root.root.findByProps({ 'data-testid': 'message-input' });
		const overLong = 'x'.repeat(3000);

		await act(async () => {
			messageInput.props.onChange({ target: { value: overLong } });
		});

		const clamped = root.root.findByProps({ 'data-testid': 'message-input' });
		expect(clamped.props.value.length).toBe(2048);
		expect(clamped.props.value).toBe('x'.repeat(2048));
	});

	it('allows a value at exactly 2048 characters unmodified', async () => {
		const root = await renderMenu();
		const messageInput = root.root.findByProps({ 'data-testid': 'message-input' });
		const exact = 'y'.repeat(2048);

		await act(async () => {
			messageInput.props.onChange({ target: { value: exact } });
		});

		const updated = root.root.findByProps({ 'data-testid': 'message-input' });
		expect(updated.props.value.length).toBe(2048);
		expect(updated.props.value).toBe(exact);
	});

	it('sends the clamped (not the raw over-cap) text', async () => {
		const sendChatSpy = spyOn(electronApi, 'sendChat');
		const root = await renderMenu();
		const messageInput = root.root.findByProps({ 'data-testid': 'message-input' });
		const overLong = 'z'.repeat(2500);

		await act(async () => {
			messageInput.props.onChange({ target: { value: overLong } });
		});
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'message-input' }).props.onKeyDown({ key: 'Enter' });
		});

		expect(sendChatSpy).toHaveBeenCalledTimes(1);
		const sentText = sendChatSpy.mock.calls[0]?.[1] as string;
		expect(sentText.length).toBe(2048);
	});
});

describe('MenuWindow update status', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenu() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	it('does not render an update status pill while idle', async () => {
		const root = await renderMenu();
		expect(root.root.findAllByProps({ 'data-testid': 'update-status' }).length).toBe(0);
	});

	it('reports a requested check as a short notice that goes away by itself', async () => {
		const timers = new FakeTimers();
		timers.install();
		try {
			const root = await renderMenu();
			const notices = () => root.root.findAllByProps({ 'data-testid': 'update-status' }).map(textOf);
			await chooseSetting(root, 'check-for-updates-button');
			await act(async () => electronApi.simulateUpdateState({ phase: 'checking' }));
			expect(notices()).toEqual(['Checking for updates…']);
			await act(async () => electronApi.simulateUpdateState({ phase: 'idle' }));
			expect(notices()).toEqual(['Munkel is up to date.']);
			await act(async () => timers.advance(UP_TO_DATE_NOTICE_MS));
			expect(notices()).toEqual([]);
		} finally {
			timers.restore();
		}
	});

	it('stays silent about a background check', async () => {
		const root = await renderMenu();
		await act(async () => electronApi.simulateUpdateState({ phase: 'checking' }));
		expect(root.root.findAllByProps({ 'data-testid': 'update-status' })).toHaveLength(0);
		await act(async () => electronApi.simulateUpdateState({ phase: 'idle' }));
		expect(root.root.findAllByProps({ 'data-testid': 'update-status' })).toHaveLength(0);
	});

	it('offers a downloaded update in the settings menu instead of another check', async () => {
		const installSpy = spyOn(electronApi, 'installUpdate');
		const checkSpy = spyOn(electronApi, 'checkForUpdates');
		const root = await renderMenu();
		await act(async () => electronApi.simulateUpdateState({ phase: 'downloaded', version: '0.2.0' }));
		await chooseSetting(root, 'check-for-updates-button');
		expect(checkSpy).not.toHaveBeenCalled();
		expect(textOf(await settingsRow(root, 'update-to-button'))).toBe('Update to 0.2.0…');
		await chooseSetting(root, 'update-to-button');
		expect(installSpy).toHaveBeenCalledTimes(1);
	});

	it('renders downloaded state with an Install button', async () => {
		const installSpy = spyOn(electronApi, 'installUpdate');
		const root = await renderMenu();
		await act(async () => {
			electronApi.simulateUpdateState({ phase: 'downloaded', version: '0.2.0' });
		});

		const pill = root.root.findByProps({ 'data-testid': 'update-status' });
		expect(textOf(pill)).toContain('Munkel 0.2.0 is ready to install.');

		const installButton = pill.findByType('button');
		expect(installButton).toBeDefined();
		expect(installButton.children).toContain('Install');

		await act(async () => {
			installButton.props.onClick();
		});
		expect(installSpy).toHaveBeenCalledTimes(1);
	});

	it('renders error state with a Retry button', async () => {
		const checkSpy = spyOn(electronApi, 'checkForUpdates');
		const root = await renderMenu();
		await act(async () => {
			electronApi.simulateUpdateState({ phase: 'error', error: 'Network request failed' });
		});

		const pill = root.root.findByProps({ 'data-testid': 'update-status' });
		expect(pill).toBeDefined();

		const retryButton = pill.findByType('button');
		expect(retryButton).toBeDefined();
		expect(retryButton.children).toContain('Retry');

		await act(async () => {
			retryButton.props.onClick();
		});
		expect(checkSpy).toHaveBeenCalledTimes(1);
	});

	it('calls checkForUpdates when the settings popover item is clicked', async () => {
		const checkSpy = spyOn(electronApi, 'checkForUpdates');
		const root = await renderMenu();

		const settingsButton = root.root.findByProps({ 'data-testid': 'settings-button' });
		await act(async () => {
			settingsButton.props.onClick({ stopPropagation: () => {} });
		});

		const updateItem = root.root.findByProps({ 'data-testid': 'check-for-updates-button', type: 'button' });
		expect(updateItem).toBeDefined();

		await act(async () => {
			updateItem.props.onClick();
		});
		expect(checkSpy).toHaveBeenCalledTimes(1);
	});
});

describe('MenuWindow clipboard image paste (Plan 12 P3.4)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenu() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	it('attaches the clipboard image and suppresses default paste when the clipboard holds an image', async () => {
		electronApi.saveClipboardImage = () => Promise.resolve('C:\\temp\\munkel-clipboard-1.png');
		const sendImagesSpy = spyOn(electronApi, 'sendImages');
		const root = await renderMenu();

		const input = root.root.findByProps({ 'data-testid': 'message-input' });
		let prevented = false;
		await act(async () => {
			input.props.onPaste({
				clipboardData: { types: ['image/png', 'Files'], getData: () => '' },
				preventDefault: () => {
					prevented = true;
				},
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(prevented).toBe(true);
		const chip = root.root.findByProps({ className: 'image-attachment-chip' });
		expect(chip).toBeDefined();

		const send = root.root.findByProps({ 'data-testid': 'send-button' });
		await act(async () => {
			send.props.onClick();
			await Promise.resolve();
		});

		expect(sendImagesSpy).toHaveBeenCalledTimes(1);
		expect(sendImagesSpy.mock.calls[0]?.[1]).toEqual(['C:\\temp\\munkel-clipboard-1.png']);
	});

	it('leaves normal text paste untouched when the clipboard has no image', async () => {
		const saveClipboardImageSpy = spyOn(electronApi, 'saveClipboardImage');
		const root = await renderMenu();

		const input = root.root.findByProps({ 'data-testid': 'message-input' });
		let prevented = false;
		await act(async () => {
			input.props.onPaste({
				clipboardData: { types: ['text/plain'] },
				preventDefault: () => {
					prevented = true;
				},
			});
			await Promise.resolve();
		});

		expect(prevented).toBe(false);
		expect(saveClipboardImageSpy).toHaveBeenCalledTimes(0);
		expect(root.root.findAllByProps({ className: 'image-attachment-chip' }).length).toBe(0);
	});

	it('falls back to inserting the clipboard text when the image fetch returns null after preventDefault', async () => {
		electronApi.saveClipboardImage = () => Promise.resolve(null);
		const root = await renderMenu();

		const input = root.root.findByProps({ 'data-testid': 'message-input' });
		await act(async () => {
			input.props.onPaste({
				clipboardData: {
					types: ['image/png', 'text/plain'],
					getData: (type: string) => (type === 'text/plain' ? 'pasted text' : ''),
				},
				preventDefault: () => {},
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(root.root.findByProps({ 'data-testid': 'message-input' }).props.value).toBe('pasted text');
		expect(root.root.findAllByProps({ className: 'image-attachment-chip' }).length).toBe(0);
	});

	it('clamps the manually-inserted fallback text to 2048 characters (no composer-cap bypass)', async () => {
		// Image save fails, so the paste falls back to inserting the clipboard
		// text directly into `messages[code]`. That direct write bypasses the
		// input's onChange clamp, so this branch must clamp itself — otherwise
		// an oversized paste (with outgoing text not clamped at the session
		// layer) would let handleSend send > 2048 characters.
		electronApi.saveClipboardImage = () => Promise.resolve(null);
		const root = await renderMenu();

		const input = root.root.findByProps({ 'data-testid': 'message-input' });
		const overLong = 'p'.repeat(3000);
		await act(async () => {
			input.props.onPaste({
				clipboardData: {
					types: ['image/png', 'text/plain'],
					getData: (type: string) => (type === 'text/plain' ? overLong : ''),
				},
				preventDefault: () => {},
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		const value = root.root.findByProps({ 'data-testid': 'message-input' }).props.value;
		expect(value.length).toBe(2048);
		expect(value).toBe('p'.repeat(2048));
	});
});

describe('MenuWindow dev-only settings toggles (Plan 13 items 5–6)', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;
	let root: ReturnType<typeof create> | undefined;

	beforeEach(() => {
		electronApi = createMockElectronApi(
			makeState([
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [],
					relayUrl: 'wss://relay.example',
				},
			]),
		);
		installWindow(electronApi);
	});

	afterEach(async () => {
		if (root) {
			await act(async () => {
				root!.unmount();
			});
			root = undefined;
		}
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderMenuWithSettingsOpen() {
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<MenuWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		const settingsButton = root!.root.findByProps({ 'data-testid': 'settings-button' });
		await act(async () => {
			settingsButton.props.onClick({ stopPropagation: () => {} });
			await Promise.resolve();
			await Promise.resolve();
		});

		return root!;
	}

	it('does not render allow-in-screenshots when isDev() resolves false, while always rendering show-own-messages', async () => {
		electronApi.isDev = () => Promise.resolve(false);
		const menu = await renderMenuWithSettingsOpen();

		expect(menu.root.findAllByProps({ 'data-testid': 'show-own-messages-checkbox' }).length).toBe(1);
		expect(menu.root.findAllByProps({ 'data-testid': 'allow-in-screenshots-checkbox' }).length).toBe(0);
	});

	it('does not call getAllowInScreenshots when isDev() resolves false, while calling getShowOwnMessages', async () => {
		electronApi.isDev = () => Promise.resolve(false);
		const allowSpy = spyOn(electronApi, 'getAllowInScreenshots');
		const showOwnSpy = spyOn(electronApi, 'getShowOwnMessages');
		await renderMenuWithSettingsOpen();

		expect(allowSpy).not.toHaveBeenCalled();
		expect(showOwnSpy).toHaveBeenCalled();
	});

	it('renders both checkboxes reflecting their persisted values when isDev() resolves true', async () => {
		electronApi.isDev = () => Promise.resolve(true);
		electronApi.getAllowInScreenshots = () => Promise.resolve(true);
		electronApi.getShowOwnMessages = () => Promise.resolve(false);
		const menu = await renderMenuWithSettingsOpen();

		const showOwnCheckbox = await settingsRow(menu, 'show-own-messages-checkbox');
		const screenshotsCheckbox = await settingsRow(menu, 'allow-in-screenshots-checkbox');
		expect(showOwnCheckbox.props['aria-checked']).toBe(false);
		expect(screenshotsCheckbox.props['aria-checked']).toBe(true);
	});

	it('toggling "Allow in screenshots" calls setAllowInScreenshots(true) and reflects the new checked state', async () => {
		electronApi.isDev = () => Promise.resolve(true);
		const setSpy = spyOn(electronApi, 'setAllowInScreenshots');
		const menu = await renderMenuWithSettingsOpen();

		await chooseSetting(menu, 'allow-in-screenshots-checkbox');

		expect(setSpy).toHaveBeenCalledTimes(1);
		expect(setSpy).toHaveBeenCalledWith(true);
		expect((await settingsRow(menu, 'allow-in-screenshots-checkbox')).props['aria-checked']).toBe(true);
	});

	it('snaps "Allow in screenshots" back to its previous state when setAllowInScreenshots fails', async () => {
		electronApi.isDev = () => Promise.resolve(true);
		electronApi.setAllowInScreenshots = (_enabled: boolean) => Promise.resolve(false);
		const menu = await renderMenuWithSettingsOpen();

		await chooseSetting(menu, 'allow-in-screenshots-checkbox');

		expect((await settingsRow(menu, 'allow-in-screenshots-checkbox')).props['aria-checked']).toBe(false);
	});

	it('toggling "Show Sent Messages in Notch" calls setShowOwnMessages(false) and reflects the new checked state', async () => {
		electronApi.getShowOwnMessages = () => Promise.resolve(true);
		const setSpy = spyOn(electronApi, 'setShowOwnMessages');
		const menu = await renderMenuWithSettingsOpen();

		await chooseSetting(menu, 'show-own-messages-checkbox');

		expect(setSpy).toHaveBeenCalledTimes(1);
		expect(setSpy).toHaveBeenCalledWith(false);
		expect((await settingsRow(menu, 'show-own-messages-checkbox')).props['aria-checked']).toBe(false);
	});

	it('snaps "Show Sent Messages in Notch" back to its previous state when setShowOwnMessages fails', async () => {
		electronApi.getShowOwnMessages = () => Promise.resolve(true);
		electronApi.setShowOwnMessages = (_enabled: boolean) => Promise.resolve(false);
		const menu = await renderMenuWithSettingsOpen();

		await chooseSetting(menu, 'show-own-messages-checkbox');

		expect((await settingsRow(menu, 'show-own-messages-checkbox')).props['aria-checked']).toBe(true);
	});

	it('ignores a second toggle of "Allow in screenshots" while the first call is still in flight', async () => {
		electronApi.isDev = () => Promise.resolve(true);
		let resolveFirst: ((ok: boolean) => void) | undefined;
		const calls: boolean[] = [];
		electronApi.setAllowInScreenshots = (enabled: boolean) => {
			calls.push(enabled);
			return new Promise<boolean>((resolve) => {
				resolveFirst = resolve;
			});
		};
		const menu = await renderMenuWithSettingsOpen();

		await chooseSetting(menu, 'allow-in-screenshots-checkbox');
		await chooseSetting(menu, 'allow-in-screenshots-checkbox');

		expect(calls).toEqual([true]);

		await act(async () => {
			resolveFirst?.(true);
			await Promise.resolve();
		});
		await chooseSetting(menu, 'allow-in-screenshots-checkbox');

		expect(calls).toEqual([true, false]);
	});

	it('hotkey recorder allows Tab without preventDefault and stops Escape propagation so Settings stays open', async () => {
		const menu = await renderMenuWithSettingsOpen();
		const recorder = menu.root.findByProps({ 'data-testid': 'palette-hotkey-recorder' });

		let tabPrevented = false;
		await act(async () => {
			recorder.props.onFocus();
			recorder.props.onKeyDown({
				key: 'Tab',
				ctrlKey: false,
				metaKey: false,
				altKey: false,
				shiftKey: false,
				preventDefault: () => {
					tabPrevented = true;
				},
				stopPropagation: () => {},
				currentTarget: { blur: () => {} },
			});
		});
		expect(tabPrevented).toBe(false);

		let escapeStopped = false;
		let blurred = false;
		await act(async () => {
			recorder.props.onKeyDown({
				key: 'Escape',
				preventDefault: () => {},
				stopPropagation: () => {
					escapeStopped = true;
				},
				currentTarget: {
					blur: () => {
						blurred = true;
					},
				},
			});
		});
		expect(escapeStopped).toBe(true);
		expect(blurred).toBe(true);
		expect(menu.root.findAllByProps({ 'data-testid': 'palette-hotkey-recorder' })).toHaveLength(1);
	});
});
