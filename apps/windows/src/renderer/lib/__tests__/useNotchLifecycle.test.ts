import { describe, expect, it, beforeEach, afterEach, spyOn } from 'bun:test';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { useNotchLifecycle, type UseNotchLifecycleReturn } from '../useNotchLifecycle';
import type { NotchMessage } from '../../../shared/types';
import { FakeTimers } from '../../../test-support/fake-timers';
import { NOTCH_AFTER_READ_MS, NOTCH_HISTORY_MS, notchDisplayMs } from '../notch-phase';

function createElectronApi() {
	const push: Record<'hide' | 'reopen' | 'pointerLeft', () => void> = {
		hide: () => {},
		reopen: () => {},
		pointerLeft: () => {},
	};
	const subscribe = (name: keyof typeof push) => (cb: () => void) => {
		push[name] = cb;
		return () => {};
	};
	return {
		push,
		notchSetInteractive: (_interactive: boolean) => Promise.resolve(),
		notchEmpty: (_receivedCount: number) => Promise.resolve(),
		onNotchHide: subscribe('hide'),
		onNotchReopen: subscribe('reopen'),
		onNotchPointerLeft: subscribe('pointerLeft'),
	};
}

const activeUnmounts = new Set<() => void>();

function renderHook<T>(useHook: () => T) {
	const result = { current: null as T };
	function TestComponent() {
		result.current = useHook();
		return null;
	}
	const root = create(React.createElement(TestComponent));
	const unmount = () => {
		activeUnmounts.delete(unmount);
		root.unmount();
	};
	activeUnmounts.add(unmount);
	return { result, unmount };
}

function renderHookStrict<T>(useHook: () => T) {
	const result = { current: null as T };
	function TestComponent() {
		result.current = useHook();
		return null;
	}
	const root = create(React.createElement(React.StrictMode, null, React.createElement(TestComponent)));
	const unmount = () => {
		activeUnmounts.delete(unmount);
		root.unmount();
	};
	activeUnmounts.add(unmount);
	return { result, unmount };
}

function iso(ms: number): string {
	return new Date(ms).toISOString();
}

function makeMessage(overrides: Partial<NotchMessage> = {}): NotchMessage {
	return {
		sender: 'Alice',
		text: 'Hello',
		isDirect: false,
		group: 'test-circle',
		groupColor: '#3b82f6',
		receivedAt: new Date(Date.now()).toISOString(),
		...overrides,
	};
}

/** Display time of the short default message "Hello". */
const SHOWN_MS = notchDisplayMs({ text: 'Hello' });

describe('useNotchLifecycle', () => {
	let timers: FakeTimers;
	let electronApi: ReturnType<typeof createElectronApi>;

	beforeEach(() => {
		timers = new FakeTimers();
		timers.install();
		electronApi = createElectronApi();
		(globalThis as any).window = { electronAPI: electronApi };
	});

	afterEach(async () => {
		for (const unmount of [...activeUnmounts]) {
			await act(async () => {
				unmount();
			});
		}
		activeUnmounts.clear();
		timers.restore();
		delete (globalThis as any).window;
	});

	type Hook = { current: UseNotchLifecycleReturn };

	async function receive(hook: Hook, overrides: Partial<NotchMessage> = {}) {
		await act(async () => {
			hook.current.onNotchMessage(makeMessage(overrides));
		});
	}

	async function advance(ms: number) {
		await act(async () => {
			timers.advance(ms);
		});
	}

	async function run(step: () => void) {
		await act(async () => {
			step();
		});
	}

	it('happy path: message arrives → full → rest → prune → notchEmpty', async () => {
		const emptySpy = spyOn(electronApi, 'notchEmpty');
		const { result } = renderHook(useNotchLifecycle);
		expect(result.current.history).toHaveLength(0);
		expect(result.current.phase).toBe('rest');
		expect(result.current.ui).toBe('collapsed');
		await advance(1_000);
		emptySpy.mockClear();

		await receive(result);
		expect(result.current.phase).toBe('full');
		expect(result.current.newest?.text).toBe('Hello');

		await advance(SHOWN_MS);
		expect(result.current.phase).toBe('rest');
		expect(result.current.history).toHaveLength(1);

		await advance(NOTCH_HISTORY_MS - SHOWN_MS);
		expect(result.current.history).toHaveLength(0);
		expect(result.current.newest).toBeNull();

		await advance(350);
		expect(emptySpy).toHaveBeenCalledTimes(1);
	});

	it('reports how many messages it has seen with "empty", so the main process can spot a late one', async () => {
		const emptySpy = spyOn(electronApi, 'notchEmpty');
		const { result } = renderHook(useNotchLifecycle);
		await receive(result);
		await receive(result, { isOwn: true, silent: true });
		await advance(NOTCH_HISTORY_MS);
		await advance(350);
		expect(emptySpy).toHaveBeenLastCalledWith(2);
	});

	describe('display time', () => {
		it('follows the text length like the macOS app: 4 to 8 seconds, 6 for images', () => {
			expect(notchDisplayMs({ text: 'short' })).toBe(4_000);
			expect(notchDisplayMs({ text: 'x'.repeat(75) })).toBe(6_000);
			expect(notchDisplayMs({ text: 'x'.repeat(2_000) })).toBe(8_000);
			expect(notchDisplayMs({ text: '', images: [{ id: 'i', thumb: '', width: 1, height: 1 }] })).toBe(6_000);
		});

		it('keeps a long message on screen longer than a short one', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result, { text: 'x'.repeat(2_000) });
			await advance(7_900);
			expect(result.current.phase).toBe('full');
			await advance(100);
			expect(result.current.phase).toBe('rest');
		});

		it('a second message gets its own full display time', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result, { text: 'first' });
			await advance(3_000);
			await receive(result, { text: 'second' });
			await advance(3_000);
			expect(result.current.phase).toBe('full');
			await advance(1_000);
			expect(result.current.phase).toBe('rest');
		});
	});

	describe('hover', () => {
		it('opens the history, from the tab and from a card that is still showing', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			expect(result.current.ui).toBe('open');

			await run(() => result.current.pointerLeft());
			await advance(NOTCH_AFTER_READ_MS);
			expect(result.current.ui).toBe('collapsed');
			await run(() => result.current.pointerEntered());
			expect(result.current.ui).toBe('open');
		});

		it('holds the card open for as long as the pointer stays', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			await advance(30_000);
			expect(result.current.ui).toBe('open');
		});

		it('collapses one second after the pointer has left, and not if it comes back', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			await run(() => result.current.pointerLeft());
			await advance(NOTCH_AFTER_READ_MS - 1);
			expect(result.current.ui).toBe('open');

			await run(() => result.current.pointerEntered());
			await advance(5_000);
			expect(result.current.ui).toBe('open');

			await run(() => result.current.pointerLeft());
			await advance(NOTCH_AFTER_READ_MS);
			expect(result.current.ui).toBe('collapsed');
			expect(result.current.phase).toBe('rest');
		});

		it('a new message joins the open view instead of closing it', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result, { text: 'first' });
			await run(() => result.current.pointerEntered());
			await receive(result, { text: 'second' });
			expect(result.current.ui).toBe('open');
			expect(result.current.featured?.text).toBe('second');
			await advance(20_000);
			expect(result.current.ui).toBe('open');
		});

		it('takes mouse input only while the pointer is on the shape', async () => {
			const interactive = spyOn(electronApi, 'notchSetInteractive');
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			expect(interactive).not.toHaveBeenCalledWith(true);

			await run(() => result.current.pointerEntered());
			expect(interactive).toHaveBeenLastCalledWith(true);
			await run(() => result.current.openReply(result.current.newest!));
			await run(() => result.current.pointerLeft());
			expect(interactive).toHaveBeenLastCalledWith(false);
			expect(result.current.replyOpen).toBe(true);
		});

		it('closes when the main process finds the pointer gone without a mouse-leave', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			await run(() => electronApi.push.pointerLeft());
			await advance(NOTCH_AFTER_READ_MS);
			expect(result.current.ui).toBe('collapsed');
		});

		it('forgets the pointer when the history runs empty, so the next card is not held open', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			await advance(NOTCH_HISTORY_MS);
			expect(result.current.history).toHaveLength(0);
			expect(result.current.ui).toBe('collapsed');

			await receive(result, { text: 'next' });
			await advance(SHOWN_MS);
			expect(result.current.phase).toBe('rest');
		});

		it('stays open behind the lightbox and closes after it', async () => {
			let held = false;
			const { result } = renderHook(() => {
				const [, rerender] = React.useState(0);
				return { hook: useNotchLifecycle({ held }), rerender };
			});
			await run(() => result.current.hook.onNotchMessage(makeMessage()));
			await run(() => result.current.hook.pointerEntered());
			held = true;
			await run(() => result.current.rerender(1));
			await run(() => result.current.hook.pointerLeft());
			await advance(10_000);
			expect(result.current.hook.ui).toBe('open');

			held = false;
			await run(() => result.current.rerender(2));
			await advance(NOTCH_AFTER_READ_MS);
			expect(result.current.hook.ui).toBe('collapsed');
		});
	});

	describe('reply', () => {
		it('closing the reply collapses the card once the pointer is gone', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			await run(() => result.current.openReply(result.current.newest!));
			await run(() => result.current.pointerLeft());
			await advance(20_000);
			expect(result.current.ui).toBe('open');

			await run(() => result.current.closeReply());
			await advance(NOTCH_AFTER_READ_MS);
			expect(result.current.replyOpen).toBe(false);
			expect(result.current.ui).toBe('collapsed');
		});

		it('keeps the answered message past 60 seconds and drops it after the reply', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result, { text: 'answer me' });
			await run(() => result.current.openReply(result.current.newest!));
			await advance(NOTCH_HISTORY_MS + 30_000);
			expect(result.current.history.map((entry) => entry.text)).toEqual(['answer me']);
			expect(result.current.replyOpen).toBe(true);

			await run(() => result.current.closeReply());
			await advance(1_000);
			expect(result.current.history).toHaveLength(0);
		});

		it('keeps the answered message on top while others arrive', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result, { text: 'answer me' });
			await run(() => result.current.openReply(result.current.newest!));
			await receive(result, { text: 'later' });
			expect(result.current.featured?.text).toBe('answer me');
			await run(() => result.current.closeReply());
			expect(result.current.featured?.text).toBe('later');
		});

		it('an incoming message keeps the reply open on its target', async () => {
			const { result } = renderHook(useNotchLifecycle);

			await act(async () => {
				result.current.onNotchMessage(makeMessage({ text: 'target', senderMemberId: 'them' }));
			});
			await act(async () => {
				result.current.openReply(result.current.newest!);
			});
			const targetId = result.current.replyingTo;

			await act(async () => {
				result.current.onNotchMessage(makeMessage({ text: 'incoming', senderMemberId: 'them' }));
			});

			expect(result.current.replyOpen).toBe(true);
			expect(result.current.replyingTo).toBe(targetId);
		});
	});

	it('external reopen opens the history for one display time', async () => {
		const { result } = renderHook(useNotchLifecycle);
		await receive(result);
		await advance(SHOWN_MS);
		await run(() => electronApi.push.reopen());
		expect(result.current.ui).toBe('open');
		await advance(SHOWN_MS);
		expect(result.current.ui).toBe('collapsed');
	});

	it('external hide collapses the card and closes the reply', async () => {
		let hidden = 0;
		const onNotchHide = () => {
			hidden += 1;
		};
		const { result } = renderHook(() => useNotchLifecycle({ onNotchHide }));
		await receive(result);
		await run(() => result.current.openReply(result.current.newest!));
		await run(() => electronApi.push.hide());
		expect(result.current.ui).toBe('collapsed');
		expect(result.current.phase).toBe('rest');
		expect(result.current.replyOpen).toBe(false);
		expect(hidden).toBe(1);
	});

	it('keeps newest message first when multiple messages arrive', async () => {
		const { result } = renderHook(useNotchLifecycle);

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'first' }));
		});

		await act(async () => {
			timers.advance(2_000);
		});

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'second' }));
		});

		expect(result.current.history.map((e) => e.text)).toEqual(['second', 'first']);
		expect(result.current.newest?.text).toBe('second');
		expect(result.current.phase).toBe('full');
		expect(result.current.ui).toBe('collapsed');
	});

	it('prune removes only entries older than 60 s', async () => {
		const { result } = renderHook(useNotchLifecycle);

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'old' }));
		});

		await act(async () => {
			timers.advance(30_000);
		});

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'new' }));
		});

		await act(async () => {
			timers.advance(31_000);
		});

		expect(result.current.history.map((e) => e.text)).toEqual(['new']);
		expect(result.current.newest?.text).toBe('new');
	});

	it('keeps multiple messages within the 60 s window and prunes the oldest first', async () => {
		const { result } = renderHook(useNotchLifecycle);

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'first' }));
		});
		await act(async () => {
			timers.advance(20_000);
		});
		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'second' }));
		});
		await act(async () => {
			timers.advance(20_000);
		});
		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'third' }));
		});

		expect(result.current.history.map((e) => e.text)).toEqual(['third', 'second', 'first']);

		await act(async () => {
			timers.advance(21_000);
		});
		expect(result.current.history.map((e) => e.text)).toEqual(['third', 'second']);

		await act(async () => {
			timers.advance(20_000);
		});
		expect(result.current.history.map((e) => e.text)).toEqual(['third']);
	});

	it('orders an own DM echo by its sentAt among incoming messages', async () => {
		const { result } = renderHook(useNotchLifecycle);

		await act(async () => {
			timers.advance(30_000);
		});
		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'incoming', senderMemberId: 'them', sentAt: iso(20_000), receivedAt: iso(30_000) }));
			result.current.onNotchMessage(makeMessage({
				text: 'mine', sender: 'Me', senderMemberId: 'me', recipientMemberId: 'them',
				isDirect: true, isOwn: true, sentAt: iso(10_000), receivedAt: iso(30_000),
			}));
		});

		expect(result.current.history.map((e) => e.text)).toEqual(['incoming', 'mine']);
		expect(result.current.newest?.text).toBe('incoming');
	});

	it('appends a silent own DM message as an isOwn history entry without driving newest or phase', async () => {
		const { result } = renderHook(useNotchLifecycle);

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'incoming', senderMemberId: 'them' }));
		});
		const incomingId = result.current.newest?.id;

		await act(async () => {
			result.current.onNotchMessage(
				makeMessage({
					text: 'to them',
					sender: 'Me',
					senderMemberId: 'me',
					recipientMemberId: 'them',
					isDirect: true,
					isOwn: true,
					silent: true,
				}),
			);
		});

		expect(result.current.history[0]?.text).toBe('to them');
		expect(result.current.history[0]?.isOwn).toBe(true);
		expect(result.current.newest?.id).toBe(incomingId);
		expect(result.current.phase).toBe('full');
	});

	it('lets a non-silent own broadcast enter history and drive newest and phase (D2)', async () => {
		const { result } = renderHook(useNotchLifecycle);

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'incoming', senderMemberId: 'them' }));
		});
		const incomingId = result.current.newest?.id;

		await act(async () => {
			timers.advance(100);
			result.current.onNotchMessage(
				makeMessage({
					text: 'my broadcast',
					sender: 'Me',
					senderMemberId: 'me',
					isOwn: true,
					isDirect: false,
					silent: false,
				}),
			);
		});

		expect(result.current.history[0]?.text).toBe('my broadcast');
		expect(result.current.history[0]?.isOwn).toBe(true);
		expect(result.current.newest?.id).not.toBe(incomingId);
		expect(result.current.newest?.text).toBe('my broadcast');
		expect(result.current.phase).toBe('full');
	});

	it('keeps a silent own broadcast in history without driving newest or phase (D2)', async () => {
		const { result } = renderHook(useNotchLifecycle);

		await act(async () => {
			result.current.onNotchMessage(makeMessage({ text: 'incoming', senderMemberId: 'them' }));
		});
		const incomingId = result.current.newest?.id;

		await act(async () => {
			result.current.onNotchMessage(
				makeMessage({
					text: 'cli broadcast',
					sender: 'Me',
					senderMemberId: 'me',
					isOwn: true,
					isDirect: false,
					silent: true,
				}),
			);
		});

		expect(result.current.history[0]?.text).toBe('cli broadcast');
		expect(result.current.newest?.id).toBe(incomingId);
		expect(result.current.phase).toBe('full');
	});

	it('clears timers on unmount', async () => {
		const clearTimeoutSpy = spyOn(globalThis, 'clearTimeout');
		const clearIntervalSpy = spyOn(globalThis, 'clearInterval');
		const { result, unmount } = renderHook(useNotchLifecycle);
		await receive(result);
		const timeoutsBefore = clearTimeoutSpy.mock.calls.length;
		const intervalsBefore = clearIntervalSpy.mock.calls.length;
		await run(unmount);
		expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(timeoutsBefore);
		expect(clearIntervalSpy.mock.calls.length).toBeGreaterThan(intervalsBefore);
	});

	it('cancels the empty signal when a message arrives during the 350ms window', async () => {
		const { result } = renderHook(useNotchLifecycle);
		await receive(result, { text: 'first' });
		await advance(NOTCH_HISTORY_MS);
		expect(result.current.history).toHaveLength(0);
		const emptySpy = spyOn(electronApi, 'notchEmpty');

		await advance(200);
		await receive(result, { text: 'second' });
		await advance(350);
		expect(emptySpy).toHaveBeenCalledTimes(0);
		expect(result.current.history[0]?.text).toBe('second');
	});

	it('a silent message enters history without opening the card', async () => {
		const { result } = renderHook(useNotchLifecycle);
		await receive(result, { silent: true });
		expect(result.current.history).toHaveLength(1);
		expect(result.current.phase).toBe('rest');
		expect(result.current.unread).toBe(true);
	});

	it('StrictMode double-invoke neither duplicates timers nor opens a silent message', async () => {
		const { result } = renderHookStrict(useNotchLifecycle);
		await receive(result, { silent: true });
		expect(result.current.phase).toBe('rest');
		await receive(result, { text: 'strict' });
		expect(result.current.phase).toBe('full');
		await advance(SHOWN_MS);
		expect(result.current.phase).toBe('rest');

		const emptySpy = spyOn(electronApi, 'notchEmpty');
		await advance(NOTCH_HISTORY_MS - SHOWN_MS);
		expect(result.current.history).toHaveLength(0);
		await advance(350);
		expect(emptySpy).toHaveBeenCalledTimes(1);
	});

	it('an older message arriving late neither takes the top spot nor reopens the card', async () => {
		const { result } = renderHook(useNotchLifecycle);
		await advance(20_000);
		await receive(result, { text: 'newer', sentAt: iso(20_000) });
		await advance(SHOWN_MS);
		await receive(result, { text: 'older', sentAt: iso(10_000) });
		expect(result.current.history.map((entry) => entry.text)).toEqual(['newer', 'older']);
		expect(result.current.newest?.text).toBe('newer');
		expect(result.current.phase).toBe('rest');
	});

	it('the entry that moves up after the newest expires stays at rest', async () => {
		const { result } = renderHook(useNotchLifecycle);
		await advance(10_000);
		await receive(result, { text: 'ahead', sentAt: iso(25_000) });
		await advance(20_000);
		await receive(result, { text: 'behind', sentAt: iso(5_000) });
		expect(result.current.newest?.text).toBe('ahead');
		await advance(40_000);
		expect(result.current.newest?.text).toBe('behind');
		expect(result.current.phase).toBe('rest');
	});

	describe('unread dot', () => {
		it('appears once the card has closed without interaction', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			expect(result.current.unread).toBe(false);
			await advance(SHOWN_MS);
			expect(result.current.unread).toBe(true);
		});

		it('never appears after a hover, and disappears with one', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			await run(() => result.current.pointerLeft());
			await advance(NOTCH_AFTER_READ_MS);
			expect(result.current.unread).toBe(false);

			await receive(result, { text: 'second' });
			await advance(SHOWN_MS);
			expect(result.current.unread).toBe(true);
			await run(() => result.current.pointerEntered());
			expect(result.current.unread).toBe(false);
		});

		it('never appears after a reply', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.openReply(result.current.newest!));
			await run(() => result.current.closeReply());
			await advance(SHOWN_MS);
			expect(result.current.unread).toBe(false);
		});

		it('stays away for a message that arrived under the pointer', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result);
			await run(() => result.current.pointerEntered());
			await receive(result, { text: 'seen live' });
			await run(() => result.current.pointerLeft());
			await advance(NOTCH_AFTER_READ_MS);
			expect(result.current.unread).toBe(false);
		});

		it('stays away for our own messages', async () => {
			const { result } = renderHook(useNotchLifecycle);
			await receive(result, { isOwn: true, silent: false });
			await advance(SHOWN_MS);
			expect(result.current.phase).toBe('rest');
			expect(result.current.unread).toBe(false);
		});
	});
});
