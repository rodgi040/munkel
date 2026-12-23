import { describe, expect, it } from 'bun:test';
import type { BrowserWindow } from 'electron';
import { showNotchMessage, type NotchDispatchDeps } from '../notch-dispatch';
import type { NotchMessage } from '../../shared/types';

function makeMessage(overrides: Partial<NotchMessage> = {}): NotchMessage {
	return {
		sender: 'Alice',
		text: 'hello',
		isDirect: false,
		group: 'blue-table-42',
		groupColor: '#3b82f6',
		receivedAt: '2026-01-01T00:00:00.000Z',
		...overrides,
	};
}

function createDispatchHarness(options: { deferReady?: boolean } = {}) {
	const log: string[] = [];
	const sent: NotchMessage[] = [];
	let pendingReady: (() => void) | null = null;
	const deps: NotchDispatchDeps = {
		ensureNotchWindow: () => {
			log.push('ensure');
			return {} as BrowserWindow;
		},
		whenNotchReady: (_win, run) => {
			if (options.deferReady) pendingReady = run;
			else run();
		},
		showNotch: () => {
			log.push('show');
		},
		sendNotchMessage: (_win, message) => {
			log.push('send');
			sent.push(message);
		},
	};
	return { deps, log, sent, flushReady: () => pendingReady?.() };
}

describe('showNotchMessage', () => {
	it('puts silent pre-flagged messages only into the history, without showing the window', () => {
		const h = createDispatchHarness();
		const message = makeMessage({ isOwn: true, silent: true, text: 'own silent' });
		showNotchMessage(message, h.deps);
		expect(h.log).toEqual(['ensure', 'send']);
		expect(h.sent).toEqual([message]);
	});

	it('shows the window for a visible message and marks it silent: false', () => {
		const h = createDispatchHarness();
		const message = makeMessage({ text: 'visible peer' });
		showNotchMessage(message, h.deps);
		expect(h.log).toEqual(['ensure', 'show', 'send']);
		expect(h.sent).toEqual([{ ...message, silent: false }]);
	});

	it('passes opts.silent = true (e.g. DND/away) on in the payload', () => {
		const h = createDispatchHarness();
		const message = makeMessage({ text: 'dnd' });
		showNotchMessage(message, h.deps, { silent: true });
		expect(h.log).toEqual(['ensure', 'show', 'send']);
		expect(h.sent).toEqual([{ ...message, silent: true }]);
	});

	it('neither shows nor sends before the renderer is ready', () => {
		const h = createDispatchHarness({ deferReady: true });
		const message = makeMessage({ text: 'deferred' });
		showNotchMessage(message, h.deps);
		expect(h.log).toEqual(['ensure']);
		h.flushReady();
		expect(h.log).toEqual(['ensure', 'show', 'send']);
		expect(h.sent).toEqual([{ ...message, silent: false }]);
	});
});
