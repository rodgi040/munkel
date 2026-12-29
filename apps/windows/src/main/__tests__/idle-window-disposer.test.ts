import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import { FakeTimers } from '../../test-support/fake-timers';
import { disposeWhenIdle } from '../idle-window-disposer';

class FakeWindow extends EventEmitter {
	visible = false;
	destroyed = false;
	isVisible = () => this.visible;
	isDestroyed = () => this.destroyed;
	show() {
		this.visible = true;
		this.emit('show');
	}
	hide() {
		this.visible = false;
		this.emit('hide');
	}
	destroy() {
		this.destroyed = true;
		this.emit('closed');
	}
}

describe('disposeWhenIdle', () => {
	let timers: FakeTimers;
	let win: FakeWindow;
	let closed: number;

	beforeEach(() => {
		timers = new FakeTimers();
		timers.install();
		win = new FakeWindow();
		closed = 0;
	});
	afterEach(() => timers.restore());

	const watch = (canDispose?: () => boolean) =>
		disposeWhenIdle(win, { idleMs: 1_000, canDispose, onClosed: () => (closed += 1) });

	it('frees a window that stays hidden, and not a moment earlier', () => {
		watch();
		win.show();
		timers.advance(5_000);
		expect(win.destroyed).toBe(false);
		win.hide();
		timers.advance(999);
		expect(win.destroyed).toBe(false);
		timers.advance(1);
		expect(win.destroyed).toBe(true);
		expect(closed).toBe(1);
		expect(timers.pendingCount()).toBe(0);
	});

	it('starts over when the window is used again', () => {
		watch();
		win.show();
		win.hide();
		timers.advance(900);
		win.show();
		win.hide();
		timers.advance(900);
		expect(win.destroyed).toBe(false);
	});

	it('waits while the window is still needed', () => {
		let busy = true;
		watch(() => !busy);
		timers.advance(1_000);
		expect(win.destroyed).toBe(false);
		busy = false;
		timers.advance(1_000);
		expect(win.destroyed).toBe(true);
	});

	it('leaves no timer behind when the window is closed elsewhere', () => {
		watch();
		win.destroy();
		expect(closed).toBe(1);
		expect(timers.pendingCount()).toBe(0);
	});
});
