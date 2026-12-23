import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { IncomingImage } from '../../../shared/types';
import ImagePreviewOverlay, { fittedPreviewSize, type ImagePreviewOverlayProps } from '../ImagePreviewOverlay';

const image: IncomingImage = { id: 'img-1', thumb: 'THUMB', width: 200, height: 150, mime: 'image/avif' };

describe('ImagePreviewOverlay', () => {
	let tree: ReactTestRenderer | null = null;
	const hadWindow = 'window' in globalThis;
	const originalWindow = (globalThis as { window?: unknown }).window;
	let resizeListeners: Array<() => void> = [];
	let fakeWindow: { innerWidth: number; innerHeight: number };

	beforeEach(() => {
		resizeListeners = [];
		fakeWindow = Object.assign(
			{ innerWidth: 1200, innerHeight: 800 },
			{
				addEventListener: (type: string, fn: () => void) => {
					if (type === 'resize') resizeListeners.push(fn);
				},
				removeEventListener: (type: string, fn: () => void) => {
					if (type === 'resize') resizeListeners = resizeListeners.filter((existing) => existing !== fn);
				},
			},
		);
		(globalThis as { window: unknown }).window = fakeWindow;
	});

	afterEach(() => {
		act(() => tree?.unmount());
		tree = null;
		if (hadWindow) (globalThis as { window: unknown }).window = originalWindow;
		else delete (globalThis as { window?: unknown }).window;
	});

	function render(props: Partial<ImagePreviewOverlayProps> = {}) {
		const element = <ImagePreviewOverlay mode="hover" image={image} full={undefined} {...props} />;
		act(() => {
			if (tree) tree.update(element);
			else tree = create(element);
		});
		return tree!.root;
	}

	const has = (testId: string) => tree!.root.findAllByProps({ 'data-testid': testId }).length > 0;
	const src = () => tree!.root.findByType('img').props.src;
	const cardSize = () => tree!.root.findByProps({ className: 'image-preview-card' }).props.style;

	it('fits large images into the window minus one margin and never enlarges small ones', () => {
		expect(fittedPreviewSize({ width: 2000, height: 1000 }, { width: 1048, height: 800 })).toEqual({
			width: 1000,
			height: 500,
		});
		expect(fittedPreviewSize({ width: 120, height: 90 }, { width: 1000, height: 800 })).toEqual({
			width: 120,
			height: 90,
		});
		expect(fittedPreviewSize({ width: 400, height: 200 }, { width: 60, height: 60 })).toEqual({
			width: 80,
			height: 40,
		});
	});

	it('uses the full window height, however tall the card is', () => {
		render({ image: { ...image, width: 1000, height: 4000 } });
		expect(cardSize()).toEqual({ width: 188, height: 752 });
	});

	it('shows the thumbnail with a spinner while the full image is loading', () => {
		render();
		expect(src()).toBe('data:image/avif;base64,THUMB');
		expect(has('image-preview-spinner')).toBe(true);
		expect(has('image-preview-fail')).toBe(false);
	});

	it('shows the full image with its own type once it is there', () => {
		render({ full: { data: 'FULL_GIF', mime: 'image/gif' } });
		expect(src()).toBe('data:image/gif;base64,FULL_GIF');
		expect(has('image-preview-spinner')).toBe(false);
		render({ full: { data: 'FULL_AVIF', mime: 'image/avif' } });
		expect(src()).toBe('data:image/avif;base64,FULL_AVIF');
	});

	it('keeps the thumbnail and says so when the full image failed', () => {
		render({ full: null });
		expect(src()).toBe('data:image/avif;base64,THUMB');
		expect(has('image-preview-fail')).toBe(true);
		expect(has('image-preview-spinner')).toBe(false);
	});

	it('is hidden from assistive technology on hover and a labelled dialog as a lightbox', () => {
		const hover = render().findByProps({ 'data-testid': 'image-preview-overlay' });
		expect(hover.props['aria-hidden']).toBe(true);

		let closed = 0;
		const lightbox = render({ mode: 'lightbox', onClose: () => { closed += 1; } }).findByProps({
			'data-testid': 'image-lightbox-overlay',
		});
		expect(lightbox.props.role).toBe('dialog');
		expect(lightbox.props['aria-label']).toBeTruthy();
		lightbox.props.onClick();
		expect(closed).toBe(1);
	});

	it('confirms a copy in words', () => {
		render({ mode: 'lightbox', copied: true });
		expect(has('image-preview-copied')).toBe(true);
	});

	it('follows a window resize and removes its listener on unmount', () => {
		render({ image: { ...image, width: 2000, height: 1000 } });
		expect(cardSize()).toEqual({ width: 1152, height: 576 });

		fakeWindow.innerWidth = 648;
		fakeWindow.innerHeight = 400;
		act(() => resizeListeners[0]!());
		expect(cardSize()).toEqual({ width: 600, height: 300 });

		act(() => tree!.unmount());
		tree = null;
		expect(resizeListeners).toHaveLength(0);
	});
});
