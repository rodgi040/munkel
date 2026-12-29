import { useState } from 'react';
import type { NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { Avatar, getAvatarPalette } from './Avatar';
import { CopyGlyph } from './CopyGlyph';
import { AudienceIcon } from './MessageHeader';
import { TickerText } from './TickerText';

const MAX_THUMBS = 3;

export interface NotchTeaserProps {
	entry: NotchHistoryEntry;
	name: string;
	avatar: { imageBase64?: string; imageURL?: string };
	opening: boolean;
	copied: boolean;
	onCopy: () => void;
	onOpen: () => void;
}

function ImageLine({ entry }: { entry: NotchHistoryEntry }) {
	const images = entry.images ?? [];
	return (
		<>
			{images.slice(0, MAX_THUMBS).map((image) => (
				<img key={image.id} className="teaser-thumb" src={`data:image/avif;base64,${image.thumb}`} alt="" />
			))}
			{images.length > MAX_THUMBS && <span className="teaser-more">+{images.length - MAX_THUMBS}</span>}
			<span className="teaser-label">
				{entry.text || (images.length === 1 ? 'Image' : `${images.length} images`)}
			</span>
		</>
	);
}

export function NotchTeaser({ entry, name, avatar, opening, copied, onCopy, onOpen }: NotchTeaserProps) {
	const [entrance] = useState(opening ? 'enter-open' : 'enter-message');
	return (
		<div className={`notch-teaser ${entrance}${entry.images?.length ? ' with-images' : ''}`} data-testid={`notch-teaser-${entry.id}`} onClick={onOpen}>
			<div className="teaser-avatar">
				<span className="teaser-ping" style={{ borderColor: getAvatarPalette(name)[0] }} aria-hidden="true" />
				<Avatar name={name} size={20} {...avatar} />
			</div>
			{entry.text && <CopyGlyph className="teaser-copy" copied={copied} label="Copy message" onCopy={onCopy} />}
			<div className="teaser-line">
				<AudienceIcon isDirect={entry.isDirect} size={11} />
				{entry.images?.length ? <ImageLine entry={entry} /> : <TickerText text={entry.text} />}
			</div>
		</div>
	);
}
