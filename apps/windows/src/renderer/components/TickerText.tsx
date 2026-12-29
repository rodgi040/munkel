import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

const POINTS_PER_SECOND = 24;
const END_PADDING = 14;
const STEPS_PER_POINT = 2;

export function TickerText({ text }: { text: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	const [distance, setDistance] = useState(0);
	const [moving, setMoving] = useState(false);

	useLayoutEffect(() => {
		const element = ref.current;
		const overflow = element ? element.scrollWidth - (element.parentElement?.clientWidth ?? element.scrollWidth) : 0;
		setDistance(overflow > 0 ? overflow + END_PADDING : 0);
		setMoving(false);
	}, [text]);

	const scroll: CSSProperties | undefined =
		distance > 0
			? ({
					'--ticker-end': `${-distance}px`,
					animationDuration: `${distance / POINTS_PER_SECOND}s`,
					animationTimingFunction: `steps(${Math.round(distance * STEPS_PER_POINT)})`,
				} as CSSProperties)
			: undefined;

	return (
		<span className={`ticker${distance > 0 ? ' is-long' : ''}${moving ? ' is-moving' : ''}`}>
			<span ref={ref} className="ticker-text" style={scroll} onAnimationStart={() => setMoving(true)}>
				{text}
			</span>
		</span>
	);
}
