/** Drops everything older than the window, except the entry being replied to. */
export function pruneNotchHistory<T extends { id?: string; receivedAt: string }>(
	items: T[],
	now: number,
	windowMs = 60_000,
	keepId: string | null = null,
): T[] {
	return items.filter(
		(item) => now - Date.parse(item.receivedAt) < windowMs || (keepId !== null && item.id === keepId),
	);
}
