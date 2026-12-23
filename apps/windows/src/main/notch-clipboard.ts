import { clampMessageText } from '@munkel/shared-wire/message-limits';

/** A 2048×2048 image is the largest Munkel sends; uncompressed RGBA is the worst case for its PNG. */
export const MAX_COPY_PNG_BYTES = 2048 * 2048 * 4 + 64 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface NotchClipboard {
	writeText(text: string): unknown;
	writePng(png: Uint8Array<ArrayBuffer>): unknown;
}

function isPng(value: unknown): value is Uint8Array<ArrayBuffer> {
	return (
		value instanceof Uint8Array &&
		value.byteLength <= MAX_COPY_PNG_BYTES &&
		PNG_SIGNATURE.every((byte, index) => value[index] === byte)
	);
}

async function attempt(write: () => unknown): Promise<boolean> {
	try {
		await write();
		return true;
	} catch (err) {
		console.error('[munkel] clipboard write failed:', err);
		return false;
	}
}

export async function copyNotchText(raw: unknown, clipboard: NotchClipboard): Promise<boolean> {
	if (typeof raw !== 'string' || raw.length === 0) return false;
	return attempt(() => clipboard.writeText(clampMessageText(raw)));
}

export async function copyNotchImage(raw: unknown, clipboard: NotchClipboard): Promise<boolean> {
	if (!isPng(raw)) return false;
	return attempt(() => clipboard.writePng(raw));
}
