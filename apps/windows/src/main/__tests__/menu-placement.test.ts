import { describe, expect, it } from 'bun:test';
import { getMenuAnchor, getMenuBounds, MENU_WINDOW_HEIGHT, MENU_WINDOW_WIDTH, type MenuDisplay } from '../menu-placement';

const bounds = { x: 1920, y: 100, width: 2560, height: 1440 };

function withTaskbar(edge: 'top' | 'bottom' | 'left' | 'right' | 'hidden'): MenuDisplay {
	const workArea = { ...bounds };
	if (edge === 'top') Object.assign(workArea, { y: bounds.y + 48, height: bounds.height - 48 });
	if (edge === 'bottom') workArea.height -= 48;
	if (edge === 'left') Object.assign(workArea, { x: bounds.x + 62, width: bounds.width - 62 });
	if (edge === 'right') workArea.width -= 62;
	return { bounds, workArea };
}

describe('menu placement', () => {
	it('hugs the corner next to the taskbar on every edge', () => {
		expect(getMenuAnchor(withTaskbar('bottom'))).toEqual({ vertical: 'bottom', horizontal: 'right' });
		expect(getMenuAnchor(withTaskbar('top'))).toEqual({ vertical: 'top', horizontal: 'right' });
		expect(getMenuAnchor(withTaskbar('left'))).toEqual({ vertical: 'bottom', horizontal: 'left' });
		expect(getMenuAnchor(withTaskbar('right'))).toEqual({ vertical: 'bottom', horizontal: 'right' });
		expect(getMenuAnchor(withTaskbar('hidden'))).toEqual({ vertical: 'bottom', horizontal: 'right' });
	});

	it('stays flush inside the work area', () => {
		expect(getMenuBounds(withTaskbar('bottom'))).toEqual({
			x: 1920 + 2560 - MENU_WINDOW_WIDTH,
			y: 100 + 1440 - 48 - MENU_WINDOW_HEIGHT,
			width: MENU_WINDOW_WIDTH,
			height: MENU_WINDOW_HEIGHT,
		});
		expect(getMenuBounds(withTaskbar('top'))).toMatchObject({ y: 148 });
		expect(getMenuBounds(withTaskbar('left'))).toMatchObject({ x: 1982 });
	});

	it('shrinks to a small work area', () => {
		const workArea = { x: 0, y: 0, width: 340, height: 560 };
		expect(getMenuBounds({ bounds: { ...workArea, height: 600 }, workArea })).toEqual(workArea);
	});
});
