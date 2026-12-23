import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { useAppStore } from '../../store/app-store';

const SAVE_ERROR_MS = 4_000;

export interface DisplayNameField {
	saveFailed: boolean;
	inputProps: {
		value: string;
		onFocus: () => void;
		onChange: (e: ChangeEvent<HTMLInputElement>) => void;
		onBlur: () => void;
		onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
	};
}

export function useDisplayNameField(): DisplayNameField {
	const { state, updateProfile } = useAppStore();
	const storedName = state.identity?.displayName;
	const [value, setValue] = useState(storedName ?? '');
	const [saveFailed, setSaveFailed] = useState(false);
	const valueRef = useRef(value);
	const focusedRef = useRef(false);
	const lastSavedRef = useRef(storedName ?? '');
	const inFlightRef = useRef<string | null>(null);
	const generationRef = useRef(0);
	const errorTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		if (storedName === undefined) return;
		const isDirty =
			valueRef.current !== lastSavedRef.current && valueRef.current.trim() !== lastSavedRef.current;
		lastSavedRef.current = storedName;
		if (!focusedRef.current && !isDirty) {
			valueRef.current = storedName;
			setValue(storedName);
		}
	}, [storedName]);

	useEffect(() => {
		return () => {
			if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current);
		};
	}, []);

	function clearSaveError() {
		if (errorTimeoutRef.current) {
			clearTimeout(errorTimeoutRef.current);
			errorTimeoutRef.current = null;
		}
		setSaveFailed(false);
	}

	function commit() {
		const name = value.trim();
		if (!name || name === lastSavedRef.current || name === inFlightRef.current) return;

		const generation = ++generationRef.current;
		inFlightRef.current = name;
		clearSaveError();

		void updateProfile(name).then(
			() => {
				if (generationRef.current !== generation) return;
				lastSavedRef.current = name;
				inFlightRef.current = null;
				clearSaveError();
			},
			() => {
				if (generationRef.current !== generation) return;
				inFlightRef.current = null;
				setSaveFailed(true);
				errorTimeoutRef.current = setTimeout(() => {
					setSaveFailed(false);
					errorTimeoutRef.current = null;
				}, SAVE_ERROR_MS);
			},
		);
	}

	return {
		saveFailed,
		inputProps: {
			value,
			onFocus: () => {
				focusedRef.current = true;
			},
			onChange: (e) => {
				valueRef.current = e.target.value;
				setValue(e.target.value);
			},
			onBlur: () => {
				focusedRef.current = false;
				commit();
			},
			onKeyDown: (e) => {
				if (e.key !== 'Enter') return;
				e.preventDefault();
				commit();
				e.currentTarget.blur();
			},
		},
	};
}
