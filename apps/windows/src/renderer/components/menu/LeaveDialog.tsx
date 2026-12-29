import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';

interface LeaveDialogProps {
	code: string;
	onConfirm: () => void;
	onCancel: () => void;
}

function getDataTestId(target: unknown): string | undefined {
	if (!target || typeof target !== 'object') return undefined;
	const node = target as HTMLElement;
	if (node.dataset?.testid) return node.dataset.testid;
	const instance = target as { props?: { 'data-testid'?: string } };
	return instance.props?.['data-testid'];
}

export function LeaveDialog({ code, onConfirm, onCancel }: LeaveDialogProps) {
	const cancelRef = useRef<HTMLButtonElement>(null);
	const confirmRef = useRef<HTMLButtonElement>(null);
	const titleId = `leave-dialog-title-${code}`;

	useEffect(() => {
		const opener = document.activeElement as HTMLElement | null;
		cancelRef.current?.focus();
		return () => opener?.focus();
	}, []);

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onCancel();
			return;
		}
		if (e.key !== 'Tab') return;
		const targetTestId = getDataTestId(e.target);
		if (e.shiftKey && targetTestId === 'leave-dialog-cancel') {
			e.preventDefault();
			confirmRef.current?.focus();
		} else if (!e.shiftKey && targetTestId === 'leave-dialog-confirm') {
			e.preventDefault();
			cancelRef.current?.focus();
		}
	}

	return (
		<div
			className="leave-dialog-overlay"
			data-testid="leave-dialog-overlay"
			role="presentation"
			onClick={(e) => {
				if (e.target === e.currentTarget) onCancel();
			}}
			onKeyDown={handleKeyDown}
		>
			<div
				className="leave-dialog"
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				onClick={(e) => e.stopPropagation()}
			>
				<h3 id={titleId} className="leave-dialog-title" data-testid="leave-dialog-title">
					Leave {code}?
				</h3>
				<p className="caption">You can join again with the same code.</p>
				<div className="leave-dialog-actions">
					<button
						ref={cancelRef}
						type="button"
						className="control-button"
						data-testid="leave-dialog-cancel"
						onClick={onCancel}
					>
						Cancel
					</button>
					<button
						ref={confirmRef}
						type="button"
						className="control-button control-danger"
						data-testid="leave-dialog-confirm"
						onClick={onConfirm}
					>
						Leave
					</button>
				</div>
			</div>
		</div>
	);
}
