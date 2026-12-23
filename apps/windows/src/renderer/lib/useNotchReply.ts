import { useCallback, useEffect, useRef, useState } from 'react';
import { clampMessageText } from '@munkel/shared-wire/message-limits';
import type { SendResult } from '../../shared/types';
import { resolveReplyRecipient } from './resolve-reply-recipient';
import type { NotchHistoryEntry } from './useNotchLifecycle';

const SENT_CONFIRMATION_MS = 1_500;

export interface ReplyDraft {
	text: string;
	isPrivate: boolean;
	sending: boolean;
	error: string | null;
}

export interface UseNotchReplyReturn {
	draftFor: (entry: NotchHistoryEntry) => ReplyDraft;
	hasText: (entryId: string) => boolean;
	setText: (entry: NotchHistoryEntry, text: string) => void;
	togglePrivate: (entry: NotchHistoryEntry) => void;
	send: (entry: NotchHistoryEntry) => Promise<void>;
	sent: { entryId: string; label: string } | null;
	clearSent: () => void;
}

export function useNotchReply(options: {
	history: NotchHistoryEntry[];
	sendChat: (code: string, text: string, to?: string) => Promise<SendResult>;
	counterpartFor: (entry: NotchHistoryEntry) => string;
	onDone: (entryId: string) => void;
}): UseNotchReplyReturn {
	const { history, sendChat, counterpartFor, onDone } = options;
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

	const draftFor = (entry: NotchHistoryEntry): ReplyDraft =>
		drafts.get(entry.id) ?? { text: '', isPrivate: entry.isDirect, sending: false, error: null };

	const update = useCallback(
		(entry: NotchHistoryEntry, patch: Partial<ReplyDraft>) => {
			const current = draftsRef.current.get(entry.id) ?? {
				text: '',
				isPrivate: entry.isDirect,
				sending: false,
				error: null,
			};
			commit(new Map(draftsRef.current).set(entry.id, { ...current, ...patch }));
		},
		[commit],
	);

	useEffect(() => {
		const liveIds = new Set(history.map((entry) => entry.id));
		const kept = [...draftsRef.current].filter(([id]) => liveIds.has(id));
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

	async function send(entry: NotchHistoryEntry): Promise<void> {
		const draft = draftFor(entry);
		const text = draft.text.trim();
		if (!text || draft.sending) return;
		const recipient = resolveReplyRecipient(entry, draft.isPrivate);
		if (!recipient.ok) {
			update(entry, { error: recipient.error });
			return;
		}
		update(entry, { sending: true, error: null });
		let result: SendResult;
		try {
			result = await sendChat(entry.group, text, recipient.to);
		} catch (err) {
			console.error('[notch] reply failed:', err);
			result = { ok: false, error: 'Channel offline — reply not sent.' };
		}
		if (!result.ok) {
			update(entry, { sending: false, error: result.error });
			return;
		}
		const next = new Map(draftsRef.current);
		next.delete(entry.id);
		commit(next);
		setSent({ entryId: entry.id, label: recipient.to ? `Sent to ${counterpartFor(entry)}` : 'Sent to all' });
	}

	return {
		draftFor,
		hasText: (entryId) => !!draftsRef.current.get(entryId)?.text.trim(),
		setText: (entry, text) => update(entry, { text: clampMessageText(text), error: null }),
		togglePrivate: (entry) => update(entry, { isPrivate: !draftFor(entry).isPrivate }),
		send,
		sent,
		clearSent: useCallback(() => setSent(null), []),
	};
}
