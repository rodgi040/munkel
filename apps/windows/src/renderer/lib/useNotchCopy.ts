import { useCallback, useEffect, useState } from 'react';
import { copyImageAsPng } from './copy-image-to-clipboard';

const COPY_FEEDBACK_MS = 1_500;

export interface UseNotchCopyReturn {
	/** Entry or image id that was just copied; set only once the clipboard write succeeded. */
	copiedId: string | null;
	copyText: (id: string, text: string) => Promise<void>;
	copyImage: (id: string, base64: string, mime?: string) => Promise<void>;
}

export function useNotchCopy(): UseNotchCopyReturn {
	const [copiedId, setCopiedId] = useState<string | null>(null);

	useEffect(() => {
		if (!copiedId) return;
		const timer = setTimeout(() => setCopiedId(null), COPY_FEEDBACK_MS);
		return () => clearTimeout(timer);
	}, [copiedId]);

	const confirm = useCallback(async (id: string, write: Promise<boolean>) => {
		try {
			if (await write) setCopiedId(id);
		} catch (err) {
			console.error('[notch] copy failed:', err);
		}
	}, []);

	const copyText = useCallback(
		(id: string, text: string) => confirm(id, window.electronAPI.notchCopyText(text)),
		[confirm],
	);
	const copyImage = useCallback(
		(id: string, base64: string, mime?: string) => confirm(id, copyImageAsPng(base64, mime)),
		[confirm],
	);

	return { copiedId, copyText, copyImage };
}
