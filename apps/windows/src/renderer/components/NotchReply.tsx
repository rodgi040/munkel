import { useEffect, useRef, useState, type ClipboardEvent, type Ref } from 'react';
import { MAX_MESSAGE_CHARS } from '@munkel/shared-wire/message-limits';
import { MAX_IMAGES_PER_MESSAGE } from '@munkel/shared-wire/wire-constants';
import { clipboardEventHasImage } from '../lib/clipboard-image';
import type { ReplyDraft } from '../lib/useNotchReply';
import { Icon } from './Icon';

export interface NotchReplyProps {
	draft: ReplyDraft;
	counterpart: string;
	canBePrivate: boolean;
	inputRef: Ref<HTMLInputElement>;
	onText: (text: string) => void;
	onTogglePrivate: () => void;
	onPickImages: () => void;
	onPasteImage: () => void;
	onRemoveImage: (path: string) => void;
	onSend: () => void;
	onCancel: () => void;
}

export function SentConfirmation({ entryId, label }: { entryId: string; label: string }) {
	return (
		<div className="sent-confirmation" data-testid={`sent-confirmation-${entryId}`} role="status" aria-live="polite">
			<Icon name="check-circle" size={14} />
			{label}
		</div>
	);
}

function StagedImage({ path, onRemove }: { path: string; onRemove: () => void }) {
	const [preview, setPreview] = useState<string | null>(null);
	useEffect(() => {
		let live = true;
		window.electronAPI.getImagePreview(path).then(
			(dataUrl) => {
				if (live) setPreview(dataUrl);
			},
			() => {},
		);
		return () => {
			live = false;
		};
	}, [path]);

	return (
		<button type="button" className="staged-image" aria-label="Remove image" onClick={onRemove}>
			{preview && <img src={preview} alt="" draggable={false} />}
			<span className="staged-remove">
				<Icon name="close" size={7} weight={4} />
			</span>
		</button>
	);
}

export function NotchReply(props: NotchReplyProps) {
	const { draft } = props;
	const errorRef = useRef<HTMLParagraphElement>(null);
	const canAttach = draft.images.length < MAX_IMAGES_PER_MESSAGE && !draft.sending;
	useEffect(() => {
		errorRef.current?.scrollIntoView?.({ block: 'nearest' });
	}, [draft.error]);

	function paste(e: ClipboardEvent<HTMLInputElement>) {
		if (!canAttach || !clipboardEventHasImage(e)) return;
		e.preventDefault();
		props.onPasteImage();
	}

	return (
		<div
			className="reply"
			onMouseDown={(e) => {
				if ((e.target as Element).tagName !== 'INPUT') e.preventDefault();
			}}
			onKeyDown={(e) => {
				if (e.key === 'Escape' && !e.nativeEvent?.isComposing) props.onCancel();
			}}
		>
			{draft.images.length > 0 && (
				<div className="staged-images">
					{draft.images.map((path) => (
						<StagedImage key={path} path={path} onRemove={() => props.onRemoveImage(path)} />
					))}
				</div>
			)}
			<div className="reply-field">
				<button
					type="button"
					className="reply-button"
					disabled={!props.canBePrivate}
					onClick={props.onTogglePrivate}
					aria-label={draft.isPrivate ? 'Private reply' : 'Reply to all'}
					aria-pressed={draft.isPrivate}
				>
					<Icon name={draft.isPrivate ? 'lock' : 'globe'} size={13} />
				</button>
				<button
					type="button"
					className="reply-button"
					disabled={!canAttach}
					onClick={props.onPickImages}
					aria-label="Attach images"
				>
					<Icon name="paperclip" size={13} />
				</button>
				<input
					ref={props.inputRef}
					className="reply-input"
					aria-label="Reply"
					placeholder={draft.isPrivate ? `Private to ${props.counterpart}…` : 'Reply to all…'}
					value={draft.text}
					maxLength={MAX_MESSAGE_CHARS}
					readOnly={draft.sending}
					onChange={(e) => props.onText(e.target.value)}
					onPaste={paste}
					onKeyDown={(e) => {
						if (e.nativeEvent?.isComposing) return;
						if (e.key === 'Enter') props.onSend();
					}}
				/>
			</div>
			{draft.error && (
				<p ref={errorRef} className="reply-error" role="alert">
					{draft.error}
				</p>
			)}
		</div>
	);
}
