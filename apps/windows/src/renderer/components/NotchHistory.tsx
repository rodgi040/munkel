import { firstUrl } from '../lib/url-tokens';
import type { NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { CopyGlyph } from './CopyGlyph';
import { ImageGrid, type NotchImageHandlers } from './ImageGrid';
import { LinkPreviewCard } from './LinkPreviewCard';
import { AudienceIcon } from './MessageHeader';
import { MessageText } from './MessageText';

export interface NotchHistoryProps {
	entries: NotchHistoryEntry[];
	expanded: boolean;
	copiedId: string | null;
	images: NotchImageHandlers;
	labelFor: (entry: NotchHistoryEntry) => string;
	hasDraft: (entry: NotchHistoryEntry) => boolean;
	onResume: (entry: NotchHistoryEntry) => void;
	onToggle: () => void;
	onCopy: (entry: NotchHistoryEntry) => void;
	onHoverChange: (entry: NotchHistoryEntry, hovered: boolean) => void;
}

function rowText(entry: NotchHistoryEntry): string {
	const count = entry.images?.length ?? 0;
	if (count === 0) return entry.text;
	if (entry.text) return `📷 ${entry.text}`;
	return count === 1 ? '📷 Image' : `📷 ${count} images`;
}

function RowDetail({ entry, copiedId, images }: Pick<NotchHistoryProps, 'copiedId' | 'images'> & { entry: NotchHistoryEntry }) {
	const url = entry.images?.length ? null : firstUrl(entry.text);
	return (
		<>
			{!!entry.images?.length && <ImageGrid entry={entry} copiedId={copiedId} images={images} />}
			{entry.text && <MessageText text={entry.text} />}
			{url && <LinkPreviewCard key={url} url={url} />}
		</>
	);
}

export function NotchHistory(props: NotchHistoryProps) {
	const { entries, expanded, copiedId, images, labelFor, hasDraft, onResume, onToggle, onCopy, onHoverChange } = props;
	return (
		<div className={expanded ? 'history is-expanded' : 'history'} data-testid="notch-history" onClick={onToggle}>
			<button
				type="button"
				className="sr-only"
				data-testid="history-toggle"
				aria-expanded={expanded}
				onClick={(e) => {
					e.stopPropagation();
					onToggle();
				}}
			>
				Show older messages in full
			</button>
			<div className="history-rows">
				{entries.map((entry) => (
					<div
						key={entry.id}
						className="history-row"
						data-testid={`history-entry-${entry.id}`}
						onMouseEnter={() => onHoverChange(entry, true)}
						onMouseLeave={() => onHoverChange(entry, false)}
					>
						<div className="history-content">
							<span className="history-header">
								<span className="circle-dot" style={{ background: entry.groupColor }} />
								<span className="sender">{labelFor(entry)}</span>
								<AudienceIcon isDirect={entry.isDirect} size={10} />
							</span>
							{expanded ? (
								<RowDetail entry={entry} copiedId={copiedId} images={images} />
							) : (
								<span className="history-line">{rowText(entry)}</span>
							)}
						</div>
						{hasDraft(entry) && (
							<button
								type="button"
								className="history-draft"
								aria-label={`Continue reply to ${labelFor(entry)}`}
								onClick={(e) => {
									e.stopPropagation();
									onResume(entry);
								}}
							>
								Draft
							</button>
						)}
						{entry.text && (
							<CopyGlyph
								className="history-copy"
								copied={copiedId === entry.id}
								label="Copy message"
								onCopy={() => onCopy(entry)}
							/>
						)}
					</div>
				))}
			</div>
		</div>
	);
}
