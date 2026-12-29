import { useEffect } from 'react';

let holders = 0;

function change(delta: 1 | -1): void {
	holders += delta;
	if (holders === (delta === 1 ? 1 : 0)) void window.electronAPI.setWindowHeld(holders > 0);
}

export function useWindowHold(active: boolean): void {
	useEffect(() => {
		if (!active) return;
		change(1);
		return () => change(-1);
	}, [active]);
}
