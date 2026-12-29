import { useEffect, useState } from 'react';
import { NOTCH_HISTORY_MS } from '../lib/notch-phase';

const SIZE = 11;
const STROKE = 2.5;
const BOX = SIZE + STROKE;
const TICK_MS = 1_000;

function remaining(receivedAt: string): number {
	const left = NOTCH_HISTORY_MS - (Date.now() - Date.parse(receivedAt));
	return Math.max(0, Math.min(1, left / NOTCH_HISTORY_MS));
}

export function CountdownRing({ receivedAt }: { receivedAt: string }) {
	const [fraction, setFraction] = useState(() => remaining(receivedAt));

	useEffect(() => {
		const timer = setInterval(() => setFraction(remaining(receivedAt)), TICK_MS);
		return () => clearInterval(timer);
	}, [receivedAt]);

	const circle = { cx: BOX / 2, cy: BOX / 2, r: SIZE / 2, strokeWidth: STROKE };
	return (
		<svg className="notch-ring" width={BOX} height={BOX} viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true">
			<circle className="track" {...circle} />
			<circle
				className="progress"
				pathLength={1}
				strokeDasharray={1}
				strokeDashoffset={1 - fraction}
				{...circle}
			/>
		</svg>
	);
}
