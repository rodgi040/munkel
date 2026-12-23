import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from '../Icon';
import { StatusPicker } from './StatusPicker';
import { useAppStore } from '../../store/app-store';
import type { DisplayNameField } from './useDisplayNameField';
import type { DisplayPreference } from './useDisplayPreference';
import type { PreferenceToggle } from '../../lib/usePreferenceToggle';

interface SettingsViewProps {
	displayName: DisplayNameField;
	display: DisplayPreference;
	showOwnMessages: PreferenceToggle;
	launchAtLogin: PreferenceToggle;
	autoUpdateCheck: PreferenceToggle;
	/** Null outside development builds. */
	allowInScreenshots: PreferenceToggle | null;
}

export function SettingsView(props: SettingsViewProps) {
	const { displayName, display } = props;
	const { state, setPresenceStatus, githubLogout, showAbout } = useAppStore();
	const { identity } = state;
	const isAutoAway = identity?.effectiveStatus === 'away' && identity.presenceStatus === 'online';

	return (
		<div className="settings-view" data-testid="settings-view">
			<SettingsGroup title="Profile">
				<label className="settings-row">
					<span className="settings-label">Name</span>
					<input
						className="settings-input"
						data-testid="display-name-input"
						placeholder="Your name"
						spellCheck={false}
						{...displayName.inputProps}
					/>
				</label>
				{displayName.saveFailed && (
					<p className="field-error settings-note" role="alert" data-testid="display-name-error">
						Couldn&apos;t save. Press Enter to try again.
					</p>
				)}
				<div className="settings-row">
					<span className="settings-label">
						Status
						{isAutoAway && <span className="caption">Away while idle</span>}
					</span>
					<StatusPicker identity={identity} placement="below" onSelect={setPresenceStatus} />
				</div>
			</SettingsGroup>

			<SettingsGroup title="Notch">
				<SwitchRow label="Show sent messages in notch" testId="show-own-messages" preference={props.showOwnMessages} />
				<DisplayPicker {...display} />
			</SettingsGroup>

			<SettingsGroup title="General">
				<SwitchRow label="Launch at login" testId="launch-at-login" preference={props.launchAtLogin} />
				<SwitchRow
					label="Check for updates automatically"
					testId="auto-update-check"
					preference={props.autoUpdateCheck}
				/>
				{props.allowInScreenshots && (
					<SwitchRow label="Allow in screenshots" testId="allow-in-screenshots" preference={props.allowInScreenshots} />
				)}
			</SettingsGroup>

			<div className="settings-card">
				<CheckForUpdatesRow />
				<ActionRow testId="about-munkel-button" onClick={() => void showAbout()}>
					About Munkel
				</ActionRow>
				{identity?.githubLogin && (
					<ActionRow testId="sign-out-button" onClick={() => void githubLogout()}>
						Sign out
						<span className="settings-value">@{identity.githubLogin}</span>
					</ActionRow>
				)}
				<ActionRow testId="quit-button" onClick={() => void window.electronAPI.quitApp()}>
					Quit Munkel
				</ActionRow>
			</div>
		</div>
	);
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="settings-group" aria-label={title}>
			<h2 className="settings-heading">{title}</h2>
			<div className="settings-card">{children}</div>
		</section>
	);
}

function ActionRow({ testId, onClick, children }: { testId: string; onClick: () => void; children: ReactNode }) {
	return (
		<button type="button" className="settings-row settings-action" data-testid={testId} onClick={onClick}>
			{children}
		</button>
	);
}

function SwitchRow({ label, testId, preference }: { label: string; testId: string; preference: PreferenceToggle }) {
	return (
		<div className="settings-row" data-testid={`${testId}-row`}>
			<span className="settings-label" id={`${testId}-label`}>
				{label}
			</span>
			<button
				type="button"
				role="switch"
				className="switch"
				aria-checked={preference.enabled}
				aria-labelledby={`${testId}-label`}
				data-testid={`${testId}-checkbox`}
				onClick={() => void preference.toggle()}
			>
				<span className="switch-thumb" />
			</button>
		</div>
	);
}

function CheckForUpdatesRow() {
	const { state, checkForUpdates } = useAppStore();
	const { phase } = state.updateState;
	const [upToDate, setUpToDate] = useState(false);
	const requestedRef = useRef(false);
	const previousPhaseRef = useRef(phase);

	useEffect(() => {
		if (previousPhaseRef.current === 'checking' && phase === 'idle' && requestedRef.current) setUpToDate(true);
		if (phase !== 'checking' && phase !== 'idle') setUpToDate(false);
		previousPhaseRef.current = phase;
	}, [phase]);

	return (
		<ActionRow
			testId="check-for-updates-button"
			onClick={() => {
				requestedRef.current = true;
				setUpToDate(false);
				void checkForUpdates();
			}}
		>
			Check for updates
			<span className="settings-value" role="status">
				{phase === 'checking' ? 'Checking…' : upToDate ? 'Up to date' : ''}
			</span>
		</ActionRow>
	);
}

function DisplayPicker({ displays, preferredDisplayId, select }: DisplayPreference) {
	const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
	const options = [
		{ id: null as number | null, label: 'Automatic', testId: 'preferred-display-auto' },
		...displays.map((d) => ({ id: d.id as number | null, label: d.label, testId: `preferred-display-${d.id}` })),
	];
	if (preferredDisplayId !== null && !displays.some((d) => d.id === preferredDisplayId)) {
		options.push({ id: preferredDisplayId, label: 'Not connected', testId: 'preferred-display-missing' });
	}

	return (
		<div className="settings-display">
			<span className="settings-label" id="preferred-display-label">
				Preferred display
			</span>
			<div role="radiogroup" aria-labelledby="preferred-display-label" data-testid="preferred-display-picker">
				{options.map((option, i) => {
					const selected = option.id === preferredDisplayId;
					return (
						<button
							key={option.testId}
							ref={(node) => {
								optionRefs.current[i] = node;
							}}
							type="button"
							role="radio"
							aria-checked={selected}
							tabIndex={selected ? 0 : -1}
							className="settings-option"
							data-testid={option.testId}
							onClick={() => void select(option.id)}
							onKeyDown={(e) => {
								if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
								e.preventDefault();
								const next = (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
								void select(options[next].id);
								optionRefs.current[next]?.focus();
							}}
						>
							<span className="settings-option-label">{option.label}</span>
							{selected && <Icon name="check" size={14} weight={2.4} />}
						</button>
					);
				})}
			</div>
		</div>
	);
}
