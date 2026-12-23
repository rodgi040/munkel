import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeSafeImageMime } from '../../shared/image-mime';
import type { IncomingImage } from '../../shared/types';
import {
	getFullImageCacheEntry,
	pruneFullImageCache,
	setFullImageCacheEntry,
	type FullImageCacheEntry,
} from './full-image-cache';
import type { NotchHistoryEntry } from './useNotchLifecycle';

/** `null` marks a failed download; a missing key means it is still loading. */
export type FullImages = ReadonlyMap<string, FullImageCacheEntry | null>;

export interface UseFullImagesReturn {
	fullImages: FullImages;
	retry: (group: string, image: IncomingImage) => void;
}

/** Loads the full-resolution images of the live history and forgets them with it. */
export function useFullImages(history: NotchHistoryEntry[]): UseFullImagesReturn {
	const [fullImages, setFullImages] = useState<FullImages>(new Map());
	const requested = useRef(new Set<string>());
	const mounted = useRef(true);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	const store = useCallback((id: string, value: FullImageCacheEntry | null) => {
		if (!mounted.current || !requested.current.has(id)) return;
		if (value) setFullImageCacheEntry(id, value);
		setFullImages((current) => new Map(current).set(id, value));
	}, []);

	const load = useCallback(
		(group: string, image: IncomingImage) => {
			requested.current.add(image.id);
			const cached = getFullImageCacheEntry(image.id);
			if (cached) {
				store(image.id, cached);
				return;
			}
			window.electronAPI.fetchFullImage(group, image.id).then(
				(result) =>
					store(image.id, result.ok ? { data: result.data, mime: normalizeSafeImageMime(result.mime) } : null),
				() => store(image.id, null),
			);
		},
		[store],
	);

	useEffect(() => {
		const liveIds = new Set(history.flatMap((entry) => entry.images ?? []).map((image) => image.id));
		for (const id of requested.current) {
			if (!liveIds.has(id)) requested.current.delete(id);
		}
		pruneFullImageCache(liveIds);
		setFullImages((current) => {
			const kept = [...current].filter(([id]) => liveIds.has(id));
			return kept.length === current.size ? current : new Map(kept);
		});
		for (const entry of history) {
			for (const image of entry.images ?? []) {
				if (!requested.current.has(image.id)) load(entry.group, image);
			}
		}
	}, [history, load]);

	const retry = useCallback(
		(group: string, image: IncomingImage) => {
			setFullImages((current) => {
				if (current.get(image.id) !== null) return current;
				const next = new Map(current);
				next.delete(image.id);
				return next;
			});
			load(group, image);
		},
		[load],
	);

	return { fullImages, retry };
}
