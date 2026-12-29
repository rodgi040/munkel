import type { NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { Icon } from './Icon';

export function AudienceIcon({ isDirect, size }: { isDirect: boolean; size: number }) {
	return (
		<span className="audience" role="img" aria-label={isDirect ? 'Private' : 'To everyone'}>
			<Icon name={isDirect ? 'lock' : 'globe'} size={size} weight={2} />
		</span>
	);
}

export interface MessageHeaderProps {
	entry: NotchHistoryEntry;
	name: string;
	recipient: string | null;
}

export function MessageHeader({ entry, name, recipient }: MessageHeaderProps) {
	return (
		<div className="message-meta">
			<span className="sender">{name}</span>
			{recipient && (
				<>
					<Icon name="arrow-right" size={9} weight={3} />
					<span className="sender">{recipient}</span>
				</>
			)}
			<AudienceIcon isDirect={entry.isDirect} size={11} />
			<span aria-hidden="true">·</span>
			<span className="circle-dot" style={{ background: entry.groupColor }} />
			<span className="circle-name">{entry.group}</span>
		</div>
	);
}
