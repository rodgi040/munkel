import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store/app-store';
import type { DisplayInfo } from '../../../shared/types';

export interface DisplayPreference {
	displays: DisplayInfo[];
	preferredDisplayId: number | null;
	select: (displayId: number | null) => Promise<void>;
}

export function useDisplayPreference(settingsOpen: boolean): DisplayPreference {
	const { getDisplays, getPreferredDisplay, setPreferredDisplay } = useAppStore();
	const [displays, setDisplays] = useState<DisplayInfo[]>([]);
	const [preferredDisplayId, setPreferredDisplayId] = useState<number | null>(null);
	const inFlightRef = useRef(false);

	useEffect(() => {
		let mounted = true;
		void getPreferredDisplay().then((id) => {
			if (mounted) setPreferredDisplayId(id);
		});
		return () => {
			mounted = false;
		};
	}, [getPreferredDisplay]);

	useEffect(() => {
		let mounted = true;
		const refreshDisplays = () => {
			void getDisplays().then((list) => {
				if (mounted) setDisplays(list);
			});
		};
		refreshDisplays();
		const unsubscribe = settingsOpen ? window.electronAPI.onDisplaysChanged(refreshDisplays) : undefined;
		return () => {
			mounted = false;
			unsubscribe?.();
		};
	}, [getDisplays, settingsOpen]);

	async function select(displayId: number | null) {
		if (inFlightRef.current || displayId === preferredDisplayId) return;
		inFlightRef.current = true;
		const previous = preferredDisplayId;
		setPreferredDisplayId(displayId);
		try {
			const ok = await setPreferredDisplay(displayId);
			if (!ok) setPreferredDisplayId(previous);
		} catch {
			setPreferredDisplayId(previous);
		} finally {
			inFlightRef.current = false;
		}
	}

	return { displays, preferredDisplayId, select };
}
