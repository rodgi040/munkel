/** Strips Electron's `Error invoking remote method '…':` prefix. */
export function formatIpcError(err: unknown, fallback: string): string {
	if (!(err instanceof Error)) return fallback;
	const stripped = err.message
		.replace(/^(?:Error invoking remote method '[^']+':\s*)+(?:Error:\s*)?/, '')
		.trim();
	return stripped || fallback;
}
