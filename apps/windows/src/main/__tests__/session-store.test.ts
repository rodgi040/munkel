import { describe, expect, it, afterEach, spyOn } from 'bun:test';
import { AppState, validateRelayUrl } from '../session-store';
import type { IdentityStore, PersistedState } from '../identity-store';
import { deriveGroupKeys, normalizeCircleCode, sealRaw } from '../../core';
import type { GroupSession } from '../group-session';
import { FakeTimers } from '../../test-support/fake-timers';

/**
 * Minimal in-memory stand-in for `IdentityStore`, so these tests exercise
 * `AppState`'s dev-echo-broadcasts logic (Plan 13 item 6) without touching
 * disk or a real relay connection — `joinCircle`/GroupSession wiring is
 * covered separately by group-session.test.ts's echo tests, which construct
 * a `GroupSession` directly with a `shouldEchoBroadcasts` stub.
 */
function stubIdentityStore(overrides?: Partial<PersistedState>): {
	store: IdentityStore;
	patches: Array<Partial<PersistedState>>;
} {
	const patches: Array<Partial<PersistedState>> = [];
	const state: PersistedState = {
		version: 4,
		memberId: 'stub-member',
		displayName: 'Stub User',
		presenceStatus: 'online',
		circles: [],
		localSalt: '00112233445566778899aabbccddeeff',
		launchAtLogin: false,
		autoUpdateCheck: true,
		paletteHotkey: 'Ctrl+Shift+M',
		allowInScreenshots: false,
		showOwnNotchMessages: true,
		preferredDisplayId: null,
		lastPaletteChannel: null,
		lastPaletteMember: null,
		...overrides,
	};
	return {
		patches,
		store: {
			load: () => state,
			save: () => {},
			patch: (fields: Partial<PersistedState>) => {
				patches.push(fields);
				Object.assign(state, fields);
			},
			addCircle: () => {},
			removeCircle: () => {},
		} as unknown as IdentityStore,
	};
}

function noop() {}

describe('AppState.getDevEchoBroadcasts', () => {
	it('always returns false (stubbed in M2)', () => {
		const { store } = stubIdentityStore();
		const appState = new AppState(store, noop, noop, undefined, { isDev: true });
		appState.setDevEchoBroadcasts(true);
		expect(appState.getDevEchoBroadcasts()).toBe(false);
	});
});

describe('AppState.showOwnNotchMessages', () => {
	it('defaults to true and reads persisted showOwnNotchMessages regardless of isDev', () => {
		expect(new AppState(stubIdentityStore().store, noop, noop).getShowOwnNotchMessages()).toBe(true);
		expect(
			new AppState(stubIdentityStore({ showOwnNotchMessages: false }).store, noop, noop, undefined, {
				isDev: false,
			}).getShowOwnNotchMessages(),
		).toBe(false);
		expect(
			new AppState(stubIdentityStore({ showOwnNotchMessages: false }).store, noop, noop, undefined, {
				isDev: true,
			}).getShowOwnNotchMessages(),
		).toBe(false);
	});

	it('persists via identityStore.patch and coerces non-boolean values', () => {
		const { store, patches } = stubIdentityStore({ showOwnNotchMessages: true });
		const appState = new AppState(store, noop, noop);

		appState.setShowOwnNotchMessages(false);
		expect(appState.getShowOwnNotchMessages()).toBe(false);
		expect(patches).toEqual([{ showOwnNotchMessages: false }]);

		appState.setShowOwnNotchMessages('yes' as unknown as boolean);
		expect(appState.getShowOwnNotchMessages()).toBe(true);
		expect(patches).toEqual([{ showOwnNotchMessages: false }, { showOwnNotchMessages: true }]);
	});
});

describe('AppState.loadFullImage (Plan 14 task 2)', () => {
	const originalFetch = globalThis.fetch;
	let joinedCode: string | null = null;
	let appStateToClean: AppState | null = null;

	afterEach(async () => {
		globalThis.fetch = originalFetch;
		if (joinedCode && appStateToClean) {
			await appStateToClean.leaveCircle(joinedCode);
		}
		joinedCode = null;
		appStateToClean = null;
	});

	it('returns null when no session is joined for the (normalized) code', async () => {
		const { store } = stubIdentityStore();
		const appState = new AppState(store, noop, noop);

		expect(await appState.loadFullImage('  Some-Circle\n', 'any-key')).toBeNull();
	});

	it('delegates to the joined session and returns the decrypted bytes on success', async () => {
		const { store } = stubIdentityStore();
		const appState = new AppState(store, noop, noop);
		const code = 'preview-delegate-happy';
		joinedCode = code;
		appStateToClean = appState;

		await appState.joinCircle(code, 'wss://relay.invalid/ws');

		const { messageKey } = await deriveGroupKeys(code);
		const plaintext = new Uint8Array([10, 20, 30]);
		const sealed = await sealRaw(plaintext, messageKey);
		globalThis.fetch = (async () => new Response(sealed, { status: 200 })) as typeof fetch;

		const result = await appState.loadFullImage(code, 'r2-key-1-valid-16');

		expect(result).toEqual(plaintext);
	});

	it('normalizes the code before looking the session up (case/whitespace-insensitive)', async () => {
		const { store } = stubIdentityStore();
		const appState = new AppState(store, noop, noop);
		const code = 'preview-delegate-normalize';
		joinedCode = code;
		appStateToClean = appState;

		await appState.joinCircle(code, 'wss://relay.invalid/ws');

		const { messageKey } = await deriveGroupKeys(code);
		const plaintext = new Uint8Array([1]);
		const sealed = await sealRaw(plaintext, messageKey);
		globalThis.fetch = (async () => new Response(sealed, { status: 200 })) as typeof fetch;

		const result = await appState.loadFullImage(`  ${code.toUpperCase()}\n`, 'r2-key-1-valid-16');

		expect(result).toEqual(plaintext);
	});

	it('returns null once the circle has been left, instead of resurrecting a stale session', async () => {
		const { store } = stubIdentityStore();
		const appState = new AppState(store, noop, noop);
		const code = 'preview-delegate-left';

		await appState.joinCircle(code, 'wss://relay.invalid/ws');
		await appState.leaveCircle(code);

		expect(await appState.loadFullImage(code, 'any-key')).toBeNull();
	});
});

describe('validateRelayUrl', () => {
	it('allows wss:// in both packaged and dev builds', () => {
		expect(validateRelayUrl('wss://relay.munkel.app/ws', false)).toBe('wss://relay.munkel.app/ws');
		expect(validateRelayUrl('wss://relay.munkel.app/ws', true)).toBe('wss://relay.munkel.app/ws');
	});

	it('allows ws:// only on loopback hosts when isDev is true', () => {
		expect(validateRelayUrl('ws://127.0.0.1:8787', true)).toBe('ws://127.0.0.1:8787');
		expect(validateRelayUrl('ws://localhost:8787/ws', true)).toBe('ws://localhost:8787/ws');
		expect(validateRelayUrl('ws://[::1]:8787/ws', true)).toBe('ws://[::1]:8787/ws');
		expect(() => validateRelayUrl('ws://127.0.0.1:8787', false)).toThrow(/wss:\/\//);
		expect(() => validateRelayUrl('ws://relay.example.com/ws', true)).toThrow(/wss:\/\//);
	});

	it('rejects credentials, query strings, hashes, http/https, and invalid URLs', () => {
		expect(() => validateRelayUrl('wss://user:pass@relay.munkel.app', false)).toThrow(/credentials/);
		expect(() => validateRelayUrl('wss://relay.munkel.app/?a=1', false)).toThrow(/query or hash/);
		expect(() => validateRelayUrl('wss://relay.munkel.app/#x', false)).toThrow(/query or hash/);
		expect(() => validateRelayUrl('https://relay.munkel.app', false)).toThrow(/wss:\/\//);
		expect(() => validateRelayUrl('http://127.0.0.1:8787', true)).toThrow(/wss:\/\//);
		expect(() => validateRelayUrl('not-a-url', true)).toThrow(/Invalid relay URL/);
	});
});

describe('AppState.restoreCircles localhost repair', () => {
	let appState: AppState | null = null;

	afterEach(async () => {
		if (appState) {
			for (const circle of appState.getState().circles) {
				await appState.leaveCircle(circle.code);
			}
		}
		appState = null;
	});

	it('repairs persisted localhost relay URLs to DEFAULT_RELAY_URL before validation in packaged mode', async () => {
		const createdUrls: string[] = [];
		const { store } = stubIdentityStore({
			circles: [
				{ code: 'repair-before-validate', relayUrl: 'ws://127.0.0.1:8787/ws', joinedAt: '2026-01-01T00:00:00.000Z' },
			],
		});
		appState = new AppState(store, noop, noop, undefined, {
			isDev: false,
			createSession: async (code, relayUrl) => {
				createdUrls.push(relayUrl);
				return {
					code: normalizeCircleCode(code),
					connect: noop,
					disconnect: noop,
					toState: () => ({
						code: normalizeCircleCode(code),
						groupId: 'g-1',
						isConnected: false,
						members: [],
						relayUrl,
					}),
				} as unknown as GroupSession;
			},
		});

		await appState.restoreCircles();

		expect(createdUrls).toHaveLength(1);
		expect(createdUrls[0].startsWith('wss://')).toBe(true);
	});

	it('does not rewrite non-loopback hostnames containing localhost such as wss://localhost.example.com', async () => {
		const createdUrls: string[] = [];
		const { store } = stubIdentityStore({
			circles: [
				{ code: 'non-loopback-host', relayUrl: 'wss://localhost.example.com/ws', joinedAt: '2026-01-01T00:00:00.000Z' },
			],
		});
		appState = new AppState(store, noop, noop, undefined, {
			isDev: false,
			createSession: async (code, relayUrl) => {
				createdUrls.push(relayUrl);
				return {
					code: normalizeCircleCode(code),
					connect: noop,
					disconnect: noop,
					toState: () => ({
						code: normalizeCircleCode(code),
						groupId: 'g-1',
						isConnected: false,
						members: [],
						relayUrl,
					}),
				} as unknown as GroupSession;
			},
		});

		await appState.restoreCircles();

		expect(createdUrls).toEqual(['wss://localhost.example.com/ws']);
	});
});

describe('AppState M2 hardening (setRelayUrl rollback, updateIdentity rollback, dispose)', () => {
	let appState: AppState | null = null;
	let timers: FakeTimers | null = null;
	let setTimeoutSpy: ReturnType<typeof spyOn> | null = null;

	afterEach(() => {
		setTimeoutSpy?.mockRestore();
		setTimeoutSpy = null;
		timers?.restore();
		timers = null;
		appState?.dispose();
		appState = null;
	});

	it('setRelayUrl creates new session inside withCircleLock without deadlock and rolls back on addCircle failure', async () => {
		const events: string[] = [];
		const { store } = stubIdentityStore();
		let failAdd = false;
		let sessionIndex = 0;
		(store as unknown as { addCircle: (code: string, url: string) => void }).addCircle = (code, url) => {
			if (failAdd) throw new Error('disk write failed');
			events.push(`addCircle:${code}:${url}`);
		};

		appState = new AppState(store, noop, noop, undefined, {
			createSession: async (code, relayUrl) => {
				const id = ++sessionIndex;
				return {
					code: normalizeCircleCode(code),
					connect: () => events.push(`connect:${id}:${relayUrl}`),
					disconnect: () => events.push(`disconnect:${id}`),
					toState: () => ({
						code: normalizeCircleCode(code),
						groupId: 'g-1',
						isConnected: false,
						members: [],
						relayUrl,
					}),
				} as unknown as GroupSession;
			},
		});

		await appState.setRelayUrl('rollback-circle', 'wss://relay.one/ws');
		expect(appState.getState().circles[0]?.relayUrl).toBe('wss://relay.one/ws');

		failAdd = true;
		await expect(appState.setRelayUrl('rollback-circle', 'wss://relay.two/ws')).rejects.toThrow('disk write failed');
		expect(appState.getState().circles[0]?.relayUrl).toBe('wss://relay.one/ws');
		expect(events).toContain('disconnect:2');
		expect(events).not.toContain('disconnect:1');
	});

	it('updateIdentity persists before mutating in-memory identity and skips scheduling after dispose', () => {
		const { store } = stubIdentityStore();
		let failPatch = true;
		const originalPatch = store.patch.bind(store);
		(store as unknown as { patch: (fields: Partial<PersistedState>) => void }).patch = (fields) => {
			if (failPatch) throw new Error('patch failed');
			originalPatch(fields);
		};

		let profileBroadcasts = 0;
		appState = new AppState(store, noop, noop, undefined, {
			createSession: async (code, relayUrl) =>
				({
					code: normalizeCircleCode(code),
					connect: noop,
					disconnect: noop,
					updateIdentity: noop,
					sendProfile: async () => {
						profileBroadcasts += 1;
						return { ok: true };
					},
					toState: () => ({
						code: normalizeCircleCode(code),
						groupId: 'g-1',
						isConnected: true,
						members: [],
						relayUrl,
					}),
				}) as unknown as GroupSession,
		});

		expect(() => appState!.updateIdentity({ displayName: 'New Name' })).toThrow('patch failed');
		expect(appState.getIdentity().displayName).toBe('Stub User');

		timers = new FakeTimers();
		timers.install();
		setTimeoutSpy = spyOn(globalThis, 'setTimeout');

		failPatch = false;
		appState.updateIdentity({ displayName: 'Before Dispose' });
		expect(setTimeoutSpy).toHaveBeenCalledTimes(1);

		appState.dispose();
		setTimeoutSpy.mockClear();

		appState.updateIdentity({ displayName: 'After Dispose' });
		expect(setTimeoutSpy).not.toHaveBeenCalled();
		timers.advance(5000);
		expect(profileBroadcasts).toBe(0);
	});

	it('joinCircle rolls back session and leaves circles empty when addCircle throws, allowing retry', async () => {
		const events: string[] = [];
		const { store } = stubIdentityStore();
		let failAdd = true;
		let sessionIndex = 0;
		(store as unknown as { addCircle: (code: string, url: string) => void }).addCircle = (code, url) => {
			if (failAdd) throw new Error('persist addCircle failed');
			events.push(`addCircle:${code}:${url}`);
		};

		appState = new AppState(store, noop, noop, undefined, {
			createSession: async (code, relayUrl) => {
				const id = ++sessionIndex;
				return {
					code: normalizeCircleCode(code),
					connect: () => events.push(`connect:${id}`),
					disconnect: () => events.push(`disconnect:${id}`),
					toState: () => ({
						code: normalizeCircleCode(code),
						groupId: 'g-1',
						isConnected: false,
						members: [],
						relayUrl,
					}),
				} as unknown as GroupSession;
			},
		});

		await expect(appState.joinCircle('ghost-check', 'wss://relay.one/ws')).rejects.toThrow('persist addCircle failed');
		expect(events).toContain('disconnect:1');
		expect(events).not.toContain('connect:1');
		expect(appState.getState().circles).toEqual([]);

		failAdd = false;
		await appState.joinCircle('ghost-check', 'wss://relay.one/ws');
		expect(appState.getState().circles).toHaveLength(1);
		expect(events).toContain('addCircle:ghost-check:wss://relay.one/ws');
		expect(events).toContain('connect:2');
	});

	it('dispose disconnects all sessions and clears state', async () => {
		const disconnected: string[] = [];
		const { store } = stubIdentityStore();
		appState = new AppState(store, noop, noop, undefined, {
			createSession: async (code, relayUrl) =>
				({
					code: normalizeCircleCode(code),
					connect: noop,
					disconnect: () => disconnected.push(normalizeCircleCode(code)),
					toState: () => ({
						code: normalizeCircleCode(code),
						groupId: 'g-1',
						isConnected: true,
						members: [],
						relayUrl,
					}),
				}) as unknown as GroupSession,
		});

		await appState.joinCircle('dispose-one', 'wss://relay.invalid/ws');
		await appState.joinCircle('dispose-two', 'wss://relay.invalid/ws');
		expect(appState.getState().circles).toHaveLength(2);

		appState.dispose();
		expect(disconnected).toEqual(['dispose-one', 'dispose-two']);
		expect(appState.getState().circles).toEqual([]);
	});
});
