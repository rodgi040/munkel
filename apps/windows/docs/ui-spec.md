# Munkel Windows UI Specification

This document describes the Windows-native Electron UI (`apps/windows/src/renderer/`)
mirroring the macOS Munkel UI (`apps/macos/Sources/MunkelApp/`).

## Design principles

- **Always dark.** `:root` sets `color-scheme: dark`; all surfaces are black or
  dark translucent regardless of Windows Light/Dark mode.
- **Frosted glass.** Translucent panels with `backdrop-filter: blur(20px) saturate(180%)`
  sit on top of the desktop so wallpaper color shows through subtly.
- **Rounded, pill-shaped containers.** The notch is a floating top-center tab;
  the menu is a rounded popover; the palette is a compact rounded panel.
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
| `.notch-widget` fill | `rgba(8, 8, 10, 0.99)` | Notch pill fill |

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
- Menu and settings title: 15px / 600
- Channel code: 13px / 600 / monospace (`word-word-word-word-NN`, e.g. `amber-cedar-harbor-willow-42`)
- Message body: 14px / 500
- Message meta: 11px / 600 (sender), 11px / 400 (rest)
- Captions: 11px / 400
- Avatar initials: `size * 0.38` / 700

All text uses `-webkit-font-smoothing: antialiased`.

## Window behaviors

### Menu window

- **Size:** the panel is 320px wide and as tall as its content. The transparent
  window around it is 360 × 760px (clamped to the `workArea`), which leaves room
  for the shadow. Only the channel list scrolls (from 400px, earlier on small
  displays); the settings scroll below their fixed header.
- **Position:** the panel sits 12px from the taskbar corner of the display under
  the cursor. `menu-placement.ts` derives the taskbar edge from the `workArea`
  inset and pushes it as `menu-show`, so the panel hangs from the top with a top
  taskbar and moves left with a left one. An auto-hiding taskbar counts as bottom.
- **Frame:** none; transparent background; `alwaysOnTop: true` (`pop-up-menu`).
- **Style:** rounded 12px frosted popover with 1px hairline border.
- **Interaction:** tray left-click/double-click toggles visibility; right-click
  opens a context menu (`Show Menu`, `Quick send…`, `Check for Updates…`,
  `Quit`, plus dev-only `Inject fake notch messages`). Clicking the transparent
  part of the window closes it. Blur-dismisses via `menu-dismiss.ts`
  (suppressed during active GitHub login, an open file dialog, or open DevTools).
  Every open starts on the main view.

### Notch widget

- **Compact Size:** `BrowserWindow` is **280px** wide (`NOTCH_WIDTH = 280`);
  content-driven height clamped to **`40–480px`** (`NOTCH_MIN_HEIGHT`–`NOTCH_MAX_HEIGHT`)
  via debounced (`80ms`) `ResizeObserver` → `notch-resize` IPC (±1px tolerance to
  prevent DPI scaling oscillation). `notchHeight` is also stored in React state
  for `ImagePreviewOverlay` gutter sizing.
- **Expanded Preview Size:** When `hover-overlay` or `click-lightbox` is active,
  `setNotchPreviewActive(win, true)` saves `compactBounds`, widens the same
  `BrowserWindow` to `display.workArea`, and enables temporary focus (`Escape` /
  click-out), restoring `compactBounds` and `focusable: false` when closed.
- **Position:** horizontally centered at `display.workArea.y` on the user's
  **Preferred Display** (default primary display; updated live on
  `display-added`, `display-removed`, and `display-metrics-changed`).
- **Frame:** none; transparent background outside the pill.
- **Style:** black translucent pill (`rgba(8, 8, 10, 0.99)`), `blur(20px) saturate(180%)`,
  rounded bottom corners (`20px`), CSS `::before` soft shadow.
- **Lifecycle states:**
  - **FULL** (`0–5s`): single active podium message visible and replyable.
  - **PEEK** (`5–35s`): panel collapses upward so a sliver remains with a white
    30s reverse progress ring.
  - **RETRACTED** (`35s+`): ring disappears; minimal grabber tab remains, showing
    the blue `.notch-unread-dot` (`10×10px`, `#0a84ff`) when `unread && !expanded`.
  - **REOPENED** (hover): panel expands downward to show the rolling 60-second
    `Ephemeral History` list (`8s` hover ceiling when collapsed/retracted).
- **Hit testing:** collapsed states use `setIgnoreMouseEvents(true, { forward: true })`
  (also force-disarming the hover-`"C"` global shortcut); expanded/reply/preview
  states restore mouse interactivity via `syncNotchMouseInteractiveState`.

### Palette window

- **Size:** the panel is 420px wide and as tall as its content; the transparent
  window around it is `484 × 600px` (clamped to the `workArea`).
- **Position:** centered horizontally on the preferred display. The panel's top
  edge sits at 32% of the `workArea` height and stays there, so the panel grows
  downwards instead of jumping while its content changes.
- **Frame:** none; transparent background.
- **Style:** rounded frosted panel.
- **Interaction:** `Ctrl + Shift + M` (default, rebindable) toggles visibility.
  `Escape`, a click beside the panel, a successful send, and losing focus close
  it; an open file dialog does not. Remembers the last target
  (`get-last-palette-target` / `set-last-palette-target`).

### Window shadow flags

Menu and palette set `hasShadow: false` and `thickFrame: false`, because their
windows are larger than the visible panel; the panel draws its own shadow in CSS.
The notch window keeps `hasShadow: true` and `thickFrame: true` and also renders
its visible shadow in CSS.

## Components

### Menu sections (`MenuWindow.tsx`)

The parts live in `components/menu/`. Icons come from `Icon.tsx`; icon-only
buttons carry an `aria-label` and never a native tooltip.

1. **Header:** `BrandGlyph`, `Munkel`, and the gear that opens the settings view.
2. **Notices:**
   - `relay-error-banner` appears only while a channel is really disconnected
     (`Offline. Reconnecting…`, or the channel's name if others still work). It
     clears itself on reconnect and can be dismissed. Technical details stay in
     the log.
   - `UpdateStatus` covers `available`, `downloading` (`%`), `downloaded`
     (`Install`), `confirm` (`Later` / `Restart`), and `error` (`Retry`).
     `checking` shows in the settings row instead. The tray icon swaps to
     `tray-icon-badge-*.png` while `available | downloaded | confirm`.
3. **Channel cards (`ChannelCard`)**, or a one-line hint without channels:
   - Header: connection dot (`#34c759` / `#ff9f0a`), monospace code, copy button
     (checkmark after copying), leave button (opens `LeaveDialog` with focus trap
     and `Escape`).
   - `RecipientChips` (`role="radiogroup"`, roving `tabIndex`, arrow keys): globe
     for everyone plus one avatar chip per member, without yourself. Hovering or
     focusing a chip shows the name in an in-window label. Picking a chip moves
     the focus into the field.
   - Composer: `2048`-char clamped input (`Ctrl+V` pastes a clipboard image),
     attach button (max 8), send button (checkmark after sending),
     `AttachmentStrip` with thumbnails and `×`, inline errors.
   - If the chosen member goes offline while a draft exists, sending is blocked
     until a new recipient is picked. A private draft never falls back to everyone.
4. **Join area (`JoinForm`):** code input (`Your channel`), dice button
   (`generateWordCode()` via `crypto.getRandomValues`), `Join`, inline
   `join-error`, and a `Custom relay` disclosure with the relay URL input.
5. **Quick send (`QuickSendRow`):** opens the palette. The shortcut capsule next
   to it records a new combination in place and shows the binding the OS
   confirmed, or `Set shortcut`. A reset button appears when it differs from the
   default.
6. **Account (`AccountFooter`):** avatar, name, and `StatusPicker` when signed
   in; otherwise `Sign in with GitHub`, which is optional. The device flow
   replaces the row: `requesting`, `awaiting` (code, copy, cancel, open browser
   again), `fetching`, `failed` (`Retry` / `Dismiss`).

### Settings view (`SettingsView.tsx`)

Replaces the main view inside the same panel; the back button or `Escape`
returns. A half-typed code or message survives the round trip.

- **Profile:** name (Enter/blur commits via `updateProfile`; incoming
  `state-update`s never overwrite an edit in progress) and status, with
  `Away while idle` when auto-away.
- **Notch:** `Show sent messages in notch` (default on) and `Preferred display`
  (`Automatic` plus each connected display, refreshed on `displays-changed`; a
  saved but unplugged display is listed as `Not connected`).
- **General:** `Launch at login` (default off), `Check for updates automatically`
  (default on), and dev-only `Allow in screenshots` (default off).
- **Actions:** `Check for updates`, `About Munkel` (closes the menu and opens the
  native About box), `Sign out` when signed in, `Quit Munkel`.

Toggles are `role="switch"` buttons.

### Notch content (`NotchWidget.tsx`)

- **Header:** Avatar + sender name (or `Me → <counterpart>` for own DMs) +
  channel icon (`🔒` direct / `🌐` broadcast) + channel dot + channel name.
- **Own-Message Echo:** Non-silent GUI Menu/Palette sends (`!entry.isOwn || !entry.silent`)
  wake the notch and occupy the podium when no reply/confirmation is active.
  Silent own sends (CLI or inline notch replies) append to 60s history without
  waking the notch or cancelling `"Sent to …"`.
- **Body:**
  - Single-message podium view renders `TickerText` (`1.6s` standstill, `24px/s`
    single scroll, `14px` trailing padding, edge fade only while moving,
    `prefers-reduced-motion` static truncation).
  - Reopened history rows default to single-line collapsed `<p>` with per-row
    chevron (`▸`/`▾`) to expand/collapse.
  - Both `TickerText` and history rows tokenize `http://`/`https://` URLs via
    `url-tokens.ts` into clickable `<a class="message-link">` links that call
    `openExternalUrl` (only when drag `<= 6px` and no text selection, without
    opening inline reply).
- **Images & Quick-Look:**
  - Inline 72 × 72px AVIF thumbnails (`data:image/avif;base64,${img.thumb}`).
  - Unified `fetchFullImage` + `full-image-cache.ts` (`{ data, mime }`) shared
    between eager history preload and click lightbox, pruned at 1 Hz to live 60s
    history.
  - Hovering a thumbnail (`180ms` debounce, instant hand-off) opens
    `ImagePreviewOverlay` (60% dimmed backdrop, native-capped `fittedPreviewSize`
    cleared of `notchHeight` gutter, `pointer-events: none`). Click opens
    `image-lightbox-overlay`. Both render animated `image/gif` when
    `mime === 'image/gif'` and close on `Escape`.
  - Per-thumbnail copy button (`📋`/`✓`) and hover-`"C"` global shortcut
    (prioritizing `hoveredImageID`, then hovered history row, then podium)
    copy full-res image via `copyAvifBase64ToClipboardAsPng(data, mime)` or fall
    back to text.
- **Inline reply:** Click message body (ignoring drag/text selection) or `↩` to
  open; `80ms` focus delay; `🔒`/`🌐` toggle; `2048`-char clamp; `"Sent to <counterpart>"` /
  `"Sent to all"` confirmation chip (`1.5s`). Open reply drafts and manual
  `replyPrivate` toggles are preserved across incoming `notch-message` and
  `notch-update` events (`replyingToRef.current`).
- **History ordering & pruning:** Sorted newest-first by `(min(sentAt, receivedAt), receivedAt)`
  and pruned 60s after `receivedAt`.

### Palette content (`PaletteWindow.tsx`)

- One step: target chips and message field share one panel. There is no search
  field and no second page.
- Per channel, a header (connection dot, code) and a wrapping row of chips:
  `Everyone`, then each member without yourself. The list scrolls from 360px.
- The remembered target is preselected, else the first one
  (`resolve-palette-start-index.ts`).
- The field always keeps the focus. Up/down always move the selection;
  left/right only while the field is empty. Enter sends, `Escape` closes.
- Attach button, `Ctrl+V` image paste, `AttachmentStrip` with thumbnails and `×`,
  `2048`-char clamp, inline errors. A failed send keeps the draft.
- If the chosen member goes offline while a draft exists, a new target must be
  picked before sending.
- Without channels the panel says so and points to the menu.
- Closing drops the draft and deletes its clipboard temp files.

## Live data wiring

`MenuWindow` and `PaletteWindow` read from `useAppStore()`
(`apps/windows/src/renderer/store/app-store.tsx`), fed by `get-state`,
`state-update`, `github-login-state`, `update-state`, and `relay-error`. The menu also
listens to `menu-show` and `displays-changed`, the palette to `palette-show` and
`palette-hide`.
`NotchWidget` uses `useAppStore()` for `sendChat` and `state`, while its rolling
60s history lives in `useNotchLifecycle` fed by `notch-message`, `notch-update`,
`notch-show`, `notch-hide`, and `notch-reopen`.

## Animations

- Notch enter: `translateY(-18px) scaleY(0.92) → translateY(0) scaleY(1)`,
  0.45s ease-out.
- Notch collapse: CSS `transform` only to peek sliver (`20px` offset) and
  retracted sliver (`12px` offset).
- Peek ring: `notch-ring-drain`, 30s linear, white stroke, reverse direction.
- Reduced motion: `prefers-reduced-motion: reduce` disables notch/ticker/ring
  transitions.
- Palette enter: `scale(0.97) → scale(1)`, opacity 0 → 1, 0.18s; exit: opacity, 0.12s.
- Menu and palette drop their transitions under `prefers-reduced-motion: reduce`.
- Frosted field focus: 0.15s box-shadow transition; Spinner: 0.8s linear rotation.

## Capture-Proof Surfaces

All app windows (`menu`, `notch`, `palette`) call `win.setContentProtection(true)`
on creation (`SetWindowDisplayAffinity` `WDA_EXCLUDEFROMCAPTURE` on Windows 10
2004+, `WDA_MONITOR` fallback on older versions). No tooltips are rendered
inside the notch/palette to preserve macOS parity. Dev builds expose an
unspoofable `!app.isPackaged`-gated `Allow in screenshots` toggle.
