import { describe, expect, it } from 'bun:test';
import type { IncomingImage } from '../../../shared/types';
import { notchDisplayMs } from '../notch-phase';

describe('notchDisplayMs', () => {
	it('grows with the text between 4 and 8 seconds', () => {
		expect(notchDisplayMs({ text: '' })).toBe(4_000);
		expect(notchDisplayMs({ text: 'x'.repeat(25) })).toBe(4_000);
		expect(notchDisplayMs({ text: 'x'.repeat(50) })).toBe(5_000);
		expect(notchDisplayMs({ text: 'x'.repeat(125) })).toBe(8_000);
		expect(notchDisplayMs({ text: 'x'.repeat(2_048) })).toBe(8_000);
	});

	it('shows images for 6 seconds regardless of the caption', () => {
		const images = [{ id: 'a' } as IncomingImage];
		expect(notchDisplayMs({ text: '', images })).toBe(6_000);
		expect(notchDisplayMs({ text: 'x'.repeat(500), images })).toBe(6_000);
		expect(notchDisplayMs({ text: '', images: [] })).toBe(4_000);
	});
});
