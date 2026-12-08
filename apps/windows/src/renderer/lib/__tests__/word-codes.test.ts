import { afterEach, describe, expect, it } from 'bun:test';
import {
	CHANNEL_CODE_ENTROPY_BITS,
	NUMBER_CHOICES,
	WORD_COUNT_PER_CODE,
	WORD_LIST,
	generateWordCode,
} from '../word-codes';

describe('generateWordCode', () => {
	const originalGetRandomValues = crypto.getRandomValues.bind(crypto);

	afterEach(() => {
		Object.defineProperty(crypto, 'getRandomValues', {
			value: originalGetRandomValues,
			configurable: true,
			writable: true,
		});
	});

	it('generates word-word-word-word-NN codes with four distinct words and a two-digit number', () => {
		const seen = new Set<string>();
		for (let i = 0; i < 64; i += 1) {
			const code = generateWordCode();
			expect(code).toMatch(/^[a-z]+-[a-z]+-[a-z]+-[a-z]+-[1-9][0-9]$/);
			const parts = code.split('-');
			expect(parts).toHaveLength(5);
			const words = parts.slice(0, 4);
			expect(new Set(words).size).toBe(4);
			const num = Number(parts[4]);
			expect(num).toBeGreaterThanOrEqual(10);
			expect(num).toBeLessThanOrEqual(99);
			seen.add(code);
		}
		expect(seen.size).toBeGreaterThan(50);
	});

	it('uses crypto.getRandomValues and avoids generating duplicate words in a single code', () => {
		const calls: number[] = [];
		const sequence = [0, 0, 1, 1, 2, 3, 5];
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
		expect(calls.length).toBeGreaterThanOrEqual(5);
		const parts = code.split('-');
		const words = parts.slice(0, 4);
		expect(new Set(words).size).toBe(4);
	});

	it('pins wordlist size, uniqueness, word shape, and >= 48-bit entropy', () => {
		expect(new Set(WORD_LIST).size).toBe(WORD_LIST.length);
		for (const word of WORD_LIST) {
			expect(word).toMatch(/^[a-z]{2,12}$/);
		}
		expect(WORD_LIST.length).toBeGreaterThanOrEqual(1500);
		expect(WORD_COUNT_PER_CODE).toBe(4);
		expect(NUMBER_CHOICES).toBe(90);
		expect(CHANNEL_CODE_ENTROPY_BITS).toBeGreaterThanOrEqual(48);
	});
});
