import { useEffect, useRef, type Ref } from 'react';
import { MAX_MESSAGE_CHARS } from '@munkel/shared-wire/message-limits';
import type { ReplyDraft } from '../lib/useNotchReply';
import { Icon } from './Icon';

export interface NotchReplyProps {
	entryId: string;
	draft: ReplyDraft;
	counterpart: string;
	canBePrivate: boolean;
	sentLabel: string | null;
	inputRef: Ref<HTMLInputElement>;
	onText: (text: string) => void;
	onTogglePrivate: () => void;
	onSend: () => void;
	onCancel: () => void;
}

export function NotchReply(props: NotchReplyProps) {
	const { draft } = props;
	const errorRef = useRef<HTMLParagraphElement>(null);
	useEffect(() => {
		errorRef.current?.scrollIntoView?.({ block: 'nearest' });
	}, [draft.error]);

	if (props.sentLabel) {
		return (
			<div
				className="sent-confirmation"
				data-testid={`sent-confirmation-${props.entryId}`}
				role="status"
				aria-live="polite"
				aria-label={props.sentLabel}
			>
				<Icon name="check-circle" size={14} />
				{props.sentLabel}
			</div>
		);
	}

	return (
		<div className="reply">
			<div className="reply-field">
				<button
					type="button"
					className="channel-toggle"
					disabled={!props.canBePrivate}
					onClick={props.onTogglePrivate}
					aria-label={draft.isPrivate ? 'Private reply' : 'Reply to all'}
					aria-pressed={draft.isPrivate}
				>
					<Icon name={draft.isPrivate ? 'lock' : 'globe'} size={13} />
				</button>
				<input
					ref={props.inputRef}
					className="reply-input"
					aria-label="Reply"
					placeholder={draft.isPrivate ? `Private to ${props.counterpart}…` : 'Reply to all…'}
					value={draft.text}
					maxLength={MAX_MESSAGE_CHARS}
					onChange={(e) => props.onText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') props.onSend();
						if (e.key === 'Escape') props.onCancel();
					}}
				/>
				<button
					type="button"
					className="reply-send"
					disabled={!draft.text.trim() || draft.sending}
					onClick={props.onSend}
					aria-label="Send"
				>
					<Icon name="send" size={13} />
				</button>
			</div>
			{draft.error && (
				<p ref={errorRef} className="reply-error" role="alert">
					{draft.error}
				</p>
			)}
		</div>
	);
}
