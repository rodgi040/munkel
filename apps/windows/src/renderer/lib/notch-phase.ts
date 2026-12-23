import type { NotchMessage } from '../../shared/types';

/** `full`: the card is open for a new message. `rest`: only the small tab is left. */
export type NotchPhase = 'full' | 'rest';

export const NOTCH_HISTORY_MS = 60_000;
/** How long the card stays after the pointer leaves it. */
export const NOTCH_AFTER_READ_MS = 1_000;

const IMAGE_DISPLAY_MS = 6_000;
const MIN_DISPLAY_MS = 4_000;
const MAX_DISPLAY_MS = 8_000;

/** Same formula as `NotchPresenter.displayDuration` in the macOS app. */
export function notchDisplayMs(message: Pick<NotchMessage, 'text' | 'images'>): number {
	if (message.images?.length) return IMAGE_DISPLAY_MS;
	return Math.min(MAX_DISPLAY_MS, Math.max(MIN_DISPLAY_MS, 3_000 + message.text.length * 40));
}
