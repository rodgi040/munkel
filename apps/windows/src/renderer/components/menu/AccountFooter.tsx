import { Avatar } from '../Avatar';
import { Icon } from '../Icon';
import { StatusPicker } from './StatusPicker';
import { useAppStore } from '../../store/app-store';
import { useCopyFeedback } from '../../lib/useCopyFeedback';

const DEVICE_LOGIN_URL = 'https://github.com/login/device';

export function AccountFooter() {
	const { state, setPresenceStatus, startGitHubLogin, cancelGitHubLogin } = useAppStore();
	const { identity, circles, githubLoginState } = state;
	const [codeCopied, copyCode] = useCopyFeedback();
	const cancel = () => void cancelGitHubLogin();
	const start = () => void startGitHubLogin();

	switch (githubLoginState.phase) {
		case 'requesting':
			return (
				<div className="account-row" role="status">
					<span className="spinner" />
					<span className="account-note">Connecting to GitHub…</span>
					<button type="button" className="control-button control-small" onClick={cancel}>
						Cancel
					</button>
				</div>
			);

		case 'awaiting': {
			const userCode = githubLoginState.userCode;
			return (
				<div className="sign-in-code">
					<div className="account-row">
						<span className="user-code">{userCode}</span>
						{userCode && (
							<button
								type="button"
								className="icon-button"
								data-testid="github-copy-code-button"
								aria-label={codeCopied ? 'Copied' : 'Copy code'}
								onClick={() => void copyCode(userCode)}
							>
								<Icon name={codeCopied ? 'check' : 'copy'} size={15} />
							</button>
						)}
						<button type="button" className="control-button control-small account-end" onClick={cancel}>
							Cancel
						</button>
					</div>
					<p className="caption" role="status">
						{codeCopied ? 'Code copied. Paste it on github.com.' : 'Paste this code on github.com.'}
					</p>
					<button
						type="button"
						className="link-button"
						onClick={() => void window.electronAPI.openExternalUrl(DEVICE_LOGIN_URL)}
					>
						Open browser again
					</button>
				</div>
			);
		}

		case 'fetching':
			return (
				<div className="account-row" role="status">
					<span className="spinner" />
					<span className="account-note">Loading GitHub profile…</span>
				</div>
			);

		case 'failed':
			return (
				<div className="sign-in-failed">
					<p className="field-error" role="alert">
						{githubLoginState.error ?? 'Sign-in failed.'}
					</p>
					<div className="account-actions">
						<button type="button" className="control-button control-small" onClick={start}>
							Retry
						</button>
						<button type="button" className="control-button control-small" onClick={cancel}>
							Dismiss
						</button>
					</div>
				</div>
			);
	}

	if (!identity?.githubLogin) {
		return (
			<div className="sign-in">
				<div className="account-row">
					<button type="button" className="sign-in-button" data-testid="github-sign-in-button" onClick={start}>
						<Icon name="github" size={16} />
						Sign in with GitHub
					</button>
					{circles.length > 0 && (
						<StatusPicker identity={identity} placement="above" onSelect={setPresenceStatus} />
					)}
				</div>
				{circles.length === 0 && <p className="caption">Optional. Adds your name and picture.</p>}
			</div>
		);
	}

	const name = identity.displayName.trim() || identity.githubLogin;
	return (
		<div className="account-row">
			<Avatar
				name={name}
				size={22}
				imageBase64={identity.avatar}
				imageURL={identity.avatarURL}
				status={identity.effectiveStatus}
			/>
			<span className="account-name">{name}</span>
			<StatusPicker identity={identity} placement="above" onSelect={setPresenceStatus} />
		</div>
	);
}
