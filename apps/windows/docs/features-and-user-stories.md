# Munkel Windows (`v0.18.3` Parity) — Features & User Stories

- **Target Upstream Baseline:** `limehq/munkel` `upstream/main` (`v0.18.3`, released 2026-11-09)
- **Windows Integration Baseline:** `platform/windows/v2-clean` + Milestones M1–M4
- **Domain Glossary:** [`CONTEXT.md`](../../../CONTEXT.md)
- **Architecture Decisions:** [`docs/adr/`](../../../docs/adr/)

---

## 1. Upstream Release Comparison (`v0.12.0` .. `v0.18.3` vs. Windows)

Note: Upstream commit `1922367` (`chore(main): release 0.15.0 (#172)`) appears in git history and `CHANGELOG.md`; GitHub Releases lists `v0.14.0` directly followed by `v0.16.0`.

| Upstream Release | Key `limehq/munkel` Changes | Windows Status (after M1–M3) |
|---|---|---|
| **v0.12.0** | English word channel codes (`limehq/munkel#119`), `"channels"` terminology (`limehq/munkel#125`), Hover Quick-Look overlay (`limehq/munkel#102`), animated GIF preservation/playback (`limehq/munkel#124`), clickable URLs (`limehq/munkel#121`), Presence modes (`limehq/munkel#111`), unread anchor (`limehq/munkel#114`), lone image-URL fetch (`limehq/munkel#120`), link previews (`limehq/munkel#123`), 60s image cache bound (`limehq/munkel#118`), reply draft/scroll/clearance (`limehq/munkel#126`, `limehq/munkel#132`, `limehq/munkel#133`), paste/edit keys (`limehq/munkel#122`, `limehq/munkel#131`). | **Implemented in M1–M3:** `"channel"` copy + 4-word+2-digit (`w1-w2-w3-w4-NN`) `generateWordCode()`, Hover Quick-Look (`ImagePreviewOverlay` + `workArea` + `Escape`), incoming `image/gif` playback/copy, clickable `https?://` URLs, Presence + Auto-Away, `.notch-unread-dot`, bounded 60s `full-image-cache`, reply draft preservation.<br>**Deferred (Wave 2):** Link previews (`limehq/munkel#123`), lone image-URL auto-fetch (`limehq/munkel#120`), raw GIF encoding (`limehq/munkel#124`), 60s depleting unread anchor ring (`limehq/munkel#114`), `displayIsKeptAwake` assertion check. |
| **v0.12.1** | Menu update badge dot & `"Update to X…"` (`limehq/munkel#144`), expanded history gap fix (`limehq/munkel#136`). | **Implemented in M3:** `setTrayUpdateBadge` swaps `tray-icon-badge-*.png` for `'available' \| 'downloaded' \| 'confirm'`; `UpdateStatus` confirm flow. |
| **v0.13.0** | Dev git branch in header (`limehq/munkel#147`), About Munkel closing menu (`limehq/munkel#150`), hide CLI installer when installed (`limehq/munkel#149`). | **Implemented in M3:** `SHOW_ABOUT` closes `menuWindow` and shows `dialog.showMessageBox`.<br>**Deferred:** Bundled CLI installer (`OQ5`, `limehq/munkel#149`) and dev git branch tag (`limehq/munkel#147`). |
| **v0.14.0** | Link preview cards under messages & history (`limehq/munkel#155`), 60% dimmed backdrop (`limehq/munkel#160`), `←`/`→` cursor editing in Palette (`limehq/munkel#154`), ticker trailing fade (`limehq/munkel#165`). | **Implemented:** 60% dimmed backdrop, `TickerText` (`1.6s` standstill, `24px/s`, `14px` trailing fade), Palette text input.<br>**Deferred (Wave 2):** Link preview cards (`limehq/munkel#155`). |
| **v0.15.0** | Landing hero scroll & release-please scope (`limehq/munkel#170`, `limehq/munkel#174`). | N/A (landing/macOS CI). |
| **v0.16.0** | Always-on own broadcasts in notch, removing `devEchoBroadcasts` (`limehq/munkel#178`); expanded corner radii (`limehq/munkel#164`). | **Implemented in M3:** `devEchoBroadcasts` removed; GUI Menu/Palette sends wake notch by default (`showOwnNotchMessages`, default `true`), CLI & inline replies append silently. |
| **v0.17.0** | `sentAt` history ordering & teardown race fix (`limehq/munkel#197`). | **Implemented:** `(min(sentAt, receivedAt), receivedAt)` ordering in `notch-order.ts` + M2/M3 `whenWindowReady` / timer hardening. |
| **v0.18.0** | Quick-Send Palette remembers `lastPaletteChannel`/`lastPaletteMember` (`limehq/munkel#231`). | **Implemented:** `IdentityStore` + `PaletteWindow` (`resolvePaletteStartIndex`). |
| **v0.18.1** | `supersedesPodium` check preventing late older messages from stealing podium (`limehq/munkel#233`). | **Implemented:** `notch-order.ts` + `useNotchLifecycle.ts` podium check (`!entry.isOwn \|\| !entry.silent`). |
| **v0.18.2** | Keep notch dark on external displays (`limehq/munkel#241`). | **Implemented:** `:root { color-scheme: dark; }` and fixed dark `--munkel-surface` / `.notch-widget` palette across all displays. |
| **v0.18.3** | Show own private DMs in own notch with `Me → <recipient>` and `counterpart` reply targeting (`limehq/munkel#248`). | **Implemented in M3:** `GroupSession` + `NotchWidget` (`Me → <counterpart>`) + `resolveNotchRecipient`. |

---

## 2. Feature Catalog (`F1`–`F6`)

| ID | Feature | Summary | Status |
|---|---|---|---|
| **F1** | **E2E Messaging, Channels & Word Codes** | On-device HKDF-SHA256 + AES-256-GCM channels, `"channel"` UI terminology, `crypto.getRandomValues` `w1-w2-w3-w4-NN` codes (≥ 48 bits, join-compatible with macOS `word-word-NN`), DPAPI v4 `codeEnc`/`localSaltEnc` + `codeTag` persistence (with plaintext fallback warning if DPAPI is unavailable), serialized per-channel session locks, and relay URL validation. | **Implemented in M1–M3** |
| **F2** | **Notch Presentation, Lifecycle & Unread Anchor** | Top-center `280px` dark pill (`workArea`), `FULL` → `PEEK` → `RETRACTED` → `REOPENED` lifecycle, `.notch-unread-dot`, `TickerText`, unified own-send notch echo (`Show sent messages in notch`), and `Preferred Display` multi-monitor tracking. | **Implemented in M1–M3** |
| **F3** | **Rich Media, Quick-Look & Clipboard Lifecycle** | Up to 8 images per album, unified `fetchFullImage` cache (`{ data, mime }`), incoming `image/gif` playback & PNG copy, `Hover Quick-Look` (`Escape` dismiss, `ResizeObserver` `notchHeight`), per-image copy + hovered-image `"C"`, guarded clickable `https?://` URLs, and main-owned clipboard temp lifecycle (`discard-clipboard-image`). | **Implemented in M1–M3** *(Wave 2 items deferred)* |
| **F4** | **Tray Menu, Quick-Send Palette & GitHub Identity** | Tray menu with update badge, `StatusSection`, `Preferred Display`, `About Munkel`, error banners (`relayError`, join/leave/status errors), GitHub Device Flow (`Copy` code button, avatar host allowlist), and `PaletteWindow` 2048-char clamp + draft/target reset. | **Implemented in M1–M3** |
| **F5** | **CLI Control Pipe & Window/IPC Security** | Fail-closed randomized `control.pipe` discovery with dynamic CLI probe, `munkel image <recipient>` routing, `64 KiB` control/relay frame caps, `BrowserWindow` navigation lockdown (`rodgi040/munkel#96`), strict window-scoped IPC sender guards (`rodgi040/munkel#89`/`rodgi040/munkel#94`), and `BLOB_KEY_REGEX` validation. | **Implemented in M1–M3** *(Cross-user DACL human-gated)* |
| **F6** | **Release Packaging, Auto-Update & Wave 2 / QA Gates** | NSIS installer + `electron-updater` + `.sha256` release workflow, manual Windows GUI verification checklist, Wave 2 deferred parity items (link previews, lone image-URL fetch, raw GIF sending, notch attach, `displayIsKeptAwake`, AuthCode notch, CLI installer), and human-gated signing/DACL/landing items. | **Partial (CI/Docs Implemented; Wave 2 Deferred; QA/Signing Human-Gated)** |

---

## 3. User Stories (`US-001` .. `US-024`)

### Implemented in M1–M3 (`US-001` .. `US-017`)

#### `US-001` — Channel Terminology & Readable Word Codes (`F1`, `D1`)
- **As a** Munkel Windows user creating or joining a channel,
- **I want** the UI to consistently use `"channel"` terminology and generate spoken-friendly 4-word+2-digit (`w1-w2-w3-w4-NN`) codes with cryptographic randomness,
- **So that** I can speak channel codes aloud while keeping join compatibility with macOS `word-word-NN` codes and without weak RNG bias.
- **Acceptance Criteria:**
  1. `MenuWindow.tsx`, `PaletteWindow.tsx`, and `control-handlers.ts` user-facing copy refers to `"channel"` / `"channels"` (while keeping wire/IPC/persistence identifiers stable).
  2. Clicking the dice button (`Roll a random code`) generates `<word>-<word>-<word>-<word>-<10..99>` via `crypto.getRandomValues` (`word-codes.ts`).
- **Status:** **Implemented in M3**.

#### `US-002` — Fail-Closed Control Pipe & Cold-Start CLI Auto-Launch (`F5`, `D5`)
- **As a** CLI user on Windows,
- **I want** `munkel` to discover only the running app's randomized `control.pipe` (failing closed when absent) and still auto-launch the desktop app cleanly on cold start,
- **So that** no predictable legacy pipe name is ever probed and cold-start commands succeed reliably.
- **Acceptance Criteria:**
  1. `readControlPipeName()` returns `null` (no fallback to `buildPipeName()`) when `control.pipe` is missing or empty.
  2. `apps/cli/src/munkel.ts` re-reads `readControlPipeName()` dynamically inside `openAndSend` and `waitForTransport`, probing readiness via `probeControlPipe()` (`net.connect`).
  3. `createControlServer` and `createControlClient` enforce `MAX_CONTROL_LINE_BYTES = 65536`; `ControlClient.close()` destroys active sockets; POSIX `.sock` is unlinked on `before-quit`; `main.ts` logs only a masked pipe prefix in dev builds.
- **Status:** **Implemented in M1**.

#### `US-003` — CLI `munkel image` Recipient & Broadcast Resolution (`F5`, `rodgi040/munkel#121`)
- **As a** CLI user sending screenshots or photos,
- **I want** `munkel image <recipient> <path...>` to resolve recipients across joined channels without requiring a separate `group` argument,
- **So that** Windows matches macOS and `munkel dm` ergonomics.
- **Acceptance Criteria:**
  1. `control-handlers.ts` shares `resolveCircleAndRecipient()` between text and image sends.
  2. Supplying `group` resolves channel prefixes via `resolveGroup` and `to` via `recipientMatches` / `BROADCAST_ALIASES`; omitting `group` resolves a unique member across joined channels or returns disambiguation candidates.
  3. `munkel image --caption` and `encodeImage` clamp captions via `clampMessageText`.
- **Status:** **Implemented in M1**.

#### `US-004` — BrowserWindow Navigation Lockdown & IPC Sender Guards (`F5`, `rodgi040/munkel#89`, `rodgi040/munkel#94`, `rodgi040/munkel#96`)
- **As a** Windows user receiving untrusted peer messages in the notch,
- **I want** every `BrowserWindow` locked down against external navigation and every privileged IPC channel restricted to its authorized window,
- **So that** a compromised notch renderer cannot mutate channels, read local files, read the clipboard, or navigate to external pages.
- **Acceptance Criteria:**
  1. `hardenWindowNavigation()` sets `setWindowOpenHandler(() => ({ action: 'deny' }))` and restricts `will-navigate` to the exact normalized `getWindowUrl` origin/file path (`URL` / `pathToFileURL`) on menu, notch, and palette windows.
  2. Menu-only channels (`join-circle`, `leave-circle`, `update-profile`, `set-presence-status`, `set-relay-url`, `github-logout`, `start-github-login`, `cancel-github-login`, `quit-app`, `show-palette`, update/display/preference channels) reject non-menu callers with null/false/error; `select-images`, `send-images`, `save-clipboard-image`, `discard-clipboard-image` allow only menu or palette; `set-last-palette-target` allows only palette; `notch-*` allow only notch.
  3. `BLOB_KEY_REGEX` is enforced in `downloadBlob`, `uploadBlob`, and `GroupSession`; `fetchAvatar` enforces `https:` + `avatars.githubusercontent.com`, 2 MiB cap, and 10s timeout; relay URLs enforce `wss:` in packaged builds (`ws:` loopback-only in dev); `RelayClient` enforces 64 KiB inbound frame limit and `/ws` normalization.
- **Status:** **Implemented in M1**.

#### `US-005` — DPAPI `codeTag` Persistence & Corrupt-State Recovery (`F1`)
- **As a** Windows user whose `state.json` crosses profiles or encounters disk corruption,
- **I want** channel entries indexed by a locally salted HMAC tag (`codeTag`), `localSalt` protected at rest with DPAPI, corrupt state preserved in non-overwriting backups, and stale `.tmp` files swept,
- **So that** undecryptable entries can still be deduplicated/removed without leaking `groupId` on disk and corrupted files are preserved for recovery.
- **Acceptance Criteria:**
  1. `PersistedState` v4 stores a 16-byte random `localSalt` (encrypted via `safeStorage` into `localSaltEnc` when available, with plaintext `localSalt` / `code` fallback and logged warning `[identity] encryption unavailable` if unavailable) and `codeTag = HMAC-SHA256(localSalt, normalizeCircleCode(code))` on active and retained entries (`codeTag?` optional on legacy undecryptable v3 entries).
  2. `addCircle`/`removeCircle` match and prune `this.retained` by `codeTag`.
  3. Unreadable `state.json` is backed up to `state.json.corrupt` (or timestamped `state.json.corrupt-<timestamp>`, best-effort `renameSync`/`copyFileSync`) before writing `defaultState()`, and stale `state.json.*.tmp` files are removed on `load()`.
- **Status:** **Implemented in M2**.

#### `US-006` — Serialized Channel Lifecycle & Single Presence Owner (`F1`, `F4`)
- **As a** Windows user rapidly toggling channels, relay URLs, or presence status,
- **I want** per-channel operations serialized cleanly and presence persisted in one place,
- **So that** concurrent `joinCircle`/`leaveCircle`/`setRelayUrl` calls cannot resurrect or orphan sessions and status updates don't double-write `state.json`.
- **Acceptance Criteria:**
  1. `session-store.ts` serializes `joinCircle`, `leaveCircle`, and `setRelayUrl` through `withCircleLock(normalized, fn)` using `joinCircleLocked` internally.
  2. `setRelayUrl` validates the URL and constructs/connects the new `GroupSession` before persisting and disconnecting the old session.
  3. `PresenceMonitor` delegates persistence solely to `AppState.setPresenceStatus`; `before-quit` calls `presenceMonitor.dispose()` and `appState.dispose()`.
- **Status:** **Implemented in M2**.

#### `US-007` — Clipboard Temp Lifecycle Ownership & Immediate Discard (`F3`)
- **As a** Windows user pasting and removing screenshots in the Menu or Quick-Send Palette,
- **I want** concurrent clipboard pastes never to orphan temp files and clicking `×` on an attachment to delete its temp file immediately,
- **So that** abandoned plaintext PNGs do not linger in `%TEMP%`.
- **Acceptance Criteria:**
  1. `ClipboardTempDir.reset(expectedDir)` resets only when `dir === expectedDir`; `session-handlers.ts` tracks every created directory in `clipboardTempDir.dirs()` for post-send cleanup and `will-quit` removal.
  2. Clicking `×` on an attached image in `MenuWindow.tsx` or `PaletteWindow.tsx` invokes `discardClipboardImage(path)`, which unlinks only owned clipboard temp files inside `clipboardTempDir.dirs()`.
- **Status:** **Implemented in M2–M3**.

#### `US-008` — Codec Memory Safety & Bounded Album Pipeline (`F3`)
- **As a** Windows user sending up to 8 large images,
- **I want** decoded bitmaps closed promptly, encoder initialization failures recoverable, album processing concurrency-bounded, and blob uploads timed out,
- **So that** sending albums cannot exhaust memory or hang indefinitely.
- **Acceptance Criteria:**
  1. `image-codec.ts` closes every `ImageBitmap` in `try/finally` and clears `avifReady = null` on initialization error.
  2. `image-album-send.ts` gates the full `prepareOneImage` pipeline behind `ReadLimiter(2)`.
  3. `uploadBlob` enforces `UPLOAD_TIMEOUT_MS` (`30_000 ms`) via `AbortController`.
- **Status:** **Implemented in M2**.

#### `US-009` — Unified Own-Send Notch Echo with Opt-Out (`F2`, `D2`, `limehq/munkel#178`, `limehq/munkel#248`)
- **As a** Windows user sending messages from the Menu or Quick-Send Palette,
- **I want** my own broadcasts and DMs (`Me → <counterpart>`) to surface in my notch by default (with an option to turn that off), while CLI sends and inline notch replies append silently to history,
- **So that** I see visual confirmation matching `v0.18.3` without CLI automation or active reply confirmations being disrupted.
- **Acceptance Criteria:**
  1. `devEchoBroadcasts` is removed; Settings exposes `"Show sent messages in notch"` (`showOwnNotchMessages`, default `true`).
  2. GUI Menu/Palette sends (`source: 'gui'`) wake the notch when `showOwnNotchMessages` is `true` and render on the podium (`!entry.isOwn || !entry.silent`) when no reply/confirmation is active.
  3. CLI sends (`source: 'cli'`) and inline notch replies (`source: 'notch-reply'`) set `silent: true`, appending to 60s history without waking the notch or cancelling `sentConfirmation`.
- **Status:** **Implemented in M3**.

#### `US-010` — Multi-Monitor `workArea` Placement & Preferred Display (`F2`, `F4`)
- **As a** multi-monitor or top-taskbar Windows user,
- **I want** the notch and palette positioned using `display.workArea` on my chosen display and updated when monitors connect, disconnect, or change DPI/taskbar metrics,
- **So that** the taskbar never covers the notch and closing a preview never traps it on a disconnected screen.
- **Acceptance Criteria:**
  1. `notch-window.ts` and `palette-window.ts` compute positions from `display.workArea` (`x`, `y`, `width`, `height`), resolving `preferredDisplayId` with fallback to primary display.
  2. `main.ts` listens to `display-added`, `display-removed`, and `display-metrics-changed` to reposition windows (and re-anchor `compactBounds` when `previewActive` is true).
  3. Settings exposes `"Preferred display"` (`Auto (Primary)` plus connected displays) via `get-displays` / `get-preferred-display` / `set-preferred-display`.
- **Status:** **Implemented in M3**.

#### `US-011` — Unified Full-Image Cache & Incoming GIF Playback (`F3`, `H1`, `limehq/munkel#124`)
- **As a** Windows user receiving images (including animated GIFs from macOS peers),
- **I want** thumbnails and full-resolution images to share one `{ data, mime }` cache and play animated GIFs properly in previews while copying cleanly as PNG,
- **So that** clicking a recently preloaded image never redundantly hits the 66s R2 TTL and incoming GIFs animate.
- **Acceptance Criteria:**
  1. `NotchWidget.tsx` uses `fetchFullImage` (`{ ok: true, data, mime }`) and `full-image-cache.ts` for both hover preload and click lightbox, with `.catch()` and unmount guards.
  2. Thumbnails always render as `data:image/avif;base64,...`; full-res lightbox/Quick-Look renders `image/gif` when `mime === 'image/gif'` and `image/avif` otherwise.
  3. `copyAvifBase64ToClipboardAsPng(data, mime)` decodes using the entry's MIME type and writes PNG to clipboard.
- **Status:** **Implemented in M3**.

#### `US-012` — Hover Quick-Look Purity, `Escape` Dismiss & Per-Image Copy (`F3`, `H2`, `M6`, `L4`)
- **As a** Windows user inspecting album thumbnails in the notch,
- **I want** Quick-Look gutter spacing to update cleanly from `ResizeObserver` state, `Escape` to dismiss the hover overlay, and hover-`"C"` or per-thumbnail buttons to copy the specific image I am hovering,
- **So that** multi-image albums are effortless to inspect and copy.
- **Acceptance Criteria:**
  1. `notchHeight` is stored in React state inside the `ResizeObserver` effect and passed to `<ImagePreviewOverlay>`.
  2. Pressing `Escape` dismisses whichever preview owner is active (`click-lightbox` or `hover-overlay`).
  3. Each thumbnail renders a per-image copy button (`image-thumb-copy-<id>`), and hover-`"C"` prioritizes `hoveredImageID` via `resolveCopyImage`.
- **Status:** **Implemented in M3**.

#### `US-013` — Notch Unread Dot & Reply Draft Protection (`F2`, `M1`, `H4`)
- **As a** Windows user receiving messages while busy or replying,
- **I want** a blue unread dot in the retracted sliver when I haven't interacted with a message, and incoming updates never to flip my `🔒`/`🌐` reply toggle mid-typing,
- **So that** I never miss an unread message or accidentally send a DM to everyone.
- **Acceptance Criteria:**
  1. `.notch-unread-dot` (`data-testid="notch-unread-dot"`) renders inside `.notch-sliver` when `unread && !expanded`.
  2. `onNotchUpdate` checks `replyingToRef.current` before updating `replyPrivate`, and listener subscriptions stay mounted once without `[replyingTo]` churn.
- **Status:** **Implemented in M3**.

#### `US-014` — Guarded Clickable `https?://` URLs (`F3`, `D3b`, `limehq/munkel#121`)
- **As a** Windows user receiving links in the notch,
- **I want** `http://` and `https://` URLs in both the ticker and history rows to open in my default browser on click without opening the reply box or firing during drag-to-select,
- **So that** I can follow shared links safely.
- **Acceptance Criteria:**
  1. Pure `tokenizeUrls()` splits text into plain-text and valid `http:`/`https:` URL tokens (trimming trailing punctuation cleanly).
  2. Clicking a link calls `openExternalUrl(url)` only when pointer movement is `<= 6px` and no text is selected, stopping propagation so inline reply does not open.
  3. Main process `parseSafeExternalUrl` rejects non-HTTP(S) protocols, credentials, control characters/whitespace, and UNC paths before calling `shell.openExternal`.
- **Status:** **Implemented in M3**.

#### `US-015` — Palette Clamp, Draft Reset & Member Filtering (`F4`, `M2`, `M3`, `L3`)
- **As a** Windows user sending via Quick-Send Palette or Menu recipient chips,
- **I want** Palette inputs clamped to 2048 chars, drafts/attachments/errors cleared on Back/Escape/hide, and recipient lists to use `memberLabel`, `avatarURL`, `status`, and exclude myself,
- **So that** drafts never bleed across recipients and member pickers stay accurate.
- **Acceptance Criteria:**
  1. `PaletteWindow.tsx` enforces `maxLength={MAX_MESSAGE_CHARS}` and `clampMessageText` on change and paste fallback.
  2. `clearCompose()` resets `target`, `message`, `imagePaths`, and `error` on Back, compose `Escape`, and `onPaletteHide`.
  3. `MenuWindow` `RecipientChipRow` and `PaletteWindow` filter out `state.identity?.memberId`, display `memberLabel(m)`, and pass `imageBase64`, `imageURL`, and `status` to `<Avatar>`.
- **Status:** **Implemented in M3**.

#### `US-016` — Menu Error Feedback, Display Name Edit Guard & About/Tray Badge (`F4`, `M4`, `M5`, `L1`, `D3c`)
- **As a** Windows user managing channels, updates, and profile settings,
- **I want** join/leave/status/relay errors surfaced clearly, in-progress display-name edits preserved across roster updates, a tray badge when updates are ready, a GitHub `Copy` code button, and an `About Munkel` dialog,
- **So that** failures are never silent and desktop controls match macOS polish.
- **Acceptance Criteria:**
  1. `app-store.tsx` subscribes to `onRelayError` and `MenuWindow.tsx` renders a dismissible `relay-error-banner`, plus inline error feedback on `handleJoin`, `handleLeave`, and `StatusSection`.
  2. `MenuWindow` skips overwriting `displayName` from `state-update` while the input is focused or dirty.
  3. `tray.ts` swaps to `tray-icon-badge-*.png` for `'available' | 'downloaded' | 'confirm'` update phases.
  4. Settings includes `"About Munkel"` (`showAbout` closes menu and opens `dialog.showMessageBox`); GitHub awaiting state includes a `"Copy"` button (`github-copy-code-button`).
- **Status:** **Implemented in M3**.

#### `US-017` — Release CI Checksums & Toolchain Alignment (`F6`, `D8`)
- **As a** maintainer cutting Windows beta releases,
- **I want** `release-windows.yml` to install `bun@1.3.14` explicitly and publish `.sha256` checksums alongside the installer, blockmap, and `latest.yml`,
- **So that** tagged `win-v*` builds are reproducible and verifiable.
- **Acceptance Criteria:**
  1. `.github/workflows/release-windows.yml` pins `oven-sh/setup-bun` (`1.3.14`), sets `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: "true"`, generates `.sha256` files, and uploads `apps/windows/release/*.sha256`.
  2. `.gitignore` ignores `/STATE.md` (`rodgi040/munkel#99`).
- **Status:** **Implemented in M1**.

---

### Deferred Wave 2 Parity Stories (`US-018` .. `US-022`)

#### `US-018` — Open Graph Link Preview Cards (`F6`, `limehq/munkel#123`, `limehq/munkel#155`)
- **As a** Windows user receiving URLs in the notch,
- **I want** rich Open Graph title/site/thumbnail preview cards under messages and expanded history rows,
- **So that** shared links have visual context before clicking.
- **Acceptance Criteria:**
  1. Main-process metadata fetcher validates DNS-resolved IPs against private/loopback/link-local ranges (anti-SSRF/DNS-rebinding), enforces byte/timeout caps, and documents IP disclosure in `PRIVACY.md`.
  2. Renders loading skeleton, card, or globe+host fallback under current and expanded history rows.
- **Status:** **Deferred (Wave 2)** — requires SSRF-hardened fetcher and privacy review per [ADR-0005](../../../docs/adr/0005-phased-rich-media-and-own-send-echo.md).

#### `US-019` — Lone Image-URL Auto-Fetch (`F6`, `limehq/munkel#120`)
- **As a** Windows user pasting a direct image URL (`.png`, `.jpg`, `.gif`, `.webp`, `.avif`),
- **I want** Munkel to optionally fetch the image and send it as an E2E-encrypted image album without disk caching,
- **So that** pasted image links render inline like macOS.
- **Acceptance Criteria:**
  1. Outbound fetcher enforces SSRF IP checks, 3 MiB cap, 30s timeout, and zero disk persistence, with `PRIVACY.md` updated for sender IP exposure.
- **Status:** **Deferred (Wave 2)** — per [ADR-0005](../../../docs/adr/0005-phased-rich-media-and-own-send-echo.md).

#### `US-020` — Animated GIF Sending (`F6`, `limehq/munkel#124`)
- **As a** Windows user attaching an animated `.gif`,
- **I want** multi-frame GIFs preserved as `image/gif` (downsampled frame-by-frame if > 2 MiB) instead of flattened to a static AVIF frame,
- **So that** sent GIFs remain animated for macOS and Windows peers.
- **Acceptance Criteria:**
  1. Zero-dependency or audited decoder enforces strict frame-count, total-decoded-pixel, and memory caps (preventing GIF decompression RAM bombs) while generating a still AVIF thumbnail.
- **Status:** **Deferred (Wave 2)** — per [ADR-0005](../../../docs/adr/0005-phased-rich-media-and-own-send-echo.md).

#### `US-021` — Notch Inline Reply File & Clipboard Image Attach (`F6`, `rodgi040/munkel#88`, `rodgi040/munkel#91`)
- **As a** Windows user replying directly inside the notch,
- **I want** to attach images via file picker or `Ctrl+V` inside the inline reply field,
- **So that** I can reply with screenshots without opening the Menu or Palette.
- **Acceptance Criteria:**
  1. Preserves `notchWindow` isolation ([ADR-0004](../../../docs/adr/0004-clipboard-temp-ownership-and-notch-isolation.md)) so remote-content rendering cannot trigger silent clipboard reads or arbitrary file-path exfiltration without explicit user gesture mediation.
- **Status:** **Deferred (Wave 2)** — blocked on safe user-gesture boundary for `notchWindow`.

#### `US-022` — Presence Display-Sleep Assertion, Auth Code Notch & CLI Installer (`F6`, `limehq/munkel#149`, `OQ5`)
- **As a** Windows user presenting fullscreen media, signing in with GitHub, or installing the CLI,
- **I want** Windows presentation/media sleep assertions (`SetThreadExecutionState` / `powercfg`) respected while ignoring remote-desktop sessions, GitHub device codes mirrored into the notch, and a menu-driven CLI PATH installer,
- **So that** Windows reaches 100% parity with macOS secondary conveniences.
- **Acceptance Criteria:**
  1. Native Windows assertion reader excludes remote-desktop processes (matching `AppModel.displayIsKeptAwake`).
  2. `AuthCodeNotchView` surfaces GitHub device codes in the notch.
  3. Bundled `munkel.exe` in `extraResources` + `%LOCALAPPDATA%\Munkel\bin` PATH registration resolves `OQ5`.
- **Status:** **Deferred (Wave 2)** (`limehq/munkel#149` parked on `OQ5`).

---

### Human-Gated Release & Security Items (`US-023` .. `US-024`)

#### `US-023` — Live Windows GUI, Multi-Monitor & Interop Verification (`F6`, `rodgi040/munkel#117`)
- **As a** release maintainer,
- **I want** every Windows visual, DPI, DPAPI, CLI cold-start, updater, and macOS↔Windows E2E scenario verified manually on real Windows hardware,
- **So that** the integration is proven end-to-end before merging to `main`.
- **Acceptance Criteria:**
  1. All items in [`gui-verification-checklist.md`](./gui-verification-checklist.md) pass on Windows 10/11 hardware.
- **Status:** **Human-Gated** (`rodgi040/munkel#117`).

#### `US-024` — Authenticode Signing, Cross-User Pipe DACL & Upstream Prep (`F6`, `rodgi040/munkel#53`, `rodgi040/munkel#60`, `rodgi040/munkel#69`, `rodgi040/munkel#74`, `rodgi040/munkel#118`)
- **As a** release maintainer shipping public Windows installers,
- **I want** Authenticode signing enabled (`verifyUpdateCodeSignature: true`), cross-user named-pipe isolation verified, landing page Windows downloads added, and local tooling artifacts (`graphify-out/`, `untitled.pen`, `.husky/` pinned paths) stripped prior to upstream PR,
- **So that** users do not hit SmartScreen warnings and the upstream PR is clean.
- **Acceptance Criteria:**
  1. EV/OV Authenticode certificate configured in CI and `electron-builder.yml` updated to `limehq/munkel` with `verifyUpdateCodeSignature: true` (`rodgi040/munkel#60`, `rodgi040/munkel#74`).
  2. Cross-user named-pipe connection attempt fails with access denied on Windows (`rodgi040/munkel#53`, `rodgi040/munkel#69`).
  3. Upstream prep PR removes `graphify-out/`, `untitled.pen`, and `.husky/` pinned Python paths (`rodgi040/munkel#118`).
- **Status:** **Human-Gated** (`rodgi040/munkel#53`/`rodgi040/munkel#69`, `rodgi040/munkel#60`, `rodgi040/munkel#74`, `rodgi040/munkel#118`).
