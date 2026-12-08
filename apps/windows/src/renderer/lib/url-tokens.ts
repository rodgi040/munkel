export type UrlToken =
	| { type: 'text'; text: string }
	| { type: 'url'; url: string };

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCTUATION = new Set(['.', ',', ';', ':', '!', '?', "'", '"', '}']);

function countChar(str: string, ch: string): number {
	let count = 0;
	for (let i = 0; i < str.length; i++) {
		if (str[i] === ch) count += 1;
	}
	return count;
}

function trimTrailingUrlPunctuation(raw: string): { url: string; trailing: string } {
	let end = raw.length;
	while (end > 0) {
		const ch = raw[end - 1]!;
		if (TRAILING_PUNCTUATION.has(ch)) {
			end -= 1;
			continue;
		}
		if (ch === ')' && countChar(raw.slice(0, end), ')') > countChar(raw.slice(0, end), '(')) {
			end -= 1;
			continue;
		}
		if (ch === ']' && countChar(raw.slice(0, end), ']') > countChar(raw.slice(0, end), '[')) {
			end -= 1;
			continue;
		}
		break;
	}
	return {
		url: raw.slice(0, end),
		trailing: raw.slice(end),
	};
}

function isValidHttpUrl(candidate: string): boolean {
	try {
		const parsed = new URL(candidate);
		return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0;
	} catch {
		return false;
	}
}

function pushText(tokens: UrlToken[], text: string): void {
	if (!text) return;
	const last = tokens[tokens.length - 1];
	if (last && last.type === 'text') {
		last.text += text;
	} else {
		tokens.push({ type: 'text', text });
	}
}

export function tokenizeUrls(text: string): UrlToken[] {
	if (!text) return [];
	const tokens: UrlToken[] = [];
	let lastIndex = 0;
	URL_PATTERN.lastIndex = 0;

	let match: RegExpExecArray | null;
	while ((match = URL_PATTERN.exec(text)) !== null) {
		const start = match.index;
		const raw = match[0];
		pushText(tokens, text.slice(lastIndex, start));
		const { url, trailing } = trimTrailingUrlPunctuation(raw);
		if (isValidHttpUrl(url)) {
			tokens.push({ type: 'url', url });
			pushText(tokens, trailing);
		} else {
			pushText(tokens, raw);
		}
		lastIndex = start + raw.length;
	}

	pushText(tokens, text.slice(lastIndex));
	return tokens;
}
