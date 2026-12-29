import { useCallback, useEffect, useRef, useState } from 'react';
import { NOTCH_AFTER_READ_MS, NOTCH_HISTORY_MS, notchDisplayMs, type NotchPhase } from './notch-phase';
import { pruneNotchHistory } from './prune-notch-history';
import { insertNotchEntry } from './notch-order';
import type { NotchMessage } from '../../shared/types';

export interface NotchHistoryEntry extends NotchMessage {
	id: string;
}

type NotchUiState = 'collapsed' | 'open';

const EMPTY_HIDE_DELAY_MS = 350;
const KEPT_ENTRY_RECHECK_MS = 1_000;

let notchIdCounter = 0;

function nextNotchId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${notchIdCounter++}`;
}

function newestVisible(history: NotchHistoryEntry[]): NotchHistoryEntry | null {
	return history.find((entry) => !entry.isOwn || !entry.silent) ?? null;
}

function nextPruneDelay(history: NotchHistoryEntry[], now: number): number {
	const expiries = history.map((entry) => Date.parse(entry.receivedAt) + NOTCH_HISTORY_MS - now);
	const next = Math.min(...expiries);
	return next > 0 ? next : KEPT_ENTRY_RECHECK_MS;
}

export interface UseNotchLifecycleReturn {
	history: NotchHistoryEntry[];
	newest: NotchHistoryEntry | null;
	featured: NotchHistoryEntry | null;
	phase: NotchPhase;
	ui: NotchUiState;
	pointerInside: boolean;
	replyOpen: boolean;
	replyingTo: string | null;
	openReply: (entry: NotchHistoryEntry) => void;
	closeReply: (options?: { andCollapse: boolean }) => void;
	onNotchMessage: (message: NotchMessage) => void;
	pointerEntered: () => void;
	pointerLeft: () => void;
}

export function useNotchLifecycle(options?: {
	onNotchHide?: () => void;
	held?: boolean;
	hasDraft?: (entryId: string) => boolean;
}): UseNotchLifecycleReturn {
	const [history, setHistory] = useState<NotchHistoryEntry[]>([]);
	const [phase, setPhase] = useState<NotchPhase>('rest');
	const [ui, setUi] = useState<NotchUiState>('collapsed');
	const [pointerInside, setPointerInside] = useState(false);
	const [replyingTo, setReplyingTo] = useState<string | null>(null);
	const [featuredId, setFeaturedId] = useState<string | null>(null);

	const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const receivedCountRef = useRef(0);
	const pointerInsideRef = useRef(false);
	const replyingToRef = useRef<string | null>(null);
	const heldRef = useRef(false);
	const parkedDraftsRef = useRef(new Map<string, number>());
	const hasDraftRef = useRef(options?.hasDraft);
	hasDraftRef.current = options?.hasDraft;
	const uiRef = useRef(ui);
	uiRef.current = ui;
	const historyRef = useRef(history);
	historyRef.current = history;

	const newest = newestVisible(history);
	const featured = history.find((entry) => entry.id === featuredId) ?? newest;
	const replyOpen = replyingTo !== null;

	const idsToKeep = useCallback((): ReadonlySet<string> => {
		const ids = new Set<string>();
		if (replyingToRef.current !== null) ids.add(replyingToRef.current);
		for (const [entryId, until] of parkedDraftsRef.current) {
			if (Date.now() < until && hasDraftRef.current?.(entryId)) ids.add(entryId);
			else parkedDraftsRef.current.delete(entryId);
		}
		return ids;
	}, []);

	const parkDraft = useCallback(() => {
		if (replyingToRef.current === null) return;
		parkedDraftsRef.current.set(replyingToRef.current, Date.now() + NOTCH_HISTORY_MS);
	}, []);

	const cancelCollapse = useCallback(() => {
		if (collapseTimer.current) clearTimeout(collapseTimer.current);
		collapseTimer.current = null;
	}, []);

	const collapse = useCallback(() => {
		cancelCollapse();
		setPhase('rest');
		setUi('collapsed');
	}, [cancelCollapse]);

	const collapseAfter = useCallback(
		(delayMs: number) => {
			cancelCollapse();
			if (pointerInsideRef.current || replyingToRef.current !== null || heldRef.current) return;
			collapseTimer.current = setTimeout(collapse, delayMs);
		},
		[cancelCollapse, collapse],
	);

	const setPointer = useCallback((inside: boolean) => {
		pointerInsideRef.current = inside;
		setPointerInside(inside);
	}, []);

	const open = useCallback(() => {
		if (historyRef.current.length === 0) return;
		cancelCollapse();
		setUi('open');
	}, [cancelCollapse]);

	const pointerEntered = useCallback(() => {
		setPointer(true);
		open();
	}, [open, setPointer]);

	const pointerLeft = useCallback(() => {
		setPointer(false);
		collapseAfter(NOTCH_AFTER_READ_MS);
	}, [collapseAfter, setPointer]);

	const openReply = useCallback(
		(entry: NotchHistoryEntry) => {
			setFeaturedId(entry.id);
			if (replyingToRef.current !== entry.id) parkDraft();
			replyingToRef.current = entry.id;
			setReplyingTo(entry.id);
			open();
		},
		[open, parkDraft],
	);

	const closeReply = useCallback((closing?: { andCollapse: boolean }) => {
		if (replyingToRef.current === null) return;
		parkDraft();
		replyingToRef.current = null;
		setReplyingTo(null);
		setFeaturedId(null);
		collapseAfter(closing?.andCollapse ? 0 : NOTCH_AFTER_READ_MS);
	}, [collapseAfter, parkDraft]);

	const onNotchMessage = useCallback(
		(message: NotchMessage) => {
			receivedCountRef.current += 1;
			const entry: NotchHistoryEntry = {
				...message,
				id: nextNotchId(),
				receivedAt: message.receivedAt ?? new Date().toISOString(),
			};
			const next = pruneNotchHistory(
				insertNotchEntry(historyRef.current, entry),
				Date.now(),
				NOTCH_HISTORY_MS,
				idsToKeep(),
			);
			historyRef.current = next;
			setHistory(next);
			const isNewest = newestVisible(next)?.id === entry.id;
			const cardOpen = uiRef.current === 'open' || replyingToRef.current !== null;
			if (!isNewest && (entry.silent || cardOpen)) return;
			if (replyingToRef.current === null) setFeaturedId(isNewest ? null : entry.id);
			if (entry.silent) return;
			setPhase('full');
			collapseAfter(notchDisplayMs(entry));
		},
		[collapseAfter, idsToKeep],
	);

	const held = options?.held ?? false;
	useEffect(() => {
		if (heldRef.current === held) return;
		heldRef.current = held;
		if (held) cancelCollapse();
		else collapseAfter(NOTCH_AFTER_READ_MS);
	}, [held, cancelCollapse, collapseAfter]);

	const empty = history.length === 0;
	useEffect(() => {
		if (empty) return;
		let timer: ReturnType<typeof setTimeout>;
		const schedule = () => {
			timer = setTimeout(prune, nextPruneDelay(historyRef.current, Date.now()));
		};
		const prune = () => {
			const pruned = pruneNotchHistory(historyRef.current, Date.now(), NOTCH_HISTORY_MS, idsToKeep());
			if (pruned.length !== historyRef.current.length) {
				historyRef.current = pruned;
				setHistory(pruned);
			}
			if (pruned.length > 0) schedule();
		};
		schedule();
		return () => clearTimeout(timer);
	}, [empty, idsToKeep]);

	const onNotchHide = options?.onNotchHide;
	useEffect(() => {
		const removeHide = window.electronAPI.onNotchHide(() => {
			setPointer(false);
			closeReply();
			collapse();
			onNotchHide?.();
		});
		const removeReopen = window.electronAPI.onNotchReopen(() => {
			const latest = newestVisible(historyRef.current);
			if (!latest) return;
			open();
			collapseAfter(notchDisplayMs(latest));
		});
		return () => {
			removeHide();
			removeReopen();
		};
	}, [closeReply, collapse, collapseAfter, open, setPointer, onNotchHide]);

	useEffect(() => {
		if (!empty || historyRef.current.length > 0) return;
		setPointer(false);
		collapse();
		const emptyTimer = setTimeout(() => {
			void window.electronAPI.notchEmpty(receivedCountRef.current);
		}, EMPTY_HIDE_DELAY_MS);
		return () => clearTimeout(emptyTimer);
	}, [empty, collapse, setPointer]);

	const interactive = pointerInside && newest !== null;
	useEffect(() => {
		void window.electronAPI.notchSetInteractive(interactive);
	}, [interactive]);

	useEffect(() => cancelCollapse, [cancelCollapse]);

	return {
		history,
		newest,
		featured,
		phase,
		ui,
		pointerInside,
		replyOpen,
		replyingTo,
		openReply,
		closeReply,
		onNotchMessage,
		pointerEntered,
		pointerLeft,
	};
}
