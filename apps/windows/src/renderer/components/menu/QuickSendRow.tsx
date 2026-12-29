import { Icon } from '../Icon';
import { DEFAULT_PALETTE_HOTKEY, formatAcceleratorLabel } from '../../../shared/accelerator';
import type { HotkeyRecorder } from './useHotkeyRecorder';

export function QuickSendRow({ hotkey }: { hotkey: HotkeyRecorder }) {
	const { accelerator, recording, error } = hotkey;
	const label = accelerator ? formatAcceleratorLabel(accelerator) : 'Record Shortcut';
	const resettable = accelerator !== DEFAULT_PALETTE_HOTKEY && !recording;

	return (
		<div className="quick-send menu-section">
			<div className="quick-send-row">
				<Icon name="send-outline" size={15} weight={1.5} />
				<span className="quick-send-label">Quick send</span>
				<div className={`hotkey-field${recording ? ' recording' : ''}`}>
					<button
						type="button"
						className={`hotkey-recorder${recording || !accelerator ? ' hotkey-placeholder' : ''}`}
						data-testid="palette-hotkey-recorder"
						aria-label={`Quick send shortcut: ${label}. Press a key combination to change it.`}
						{...hotkey.recorderProps}
					>
						{recording ? 'Press Shortcut' : label}
					</button>
					{resettable && (
						<button
							type="button"
							className="hotkey-reset"
							data-testid="palette-hotkey-reset"
							aria-label="Reset shortcut to default"
							onClick={hotkey.reset}
						>
							<Icon name="close-circle" size={14} />
						</button>
					)}
				</div>
			</div>
			{error && (
				<p className="field-error" role="alert" data-testid="palette-hotkey-error">
					{error}
				</p>
			)}
		</div>
	);
}
