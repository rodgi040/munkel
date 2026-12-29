import { Icon } from './Icon';

function DocumentsIcon() {
	return (
		<svg
			className="icon"
			width={10}
			height={12}
			viewBox="0 0 20 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinejoin="round"
			strokeLinecap="round"
			aria-hidden="true"
		>
			<path d="M7 5V3.8A1.8 1.8 0 0 1 8.8 2h4.1L18 7.2v8.6a1.8 1.8 0 0 1-1.8 1.8H13" />
			<path d="M12.8 2.4v4.9h4.8" />
			<path d="M3.8 6.4h3.6L13 12v8.2a1.8 1.8 0 0 1-1.8 1.8H3.8A1.8 1.8 0 0 1 2 20.2v-12a1.8 1.8 0 0 1 1.8-1.8Z" />
			<path d="M7.6 6.8v5.4h5" />
		</svg>
	);
}

export interface CopyGlyphProps {
	copied: boolean;
	label: string;
	onCopy: () => void;
	className?: string;
	testId?: string;
}

export function CopyGlyph({ copied, label, onCopy, className = '', testId }: CopyGlyphProps) {
	return (
		<button
			type="button"
			className={`copy-glyph ${className}${copied ? ' is-copied' : ''}`}
			data-testid={testId}
			aria-label={copied ? 'Copied' : label}
			onClick={(e) => {
				e.stopPropagation();
				onCopy();
			}}
		>
			{copied ? <Icon name="check" size={11} weight={3} /> : <DocumentsIcon />}
		</button>
	);
}
