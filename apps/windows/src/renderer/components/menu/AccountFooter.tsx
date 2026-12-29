import { useAppStore } from '../../store/app-store';
import { useCopyFeedback } from '../../lib/useCopyFeedback';
import { Avatar } from '../Avatar';
import { Icon } from '../Icon';
import { StatusPicker } from './StatusPicker';
import type { DisplayNameField } from './useDisplayNameField';

const DEVICE_LOGIN_URL = 'https://github.com/login/device';
const FOOTER_AVATAR_SIZE = 20;

export function AccountFooter({ displayName, menuOpenings }: { displayName: DisplayNameField; menuOpenings: number }) {
	const { state, setPresenceStatus, startGitHubLogin, cancelGitHubLogin } = useAppStore();
	const { identity, circles, githubLoginState } = state;
	const [codeCopied, copyCode] = useCopyFeedback();
	const cancel = () => void cancelGitHubLogin();
	const start = () => void startGitHubLogin();

	if (displayName.editing) {
		return (
			<div className="account menu-section">
				<div className="account-row">
					<Avatar
						name={identity?.displayName ?? ''}
						size={FOOTER_AVATAR_SIZE}
						imageBase64={identity?.avatar}
						imageURL={identity?.avatarURL}
					/>
					<input
						className="frosted-field"
						data-testid="display-name-input"
						aria-label="Your name"
						placeholder="Your name"
						spellCheck={false}
						{...displayName.inputProps}
					/>
				</div>
				{displayName.saveFailed && (
					<p className="field-error" role="alert" data-testid="display-name-error">
						Couldn&apos;t save. Press Enter to try again.
					</p>
				)}
			</div>
		);
	}

	switch (githubLoginState.phase) {
		case 'requesting':
			return (
				<div className="account-row menu-section" role="status">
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
				<div className="account menu-section">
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
								<Icon name={codeCopied ? 'check' : 'copy'} size={14} />
							</button>
						)}
						<button type="button" className="control-button control-small account-end" onClick={cancel}>
							Cancel
						</button>
					</div>
					<p className="caption" role="status">
						{codeCopied ? 'Code copied — paste it on github.com.' : 'Paste this code on github.com.'}
					</p>
					<button
						type="button"
						className="control-button control-small"
						onClick={() => {
							if (userCode) void copyCode(userCode);
							void window.electronAPI.openExternalUrl(DEVICE_LOGIN_URL);
						}}
					>
						Open browser again
					</button>
				</div>
			);
		}

		case 'fetching':
			return (
				<div className="account-row menu-section" role="status">
					<span className="spinner" />
					<span className="account-note">Loading GitHub profile…</span>
				</div>
			);

		case 'failed':
			return (
				<div className="account-row menu-section">
					<p className="field-error account-error" role="alert">
						{githubLoginState.error ?? 'Sign-in failed.'}
					</p>
					<button type="button" className="control-button control-small" onClick={start}>
						Retry
					</button>
					<button type="button" className="control-button control-small" onClick={cancel}>
						Dismiss
					</button>
				</div>
			);
	}

	if (!identity?.githubLogin) {
		return (
			<div className="account menu-section">
				<div className="account-row account-sign-in">
					<button type="button" className="control-button" data-testid="github-sign-in-button" onClick={start}>
						<Icon name="github" size={13} />
						Sign in with GitHub
					</button>
					{circles.length > 0 && <StatusPicker key={menuOpenings} identity={identity} onSelect={setPresenceStatus} />}
				</div>
				{circles.length === 0 && <p className="caption">Optional. Adds your name and picture.</p>}
			</div>
		);
	}

	const name = identity.displayName.trim() || identity.githubLogin;
	return (
		<div className="account-row menu-section">
			<Avatar
				name={name}
				size={FOOTER_AVATAR_SIZE}
				imageBase64={identity.avatar}
				imageURL={identity.avatarURL}
				status={identity.effectiveStatus}
			/>
			<span className="account-name">{name}</span>
			<StatusPicker key={menuOpenings} identity={identity} onSelect={setPresenceStatus} />
		</div>
	);
}
