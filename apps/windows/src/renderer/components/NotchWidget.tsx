import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { useAppStore } from '../store/app-store';
import { NOTCH_HISTORY_MS } from '../lib/notch-phase';
import { findHistoryImage, resolveNotchPreviewMode } from '../lib/resolve-notch-preview-owner';
import { resolveNotchAvatar, resolveNotchRecipient, resolveNotchSender } from '../lib/resolve-notch-sender';
import { useFullImages } from '../lib/useFullImages';
import { useImagePreview } from '../lib/useImagePreview';
import { useNotchCopy } from '../lib/useNotchCopy';
import { useNotchLifecycle, type NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { useNotchReply } from '../lib/useNotchReply';
import type { IncomingImage } from '../../shared/types';
import ImagePreviewOverlay from './ImagePreviewOverlay';
import { NotchEntry } from './NotchEntry';
import { NotchReply } from './NotchReply';

const TAB = { width: 64, height: 26 };
const CARD_WIDTH = 340;
/** Matches the collapse transition in notch.css: the content stays until the shape has shrunk. */
export const NOTCH_COLLAPSE_MS = 320;

const HOVER_COPY_PING_THROTTLE_MS = 1_000;
const REPLY_FOCUS_DELAY_MS = 80;
/** Pointer jitter from fractional display scaling that does not count as movement. */
const STILL_POINTER_PX = 2;

const RING_SIZE = 11;
const RING_STROKE = 2.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;

/** Drains over the 60 seconds the newest message has left, however often the card opens. */
function CountdownRing({ receivedAt }: { receivedAt: string }) {
	const [elapsedMs] = useState(() => Math.max(0, Date.now() - Date.parse(receivedAt)));
	const circle = { cx: RING_SIZE / 2, cy: RING_SIZE / 2, r: RING_RADIUS, strokeWidth: RING_STROKE };
	const drain: CSSProperties = {
		animationDuration: `${NOTCH_HISTORY_MS}ms`,
		animationDelay: `${-elapsedMs}ms`,
	};
	return (
		<svg className="notch-ring" width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}>
			<circle className="track" {...circle} />
			<circle className="progress" pathLength={1} style={drain} {...circle} />
		</svg>
	);
}

/** Height of the card's content, so the shape can animate to it instead of jumping. */
function useMeasuredHeight(mounted: boolean) {
	const ref = useRef<HTMLDivElement>(null);
	const [height, setHeight] = useState<number>(TAB.height);
	useLayoutEffect(() => {
		const element = ref.current;
		if (!mounted || !element) return;
		const measure = () => setHeight(element.offsetHeight);
		measure();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [mounted]);
	return { ref, height };
}

export default function NotchWidget() {
	const { sendChat, state } = useAppStore();
	const widgetRef = useRef<HTMLDivElement>(null);
	const replyInputRef = useRef<HTMLInputElement>(null);

	const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
	const [hoveredEntryId, setHoveredEntryId] = useState<string | null>(null);
	const [lightboxId, setLightboxId] = useState<string | null>(null);
	const { previewImageID, hoveredImageID, requestPreview, endPreview, clearPreview } = useImagePreview();
	const { copiedId, copyText, copyImage } = useNotchCopy();

	const reset = useCallback(() => {
		setExpandedIds(new Set());
		setHoveredEntryId(null);
		setLightboxId(null);
		clearPreview();
	}, [clearPreview]);

	const lifecycle = useNotchLifecycle({ onNotchHide: reset, held: lightboxId !== null });
	const { history, newest, featured, phase, ui, pointerInside, replyOpen, replyingTo, unread } = lifecycle;
	const { openReply: beginReply, closeReply, onNotchMessage, pointerEntered, pointerLeft } = lifecycle;
	const { fullImages, retry } = useFullImages(history);

	const nameFor = (entry: NotchHistoryEntry) => resolveNotchSender(entry, state.circles, state.identity);
	const counterpartFor = (entry: NotchHistoryEntry) => resolveNotchRecipient(entry, state.circles) ?? nameFor(entry);

	const replyingToRef = useRef(replyingTo);
	replyingToRef.current = replyingTo;
	const reply = useNotchReply({
		history,
		sendChat,
		counterpartFor,
		onDone: (entryId) => {
			if (replyingToRef.current === entryId) closeReply();
		},
	});
	const { sent, clearSent } = reply;

	const lightbox = findHistoryImage(history, lightboxId);
	const hoveredPreview = findHistoryImage(history, previewImageID);
	const previewMode = resolveNotchPreviewMode({ lightbox, hovered: hoveredPreview });
	useEffect(() => {
		void window.electronAPI.notchSetPreviewMode(previewMode);
	}, [previewMode]);
	useEffect(() => {
		if (lightboxId && !lightbox) setLightboxId(null);
	}, [lightboxId, lightbox]);

	const cardOpen = newest !== null && (phase === 'full' || ui === 'open' || replyOpen);
	const [cardMounted, setCardMounted] = useState(false);
	useEffect(() => {
		if (cardOpen) {
			setCardMounted(true);
			return;
		}
		const timer = setTimeout(() => setCardMounted(false), NOTCH_COLLAPSE_MS);
		return () => clearTimeout(timer);
	}, [cardOpen]);

	const entries = useMemo(() => {
		if (!featured) return [];
		if (ui !== 'open' && !replyOpen) return [featured];
		return [featured, ...history.filter((entry) => entry.id !== featured.id)];
	}, [featured, history, ui, replyOpen]);
	const shownEntries = useRef(entries);
	if (cardOpen) shownEntries.current = entries;

	const { ref: cardRef, height: cardHeight } = useMeasuredHeight(cardOpen || cardMounted);

	useEffect(() => {
		setExpandedIds((current) => {
			const live = [...current].filter((id) => history.some((entry) => entry.id === id));
			return live.length === current.size ? current : new Set(live);
		});
	}, [history]);
	useEffect(() => {
		if (!cardOpen) {
			setExpandedIds(new Set());
			setHoveredEntryId(null);
			clearPreview();
		}
	}, [cardOpen, clearPreview]);

	// Focus belongs to the open reply as a whole; switching targets must not hand it back in between.
	useEffect(() => {
		if (!replyOpen) return;
		void window.electronAPI.beginNotchReply();
		return () => void window.electronAPI.endNotchReply();
	}, [replyOpen]);
	useEffect(() => {
		if (!replyingTo || lightboxId) return;
		const timer = setTimeout(() => replyInputRef.current?.focus(), REPLY_FOCUS_DELAY_MS);
		return () => clearTimeout(timer);
	}, [replyingTo, lightboxId]);

	const hoverCopyArmed = pointerInside && !replyOpen && lightboxId === null;
	const hoverCopyUnavailable = useRef(false);
	const lastHoverCopyPing = useRef(0);
	const armHoverCopy = useCallback((active: boolean) => {
		if (hoverCopyUnavailable.current) return;
		void window.electronAPI.notchSetHoverCopyActive(active).then((ok) => {
			if (active && !ok) {
				hoverCopyUnavailable.current = true;
				console.warn('[notch] hover-"C" copy unavailable (OS shortcut registration failed) — disabled for this session');
			}
		});
	}, []);
	useEffect(() => armHoverCopy(hoverCopyArmed), [hoverCopyArmed, armHoverCopy]);
	useEffect(() => () => armHoverCopy(false), [armHoverCopy]);

	function copyEntry(entry: NotchHistoryEntry) {
		void copyText(entry.id, entry.text);
	}
	function copyFullImage(image: IncomingImage) {
		const full = fullImages.get(image.id);
		void copyImage(image.id, full?.data ?? image.thumb, full?.mime);
	}
	const copyHovered = useRef(() => {});
	copyHovered.current = () => {
		if (!hoverCopyArmed) return;
		const image = findHistoryImage(history, hoveredImageID)?.image;
		const entry = history.find((candidate) => candidate.id === hoveredEntryId) ?? featured;
		if (image) copyFullImage(image);
		else if (entry?.text) copyEntry(entry);
		else if (entry?.images?.[0]) copyFullImage(entry.images[0]);
	};

	const onIncoming = useRef<Parameters<typeof window.electronAPI.onNotchMessage>[0]>(() => {});
	onIncoming.current = (message) => {
		if (sent && !message.isOwn) {
			clearSent();
			closeReply();
		}
		onNotchMessage(message);
	};

	const closeOnBlur = useRef(() => {});
	closeOnBlur.current = () => {
		closeReply();
		setLightboxId(null);
	};

	useEffect(() => {
		const onBlur = () => closeOnBlur.current();
		window.addEventListener('blur', onBlur);
		const removeMessage = window.electronAPI.onNotchMessage((message) => onIncoming.current(message));
		const removeCopy = window.electronAPI.onNotchCopyHovered(() => copyHovered.current());
		// Last, because the main process releases the waiting messages on this signal.
		void window.electronAPI.notchReady();
		return () => {
			window.removeEventListener('blur', onBlur);
			removeMessage();
			removeCopy();
		};
	}, []);

	const onOverlayKey = useRef<(e: KeyboardEvent) => void>(() => {});
	onOverlayKey.current = (e) => {
		if (e.key === 'Escape') {
			e.stopPropagation();
			setLightboxId(null);
			clearPreview();
			return;
		}
		const plainKey = !e.ctrlKey && !e.altKey && !e.metaKey;
		if (lightbox && plainKey && e.key.toLowerCase() === 'c') {
			e.preventDefault();
			copyFullImage(lightbox.image);
		}
	};
	useEffect(() => {
		if (previewMode === 'off') return;
		const onKeyDown = (e: KeyboardEvent) => onOverlayKey.current(e);
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [previewMode]);

	/**
	 * Enlarging the window for a preview makes Chromium report mouse-leaves
	 * although the pointer never moved. Those are ignored; the next real
	 * movement settles where the pointer is.
	 */
	const lastPointer = useRef<{ x: number; y: number } | null>(null);
	const pointerStoodStill = (e: MouseEvent) =>
		lastPointer.current !== null &&
		Math.hypot(e.screenX - lastPointer.current.x, e.screenY - lastPointer.current.y) <= STILL_POINTER_PX;

	function leaveNotch() {
		pointerLeft();
		setHoveredEntryId(null);
		clearPreview();
	}

	function trackPointer(e: MouseEvent) {
		lastPointer.current = { x: e.screenX, y: e.screenY };
		const target = e.target as Element;
		if (pointerInside && !widgetRef.current?.contains(target)) {
			leaveNotch();
			return;
		}
		const overImage = target.closest?.('[data-image-id]')?.getAttribute('data-image-id');
		if (previewImageID && overImage !== previewImageID) endPreview(previewImageID);
		const now = Date.now();
		if (hoverCopyArmed && now - lastHoverCopyPing.current >= HOVER_COPY_PING_THROTTLE_MS) {
			lastHoverCopyPing.current = now;
			armHoverCopy(true);
		}
	}

	function openReply(entry: NotchHistoryEntry) {
		clearSent();
		clearPreview();
		beginReply(entry);
	}

	function toggleExpanded(id: string) {
		setExpandedIds((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	}

	const imageHandlers = {
		fullImages,
		onHover: (imageId: string) => {
			if (!replyOpen && !lightboxId) requestPreview(imageId);
		},
		onHoverEnd: (imageId: string, e: MouseEvent) => {
			if (previewImageID === imageId && pointerStoodStill(e)) return;
			endPreview(imageId);
		},
		onOpen: (group: string, image: IncomingImage) => {
			if (fullImages.get(image.id) === null) retry(group, image);
			clearPreview();
			setLightboxId(image.id);
		},
		onCopy: copyFullImage,
	};

	const view = cardOpen ? 'card' : newest ? 'rest' : 'hidden';
	const size =
		view === 'card'
			? { width: CARD_WIDTH, height: cardHeight }
			: { width: TAB.width, height: view === 'rest' ? TAB.height : 0 };

	return (
		<div className="notch-root" onMouseMove={trackPointer}>
			<div
				ref={widgetRef}
				data-testid="notch-widget"
				className={`notch-widget is-${view}`}
				style={size}
				role="region"
				aria-label="Messages"
				onMouseEnter={pointerEntered}
				onMouseLeave={(e) => {
					if (previewMode === 'hover' && pointerStoodStill(e)) return;
					leaveNotch();
				}}
			>
				<div className="notch-shape" aria-hidden="true" />
				<div className="notch-clip">
					<div className="notch-indicator" aria-hidden="true">
						{newest && <CountdownRing key={newest.id} receivedAt={newest.receivedAt} />}
						{unread && <span className="notch-unread-dot" data-testid="notch-unread-dot" />}
					</div>
					{(cardOpen || cardMounted) && (
						<div ref={cardRef} className="notch-card">
							{shownEntries.current.map((entry, index) => {
								const replying = replyingTo === entry.id;
								const sender = nameFor(entry);
								return (
									<NotchEntry
										key={entry.id}
										entry={entry}
										variant={index === 0 ? 'featured' : 'row'}
										name={entry.isOwn && entry.recipientMemberId ? `Me → ${counterpartFor(entry)}` : sender}
										avatar={resolveNotchAvatar(entry, state.circles, state.identity)}
										pulse={phase === 'full' && ui !== 'open' && !replyOpen}
										expanded={expandedIds.has(entry.id) || replying}
										copiedId={copiedId}
										images={imageHandlers}
										onToggle={() => toggleExpanded(entry.id)}
										onCopy={() => copyEntry(entry)}
										onReply={() => openReply(entry)}
										onHoverChange={(hovered) =>
											setHoveredEntryId((current) => (hovered ? entry.id : current === entry.id ? null : current))
										}
									>
										{replying && (
											<NotchReply
												key="reply"
												entryId={entry.id}
												draft={reply.draftFor(entry)}
												counterpart={counterpartFor(entry)}
												canBePrivate={!entry.isOwn || !!entry.recipientMemberId}
												sentLabel={sent?.entryId === entry.id ? sent.label : null}
												inputRef={replyInputRef}
												onText={(text) => reply.setText(entry, text)}
												onTogglePrivate={() => reply.togglePrivate(entry)}
												onSend={() => void reply.send(entry)}
												onCancel={closeReply}
											/>
										)}
									</NotchEntry>
								);
							})}
						</div>
					)}
				</div>
			</div>
			{lightbox ? (
				<ImagePreviewOverlay
					mode="lightbox"
					image={lightbox.image}
					full={fullImages.get(lightbox.image.id)}
					copied={copiedId === lightbox.image.id}
					onClose={() => setLightboxId(null)}
				/>
			) : (
				hoveredPreview && (
					<ImagePreviewOverlay mode="hover" image={hoveredPreview.image} full={fullImages.get(hoveredPreview.image.id)} />
				)
			)}
		</div>
	);
}
