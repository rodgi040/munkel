import { useEffect, useState } from 'react';
import { BrandGlyph } from './BrandGlyph';
import { Icon } from './Icon';
import { AccountFooter } from './menu/AccountFooter';
import { ChannelCard } from './menu/ChannelCard';
import { JoinForm } from './menu/JoinForm';
import { LeaveDialog } from './menu/LeaveDialog';
import { QuickSendRow } from './menu/QuickSendRow';
import { SettingsMenu } from './menu/SettingsMenu';
import { UpdateStatus } from './menu/UpdateStatus';
import { useChannelComposers } from './menu/useChannelComposers';
import { useDisplayNameField } from './menu/useDisplayNameField';
import { useDisplayPreference } from './menu/useDisplayPreference';
import { useHotkeyRecorder } from './menu/useHotkeyRecorder';
import { useUpdateCheck } from './menu/useUpdateCheck';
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
	const [openings, setOpenings] = useState(0);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [relayFieldOpen, setRelayFieldOpen] = useState(false);
	const [confirmingLeave, setConfirmingLeave] = useState<string | null>(null);
	const [leaveError, setLeaveError] = useState<string | null>(null);
	const [isDevBuild, setIsDevBuild] = useState(false);

	const composers = useChannelComposers();
	const hotkey = useHotkeyRecorder();
	const displayName = useDisplayNameField();
	const updateCheck = useUpdateCheck();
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
			setOpenings((count) => count + 1);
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
			<div className="menu-window">
				<div className="menu-view">
					<header className="menu-header">
						<BrandGlyph size={16} />
						<h1 className="menu-title">Munkel</h1>
						<SettingsMenu
							open={settingsOpen}
							onOpenChange={setSettingsOpen}
							display={display}
							updateCheck={updateCheck}
							autoUpdateCheck={autoUpdateCheck}
							launchAtLogin={launchAtLogin}
							showOwnMessages={showOwnMessages}
							allowInScreenshots={isDevBuild ? allowInScreenshots : null}
							relayFieldOpen={relayFieldOpen}
							onToggleRelayField={() => setRelayFieldOpen((wasOpen) => !wasOpen)}
							onChangeName={displayName.edit}
						/>
					</header>

					<RelayNotice />
					<UpdateStatus updateCheck={updateCheck} />

					{circles.length === 0 ? (
						<p className="hint menu-empty">No channels yet. Create one or join with a code.</p>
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

					<JoinForm relayFieldOpen={relayFieldOpen} onRelayFieldClose={() => setRelayFieldOpen(false)} />
					<QuickSendRow hotkey={hotkey} />
					<AccountFooter displayName={displayName} menuOpenings={openings} />
				</div>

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
			<Icon name="warning" size={12} />
			<span className="menu-notice-text">{subject} Reconnecting…</span>
			<button
				type="button"
				className="icon-button"
				data-testid="relay-error-dismiss"
				aria-label="Dismiss"
				onClick={clearRelayError}
			>
				<Icon name="close" size={10} weight={2.6} />
			</button>
		</div>
	);
}
