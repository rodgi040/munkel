import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { useAppStore } from '../store/app-store';
import { pasteClipboardImage } from '../lib/clipboard-image';
import { findHistoryImage, resolveNotchPreviewMode } from '../lib/resolve-notch-preview-owner';
import { resolveNotchAvatar, resolveNotchRecipient, resolveNotchSender } from '../lib/resolve-notch-sender';
import { useFullImages } from '../lib/useFullImages';
import { useImagePreview } from '../lib/useImagePreview';
import { useNotchCopy } from '../lib/useNotchCopy';
import { useNotchLifecycle, type NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { useNotchReply } from '../lib/useNotchReply';
import type { IncomingImage } from '../../shared/types';
import { CountdownRing } from './CountdownRing';
import ImagePreviewOverlay from './ImagePreviewOverlay';
import { NotchHistory } from './NotchHistory';
import { NotchMessage } from './NotchMessage';
import { NotchReply, SentConfirmation } from './NotchReply';
import { NotchTeaser } from './NotchTeaser';

type NotchView = 'hidden' | 'strip' | 'teaser' | 'card';

export const NOTCH_HEIGHT = { hidden: -24, strip: 33, teaser: 58, imageTeaser: 69 } as const;
export const NOTCH_COLLAPSE_MS = 320;

const HOVER_COPY_PING_THROTTLE_MS = 1_000;
const REPLY_FOCUS_DELAY_MS = 80;
const STILL_POINTER_PX = 2;

function useMeasuredHeight(mounted: boolean) {
	const ref = useRef<HTMLDivElement>(null);
	const [height, setHeight] = useState<number>(NOTCH_HEIGHT.teaser);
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

function useViewTransition(view: NotchView): { from: NotchView; leaving: NotchView | null } {
	const [transition, setTransition] = useState<{ view: NotchView; from: NotchView; leaving: NotchView | null }>({
		view,
		from: 'hidden',
		leaving: null,
	});
	if (transition.view !== view) setTransition({ view, from: transition.view, leaving: transition.view });
	const { leaving } = transition;
	useEffect(() => {
		if (leaving === null) return;
		const timer = setTimeout(() => setTransition((current) => ({ ...current, leaving: null })), NOTCH_COLLAPSE_MS);
		return () => clearTimeout(timer);
	}, [view, leaving]);
	return transition.view === view ? transition : { from: transition.view, leaving: transition.view };
}

export default function NotchWidget() {
	const { sendChat, sendImages, selectImages, state } = useAppStore();
	const widgetRef = useRef<HTMLDivElement>(null);
	const replyInputRef = useRef<HTMLInputElement>(null);

	const [historyExpanded, setHistoryExpanded] = useState(false);
	const [hoveredEntryId, setHoveredEntryId] = useState<string | null>(null);
	const [lightboxId, setLightboxId] = useState<string | null>(null);
	const { previewImageID, hoveredImageID, requestPreview, endPreview, clearPreview } = useImagePreview();
	const { copiedId, copyText, copyImage } = useNotchCopy();

	const reset = useCallback(() => {
		setHistoryExpanded(false);
		setHoveredEntryId(null);
		setLightboxId(null);
		clearPreview();
	}, [clearPreview]);

	const hasDraft = useRef<(entryId: string) => boolean>(() => false);
	const lifecycle = useNotchLifecycle({
		onNotchHide: reset,
		held: lightboxId !== null,
		hasDraft: (entryId) => hasDraft.current(entryId),
	});
	const { history, newest, featured, phase, ui, pointerInside, replyOpen, replyingTo } = lifecycle;
	const { openReply: beginReply, closeReply, onNotchMessage, pointerEntered, pointerLeft } = lifecycle;
	const cardOpen = newest !== null && (ui === 'open' || replyOpen);
	const shownEntries = useMemo(() => {
		if (!cardOpen) return [];
		return historyExpanded ? history : history.filter((entry) => entry === featured);
	}, [cardOpen, historyExpanded, history, featured]);
	const { fullImages, retry } = useFullImages(history, shownEntries);

	const nameFor = (entry: NotchHistoryEntry) => resolveNotchSender(entry, state.circles, state.identity);
	const recipientFor = (entry: NotchHistoryEntry) =>
		entry.isOwn ? (resolveNotchRecipient(entry, state.circles) ?? null) : null;
	const counterpartFor = (entry: NotchHistoryEntry) => resolveNotchRecipient(entry, state.circles) ?? nameFor(entry);
	const labelFor = (entry: NotchHistoryEntry) => {
		const recipient = recipientFor(entry);
		return recipient ? `${nameFor(entry)} → ${recipient}` : nameFor(entry);
	};

	const replyingToRef = useRef(replyingTo);
	replyingToRef.current = replyingTo;
	const reply = useNotchReply({
		history,
		sendChat,
		sendImages,
		counterpartFor,
		inMultipleChannels: state.circles.length > 1,
		onDone: (entryId) => {
			if (replyingToRef.current === entryId) closeReply({ andCollapse: true });
		},
	});
	const { sent, clearSent } = reply;
	hasDraft.current = reply.hasDraft;

	const lightbox = findHistoryImage(history, lightboxId);
	const hoveredPreview = findHistoryImage(history, previewImageID);
	const previewMode = resolveNotchPreviewMode({ lightbox, hovered: hoveredPreview });
	useEffect(() => {
		void window.electronAPI.notchSetPreviewMode(previewMode);
	}, [previewMode]);
	useEffect(() => {
		if (lightboxId && !lightbox) setLightboxId(null);
	}, [lightboxId, lightbox]);

	const view: NotchView = cardOpen ? 'card' : newest === null ? 'hidden' : phase === 'full' ? 'teaser' : 'strip';
	const { from, leaving } = useViewTransition(view);
	const cardMounted = view === 'card' || leaving === 'card';
	const teaserMounted = view === 'teaser' || leaving === 'teaser';

	const shown = useRef<{ featured: NotchHistoryEntry; older: NotchHistoryEntry[] } | null>(null);
	const older = useMemo(() => history.filter((entry) => entry.id !== featured?.id), [featured, history]);
	if (featured && view !== 'hidden') shown.current = { featured, older };
	const { ref: cardRef, height: cardHeight } = useMeasuredHeight(cardMounted);

	useEffect(() => {
		if (cardOpen) return;
		setHistoryExpanded(false);
		setHoveredEntryId(null);
		clearPreview();
	}, [cardOpen, clearPreview]);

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
			if (replyingTo === sent.entryId) closeReply();
		}
		onNotchMessage(message);
	};

	const checkPointer = useRef<Parameters<typeof window.electronAPI.onNotchPointerCheck>[0]>(() => {});
	checkPointer.current = ({ x, y }) => {
		const inside = !!widgetRef.current?.contains(document.elementFromPoint(x, y));
		if (pointerInside && !inside) leaveNotch();
	};

	const pickingImages = useRef(false);
	const closeOnBlur = useRef(() => {});
	closeOnBlur.current = () => {
		if (pickingImages.current) return;
		closeReply();
		setLightboxId(null);
	};

	useEffect(() => {
		const onBlur = () => closeOnBlur.current();
		window.addEventListener('blur', onBlur);
		const removeMessage = window.electronAPI.onNotchMessage((message) => onIncoming.current(message));
		const removeCopy = window.electronAPI.onNotchCopyHovered(() => copyHovered.current());
		const removePointerCheck = window.electronAPI.onNotchPointerCheck((pointer) => checkPointer.current(pointer));
		void window.electronAPI.rendererReady();
		return () => {
			window.removeEventListener('blur', onBlur);
			removeMessage();
			removeCopy();
			removePointerCheck();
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
		window.addEventListener('keydown', onKeyDown, { capture: true });
		return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
	}, [previewMode]);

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
		if (previewMode !== 'off' && pointerStoodStill(e)) return;
		lastPointer.current = { x: e.screenX, y: e.screenY };
		const target = e.target as Element;
		if (pointerInside && widgetRef.current && !widgetRef.current.contains(target)) {
			leaveNotch();
			return;
		}
		const overImage = target.closest('[data-image-id]')?.getAttribute('data-image-id') ?? null;
		if (overImage !== hoveredImageID) {
			if (overImage && !replyOpen && !lightboxId) requestPreview(overImage);
			else if (hoveredImageID) endPreview(hoveredImageID);
		}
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

	async function pickImages(entry: NotchHistoryEntry) {
		pickingImages.current = true;
		try {
			const paths = await selectImages();
			if (paths?.length) reply.addImages(entry, paths);
		} catch (err) {
			console.error('[notch] select images failed', err);
		} finally {
			pickingImages.current = false;
			replyInputRef.current?.focus();
		}
	}

	const pendingPaste = useRef<Promise<boolean> | null>(null);
	async function attachClipboardImage(entry: NotchHistoryEntry): Promise<boolean> {
		const path = await pasteClipboardImage();
		if (path) reply.addImages(entry, [path]);
		return path !== null;
	}
	function pasteImage(entry: NotchHistoryEntry) {
		const paste = attachClipboardImage(entry);
		pendingPaste.current = paste;
		void paste.finally(() => {
			if (pendingPaste.current === paste) pendingPaste.current = null;
		});
	}

	async function sendReply(entry: NotchHistoryEntry) {
		const imageArrived = pendingPaste.current ? await pendingPaste.current : true;
		if (imageArrived) await reply.send(entry);
	}

	const imageHandlers = {
		fullImages,
		onOpen: (group: string, image: IncomingImage) => {
			if (fullImages.get(image.id) === null) retry(group, image);
			clearPreview();
			setLightboxId(image.id);
		},
		onCopy: copyFullImage,
	};

	const teaserHeight = featured?.images?.length ? NOTCH_HEIGHT.imageTeaser : NOTCH_HEIGHT.teaser;
	const height = view === 'card' ? cardHeight : view === 'teaser' ? teaserHeight : NOTCH_HEIGHT[view];
	const content = shown.current;
	const replyTarget = content && replyingTo === content.featured.id ? content.featured : null;

	return (
		<div className="notch-root" onMouseMove={trackPointer}>
			<span className={`notch-ear notch-ear-left is-${view}`} aria-hidden="true" />
			<span className={`notch-ear notch-ear-right is-${view}`} aria-hidden="true" />
			<div
				ref={widgetRef}
				data-testid="notch-widget"
				className={`notch-widget is-${view} from-${from}`}
				style={{ '--notch-height': `${height}px` } as CSSProperties}
				role="region"
				aria-label="Messages"
				onMouseEnter={pointerEntered}
				onMouseLeave={(e) => {
					if (previewMode === 'hover' && pointerStoodStill(e)) return;
					leaveNotch();
				}}
			>
				<div className="notch-clip">
					<div className="notch-content">
						{view === 'strip' && newest && <CountdownRing key={newest.id} receivedAt={newest.receivedAt} />}
						{teaserMounted && content && (
							<NotchTeaser
								key={`teaser-${content.featured.id}`}
								entry={content.featured}
								name={nameFor(content.featured)}
								avatar={resolveNotchAvatar(content.featured, state.circles, state.identity)}
								opening={from === 'hidden' && leaving !== null}
								copied={copiedId === content.featured.id}
								onCopy={() => copyEntry(content.featured)}
								onOpen={() => openReply(content.featured)}
							/>
						)}
						{cardMounted && content && (
							<div ref={cardRef} className="notch-card">
								<NotchMessage
									key={content.featured.id}
									entry={content.featured}
									name={nameFor(content.featured)}
									recipient={recipientFor(content.featured)}
									avatar={resolveNotchAvatar(content.featured, state.circles, state.identity)}
									copiedId={copiedId}
									images={imageHandlers}
									unfolding={leaving !== null}
									replying={replyTarget !== null}
									onCopy={() => copyEntry(content.featured)}
									onReply={() => openReply(content.featured)}
								>
									{replyTarget && sent?.entryId === replyTarget.id && (
										<SentConfirmation entryId={replyTarget.id} label={sent.label} />
									)}
									{replyTarget && sent?.entryId !== replyTarget.id && (
										<NotchReply
											draft={reply.draftFor(replyTarget)}
											counterpart={counterpartFor(replyTarget)}
											canBePrivate={!replyTarget.isOwn || !!replyTarget.recipientMemberId}
											inputRef={replyInputRef}
											onText={(text) => reply.setText(replyTarget, text)}
											onTogglePrivate={() => reply.togglePrivate(replyTarget)}
											onPickImages={() => void pickImages(replyTarget)}
											onPasteImage={() => pasteImage(replyTarget)}
											onRemoveImage={(path) => {
												reply.removeImage(replyTarget, path);
												replyInputRef.current?.focus();
											}}
											onSend={() => void sendReply(replyTarget)}
											onCancel={closeReply}
										/>
									)}
								</NotchMessage>
								{content.older.length > 0 && (
									<NotchHistory
										entries={content.older}
										expanded={historyExpanded}
										copiedId={copiedId}
										images={imageHandlers}
										labelFor={labelFor}
										hasDraft={(entry) => reply.hasDraft(entry.id)}
										onResume={openReply}
										onToggle={() => setHistoryExpanded((expanded) => !expanded)}
										onCopy={copyEntry}
										onHoverChange={(entry, hovered) =>
											setHoveredEntryId((current) => (hovered ? entry.id : current === entry.id ? null : current))
										}
									/>
								)}
							</div>
						)}
					</div>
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
