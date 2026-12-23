import { useEffect, useRef, useState } from 'react';

export const CODE_COPY_FEEDBACK_MS = 1_500;

export function useCopyFeedback(): [copied: boolean, copy: (text: string) => Promise<void>] {
	const [copied, setCopied] = useState(false);
	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (timeoutRef.current) clearTimeout(timeoutRef.current);
		};
	}, []);

	async function copy(text: string) {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			return;
		}
		setCopied(true);
		if (timeoutRef.current) clearTimeout(timeoutRef.current);
		timeoutRef.current = setTimeout(() => {
			setCopied(false);
			timeoutRef.current = null;
		}, CODE_COPY_FEEDBACK_MS);
	}

	return [copied, copy];
}
