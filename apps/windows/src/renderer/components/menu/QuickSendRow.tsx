import { Icon } from '../Icon';
import { DEFAULT_PALETTE_HOTKEY, formatAcceleratorLabel } from '../../../shared/accelerator';
import type { HotkeyRecorder } from './useHotkeyRecorder';

export function QuickSendRow({ hotkey, onOpen }: { hotkey: HotkeyRecorder; onOpen: () => void }) {
	const { accelerator, recording, error } = hotkey;
	const label = accelerator ? formatAcceleratorLabel(accelerator) : 'Set shortcut';

	return (
		<div className="quick-send">
			<div className="quick-send-row">
				<button type="button" className="quick-send-open" data-testid="quick-send-button" onClick={onOpen}>
					<Icon name="send" size={14} />
					Quick send
				</button>
				{accelerator !== DEFAULT_PALETTE_HOTKEY && (
					<button
						type="button"
						className="icon-button"
						data-testid="palette-hotkey-reset"
						aria-label="Reset shortcut to default"
						onClick={hotkey.reset}
					>
						<Icon name="reset" size={13} weight={2} />
					</button>
				)}
				<button
					type="button"
					className={`hotkey-recorder${recording ? ' recording' : ''}`}
					data-testid="palette-hotkey-recorder"
					aria-label={`Quick send shortcut: ${label}. Press a key combination to change it.`}
					{...hotkey.recorderProps}
				>
					{recording ? 'Type shortcut…' : label}
				</button>
			</div>
			{error && (
				<p className="field-error" role="alert" data-testid="palette-hotkey-error">
					{error}
				</p>
			)}
		</div>
	);
}
