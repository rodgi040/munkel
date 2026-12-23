import { normalizeSafeImageMime } from '../../shared/image-mime';

/**
 * Decodes in the renderer, writes in the main process: the notch window has no
 * focus, and Chromium rejects `navigator.clipboard` without it.
 */
export async function copyImageAsPng(base64: string, mime = 'image/avif'): Promise<boolean> {
	const png = await decodeToPng(base64, mime);
	return window.electronAPI.notchCopyImage(new Uint8Array(await png.arrayBuffer()));
}

function decodeToPng(base64: string, mime: string): Promise<Blob> {
	return new Promise((resolve, reject) => {
		if (typeof document === 'undefined' || typeof Image === 'undefined') {
			reject(new Error('DOM image decode unavailable in this environment'));
			return;
		}
		const img = new Image();
		img.onload = () => {
			try {
				const canvas = document.createElement('canvas');
				canvas.width = img.naturalWidth || img.width;
				canvas.height = img.naturalHeight || img.height;
				const ctx = canvas.getContext('2d');
				if (!ctx) {
					reject(new Error('2D canvas context unavailable'));
					return;
				}
				ctx.drawImage(img, 0, 0);
				canvas.toBlob((blob) => {
					if (blob) resolve(blob);
					else reject(new Error('Canvas toBlob returned null'));
				}, 'image/png');
			} catch (err) {
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		};
		img.onerror = () => reject(new Error('Image decode failed'));
		img.src = `data:${normalizeSafeImageMime(mime)};base64,${base64}`;
	});
}
