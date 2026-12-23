import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AppProvider } from '../../store/app-store';
import NotchWidget, { NOTCH_COLLAPSE_MS } from '../NotchWidget';
import type { CircleState, IdentityState, NotchMessage, NotchPreviewMode, SendResult } from '../../../shared/types';
import { PREVIEW_DEBOUNCE_MS } from '../../lib/image-preview-state';
import { FakeTimers } from '../../../test-support/fake-timers';
import { NOTCH_AFTER_READ_MS, NOTCH_HISTORY_MS, notchDisplayMs } from '../../lib/notch-phase';
import { clearFullImageCache, fullImageCacheHas } from '../../lib/full-image-cache';

type Listener = (event: never) => void;

function createElectronApi() {
	const push: Record<string, (payload?: never) => void> = {};
	const subscribe = (name: string) => (cb: (payload?: never) => void) => {
		push[name] = cb;
		return () => {
			delete push[name];
		};
	};
	const calls = {
		order: [] as string[],
		interactive: [] as boolean[],
		hoverCopy: [] as boolean[],
		previewMode: [] as NotchPreviewMode[],
		copiedText: [] as string[],
		copiedPng: [] as Uint8Array[],
		sent: [] as Array<[string, string, string | undefined]>,
		opened: [] as string[],
		beginReply: 0,
		endReply: 0,
		ready: 0,
	};
	const api = {
		getState: () => Promise.resolve<{ identity: IdentityState | null; circles: CircleState[] }>({ identity: null, circles: [] }),
		rendererReady: () => {
			calls.ready += 1;
			return Promise.resolve();
		},
		notchSetInteractive: (interactive: boolean) => {
			calls.interactive.push(interactive);
			return Promise.resolve();
		},
		notchSetHoverCopyActive: (active: boolean) => {
			calls.hoverCopy.push(active);
			return Promise.resolve(true);
		},
		notchSetPreviewMode: (mode: NotchPreviewMode) => {
			calls.previewMode.push(mode);
			return Promise.resolve();
		},
		notchCopyText: (text: string) => {
			calls.copiedText.push(text);
			return Promise.resolve(true);
		},
		notchCopyImage: (png: Uint8Array) => {
			calls.copiedPng.push(png);
			return Promise.resolve(true);
		},
		notchEmpty: (_receivedCount: number) => Promise.resolve(),
		beginNotchReply: () => {
			calls.beginReply += 1;
			return Promise.resolve();
		},
		endNotchReply: () => {
			calls.endReply += 1;
			return Promise.resolve();
		},
		openExternalUrl: (url: string) => {
			calls.opened.push(url);
			return Promise.resolve(true);
		},
		sendChat: (code: string, text: string, to?: string): Promise<SendResult> => {
			calls.sent.push([code, text, to]);
			return Promise.resolve({ ok: true });
		},
		fetchFullImage: (
			_code: string,
			_r2Key: string,
		): Promise<{ ok: true; data: string; mime: string } | { ok: false; error: string }> =>
			Promise.resolve({ ok: false, error: 'not available in test' }),
		onNotchMessage: subscribe('message'),
		onNotchHide: subscribe('hide'),
		onNotchReopen: subscribe('reopen'),
		onNotchCopyHovered: subscribe('copyHovered'),
		onNotchPointerCheck: subscribe('pointerCheck'),
		onStateUpdate: subscribe('state'),
		onGitHubLoginState: subscribe('github'),
		onUpdateState: subscribe('update'),
		onRelayError: subscribe('relayError'),
	};
	return { api, calls, push };
}

class FakeResizeObserver {
	static live = new Set<FakeResizeObserver>();
	constructor(private readonly callback: () => void) {}
	observe() {
		FakeResizeObserver.live.add(this);
	}
	disconnect() {
		FakeResizeObserver.live.delete(this);
	}
	static fire() {
		for (const observer of FakeResizeObserver.live) observer.callback();
	}
}

const g = globalThis as unknown as Record<string, unknown>;

let timers: FakeTimers;
let electron: ReturnType<typeof createElectronApi>;
let root: ReactTestRenderer;
let windowListeners: Map<string, Set<Listener>>;
let capturedTypes: Set<string>;
let node: {
	offsetHeight: number;
	contains: (element?: unknown) => boolean;
	focus: () => void;
	scrollIntoView?: (options: unknown) => void;
};
let saved: Record<string, unknown>;

beforeEach(() => {
	timers = new FakeTimers();
	timers.install();
	clearFullImageCache();
	electron = createElectronApi();
	windowListeners = new Map();
	capturedTypes = new Set();
	node = { offsetHeight: 66, contains: () => true, focus: () => {} };
	saved = { ResizeObserver: g.ResizeObserver, document: g.document, Image: g.Image };
	g.ResizeObserver = FakeResizeObserver;
	FakeResizeObserver.live.clear();
	g.window = {
		electronAPI: electron.api,
		innerWidth: 1280,
		innerHeight: 800,
		getSelection: () => null,
		addEventListener: (type: string, listener: Listener, options?: { capture?: boolean }) => {
			if (options?.capture) capturedTypes.add(type);
			windowListeners.set(type, (windowListeners.get(type) ?? new Set()).add(listener));
		},
		removeEventListener: (type: string, listener: Listener) => {
			windowListeners.get(type)?.delete(listener);
		},
	};
});

afterEach(async () => {
	await act(async () => {
		root?.unmount();
	});
	timers.restore();
	clearFullImageCache();
	Object.assign(g, saved);
	delete g.window;
});

const flush = async () => {
	for (let i = 0; i < 6; i++) await Promise.resolve();
};

async function run(step: () => unknown) {
	await act(async () => {
		step();
		await flush();
	});
}

const advance = (ms: number) => run(() => timers.advance(ms));

async function render() {
	await act(async () => {
		root = create(
			<AppProvider>
				<NotchWidget />
			</AppProvider>,
			{ createNodeMock: () => node },
		);
		await flush();
	});
}

function message(overrides: Partial<NotchMessage> = {}): NotchMessage {
	return {
		sender: 'Alice',
		senderMemberId: 'alice-id',
		text: 'Hello from Alice',
		isDirect: false,
		group: 'test-circle',
		groupColor: '#3b82f6',
		receivedAt: new Date(Date.now()).toISOString(),
		...overrides,
	};
}

const receive = (overrides: Partial<NotchMessage> = {}) =>
	run(() => electron.push.message!(message(overrides) as never));

/** Host elements by `.class`, `@aria-label` or `#data-testid-prefix`. */
function all(selector: string, scope: ReactTestInstance = root.root): ReactTestInstance[] {
	const name = selector.slice(1);
	return scope.findAll((n) => {
		if (typeof n.type !== 'string') return false;
		if (selector[0] === '.') return String(n.props.className ?? '').split(' ').includes(name);
		if (selector[0] === '@') return n.props['aria-label'] === name;
		return String(n.props['data-testid'] ?? '').startsWith(name);
	});
}

function one(selector: string, scope?: ReactTestInstance): ReactTestInstance {
	const found = all(selector, scope);
	if (found.length !== 1) throw new Error(`expected one ${selector}, found ${found.length}`);
	return found[0]!;
}

function textOf(n: ReactTestInstance | string): string {
	return typeof n === 'string' ? n : n.children.map(textOf).join('');
}

function entry(text: string): ReactTestInstance {
	const match = all('#history-entry-').find((candidate) => textOf(candidate).includes(text));
	if (!match) throw new Error(`no history entry for: ${text}`);
	return match;
}

const isFeatured = (n: ReactTestInstance) => n.props.className.includes('history-entry-featured');
const widget = () => one('#notch-widget');
const click = (n: ReactTestInstance, event: object = {}) =>
	run(() =>
		n.props.onClick({
			clientX: 0,
			clientY: 0,
			currentTarget: { contains: () => false },
			stopPropagation: () => {},
			preventDefault: () => {},
			...event,
		}),
	);
const hover = () => run(() => widget().props.onMouseEnter());
const leave = () => run(() => widget().props.onMouseLeave({ screenX: -1, screenY: -1 }));

let pointerX = 0;
/** Real mouse movement; `imageId` names the picture under the pointer. */
const move = (imageId: string | null = null, screen = { x: (pointerX += 10), y: 5 }) =>
	run(() =>
		one('.notch-root').props.onMouseMove({
			screenX: screen.x,
			screenY: screen.y,
			target: { closest: () => (imageId ? { getAttribute: () => imageId } : null) },
		}),
	);

const openReply = (scope: ReactTestInstance = root.root) => click(all('@Reply', scope).find((n) => n.type === 'button')!);
const input = () => one('.reply-input');
const type = (value: string) => run(() => input().props.onChange({ target: { value } }));
const send = () => run(() => one('@Send').props.onClick());
const replyIsOpen = () => all('@Send').length === 1;
const fireWindow = (type: string, event: object = {}) =>
	run(() => windowListeners.get(type)?.forEach((listener) => listener(event as never)));

const image = (id: string, extra: object = {}) => ({ id, thumb: `THUMB_${id}`, width: 200, height: 150, ...extra });
const preview = () => all('#image-preview-overlay');
const lightbox = () => all('#image-lightbox-overlay');
const openImage = (index = 0) => click(all('.image-open')[index]!);
const key = async (name: string, modifiers: object = {}) => {
	let stopped = false;
	await fireWindow('keydown', {
		key: name,
		ctrlKey: false,
		altKey: false,
		metaKey: false,
		preventDefault: () => {},
		stopPropagation: () => {
			stopped = true;
		},
		...modifiers,
	});
	return stopped;
};

const SHOWN_MS = notchDisplayMs(message());

describe('NotchWidget shape', () => {
	it('is a small tab at rest and a 340px card for a new message', async () => {
		await render();
		await receive();
		expect(widget().props.className).toContain('is-card');
		expect(widget().props.style).toEqual({ width: 340, height: 66 });

		await advance(SHOWN_MS);
		expect(widget().props.className).toContain('is-rest');
		expect(widget().props.style).toEqual({ width: 64, height: 26 });

		await advance(NOTCH_HISTORY_MS);
		expect(widget().props.className).toContain('is-hidden');
		expect(widget().props.style.height).toBe(0);
	});

	it('follows the content height and stops observing on unmount', async () => {
		await render();
		await receive();
		node.offsetHeight = 173;
		await run(() => FakeResizeObserver.fire());
		expect(widget().props.style.height).toBe(173);

		await run(() => root.unmount());
		expect(FakeResizeObserver.live.size).toBe(0);
	});

	it('works without ResizeObserver', async () => {
		delete g.ResizeObserver;
		await render();
		await receive();
		expect(widget().props.style.height).toBe(66);
	});

	it('keeps the content until the shape has finished shrinking', async () => {
		await render();
		await receive({ text: 'still here' });
		await advance(SHOWN_MS);
		expect(widget().props.className).toContain('is-rest');
		expect(entry('still here')).toBeDefined();

		await advance(NOTCH_COLLAPSE_MS);
		expect(all('#history-entry-')).toHaveLength(0);
	});

	it('shrinks with the last content when the open history runs out', async () => {
		await render();
		await receive({ text: 'last words' });
		await hover();
		await advance(NOTCH_HISTORY_MS);
		expect(widget().props.className).toContain('is-hidden');
		expect(entry('last words')).toBeDefined();
	});

	it('shows the time the message really has left, and opening the card does not restart it', async () => {
		await render();
		await advance(30_000);
		await receive({ receivedAt: new Date(Date.now() - 20_000).toISOString() });
		const progress = () => one('.progress').props.style;
		expect(progress()).toEqual({ animationDuration: '60000ms', animationDelay: '-20000ms' });

		await advance(SHOWN_MS);
		await hover();
		await leave();
		await advance(NOTCH_AFTER_READ_MS);
		expect(progress().animationDelay).toBe('-20000ms');
	});

	it('M1: shows the unread dot at rest and clears it on hover', async () => {
		await render();
		await receive();
		expect(all('#notch-unread-dot')).toHaveLength(0);
		await advance(SHOWN_MS);
		expect(all('#notch-unread-dot')).toHaveLength(1);
		await hover();
		expect(all('#notch-unread-dot')).toHaveLength(0);
	});

	it('tells the main process it is listening only after the message listener exists', async () => {
		let listeningWhenReady = false;
		electron.api.rendererReady = () => {
			listeningWhenReady = 'message' in electron.push && 'hide' in electron.push;
			return Promise.resolve();
		};
		await render();
		expect(listeningWhenReady).toBe(true);
	});

	it('renders no title attributes (tooltips are separate, capturable windows)', async () => {
		await render();
		await receive({ images: [image('img-1')] });
		await hover();
		await openReply();
		expect(root.root.findAll((n) => typeof n.props.title === 'string')).toHaveLength(0);
	});

	it('gives every button an accessible name', async () => {
		await render();
		await receive({ text: 'older' });
		await receive({ images: [image('img-1')] });
		await hover();
		await openReply();
		const unnamed = root.root.findAll((n) => n.type === 'button' && !n.props['aria-label'] && !textOf(n));
		expect(unnamed).toHaveLength(0);
	});
});

describe('NotchWidget message', () => {
	it('shows the whole text of a new message instead of a ticker', async () => {
		await render();
		const text = 'A long message that needs several lines. '.repeat(8).trim();
		await receive({ text });
		expect(textOf(one('.message-text', entry(text)))).toBe(text);
	});

	it('uses the sender picture from the channel and falls back to initials', async () => {
		electron.api.getState = () =>
			Promise.resolve({
				identity: null,
				circles: [
					{
						code: 'test-circle',
						groupId: 'g',
						isConnected: true,
						relayUrl: '',
						members: [
							{ memberId: 'alice-id', displayName: 'Alice', joinedAt: '', avatar: 'ALICE_JPG' },
							{ memberId: 'bob-id', displayName: 'Bob Stone', joinedAt: '' },
						],
					},
				],
			});
		await render();
		await receive();
		expect(one('.avatar-image').props.src).toBe('data:image/jpeg;base64,ALICE_JPG');
		await receive({ sender: 'Bob Stone', senderMemberId: 'bob-id' });
		expect(all('.avatar-image')).toHaveLength(0);
		expect(textOf(one('.avatar'))).toBe('BS');
	});

	it('opens links through the main process', async () => {
		await render();
		await receive({ text: 'Visit https://munkel.app/release now!' });
		const link = one('.message-link');
		expect(link.props.href).toBe('https://munkel.app/release');
		await run(() => link.props.onPointerDown({ clientX: 10, clientY: 10 }));
		await click(link, { clientX: 10, clientY: 10 });
		expect(electron.calls.opened).toEqual(['https://munkel.app/release']);
		expect(replyIsOpen()).toBe(false);
	});

	it('does not open a link at the end of a drag or while text is selected', async () => {
		await render();
		await receive({ text: 'https://munkel.app' });
		const link = one('.message-link');
		await run(() => link.props.onPointerDown({ clientX: 0, clientY: 0 }));
		await click(link, { clientX: 40, clientY: 0 });
		(g.window as { getSelection: () => unknown }).getSelection = () => ({ toString: () => 'munkel', anchorNode: null });
		await click(link);
		expect(electron.calls.opened).toEqual([]);
	});

	it('pulses the avatar of a fresh message once', async () => {
		await render();
		await receive();
		expect(all('.avatar-pulse')).toHaveLength(1);
		await openReply();
		await advance(950);
		expect(all('.avatar-pulse')).toHaveLength(0);
		await advance(SHOWN_MS);
		expect(all('.avatar-pulse')).toHaveLength(0);
	});

	it('does not pulse when the history is opened', async () => {
		await render();
		await receive({ text: 'first' });
		await advance(SHOWN_MS + NOTCH_COLLAPSE_MS);
		await hover();
		expect(all('.avatar')).toHaveLength(1);
		expect(all('.avatar-pulse')).toHaveLength(0);
	});
});

describe('NotchWidget history', () => {
	const toggle = (text: string) => one('#history-expand-', entry(text));
	const isCollapsed = (text: string) => all('.message-text-collapsed', entry(text)).length === 1;

	async function renderTwo() {
		await render();
		await receive({ text: 'first message' });
		await receive({ text: 'second message' });
		await receive({ text: 'newest message' });
		await hover();
	}

	it('puts the newest message on top in full and older ones below as single lines', async () => {
		await renderTwo();
		expect(all('#history-entry-').map(isFeatured)).toEqual([true, false, false]);
		expect(isFeatured(entry('newest message'))).toBe(true);
		expect(isCollapsed('second message')).toBe(true);
		expect(isCollapsed('first message')).toBe(true);
	});

	it('a new message joins the open list on top', async () => {
		await renderTwo();
		await receive({ text: 'just now' });
		expect(all('#history-entry-')).toHaveLength(4);
		expect(isFeatured(entry('just now'))).toBe(true);
		expect(isCollapsed('newest message')).toBe(true);
	});

	it('expands a row on click and collapses it again, without touching other rows or opening a reply', async () => {
		await renderTwo();
		expect(toggle('second message').props['aria-expanded']).toBe(false);
		await click(toggle('second message'));
		expect(toggle('second message').props['aria-expanded']).toBe(true);
		expect(isCollapsed('second message')).toBe(false);
		expect(isCollapsed('first message')).toBe(true);
		expect(replyIsOpen()).toBe(false);

		await click(toggle('second message'));
		expect(isCollapsed('second message')).toBe(true);
	});

	it('names a captionless picture row instead of leaving it blank', async () => {
		await render();
		await receive({ text: '', images: [image('a'), image('b')] });
		await receive({ text: 'newest' });
		await hover();
		expect(textOf(one('.message-text-collapsed'))).toBe('2 images');
	});

	it('starts with collapsed rows again after the card has closed', async () => {
		await renderTwo();
		await click(toggle('second message'));
		await leave();
		await advance(NOTCH_AFTER_READ_MS);
		await hover();
		expect(isCollapsed('second message')).toBe(true);
	});

	it('drops only the expired row and keeps the others expanded', async () => {
		await render();
		await receive({ text: 'expire message', receivedAt: new Date(Date.now() - 59_700).toISOString() });
		await receive({ text: 'keep message' });
		await receive({ text: 'newest' });
		await hover();
		await click(toggle('expire message'));
		await click(toggle('keep message'));
		await advance(1_000);
		expect(() => entry('expire message')).toThrow();
		expect(isCollapsed('keep message')).toBe(false);
	});

	it("copies a row's own text", async () => {
		await renderTwo();
		await click(one('@Copy message', entry('first message')));
		expect(electron.calls.copiedText).toEqual(['first message']);
	});
});

describe('NotchWidget copy', () => {
	it('shows the check mark only after the clipboard accepted the text', async () => {
		let finish: (ok: boolean) => void = () => {};
		electron.api.notchCopyText = () => new Promise((resolve) => (finish = resolve));
		await render();
		await receive();
		await hover();
		await click(one('@Copy message'));
		expect(all('@Copied')).toHaveLength(0);
		await run(() => finish(false));
		expect(all('@Copied')).toHaveLength(0);

		await click(one('@Copy message'));
		await run(() => finish(true));
		expect(all('@Copied')).toHaveLength(1);
		await advance(1_500);
		expect(all('@Copied')).toHaveLength(0);
	});

	it('"C" copies the newest message, or the row under the pointer', async () => {
		await render();
		await receive({ text: 'older text' });
		await receive({ text: 'newest text' });
		await hover();
		await run(() => electron.push.copyHovered!());
		await run(() => entry('older text').props.onMouseEnter());
		await run(() => electron.push.copyHovered!());
		expect(electron.calls.copiedText).toEqual(['newest text', 'older text']);
	});

	it('"C" does nothing without a hover, while replying, and after a hide', async () => {
		await render();
		await receive();
		await run(() => electron.push.copyHovered!());
		await hover();
		await openReply();
		await run(() => electron.push.copyHovered!());
		await run(() => electron.push.hide!());
		await run(() => electron.push.copyHovered!());
		expect(electron.calls.copiedText).toEqual([]);
	});

	it('arms "C" on hover and disarms it on leave, reply, hide and unmount', async () => {
		await render();
		await receive();
		const last = () => electron.calls.hoverCopy.at(-1);
		await hover();
		expect(last()).toBe(true);
		await leave();
		expect(last()).toBe(false);
		await hover();
		await openReply();
		expect(last()).toBe(false);
		await run(() => input().props.onKeyDown({ key: 'Escape' }));
		expect(last()).toBe(true);
		await run(() => electron.push.hide!());
		expect(last()).toBe(false);
		await hover();
		await run(() => root.unmount());
		expect(last()).toBe(false);
		expect(electron.push.copyHovered).toBeUndefined();
	});

	it('gives up on "C" for the session when the shortcut cannot be registered', async () => {
		electron.api.notchSetHoverCopyActive = (active) => {
			electron.calls.hoverCopy.push(active);
			return Promise.resolve(!active);
		};
		await render();
		await receive();
		await hover();
		await leave();
		await hover();
		await move();
		expect(electron.calls.hoverCopy.filter(Boolean)).toHaveLength(1);
	});

	it('keeps "C" armed with one activity ping per second of movement', async () => {
		await render();
		await receive();
		await advance(2_000);
		await hover();
		electron.calls.hoverCopy.length = 0;
		await move();
		await move();
		expect(electron.calls.hoverCopy).toEqual([true]);
		await openReply();
		electron.calls.hoverCopy.length = 0;
		await advance(2_000);
		await move();
		expect(electron.calls.hoverCopy).toEqual([]);
	});
});

describe('NotchWidget reply', () => {
	const confirmation = () => all('#sent-confirmation-');

	it('opens on a click on the message, but not after a drag', async () => {
		await render();
		await receive();
		const body = one('.message-body');
		await run(() => body.props.onPointerDown({ clientX: 0, clientY: 0 }));
		await click(body, { clientX: 40 });
		expect(replyIsOpen()).toBe(false);
		await run(() => body.props.onPointerDown({ clientX: 0, clientY: 0 }));
		await click(body);
		expect(replyIsOpen()).toBe(true);
	});

	it('limits the text to 2048 characters', async () => {
		await render();
		await receive();
		await openReply();
		expect(input().props.maxLength).toBe(2048);
		await type('x'.repeat(3000));
		expect(input().props.value).toBe('x'.repeat(2048));
		await type('y'.repeat(2048));
		expect(input().props.value).toBe('y'.repeat(2048));
	});

	it('confirms a reply to everyone, then closes', async () => {
		await render();
		await receive();
		await openReply();
		await type('hi everyone');
		await send();
		expect(electron.calls.sent).toEqual([['test-circle', 'hi everyone', undefined]]);
		expect(confirmation()).toHaveLength(1);
		expect(textOf(confirmation()[0]!)).toBe('Sent to all');
		expect(confirmation()[0]!.props.role).toBe('status');
		expect(confirmation()[0]!.props['aria-live']).toBe('polite');
		expect(replyIsOpen()).toBe(false);

		await advance(1_500);
		expect(confirmation()).toHaveLength(0);
		expect(replyIsOpen()).toBe(false);
	});

	it('answers a private message privately and names the recipient', async () => {
		await render();
		await receive({ isDirect: true });
		await openReply();
		expect(input().props.placeholder).toBe('Private to Alice…');
		await type('just for you');
		await send();
		expect(electron.calls.sent).toEqual([['test-circle', 'just for you', 'alice-id']]);
		expect(textOf(confirmation()[0]!)).toBe('Sent to Alice');
	});

	it('keeps the field and the text when sending fails, also when the call itself throws', async () => {
		await render();
		await receive();
		await openReply();
		await type('hi everyone');
		electron.api.sendChat = () => Promise.resolve({ ok: false, error: 'Channel offline — reply not sent.' });
		await send();
		expect(confirmation()).toHaveLength(0);
		expect(textOf(one('.reply-error'))).toBe('Channel offline — reply not sent.');
		expect(input().props.value).toBe('hi everyone');

		electron.api.sendChat = () => Promise.reject(new Error('ipc gone'));
		await send();
		expect(textOf(one('.reply-error'))).toBe('Channel offline — reply not sent.');
		expect(one('@Send').props.disabled).toBe(false);
	});

	it('keeps draft and audience when a private message arrives while typing', async () => {
		await render();
		await receive({ text: 'first' });
		await openReply();
		await type('half written');
		await receive({ text: 'second', isDirect: true, senderMemberId: 'bob' });
		expect(input().props.value).toBe('half written');
		expect(input().props.placeholder).toBe('Reply to all…');
		expect(isFeatured(entry('first'))).toBe(true);
		expect(isFeatured(entry('second'))).toBe(false);
	});

	it('survives the 60-second cleanup together with its draft', async () => {
		await render();
		await receive({ text: 'answer me' });
		await openReply();
		await type('a slow answer');
		await advance(NOTCH_HISTORY_MS + 20_000);
		expect(entry('answer me')).toBeDefined();
		expect(input().props.value).toBe('a slow answer');
		await send();
		expect(electron.calls.sent).toEqual([['test-circle', 'a slow answer', undefined]]);
	});

	it('closes when another window takes the focus and brings the draft back later', async () => {
		await render();
		await receive({ text: 'question' });
		await hover();
		await openReply();
		await run(() => one('.channel-toggle').props.onClick());
		await type('half written');
		await fireWindow('blur');
		expect(replyIsOpen()).toBe(false);

		await openReply(entry('question'));
		expect(input().props.value).toBe('half written');
		expect(one('.channel-toggle').props['aria-label']).toBe('Private reply');
	});

	it('keeps an unfinished draft for another minute after a click into another window', async () => {
		await render();
		await receive({ text: 'question' });
		await openReply();
		await type('half written');
		await advance(NOTCH_HISTORY_MS + 5_000);
		await fireWindow('blur');
		await advance(NOTCH_HISTORY_MS - 5_000);
		expect(entry('question')).toBeDefined();
		await openReply(entry('question'));
		expect(input().props.value).toBe('half written');

		await fireWindow('blur');
		await advance(NOTCH_HISTORY_MS + 2_000);
		expect(widget().props.className).toContain('is-hidden');
	});

	it('keeps every unfinished draft when the reply moves to another message', async () => {
		await render();
		await receive({ text: 'first question' });
		await openReply();
		await type('answer to the first');
		await advance(NOTCH_HISTORY_MS + 5_000);
		await receive({ text: 'second question' });
		await openReply(entry('second question'));
		await type('answer to the second');
		await run(() => input().props.onKeyDown({ key: 'Escape' }));
		await advance(5_000);
		await hover();
		await openReply(entry('first question'));
		expect(input().props.value).toBe('answer to the first');
	});

	it('closes when the pointer sits beside the shape without a mouse-leave', async () => {
		const shapeElement = {};
		const beside = {};
		node.contains = (element) => element === shapeElement;
		await render();
		await receive();
		await hover();
		g.document = { elementFromPoint: (x: number) => (x === 210 ? shapeElement : beside) };
		await run(() => electron.push.pointerCheck!({ x: 210, y: 20 } as never));
		await advance(30_000);
		expect(widget().props.className).toContain('is-card');
		await run(() => electron.push.pointerCheck!({ x: 210 + 190, y: 400 } as never));
		await advance(1_000);
		expect(widget().props.className).toContain('is-rest');
	});

	it('scrolls a failed reply into view', async () => {
		const scrolled: unknown[] = [];
		await render();
		await receive();
		await openReply();
		await type('hi');
		electron.api.sendChat = () => Promise.resolve({ ok: false, error: 'Offline' });
		node.scrollIntoView = (options) => scrolled.push(options);
		await send();
		expect(scrolled).toEqual([{ block: 'nearest' }]);
	});

	it('keeps drafts of different messages apart', async () => {
		await render();
		await receive({ text: 'message A' });
		await receive({ text: 'message B' });
		await hover();
		await openReply(entry('message A'));
		await type('for A');
		await openReply(entry('message B'));
		expect(input().props.value).toBe('');
		await type('for B');
		await openReply(entry('message A'));
		expect(input().props.value).toBe('for A');
	});

	it('takes the window focus once per reply, not again when switching the target', async () => {
		await render();
		await receive({ text: 'message A' });
		await receive({ text: 'message B' });
		await hover();
		await openReply(entry('message A'));
		await openReply(entry('message B'));
		expect(electron.calls.beginReply).toBe(1);
		expect(electron.calls.endReply).toBe(0);
		await run(() => input().props.onKeyDown({ key: 'Escape' }));
		expect(electron.calls.endReply).toBe(1);
	});

	it('a new message replaces the confirmation', async () => {
		await render();
		await receive({ text: 'first' });
		await openReply();
		await type('hi everyone');
		await send();
		await receive({ text: 'second' });
		expect(confirmation()).toHaveLength(0);
		expect(replyIsOpen()).toBe(false);
		expect(isFeatured(entry('second'))).toBe(true);
	});

	it('a finished confirmation never closes a reply opened on another message', async () => {
		await render();
		await receive({ text: 'message A' });
		await receive({ text: 'message B' });
		await hover();
		await openReply(entry('message B'));
		await type('to B');
		await send();
		expect(confirmation()).toHaveLength(1);
		await openReply(entry('message A'));
		expect(confirmation()).toHaveLength(0);
		await advance(3_000);
		expect(replyIsOpen()).toBe(true);
	});

	it('the confirmation of an expiring message ends normally and leaves later replies alone', async () => {
		await render();
		await receive({ text: 'message A', receivedAt: new Date(Date.now() - 59_700).toISOString() });
		await receive({ text: 'message B' });
		await hover();
		await openReply(entry('message A'));
		await type('reply to A');
		await send();
		await advance(1_000);
		expect(confirmation()).toHaveLength(1);
		await advance(1_500);
		expect(() => entry('message A')).toThrow();

		await openReply(entry('message B'));
		await advance(3_000);
		expect(replyIsOpen()).toBe(true);
	});
});

describe('NotchWidget images', () => {
	const mode = () => electron.calls.previewMode.at(-1);

	it('lays images out in one to four columns', async () => {
		await render();
		const columns = () => one('.image-grid').props.style.gridTemplateColumns;
		for (const [count, expected] of [[1, 1], [3, 3], [8, 4]] as const) {
			await receive({ images: Array.from({ length: count }, (_, i) => image(`${count}-${i}`)) });
			expect(columns()).toBe(`repeat(${expected}, minmax(0, 1fr))`);
			expect(all('.image-open')).toHaveLength(count);
		}
	});

	it('shows a large preview after a short hover, without taking the focus', async () => {
		await render();
		await receive({ images: [image('img-1'), image('img-2')] });
		await hover();
		await move('img-2');
		expect(preview()).toHaveLength(0);
		await advance(PREVIEW_DEBOUNCE_MS);
		expect(preview()).toHaveLength(1);
		expect(preview()[0]!.findByType('img').props.src).toContain('THUMB_img-2');
		expect(mode()).toBe('hover');
		expect(electron.calls.previewMode).not.toContain('lightbox');

		await move('img-1');
		expect(preview()[0]!.findByType('img').props.src).toContain('THUMB_img-1');
		await move(null);
		expect(preview()).toHaveLength(0);
		expect(mode()).toBe('off');
	});

	it('does not flap when resizing the window reports a leave without any movement', async () => {
		await render();
		await receive({ images: [image('img-1')] });
		await hover();
		await move('img-1', { x: 700, y: 90 });
		await advance(PREVIEW_DEBOUNCE_MS);
		await run(() => widget().props.onMouseLeave({ screenX: 700, screenY: 91 }));
		await move(null, { x: 700, y: 90 });
		await advance(NOTCH_AFTER_READ_MS);
		expect(preview()).toHaveLength(1);
		expect(electron.calls.previewMode.filter((m) => m !== 'hover')).toEqual(['off']);
	});

	it('closes the preview when the pointer leaves the card', async () => {
		await render();
		await receive({ images: [image('img-1')] });
		await hover();
		await move('img-1');
		await advance(PREVIEW_DEBOUNCE_MS);
		await leave();
		expect(preview()).toHaveLength(0);
		expect(mode()).toBe('off');
	});

	it('opens the lightbox on click, next to the card and not inside it', async () => {
		await render();
		await receive({ images: [image('img-1')] });
		await hover();
		await move('img-1');
		await advance(PREVIEW_DEBOUNCE_MS);
		await openImage();
		expect(lightbox()).toHaveLength(1);
		expect(preview()).toHaveLength(0);
		expect(all('#image-lightbox-overlay', widget())).toHaveLength(0);
		expect(mode()).toBe('lightbox');
	});

	it('a click anywhere closes the lightbox, also on the picture itself', async () => {
		await render();
		await receive({ images: [image('img-1')] });
		await openImage();
		expect(lightbox()[0]!.findAll((n) => n !== lightbox()[0] && !!n.props.onClick)).toHaveLength(0);
		await click(lightbox()[0]!);
		expect(lightbox()).toHaveLength(0);
		expect(mode()).toBe('off');
	});

	it('Escape closes the preview and the lightbox', async () => {
		await render();
		await receive({ images: [image('img-1')] });
		await hover();
		await move('img-1');
		await advance(PREVIEW_DEBOUNCE_MS);
		expect(await key('Escape')).toBe(true);
		expect(preview()).toHaveLength(0);
		await openImage();
		expect(await key('Escape')).toBe(true);
		expect(lightbox()).toHaveLength(0);
		expect(mode()).toBe('off');
	});

	it('takes the keyboard from an open reply, so Escape closes only the picture', async () => {
		await render();
		await receive({ text: 'look', images: [image('img-1')] });
		await openReply();
		await advance(100);
		let focused = 0;
		node.focus = () => {
			focused += 1;
		};
		await openImage();
		expect(focused).toBe(1);
		expect(lightbox()[0]!.props.tabIndex).toBe(-1);
		expect(capturedTypes.has('keydown')).toBe(true);
		expect(await key('Escape')).toBe(true);
		expect(lightbox()).toHaveLength(0);
		expect(replyIsOpen()).toBe(true);
		await advance(100);
		expect(focused).toBe(2);
	});

	it('closes the lightbox when another window takes the focus', async () => {
		await render();
		await receive({ images: [image('img-1')] });
		await openImage();
		await fireWindow('blur');
		expect(lightbox()).toHaveLength(0);
	});

	it('uses the loaded picture, an animated GIF included, and marks one that failed', async () => {
		electron.api.fetchFullImage = (_code, r2Key) =>
			r2Key === 'gif'
				? Promise.resolve({ ok: true, data: 'GIF_FULL', mime: 'image/gif' })
				: Promise.reject(new Error('network down'));
		await render();
		await receive({ images: [image('gif', { mime: 'image/gif' }), image('broken')] });
		const thumbs = all('.image-preview-thumb');
		expect(thumbs[0]!.props.src).toBe('data:image/gif;base64,GIF_FULL');
		expect(thumbs[1]!.props.src).toBe('data:image/avif;base64,THUMB_broken');
		expect(all('@Full size not available')).toHaveLength(1);

		await openImage(0);
		expect(lightbox()[0]!.findByType('img').props.src).toBe('data:image/gif;base64,GIF_FULL');
		await click(lightbox()[0]!);
		await openImage(1);
		expect(all('#image-preview-fail')).toHaveLength(1);
	});

	it('tries a failed download again when the picture is opened', async () => {
		await render();
		await receive({ images: [image('late')] });
		electron.api.fetchFullImage = () => Promise.resolve({ ok: true, data: 'NOW_THERE', mime: 'image/avif' });
		await openImage();
		expect(lightbox()[0]!.findByType('img').props.src).toBe('data:image/avif;base64,NOW_THERE');
	});

	it('treats an untrusted MIME type as AVIF', async () => {
		electron.api.fetchFullImage = () => Promise.resolve({ ok: true, data: 'UNTRUSTED', mime: 'image/svg+xml' });
		await render();
		await receive({ images: [image('svg', { mime: 'image/svg+xml' })] });
		await openImage();
		expect(lightbox()[0]!.findByType('img').props.src).toBe('data:image/avif;base64,UNTRUSTED');
	});

	it('loads each picture once, own messages included', async () => {
		let fetches = 0;
		electron.api.fetchFullImage = () => {
			fetches += 1;
			return Promise.resolve({ ok: true, data: 'OWN', mime: 'image/avif' });
		};
		await render();
		await receive({ isOwn: true, silent: false, images: [image('own')] });
		await receive({ text: 'later' });
		expect(fetches).toBe(1);
	});

	it('forgets pictures with their message and closes the lightbox', async () => {
		electron.api.fetchFullImage = () => Promise.resolve({ ok: true, data: 'FULL', mime: 'image/avif' });
		await render();
		await receive({
			images: [image('expire')],
			receivedAt: new Date(Date.now() - NOTCH_HISTORY_MS + 300).toISOString(),
		});
		await openImage();
		expect(fullImageCacheHas('expire')).toBe(true);
		expect(lightbox()).toHaveLength(1);
		await receive({ text: 'keep message' });
		await advance(1_000);
		expect(lightbox()).toHaveLength(0);
		expect(fullImageCacheHas('expire')).toBe(false);
	});

	describe('copying', () => {
		let decoded: string[];

		beforeEach(() => {
			decoded = [];
			g.Image = class {
				naturalWidth = 10;
				naturalHeight = 10;
				onload: (() => void) | null = null;
				set src(value: string) {
					decoded.push(value);
					queueMicrotask(() => this.onload?.());
				}
			};
			g.document = {
				createElement: () => ({
					getContext: () => ({ drawImage: () => {} }),
					toBlob: (cb: (b: Blob) => void) => cb(new Blob(['png'])),
				}),
			};
			electron.api.fetchFullImage = (_code, r2Key) =>
				Promise.resolve({ ok: true, data: `FULL_${r2Key}`, mime: 'image/avif' });
		});

		it('L4: "C" copies the picture under the pointer, the button its own picture', async () => {
			await render();
			await receive({ images: [image('one'), image('two')] });
			await hover();
			await move('two');
			await run(() => electron.push.copyHovered!());
			expect(decoded).toEqual(['data:image/avif;base64,FULL_two']);

			await click(one('#image-thumb-copy-one'));
			expect(decoded.at(-1)).toBe('data:image/avif;base64,FULL_one');
			expect(electron.calls.copiedPng).toHaveLength(2);
			expect(one('#image-thumb-copy-one').props['aria-label']).toBe('Copied');
			expect(electron.calls.copiedText).toEqual([]);
		});

		it('offers no text copy for a picture without caption; "C" takes the picture', async () => {
			await render();
			await receive({ text: '', images: [image('one')] });
			await hover();
			expect(all('@Copy message')).toHaveLength(0);
			await run(() => electron.push.copyHovered!());
			expect(electron.calls.copiedPng).toHaveLength(1);
		});

		it('"C" in the lightbox copies the picture, Ctrl+C and friends do not', async () => {
			await render();
			await receive({ images: [image('one')] });
			await openImage();
			for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) await key('c', { [modifier]: true });
			expect(electron.calls.copiedPng).toHaveLength(0);
			await key('C');
			expect(electron.calls.copiedPng).toHaveLength(1);
			expect(all('#image-preview-copied')).toHaveLength(1);
		});
	});
});

describe('NotchWidget own private messages (#123)', () => {
	const own = (overrides: Partial<NotchMessage> = {}): Partial<NotchMessage> => ({
		text: 'my private note',
		sender: 'Rodgi',
		senderMemberId: 'me',
		recipientMemberId: 'bob',
		isDirect: true,
		isOwn: true,
		...overrides,
	});

	beforeEach(async () => {
		const joinedAt = '2026-01-01T00:00:00.000Z';
		electron.api.getState = () =>
			Promise.resolve({
				identity: { memberId: 'me', displayName: 'Rodgi', presenceStatus: 'online', effectiveStatus: 'online' },
				circles: [
					{
						code: 'test-circle',
						groupId: 'g',
						isConnected: true,
						relayUrl: '',
						members: [
							{ memberId: 'me', displayName: 'Rodgi', joinedAt },
							{ memberId: 'bob', displayName: 'Bob', joinedAt },
						],
					},
				],
			});
		await render();
		await receive({ sender: 'Bob', senderMemberId: 'bob', text: 'incoming' });
	});

	it('shows an own private message as "Me → Bob" with the lock', async () => {
		await receive(own());
		const shown = entry('my private note');
		expect(textOf(one('.sender', shown))).toBe('Me → Bob');
		expect(all('@Private', shown)).toHaveLength(1);
	});

	it('answers go to Bob, never to ourselves', async () => {
		await receive(own());
		await openReply(entry('my private note'));
		expect(input().props.placeholder).toBe('Private to Bob…');
		await type('hi bob');
		await send();
		expect(electron.calls.sent).toEqual([['test-circle', 'hi bob', 'bob']]);
		expect(textOf(one('#sent-confirmation-'))).toBe('Sent to Bob');
	});

	it('an own message to everyone cannot be answered privately', async () => {
		await receive(own({ text: 'hi all', isDirect: false, recipientMemberId: undefined, silent: true }));
		await hover();
		await openReply(entry('hi all'));
		expect(one('.channel-toggle').props.disabled).toBe(true);
	});

	for (const isDirect of [true, false]) {
		it(`shows a ${isDirect ? 'private' : 'public'} reply once when the silent echo comes back (D2)`, async () => {
			electron.api.sendChat = async (_code, text, to) => {
				electron.push.message!(message(own({ text, isDirect, recipientMemberId: to, silent: true })) as never);
				return { ok: true };
			};
			await openReply();
			if (isDirect) await run(() => one('.channel-toggle').props.onClick());
			await type('my answer');
			await send();
			await hover();
			expect(all('#history-entry-').filter((n) => textOf(n).includes('my answer'))).toHaveLength(1);
			expect(all('#sent-confirmation-')).toHaveLength(1);
		});
	}
});
