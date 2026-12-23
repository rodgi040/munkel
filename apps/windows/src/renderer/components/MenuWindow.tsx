import { useEffect, useState } from 'react';
import { BrandGlyph } from './BrandGlyph';
import { Icon } from './Icon';
import { AccountFooter } from './menu/AccountFooter';
import { ChannelCard } from './menu/ChannelCard';
import { JoinForm } from './menu/JoinForm';
import { LeaveDialog } from './menu/LeaveDialog';
import { QuickSendRow } from './menu/QuickSendRow';
import { SettingsView } from './menu/SettingsView';
import { UpdateStatus } from './menu/UpdateStatus';
import { useChannelComposers } from './menu/useChannelComposers';
import { useDisplayNameField } from './menu/useDisplayNameField';
import { useDisplayPreference } from './menu/useDisplayPreference';
import { useHotkeyRecorder } from './menu/useHotkeyRecorder';
import { usePreferenceToggle } from '../lib/usePreferenceToggle';
import { formatIpcError } from '../lib/ipc-error';
import { useAppStore } from '../store/app-store';
import type { MenuAnchor } from '../../shared/types';

export { CODE_COPY_FEEDBACK_MS } from '../lib/useCopyFeedback';

export default function MenuWindow() {
	const store = useAppStore();
	const { state, leaveCircle } = store;
	const { circles } = state;

	const [anchor, setAnchor] = useState<MenuAnchor>({ vertical: 'bottom', horizontal: 'right' });
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [confirmingLeave, setConfirmingLeave] = useState<string | null>(null);
	const [leaveError, setLeaveError] = useState<string | null>(null);
	const [isDevBuild, setIsDevBuild] = useState(false);

	const composers = useChannelComposers();
	const hotkey = useHotkeyRecorder();
	const displayName = useDisplayNameField();
	const display = useDisplayPreference(settingsOpen);
	const launchAtLogin = usePreferenceToggle(store.getLaunchAtLogin, store.setLaunchAtLogin, false);
	const autoUpdateCheck = usePreferenceToggle(store.getAutoUpdateCheck, store.setAutoUpdateCheck, true);
	const showOwnMessages = usePreferenceToggle(store.getShowOwnMessages, store.setShowOwnMessages, true);
	const allowInScreenshots = usePreferenceToggle(
		isDevBuild ? store.getAllowInScreenshots : null,
		store.setAllowInScreenshots,
		false,
	);

	useEffect(() => {
		const removeShow = window.electronAPI.onMenuShow((nextAnchor) => {
			setAnchor(nextAnchor);
			setSettingsOpen(false);
			setConfirmingLeave(null);
		});
		void window.electronAPI.rendererReady();
		return removeShow;
	}, []);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || e.isComposing) return;
			if (confirmingLeave) setConfirmingLeave(null);
			else if (settingsOpen) setSettingsOpen(false);
			else void window.electronAPI.hideWindow();
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [confirmingLeave, settingsOpen]);

	useEffect(() => {
		let mounted = true;
		void store.isDev().then((dev) => {
			if (mounted) setIsDevBuild(dev);
		});
		return () => {
			mounted = false;
		};
	}, [store.isDev]);

	useEffect(() => {
		if (confirmingLeave && !circles.some((c) => c.code === confirmingLeave)) setConfirmingLeave(null);
	}, [circles, confirmingLeave]);

	async function handleLeave(code: string) {
		setLeaveError(null);
		composers.invalidate(code);
		try {
			await leaveCircle(code);
			composers.discard(code);
		} catch (err) {
			setLeaveError(formatIpcError(err, "Couldn't leave the channel."));
		}
	}

	return (
		<div
			className={`menu-stage menu-stage-${anchor.vertical} menu-stage-${anchor.horizontal}`}
			data-testid="menu-stage"
			onClick={(e) => {
				if (e.target === e.currentTarget) void window.electronAPI.hideWindow();
			}}
		>
			<div className="menu-window glass">
				<div className="menu-view" hidden={settingsOpen}>
					<header className="menu-header">
						<BrandGlyph size={18} />
						<h1 className="menu-title">Munkel</h1>
						<button
							type="button"
							className="icon-button menu-settings"
							data-testid="settings-button"
							aria-label="Settings"
							onClick={() => setSettingsOpen(true)}
						>
							<Icon name="gear" size={16} weight={1.6} />
						</button>
					</header>

					<RelayNotice />
					<UpdateStatus />

					{circles.length === 0 ? (
						<p className="hint">No channels yet. Create one or join with a code.</p>
					) : (
						<div className="channel-list">
							{circles.map((circle) => (
								<ChannelCard
									key={circle.code}
									circle={circle}
									selfMemberId={state.identity?.memberId}
									composer={composers.composerFor(circle.code)}
									onLeave={() => {
										setLeaveError(null);
										setConfirmingLeave(circle.code);
									}}
								/>
							))}
						</div>
					)}
					{leaveError && (
						<p className="field-error" role="alert" data-testid="leave-error">
							{leaveError}
						</p>
					)}

					<JoinForm />
					<QuickSendRow hotkey={hotkey} onOpen={() => void window.electronAPI.showPalette()} />
					<AccountFooter />
				</div>

				{settingsOpen && (
					<div className="menu-view">
						<header className="menu-header">
							<button
								type="button"
								className="icon-button menu-back"
								data-testid="settings-back-button"
								aria-label="Back"
								onClick={() => setSettingsOpen(false)}
							>
								<Icon name="chevron-left" size={16} weight={2.2} />
							</button>
							<h1 className="menu-title">Settings</h1>
						</header>
						<SettingsView
							displayName={displayName}
							display={display}
							showOwnMessages={showOwnMessages}
							launchAtLogin={launchAtLogin}
							autoUpdateCheck={autoUpdateCheck}
							allowInScreenshots={isDevBuild ? allowInScreenshots : null}
						/>
					</div>
				)}

				{confirmingLeave && (
					<LeaveDialog
						code={confirmingLeave}
						onConfirm={() => {
							void handleLeave(confirmingLeave);
							setConfirmingLeave(null);
						}}
						onCancel={() => setConfirmingLeave(null)}
					/>
				)}
			</div>
		</div>
	);
}

function RelayNotice() {
	const { state, relayError, clearRelayError } = useAppStore();
	const offline = state.circles.filter((c) => !c.isConnected);
	if (!relayError || offline.length === 0) return null;

	const subject =
		offline.length === state.circles.length
			? 'Offline.'
			: offline.length === 1
				? `${offline[0].code} is offline.`
				: `${offline.length} channels are offline.`;

	return (
		<div className="relay-error-banner" data-testid="relay-error-banner" role="status">
			<Icon name="warning" size={14} />
			<span className="menu-notice-text">{subject} Reconnecting…</span>
			<button
				type="button"
				className="icon-button"
				data-testid="relay-error-dismiss"
				aria-label="Dismiss"
				onClick={clearRelayError}
			>
				<Icon name="close" size={11} weight={2.4} />
			</button>
		</div>
	);
}
