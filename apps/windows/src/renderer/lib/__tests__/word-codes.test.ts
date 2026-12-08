import { afterEach, describe, expect, it } from 'bun:test';
import { generateWordCode } from '../word-codes';

describe('generateWordCode', () => {
	const originalGetRandomValues = crypto.getRandomValues.bind(crypto);

	afterEach(() => {
		Object.defineProperty(crypto, 'getRandomValues', {
			value: originalGetRandomValues,
			configurable: true,
			writable: true,
		});
	});

	it('generates word-word-NN codes with two distinct words and two-digit number', () => {
		const seen = new Set<string>();
		for (let i = 0; i < 64; i += 1) {
			const code = generateWordCode();
			expect(code).toMatch(/^[a-z]+-[a-z]+-[1-9][0-9]$/);
			const [word1, word2, numStr] = code.split('-');
			expect(word1).not.toBe(word2);
			const num = Number(numStr);
			expect(num).toBeGreaterThanOrEqual(10);
			expect(num).toBeLessThanOrEqual(99);
			seen.add(code);
		}
		expect(seen.size).toBeGreaterThan(50);
	});

	it('uses crypto.getRandomValues and avoids generating identical word1 and word2', () => {
		const calls: number[] = [];
		const sequence = [0, 0, 1, 0];
		let idx = 0;
		Object.defineProperty(crypto, 'getRandomValues', {
			value: <T extends ArrayBufferView>(arr: T): T => {
				calls.push(idx);
				const view = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4);
				view[0] = sequence[idx % sequence.length]!;
				idx += 1;
				return arr;
			},
			configurable: true,
			writable: true,
		});

		const code = generateWordCode();
		expect(calls.length).toBeGreaterThanOrEqual(3);
		const [word1, word2] = code.split('-');
		expect(word1).not.toBe(word2);
	});
});
