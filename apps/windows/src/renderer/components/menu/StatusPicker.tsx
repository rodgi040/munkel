import { useRef, useState } from 'react';
import { Icon } from '../Icon';
import { PopupMenu } from './PopupMenu';
import type { IdentityState, PresenceStatus } from '../../../shared/types';

const STATUS_OPTIONS: { value: PresenceStatus; label: string }[] = [
	{ value: 'online', label: 'Online' },
	{ value: 'dnd', label: 'Do Not Disturb' },
	{ value: 'away', label: 'Away' },
];

interface StatusPickerProps {
	identity: IdentityState | null;
	onSelect: (status: PresenceStatus) => Promise<void>;
}

export function StatusPicker({ identity, onSelect }: StatusPickerProps) {
	const [open, setOpen] = useState(false);
	const [failed, setFailed] = useState(false);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const current = STATUS_OPTIONS.find((option) => option.value === identity?.presenceStatus) ?? STATUS_OPTIONS[0];

	async function choose(status: PresenceStatus) {
		setFailed(false);
		try {
			await onSelect(status);
		} catch {
			setFailed(true);
		}
	}

	return (
		<div className="status-picker">
			{failed && (
				<p className="field-error" role="alert" data-testid="status-error">
					Couldn&apos;t change your status.
				</p>
			)}
			<button
				ref={buttonRef}
				type="button"
				className="status-picker-button"
				data-testid="status-picker"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={`Status: ${current.label}`}
				onClick={() => setOpen((wasOpen) => !wasOpen)}
			>
				<StatusSymbol status={current.value} />
				{current.label}
				<Icon name="chevron-up-down" size={11} weight={2.4} />
			</button>
			{open && (
				<PopupMenu
					label="Status"
					entries={STATUS_OPTIONS.map((option) => ({
						id: `status-option-${option.value}`,
						label: option.label,
						icon: <StatusSymbol status={option.value} />,
						choice: 'radio' as const,
						checked: option.value === current.value,
						onSelect: () => void choose(option.value),
					}))}
					anchorRef={buttonRef}
					placement="checked-row-over-anchor"
					onClose={() => {
						setOpen(false);
						buttonRef.current?.focus();
					}}
				/>
			)}
		</div>
	);
}

function StatusSymbol({ status }: { status: PresenceStatus }) {
	return (
		<span className={`status-symbol status-symbol-${status}`}>
			{status === 'online' ? (
				<Icon name="circle-fill" size={10} />
			) : (
				<Icon name={status === 'dnd' ? 'moon' : 'clock'} size={12} />
			)}
		</span>
	);
}
