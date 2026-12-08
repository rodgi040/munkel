import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { tokenizeUrls } from '../lib/url-tokens';

/**
 * Single-line horizontal-scroll message teaser, mirroring macOS
 * `TickerText.swift`: the text starts fully visible, stands still for
 * `START_DELAY_MS` (long enough to catch the first words), scrolls
 * left-to-right exactly once at `PIXELS_PER_SECOND`, then stops at the end
 * with `END_PADDING_PX` of trailing clearance. Text that already fits the
 * available width is rendered statically — no animation, no edge fade.
 *
 * Width calibration (Plan 13 item 7): unlike macOS, which hardcodes a
 * `windowWidth` prop (190pt default / 250pt in the notch), this component
 * measures its OWN rendered container width at runtime via refs. Mounted
 * inside `.message-body` (`flex: 1; min-width: 0`), that container already
 * reflects the actual Windows notch content width (280px minus padding,
 * the avatar, and the meta row) after flexbox layout — so there is no
 * magic-number width to keep in sync with `global.css` separately.
 */

const START_DELAY_MS = 1_600;
const PIXELS_PER_SECOND = 24;
const END_PADDING_PX = 14;

export interface TickerTextProps {
	text: string;
	className?: string;
	/** Fires exactly once: immediately for static text, or once the scroll finishes for overflowing text. */
	onFinished?: () => void;
}

function prefersReducedMotion(): boolean {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
	try {
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	} catch {
		// Some test/embedding environments implement matchMedia but throw on
		// unsupported query strings — treat that the same as "no preference".
		return false;
	}
}

export function TickerText({ text, className, onFinished }: TickerTextProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const textRef = useRef<HTMLSpanElement>(null);
	const finishedRef = useRef(false);
	const linkPointerDownRef = useRef<{ x: number; y: number } | null>(null);
	const onFinishedRef = useRef(onFinished);
	useEffect(() => {
		onFinishedRef.current = onFinished;
	}, [onFinished]);

	// Raw overflow in px (scrollWidth - clientWidth); null = fits, render
	// statically. Re-measured whenever `text` changes — a new message swaps
	// in fresh text needing a fresh measurement (in practice this component
	// also remounts fresh per message via the parent's `key`, but re-running
	// on `text` keeps this correct even if that ever changes).
	const [overflowPx, setOverflowPx] = useState<number | null>(null);
	const [scrolling, setScrolling] = useState(false);
	// Read once at mount — a live-updating media query isn't needed for a
	// component that itself remounts fresh per message.
	const [reduced] = useState(prefersReducedMotion);

	useLayoutEffect(() => {
		finishedRef.current = false;
		setScrolling(false);
		const container = containerRef.current;
		const span = textRef.current;
		const overflow = container && span ? span.scrollWidth - container.clientWidth : 0;
		const measured = overflow > 0 ? overflow : null;
		setOverflowPx(measured);

		// Decided HERE, synchronously with the real measurement — not in a
		// separate effect reacting to derived render state. The render that
		// precedes this layout effect always has `overflowPx === null`
		// (pre-measurement), which is indistinguishable from "genuinely
		// fits" to a plain `useEffect`; a naive `if (!willAnimate) fire()`
		// effect fires prematurely on that pre-measurement render for
		// overflowing text too (confirmed empirically while building this).
		const willAnimate = measured !== null && !reduced;
		if (!willAnimate) {
			// Fits statically, or reduced-motion truncation instead of
			// animating — "finished" immediately, mirroring macOS firing
			// onFinished from `.onAppear` on the non-scrolling branch.
			finishedRef.current = true;
			onFinishedRef.current?.();
		}
	}, [text, reduced]);

	const overflowing = overflowPx !== null;
	const willAnimate = overflowing && !reduced;

	// Standstill, then start the scroll. Only ever schedules once `overflowPx`
	// reflects the layout effect's real measurement (an early run against the
	// pre-measurement render just no-ops here; the deps change re-runs it).
	useEffect(() => {
		if (!willAnimate) return;
		const startTimer = setTimeout(() => setScrolling(true), START_DELAY_MS);
		return () => clearTimeout(startTimer);
	}, [willAnimate, text]);

	// Report completion once the scroll's CSS transition has had time to
	// finish (duration matches the inline `transitionDuration` set below).
	useEffect(() => {
		if (!scrolling || overflowPx === null) return;
		const durationMs = ((overflowPx + END_PADDING_PX) / PIXELS_PER_SECOND) * 1000;
		const doneTimer = setTimeout(() => {
			if (finishedRef.current) return;
			finishedRef.current = true;
			onFinishedRef.current?.();
		}, durationMs);
		return () => clearTimeout(doneTimer);
	}, [scrolling, overflowPx]);

	// Re-measure overflow when the container width (or font metrics that reflow
	// the text) changes — the initial `useLayoutEffect` only measures on
	// mount/text-change, so a window resize, display-scaling change, or font
	// swap would otherwise leave a now-overflowing message rendered static (or
	// a now-fitting one still scroll-classed). The observer only updates
	// `overflowPx`; it deliberately does NOT reset `finished`/`scrolling`, so a
	// resize can't restart the standstill or re-fire the one-shot onFinished
	// (its `finishedRef` guard still holds). Guarded for runtimes without
	// ResizeObserver (the layout-effect measurement remains the baseline there).
	useEffect(() => {
		const container = containerRef.current;
		if (!container || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => {
			const span = textRef.current;
			if (!span) return;
			const overflow = span.scrollWidth - container.clientWidth;
			const next = overflow > 0 ? overflow : null;
			setOverflowPx((prev) => (prev === next ? prev : next));
		});
		observer.observe(container);
		return () => observer.disconnect();
	}, []);

	const offsetPx = scrolling && overflowPx !== null ? overflowPx + END_PADDING_PX : 0;
	const durationS = overflowPx !== null ? (overflowPx + END_PADDING_PX) / PIXELS_PER_SECOND : 0;
	const tokens = useMemo(() => tokenizeUrls(text), [text]);
	const hasUrls = tokens.some((token) => token.type === 'url');

	function handleLinkClick(url: string, e: MouseEvent<HTMLAnchorElement>) {
		e.preventDefault();
		e.stopPropagation();
		const down = linkPointerDownRef.current;
		const movedPx = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 0;
		const selection = typeof window !== 'undefined' ? window.getSelection?.() : null;
		const hasSelection = !!selection && selection.toString().length > 0;
		if (movedPx > 6 || hasSelection) return;
		void window.electronAPI?.openExternalUrl(url);
	}

	const classes = ['ticker'];
	if (className) classes.push(className);
	if (overflowing) classes.push('ticker-overflowing');
	if (willAnimate) classes.push('ticker-scrolling');
	if (scrolling) classes.push('ticker-moving');
	if (overflowing && reduced) classes.push('ticker-static-truncated');

	return (
		<div ref={containerRef} className={classes.join(' ')} data-testid="ticker">
			<span
				ref={textRef}
				className="ticker-text"
				style={
					willAnimate
						? { transform: `translateX(-${offsetPx}px)`, transitionDuration: `${durationS}s` }
						: undefined
				}
			>
				{hasUrls
					? tokens.map((token, idx) =>
							token.type === 'url' ? (
								<a
									key={idx}
									href={token.url}
									className="message-link"
									onPointerDown={(e) => {
										linkPointerDownRef.current = { x: e.clientX, y: e.clientY };
									}}
									onClick={(e) => handleLinkClick(token.url, e)}
								>
									{token.url}
								</a>
							) : (
								token.text
							),
						)
					: text}
			</span>
		</div>
	);
}

export default TickerText;
