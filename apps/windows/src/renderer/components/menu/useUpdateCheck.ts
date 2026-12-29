import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store/app-store';

export const UP_TO_DATE_NOTICE_MS = 4_000;

export interface UpdateCheck {
	checking: boolean;
	upToDate: boolean;
	check: () => void;
}

export function useUpdateCheck(): UpdateCheck {
	const { state, checkForUpdates } = useAppStore();
	const { phase } = state.updateState;
	const [requested, setRequested] = useState(false);
	const [upToDate, setUpToDate] = useState(false);
	const previousPhaseRef = useRef(phase);

	useEffect(() => {
		const finishedChecking = previousPhaseRef.current === 'checking' && phase !== 'checking';
		previousPhaseRef.current = phase;
		if (!finishedChecking) return;
		setRequested(false);
		if (requested && phase === 'idle') setUpToDate(true);
	}, [phase]);

	useEffect(() => {
		if (!upToDate) return;
		const timer = setTimeout(() => setUpToDate(false), UP_TO_DATE_NOTICE_MS);
		return () => clearTimeout(timer);
	}, [upToDate]);

	function check() {
		setRequested(true);
		setUpToDate(false);
		void checkForUpdates().then(({ ok }) => {
			if (!ok) setRequested(false);
		});
	}

	return { checking: requested && phase === 'checking', upToDate, check };
}
