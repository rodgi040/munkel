import { useMemo, useRef, type MouseEvent } from 'react';
import { tokenizeUrls } from '../lib/url-tokens';

const DRAG_THRESHOLD_PX = 6;

export interface MessageTextProps {
	text: string;
	className?: string;
}

/** Wrapping message text with clickable links; dragging to select never opens one. */
export function MessageText({ text, className }: MessageTextProps) {
	const tokens = useMemo(() => tokenizeUrls(text), [text]);
	const pointerDown = useRef<{ x: number; y: number } | null>(null);

	function openLink(url: string, e: MouseEvent<HTMLAnchorElement>) {
		e.preventDefault();
		e.stopPropagation();
		const down = pointerDown.current;
		pointerDown.current = null;
		const movedPx = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 0;
		const hasSelection = !!window.getSelection?.()?.toString();
		if (movedPx > DRAG_THRESHOLD_PX || hasSelection) return;
		void window.electronAPI.openExternalUrl(url);
	}

	return (
		<p className={className ? `message-text ${className}` : 'message-text'}>
			{tokens.map((token, index) =>
				token.type === 'url' ? (
					<a
						key={index}
						href={token.url}
						className="message-link"
						onPointerDown={(e) => {
							pointerDown.current = { x: e.clientX, y: e.clientY };
						}}
						onClick={(e) => openLink(token.url, e)}
					>
						{token.url}
					</a>
				) : (
					token.text
				),
			)}
		</p>
	);
}
