# Munkel Windows UI Specification

This document describes the Windows-native Electron UI (`apps/windows/src/renderer/`)
mirroring the macOS Munkel UI (`apps/macos/Sources/MunkelApp/`).

## Design principles

- **Always dark.** `:root` sets `color-scheme: dark`; all surfaces are black or
  dark translucent regardless of Windows Light/Dark mode.
- **Frosted glass.** Translucent panels with `backdrop-filter: blur(20px) saturate(180%)`
  sit on top of the desktop so wallpaper color shows through subtly.
- **Rounded, pill-shaped containers.** The notch is a black tab hanging from the top edge;
  the menu is a rounded popover; the palette is a rounded spotlight.
- **White text hierarchy.** Primary text at ~96% white, secondary at ~65%,
  tertiary at ~45%.
- **Stable, deterministic colors.** Avatars and channel dots derive colors
  deterministically so every sender/channel looks the same across sessions.
- **Channel terminology.** User-facing UI copy uses **channel** / **channels**
  (`word-word-word-word-NN` English codes on Windows) while internal IPC/state keys remain stable.

## Color palette

### Surfaces

| Token | Value | Usage |
|-------|-------|-------|
| `--munkel-bg` | `#0b0b0d` | App background (rarely visible) |
| `--munkel-surface` | `rgba(18, 18, 20, 0.98)` | Frosted panel fill (menu, palette, dialogs) |
| `--munkel-border` | `rgba(255, 255, 255, 0.10)` | Hairline borders |
| `--munkel-accent` | `#0a84ff` | Primary action, selection, unread dot |
| `--munkel-accent-soft` | `rgba(10, 132, 255, 0.25)` | Selected row / active display option fill |
| `.notch-shape` fill | `#000` | Notch tab and card |

### Text

| Token | Value | Usage |
|-------|-------|-------|
| `--munkel-text` | `#ffffff` | Headlines, message text |
| `--munkel-text-primary` | `rgba(255, 255, 255, 0.96)` | Body text |
| `--munkel-text-secondary` | `rgba(255, 255, 255, 0.65)` | Metadata, captions |
| `--munkel-text-tertiary` | `rgba(255, 255, 255, 0.45)` | Disabled, hint text |

### Channel dots (from `GroupColor.swift`)

The palette deliberately excludes green/orange because those already mean
"online"/"offline" in the menu. Windows uses the same 8-color ordering:

```
blue (#3b82f6), purple (#a855f7), pink (#ec4899),
teal (#14b8a6), yellow (#eab308), indigo (#6366f1),
mint (#10b981), brown (#92400e)
```

Channel colors are assigned by index in the joined list (`getCircleColor`).

### Avatar gradients (from `AvatarView.swift`)

Avatars use a deterministic FNV-1a hash into six gradients:

```
[#f56a6a → #d93069]
[#5ba6fa → #3857eb]
[#66d99e → #1a9376]
[#fab74f → #ea6b2e]
[#bf84fa → #7a3fe0]
[#57d6dc → #2980b8]
```

Initials are the first letter of the first two whitespace-separated words,
uppercased. `Avatar` supports an optional `status` indicator dot (`online`
`#34c759`, `dnd` `#ff9f0a`, `away` `#ff453a`), `imageBase64`, `imageURL`, and
mount-only `avatar-slide-in` + `avatar-pulse-ring` animations on newly arriving
podium messages.

## Typography

- Font stack: `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`
- Menu title: 15px / 600
- Channel code: 13px / 600 / monospace (`word-word-word-word-NN`, e.g. `amber-cedar-harbor-willow-42`)
- Message body: 14px / 500
- Message meta: 11px / 600 (sender), 11px / 400 (rest)
- Palette query: 22px / 400
- Captions: 11px / 400
- Avatar initials: `size * 0.38` / 700

All text uses `-webkit-font-smoothing: antialiased`.

## Window behaviors

### Menu window

- **Size:** 320px wide, height 520px (scrollable content).
- **Position:** bottom-right of the cursor's current display `workArea` (16px margin),
  so multi-monitor and taskbar placement are respected.
- **Frame:** none; transparent background; `alwaysOnTop: true` (`pop-up-menu`).
- **Style:** rounded 12px frosted popover with 1px hairline border.
- **Interaction:** tray left-click/double-click toggles visibility; right-click
  opens a context menu (`Show Menu`, `Quick send…`, `Check for Updates…`,
  `Quit`, plus dev-only `Inject fake notch messages`). Blur-dismisses via
  `menu-dismiss.ts` (suppressed during active GitHub login or open DevTools).

### Notch widget

- **Window:** a fixed, transparent **420 × 540px** canvas
  (`NOTCH_WINDOW_WIDTH`/`HEIGHT`), limited to the work area on small screens.
  It never follows the content; the card grows and shrinks inside it.
- **Position:** centered on the physical display (`display.bounds`, so a side
  taskbar does not shift it), kept inside `display.workArea`, top edge at
  `workArea.y`. `main` always sets all four bounds values.
- **Display:** the user's **Preferred Display**. On Auto it is the display with
  the mouse pointer when the message arrives, unless the notch is in use.
- **Click-through:** `setIgnoreMouseEvents(true, { forward: true })` everywhere
  except while the pointer is on the black shape or the lightbox is open. While
  the shape is hovered, `notch-pointer-watch.ts` compares the real cursor
  position every 400 ms, because Windows can drop the mouse-leave event.
- **Shape:** one `#000` element, flush with the top edge, 10px concave ears,
  20px rounded bottom corners, `drop-shadow(0 0 10px rgba(0, 0, 0, 0.5))`.
  Nothing is ever positioned above `y = 0`, where Windows would cut it off.
- **States:**
  - **REST:** 84 × 26px tab with an 11px ring showing the time the message
    really has left, plus `.notch-unread-dot` (8px, `#0a84ff`) until the message
    was seen.
  - **NEW MESSAGE:** 340px card with the whole text. Stays 4–8 s depending on the
    text length (`3 s + 40 ms` per character), 6 s with images. DND/Away messages
    skip this and only light up the tab.
  - **OPEN** (hover): the newest message in full, older ones of the last 60 s
    below as single lines. Stays open while hovered, answered or behind the
    lightbox, and closes 1 s after the pointer has left. Long content scrolls
    inside the card.
- **Previews:** `setNotchPreviewMode(win, mode)` enlarges the window to the work
  area around the same center, so the card does not move under the pointer.
  `hover` never takes focus or clicks; `lightbox` takes both and returns them on
  close. The compact bounds are computed fresh each time.
- **Renderer crash:** `render-process-gone` drops the window. The next message
  builds a new one and waits for its `notch-ready`.

### Palette window

- **Size:** `640 × 440px`.
- **Position:** centered inside the preferred display's `workArea`.
- **Frame:** none; transparent background.
- **Style:** rounded 16px frosted spotlight.
- **Interaction:** `Ctrl + Shift + M` (default, rebindable) toggles visibility.
  Remembers the last navigated target (`get-last-palette-target` /
  `set-last-palette-target`) and resets `query` on `palette-show`.

### Window shadow flags

The menu and palette windows set `hasShadow: true` and `thickFrame: true`, the
notch sets both to `false` so Windows draws no frame around its transparent
canvas. Visual shadows are rendered in CSS because transparent frameless Electron
windows do not receive native DWM drop shadows.

## Components

### Menu sections (`MenuWindow.tsx`)

1. **Header & Settings Popover:**
   - **StatusSection:** User avatar with effective presence dot + `Online` /
     `Do Not Disturb` / `Away` buttons (`Away — auto` caption when auto-away).
     Inline `statusError` on failure.
   - **Display name:** Input with focus/dirty guard (`displayNameFocusedRef` /
     `lastSavedNameRef`) so incoming `state-update`s never overwrite in-progress
     edits; Enter/blur commits via `updateProfile`.
   - **Toggles:** `Launch at login` (opt-in, default off), `Show sent messages in notch`
     (default `true`), `Check Automatically` (default `true`), and dev-only
     `Allow in screenshots` (default `false`).
   - **Preferred display:** Custom dark `radiogroup` (`Auto (Primary)` plus
     each connected display from `get-displays`).
   - **Palette hotkey:** Key-combo recorder + reset button (`↺`), showing
     actual OS-confirmed binding or `Not bound — press to record`.
   - **Actions:** `Quick send…`, `Check for Updates…`, `About Munkel`
     (`showAbout()` closes menu and opens native About box), `Quit`.
2. **Relay error banner & Update status:**
   - Dismissible `relay-error-banner` driven by `app-store.tsx` `onRelayError`.
   - `UpdateStatus` banner for `checking`, `available`, `downloading` (`%`),
     `downloaded` (`Install`), `confirm` (`Install now` / `Later`), and `error` (`Retry`).
     Tray icon swaps to `tray-icon-badge-*.png` while `available | downloaded | confirm`.
3. **Channel list (`CircleSection`):**
   - Header: connection dot (`#34c759` / `#ff9f0a`), monospace code, channel color
     dot, Copy code button (`📋` / `✓`), Leave button (`➡️` opening modal
     `LeaveConfirmationDialog` with focus trap & `Escape`).
   - Member avatar stack (`imageBase64`, `imageURL`, `status`, self-filtered via
     `selfMemberId`, formatted via `memberLabel`).
   - `RecipientChipRow` (`role="radiogroup"`, roving `tabIndex`, arrow-key nav):
     globe (`🌐` Everyone) + self-filtered member chips with `avatar`/`avatarURL`/`status`.
   - Composer: attach button (`🖼️`, max 8), `2048`-char clamped input (`Ctrl+V`
     clipboard PNG paste via `saveClipboardImage`), removable attachment chips
     calling `discardClipboardImage` on `×`, send button (`➤`), inline errors.
4. **Join area:**
   - Channel code input (`Your channel`), `🎲` random `word-word-NN` code button
     (`generateWordCode()` via `crypto.getRandomValues`), `Join` button, optional
     `Relay URL` input, and inline `join-error` feedback on rejection.
5. **Quick-send hotkey row** & **GitHubSection:**
   - Six states: `idle`, `requesting`, `awaiting` (displays `userCode`, **Copy**
     button with `Copied` feedback, and `Cancel`), `fetching`, `failed` (`Retry`),
     and `signed-in` (`Sign out`).

### Notch content (`NotchWidget.tsx`)

- **Header:** 34px avatar (picture of `senderMemberId`) + sender name (or
  `Me → <counterpart>` for own DMs) + lock/globe icon + channel in the mono font.
- **Own-Message Echo:** Non-silent GUI Menu/Palette sends (`!entry.isOwn || !entry.silent`)
  open the card. Silent own sends (CLI or inline notch replies) only join the
  60s history, without opening the card or cancelling `"Sent to …"`.
- **Body:** the text wraps and is never cut off. `url-tokens.ts` turns
  `http://`/`https://` URLs into `<a class="message-link">` links that call
  `openExternalUrl` (only when drag `<= 6px` and no text selection, without
  opening the reply). Older rows expand and collapse on click.
- **Images:** square grid of 1–4 columns. Hovering for `180ms` shows
  `ImagePreviewOverlay` as a click-through glance; a click opens it as
  `image-lightbox-overlay`, next to the card and not inside it. Any click,
  `Escape` or a window blur closes the lightbox. Full images are loaded once into
  `full-image-cache.ts` and dropped with their message.
- **Copy:** round copy button on hover or focus, or `"C"` (without modifiers) for
  the image or row under the pointer, otherwise the newest message. The main
  process writes the clipboard; the check mark appears only after it succeeded.
- **Inline reply:** click the message (ignoring drag/text selection) or the reply
  button. Lock/globe toggle, `2048`-char clamp, `"Sent to …"` for `1.5s`. The
  message being answered outlives the 60s cleanup. A window blur closes the field;
  the draft stays with its message.
- **History ordering & pruning:** Sorted newest-first by `(min(sentAt, receivedAt), receivedAt)`
  and pruned 60s after `receivedAt`.

### Palette content (`PaletteWindow.tsx`)

- Search input (`Send to… (name or channel)`) + `Everyone in <code>` and
  self-filtered member rows (`memberLabel`, `imageBase64`, `imageURL`, `status`),
  pre-selecting `getLastPaletteTarget()`.
- Compose view: `←` Back button (`clearCompose()`), target `<Avatar>` + label +
  channel code, attach (`🖼️`), `2048`-char clamped input (`Ctrl+V` paste +
  `clampMessageText` fallback), attachment chips calling `discardClipboardImage` on
  `×`, and `➤` send. `Escape` or `onPaletteHide` calls `clearCompose()`.

## Live data wiring

`MenuWindow` and `PaletteWindow` read from `useAppStore()`
(`apps/windows/src/renderer/store/app-store.tsx`), fed by `get-state`,
`state-update`, `github-login-state`, `update-state`, and `relay-error`.
`NotchWidget` uses `useAppStore()` for `sendChat` and `state`, while its rolling
60s history lives in `useNotchLifecycle` fed by `notch-message`, `notch-hide`,
`notch-reopen`, and `notch-pointer-left`.

## Animations

- Notch: one element animates `width` and `height` between tab and card, 0.5s
  `--munkel-spring` to grow and 0.32s ease-out to shrink. The content stays
  mounted until the shape has finished shrinking.
- Notch ring: `notch-ring-drain` over 60s; a negative `animation-delay` starts it
  at the real age of the message.
- Reduced motion: `prefers-reduced-motion: reduce` disables notch and spinner
  transitions.
- Palette enter: `scale(0.96) → scale(1)`, opacity 0 → 1, 0.2s.
- Frosted field focus: 0.15s box-shadow transition; Spinner: 0.8s linear rotation.

## Capture-Proof Surfaces

All app windows (`menu`, `notch`, `palette`) call `win.setContentProtection(true)`
on creation (`SetWindowDisplayAffinity` `WDA_EXCLUDEFROMCAPTURE` on Windows 10
2004+, `WDA_MONITOR` fallback on older versions). No tooltips are rendered
inside the notch/palette to preserve macOS parity. Dev builds expose an
unspoofable `!app.isPackaged`-gated `Allow in screenshots` toggle.
