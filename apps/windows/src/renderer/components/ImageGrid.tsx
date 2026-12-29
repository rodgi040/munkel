import type { CSSProperties } from 'react';
import { normalizeSafeImageMime } from '../../shared/image-mime';
import type { IncomingImage } from '../../shared/types';
import type { FullImages } from '../lib/useFullImages';
import type { NotchHistoryEntry } from '../lib/useNotchLifecycle';
import { CopyGlyph } from './CopyGlyph';
import { Icon } from './Icon';

const MAX_GRID_COLUMNS = 4;

export interface NotchImageHandlers {
	fullImages: FullImages;
	onOpen: (group: string, image: IncomingImage) => void;
	onCopy: (image: IncomingImage) => void;
}

export interface ImageGridProps {
	entry: NotchHistoryEntry;
	copiedId: string | null;
	images: NotchImageHandlers;
}

export function ImageGrid({ entry, copiedId, images }: ImageGridProps) {
	const all = entry.images ?? [];
	const columns = Math.min(MAX_GRID_COLUMNS, all.length);
	const lone = all.length === 1 ? all[0]! : null;
	return (
		<div
			className={lone ? 'image-grid image-grid-single' : 'image-grid'}
			style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
		>
			{all.map((image, index) => {
				const full = images.fullImages.get(image.id);
				return (
					<div
						key={image.id}
						className="image-cell"
						data-image-id={image.id}
						style={lone ? ({ '--image-ratio': image.width / Math.max(1, image.height) } as CSSProperties) : undefined}
					>
						<button
							type="button"
							className="image-open"
							aria-label={lone ? 'Open image' : `Open image ${index + 1} of ${all.length}`}
							onClick={(e) => {
								e.stopPropagation();
								images.onOpen(entry.group, image);
							}}
						>
							<img
								className="image-preview-thumb"
								src={
									full
										? `data:${normalizeSafeImageMime(full.mime)};base64,${full.data}`
										: `data:image/avif;base64,${image.thumb}`
								}
								alt=""
							/>
						</button>
						{full === undefined && <span className="image-cell-spinner" aria-hidden="true" />}
						{full === null && (
							<span className="image-cell-failed" role="img" aria-label="Full size not available">
								<Icon name="warning" size={14} />
							</span>
						)}
						<CopyGlyph
							className="image-copy"
							copied={copiedId === image.id}
							testId={`image-thumb-copy-${image.id}`}
							label="Copy image"
							onCopy={() => images.onCopy(image)}
						/>
					</div>
				);
			})}
		</div>
	);
}
