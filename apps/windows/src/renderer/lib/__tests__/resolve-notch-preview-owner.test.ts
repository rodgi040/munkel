import { describe, expect, it } from 'bun:test';
import type { IncomingImage } from '../../../shared/types';
import { findHistoryImage, resolveNotchPreviewMode } from '../resolve-notch-preview-owner';

const imgA: IncomingImage = { id: 'img-a', width: 10, height: 10, thumb: 'AAA', mime: 'image/avif' };
const imgB: IncomingImage = { id: 'img-b', width: 20, height: 20, thumb: 'BBB', mime: 'image/avif' };
const history = [{ group: 'text-only' }, { group: 'empty', images: [] }, { group: 'album', images: [imgA, imgB] }];

describe('findHistoryImage', () => {
	it('finds an image in any album, together with its channel', () => {
		expect(findHistoryImage(history, 'img-b')).toEqual({ image: imgB, group: 'album' });
	});

	it('returns null without an id and for an image that is no longer there', () => {
		expect(findHistoryImage(history, null)).toBeNull();
		expect(findHistoryImage(history, 'missing')).toBeNull();
	});
});

describe('resolveNotchPreviewMode', () => {
	const a = { image: imgA, group: 'album' };
	const b = { image: imgB, group: 'album' };

	it('lets the clicked lightbox win over a hover, and closes when neither is left', () => {
		expect(resolveNotchPreviewMode({ lightbox: a, hovered: b })).toBe('lightbox');
		expect(resolveNotchPreviewMode({ lightbox: null, hovered: b })).toBe('hover');
		expect(resolveNotchPreviewMode({ lightbox: null, hovered: null })).toBe('off');
	});
});
