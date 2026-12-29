import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const css = ['global', 'menu', 'notch', 'palette']
	.map((name) => readFileSync(path.join(__dirname, `../${name}.css`), 'utf8'))
	.join('\n');

describe('global.css recipient dropdown and M3 visual parity rules', () => {
	it('styles .frosted-field with dark surface and readable text color', () => {
		const match = css.match(/\.frosted-field\s*\{([^}]*)\}/);
		expect(match).not.toBeNull();

		const body = match![1];
		expect(body).toMatch(/background(-color)?\s*:\s*(?!transparent)[^;]+;/);
		expect(body).toMatch(/color\s*:\s*[^;]+;/);
	});

	it('sets color-scheme: dark on :root so Chromium themes native popups dark instead of the OS light theme', () => {
		const match = css.match(/:root\s*\{([^}]*)\}/);
		expect(match).not.toBeNull();

		const body = match![1];
		expect(body).toMatch(/color-scheme\s*:\s*dark\s*;/);
	});

	it('defines .relay-error-banner and .message-link styles', () => {
		const relayError = css.match(/\.relay-error-banner\s*(?:,[^{}]*)?\{([^}]*)\}/);
		expect(relayError).not.toBeNull();
		expect(relayError![1]).toMatch(/display\s*:\s*flex/);

		const messageLink = css.match(/\.message-link\s*\{([^}]*)\}/);
		expect(messageLink).not.toBeNull();
		expect(messageLink![1]).toMatch(/text-decoration\s*:\s*underline/);
		expect(messageLink![1]).toMatch(/cursor\s*:\s*pointer/);
	});

	it('dims only the menu panel behind the leave dialog, not the transparent window around it', () => {
		const leaveOverlay = css.match(/\.leave-dialog-overlay\s*\{([^}]*)\}/);
		expect(leaveOverlay).not.toBeNull();
		expect(leaveOverlay![1]).toMatch(/position\s*:\s*absolute\s*;/);
	});

	it('switches to light colors on the menu and quick send only, so the notch stays dark', () => {
		const light = css.slice(css.indexOf('@media (prefers-color-scheme: light)'));
		const selector = light.match(/\{\s*([^{]*)\{/)![1];
		expect(selector.split(',').map((part) => part.trim())).toEqual(['.menu-stage', '.palette-stage']);
		expect(css.match(/prefers-color-scheme/g)).toHaveLength(1);
	});

	it('never blurs what is behind a transparent window', () => {
		expect(css).not.toMatch(/backdrop-filter/);
	});

	describe('notch', () => {
		const notch = readFileSync(path.join(__dirname, '../notch.css'), 'utf8');
		const rule = (selector: string) => {
			const found = [...notch.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, s]) => s!.trim().split(/,\s*/).includes(selector));
			return found.map(([, , body]) => body).join('\n');
		};

		it('moves the slab and its content by the same amount, so the content stands still', () => {
			expect(rule('.notch-widget')).toContain('translateY(calc(var(--notch-height) - var(--slab)))');
			expect(rule('.notch-content')).toContain('translateY(calc(var(--slab) - var(--notch-height)))');
			for (const prefix of ['is-strip', 'is-teaser', 'from-hidden', 'is-hidden']) {
				const slab = rule(`.${prefix}.notch-widget`);
				expect(slab).toMatch(/transition: transform/);
				expect(rule(`.${prefix} .notch-content`)).toBe(slab);
			}
		});

		it('resizes the notch without animating layout, filters or shadows', () => {
			const transitions = [...notch.matchAll(/transition:\s*([^;]+);/g)].map(([, value]) => value!.replace(/\([^)]*\)/g, ''));
			for (const value of transitions) expect(value).not.toMatch(/width|height|filter|shadow|radius/);
		});

		it('loops nothing but the loading spinners', () => {
			const endless = [...notch.matchAll(/([^{}]+)\{[^}]*infinite[^}]*\}/g)].map(([, selector]) => selector!.trim());
			expect(endless).toEqual(['.image-cell-spinner,\n.image-preview-spinner']);
		});

		it('clamps link titles only, never message text', () => {
			expect(rule('.message-text')).not.toContain('clamp');
			expect(notch.match(/-webkit-line-clamp/g)).toHaveLength(1);
		});
	});
});
