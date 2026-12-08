import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeCircleCode } from '../core';
import type { PresenceStatus } from '../shared/types';
import { DEFAULT_PALETTE_HOTKEY, isValidAccelerator } from '../shared/accelerator';

export interface PersistedCircle {
	code: string;
	relayUrl: string;
	joinedAt: string;
	codeTag?: string;
}

export interface PersistedState {
	version: 1 | 2 | 3 | 4;
	memberId: string;
	displayName: string;
	avatar?: string;
	githubLogin?: string;
	presenceStatus: PresenceStatus;
	circles: PersistedCircle[];
	localSalt: string;
	launchAtLogin: boolean;
	autoUpdateCheck: boolean;
	paletteHotkey: string;
	allowInScreenshots: boolean;
	showOwnNotchMessages: boolean;
	preferredDisplayId: number | null;
	lastPaletteChannel: string | null;
	lastPaletteMember: string | null;
}

export interface CircleCodeCodec {
	isAvailable(): boolean;
	encrypt(plain: string): string | null;
	decrypt(stored: string): string | null;
}

type RawCircle = Record<string, unknown>;

function generateLocalSalt(): string {
	return randomBytes(16).toString('hex');
}

function computeCodeTag(localSalt: string, code: string): string {
	return createHmac('sha256', localSalt).update(normalizeCircleCode(code)).digest('hex');
}

function tryNormalizeCircleCode(code: string): string | null {
	try {
		return normalizeCircleCode(code);
	} catch {
		return null;
	}
}

function defaultState(): PersistedState {
	return {
		version: 4,
		memberId: crypto.randomUUID().toLowerCase(),
		displayName: '',
		presenceStatus: 'online',
		circles: [],
		localSalt: generateLocalSalt(),
		launchAtLogin: false,
		autoUpdateCheck: true,
		paletteHotkey: DEFAULT_PALETTE_HOTKEY,
		allowInScreenshots: false,
		showOwnNotchMessages: true,
		preferredDisplayId: null,
		lastPaletteChannel: null,
		lastPaletteMember: null,
	};
}

function paletteId(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null;
}

export class IdentityStore {
	private readonly filePath: string;

	private retained: RawCircle[] = [];
	private knownEncrypted = new Map<string, string>();

	constructor(
		userDataPath: string,
		private readonly codec: CircleCodeCodec | null = null,
	) {
		this.filePath = path.join(userDataPath, 'state.json');
	}

	private sweepStaleTempFiles(): void {
		const dir = path.dirname(this.filePath);
		const base = path.basename(this.filePath);
		const prefix = `${base}.`;
		try {
			for (const entry of fs.readdirSync(dir)) {
				if (!entry.startsWith(prefix) || !entry.endsWith('.tmp')) continue;
				try {
					fs.rmSync(path.join(dir, entry), { force: true });
				} catch {
				}
			}
		} catch {
		}
	}

	private decodeCircles(
		raw: unknown[],
		localSalt: string,
	): { circles: PersistedCircle[]; retained: RawCircle[]; hasPlain: boolean; missingCodeTag: boolean } {
		const circles: PersistedCircle[] = [];
		const retained: RawCircle[] = [];
		const known = new Map<string, string>();
		let hasPlain = false;
		let missingCodeTag = false;
		for (const item of raw) {
			if (!item || typeof item !== 'object') continue;
			const entry = item as RawCircle;
			const relayUrl = typeof entry.relayUrl === 'string' ? entry.relayUrl : '';
			const joinedAt = typeof entry.joinedAt === 'string' ? entry.joinedAt : new Date().toISOString();
			if (typeof entry.codeEnc === 'string') {
				let code: string | null = null;
				try {
					code = this.codec && this.codec.isAvailable() ? this.codec.decrypt(entry.codeEnc) : null;
				} catch {
					code = null;
				}
				if (code) {
					const normalized = tryNormalizeCircleCode(code);
					if (!normalized) continue;
					const codeTag = computeCodeTag(localSalt, normalized);
					if (entry.codeTag !== codeTag) {
						missingCodeTag = true;
					}
					circles.push({ code, relayUrl, joinedAt, codeTag });
					known.set(code, entry.codeEnc);
				} else {
					retained.push(entry);
				}
			} else if (typeof entry.code === 'string' && entry.code.length > 0) {
				const normalized = tryNormalizeCircleCode(entry.code);
				if (!normalized) continue;
				hasPlain = true;
				const codeTag = computeCodeTag(localSalt, normalized);
				if (entry.codeTag !== codeTag) {
					missingCodeTag = true;
				}
				circles.push({ code: entry.code, relayUrl, joinedAt, codeTag });
			}
		}
		this.knownEncrypted = known;
		return { circles, retained, hasPlain, missingCodeTag };
	}

	private encodeCircles(circles: PersistedCircle[], localSalt: string): RawCircle[] {
		const out: RawCircle[] = [];
		let plainCount = 0;
		for (const circle of circles) {
			const normalized = tryNormalizeCircleCode(circle.code);
			const codeTag = normalized ? computeCodeTag(localSalt, normalized) : circle.codeTag;
			let codeEnc: string | null = null;
			try {
				codeEnc = this.codec && this.codec.isAvailable() ? this.codec.encrypt(circle.code) : null;
			} catch {
				codeEnc = null;
			}
			if (!codeEnc) {
				codeEnc = this.knownEncrypted.get(circle.code) ?? null;
			}
			if (codeEnc) {
				const record: RawCircle = { codeEnc, relayUrl: circle.relayUrl, joinedAt: circle.joinedAt };
				if (codeTag) record.codeTag = codeTag;
				out.push(record);
			} else {
				plainCount += 1;
				const record: RawCircle = { code: circle.code, relayUrl: circle.relayUrl, joinedAt: circle.joinedAt };
				if (codeTag) record.codeTag = codeTag;
				out.push(record);
			}
		}
		if (plainCount > 0) {
			console.warn('[identity] encryption unavailable — circle codes stored unencrypted', JSON.stringify({ count: plainCount }));
		}
		return [...out, ...this.retained];
	}

	load(): PersistedState {
		this.sweepStaleTempFiles();
		if (!fs.existsSync(this.filePath)) {
			console.error('[identity] state file missing — creating default', JSON.stringify({ path: this.filePath }));
			const state = defaultState();
			this.save(state);
			return state;
		}

		try {
			const raw = fs.readFileSync(this.filePath, 'utf8');
			const parsed = JSON.parse(raw) as unknown;
			const migrated = this.migrate(parsed);
			const decoded = this.decodeCircles(migrated.circles as unknown[], migrated.localSalt);
			migrated.circles = decoded.circles;
			this.retained = decoded.retained;
			if (decoded.retained.length > 0) {
				console.warn(
					'[identity] circle codes could not be decrypted — skipped',
					JSON.stringify({ count: decoded.retained.length }),
				);
			}
			const parsedObj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
			const prevVersion = parsedObj && typeof parsedObj.version === 'number' ? parsedObj.version : 0;
			const hadLocalSalt = parsedObj && typeof parsedObj.localSalt === 'string' && parsedObj.localSalt.length > 0;
			const hadLegacyDevEcho = parsedObj !== null && 'devEchoBroadcasts' in parsedObj;
			if (
				prevVersion < 4 ||
				!hadLocalSalt ||
				hadLegacyDevEcho ||
				decoded.missingCodeTag ||
				(decoded.hasPlain && this.codec?.isAvailable())
			) {
				this.save(migrated);
			}
			return migrated;
		} catch (err) {
			console.error(
				'[identity] state unreadable — resetting to default',
				JSON.stringify({ path: this.filePath, error: err instanceof Error ? err.message : String(err) }),
			);
			try {
				fs.renameSync(this.filePath, `${this.filePath}.corrupt`);
			} catch {
				try {
					fs.copyFileSync(this.filePath, `${this.filePath}.corrupt`);
				} catch {
				}
			}
			this.retained = [];
			this.knownEncrypted = new Map();
			const state = defaultState();
			this.save(state);
			return state;
		}
	}

	save(state: PersistedState): void {
		fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
		const localSalt = typeof state.localSalt === 'string' && state.localSalt.length > 0
			? state.localSalt
			: generateLocalSalt();
		const sanitized = { ...state } as Record<string, unknown>;
		delete sanitized.devEchoBroadcasts;
		const onDisk = {
			...sanitized,
			version: 4,
			localSalt,
			circles: this.encodeCircles(state.circles, localSalt),
		};
		const tmpPath = `${this.filePath}.${process.pid}.tmp`;
		try {
			fs.writeFileSync(tmpPath, JSON.stringify(onDisk, null, 2), { mode: 0o600 });
			fs.renameSync(tmpPath, this.filePath);
		} catch (err) {
			fs.rmSync(tmpPath, { force: true });
			throw err;
		}
	}

	patch(
		identity: Partial<
			Pick<
				PersistedState,
				| 'displayName'
				| 'avatar'
				| 'githubLogin'
				| 'presenceStatus'
				| 'launchAtLogin'
				| 'autoUpdateCheck'
				| 'paletteHotkey'
				| 'allowInScreenshots'
				| 'showOwnNotchMessages'
				| 'preferredDisplayId'
				| 'lastPaletteChannel'
				| 'lastPaletteMember'
			>
		>,
	): void {
		const state = this.load();
		Object.assign(state, identity);
		this.save(state);
	}

	addCircle(code: string, relayUrl: string): void {
		const state = this.load();
		const normalized = normalizeCircleCode(code);
		const codeTag = computeCodeTag(state.localSalt, normalized);
		const exists = state.circles.find(
			(c) => c.code === code || tryNormalizeCircleCode(c.code) === normalized || c.codeTag === codeTag,
		);
		if (exists) {
			exists.relayUrl = relayUrl;
			exists.codeTag = codeTag;
		} else {
			state.circles.push({
				code,
				relayUrl,
				joinedAt: new Date().toISOString(),
				codeTag,
			});
		}
		this.retained = this.retained.filter((entry) => entry.codeTag !== codeTag);
		this.save(state);
	}

	removeCircle(code: string): void {
		const state = this.load();
		const normalized = normalizeCircleCode(code);
		const codeTag = computeCodeTag(state.localSalt, normalized);
		state.circles = state.circles.filter(
			(c) => c.code !== code && tryNormalizeCircleCode(c.code) !== normalized && c.codeTag !== codeTag,
		);
		this.retained = this.retained.filter((entry) => entry.codeTag !== codeTag);
		this.save(state);
	}

	setLastPaletteTarget(target: unknown): void {
		const record = target && typeof target === 'object' ? (target as Record<string, unknown>) : {};
		this.patch({
			lastPaletteChannel: paletteId(record.channel),
			lastPaletteMember: paletteId(record.member),
		});
	}

	private migrate(parsed: unknown): PersistedState {
		if (!parsed || typeof parsed !== 'object') {
			return defaultState();
		}

		const raw = parsed as Record<string, unknown>;
		const draft = { ...defaultState(), ...raw } as Record<string, unknown>;
		delete draft.devEchoBroadcasts;

		if (typeof draft.memberId !== 'string' || draft.memberId.length === 0) {
			draft.memberId = crypto.randomUUID().toLowerCase();
		}
		if (typeof draft.displayName !== 'string') {
			draft.displayName = '';
		}
		if (typeof draft.presenceStatus !== 'string' || !['online', 'dnd', 'away'].includes(draft.presenceStatus)) {
			draft.presenceStatus = 'online';
		}
		if (!Array.isArray(draft.circles)) {
			draft.circles = [];
		}
		if (typeof draft.localSalt !== 'string' || draft.localSalt.length === 0) {
			draft.localSalt = generateLocalSalt();
		}
		if (typeof draft.launchAtLogin !== 'boolean') {
			draft.launchAtLogin = false;
		}
		if (typeof draft.autoUpdateCheck !== 'boolean') {
			draft.autoUpdateCheck = true;
		}
		if (typeof draft.allowInScreenshots !== 'boolean') {
			draft.allowInScreenshots = false;
		}
		if (typeof draft.showOwnNotchMessages !== 'boolean') {
			draft.showOwnNotchMessages = true;
		}
		if (
			draft.preferredDisplayId !== null &&
			(typeof draft.preferredDisplayId !== 'number' || !Number.isFinite(draft.preferredDisplayId))
		) {
			draft.preferredDisplayId = null;
		}
		if (typeof draft.lastPaletteChannel !== 'string' || draft.lastPaletteChannel.length === 0) {
			draft.lastPaletteChannel = null;
		}
		if (typeof draft.lastPaletteMember !== 'string' || draft.lastPaletteMember.length === 0) {
			draft.lastPaletteMember = null;
		}
		draft.version = 4;
		if (!isValidAccelerator(draft.paletteHotkey)) {
			draft.paletteHotkey = DEFAULT_PALETTE_HOTKEY;
		}

		return draft as unknown as PersistedState;
	}
}
