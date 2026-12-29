import { describe, expect, it, beforeEach, afterEach, spyOn } from 'bun:test';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { AppProvider } from '../../store/app-store';
import PaletteWindow from '../PaletteWindow';
import type { LastPaletteTarget, StateUpdate } from '../../../shared/types';

// Minimal electronAPI surface PaletteWindow (and the app-store it drives)
// touches. Kept separate from MenuWindow's/NotchWidget's mocks so this file
// states its own dependency surface explicitly.
function createMockElectronApi(initialState: StateUpdate) {
	let paletteHideCb: (() => void) | null = null;

	return {
		getState: () => Promise.resolve(initialState),
		hideWindow: () => Promise.resolve(),
		sendChat: (_code: string, _text: string, _to?: string) => Promise.resolve({ ok: true }),
		sendImages: (_code: string, _paths: string[], _caption: string, _to?: string) =>
			Promise.resolve({ ok: true }),
		selectImages: () => Promise.resolve(undefined as string[] | undefined),
		saveClipboardImage: () => Promise.resolve(null as string | null),
		getImagePreview: (_filePath: string) => Promise.resolve(null as string | null),
		discardClipboardImage: (_filePath: string) => Promise.resolve(),
		openExternalUrl: (_url: string) => Promise.resolve({ ok: true }),
		getShowOwnMessages: () => Promise.resolve(true),
		setShowOwnMessages: (_enabled: boolean) => Promise.resolve(true),
		getDisplays: () => Promise.resolve([]),
		getPreferredDisplay: () => Promise.resolve(null as number | null),
		setPreferredDisplay: (_displayId: number | null) => Promise.resolve(true),
		showAbout: () => Promise.resolve(),
		getLastPaletteTarget: () => Promise.resolve({ channel: null, member: null } as LastPaletteTarget),
		setWindowHeld: (_held: boolean) => Promise.resolve(),
		setLastPaletteTarget: (_target: LastPaletteTarget) => Promise.resolve(),
		onPaletteShow: (_cb: unknown) => () => {},
		onPaletteHide: (cb: () => void) => {
			paletteHideCb = cb;
			return () => {
				paletteHideCb = null;
			};
		},
		onStateUpdate: (_cb: unknown) => () => {},
		onGitHubLoginState: (_cb: unknown) => () => {},
		onUpdateState: (_cb: unknown) => () => {},
		onNotchMessage: (_cb: unknown) => () => {},
		onRelayError: (_cb: unknown) => () => {},
		onNotchShow: (_cb: unknown) => () => {},
		onNotchHide: (_cb: unknown) => () => {},
		onNotchUpdate: (_cb: unknown) => () => {},
		onNotchReopen: (_cb: unknown) => () => {},

		simulatePaletteHide: () => paletteHideCb?.(),
	};
}

type TestNode = ReturnType<typeof create>['root'];

function textOf(node: TestNode): string {
	return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function messageInput(root: ReturnType<typeof create>) {
	return root.root.findByProps({ 'data-testid': 'message-input' });
}

function chips(root: ReturnType<typeof create>) {
	return root.root.findAllByProps({ role: 'radio' });
}

function chipFor(root: ReturnType<typeof create>, label: string) {
	return chips(root).find((chip) => textOf(chip.findByProps({ className: 'palette-target-label' })) === label)!;
}

/** `channel: label` of the selected chip, or null when nothing is selected. */
function selectedTarget(root: ReturnType<typeof create>): string | null {
	const chip = chips(root).find((node) => node.props['aria-checked']);
	return chip ? (chip.props['data-testid'] as string).replace('palette-target-', '') : null;
}

function button(root: ReturnType<typeof create>, testId: string) {
	return root.root.findByProps({ 'data-testid': testId });
}

async function press(root: ReturnType<typeof create>, key: string, init: Record<string, unknown> = {}) {
	let prevented = false;
	await act(async () => {
		messageInput(root).props.onKeyDown({ key, preventDefault: () => (prevented = true), ...init });
		for (let i = 0; i < 4; i++) await Promise.resolve();
	});
	return prevented;
}

async function type(root: ReturnType<typeof create>, value: string) {
	await act(async () => {
		messageInput(root).props.onChange({ target: { value } });
	});
}

function makeState(circles: StateUpdate['circles']): StateUpdate {
	return {
		identity: { memberId: 'test-member', displayName: 'Test User' },
		circles,
	};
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
});

describe('PaletteWindow clipboard image paste (Plan 12 P3.4)', () => {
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
		(globalThis as unknown as { window: { electronAPI: typeof electronApi } }).window = { electronAPI: electronApi };
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function renderPalette() {
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<PaletteWindow />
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
		const root = await renderPalette();

		let prevented = false;
		await act(async () => {
			messageInput(root).props.onPaste({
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

		const sendButton = button(root, 'send-button');
		await act(async () => {
			sendButton.props.onClick();
			await Promise.resolve();
		});

		expect(sendImagesSpy).toHaveBeenCalledTimes(1);
		expect(sendImagesSpy.mock.calls[0]?.[1]).toEqual(['C:\\temp\\munkel-clipboard-1.png']);
	});

	it('leaves normal text paste untouched when the clipboard has no image', async () => {
		const saveClipboardImageSpy = spyOn(electronApi, 'saveClipboardImage');
		const root = await renderPalette();

		let prevented = false;
		await act(async () => {
			messageInput(root).props.onPaste({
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
		// Mixed-content clipboard (image type detected) but the main process
		// rejects the image (sender guard / pixel cap / save failure).
		// preventDefault already ran, so the handler must insert the text
		// manually instead of silently swallowing the paste.
		electronApi.saveClipboardImage = () => Promise.resolve(null);
		const root = await renderPalette();

		await act(async () => {
			messageInput(root).props.onPaste({
				clipboardData: {
					types: ['image/png', 'text/plain'],
					getData: (type: string) => (type === 'text/plain' ? 'pasted text' : ''),
				},
				preventDefault: () => {},
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(messageInput(root).props.value).toBe('pasted text');
		expect(root.root.findAllByProps({ className: 'image-attachment-chip' }).length).toBe(0);
	});

	it('does not attach or call saveClipboardImage once the 8-image cap is reached', async () => {
		electronApi.selectImages = () =>
			Promise.resolve([
				'a.png', 'b.png', 'c.png', 'd.png', 'e.png', 'f.png', 'g.png', 'h.png',
			]);
		const saveClipboardImageSpy = spyOn(electronApi, 'saveClipboardImage');
		const root = await renderPalette();

		const attachButton = button(root, 'attach-images-button');
		await act(async () => {
			attachButton.props.onClick();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(root.root.findAllByProps({ className: 'image-attachment-chip' }).length).toBe(8);

		await act(async () => {
			messageInput(root).props.onPaste({
				clipboardData: { types: ['image/png'], getData: () => '' },
				preventDefault: () => {},
			});
			await Promise.resolve();
		});

		expect(saveClipboardImageSpy).toHaveBeenCalledTimes(0);
	});
});

describe('PaletteWindow remembered target (issue #125)', () => {
	const circles: StateUpdate['circles'] = [
		{
			code: 'blue-table-42',
			groupId: 'group-1',
			isConnected: true,
			members: [{ memberId: 'a1', displayName: 'Alice' }],
			relayUrl: 'wss://relay.example',
		},
		{
			code: 'red-door-7',
			groupId: 'group-2',
			isConnected: true,
			members: [{ memberId: 'c1', displayName: 'Carol' }],
			relayUrl: 'wss://relay.example',
		},
	];

	let electronApi: ReturnType<typeof createMockElectronApi>;
	let showCallback: (() => void) | null;

	beforeEach(() => {
		showCallback = null;
		electronApi = createMockElectronApi(makeState(circles));
		electronApi.onPaletteShow = (cb: () => void) => {
			showCallback = cb;
			return () => {};
		};
		(globalThis as unknown as { window: { electronAPI: typeof electronApi } }).window = { electronAPI: electronApi };
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function flush() {
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
	}

	async function renderPalette(remembered: LastPaletteTarget) {
		electronApi.getLastPaletteTarget = () => Promise.resolve(remembered);
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<PaletteWindow />
				</AppProvider>,
			);
			await flush();
		});
		return root!;
	}

	it('preselects the remembered member when the palette opens', async () => {
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });

		expect(selectedTarget(root)).toBe('red-door-7/c1');
	});

	it('preselects Everyone when the remembered member is null', async () => {
		const root = await renderPalette({ channel: 'red-door-7', member: null });

		expect(selectedTarget(root)).toBe('red-door-7/*');
	});

	it('falls back to the first target when nothing was remembered', async () => {
		const root = await renderPalette({ channel: null, member: null });

		expect(selectedTarget(root)).toBe('blue-table-42/*');
	});

	it('still picks a target when the remembered one cannot be read', async () => {
		electronApi.getLastPaletteTarget = () => Promise.reject(new Error('unreadable'));
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<PaletteWindow />
				</AppProvider>,
			);
			await flush();
		});
		expect(selectedTarget(root!)).toBe('blue-table-42/*');
	});

	it('announces the target to screen readers, because the focus stays in the field', async () => {
		const root = await renderPalette({ channel: 'blue-table-42', member: null });
		const announcement = () => textOf(root.root.findByProps({ 'data-testid': 'palette-announcement' }));
		expect(announcement()).toBe('To everyone in blue-table-42');
		await press(root, 'ArrowDown');
		expect(announcement()).not.toBe('To everyone in blue-table-42');
	});

	it('persists the target on every arrow key navigation', async () => {
		const setSpy = spyOn(electronApi, 'setLastPaletteTarget');
		const root = await renderPalette({ channel: null, member: null });

		await press(root, 'ArrowDown');

		expect(setSpy).toHaveBeenLastCalledWith({ channel: 'blue-table-42', member: 'a1' });
	});

	it('persists the target when a chip is clicked', async () => {
		const setSpy = spyOn(electronApi, 'setLastPaletteTarget');
		const root = await renderPalette({ channel: null, member: null });

		await act(async () => {
			chipFor(root, 'Carol').props.onClick();
			await flush();
		});

		expect(setSpy).toHaveBeenLastCalledWith({ channel: 'red-door-7', member: 'c1' });
	});

	it('persists an Everyone target as a null member', async () => {
		const setSpy = spyOn(electronApi, 'setLastPaletteTarget');
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });

		await press(root, 'ArrowUp');

		expect(setSpy).toHaveBeenLastCalledWith({ channel: 'red-door-7', member: null });
		for (let i = 0; i < 2; i++) {
			await press(root, 'ArrowUp');
		}

		expect(setSpy).toHaveBeenLastCalledWith({ channel: 'blue-table-42', member: null });
	});

	it('re-resolves the selection from the remembered target on every reopen', async () => {
		const root = await renderPalette({ channel: null, member: null });

		await press(root, 'ArrowDown');
		expect(selectedTarget(root)).toBe('blue-table-42/a1');

		await act(async () => {
			showCallback?.();
			await flush();
		});

		expect(selectedTarget(root)).toBe('blue-table-42/a1');
	});
});

describe('PaletteWindow selection persistence and reopen (issue #125 review)', () => {
	const circles: StateUpdate['circles'] = [
		{
			code: 'blue-table-42',
			groupId: 'group-1',
			isConnected: true,
			members: [{ memberId: 'a1', displayName: 'Alice' }],
			relayUrl: 'wss://relay.example',
		},
		{
			code: 'red-door-7',
			groupId: 'group-2',
			isConnected: true,
			members: [{ memberId: 'c1', displayName: 'Carol' }],
			relayUrl: 'wss://relay.example',
		},
	];

	let electronApi: ReturnType<typeof createMockElectronApi>;
	let showCallback: (() => void) | null;
	let stateCallback: ((update: StateUpdate) => void) | null;

	beforeEach(() => {
		showCallback = null;
		stateCallback = null;
		electronApi = createMockElectronApi(makeState(circles));
		electronApi.onPaletteShow = (cb: () => void) => {
			showCallback = cb;
			return () => {};
		};
		electronApi.onStateUpdate = (cb: (update: StateUpdate) => void) => {
			stateCallback = cb;
			return () => {};
		};
		(globalThis as unknown as { window: { electronAPI: typeof electronApi } }).window = { electronAPI: electronApi };
	});

	afterEach(() => {
		delete (globalThis as unknown as { window?: unknown }).window;
	});

	async function flush() {
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
	}

	async function renderPalette(remembered: LastPaletteTarget) {
		electronApi.getLastPaletteTarget = () => Promise.resolve(remembered);
		let root: ReturnType<typeof create>;
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<PaletteWindow />
				</AppProvider>,
			);
			await flush();
		});
		return root!;
	}

	it('sending persists the target even when it was only preselected', async () => {
		const setSpy = spyOn(electronApi, 'setLastPaletteTarget');
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'hi');
		await press(root, 'Enter');

		expect(setSpy).toHaveBeenLastCalledWith({ channel: 'red-door-7', member: 'c1' });
	});

	it('a members update keeps the selection and the draft', async () => {
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'half a thought');
		await act(async () => {
			stateCallback?.(makeState(circles.map((c) => ({ ...c, members: [{ memberId: 'z9', displayName: 'Zoe' }, ...c.members] }))));
			await flush();
		});

		expect(selectedTarget(root)).toBe('red-door-7/c1');
		expect(messageInput(root).props.value).toBe('half a thought');
	});

	it('never reroutes a draft when its recipient goes offline', async () => {
		const sendSpy = spyOn(electronApi, 'sendChat');
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'just for you');
		await act(async () => {
			stateCallback?.(makeState(circles.map((c) => ({ ...c, members: c.code === 'red-door-7' ? [] : c.members }))));
			await flush();
		});
		expect(selectedTarget(root)).toBeNull();
		expect(textOf(button(root, 'recipient-left'))).toBe('Carol went offline. Choose who gets this message.');
		await press(root, 'Enter');
		expect(sendSpy).not.toHaveBeenCalled();

		await press(root, 'ArrowDown');
		expect(selectedTarget(root)).toBe('red-door-7/*');
		await press(root, 'Enter');
		expect(sendSpy).toHaveBeenCalledWith('red-door-7', 'just for you', undefined);
	});

	it('falls back to Everyone in the same channel when the recipient goes offline before typing', async () => {
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await act(async () => {
			stateCallback?.(makeState(circles.map((c) => ({ ...c, members: [] }))));
			await flush();
		});
		expect(selectedTarget(root)).toBe('red-door-7/*');
	});

	it('up and down always move the target, left and right only while the field is empty', async () => {
		const root = await renderPalette({ channel: null, member: null });
		expect(await press(root, 'ArrowRight')).toBe(true);
		expect(selectedTarget(root)).toBe('blue-table-42/a1');
		expect(await press(root, 'ArrowLeft')).toBe(true);
		expect(selectedTarget(root)).toBe('blue-table-42/*');

		await type(root, 'text');
		expect(await press(root, 'ArrowRight')).toBe(false);
		expect(selectedTarget(root)).toBe('blue-table-42/*');
		expect(await press(root, 'ArrowDown')).toBe(true);
		expect(selectedTarget(root)).toBe('blue-table-42/a1');
		expect(await press(root, 'ArrowUp', { shiftKey: true })).toBe(false);
	});

	it('does not send while an input method is still composing', async () => {
		const sendSpy = spyOn(electronApi, 'sendChat');
		const root = await renderPalette({ channel: null, member: null });
		await type(root, 'にほん');
		await press(root, 'Enter', { nativeEvent: { isComposing: true } });
		expect(sendSpy).not.toHaveBeenCalled();
	});

	it('a send that finishes after closing leaves the next draft alone', async () => {
		let finish: ((result: { ok: boolean; error?: string }) => void) | undefined;
		electronApi.saveClipboardImage = () => Promise.resolve('C:\\temp\\clip.png');
		electronApi.sendImages = () => new Promise((resolve) => (finish = resolve as typeof finish));
		const discardSpy = spyOn(electronApi, 'discardClipboardImage');
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const root = await renderPalette({ channel: null, member: null });
		await act(async () => {
			messageInput(root).props.onPaste({
				clipboardData: { types: ['image/png'], getData: () => '' },
				preventDefault: () => {},
			});
			await flush();
		});
		await press(root, 'Enter');
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		// The running send still needs the file.
		expect(discardSpy).not.toHaveBeenCalled();

		await act(async () => {
			showCallback?.();
			await flush();
		});
		await type(root, 'next message');
		await act(async () => {
			finish?.({ ok: false, error: 'Offline' });
			await flush();
		});
		expect(messageInput(root).props.value).toBe('next message');
		expect(textOf(root.root.findByProps({ 'data-testid': 'send-error' }))).toContain('was not sent');
		expect(hideSpy).not.toHaveBeenCalled();
		expect(discardSpy).toHaveBeenCalledWith('C:\\temp\\clip.png');
	});

	it('locks target and text while a message is on its way', async () => {
		let finish: ((result: { ok: boolean; error?: string }) => void) | undefined;
		electronApi.sendChat = () => new Promise((resolve) => (finish = resolve as typeof finish));
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'only for Carol');
		await press(root, 'Enter');
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'palette-target-blue-table-42/a1' }).props.onClick();
			await flush();
		});
		await press(root, 'ArrowUp');
		expect(selectedTarget(root)).toBe('red-door-7/c1');
		expect(messageInput(root).props.readOnly).toBe(true);
		await act(async () => {
			finish?.({ ok: false, error: 'Offline' });
			await flush();
		});
		expect(selectedTarget(root)).toBe('red-door-7/c1');
		expect(messageInput(root).props.value).toBe('only for Carol');
		expect(messageInput(root).props.readOnly).toBe(false);
	});

	it('keeps its window alive until a message sent before closing has an outcome', async () => {
		const held: boolean[] = [];
		electronApi.setWindowHeld = (value) => {
			held.push(value);
			return Promise.resolve();
		};
		let finish: ((result: { ok: boolean; error?: string }) => void) | undefined;
		electronApi.sendChat = () => new Promise((resolve) => (finish = resolve as typeof finish));
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'only for Carol');
		await press(root, 'Enter');
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		expect(held.at(-1)).toBe(true);
		await act(async () => {
			finish?.({ ok: false, error: 'Offline' });
			await flush();
		});
		expect(held.at(-1)).toBe(true);
		await type(root, '');
		expect(held.at(-1)).toBe(false);
	});

	it('leaves a newly picked target alone when the last message to someone else fails', async () => {
		let finish: ((result: { ok: boolean; error?: string }) => void) | undefined;
		electronApi.sendChat = () => new Promise((resolve) => (finish = resolve as typeof finish));
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'only for Carol');
		await press(root, 'Enter');
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		await act(async () => {
			showCallback?.();
			await flush();
		});
		await act(async () => {
			root.root.findByProps({ 'data-testid': 'palette-target-blue-table-42/a1' }).props.onClick();
			await flush();
		});
		await act(async () => {
			finish?.({ ok: false, error: 'Offline' });
			await flush();
		});
		expect(selectedTarget(root)).toBe('blue-table-42/a1');
		expect(messageInput(root).props.value).toBe('');
		expect(textOf(root.root.findByProps({ 'data-testid': 'send-error' }))).toBe(
			'Your last message to Carol was not sent.',
		);
	});

	it('stays open with the notice when an earlier message fails while the next one is on its way', async () => {
		const finish: Array<(result: { ok: boolean; error?: string }) => void> = [];
		electronApi.sendChat = () => new Promise((resolve) => finish.push(resolve as (typeof finish)[number]));
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'one');
		await press(root, 'Enter');
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		await act(async () => {
			showCallback?.();
			await flush();
		});
		await type(root, 'two');
		await press(root, 'Enter');
		await act(async () => {
			finish[0]!({ ok: false, error: 'Offline' });
			await flush();
		});
		await act(async () => {
			finish[1]!({ ok: true });
			await flush();
		});
		expect(messageInput(root).props.value).toBe('');
		expect(textOf(root.root.findByProps({ 'data-testid': 'send-error' }))).toBe(
			'Your last message to Carol was not sent.',
		);
		expect(hideSpy).not.toHaveBeenCalled();
	});

	it('never turns a returned private message into one for everyone', async () => {
		let finish: ((result: { ok: boolean; error?: string }) => void) | undefined;
		electronApi.sendChat = () => new Promise((resolve) => (finish = resolve as typeof finish));
		const root = await renderPalette({ channel: 'red-door-7', member: 'c1' });
		await type(root, 'only for you');
		await press(root, 'Enter');
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		await act(async () => {
			finish?.({ ok: false, error: 'Offline' });
			stateCallback?.(makeState(circles.map((c) => ({ ...c, members: [] }))));
			await flush();
		});
		await act(async () => {
			showCallback?.();
			await flush();
		});
		expect(messageInput(root).props.value).toBe('only for you');
		expect(root.root.findAllByProps({ 'data-testid': 'recipient-left' })).toHaveLength(1);
		expect(root.root.findByProps({ 'data-testid': 'send-button' }).props.disabled).toBe(true);
	});

	it('brings a message back that failed after quick send had closed', async () => {
		let finish: ((result: { ok: boolean; error?: string }) => void) | undefined;
		electronApi.saveClipboardImage = () => Promise.resolve('C:\\temp\\clip.png');
		electronApi.sendImages = () => new Promise((resolve) => (finish = resolve as typeof finish));
		const discardSpy = spyOn(electronApi, 'discardClipboardImage');
		const root = await renderPalette({ channel: null, member: null });
		await act(async () => {
			messageInput(root).props.onPaste({
				clipboardData: { types: ['image/png'], getData: () => '' },
				preventDefault: () => {},
			});
			await flush();
		});
		await type(root, 'look at this');
		await press(root, 'Enter');
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		expect(messageInput(root).props.value).toBe('');
		await act(async () => {
			finish?.({ ok: false, error: 'Offline' });
			await flush();
		});
		await act(async () => {
			showCallback?.();
			await flush();
		});
		expect(messageInput(root).props.value).toBe('look at this');
		expect(textOf(root.root.findByProps({ 'data-testid': 'send-error' }))).toBe('Offline');
		expect(discardSpy).not.toHaveBeenCalled();
	});

	it('closes after sending and on a click next to the panel', async () => {
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const root = await renderPalette({ channel: null, member: null });
		await type(root, 'hi');
		await press(root, 'Enter');
		expect(hideSpy).toHaveBeenCalledTimes(1);

		const stage = button(root, 'palette-stage');
		await act(async () => {
			stage.props.onMouseDown({ target: 'panel', currentTarget: 'stage' });
			stage.props.onMouseDown({ target: 'stage', currentTarget: 'stage' });
		});
		expect(hideSpy).toHaveBeenCalledTimes(2);
	});

	it('uses no native title tooltips', async () => {
		const root = await renderPalette({ channel: null, member: null });
		expect(root.root.findAll((node) => typeof node.type === 'string' && node.props.title !== undefined)).toHaveLength(0);
	});
});

describe('PaletteWindow M3 parity and hardening', () => {
	let electronApi: ReturnType<typeof createMockElectronApi>;
	let root: ReturnType<typeof create> | undefined;

	beforeEach(() => {
		electronApi = createMockElectronApi({
			identity: { memberId: 'self-id', displayName: 'Self User' },
			circles: [
				{
					code: 'blue-table-42',
					groupId: 'group-1',
					isConnected: true,
					members: [
						{ memberId: 'self-id', displayName: 'Self User', joinedAt: '2026-01-01T00:00:00.000Z' },
						{
							memberId: 'peer-named',
							displayName: 'Bob',
							avatarURL: 'https://avatars.githubusercontent.com/u/583231?v=4',
							status: 'dnd',
							joinedAt: '2026-01-01T00:00:00.000Z',
						},
						{
							memberId: '12345678-dead-beef-0000',
							status: 'away',
							joinedAt: '2026-01-01T00:00:00.000Z',
						},
					],
					relayUrl: 'wss://relay.example',
				},
			],
		});
		(globalThis as unknown as { window: { electronAPI: typeof electronApi } }).window = { electronAPI: electronApi };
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

	async function renderPalette() {
		await act(async () => {
			root = mountTree(
				<AppProvider>
					<PaletteWindow />
				</AppProvider>,
			);
			await Promise.resolve();
			await Promise.resolve();
		});
		return root!;
	}

	it('L3: excludes self, resolves memberLabel via displayName or 8-char memberId prefix, and forwards status and imageURL', async () => {
		const view = await renderPalette();
		expect(chips(view).map((chip) => textOf(chip.findByProps({ className: 'palette-target-label' })))).toEqual([
			'Everyone',
			'Bob',
			'12345678',
		]);

		const avatars = view.root.findAll((node) => typeof node.props.status === 'string');
		expect(avatars.map((a) => a.props.status)).toEqual(['dnd', 'away']);
		expect(avatars[0]!.props.imageURL).toBe('https://avatars.githubusercontent.com/u/583231?v=4');
	});

	it('M2: clamps compose message text at 2048 characters and sets maxLength=2048', async () => {
		const view = await renderPalette();
		const input = () => messageInput(view);
		expect(input().props.maxLength).toBe(2048);

		await act(async () => {
			input().props.onChange({ target: { value: 'm'.repeat(2500) } });
		});
		expect(input().props.value).toHaveLength(2048);
	});

	it('M3: hiding clears draft, attachments, and error', async () => {
		electronApi.selectImages = () => Promise.resolve(['C:\\temp\\a.png']);
		electronApi.sendImages = () => Promise.resolve({ ok: false, error: 'Offline' } as unknown as { ok: true });
		const view = await renderPalette();
		await type(view, 'draft');
		await act(async () => {
			button(view, 'attach-images-button').props.onClick();
			await Promise.resolve();
		});
		await press(view, 'Enter');
		expect(textOf(button(view, 'send-error'))).toBe('Offline');
		expect(messageInput(view).props.value).toBe('draft');
		expect(view.root.findAllByProps({ className: 'image-attachment-chip' })).toHaveLength(1);

		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		expect(messageInput(view).props.value).toBe('');
		expect(view.root.findAllByProps({ className: 'image-attachment-chip' })).toHaveLength(0);
		expect(view.root.findAllByProps({ 'data-testid': 'send-error' })).toHaveLength(0);
	});

	it('Escape asks the main process to close, which answers with the hide event', async () => {
		const hideSpy = spyOn(electronApi, 'hideWindow');
		const view = await renderPalette();
		await press(view, 'Escape');
		expect(hideSpy).toHaveBeenCalledTimes(1);
	});

	it('calls discardClipboardImage when removing an attached image in compose view', async () => {
		electronApi.selectImages = () => Promise.resolve(['C:\\temp\\palette-clip.png']);
		const discardSpy = spyOn(electronApi, 'discardClipboardImage');
		const view = await renderPalette();

		await act(async () => {
			button(view, 'attach-images-button').props.onClick();
			await Promise.resolve();
		});
		await act(async () => {
			view.root.findByProps({ 'aria-label': 'Remove palette-clip.png' }).props.onClick();
		});
		expect(discardSpy).toHaveBeenCalledWith('C:\\temp\\palette-clip.png');
	});

	it('discards attached clipboard images on hide', async () => {
		electronApi.selectImages = () => Promise.resolve(['C:\\temp\\clear-1.png', 'C:\\temp\\clear-2.png']);
		const discardSpy = spyOn(electronApi, 'discardClipboardImage');
		const view = await renderPalette();
		await act(async () => {
			button(view, 'attach-images-button').props.onClick();
			await Promise.resolve();
		});
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		expect(discardSpy).toHaveBeenCalledWith('C:\\temp\\clear-1.png');
		expect(discardSpy).toHaveBeenCalledWith('C:\\temp\\clear-2.png');
	});

	it('prevents default caret jump on ArrowDown/ArrowUp and discards an in-flight paste after hiding', async () => {
		let resolvePaste: ((path: string | null) => void) | undefined;
		electronApi.saveClipboardImage = () =>
			new Promise<string | null>((resolve) => {
				resolvePaste = resolve;
			});
		const discardSpy = spyOn(electronApi, 'discardClipboardImage');
		const view = await renderPalette();

		let downPrevented = false;
		await act(async () => {
			messageInput(view).props.onKeyDown({
				key: 'ArrowDown',
				preventDefault: () => {
					downPrevented = true;
				},
			});
		});
		expect(downPrevented).toBe(true);

		let upPrevented = false;
		await act(async () => {
			messageInput(view).props.onKeyDown({
				key: 'ArrowUp',
				preventDefault: () => {
					upPrevented = true;
				},
			});
		});
		expect(upPrevented).toBe(true);

		await act(async () => {
			void messageInput(view).props.onPaste({
				clipboardData: { types: ['image/png'], getData: () => '' },
				currentTarget: { selectionStart: 0, selectionEnd: 0 },
				preventDefault: () => {},
			});
		});
		await act(async () => {
			electronApi.simulatePaletteHide();
		});
		await act(async () => {
			resolvePaste?.('C:\\temp\\late-paste.png');
			await Promise.resolve();
		});
		expect(discardSpy).toHaveBeenCalledWith('C:\\temp\\late-paste.png');
	});
});
