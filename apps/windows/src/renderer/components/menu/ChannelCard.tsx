import { useEffect, useMemo, useRef } from 'react';
import { MAX_MESSAGE_CHARS } from '@munkel/shared-wire/message-limits';
import { MAX_IMAGES_PER_MESSAGE } from '@munkel/shared-wire/wire-constants';
import { AttachmentStrip } from '../AttachmentStrip';
import { Icon } from '../Icon';
import { RecipientChips } from './RecipientChips';
import { useCopyFeedback } from '../../lib/useCopyFeedback';
import { memberLabel } from '../../../shared/member-label';
import type { CircleState } from '../../../shared/types';
import type { ChannelComposer } from './useChannelComposers';

interface ChannelCardProps {
	circle: CircleState;
	selfMemberId?: string;
	composer: ChannelComposer;
	onLeave: () => void;
}

export function ChannelCard({ circle, selfMemberId, composer, onLeave }: ChannelCardProps) {
	const cardRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const [codeCopied, copyCode] = useCopyFeedback();
	const { message, recipient, imagePaths } = composer;
	const others = useMemo(
		() => circle.members.filter((m) => !selfMemberId || m.memberId !== selfMemberId),
		[circle.members, selfMemberId],
	);
	const target = others.find((m) => m.memberId === recipient);
	const hasDraft = message.trim().length > 0 || imagePaths.length > 0;
	const recipientLeft = recipient !== '' && !target;
	const justSent = composer.justSent && !hasDraft;

	useEffect(() => {
		if (recipientLeft && !hasDraft) composer.setRecipient('');
	}, [recipientLeft, hasDraft]);

	const canSend = hasDraft && !recipientLeft;
	const targetName = target ? memberLabel(target) : 'everyone';

	return (
		<div className="channel-card" ref={cardRef}>
			<div className="channel-header">
				<span
					className={`status-dot ${circle.isConnected ? 'status-dot-online' : 'status-dot-connecting'}`}
					role="img"
					aria-label={circle.isConnected ? 'Connected' : 'Connecting…'}
				/>
				<span className="channel-code">{circle.code}</span>
				<button
					type="button"
					className="icon-button"
					aria-label={`Copy channel code ${circle.code}`}
					data-testid={`copy-code-button-${circle.code}`}
					onClick={(e) => {
						e.stopPropagation();
						void copyCode(circle.code);
					}}
				>
					<Icon name={codeCopied ? 'check' : 'copy'} size={14} />
				</button>
				<button
					type="button"
					className="icon-button channel-leave"
					aria-label={`Leave channel ${circle.code}`}
					data-testid="leave-circle-button"
					onClick={onLeave}
				>
					<Icon name="leave" size={15} />
				</button>
			</div>

			<RecipientChips
				members={others}
				recipient={recipient}
				cardRef={cardRef}
				onRecipientChange={composer.setRecipient}
				onPick={() => inputRef.current?.focus()}
			/>

			<AttachmentStrip paths={imagePaths} onRemove={composer.removeImage} />

			<div className="channel-compose">
				<input
					ref={inputRef}
					className="frosted-field"
					data-testid="message-input"
					aria-label={`Message ${targetName}`}
					placeholder={recipientLeft ? 'Message…' : `Message ${targetName}…`}
					value={message}
					maxLength={MAX_MESSAGE_CHARS}
					onChange={(e) => composer.setMessage(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter' && !e.nativeEvent?.isComposing && !recipientLeft) void composer.send();
					}}
					onPaste={(e) => void composer.paste(e)}
				/>
				<button
					type="button"
					className="icon-button"
					data-testid="attach-images-button"
					aria-label="Attach images"
					disabled={imagePaths.length >= MAX_IMAGES_PER_MESSAGE}
					onClick={() => void composer.attachImages()}
				>
					<Icon name="paperclip" size={16} />
				</button>
				<button
					type="button"
					className="control-button send-button"
					data-testid="send-button"
					aria-label={justSent ? 'Sent' : `Send to ${targetName}`}
					disabled={!canSend && !justSent}
					onClick={() => {
						if (canSend) void composer.send();
					}}
				>
					<Icon name={justSent ? 'check' : 'send'} size={15} weight={justSent ? 2.4 : undefined} />
				</button>
			</div>

			{recipientLeft && hasDraft && (
				<p className="field-error" role="alert" data-testid="recipient-left">
					They went offline. Choose who gets this message.
				</p>
			)}
			{composer.error && (
				<p className="field-error" role="alert" data-testid="send-error">
					{composer.error}
				</p>
			)}
		</div>
	);
}
