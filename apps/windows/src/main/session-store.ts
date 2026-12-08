import { normalizeCircleCode } from '../core';
import { IdentityStore } from './identity-store';
import { GroupSession, type SendResult } from './group-session';
import type { CircleState, IdentityState, NotchMessage, PresenceStatus, StateUpdate } from '../shared/types';

const DEFAULT_RELAY_URL = process.env.MUNKEL_RELAY_URL ?? 'wss://relay.munkel.app';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function validateRelayUrl(rawUrl: string, isDev: boolean): string {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error('Invalid relay URL');
	}
	if (parsed.username || parsed.password) {
		throw new Error('Relay URL must not include credentials');
	}
	if (parsed.search !== '' || parsed.hash !== '') {
		throw new Error('Relay URL must not include query or hash');
	}
	if (parsed.protocol === 'wss:') {
		return rawUrl;
	}
	if (parsed.protocol === 'ws:' && isDev && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
		return rawUrl;
	}
	throw new Error(
		isDev
			? 'Relay URL must use wss:// (or ws:// on localhost/127.0.0.1/[::1] in dev)'
			: 'Relay URL must use wss://',
	);
}

function isLoopbackRelayUrl(rawUrl: string): boolean {
	try {
		const parsed = new URL(rawUrl);
		return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
	} catch {
		return false;
	}
}

function maskCircleCode(code: string): string {
	return `${code.slice(0, 4)}…`;
}

export type { StateUpdate, CircleState } from '../shared/types';

interface IdentityUpdate {
	displayName: string;
	avatar?: string;
	githubLogin?: string;
}

type SessionFactory = typeof GroupSession.create;

export class AppState {
	private readonly sessions = new Map<string, GroupSession>();
	private readonly joinLocks = new Map<string, Promise<void>>();
	private readonly leftDuringJoin = new Set<string>();
	private readonly createSession: SessionFactory;
	private identity: IdentityState;
	private profileTimer: ReturnType<typeof setTimeout> | null = null;
	// Dev-only "echo my own broadcasts" (Plan 13 item 6). Feature mirrors
	// macOS `AppModel.devEchoBroadcasts`, but Windows persists opt-in
	// (default `false` since state.json v2). `isDev` is folded in once here —
	// not re-checked per send — so a *packaged* build launched against a
	// dev-populated userData/state.json can never echo, even though the
	// persisted field may say `true`.
	private readonly isDev: boolean;
	private devEchoBroadcastsEnabled: boolean;

	constructor(
		private readonly identityStore: IdentityStore,
		private readonly onBroadcast: (update: StateUpdate) => void,
		private readonly onNotch: (message: NotchMessage) => void,
		private readonly onRelayError?: (message: string) => void,
		options?: { isDev?: boolean; createSession?: SessionFactory },
	) {
		this.createSession = options?.createSession ?? GroupSession.create;
		const persisted = identityStore.load();
		const presenceStatus = persisted.presenceStatus ?? 'online';
		this.identity = {
			memberId: persisted.memberId,
			displayName: persisted.displayName,
			avatar: persisted.avatar,
			githubLogin: persisted.githubLogin,
			presenceStatus,
			effectiveStatus: presenceStatus,
		};
		this.isDev = !!options?.isDev;
		this.devEchoBroadcastsEnabled = this.isDev && persisted.devEchoBroadcasts;
	}

	/** Current effective echo-my-broadcasts value — always `false` outside a dev build. */
	getDevEchoBroadcasts(): boolean {
		return this.devEchoBroadcastsEnabled;
	}

	/**
	 * Dev-only setter. Callers (the `set-dev-echo-broadcasts` IPC handler in
	 * main.ts) must gate reachability behind `isDev` themselves — this is a
	 * second, independent guard: even if called while `!this.isDev`, the
	 * effective value folds `this.isDev` back in and stays `false`.
	 */
	setDevEchoBroadcasts(enabled: boolean): void {
		const value = !!enabled;
		this.devEchoBroadcastsEnabled = this.isDev && value;
		this.identityStore.patch({ devEchoBroadcasts: value });
	}

	async joinCircle(code: string, relayUrl?: string): Promise<void> {
		const normalized = normalizeCircleCode(code);

		// Serialize join attempts for the same circle so parallel callers
		// (restoreCircles, setRelayUrl, CLI/Renderer) never create duplicate
		// sessions or race on the identity-store persist step. If a previous
		// attempt failed, wait for it to finish and then try ourselves.
		while (this.joinLocks.has(normalized)) {
			await this.joinLocks.get(normalized);
		}
		if (this.sessions.has(normalized)) {
			return;
		}

		let releaseLock: () => void;
		const lock = new Promise<void>((resolve) => {
			releaseLock = resolve;
		});
		this.joinLocks.set(normalized, lock);

		try {
			if (this.leftDuringJoin.has(normalized)) {
				return;
			}

			const persisted = this.identityStore.load().circles.find((c) => c.code === normalized);
			const url = validateRelayUrl(relayUrl ?? persisted?.relayUrl ?? DEFAULT_RELAY_URL, this.isDev);
			console.error(
				'[session] joinCircle',
				JSON.stringify({
					code: maskCircleCode(normalized),
					relayUrl: url,
					memberId: `${this.identity.memberId.slice(0, 8)}…`,
				}),
			);

			const session = await this.createSession(normalized, url, this.identity.memberId, this.identity, {
				onStateChange: () => this.broadcast(),
				onNotch: (message) => this.onNotch(message),
				onError: (message) => this.onRelayError?.(message),
				getColorIndex: () => {
					// Read at call time so the color follows the live joined
					// order after `leaveCircle` / `setRelayUrl`.
					return this.getState().circles.findIndex((c) => c.code === normalized);
				},
				// Dev-only broadcast echo (Plan 13 item 6) — read at call time (not
				// captured once) so a toggle flip during a live session takes
				// effect on the very next send.
				shouldEchoBroadcasts: () => this.devEchoBroadcastsEnabled,
			});

			if (this.leftDuringJoin.has(normalized)) {
				return;
			}

			this.sessions.set(normalized, session);
			this.identityStore.addCircle(normalized, url);
			session.connect();
			this.broadcast();
		} finally {
			this.joinLocks.delete(normalized);
			releaseLock!();
		}
	}

	async leaveCircle(code: string): Promise<void> {
		const normalized = normalizeCircleCode(code);
		this.leftDuringJoin.add(normalized);

		const existingLock = this.joinLocks.get(normalized);
		if (existingLock) {
			await existingLock;
		}

		const session = this.sessions.get(normalized);
		if (session) {
			session.disconnect();
			this.sessions.delete(normalized);
		}
		this.identityStore.removeCircle(normalized);
		this.leftDuringJoin.delete(normalized);
		this.broadcast();
	}

	async sendChat(code: string, text: string, to?: string): Promise<SendResult> {
		const normalized = normalizeCircleCode(code);
		const session = this.sessions.get(normalized);
		if (!session) {
			return { ok: false, error: 'Circle offline — message not sent.' };
		}
		return session.sendChat(text, to);
	}

	async sendImages(code: string, paths: string[], caption: string, to?: string): Promise<SendResult> {
		const normalized = normalizeCircleCode(code);
		const session = this.sessions.get(normalized);
		if (!session) {
			return { ok: false, error: 'Circle offline — message not sent.' };
		}
		return session.sendImages(paths, caption, to);
	}

	async fetchFullImage(
		code: string,
		r2Key: string,
	): Promise<{ ok: true; data: Uint8Array; mime: string } | { ok: false; error: string }> {
		const normalized = normalizeCircleCode(code);
		const session = this.sessions.get(normalized);
		if (!session) {
			return { ok: false, error: 'Circle offline' };
		}
		const mime = session.findImageMime(r2Key) ?? 'image/avif';
		try {
			const data = await session.fetchFullImage(r2Key);
			return { ok: true, data, mime };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
		}
	}

	/**
	 * Fetch an incoming album image's full resolution for the notch Quick-Look
	 * overlay (Plan 14). Looks the session up by normalized code so a stale
	 * or already-left circle resolves `null` instead of throwing.
	 */
	async loadFullImage(code: string, r2Key: string): Promise<Uint8Array | null> {
		const normalized = normalizeCircleCode(code);
		const session = this.sessions.get(normalized);
		if (!session) return null;
		return session.loadFullImage(r2Key);
	}

	updateIdentity(next: IdentityUpdate): void {
		this.identity = { ...this.identity, ...next };
		this.identityStore.patch(next);
		for (const session of this.sessions.values()) {
			session.updateIdentity(this.identity);
		}
		this.broadcast();
		if (this.profileTimer) clearTimeout(this.profileTimer);
		this.profileTimer = setTimeout(() => {
			this.profileTimer = null;
			void this.broadcastProfiles();
		}, 1000);
	}

	setPresenceStatus(status: PresenceStatus): void {
		if (this.identity.presenceStatus === status) return;
		this.identity = { ...this.identity, presenceStatus: status };
		this.identityStore.patch({ presenceStatus: status });
		this.broadcast();
	}

	setLocalPresenceStatus(status: PresenceStatus): void {
		if (this.identity.effectiveStatus === status) return;
		this.identity = { ...this.identity, effectiveStatus: status };
		this.broadcast();
	}

	broadcastPresenceStatus(status: PresenceStatus): void {
		for (const session of this.sessions.values()) {
			void session.broadcastPresence(status);
		}
	}

	getIdentity(): IdentityState {
		return this.identity;
	}

	flushProfileBroadcast(): void {
		if (this.profileTimer) {
			clearTimeout(this.profileTimer);
			this.profileTimer = null;
		}
		void this.broadcastProfiles();
	}

	async setRelayUrl(code: string, relayUrl: string): Promise<void> {
		const normalized = normalizeCircleCode(code);
		const validatedUrl = validateRelayUrl(relayUrl, this.isDev);

		const existingLock = this.joinLocks.get(normalized);
		if (existingLock) {
			await existingLock;
		}

		const hadSession = this.sessions.get(normalized);
		if (hadSession) {
			hadSession.disconnect();
			this.sessions.delete(normalized);
		}
		this.identityStore.addCircle(normalized, validatedUrl);
		await this.joinCircle(normalized, validatedUrl);
	}

	getState(): StateUpdate {
		return {
			identity: this.identity,
			circles: Array.from(this.sessions.values()).map((session) => session.toState()),
		};
	}

	async restoreCircles(): Promise<void> {
		const circles = this.identityStore.load().circles;
		// Phase-0 diagnostics (presence bug): prove whether the persisted circles
		// were actually loaded (H-D). "0 external connections" is explained by
		// "0 circles loaded" just as much as by a connect failure.
		console.error(
			'[session] restoreCircles',
			JSON.stringify({
				count: circles.length,
				circles: circles.map((c) => ({ code: maskCircleCode(c.code), relayUrl: c.relayUrl })),
			}),
		);
		for (const circle of circles) {
			const relayUrl = isLoopbackRelayUrl(circle.relayUrl)
				? DEFAULT_RELAY_URL
				: circle.relayUrl;
			if (relayUrl !== circle.relayUrl) {
				console.error(
					'[session] repair localhost relayUrl → default',
					JSON.stringify({ code: maskCircleCode(circle.code), from: circle.relayUrl, to: relayUrl }),
				);
			}
			try {
				validateRelayUrl(relayUrl, this.isDev);
				await this.joinCircle(circle.code, relayUrl);
			} catch (err) {
				console.error(
					'[session] restoreCircle failed',
					JSON.stringify({
						code: maskCircleCode(circle.code),
						error: err instanceof Error ? err.message : String(err),
					}),
				);
			}
		}
	}

	broadcast(): void {
		this.onBroadcast(this.getState());
	}

	private broadcastProfiles(): void {
		for (const session of this.sessions.values()) {
			void session.sendProfile();
		}
	}
}
