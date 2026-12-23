import { useAppStore } from '../../store/app-store';

export function UpdateStatus() {
	const { state, checkForUpdates, installUpdate, confirmInstallUpdate, cancelInstallUpdate } = useAppStore();
	const { phase, version, progress, error } = state.updateState;
	if (phase === 'idle' || phase === 'checking') return null;

	const release = version ? `Munkel ${version}` : 'An update';
	const labels: Record<typeof phase, string> = {
		available: `${release} is available.`,
		downloading: progress === undefined ? 'Downloading update…' : `Downloading update… ${Math.round(progress)}%`,
		downloaded: `${release} is ready to install.`,
		confirm: `Restart to install ${version ? `Munkel ${version}` : 'the update'}?`,
		error: error ?? "Couldn't update Munkel.",
	};

	return (
		<div className="menu-notice" role="status" data-testid="update-status">
			<span className="menu-notice-text">{labels[phase]}</span>
			{phase === 'error' && (
				<button type="button" className="control-button control-small" onClick={() => void checkForUpdates()}>
					Retry
				</button>
			)}
			{phase === 'downloaded' && (
				<button type="button" className="control-button control-small" onClick={() => void installUpdate()}>
					Install
				</button>
			)}
			{phase === 'confirm' && (
				<>
					<button type="button" className="control-button control-small" onClick={() => void cancelInstallUpdate()}>
						Later
					</button>
					<button type="button" className="control-button control-small" onClick={() => void confirmInstallUpdate()}>
						Restart
					</button>
				</>
			)}
		</div>
	);
}
