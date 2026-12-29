import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { shouldOpenReplyOnMessageClick } from '../lib/should-open-reply-on-message-click';
import { firstUrl } from '../lib/url-tokens';
import type { NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { Avatar } from './Avatar';
import { CopyGlyph } from './CopyGlyph';
import { ImageGrid, type NotchImageHandlers } from './ImageGrid';
import { LinkPreviewCard } from './LinkPreviewCard';
import { MessageHeader } from './MessageHeader';
import { MessageText } from './MessageText';

export interface NotchMessageProps {
	entry: NotchHistoryEntry;
	name: string;
	recipient: string | null;
	avatar: { imageBase64?: string; imageURL?: string };
	copiedId: string | null;
	images: NotchImageHandlers;
	unfolding: boolean;
	replying: boolean;
	onCopy: () => void;
	onReply: () => void;
	children?: ReactNode;
}

export function NotchMessage(props: NotchMessageProps) {
	const { entry, name, recipient, avatar, copiedId, images, unfolding, replying, onCopy, onReply } = props;
	const [entrance] = useState(unfolding ? '' : ' enter-message');
	const pointerDown = useRef<{ x: number; y: number } | null>(null);
	const hasImages = !!entry.images?.length;
	const url = useMemo(() => (hasImages ? null : firstUrl(entry.text)), [entry.text, hasImages]);
	const header = <MessageHeader entry={entry} name={name} recipient={recipient} />;

	function replyFromClick(e: MouseEvent<HTMLDivElement>) {
		const down = pointerDown.current;
		const selection = window.getSelection?.();
		const open = shouldOpenReplyOnMessageClick({
			replying,
			hasTextSelection: !!selection?.toString() && e.currentTarget.contains(selection.anchorNode),
			pointerMovedPx: down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 0,
		});
		if (open) onReply();
	}

	return (
		<div className={`history-entry history-entry-featured${entrance}`} data-testid={`history-entry-${entry.id}`}>
			<div
				className={hasImages ? 'message message-with-images' : 'message'}
				onPointerDown={(e) => {
					pointerDown.current = { x: e.clientX, y: e.clientY };
				}}
				onClick={replyFromClick}
			>
				<Avatar name={name} size={hasImages ? 18 : 34} {...avatar} />
				{hasImages ? (
					<>
						{header}
						<ImageGrid entry={entry} copiedId={copiedId} images={images} />
						{entry.text && <MessageText className="message-caption" text={entry.text} />}
					</>
				) : (
					<div className="message-body">
						{header}
						<MessageText text={entry.text} />
						{url && <LinkPreviewCard key={url} url={url} />}
					</div>
				)}
			</div>
			{entry.text && (
				<CopyGlyph className="message-copy" copied={copiedId === entry.id} label="Copy message" onCopy={onCopy} />
			)}
			{!replying && (
				<button type="button" className="sr-only" aria-label="Reply" onClick={onReply}>
					Reply
				</button>
			)}
			{props.children}
		</div>
	);
}
