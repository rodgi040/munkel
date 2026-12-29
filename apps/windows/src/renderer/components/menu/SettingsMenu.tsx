import { useRef } from 'react';
import { Icon } from '../Icon';
import { PopupMenu, type MenuEntry } from './PopupMenu';
import { useAppStore } from '../../store/app-store';
import type { DisplayPreference } from './useDisplayPreference';
import type { UpdateCheck } from './useUpdateCheck';
import type { PreferenceToggle } from '../../lib/usePreferenceToggle';

interface SettingsMenuProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	display: DisplayPreference;
	updateCheck: UpdateCheck;
	autoUpdateCheck: PreferenceToggle;
	launchAtLogin: PreferenceToggle;
	showOwnMessages: PreferenceToggle;
	allowInScreenshots: PreferenceToggle | null;
	relayFieldOpen: boolean;
	onToggleRelayField: () => void;
	onChangeName: () => void;
}

function toggleRow(id: string, label: string, preference: PreferenceToggle): MenuEntry {
	return {
		id: `${id}-checkbox`,
		label,
		choice: 'checkbox',
		checked: preference.enabled,
		onSelect: () => void preference.toggle(),
	};
}

function displayRows({ displays, preferredDisplayId, select }: DisplayPreference): MenuEntry[] {
	const options = [
		{ id: null as number | null, label: 'Automatic', testId: 'preferred-display-auto' },
		...displays.map((d) => ({ id: d.id as number | null, label: d.label, testId: `preferred-display-${d.id}` })),
	];
	if (preferredDisplayId !== null && !displays.some((d) => d.id === preferredDisplayId)) {
		options.push({ id: preferredDisplayId, label: 'Not connected', testId: 'preferred-display-missing' });
	}
	return options.map((option) => ({
		id: option.testId,
		label: option.label,
		choice: 'radio',
		checked: option.id === preferredDisplayId,
		onSelect: () => void select(option.id),
	}));
}

export function SettingsMenu(props: SettingsMenuProps) {
	const { open, onOpenChange, updateCheck, allowInScreenshots } = props;
	const { state, showAbout, installUpdate, githubLogout } = useAppStore();
	const { phase, version } = state.updateState;
	const buttonRef = useRef<HTMLButtonElement>(null);

	const updateRows: MenuEntry[] = version
		? [
				{
					id: 'update-to-button',
					label: `Update to ${version}…`,
					disabled: phase !== 'downloaded',
					onSelect: () => void installUpdate(),
				},
			]
		: [];
	const devRows: MenuEntry[] = allowInScreenshots
		? [toggleRow('allow-in-screenshots', 'Allow in screenshots', allowInScreenshots)]
		: [];
	const signOutRows: MenuEntry[] = state.identity?.githubLogin
		? [{ id: 'sign-out-button', label: 'Sign out', onSelect: () => void githubLogout() }]
		: [];

	const entries: MenuEntry[] = [
		{ id: 'about-munkel-button', label: 'About Munkel', onSelect: () => void showAbout() },
		...updateRows,
		{
			id: 'check-for-updates-button',
			label: 'Check for Updates…',
			disabled: phase !== 'idle' && phase !== 'error',
			onSelect: updateCheck.check,
		},
		toggleRow('auto-update-check', 'Check Automatically', props.autoUpdateCheck),
		{ id: 'quick-send-button', label: 'Quick send…', onSelect: () => void window.electronAPI.showPalette() },
		'separator',
		toggleRow('launch-at-login', 'Launch at Login', props.launchAtLogin),
		'separator',
		{ id: 'preferred-display-button', label: 'Preferred Display', entries: displayRows(props.display) },
		'separator',
		toggleRow('show-own-messages', 'Show Sent Messages in Notch', props.showOwnMessages),
		{ id: 'change-name-button', label: 'Change Name…', onSelect: props.onChangeName },
		{
			id: 'custom-relay-button',
			label: 'Custom Relay…',
			choice: 'checkbox',
			checked: props.relayFieldOpen,
			onSelect: props.onToggleRelayField,
		},
		...devRows,
		'separator',
		...signOutRows,
		{ id: 'quit-button', label: 'Quit Munkel', onSelect: () => void window.electronAPI.quitApp() },
	];

	return (
		<>
			<button
				ref={buttonRef}
				type="button"
				className="icon-button menu-settings"
				data-testid="settings-button"
				aria-label="Settings"
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => onOpenChange(!open)}
			>
				<Icon name="gear" size={16} weight={1.5} />
			</button>
			{open && (
				<PopupMenu
					label="Settings"
					entries={entries}
					anchorRef={buttonRef}
					placement="below-anchor"
					testId="settings-menu"
					onClose={() => {
						onOpenChange(false);
						buttonRef.current?.focus();
					}}
				/>
			)}
		</>
	);
}
