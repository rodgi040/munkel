import { describe, expect, it } from 'bun:test';
import { tokenizeUrls } from '../url-tokens';

describe('tokenizeUrls', () => {
	it('returns empty array for empty text and a single text token when no URLs exist', () => {
		expect(tokenizeUrls('')).toEqual([]);
		expect(tokenizeUrls('hello world')).toEqual([{ type: 'text', text: 'hello world' }]);
	});

	it('splits http and https URLs into clickable url tokens while preserving surrounding text', () => {
		expect(tokenizeUrls('check https://munkel.app/docs and http://localhost:3000/status ok')).toEqual([
			{ type: 'text', text: 'check ' },
			{ type: 'url', url: 'https://munkel.app/docs' },
			{ type: 'text', text: ' and ' },
			{ type: 'url', url: 'http://localhost:3000/status' },
			{ type: 'text', text: ' ok' },
		]);
	});

	it('strips unbalanced trailing punctuation while preserving balanced parentheses inside URLs', () => {
		expect(tokenizeUrls('see (https://en.wikipedia.org/wiki/Foo_(bar)).')).toEqual([
			{ type: 'text', text: 'see (' },
			{ type: 'url', url: 'https://en.wikipedia.org/wiki/Foo_(bar)' },
			{ type: 'text', text: ').' },
		]);

		expect(tokenizeUrls('Done: https://example.com/a, https://example.com/b!')).toEqual([
			{ type: 'text', text: 'Done: ' },
			{ type: 'url', url: 'https://example.com/a' },
			{ type: 'text', text: ', ' },
			{ type: 'url', url: 'https://example.com/b' },
			{ type: 'text', text: '!' },
		]);
	});
});
