import { useRef, type MouseEvent, type ReactNode } from 'react';
import type { IncomingImage } from '../../shared/types';
import { normalizeSafeImageMime } from '../../shared/image-mime';
import { shouldOpenReplyOnMessageClick } from '../lib/should-open-reply-on-message-click';
import type { FullImages } from '../lib/useFullImages';
import type { NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { MessageText } from './MessageText';

const MAX_GRID_COLUMNS = 4;

export interface NotchImageHandlers {
	fullImages: FullImages;
	onHover: (imageId: string) => void;
	onHoverEnd: (imageId: string, e: MouseEvent) => void;
	onOpen: (group: string, image: IncomingImage) => void;
	onCopy: (image: IncomingImage) => void;
}

export interface NotchEntryProps {
	entry: NotchHistoryEntry;
	variant: 'featured' | 'row';
	name: string;
	avatar: { imageBase64?: string; imageURL?: string };
	pulse: boolean;
	expanded: boolean;
	copiedId: string | null;
	images: NotchImageHandlers;
	onToggle: () => void;
	onCopy: () => void;
	onReply: () => void;
	onHoverChange: (hovered: boolean) => void;
	/** The reply field, kept in the same place for both variants so it survives a switch while typing. */
	children?: ReactNode;
}

function CopyButton({ copied, className, testId, label, onCopy }: {
	copied: boolean;
	className: string;
	testId?: string;
	label: string;
	onCopy: () => void;
}) {
	return (
		<button
			type="button"
			className={copied ? `${className} is-copied` : className}
			data-testid={testId}
			aria-label={copied ? 'Copied' : label}
			onClick={(e) => {
				e.stopPropagation();
				onCopy();
			}}
		>
			<Icon name={copied ? 'check' : 'copy'} size={11} weight={copied ? 3 : 2.2} />
		</button>
	);
}

function EntryActions({ entry, copiedId, onCopy, onReply }: Pick<NotchEntryProps, 'entry' | 'copiedId' | 'onCopy' | 'onReply'>) {
	return (
		<div className={copiedId === entry.id ? 'entry-actions is-visible' : 'entry-actions'}>
			<button
				type="button"
				className="round-button reply-button"
				aria-label="Reply"
				onClick={(e) => {
					e.stopPropagation();
					onReply();
				}}
			>
				<Icon name="reply" size={11} weight={2.4} />
			</button>
			{entry.text && (
				<CopyButton
					copied={copiedId === entry.id}
					className="round-button copy-button"
					label="Copy message"
					onCopy={onCopy}
				/>
			)}
		</div>
	);
}

function ImageGrid({ entry, copiedId, images }: Pick<NotchEntryProps, 'entry' | 'copiedId' | 'images'>) {
	const all = entry.images ?? [];
	const columns = Math.min(MAX_GRID_COLUMNS, all.length);
	return (
		<div
			className={all.length === 1 ? 'image-grid image-grid-single' : 'image-grid'}
			style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
		>
			{all.map((image, index) => {
				const full = images.fullImages.get(image.id);
				return (
					<div key={image.id} className="image-cell" data-image-id={image.id}>
						<button
							type="button"
							className="image-open"
							aria-label={all.length === 1 ? 'Open image' : `Open image ${index + 1} of ${all.length}`}
							onMouseEnter={() => images.onHover(image.id)}
							onMouseLeave={(e) => images.onHoverEnd(image.id, e)}
							onClick={() => images.onOpen(entry.group, image)}
						>
							<img
								className="image-preview-thumb"
								src={
									full
										? `data:${normalizeSafeImageMime(full.mime)};base64,${full.data}`
										: `data:image/avif;base64,${image.thumb}`
								}
								alt=""
							/>
						</button>
						{full === undefined && <span className="image-cell-spinner" aria-hidden="true" />}
						{full === null && (
							<span className="image-cell-failed" role="img" aria-label="Full size not available">
								<Icon name="warning" size={12} />
							</span>
						)}
						<CopyButton
							copied={copiedId === image.id}
							className="round-button image-thumb-copy-button"
							testId={`image-thumb-copy-${image.id}`}
							label="Copy image"
							onCopy={() => images.onCopy(image)}
						/>
					</div>
				);
			})}
		</div>
	);
}

/** Globe: everyone in the channel saw this. Lock: only you did. */
function AudienceIcon({ entry, size }: { entry: NotchHistoryEntry; size: number }) {
	return (
		<span className="audience" role="img" aria-label={entry.isDirect ? 'Private' : 'To everyone'}>
			<Icon name={entry.isDirect ? 'lock' : 'globe'} size={size} weight={2} />
		</span>
	);
}

function MessageMeta({ entry, name }: Pick<NotchEntryProps, 'entry' | 'name'>) {
	return (
		<div className="message-meta">
			<span className="sender">{name}</span>
			<AudienceIcon entry={entry} size={11} />
			<span aria-hidden="true">·</span>
			<span className="circle-dot" style={{ background: entry.groupColor }} />
			<span className="circle-name">{entry.group}</span>
		</div>
	);
}

function FeaturedMessage(props: NotchEntryProps) {
	const { entry, name } = props;
	const pointerDown = useRef<{ x: number; y: number } | null>(null);
	const hasImages = !!entry.images?.length;

	function replyFromClick(e: MouseEvent<HTMLDivElement>) {
		const down = pointerDown.current;
		const selection = window.getSelection?.();
		const open = shouldOpenReplyOnMessageClick({
			replying: !!props.children,
			hasTextSelection: !!selection?.toString() && e.currentTarget.contains(selection.anchorNode),
			pointerMovedPx: down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 0,
		});
		if (open) props.onReply();
	}

	return (
		<div className={hasImages ? 'message message-with-images' : 'message'}>
			<Avatar key={entry.id} name={name} size={hasImages ? 18 : 34} pulse={props.pulse} {...props.avatar} />
			<div
				className="message-body"
				onPointerDown={(e) => {
					pointerDown.current = { x: e.clientX, y: e.clientY };
				}}
				onClick={replyFromClick}
			>
				<MessageMeta entry={entry} name={name} />
				{!hasImages && <MessageText text={entry.text} />}
			</div>
			{hasImages && <ImageGrid {...props} />}
			{hasImages && entry.text && (
				<div className="message-caption" onClick={replyFromClick}>
					<MessageText text={entry.text} />
				</div>
			)}
			<EntryActions {...props} />
		</div>
	);
}

function rowLabel(entry: NotchHistoryEntry): string {
	if (entry.text) return entry.text;
	const count = entry.images?.length ?? 0;
	return count === 1 ? 'Image' : `${count} images`;
}

function HistoryRow(props: NotchEntryProps) {
	const { entry, expanded } = props;
	const hasImages = !!entry.images?.length;
	return (
		<div className={expanded ? 'history-row is-expanded' : 'history-row'}>
			<button
				type="button"
				className="history-toggle"
				data-testid={`history-expand-${entry.id}`}
				aria-expanded={expanded}
				onClick={props.onToggle}
			>
				<span className="circle-dot" style={{ background: entry.groupColor }} />
				<span className="sender">{props.name}</span>
				<AudienceIcon entry={entry} size={9} />
				{!expanded && (
					<span className="message-text message-text-collapsed">
						{hasImages && <Icon name="image" size={11} className="row-image-icon" />}
						{rowLabel(entry)}
					</span>
				)}
			</button>
			{expanded && (
				<div className="history-detail">
					{hasImages && <ImageGrid {...props} />}
					{entry.text && <MessageText text={entry.text} />}
				</div>
			)}
			<EntryActions {...props} />
		</div>
	);
}

export function NotchEntry(props: NotchEntryProps) {
	const { entry, variant } = props;
	return (
		<div
			className={`history-entry history-entry-${variant}`}
			data-testid={`history-entry-${entry.id}`}
			onMouseEnter={() => props.onHoverChange(true)}
			onMouseLeave={() => props.onHoverChange(false)}
		>
			{variant === 'featured' ? <FeaturedMessage key="message" {...props} /> : <HistoryRow key="message" {...props} />}
			{props.children}
		</div>
	);
}
