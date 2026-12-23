type NotchFocusWindow = {
	isFocusable(): boolean;
	setFocusable(value: boolean): void;
	setSkipTaskbar(value: boolean): void;
	show(): void;
	focus(): void;
	blur(): void;
};

export function focusNotch(win: NotchFocusWindow | null): void {
	if (!win) return;
	win.setFocusable(true);
	// On Windows, setFocusable(true) also puts the window into the taskbar.
	win.setSkipTaskbar(true);
	win.show();
	win.focus();
}

export function releaseNotchFocus(win: NotchFocusWindow | null): void {
	// blur() activates the next window, so it must not run while the user works elsewhere.
	if (!win || !win.isFocusable()) return;
	win.blur();
	win.setFocusable(false);
}
