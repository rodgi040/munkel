type NotchFocusWindow = {
	isFocusable(): boolean;
	isFocused(): boolean;
	setFocusable(value: boolean): void;
	setSkipTaskbar(value: boolean): void;
	show(): void;
	focus(): void;
	blur(): void;
};

export function focusNotch(win: NotchFocusWindow | null): void {
	if (!win) return;
	win.setFocusable(true);
	win.setSkipTaskbar(true);
	win.show();
	win.focus();
}

export function releaseNotchFocus(win: NotchFocusWindow | null): void {
	if (!win || !win.isFocusable()) return;
	if (win.isFocused()) win.blur();
	win.setFocusable(false);
}
