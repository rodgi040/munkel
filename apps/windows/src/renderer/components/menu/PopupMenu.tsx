import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { Icon } from '../Icon';

const SCREEN_MARGIN = 8;
const ANCHOR_GAP = 4;
const SUBMENU_OVERLAP = 3;
const PANEL_PADDING = 5;
const CHECK_COLUMN_WIDTH = 22;

export interface MenuRow {
	id: string;
	label: string;
	icon?: ReactNode;
	checked?: boolean;
	choice?: 'checkbox' | 'radio';
	disabled?: boolean;
	entries?: MenuEntry[];
	onSelect?: () => void;
}

export type MenuEntry = MenuRow | 'separator';

interface MenuPosition {
	top: number;
	left: number;
}

interface PopupMenuProps {
	label: string;
	entries: MenuEntry[];
	anchorRef: RefObject<HTMLElement>;
	placement: 'below-anchor' | 'checked-row-over-anchor';
	testId?: string;
	onClose: () => void;
}

export function PopupMenu({ label, entries, anchorRef, placement, testId, onClose }: PopupMenuProps) {
	function place(menu: HTMLElement): MenuPosition {
		const anchor = anchorRef.current?.getBoundingClientRect();
		if (!anchor) return { top: SCREEN_MARGIN, left: SCREEN_MARGIN };
		if (placement === 'below-anchor') return keepOnScreen(menu, anchor.bottom + ANCHOR_GAP, anchor.left);
		const checkedRow = menu.querySelector<HTMLElement>('[aria-checked="true"]');
		const rowCenter = checkedRow ? checkedRow.offsetTop + checkedRow.offsetHeight / 2 : 0;
		return keepOnScreen(menu, anchor.top + anchor.height / 2 - rowCenter, anchor.left - CHECK_COLUMN_WIDTH);
	}

	return (
		<>
			<div className="popup-scrim" role="presentation" onClick={onClose} />
			<MenuPanel
				label={label}
				entries={entries}
				testId={testId}
				initialFocus={placement === 'below-anchor' ? 'panel' : 'checked-row'}
				place={place}
				onClose={onClose}
			/>
		</>
	);
}

interface MenuPanelProps {
	label: string;
	entries: MenuEntry[];
	testId?: string;
	initialFocus: 'panel' | 'checked-row' | 'first-row' | 'none';
	place: (menu: HTMLElement) => MenuPosition;
	onClose: () => void;
	onBack?: () => void;
}

function MenuPanel({ label, entries, testId, initialFocus, place, onClose, onBack }: MenuPanelProps) {
	const panelRef = useRef<HTMLDivElement>(null);
	const rowRefs = useRef(new Map<string, HTMLButtonElement>());
	const [position, setPosition] = useState<MenuPosition | null>(null);
	const [activeId, setActiveId] = useState<string | null>(null);
	const [submenu, setSubmenu] = useState<{ id: string; initialFocus: 'first-row' | 'none' } | null>(null);
	const reachable = entries.filter((entry): entry is MenuRow => entry !== 'separator' && !entry.disabled);
	const activeRow = reachable.find((row) => row.id === activeId);
	const openRow = reachable.find((row) => row.id === submenu?.id);

	useLayoutEffect(() => {
		if (panelRef.current) setPosition(place(panelRef.current));
	}, [entries.length]);

	useEffect(() => {
		if (initialFocus === 'none') return;
		const target =
			initialFocus === 'checked-row'
				? reachable.find((row) => row.checked)
				: initialFocus === 'first-row'
					? reachable[0]
					: undefined;
		activate(target?.id ?? null);
	}, [initialFocus]);

	function activate(id: string | null) {
		setActiveId(id);
		if (submenu && submenu.id !== id) setSubmenu(null);
		const row = id === null ? null : rowRefs.current.get(id);
		(row ?? panelRef.current)?.focus();
	}

	function choose(row: MenuRow) {
		if (row.disabled) return;
		if (row.entries) {
			setActiveId(row.id);
			setSubmenu({ id: row.id, initialFocus: 'first-row' });
			return;
		}
		onClose();
		row.onSelect?.();
	}

	function handleHover(row: MenuRow) {
		if (row.disabled) {
			activate(null);
			return;
		}
		activate(row.id);
		if (row.entries && submenu?.id !== row.id) setSubmenu({ id: row.id, initialFocus: 'none' });
	}

	function step(delta: number) {
		if (reachable.length === 0) return;
		const current = activeRow ? reachable.indexOf(activeRow) : delta > 0 ? -1 : 0;
		activate(reachable[(current + delta + reachable.length) % reachable.length].id);
	}

	function handleKeyDown(e: KeyboardEvent) {
		switch (e.key) {
			case 'ArrowDown':
				step(1);
				break;
			case 'ArrowUp':
				step(-1);
				break;
			case 'Home':
				activate(reachable[0]?.id ?? null);
				break;
			case 'End':
				activate(reachable[reachable.length - 1]?.id ?? null);
				break;
			case 'ArrowRight':
				if (activeRow?.entries) choose(activeRow);
				break;
			case 'ArrowLeft':
				onBack?.();
				break;
			case 'Enter':
			case ' ':
				if (activeRow) choose(activeRow);
				break;
			case 'Escape':
			case 'Tab':
				onClose();
				break;
			default:
				return;
		}
		e.preventDefault();
		e.stopPropagation();
	}

	function placeSubmenu(menu: HTMLElement): MenuPosition {
		const parent = panelRef.current?.getBoundingClientRect();
		const row = rowRefs.current.get(submenu?.id ?? '')?.getBoundingClientRect();
		if (!parent || !row) return { top: SCREEN_MARGIN, left: SCREEN_MARGIN };
		const right = parent.right - SUBMENU_OVERLAP;
		const fitsRight = right + menu.offsetWidth + SCREEN_MARGIN <= window.innerWidth;
		const left = fitsRight ? right : parent.left + SUBMENU_OVERLAP - menu.offsetWidth;
		return keepOnScreen(menu, row.top - PANEL_PADDING, left);
	}

	return (
		<>
			<div
				ref={panelRef}
				className="popup-menu"
				role="menu"
				aria-label={label}
				data-testid={testId}
				tabIndex={-1}
				style={position ?? undefined}
				onKeyDown={handleKeyDown}
				onMouseLeave={() => {
					if (!submenu) activate(null);
				}}
			>
				{entries.map((entry, i) =>
					entry === 'separator' ? (
						<div key={`separator-${i}`} className="popup-separator" role="separator" />
					) : (
						<button
							key={entry.id}
							ref={(node) => {
								if (node) rowRefs.current.set(entry.id, node);
								else rowRefs.current.delete(entry.id);
							}}
							type="button"
							role={entry.choice ? `menuitem${entry.choice}` : 'menuitem'}
							className={`popup-row${entry.id === activeId ? ' active' : ''}`}
							data-testid={entry.id}
							aria-checked={entry.choice ? Boolean(entry.checked) : undefined}
							aria-haspopup={entry.entries ? 'menu' : undefined}
							aria-expanded={entry.entries ? submenu?.id === entry.id : undefined}
							aria-disabled={entry.disabled || undefined}
							tabIndex={-1}
							onClick={() => choose(entry)}
							onMouseEnter={() => handleHover(entry)}
						>
							<span className="popup-check">
								{entry.checked && <Icon name="check" size={11} weight={3} />}
							</span>
							{entry.icon && <span className="popup-icon">{entry.icon}</span>}
							<span className="popup-label">{entry.label}</span>
							{entry.entries && <Icon name="chevron-right" size={10} weight={3} className="popup-arrow" />}
						</button>
					),
				)}
			</div>
			{openRow?.entries && submenu && (
				<MenuPanel
					key={openRow.id}
					label={openRow.label}
					entries={openRow.entries}
					initialFocus={submenu.initialFocus}
					place={placeSubmenu}
					onClose={onClose}
					onBack={() => {
						activate(openRow.id);
						setSubmenu(null);
					}}
				/>
			)}
		</>
	);
}

function keepOnScreen(menu: HTMLElement, top: number, left: number): MenuPosition {
	const clamp = (value: number, limit: number) => Math.max(SCREEN_MARGIN, Math.min(value, limit - SCREEN_MARGIN));
	return {
		top: Math.round(clamp(top, window.innerHeight - menu.offsetHeight)),
		left: Math.round(clamp(left, window.innerWidth - menu.offsetWidth)),
	};
}
