import { describe, expect, it, afterEach } from 'bun:test';
import { copyImageAsPng } from '../copy-image-to-clipboard';

type Globals = Record<string, unknown>;
const g = globalThis as unknown as Globals;

/** Snapshot/restore the handful of DOM globals this module touches, so tests don't leak into each other. */
const KEYS = ['window', 'document', 'Image'];
function snapshotGlobals(): Globals {
	const snap: Globals = {};
	for (const key of KEYS) snap[key] = g[key];
	return snap;
}
function restoreGlobals(snap: Globals): void {
	for (const key of KEYS) {
		if (snap[key] === undefined) delete g[key];
		else g[key] = snap[key];
	}
}

class FakeImage {
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	naturalWidth = 4;
	naturalHeight = 3;
	width = 4;
	height = 3;
	private _src = '';
	get src(): string {
		return this._src;
	}
	set src(value: string) {
		this._src = value;
		if (FakeImage.shouldFail) {
			this.onerror?.();
		} else {
			this.onload?.();
		}
	}
	static shouldFail = false;
}

function installHappyDom(options?: { getContext?: () => unknown; toBlobResult?: Blob | null; accepted?: boolean }): {
	written: Uint8Array[];
} {
	const written: Uint8Array[] = [];
	const fakeCanvas = {
		width: 0,
		height: 0,
		getContext:
			options?.getContext ??
			(() => ({
				drawImage: () => {},
			})),
		toBlob: (cb: (blob: Blob | null) => void) => {
			cb(options?.toBlobResult !== undefined ? options.toBlobResult : new Blob(['png-bytes'], { type: 'image/png' }));
		},
	};

	g.window = {
		electronAPI: {
			notchCopyImage: (png: Uint8Array) => {
				written.push(png);
				return Promise.resolve(options?.accepted ?? true);
			},
		},
	};
	g.document = {
		createElement: (tag: string) => {
			if (tag !== 'canvas') throw new Error(`unexpected element: ${tag}`);
			return fakeCanvas;
		},
	};
	g.Image = FakeImage as unknown as typeof Image;

	return { written };
}

describe('copyImageAsPng', () => {
	afterEach(() => {
		FakeImage.shouldFail = false;
	});

	it('re-encodes the image as PNG and hands the bytes to the main process', async () => {
		const snap = snapshotGlobals();
		try {
			const { written } = installHappyDom();
			expect(await copyImageAsPng('QUJDRA==')).toBe(true);
			expect(written.map((png) => new TextDecoder().decode(png))).toEqual(['png-bytes']);
		} finally {
			restoreGlobals(snap);
		}
	});

	it('reports failure when the main process could not write the clipboard', async () => {
		const snap = snapshotGlobals();
		try {
			installHappyDom({ accepted: false });
			expect(await copyImageAsPng('QUJDRA==')).toBe(false);
		} finally {
			restoreGlobals(snap);
		}
	});

	it('rejects when the DOM Image/document APIs are unavailable (non-browser environment)', async () => {
		const snap = snapshotGlobals();
		try {
			delete g.document;
			delete g.Image;

			await expect(copyImageAsPng('QUJDRA==')).rejects.toThrow(/DOM image decode unavailable/);
		} finally {
			restoreGlobals(snap);
		}
	});

	it('rejects when the AVIF fails to decode (Image onerror fires)', async () => {
		const snap = snapshotGlobals();
		try {
			installHappyDom();
			FakeImage.shouldFail = true;

			await expect(copyImageAsPng('not-a-real-avif')).rejects.toThrow(/decode failed/i);
		} finally {
			restoreGlobals(snap);
		}
	});

	it('rejects when a 2D canvas context is unavailable', async () => {
		const snap = snapshotGlobals();
		try {
			installHappyDom({ getContext: () => null });

			await expect(copyImageAsPng('QUJDRA==')).rejects.toThrow(/2D canvas context/);
		} finally {
			restoreGlobals(snap);
		}
	});

	it('rejects when canvas.toBlob yields no blob', async () => {
		const snap = snapshotGlobals();
		try {
			installHappyDom({ toBlobResult: null });

			await expect(copyImageAsPng('QUJDRA==')).rejects.toThrow(/toBlob returned null/);
		} finally {
			restoreGlobals(snap);
		}
	});

	it('sends nothing to the clipboard when the decode fails', async () => {
		const snap = snapshotGlobals();
		try {
			const { written } = installHappyDom();
			FakeImage.shouldFail = true;

			await expect(copyImageAsPng('bad')).rejects.toThrow();
			expect(written).toHaveLength(0);
		} finally {
			restoreGlobals(snap);
		}
	});
});
