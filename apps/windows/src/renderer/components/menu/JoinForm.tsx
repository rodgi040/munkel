import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Icon } from '../Icon';
import { useAppStore } from '../../store/app-store';
import { formatIpcError } from '../../lib/ipc-error';
import { useWindowHold } from '../../lib/useWindowHold';
import { generateWordCode } from '../../lib/word-codes';

interface JoinFormProps {
	relayFieldOpen: boolean;
	onRelayFieldClose: () => void;
}

export function JoinForm({ relayFieldOpen, onRelayFieldClose }: JoinFormProps) {
	const { joinCircle } = useAppStore();
	const [code, setCode] = useState('');
	const [relayUrl, setRelayUrl] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [joining, setJoining] = useState(false);
	const relayInputRef = useRef<HTMLInputElement>(null);
	useWindowHold(code.trim() !== '' || relayUrl.trim() !== '');

	useEffect(() => {
		if (relayFieldOpen) relayInputRef.current?.focus();
		else setRelayUrl('');
	}, [relayFieldOpen]);

	async function handleJoin(e?: FormEvent) {
		e?.preventDefault();
		const trimmed = code.trim();
		if (!trimmed || joining) return;
		setJoining(true);
		setError(null);
		try {
			await joinCircle(trimmed, relayUrl.trim() || undefined);
			setCode('');
			onRelayFieldClose();
		} catch (err) {
			setError(formatIpcError(err, "Couldn't join the channel."));
		} finally {
			setJoining(false);
		}
	}

	return (
		<form className="join-area" onSubmit={handleJoin}>
			<div className="join-row">
				<input
					className="frosted-field"
					data-testid="join-code-input"
					aria-label="Channel code"
					placeholder="Your channel"
					spellCheck={false}
					value={code}
					onChange={(e) => {
						setCode(e.target.value);
						setError(null);
					}}
				/>
				<button
					type="button"
					className="control-button icon-control"
					data-testid="roll-code-button"
					aria-label="Roll a random code"
					onClick={() => {
						setCode(generateWordCode());
						setError(null);
					}}
				>
					<Icon name="dice" size={15} weight={1.7} />
				</button>
				<button type="submit" className="control-button" disabled={!code.trim() || joining}>
					Join
				</button>
			</div>
			{relayFieldOpen && (
				<>
					<input
						ref={relayInputRef}
						className="frosted-field"
						data-testid="relay-url-input"
						aria-label="Relay URL"
						placeholder="wss://relay.munkel.app"
						spellCheck={false}
						value={relayUrl}
						onChange={(e) => {
							setRelayUrl(e.target.value);
							setError(null);
						}}
					/>
					<p className="caption">Leave empty for the default. Everyone in the channel needs the same relay.</p>
				</>
			)}
			{error && (
				<p className="field-error" role="alert" data-testid="join-error">
					{error}
				</p>
			)}
			<p className="caption">If the channel doesn&apos;t exist yet, it&apos;s created.</p>
		</form>
	);
}
