import { useEffect, useState } from 'react';
import { Icon } from './Icon';

function fileName(path: string): string {
	return path.split(/[/\\]/).pop() ?? path;
}

interface AttachmentStripProps {
	paths: string[];
	disabled?: boolean;
	onRemove: (index: number) => void;
}

export function AttachmentStrip({ paths, disabled = false, onRemove }: AttachmentStripProps) {
	if (paths.length === 0) return null;
	return (
		<div className="image-attachments">
			{paths.map((path, i) => (
				<Attachment key={`${path}-${i}`} path={path} disabled={disabled} onRemove={() => onRemove(i)} />
			))}
		</div>
	);
}

function Attachment({ path, disabled, onRemove }: { path: string; disabled: boolean; onRemove: () => void }) {
	const [preview, setPreview] = useState<string | null>(null);
	const name = fileName(path);

	useEffect(() => {
		let mounted = true;
		void window.electronAPI
			.getImagePreview?.(path)
			.then((dataUrl) => {
				if (mounted) setPreview(dataUrl);
			})
			.catch(() => {});
		return () => {
			mounted = false;
		};
	}, [path]);

	return (
		<span className="image-attachment-chip" data-has-preview={preview !== null}>
			{preview ? <img src={preview} alt={name} draggable={false} /> : <span>{name}</span>}
			<button
				type="button"
				className="attachment-remove"
				aria-label={`Remove ${name}`}
				disabled={disabled}
				onClick={onRemove}
			>
				<Icon name="close" size={9} weight={3.2} />
			</button>
		</span>
	);
}
