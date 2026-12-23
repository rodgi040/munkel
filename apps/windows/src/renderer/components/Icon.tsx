import type { ReactNode } from 'react';

/**
 * Small monochrome icon set drawn for Munkel (24px grid, currentColor). It
 * replaces the emoji the Windows client used to ship, which rendered in full
 * color and looked nothing like the SF Symbols of the macOS app.
 */
const ICONS = {
	globe: (
		<>
			<circle cx="12" cy="12" r="9" />
			<path d="M3 12h18M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9s1.3-6.5 3.9-9Z" />
		</>
	),
	lock: (
		<>
			<rect x="5" y="10.5" width="14" height="10" rx="2.6" fill="currentColor" stroke="none" />
			<path d="M8 10.5V7.6a4 4 0 0 1 8 0v2.9" />
		</>
	),
	copy: (
		<>
			<rect x="8.5" y="8.5" width="11.5" height="12" rx="2.4" />
			<path d="M15.5 8.5V5.9A2.4 2.4 0 0 0 13.1 3.5H6.4A2.4 2.4 0 0 0 4 5.9v7.2a2.4 2.4 0 0 0 2.4 2.4h2.1" />
		</>
	),
	check: <path d="m5 12.6 4.6 4.6L19 7.6" />,
	'check-circle': (
		<>
			<circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none" />
			<path className="icon-knockout" d="m7.9 12.3 2.9 2.9 5.4-5.7" />
		</>
	),
	reply: <path d="M9.5 6 4 11.5 9.5 17M4.5 11.5H14a6 6 0 0 1 6 6V19" />,
	send: (
		<path
			d="M20.7 3.3a1 1 0 0 0-1.05-.23L3.25 9.15a1 1 0 0 0 .04 1.89l6.7 2.1 2.97 7.36a1 1 0 0 0 1.88-.05l6.1-16.1a1 1 0 0 0-.24-1.05ZM10.9 12.1l5.6-4.8-4.7 5.7Z"
			fill="currentColor"
			stroke="none"
		/>
	),
	paperclip: (
		<path d="m19.5 11.3-7.7 7.7a4.7 4.7 0 0 1-6.65-6.65l8.1-8.1a3.15 3.15 0 0 1 4.45 4.45l-7.9 7.9a1.55 1.55 0 0 1-2.2-2.2l7.1-7.1" />
	),
	image: (
		<>
			<rect x="3" y="4.5" width="18" height="15" rx="2.8" />
			<circle cx="8.6" cy="9.8" r="1.7" fill="currentColor" stroke="none" />
			<path d="m4 17.2 4.6-4.1 3.1 2.7 4.2-4.4 4.9 4.9" />
		</>
	),
	gear: (
		<>
			<circle cx="12" cy="12" r="3.1" />
			<path d="M10.3 3h3.4l.55 2.55 1.7.98 2.48-.8 1.7 2.94-1.93 1.75v1.96l1.93 1.75-1.7 2.94-2.48-.8-1.7.98L13.7 21h-3.4l-.55-2.55-1.7-.98-2.48.8-1.7-2.94 1.93-1.75v-1.96L3.87 8.67l1.7-2.94 2.48.8 1.7-.98Z" />
		</>
	),
	dice: (
		<>
			<rect x="4" y="4" width="16" height="16" rx="3.6" />
			<g fill="currentColor" stroke="none">
				<circle cx="8.5" cy="8.5" r="1.35" />
				<circle cx="15.5" cy="8.5" r="1.35" />
				<circle cx="12" cy="12" r="1.35" />
				<circle cx="8.5" cy="15.5" r="1.35" />
				<circle cx="15.5" cy="15.5" r="1.35" />
			</g>
		</>
	),
	leave: <path d="M13.5 4H7a2.5 2.5 0 0 0-2.5 2.5v11A2.5 2.5 0 0 0 7 20h6.5M10 12h10.5M17 8.2l3.8 3.8-3.8 3.8" />,
	close: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
	'chevron-left': <path d="M14.8 5.5 8.3 12l6.5 6.5" />,
	'chevron-right': <path d="M9.2 5.5 15.7 12l-6.5 6.5" />,
	'chevron-down': <path d="M5.5 9.2 12 15.7l6.5-6.5" />,
	'chevron-up-down': <path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4" />,
	reset: <path d="M4.5 4.8v4.7h4.7M4.9 9.5A8 8 0 1 1 4 13" />,
	refresh: <path d="M19.5 4.8v4.7h-4.7M4.5 19.2v-4.7h4.7M19.1 9.5A7.8 7.8 0 0 0 5.2 8M4.9 14.5A7.8 7.8 0 0 0 18.8 16" />,
	info: (
		<>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 11.2v5.3" />
			<circle cx="12" cy="7.9" r="1.2" fill="currentColor" stroke="none" />
		</>
	),
	power: <path d="M12 3.5v8M7.2 6.3a7.5 7.5 0 1 0 9.6 0" />,
	display: (
		<>
			<rect x="3" y="4.5" width="18" height="12" rx="2.2" />
			<path d="M12 16.5V20M8 20h8" />
		</>
	),
	keyboard: (
		<>
			<rect x="2.5" y="6" width="19" height="12" rx="2.4" />
			<path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8" />
		</>
	),
	download: <path d="M12 4v11M7.5 10.8 12 15.3l4.5-4.5M5 19.5h14" />,
	warning: (
		<>
			<path d="M10.4 4.4 2.9 17.3A1.85 1.85 0 0 0 4.5 20h15a1.85 1.85 0 0 0 1.6-2.7L13.6 4.4a1.85 1.85 0 0 0-3.2 0Z" />
			<path d="M12 9.3v4.4" />
			<circle cx="12" cy="16.7" r="1.05" fill="currentColor" stroke="none" />
		</>
	),
	github: (
		<path
			d="M12 1.5a10.5 10.5 0 0 0-3.32 20.46c.53.1.72-.22.72-.5l-.01-1.95c-2.65.49-3.34-.65-3.55-1.24-.12-.3-.63-1.24-1.08-1.48-.37-.2-.9-.69-.01-.7.83-.01 1.42.76 1.62 1.08.95 1.59 2.46 1.14 3.06.87.09-.68.37-1.15.67-1.41-2.34-.26-4.78-1.17-4.78-5.18 0-1.15.41-2.09 1.08-2.82-.1-.27-.47-1.35.11-2.79 0 0 .88-.29 2.89 1.08a9.9 9.9 0 0 1 5.26 0c2.01-1.36 2.89-1.08 2.89-1.08.58 1.44.21 2.52.11 2.79.67.73 1.08 1.67 1.08 2.82 0 4.03-2.45 4.92-4.79 5.18.38.33.71.96.71 1.94l-.01 2.89c0 .28.19.61.72.5A10.5 10.5 0 0 0 12 1.5Z"
			fill="currentColor"
			stroke="none"
		/>
	),
	'arrow-right': <path d="M4.5 12h15M13.5 6l6 6-6 6" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

export interface IconProps {
	name: IconName;
	size?: number;
	/** Stroke width on the 24px grid; raise it for icons drawn below 12px. */
	weight?: number;
	className?: string;
}

/** Decorative by design — put the accessible name on the surrounding control. */
export function Icon({ name, size = 16, weight = 1.8, className }: IconProps) {
	return (
		<svg
			className={className ? `icon ${className}` : 'icon'}
			data-icon={name}
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={weight}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			focusable="false"
		>
			{ICONS[name]}
		</svg>
	);
}
