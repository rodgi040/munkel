import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, RefObject } from 'react';
import { useAppStore } from '../../store/app-store';

const SAVE_ERROR_MS = 4_000;

export interface DisplayNameField {
	editing: boolean;
	edit: () => void;
	saveFailed: boolean;
	inputProps: {
		ref: RefObject<HTMLInputElement>;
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
	const [editing, setEditing] = useState(false);
	const [saveFailed, setSaveFailed] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);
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

	useEffect(() => {
		if (editing) focusInput();
	}, [editing]);

	function focusInput() {
		inputRef.current?.focus();
		inputRef.current?.select();
	}

	function edit() {
		if (editing) focusInput();
		else setEditing(true);
	}

	function finish() {
		clearSaveError();
		focusedRef.current = false;
		valueRef.current = lastSavedRef.current;
		setValue(lastSavedRef.current);
		setEditing(false);
	}

	function clearSaveError() {
		if (errorTimeoutRef.current) {
			clearTimeout(errorTimeoutRef.current);
			errorTimeoutRef.current = null;
		}
		setSaveFailed(false);
	}

	function commit() {
		const name = value.trim();
		if (name === inFlightRef.current) return;
		if (!name || name === lastSavedRef.current) {
			finish();
			return;
		}

		const generation = ++generationRef.current;
		inFlightRef.current = name;
		clearSaveError();

		void updateProfile(name).then(
			() => {
				if (generationRef.current !== generation) return;
				lastSavedRef.current = name;
				inFlightRef.current = null;
				finish();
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
		editing,
		edit,
		saveFailed,
		inputProps: {
			ref: inputRef,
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
				if (e.key !== 'Enter' && e.key !== 'Escape') return;
				e.preventDefault();
				e.stopPropagation();
				if (e.key === 'Enter') commit();
				else finish();
			},
		},
	};
}
