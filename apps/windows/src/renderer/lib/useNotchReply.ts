import { useCallback, useEffect, useRef, useState } from 'react';
import { clampMessageText } from '@munkel/shared-wire/message-limits';
import { MAX_IMAGES_PER_MESSAGE } from '@munkel/shared-wire/wire-constants';
import { formatSkippedImages } from '../../shared/send-result';
import type { SendResult } from '../../shared/types';
import { resolveReplyRecipient } from './resolve-reply-recipient';
import type { NotchHistoryEntry } from './useNotchLifecycle';

export const SENT_CONFIRMATION_MS = 1_200;
const OFFLINE_ERROR = 'Channel offline — reply not sent.';

export interface ReplyDraft {
	text: string;
	images: readonly string[];
	isPrivate: boolean;
	sending: boolean;
	error: string | null;
}

export interface UseNotchReplyReturn {
	draftFor: (entry: NotchHistoryEntry) => ReplyDraft;
	hasDraft: (entryId: string) => boolean;
	setText: (entry: NotchHistoryEntry, text: string) => void;
	addImages: (entry: NotchHistoryEntry, paths: readonly string[]) => void;
	removeImage: (entry: NotchHistoryEntry, path: string) => void;
	togglePrivate: (entry: NotchHistoryEntry) => void;
	send: (entry: NotchHistoryEntry) => Promise<void>;
	sent: { entryId: string; label: string } | null;
	clearSent: () => void;
}

function emptyDraft(entry: NotchHistoryEntry): ReplyDraft {
	return { text: '', images: [], isPrivate: entry.isDirect, sending: false, error: null };
}

function discard(paths: readonly string[]): void {
	for (const path of paths) void window.electronAPI.discardClipboardImage(path);
}

export function useNotchReply(options: {
	history: NotchHistoryEntry[];
	sendChat: (code: string, text: string, to?: string) => Promise<SendResult>;
	sendImages: (code: string, paths: string[], caption: string, to?: string) => Promise<SendResult>;
	counterpartFor: (entry: NotchHistoryEntry) => string;
	inMultipleChannels: boolean;
	onDone: (entryId: string) => void;
}): UseNotchReplyReturn {
	const { history, sendChat, sendImages, counterpartFor, inMultipleChannels, onDone } = options;
	const [drafts, setDrafts] = useState<ReadonlyMap<string, ReplyDraft>>(new Map());
	const [sent, setSent] = useState<{ entryId: string; label: string } | null>(null);
	const draftsRef = useRef(drafts);
	const onDoneRef = useRef(onDone);
	useEffect(() => {
		onDoneRef.current = onDone;
	}, [onDone]);

	const commit = useCallback((next: ReadonlyMap<string, ReplyDraft>) => {
		draftsRef.current = next;
		setDrafts(next);
	}, []);

	const draftFor = (entry: NotchHistoryEntry): ReplyDraft => draftsRef.current.get(entry.id) ?? emptyDraft(entry);

	const update = (entry: NotchHistoryEntry, patch: Partial<ReplyDraft>) =>
		commit(new Map(draftsRef.current).set(entry.id, { ...draftFor(entry), ...patch }));

	useEffect(() => {
		const liveIds = new Set(history.map((entry) => entry.id));
		const kept: Array<[string, ReplyDraft]> = [];
		for (const [id, draft] of draftsRef.current) {
			if (liveIds.has(id)) kept.push([id, draft]);
			else if (!draft.sending) discard(draft.images);
		}
		if (kept.length !== draftsRef.current.size) commit(new Map(kept));
		setSent((current) => (current && !liveIds.has(current.entryId) ? null : current));
	}, [history, commit]);

	useEffect(() => {
		if (!sent) return;
		const timer = setTimeout(() => {
			setSent(null);
			onDoneRef.current(sent.entryId);
		}, SENT_CONFIRMATION_MS);
		return () => clearTimeout(timer);
	}, [sent]);

	function labelFor(entry: NotchHistoryEntry, isPrivate: boolean, result: SendResult): string {
		const target = isPrivate
			? `Sent to ${counterpartFor(entry)}`
			: inMultipleChannels
				? `Sent to all in ${entry.group}`
				: 'Sent to all';
		return result.ok && result.skipped?.length ? `${target}. ${formatSkippedImages(result.skipped)}` : target;
	}

	async function send(entry: NotchHistoryEntry): Promise<void> {
		const draft = draftFor(entry);
		const text = draft.text.trim();
		if ((!text && draft.images.length === 0) || draft.sending) return;
		const recipient = resolveReplyRecipient(entry, draft.isPrivate);
		if (!recipient.ok) {
			update(entry, { error: recipient.error });
			return;
		}
		update(entry, { sending: true, error: null });
		let result: SendResult;
		try {
			result =
				draft.images.length > 0
					? await sendImages(entry.group, [...draft.images], text, recipient.to)
					: await sendChat(entry.group, text, recipient.to);
		} catch (err) {
			console.error('[notch] reply failed:', err);
			result = { ok: false, error: OFFLINE_ERROR };
		}
		if (!result.ok) {
			update(entry, { sending: false, error: result.error ?? OFFLINE_ERROR });
			return;
		}
		const next = new Map(draftsRef.current);
		next.delete(entry.id);
		commit(next);
		setSent({ entryId: entry.id, label: labelFor(entry, !!recipient.to, result) });
	}

	return {
		draftFor,
		hasDraft: (entryId) => {
			const draft = draftsRef.current.get(entryId);
			return !!draft && (draft.text.trim().length > 0 || draft.images.length > 0);
		},
		setText: (entry, text) => update(entry, { text: clampMessageText(text), error: null }),
		addImages: (entry, paths) => {
			const all = [...draftFor(entry).images, ...paths];
			discard(all.slice(MAX_IMAGES_PER_MESSAGE));
			update(entry, { images: all.slice(0, MAX_IMAGES_PER_MESSAGE), error: null });
		},
		removeImage: (entry, path) => {
			discard([path]);
			update(entry, { images: draftFor(entry).images.filter((image) => image !== path) });
		},
		togglePrivate: (entry) => update(entry, { isPrivate: !draftFor(entry).isPrivate }),
		send,
		sent,
		clearSent: useCallback(() => setSent(null), []),
	};
}
