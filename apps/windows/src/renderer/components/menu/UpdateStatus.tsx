import { useAppStore } from '../../store/app-store';
import type { UpdateCheck } from './useUpdateCheck';

export function UpdateStatus({ updateCheck }: { updateCheck: UpdateCheck }) {
	const { state, installUpdate, confirmInstallUpdate, cancelInstallUpdate } = useAppStore();
	const { phase, version, progress, error } = state.updateState;

	const release = version ? `Munkel ${version}` : 'An update';
	const labels: Record<typeof phase, string | null> = {
		idle: updateCheck.upToDate ? 'Munkel is up to date.' : null,
		checking: updateCheck.checking ? 'Checking for updates…' : null,
		available: `${release} is available.`,
		downloading: progress === undefined ? 'Downloading update…' : `Downloading update… ${Math.round(progress)}%`,
		downloaded: `${release} is ready to install.`,
		confirm: `Restart to install ${version ? `Munkel ${version}` : 'the update'}?`,
		error: error ?? "Couldn't update Munkel.",
	};
	const label = labels[phase];
	if (label === null) return null;

	return (
		<div className="menu-notice" role="status" data-testid="update-status">
			<span className="menu-notice-text">{label}</span>
			{phase === 'error' && (
				<button type="button" className="control-button control-small" onClick={updateCheck.check}>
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
