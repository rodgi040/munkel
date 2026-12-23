import { readFile, stat } from 'node:fs/promises';
import { imageCodec, MAX_SOURCE_BYTES } from '../core/image-codec';

const PREVIEW_MAX_BYTES = 12 * 1024;

export async function createImagePreview(filePath: string): Promise<string | null> {
	try {
		if ((await stat(filePath)).size > MAX_SOURCE_BYTES) return null;
		const thumb = await imageCodec.makeThumbnail(new Uint8Array(await readFile(filePath)), PREVIEW_MAX_BYTES);
		return thumb ? `data:image/avif;base64,${Buffer.from(thumb.data).toString('base64')}` : null;
	} catch {
		return null;
	}
}
