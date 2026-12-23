import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, RefObject } from 'react';
import { Avatar } from '../Avatar';
import { Icon } from '../Icon';
import { memberLabel } from '../../../shared/member-label';
import type { Member } from '../../../shared/types';

const TOOLTIP_DELAY_MS = 120;
const CHIP_SIZE = 26;

interface Tooltip {
	value: string;
	top: number;
	left: number;
	align: 'start' | 'center' | 'end';
}

interface RecipientChipsProps {
	members: Member[];
	recipient: string;
	/** Tooltips are placed inside this box: the chip row itself scrolls and clips. */
	cardRef: RefObject<HTMLDivElement>;
	onRecipientChange: (memberId: string) => void;
	onPick: () => void;
}

export function RecipientChips({ members, recipient, cardRef, onRecipientChange, onPick }: RecipientChipsProps) {
	const targets = [
		{ value: '', label: 'Everyone', member: null as Member | null },
		...members.map((member) => ({ value: member.memberId, label: memberLabel(member), member })),
	];
	const values = targets.map((target) => target.value);
	const tabStop = values.includes(recipient) ? recipient : '';
	const chipRefs = useRef(new Map<string, HTMLButtonElement>());
	const [tooltip, setTooltip] = useState<Tooltip | null>(null);
	const tooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	// A chip that disappears under the pointer never reports mouseleave.
	const tooltipTarget = targets.find((target) => target.value === tooltip?.value);

	function hideTooltip() {
		if (tooltipTimerRef.current) clearTimeout(tooltipTimerRef.current);
		tooltipTimerRef.current = null;
		setTooltip(null);
	}

	useEffect(() => {
		return () => {
			if (tooltipTimerRef.current) clearTimeout(tooltipTimerRef.current);
		};
	}, []);

	function scheduleTooltip(e: MouseEvent<HTMLButtonElement>, value: string) {
		const card = cardRef.current?.getBoundingClientRect();
		const chip = e.currentTarget.getBoundingClientRect();
		if (!card) return;
		const center = chip.left + chip.width / 2 - card.left;
		const share = center / card.width;
		const align = share < 0.3 ? 'start' : share > 0.7 ? 'end' : 'center';
		const left = align === 'start' ? chip.left - card.left : align === 'end' ? chip.right - card.left : center;
		if (tooltipTimerRef.current) clearTimeout(tooltipTimerRef.current);
		tooltipTimerRef.current = setTimeout(
			() => setTooltip({ value, left, align, top: chip.top - card.top - 5 }),
			TOOLTIP_DELAY_MS,
		);
	}

	function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, value: string) {
		let delta: number;
		if (e.key === 'ArrowRight' || e.key === 'ArrowDown') delta = 1;
		else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') delta = -1;
		else return;
		e.preventDefault();
		const next = values[(values.indexOf(value) + delta + values.length) % values.length];
		onRecipientChange(next);
		chipRefs.current.get(next)?.focus();
	}

	return (
		<>
			<div className="channel-recipients" role="radiogroup" aria-label="Recipient" data-testid="recipient-row">
				{targets.map(({ value, label, member }) => {
					const selected = recipient === value;
					return (
						<button
							key={value || 'everyone'}
							type="button"
							role="radio"
							ref={(node) => {
								if (node) chipRefs.current.set(value, node);
								else chipRefs.current.delete(value);
							}}
							className={`recipient-chip${selected ? ' selected' : ''}`}
							aria-label={label}
							aria-checked={selected}
							tabIndex={tabStop === value ? 0 : -1}
							data-testid={member ? `recipient-chip-${value}` : 'recipient-chip-all'}
							onClick={() => {
								onRecipientChange(value);
								onPick();
							}}
							onKeyDown={(e) => handleKeyDown(e, value)}
							onMouseEnter={(e) => scheduleTooltip(e, value)}
							onMouseLeave={hideTooltip}
						>
							{member ? (
								<Avatar
									name={label}
									size={CHIP_SIZE}
									imageBase64={member.avatar}
									imageURL={member.avatarURL}
									status={member.status}
								/>
							) : (
								<span className="recipient-chip-globe">
									<Icon name="globe" size={15} weight={1.7} />
								</span>
							)}
						</button>
					);
				})}
				{members.length === 0 && <p className="caption recipient-empty">No one else online</p>}
			</div>
			{tooltip && tooltipTarget && (
				<span
					className={`chip-tooltip chip-tooltip-${tooltip.align}`}
					role="tooltip"
					style={{ top: tooltip.top, left: tooltip.left }}
				>
					{tooltipTarget.label}
				</span>
			)}
		</>
	);
}
