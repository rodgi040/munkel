import { useEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { MAX_MESSAGE_CHARS, clampMessageText } from '@munkel/shared-wire/message-limits';
import { MAX_IMAGES_PER_MESSAGE } from '@munkel/shared-wire/wire-constants';
import { AttachmentStrip } from './AttachmentStrip';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { useAppStore } from '../store/app-store';
import { clipboardEventHasImage, pasteClipboardImage } from '../lib/clipboard-image';
import { buildPaletteRecipients, type PaletteRecipient } from '../lib/palette-recipients';
import { resolvePaletteStartIndex } from '../lib/resolve-palette-start-index';
import { useWindowHold } from '../lib/useWindowHold';
import { formatSkippedImages } from '../../shared/send-result';
import type { LastPaletteTarget } from '../../shared/types';

const OFFLINE_ERROR = 'Channel offline — message not sent.';
const NOTHING_REMEMBERED: LastPaletteTarget = { channel: null, member: null };

function nameOf(recipient: PaletteRecipient): string {
	return recipient.isEveryone ? `everyone in ${recipient.circleCode}` : recipient.label;
}

export default function PaletteWindow() {
	const { state, sendChat, sendImages, selectImages } = useAppStore();
	const [remembered, setRemembered] = useState<LastPaletteTarget | null>(null);
	const [selected, setSelected] = useState<PaletteRecipient | null>(null);
	const [message, setMessage] = useState('');
	const [imagePaths, setImagePaths] = useState<string[]>([]);
	const [sending, setSending] = useState(false);
	const [sendsInFlight, setSendsInFlight] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [closing, setClosing] = useState(false);
	const [openToken, setOpenToken] = useState(0);
	const selectionPendingRef = useRef(true);
	const imagePathsRef = useRef<string[]>([]);
	const sendingRef = useRef(false);
	const composeEpochRef = useRef(0);
	const inputRef = useRef<HTMLInputElement>(null);
	const selectedChipRef = useRef<HTMLButtonElement | null>(null);

	const recipients = useMemo(
		() => buildPaletteRecipients(state.circles, state.identity?.memberId),
		[state.circles, state.identity?.memberId],
	);
	const target = recipients.find((r) => r.id === selected?.id) ?? null;
	const hasDraft = message.trim().length > 0 || imagePaths.length > 0;
	const targetLeft = selected !== null && target === null && hasDraft;
	const canSend = target !== null && hasDraft && !sending;
	useWindowHold(hasDraft || sendsInFlight > 0 || error !== null);
	const hasDraftRef = useRef(hasDraft);
	hasDraftRef.current = hasDraft;
	const selectedIdRef = useRef<string | null>(null);
	selectedIdRef.current = selected?.id ?? null;
	const closedRef = useRef(false);
	const unsentNoticeRef = useRef<string | null>(null);

	useEffect(() => {
		imagePathsRef.current = imagePaths;
	}, [imagePaths]);

	function clearCompose() {
		composeEpochRef.current += 1;
		if (!sendingRef.current) {
			for (const path of imagePathsRef.current) void window.electronAPI.discardClipboardImage(path);
		}
		sendingRef.current = false;
		setSending(false);
		imagePathsRef.current = [];
		setMessage('');
		setImagePaths([]);
		setError(null);
	}

	useEffect(() => {
		void window.electronAPI
			.getLastPaletteTarget()
			.catch(() => NOTHING_REMEMBERED)
			.then(setRemembered);
		const removeShow = window.electronAPI.onPaletteShow(() => {
			closedRef.current = false;
			selectionPendingRef.current = true;
			setClosing(false);
			setOpenToken((n) => n + 1);
		});
		const removeHide = window.electronAPI.onPaletteHide(() => {
			closedRef.current = true;
			setClosing(true);
			clearCompose();
		});
		return () => {
			removeShow();
			removeHide();
		};
	}, []);

	useEffect(() => {
		inputRef.current?.focus();
	}, [openToken]);

	useEffect(() => {
		if (!selectionPendingRef.current || remembered === null || recipients.length === 0) return;
		selectionPendingRef.current = false;
		if (hasDraftRef.current) return;
		setSelected(recipients[resolvePaletteStartIndex(recipients, remembered)]);
	}, [openToken, remembered, recipients]);

	useEffect(() => {
		if (!selected || target || hasDraft || hasDraftRef.current || recipients.length === 0) return;
		setSelected(recipients[resolvePaletteStartIndex(recipients, { channel: selected.circleCode, member: null })]);
	}, [selected, target, hasDraft, recipients]);

	useEffect(() => {
		selectedChipRef.current?.scrollIntoView?.({ block: 'nearest' });
	}, [target?.id, openToken]);

	function select(recipient: PaletteRecipient) {
		selectionPendingRef.current = false;
		setSelected(recipient);
		setError(null);
		const next: LastPaletteTarget = { channel: recipient.circleCode, member: recipient.memberId ?? null };
		setRemembered(next);
		void window.electronAPI.setLastPaletteTarget(next);
	}

	function moveSelection(delta: number) {
		if (recipients.length === 0 || sending) return;
		const current = target
			? recipients.indexOf(target)
			: resolvePaletteStartIndex(recipients, selected ? { channel: selected.circleCode, member: null } : NOTHING_REMEMBERED);
		const next = target ? Math.min(Math.max(current + delta, 0), recipients.length - 1) : current;
		select(recipients[next]);
	}

	function close() {
		void window.electronAPI.hideWindow();
	}

	function handleInputKeyDown(e: KeyboardEvent<HTMLInputElement>) {
		if (e.nativeEvent?.isComposing) return;
		const hasModifier = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;
		switch (e.key) {
			case 'Escape':
				close();
				return;
			case 'Enter':
				void handleSend();
				return;
			case 'ArrowDown':
			case 'ArrowUp':
				if (hasModifier) return;
				e.preventDefault();
				moveSelection(e.key === 'ArrowDown' ? 1 : -1);
				return;
			case 'ArrowRight':
			case 'ArrowLeft':
				if (hasModifier || message !== '') return;
				e.preventDefault();
				moveSelection(e.key === 'ArrowRight' ? 1 : -1);
		}
	}

	function handlePanelKeyDown(e: KeyboardEvent<HTMLDivElement>) {
		if (e.target === inputRef.current) return;
		if (e.key === 'Escape') close();
		else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) inputRef.current?.focus();
	}

	async function handleAttachImages() {
		const epoch = composeEpochRef.current;
		setError(null);
		try {
			const paths = await selectImages();
			if (paths && paths.length > 0 && composeEpochRef.current === epoch) {
				setImagePaths((prev) => [...prev, ...paths].slice(0, MAX_IMAGES_PER_MESSAGE));
			}
		} catch (err) {
			console.error('[palette] select images failed', err);
		} finally {
			inputRef.current?.focus();
		}
	}

	function handleRemoveImage(index: number) {
		const path = imagePaths[index];
		if (path) void window.electronAPI.discardClipboardImage(path);
		setImagePaths((prev) => prev.filter((_, i) => i !== index));
		inputRef.current?.focus();
	}

	async function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
		if (!clipboardEventHasImage(e) || imagePaths.length >= MAX_IMAGES_PER_MESSAGE || sending) return;
		const fallbackText = e.clipboardData?.getData('text/plain') ?? '';
		const start = e.currentTarget?.selectionStart ?? null;
		const end = e.currentTarget?.selectionEnd ?? start;
		const epoch = composeEpochRef.current;
		e.preventDefault();
		const path = await pasteClipboardImage();
		if (path) {
			if (composeEpochRef.current !== epoch) {
				void window.electronAPI.discardClipboardImage(path);
				return;
			}
			setImagePaths((prev) => [...prev, path].slice(0, MAX_IMAGES_PER_MESSAGE));
		} else if (fallbackText) {
			setMessage((prev) =>
				clampMessageText(
					start === null ? prev + fallbackText : prev.slice(0, start) + fallbackText + prev.slice(end ?? start),
				),
			);
		}
	}

	function recoverFailedSend(recipient: PaletteRecipient, text: string, paths: string[], reason: string) {
		const targetUntouched = closedRef.current || selectedIdRef.current === recipient.id;
		if (hasDraftRef.current || !targetUntouched) {
			for (const path of paths) void window.electronAPI.discardClipboardImage(path);
			unsentNoticeRef.current = `Your last message to ${nameOf(recipient)} was not sent.`;
			setError(unsentNoticeRef.current);
			return;
		}
		hasDraftRef.current = true;
		imagePathsRef.current = paths;
		setMessage(text);
		setImagePaths(paths);
		setSelected(recipient);
		setError(reason);
	}

	async function handleSend() {
		if (!canSend || !target) return;
		const text = message.trim();
		const paths = imagePaths;
		const epoch = composeEpochRef.current;
		select(target);
		unsentNoticeRef.current = null;
		sendingRef.current = true;
		setSending(true);
		setSendsInFlight((count) => count + 1);
		const result =
			paths.length > 0
				? await sendImages(target.circleCode, paths, text, target.memberId)
				: await sendChat(target.circleCode, text, target.memberId);
		setSendsInFlight((count) => count - 1);

		if (composeEpochRef.current !== epoch) {
			if (!result.ok) recoverFailedSend(target, text, paths, result.error ?? OFFLINE_ERROR);
			return;
		}
		sendingRef.current = false;
		setSending(false);
		if (!result.ok) {
			setError(result.error ?? OFFLINE_ERROR);
			return;
		}
		imagePathsRef.current = [];
		clearCompose();
		const notice = unsentNoticeRef.current ?? (result.skipped?.length ? formatSkippedImages(result.skipped) : null);
		if (notice) setError(notice);
		else close();
	}

	const targetName = target === null ? null : nameOf(target);

	return (
		<div
			className="palette-stage"
			data-testid="palette-stage"
			onMouseDown={(e) => {
				if (e.target === e.currentTarget) close();
			}}
		>
			<div
				key={openToken}
				className={`palette${closing ? ' palette-closing' : ''}`}
				data-testid="palette"
				onKeyDown={handlePanelKeyDown}
				onMouseDown={(e) => {
					if (e.target !== inputRef.current) e.preventDefault();
				}}
			>
				{recipients.length === 0 ? (
					<p className="palette-empty">Join a channel to send.</p>
				) : (
					<div className="palette-list" role="radiogroup" aria-label="Recipient">
						{state.circles.map((circle) => (
							<section key={circle.code} role="group" className="palette-channel" aria-label={circle.code}>
								<header className="palette-channel-header">
									<span
										className={`status-dot ${circle.isConnected ? 'status-dot-online' : 'status-dot-connecting'}`}
										role="img"
										aria-label={circle.isConnected ? 'Connected' : 'Connecting…'}
									/>
									<span className="palette-channel-code">{circle.code}</span>
								</header>
								<div className="palette-targets">
									{recipients
										.filter((r) => r.circleCode === circle.code)
										.map((r) => (
											<TargetChip
												key={r.id}
												recipient={r}
												selected={r.id === target?.id}
												chipRef={(node) => {
													if (r.id === target?.id) selectedChipRef.current = node;
												}}
												onSelect={() => {
													if (!sending) select(r);
													inputRef.current?.focus();
												}}
											/>
										))}
								</div>
							</section>
						))}
					</div>
				)}

				<p className="sr-only" role="status" data-testid="palette-announcement">
					{targetName && `To ${targetName}`}
				</p>

				<div className="palette-composer">
					<AttachmentStrip paths={imagePaths} disabled={sending} onRemove={handleRemoveImage} />
					<div className="palette-compose-row">
						<button
							type="button"
							className="icon-button"
							data-testid="attach-images-button"
							aria-label="Attach images"
							disabled={imagePaths.length >= MAX_IMAGES_PER_MESSAGE || sending || target === null}
							onClick={() => void handleAttachImages()}
						>
							<Icon name="paperclip" size={16} weight={1.6} />
						</button>
						<input
							ref={inputRef}
							className="palette-input"
							data-testid="message-input"
							aria-label={targetName ? `Message ${targetName}` : 'Message'}
							placeholder={targetName ? `Message ${targetName}…` : 'Message…'}
							value={message}
							maxLength={MAX_MESSAGE_CHARS}
							readOnly={recipients.length === 0 || sending}
							autoFocus
							onChange={(e) => {
								setMessage(clampMessageText(e.target.value));
								if (error) setError(null);
							}}
							onKeyDown={handleInputKeyDown}
							onPaste={(e) => void handlePaste(e)}
						/>
						<button
							type="button"
							className="icon-button palette-send"
							data-testid="send-button"
							aria-label="Send"
							disabled={!canSend}
							onClick={() => void handleSend()}
						>
							<Icon name="send" size={17} />
						</button>
					</div>
					{targetLeft && (
						<p className="field-error" role="alert" data-testid="recipient-left">
							{selected.label} went offline. Choose who gets this message.
						</p>
					)}
					{error && (
						<p className="field-error" role="alert" data-testid="send-error">
							{error}
						</p>
					)}
				</div>
			</div>
		</div>
	);
}

interface TargetChipProps {
	recipient: PaletteRecipient;
	selected: boolean;
	chipRef: (node: HTMLButtonElement | null) => void;
	onSelect: () => void;
}

function TargetChip({ recipient, selected, chipRef, onSelect }: TargetChipProps) {
	return (
		<button
			ref={chipRef}
			type="button"
			role="radio"
			aria-checked={selected}
			tabIndex={-1}
			className={`palette-target${selected ? ' selected' : ''}`}
			data-testid={`palette-target-${recipient.id}`}
			onClick={onSelect}
		>
			{recipient.member ? (
				<Avatar
					name={recipient.label}
					size={18}
					imageBase64={recipient.member.avatar}
					imageURL={recipient.member.avatarURL}
					status={recipient.member.status}
				/>
			) : (
				<span className="palette-target-globe">
					<Icon name="globe" size={14} weight={1.5} />
				</span>
			)}
			<span className="palette-target-label">{recipient.label}</span>
		</button>
	);
}
