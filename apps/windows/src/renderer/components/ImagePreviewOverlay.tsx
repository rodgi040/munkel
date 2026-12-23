import { useEffect, useState } from 'react';
import type { IncomingImage } from '../../shared/types';
import { normalizeSafeImageMime } from '../../shared/image-mime';
import type { FullImageCacheEntry } from '../lib/full-image-cache';
import { Icon } from './Icon';

export interface ImagePreviewOverlayProps {
	mode: 'hover' | 'lightbox';
	image: IncomingImage;
	/** `undefined` while loading, `null` when the download failed. */
	full: FullImageCacheEntry | null | undefined;
	copied?: boolean;
	onClose?: () => void;
}

const MIN_FITTED_DIMENSION_PX = 80;
const GUTTER_PX = 24;

export function fittedPreviewSize(
	image: Pick<IncomingImage, 'width' | 'height'>,
	available: { width: number; height: number },
): { width: number; height: number } {
	const w = Math.max(image.width, 1);
	const h = Math.max(image.height, 1);
	const maxW = Math.max(MIN_FITTED_DIMENSION_PX, available.width - 2 * GUTTER_PX);
	const maxH = Math.max(MIN_FITTED_DIMENSION_PX, available.height - 2 * GUTTER_PX);
	const scale = Math.min(maxW / w, maxH / h, 1);
	return { width: Math.max(1, w * scale), height: Math.max(1, h * scale) };
}

function useWindowSize(): { width: number; height: number } {
	const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
	useEffect(() => {
		const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, []);
	return size;
}

/**
 * The enlarged picture. On hover it is a click-through glance; opened by click
 * it is a dialog that any click closes.
 */
export default function ImagePreviewOverlay({ mode, image, full, copied = false, onClose }: ImagePreviewOverlayProps) {
	const size = fittedPreviewSize(image, useWindowSize());
	const src = full
		? `data:${normalizeSafeImageMime(full.mime)};base64,${full.data}`
		: `data:image/avif;base64,${image.thumb}`;
	const lightbox = mode === 'lightbox';

	return (
		<div
			className={lightbox ? 'image-preview-overlay image-lightbox-overlay' : 'image-preview-overlay'}
			data-testid={lightbox ? 'image-lightbox-overlay' : 'image-preview-overlay'}
			onClick={onClose}
			{...(lightbox ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Image' } : { 'aria-hidden': true })}
		>
			<div className="image-preview-backdrop" />
			<div key={image.id} className="image-preview-card" style={size}>
				<img className="image-preview-card-img" src={src} alt="" />
				{full === undefined && (
					<div className="image-preview-spinner" data-testid="image-preview-spinner" aria-hidden="true" />
				)}
				{full === null && (
					<div
						className="image-preview-note"
						data-testid="image-preview-fail"
						role="img"
						aria-label="Failed to load full-resolution image"
					>
						<Icon name="warning" size={14} />
						Full size not available
					</div>
				)}
				{copied && (
					<div className="image-preview-note" data-testid="image-preview-copied" role="status">
						<Icon name="check" size={14} weight={2.4} />
						Copied
					</div>
				)}
			</div>
		</div>
	);
}
