import { useEffect, useRef, useState } from 'react';

export interface PreferenceToggle {
	enabled: boolean;
	toggle: () => Promise<void>;
}

/** Optimistic on/off preference that snaps back when saving fails. */
export function usePreferenceToggle(
	load: (() => Promise<boolean>) | null,
	save: (enabled: boolean) => Promise<boolean>,
	initial: boolean,
): PreferenceToggle {
	const [enabled, setEnabled] = useState(initial);
	const inFlightRef = useRef(false);

	useEffect(() => {
		if (!load) return;
		let mounted = true;
		void load().then((value) => {
			if (mounted) setEnabled(value);
		});
		return () => {
			mounted = false;
		};
	}, [load]);

	async function toggle() {
		if (inFlightRef.current) return;
		inFlightRef.current = true;
		const next = !enabled;
		setEnabled(next);
		try {
			const ok = await save(next);
			if (!ok) setEnabled(!next);
		} catch {
			setEnabled(!next);
		} finally {
			inFlightRef.current = false;
		}
	}

	return { enabled, toggle };
}
