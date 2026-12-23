import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent } from 'react';
import { clampMessageText } from '@munkel/shared-wire/message-limits';
import { MAX_IMAGES_PER_MESSAGE } from '@munkel/shared-wire/wire-constants';
import { useAppStore } from '../../store/app-store';
import { clipboardEventHasImage, pasteClipboardImage } from '../../lib/clipboard-image';
import { formatSkippedImages } from '../../../shared/send-result';

export const SENT_FEEDBACK_MS = 1_400;
const OFFLINE_ERROR = 'Channel offline — message not sent.';

export interface ChannelComposer {
	message: string;
	recipient: string;
	error: string;
	imagePaths: string[];
	justSent: boolean;
	setMessage: (text: string) => void;
	setRecipient: (memberId: string) => void;
	send: () => Promise<void>;
	attachImages: () => Promise<void>;
	removeImage: (index: number) => void;
	paste: (e: ClipboardEvent<HTMLInputElement>) => Promise<void>;
}

type PerChannel<T> = Record<string, T>;

function withoutChannel<T>(map: PerChannel<T>, code: string): PerChannel<T> {
	const next = { ...map };
	delete next[code];
	return next;
}

export function useChannelComposers(): {
	composerFor: (code: string) => ChannelComposer;
	invalidate: (code: string) => void;
	discard: (code: string) => void;
} {
	const { state, sendChat, sendImages, selectImages } = useAppStore();
	const circlesRef = useRef(state.circles);
	circlesRef.current = state.circles;
	const [messages, setMessages] = useState<PerChannel<string>>({});
	const [recipients, setRecipients] = useState<PerChannel<string>>({});
	const [errors, setErrors] = useState<PerChannel<string>>({});
	const [images, setImages] = useState<PerChannel<string[]>>({});
	const [sentCode, setSentCode] = useState<string | null>(null);
	const sentTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const epochsRef = useRef<PerChannel<number>>({});
	const sendingRef = useRef(new Set<string>());

	useEffect(() => {
		return () => {
			if (sentTimeoutRef.current) clearTimeout(sentTimeoutRef.current);
		};
	}, []);

	function bumpEpoch(code: string) {
		epochsRef.current[code] = (epochsRef.current[code] ?? 0) + 1;
	}

	function setError(code: string, error: string) {
		setErrors((prev) => ({ ...prev, [code]: error }));
	}

	function flashSent(code: string) {
		setSentCode(code);
		if (sentTimeoutRef.current) clearTimeout(sentTimeoutRef.current);
		sentTimeoutRef.current = setTimeout(() => {
			setSentCode(null);
			sentTimeoutRef.current = null;
		}, SENT_FEEDBACK_MS);
	}

	async function send(code: string) {
		if (sendingRef.current.has(code)) return;
		const text = messages[code]?.trim() ?? '';
		const paths = images[code] ?? [];
		if (!text && paths.length === 0) return;
		const to = recipients[code] || undefined;
		sendingRef.current.add(code);
		try {
			const result =
				paths.length > 0 ? await sendImages(code, paths, text, to) : await sendChat(code, text, to);
			if (!result.ok) {
				setError(code, result.error ?? OFFLINE_ERROR);
				return;
			}
			bumpEpoch(code);
			setMessages((prev) => ({ ...prev, [code]: '' }));
			setImages((prev) => ({ ...prev, [code]: [] }));
			setError(code, result.skipped?.length ? formatSkippedImages(result.skipped) : '');
			flashSent(code);
		} finally {
			sendingRef.current.delete(code);
		}
	}

	function addImages(code: string, paths: string[]) {
		setImages((prev) => ({
			...prev,
			[code]: [...(prev[code] ?? []), ...paths].slice(0, MAX_IMAGES_PER_MESSAGE),
		}));
	}

	async function attachImages(code: string) {
		try {
			const paths = await selectImages();
			const stillJoined = circlesRef.current.some((circle) => circle.code === code);
			if (paths && paths.length > 0 && stillJoined) addImages(code, paths);
		} catch (err) {
			console.error('[menu] select images failed', err);
		}
	}

	function removeImage(code: string, index: number) {
		const path = images[code]?.[index];
		if (path) void window.electronAPI.discardClipboardImage(path);
		setImages((prev) => ({ ...prev, [code]: (prev[code] ?? []).filter((_, i) => i !== index) }));
	}

	async function paste(code: string, e: ClipboardEvent<HTMLInputElement>) {
		if (!clipboardEventHasImage(e) || (images[code] ?? []).length >= MAX_IMAGES_PER_MESSAGE) return;
		if (sendingRef.current.has(code)) return;
		const fallbackText = e.clipboardData?.getData('text/plain') ?? '';
		const start = e.currentTarget?.selectionStart ?? null;
		const end = e.currentTarget?.selectionEnd ?? start;
		const epoch = epochsRef.current[code] ?? 0;
		e.preventDefault();
		const path = await pasteClipboardImage();
		if (path) {
			if ((epochsRef.current[code] ?? 0) !== epoch) {
				void window.electronAPI?.discardClipboardImage?.(path);
				return;
			}
			addImages(code, [path]);
		} else if (fallbackText) {
			setMessages((prev) => {
				const existing = prev[code] ?? '';
				const next =
					start === null
						? existing + fallbackText
						: existing.slice(0, start) + fallbackText + existing.slice(end ?? start);
				return { ...prev, [code]: clampMessageText(next) };
			});
		}
	}

	function discard(code: string) {
		for (const path of images[code] ?? []) {
			void window.electronAPI?.discardClipboardImage?.(path);
		}
		setImages((prev) => withoutChannel(prev, code));
		setMessages((prev) => withoutChannel(prev, code));
		setRecipients((prev) => withoutChannel(prev, code));
		setErrors((prev) => withoutChannel(prev, code));
	}

	return {
		composerFor: (code) => ({
			message: messages[code] ?? '',
			recipient: recipients[code] ?? '',
			error: errors[code] ?? '',
			imagePaths: images[code] ?? [],
			justSent: sentCode === code,
			setMessage: (text) => {
				setMessages((prev) => ({ ...prev, [code]: clampMessageText(text) }));
				if (errors[code]) setError(code, '');
			},
			setRecipient: (memberId) => {
				setRecipients((prev) => ({ ...prev, [code]: memberId }));
				if (errors[code]) setError(code, '');
			},
			send: () => send(code),
			attachImages: () => attachImages(code),
			removeImage: (index) => removeImage(code, index),
			paste: (e) => paste(code, e),
		}),
		invalidate: bumpEpoch,
		discard,
	};
}
