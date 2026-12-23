import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '../Icon';
import type { IdentityState, PresenceStatus } from '../../../shared/types';

const STATUS_OPTIONS: { value: PresenceStatus; label: string }[] = [
	{ value: 'online', label: 'Online' },
	{ value: 'dnd', label: 'Do Not Disturb' },
	{ value: 'away', label: 'Away' },
];

interface StatusPickerProps {
	identity: IdentityState | null;
	placement: 'above' | 'below';
	onSelect: (status: PresenceStatus) => Promise<void>;
}

export function StatusPicker({ identity, placement, onSelect }: StatusPickerProps) {
	const [open, setOpen] = useState(false);
	const [failed, setFailed] = useState(false);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
	const current = identity?.presenceStatus ?? 'online';
	const currentIndex = Math.max(0, STATUS_OPTIONS.findIndex((option) => option.value === current));

	useEffect(() => {
		if (open) itemRefs.current[currentIndex]?.focus();
	}, [open]);

	function close() {
		setOpen(false);
		buttonRef.current?.focus();
	}

	async function choose(status: PresenceStatus) {
		close();
		setFailed(false);
		try {
			await onSelect(status);
		} catch {
			setFailed(true);
		}
	}

	function handleMenuKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
		if (e.key === 'Escape' || e.key === 'Tab') {
			e.preventDefault();
			e.stopPropagation();
			close();
			return;
		}
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		e.preventDefault();
		const delta = e.key === 'ArrowDown' ? 1 : -1;
		itemRefs.current[(index + delta + STATUS_OPTIONS.length) % STATUS_OPTIONS.length]?.focus();
	}

	return (
		<div className="status-picker">
			<button
				ref={buttonRef}
				type="button"
				className="status-picker-button"
				data-testid="status-picker"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={`Status: ${STATUS_OPTIONS[currentIndex].label}`}
				onClick={() => setOpen((wasOpen) => !wasOpen)}
			>
				<span className={`status-dot status-dot-${current}`} />
				{STATUS_OPTIONS[currentIndex].label}
				<Icon name="chevron-up-down" size={12} weight={2.2} />
			</button>
			{open && (
				<>
					<div className="status-scrim" role="presentation" onClick={close} />
					<div className={`status-menu status-menu-${placement}`} role="menu" aria-label="Status">
						{STATUS_OPTIONS.map((option, i) => (
							<button
								key={option.value}
								ref={(node) => {
									itemRefs.current[i] = node;
								}}
								type="button"
								role="menuitemradio"
								aria-checked={option.value === current}
								className="status-menu-item"
								data-testid={`status-option-${option.value}`}
								tabIndex={-1}
								onClick={() => void choose(option.value)}
								onKeyDown={(e) => handleMenuKeyDown(e, i)}
							>
								<span className={`status-dot status-dot-${option.value}`} />
								<span className="status-menu-label">{option.label}</span>
								{option.value === current && <Icon name="check" size={13} weight={2.4} />}
							</button>
						))}
					</div>
				</>
			)}
			{failed && (
				<p className="field-error status-error" role="alert" data-testid="status-error">
					Couldn&apos;t change your status.
				</p>
			)}
		</div>
	);
}
