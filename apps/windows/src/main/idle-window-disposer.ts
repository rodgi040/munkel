export interface DisposableWindow {
	isDestroyed(): boolean;
	isVisible(): boolean;
	destroy(): void;
	on(event: 'show' | 'hide' | 'closed', listener: () => void): unknown;
}

export function disposeWhenIdle(
	win: DisposableWindow,
	options: { idleMs: number; canDispose?: () => boolean; onClosed: () => void },
): void {
	let timer: ReturnType<typeof setTimeout> | null = null;

	const cancel = () => {
		if (timer) clearTimeout(timer);
		timer = null;
	};
	const start = () => {
		cancel();
		timer = setTimeout(() => {
			timer = null;
			if (win.isDestroyed() || win.isVisible()) return;
			if (options.canDispose?.() ?? true) win.destroy();
			else start();
		}, options.idleMs);
	};

	win.on('show', cancel);
	win.on('hide', start);
	win.on('closed', () => {
		cancel();
		options.onClosed();
	});
	start();
}
