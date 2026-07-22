import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NOTCH_FULL_MS, NOTCH_HISTORY_MS, NOTCH_RETRACT_AT_MS, type NotchPhase } from './notch-phase';
import { pruneNotchHistory } from './prune-notch-history';
import { copyAvifBase64ToClipboardAsPng } from './copy-image-to-clipboard';
import type { NotchMessage } from '../../shared/types';

export interface NotchHistoryEntry extends NotchMessage {
	id: string;
}

const HOVER_LEAVE_DELAY_MS = 150;
/** Failsafe when Windows drops mouseleave under click-through (Plan 07 residual). */
export const HOVER_CEILING_MS = 8_000;
const EMPTY_HIDE_DELAY_MS = 350;
const COPY_FEEDBACK_MS = 1_500;
const PRUNE_INTERVAL_MS = 1_000;

let notchIdCounter = 0;

function nextNotchId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${notchIdCounter++}`;
}

export type NotchUi = 'collapsed' | 'preview' | 'open';

export interface UseNotchLifecycleReturn {
	history: NotchHistoryEntry[];
	newest: NotchHistoryEntry | null;
	phase: NotchPhase;
	/** Visual state exposed to the renderer. */
	ui: NotchUi;
	hovering: boolean;
	/** True while the hover-target has reopened the peek-phase sliver into the
	 * preview (pre-open) state. */
	previewing: boolean;
	/** True while the notch is fully open (either via click-from-preview or
	 * the main-process reopen push). */
	reopening: boolean;
	replyOpen: boolean;
	replyingTo: string | null;
	copiedId: string | null;
	/** Unread indicator dot (Plan 12 P3.3): true once the current message has
	 * retracted without the user ever hovering or opening a reply for it. */
	unread: boolean;
	setHovering: (value: boolean) => void;
	openReply: (entry: NotchHistoryEntry) => void;
	closeReply: () => void;
	onNotchMessage: (message: NotchMessage) => void;
	/**
	 * Append a message sent by this user to the notch history (e.g. a reply
	 * that was successfully dispatched). Prepends as the newest entry,
	 * prunes expired history, and deliberately does NOT reset phase or reply
	 * state — the user's reply context stays open while the sent message
	 * becomes visible in history.
	 */
	appendOwnMessage: (message: NotchMessage) => void;
	copyText: (entry: NotchHistoryEntry, fullImageBase64?: string) => void;
	scheduleHoverLeave: () => void;
	cancelHoverLeave: () => void;
	reopenFromHoverTarget: () => void;
	/** Transition from preview to the fully-open history view. */
	openFromPreview: () => void;
}

export function useNotchLifecycle(options?: { onNotchHide?: () => void; ownMemberId?: string }): UseNotchLifecycleReturn {
	const [history, setHistory] = useState<NotchHistoryEntry[]>([]);
	const [phase, setPhase] = useState<NotchPhase>('retracted');
	const [hovering, setHovering] = useState(false);
	const [previewing, setPreviewing] = useState(false);
	const [reopening, setReopening] = useState(false);
	const [replyingTo, setReplyingTo] = useState<string | null>(null);
	const [copiedId, setCopiedId] = useState<string | null>(null);
	// Unread indicator dot (Plan 12 P3.3): whether the user has interacted
	// with the *current* newest message. Reset to false in `onNotchMessage`
	// whenever a new message arrives. Exactly two paths flip it true:
	// `reopenFromHoverTarget` (hovering the sliver's hover-target to reopen)
	// and `openReply` (the reply button or a message-body click; sending a
	// reply necessarily passes through `openReply` first, so "send" is
	// covered transitively). Note that a bare `setHovering(true)` — e.g. the
	// currently-idle `notch-reopen` push fallback — does NOT count as an
	// interaction. The exposed `unread` flag is derived (see below), not
	// stored, so it cannot go stale relative to `phase`/`newest`.
	const [interacted, setInteracted] = useState(false);

	const phaseTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
	const leaveHoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const copyFeedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pointerInsideRef = useRef(false);
	const leaveSuppressedRef = useRef(false);
	const historyRef = useRef(history);
	historyRef.current = history;

	const newest = history.find((entry) => !entry.isOwn) ?? null;
	const replyOpen = replyingTo !== null;
	// A dot only makes sense once the notch has actually retracted with an
	// unread message sitting behind it — not while it's still visible
	// (full/peek) or reopened for viewing.
	const unread = phase === 'retracted' && !!newest && !interacted;

	const ui: NotchUi = useMemo(() => {
		if (!newest) return 'collapsed';
		if (reopening) return 'open';
		if (previewing && phase === 'peek') return 'preview';
		return 'collapsed';
	}, [newest, phase, previewing, reopening]);

	const cancelHoverLeave = useCallback(() => {
		pointerInsideRef.current = true;
		leaveSuppressedRef.current = false;
		if (leaveHoverTimer.current) {
			clearTimeout(leaveHoverTimer.current);
			leaveHoverTimer.current = null;
		}
	}, []);

	const clearHoveringSoon = useCallback(() => {
		if (leaveHoverTimer.current) {
			clearTimeout(leaveHoverTimer.current);
		}
		leaveHoverTimer.current = setTimeout(() => {
			setHovering(false);
			setPreviewing(false);
			leaveHoverTimer.current = null;
		}, HOVER_LEAVE_DELAY_MS);
	}, []);

	const scheduleHoverLeave = useCallback(() => {
		// The open state is persistent; a bare mouse leave should not collapse it.
		if (reopening) return;
		pointerInsideRef.current = false;
		// Don't collapse while the reply field is open — remember the leave so
		// closeReply can re-arm once the reply ends.
		if (replyOpen) {
			leaveSuppressedRef.current = true;
			return;
		}
		leaveSuppressedRef.current = false;
		clearHoveringSoon();
	}, [reopening, replyOpen, clearHoveringSoon]);

	const reopenFromHoverTarget = useCallback(() => {
		if (history.length === 0) return;
		setInteracted(true);
		setHovering(true);
		if (phase === 'peek') {
			cancelHoverLeave();
			setPreviewing(true);
			setReopening(false);
		} else if (phase === 'retracted') {
			cancelHoverLeave();
			setPreviewing(false);
			setReopening(true);
		}
		// phase === 'full': only mark interacted + hovering; no state transition.
	}, [history.length, phase, cancelHoverLeave]);

	const openFromPreview = useCallback(() => {
		setPreviewing(false);
		setReopening(true);
	}, []);

	const openReply = useCallback((entry: NotchHistoryEntry) => {
		setReplyingTo(entry.id);
		setInteracted(true);
	}, []);

	const closeReply = useCallback(() => {
		setReplyingTo(null);
		// Re-arm a leave that was suppressed while replyOpen was true.
		if (leaveSuppressedRef.current && !pointerInsideRef.current) {
			leaveSuppressedRef.current = false;
			clearHoveringSoon();
		} else {
			leaveSuppressedRef.current = false;
		}
	}, [clearHoveringSoon]);

	/**
	 * Copy an entry's content (Plan 14 task 7: prefer full-res image). When
	 * the caller has a loaded full-resolution image for this entry's first
	 * picture, try to copy THAT to the clipboard (mirroring macOS's
	 * image-copy path); any failure — unsupported clipboard API, decode
	 * error — falls back to the existing text-only copy rather than doing
	 * nothing. Entries without a loaded image (no `fullImageBase64`) copy
	 * text exactly as before.
	 */
	const copyText = useCallback((entry: NotchHistoryEntry, fullImageBase64?: string) => {
		if (fullImageBase64) {
			void copyAvifBase64ToClipboardAsPng(fullImageBase64).catch(() => {
				void navigator.clipboard.writeText(entry.text);
			});
		} else {
			void navigator.clipboard.writeText(entry.text);
		}
		setCopiedId(entry.id);
	}, []);

	const makeHistoryEntry = useCallback((message: NotchMessage): NotchHistoryEntry => {
		return {
			...message,
			id: nextNotchId(),
			receivedAt: message.receivedAt ?? new Date().toISOString(),
		};
	}, []);

	const appendHistory = useCallback((entry: NotchHistoryEntry) => {
		setHistory((current) => pruneNotchHistory([entry, ...current], Date.now(), NOTCH_HISTORY_MS));
	}, []);

	const onNotchMessage = useCallback((message: NotchMessage) => {
		const ownMemberId = options?.ownMemberId;
		const isOwnEcho =
			(!!ownMemberId && message.senderMemberId === ownMemberId) ||
			historyRef.current.some(
				(entry) =>
					entry.isOwn &&
					entry.senderMemberId === message.senderMemberId &&
					entry.text === message.text,
			);
		if (isOwnEcho) return;
		appendHistory(makeHistoryEntry(message));
		if (leaveHoverTimer.current) {
			clearTimeout(leaveHoverTimer.current);
			leaveHoverTimer.current = null;
		}
		leaveSuppressedRef.current = false;
		pointerInsideRef.current = false;
		setHovering(false);
		setPreviewing(false);
		setReopening(false);
		cancelHoverLeave();
		closeReply();
		// A new message is unread until the user interacts with it again.
		setInteracted(false);
	}, [appendHistory, makeHistoryEntry, cancelHoverLeave, closeReply]);

	const appendOwnMessage = useCallback((message: NotchMessage) => {
		appendHistory({ ...makeHistoryEntry(message), isOwn: true });
	}, [appendHistory, makeHistoryEntry]);

	// Phase lifecycle: FULL → PEEK → RETRACTED for each new newest message.
	// Silent messages skip the FULL preview and start in PEEK.
	useEffect(() => {
		phaseTimers.current.forEach(clearTimeout);
		phaseTimers.current = [];

		if (!newest) {
			setPhase('retracted');
			return;
		}

		if (newest.silent) {
			setPhase('peek');
			const retractTimer = setTimeout(() => setPhase('retracted'), NOTCH_RETRACT_AT_MS - NOTCH_FULL_MS);
			phaseTimers.current = [retractTimer];
			return;
		}

		setPhase('full');
		const fullTimer = setTimeout(() => setPhase('peek'), NOTCH_FULL_MS);
		const retractTimer = setTimeout(() => setPhase('retracted'), NOTCH_RETRACT_AT_MS);
		phaseTimers.current = [fullTimer, retractTimer];

		return () => {
			phaseTimers.current.forEach(clearTimeout);
			phaseTimers.current = [];
		};
	}, [newest?.id]);

	// Prune history every second so old entries drop after 60 s.
	useEffect(() => {
		const pruneTimer = setInterval(() => {
			setHistory((current) => {
				const pruned = pruneNotchHistory(current, Date.now(), NOTCH_HISTORY_MS);
				return pruned.length === current.length ? current : pruned;
			});
		}, PRUNE_INTERVAL_MS);
		return () => clearInterval(pruneTimer);
	}, []);

	// Main-process push listeners that affect lifecycle state.
	useEffect(() => {
		const removeShow = window.electronAPI.onNotchShow(() => {
			cancelHoverLeave();
		});
		const removeHide = window.electronAPI.onNotchHide(() => {
			leaveSuppressedRef.current = false;
			pointerInsideRef.current = false;
			setHovering(false);
			setPreviewing(false);
			setReopening(false);
			closeReply();
			options?.onNotchHide?.();
		});
		const removeReopen = window.electronAPI.onNotchReopen(() => {
			if (historyRef.current.length > 0) {
				cancelHoverLeave();
				setHovering(true);
				setPreviewing(false);
				setReopening(true);
			}
		});
		return () => {
			removeShow();
			removeHide();
			removeReopen();
		};
	}, [cancelHoverLeave, closeReply, options?.onNotchHide]);

	// Keep the notch window interactive whenever the user needs to interact with it.
	useEffect(() => {
		const interactive = !!newest && (phase === 'full' || previewing || reopening || replyOpen);
		void window.electronAPI.notchSetInteractive(interactive);
	}, [newest?.id, phase, previewing, reopening, replyOpen]);

	// Defensive ceiling: if mouseleave is dropped under click-through, clear
	// hovering so phase-driven peek/retract CSS can take over again.
	useEffect(() => {
		if (!hovering || replyOpen) return;
		if (phase !== 'peek' && phase !== 'retracted') return;
		const ceiling = setTimeout(() => {
			setHovering(false);
			setPreviewing(false);
			setReopening(false);
		}, HOVER_CEILING_MS);
		return () => clearTimeout(ceiling);
	}, [hovering, replyOpen, phase]);

	// Hide the notch window once the buffer has been empty briefly.
	// NOTE: This is intentionally NOT gated on `!hovering`. On Windows the renderer
	// may never receive a `mouseleave` after `setIgnoreMouseEvents(true, { forward: true })`,
	// which would keep `hovering` stuck and prevent the notch from ever hiding.
	useEffect(() => {
		if (history.length > 0) return;
		const emptyTimer = setTimeout(() => {
			void window.electronAPI.notchEmpty();
		}, EMPTY_HIDE_DELAY_MS);
		return () => clearTimeout(emptyTimer);
	}, [history.length]);

	// Hover-leave and copy-feedback timer cleanup.
	useEffect(() => {
		return () => {
			if (leaveHoverTimer.current) {
				clearTimeout(leaveHoverTimer.current);
				leaveHoverTimer.current = null;
			}
			if (copyFeedbackTimer.current) {
				clearTimeout(copyFeedbackTimer.current);
				copyFeedbackTimer.current = null;
			}
		};
	}, []);

	// Reset copied feedback after COPY_FEEDBACK_MS.
	useEffect(() => {
		if (!copiedId) return;
		if (copyFeedbackTimer.current) {
			clearTimeout(copyFeedbackTimer.current);
		}
		copyFeedbackTimer.current = setTimeout(() => {
			setCopiedId(null);
			copyFeedbackTimer.current = null;
		}, COPY_FEEDBACK_MS);
		return () => {
			if (copyFeedbackTimer.current) {
				clearTimeout(copyFeedbackTimer.current);
			}
		};
	}, [copiedId]);

	return {
		history,
		newest,
		phase,
		ui,
		hovering,
		previewing,
		reopening,
		replyOpen,
		replyingTo,
		copiedId,
		unread,
		setHovering,
		openReply,
		closeReply,
		onNotchMessage,
		appendOwnMessage,
		copyText,
		scheduleHoverLeave,
		cancelHoverLeave,
		reopenFromHoverTarget,
		openFromPreview,
	};
}
