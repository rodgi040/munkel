import type { Rectangle } from 'electron';
import type { MenuAnchor } from '../shared/types';

export interface MenuDisplay {
	bounds: Rectangle;
	workArea: Rectangle;
}

export const MENU_WINDOW_WIDTH = 360;
export const MENU_WINDOW_HEIGHT = 760;

export function getMenuAnchor({ bounds, workArea }: MenuDisplay): MenuAnchor {
	const top = workArea.y - bounds.y;
	const left = workArea.x - bounds.x;
	const right = bounds.x + bounds.width - (workArea.x + workArea.width);
	const bottom = bounds.y + bounds.height - (workArea.y + workArea.height);
	const largest = Math.max(top, left, right, bottom);
	if (largest > 0 && largest === top && top > bottom) return { vertical: 'top', horizontal: 'right' };
	if (largest > 0 && largest === left && left > right && left > bottom) return { vertical: 'bottom', horizontal: 'left' };
	return { vertical: 'bottom', horizontal: 'right' };
}

export function getMenuBounds(display: MenuDisplay): Rectangle {
	const { workArea } = display;
	const anchor = getMenuAnchor(display);
	const width = Math.min(MENU_WINDOW_WIDTH, workArea.width);
	const height = Math.min(MENU_WINDOW_HEIGHT, workArea.height);
	return {
		x: anchor.horizontal === 'left' ? workArea.x : workArea.x + workArea.width - width,
		y: anchor.vertical === 'top' ? workArea.y : workArea.y + workArea.height - height,
		width,
		height,
	};
}
