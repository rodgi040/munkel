import { useEffect, useState } from 'react';
import type { LinkPreview } from '../../shared/types';
import { Icon } from './Icon';

const SKELETON_DELAY_MS = 400;

type State = 'pending' | 'loading' | 'failed' | LinkPreview;

function hostOf(url: string): string {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}

export function LinkPreviewCard({ url }: { url: string }) {
	const [state, setState] = useState<State>('pending');

	useEffect(() => {
		let live = true;
		setState('pending');
		const skeleton = setTimeout(() => setState((current) => (current === 'pending' ? 'loading' : current)), SKELETON_DELAY_MS);
		window.electronAPI
			.fetchLinkPreview(url)
			.catch(() => null)
			.then((preview) => {
				clearTimeout(skeleton);
				if (live) setState(preview ?? 'failed');
			});
		return () => {
			live = false;
			clearTimeout(skeleton);
		};
	}, [url]);

	if (state === 'pending') return null;
	if (state === 'loading') {
		return (
			<div className="link-card" data-testid="link-preview-loading" aria-hidden="true">
				<span className="link-image link-skeleton" />
				<span className="link-skeleton link-skeleton-line" />
			</div>
		);
	}

	const preview = state === 'failed' ? null : state;
	return (
		<button
			type="button"
			className="link-card"
			data-testid="link-preview"
			onClick={(e) => {
				e.stopPropagation();
				void window.electronAPI.openExternalUrl(preview?.url ?? url);
			}}
		>
			{preview?.image ? (
				<img className="link-image" src={preview.image} alt="" />
			) : (
				!preview && (
					<span className="link-image link-globe">
						<Icon name="globe" size={20} weight={1.6} />
					</span>
				)
			)}
			<span className="link-text">
				<span className="link-title">{preview?.title ?? hostOf(url)}</span>
				{preview && <span className="link-site">{preview.siteName ?? hostOf(preview.url)}</span>}
			</span>
		</button>
	);
}
