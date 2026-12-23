export function pruneNotchHistory<T extends { id?: string; receivedAt: string }>(
	items: T[],
	now: number,
	windowMs = 60_000,
	keepIds: ReadonlySet<string> = new Set(),
): T[] {
	return items.filter(
		(item) => now - Date.parse(item.receivedAt) < windowMs || (item.id !== undefined && keepIds.has(item.id)),
	);
}
