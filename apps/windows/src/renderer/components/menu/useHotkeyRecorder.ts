import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useAppStore } from '../../store/app-store';
import { acceleratorFromKeyboardEvent } from '../../lib/hotkey-recorder';
import { DEFAULT_PALETTE_HOTKEY } from '../../../shared/accelerator';

const SAVE_ERROR_MS = 4_000;

const ERROR_TEXT: Record<string, string> = {
	'invalid-accelerator': 'Hold Ctrl, Alt or Win and press a key.',
	'rollback-failed': "Couldn't set the shortcut. Record a new one or restart Munkel.",
	'registration-failed': 'Another app already uses this shortcut. Try a different one.',
};

export interface HotkeyRecorder {
	accelerator: string | null;
	recording: boolean;
	error: string | null;
	reset: () => void;
	recorderProps: {
		onFocus: () => void;
		onBlur: () => void;
		onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
	};
}

export function useHotkeyRecorder(): HotkeyRecorder {
	const { getPaletteHotkey, setPaletteHotkey } = useAppStore();
	const [accelerator, setAccelerator] = useState<string | null>(DEFAULT_PALETTE_HOTKEY);
	const [recording, setRecording] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const saveInFlightRef = useRef(false);
	const errorTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		let mounted = true;
		void getPaletteHotkey().then((stored) => {
			if (mounted) setAccelerator(stored);
		});
		return () => {
			mounted = false;
		};
	}, [getPaletteHotkey]);

	useEffect(() => {
		return () => {
			if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current);
		};
	}, []);

	function clearError() {
		if (errorTimeoutRef.current) {
			clearTimeout(errorTimeoutRef.current);
			errorTimeoutRef.current = null;
		}
		setError(null);
	}

	async function commit(next: string) {
		if (saveInFlightRef.current) return;
		if (next === accelerator) {
			setRecording(false);
			return;
		}
		saveInFlightRef.current = true;
		clearError();
		try {
			const result = await setPaletteHotkey(next);
			setAccelerator(result.accelerator);
			if (!result.ok) {
				setError(ERROR_TEXT[result.error ?? ''] ?? ERROR_TEXT['registration-failed']);
				errorTimeoutRef.current = setTimeout(() => {
					setError(null);
					errorTimeoutRef.current = null;
				}, SAVE_ERROR_MS);
			}
		} finally {
			saveInFlightRef.current = false;
			setRecording(false);
		}
	}

	return {
		accelerator,
		recording,
		error,
		reset: () => void commit(DEFAULT_PALETTE_HOTKEY),
		recorderProps: {
			onFocus: () => setRecording(true),
			onBlur: () => setRecording(false),
			onKeyDown: (e) => {
				if (e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation?.();
					e.currentTarget.blur();
					return;
				}
				if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) return;
				e.preventDefault();
				if (saveInFlightRef.current) return;
				const next = acceleratorFromKeyboardEvent(e);
				if (next) void commit(next);
			},
		},
	};
}
