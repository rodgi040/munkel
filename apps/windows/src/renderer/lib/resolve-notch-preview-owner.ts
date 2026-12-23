import type { IncomingImage, NotchPreviewMode } from '../../shared/types';

export interface NotchHistoryImage {
	image: IncomingImage;
	group: string;
}

export function findHistoryImage(
	history: ReadonlyArray<{ group: string; images?: IncomingImage[] }>,
	imageId: string | null,
): NotchHistoryImage | null {
	if (!imageId) return null;
	for (const entry of history) {
		const image = entry.images?.find((candidate) => candidate.id === imageId);
		if (image) return { image, group: entry.group };
	}
	return null;
}

export function resolveNotchPreviewMode(input: {
	lightbox: NotchHistoryImage | null;
	hovered: NotchHistoryImage | null;
}): NotchPreviewMode {
	if (input.lightbox) return 'lightbox';
	if (input.hovered) return 'hover';
	return 'off';
}
