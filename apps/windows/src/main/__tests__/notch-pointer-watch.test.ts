import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { BrowserWindow } from 'electron';
import { FakeTimers } from '../../test-support/fake-timers';
import { createNotchPointerWatch } from '../notch-pointer-watch';

describe('createNotchPointerWatch', () => {
	let timers: FakeTimers;
	let cursor = { x: 0, y: 0 };
	let visible = true;
	let positions: Array<{ x: number; y: number }> = [];

	const win = {
		isDestroyed: () => false,
		isVisible: () => visible,
		getBounds: () => ({ x: 100, y: 0, width: 400, height: 500 }),
	} as unknown as BrowserWindow;

	function createWatch() {
		return createNotchPointerWatch({
			getWindow: () => win,
			getCursor: () => cursor,
			onPointer: (position) => positions.push(position),
		});
	}

	beforeEach(() => {
		timers = new FakeTimers();
		timers.install();
		cursor = { x: 200, y: 20 };
		visible = true;
		positions = [];
	});

	afterEach(() => timers.restore());

	it('reports where the pointer is inside the window while the notch counts as hovered', () => {
		createWatch().setActive(true);
		timers.advance(400);
		cursor = { x: 900, y: 600 };
		timers.advance(400);
		expect(positions).toEqual([
			{ x: 100, y: 20 },
			{ x: 800, y: 600 },
		]);
	});

	it('is silent while inactive and stops when the window hides', () => {
		const watch = createWatch();
		cursor = { x: 900, y: 600 };
		timers.advance(1_000);
		watch.setActive(true);
		watch.setActive(false);
		timers.advance(1_000);
		watch.setActive(true);
		visible = false;
		timers.advance(400);
		visible = true;
		timers.advance(1_000);
		expect(positions).toEqual([]);
	});
});
