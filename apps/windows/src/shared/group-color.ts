const groupPalette = [
	'#0a84ff',
	'#bf5af2',
	'#ff375f',
	'#40c8e0',
	'#ffd60a',
	'#5e5ce6',
	'#63e6e2',
	'#ac8e68',
] as const;

export function getCircleColor(index: number): string {
	const n = groupPalette.length;
	return groupPalette[((index % n) + n) % n];
}
