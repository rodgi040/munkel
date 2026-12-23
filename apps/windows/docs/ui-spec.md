# Munkel Windows UI Specification

This document describes the Windows-native Electron UI (`apps/windows/src/renderer/`)
mirroring the macOS Munkel UI (`apps/macos/Sources/MunkelApp/`).

## Design principles

- **Always dark.** `:root` sets `color-scheme: dark`; all surfaces are black or
  dark translucent regardless of Windows Light/Dark mode.
- **Frosted glass.** Translucent panels with `backdrop-filter: blur(20px) saturate(180%)`
  sit on top of the desktop so wallpaper color shows through subtly.
- **Rounded, pill-shaped containers.** The notch is a black tab hanging from the top edge;
  the menu is a rounded popover; the palette is a compact rounded panel.
- **White text hierarchy.** Primary text at ~96% white, secondary at ~65%,
  tertiary at ~58%.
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
| `--munkel-text-tertiary` | `rgba(255, 255, 255, 0.58)` | Hint text; disabled controls are dimmed further |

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
  the shape is hovered, `notch-pointer-watch.ts` pushes the real cursor position
  every 400 ms (`notch-pointer-check`), because Windows can drop the mouse-leave
  event. The renderer closes the card when that point is not on the shape.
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
    inside the card, which never grows beyond 500px.
- **Previews:** `setNotchPreviewMode(win, mode)` enlarges the window to the work
  area around the same center, so the card does not move under the pointer.
  `hover` never takes focus or clicks; `lightbox` takes both and returns them on
  close. The compact bounds are computed fresh each time.
- **Renderer crash:** `render-process-gone` drops the window. The next message
  builds a new one and waits for its `renderer-ready`.

### Palette window

- **Size:** the panel is 420px wide and as tall as its content; the transparent
  window around it is `484 × 600px` (clamped to the `workArea`).
- **Position:** centered horizontally on the preferred display, or on Auto on the
  display with the mouse pointer. The panel's top
  edge sits at 32% of the `workArea` height and stays there, so the panel grows
  downwards instead of jumping while its content changes.
- **Frame:** none; transparent background.
- **Style:** rounded frosted panel.
- **Interaction:** `Ctrl + Shift + M` (default, rebindable) toggles visibility.
  `Escape`, a click beside the panel, a successful send, and losing focus close
  it; an open file dialog does not. Remembers the last target
  (`get-last-palette-target` / `set-last-palette-target`).

### Rules the code depends on

- **Listeners first.** `did-finish-load` fires before React has attached its IPC
  listeners, so anything pushed at that moment is lost. The menu and the notch
  report `renderer-ready` after subscribing, and `createRendererReadyGate`
  (`window-ready.ts`) holds the first push back until then.
- **A preview must not move the card.** `getNotchPreviewBounds` keeps the compact
  window's center and top edge. Resizing makes Chromium report enters and leaves
  although the pointer stood still; `NotchWidget` ignores those up to 2px,
  otherwise the preview would flap open and shut.
- **Focus is handed back only if we still have it.** `blur()` activates the next
  window, so `releaseNotchFocus` skips it when the user already clicked elsewhere.
  `setFocusable(true)` also puts a window into the taskbar, so
  `focusNotch` calls `setSkipTaskbar(true)` again.
- **The notch copies through the main process.** Chromium rejects
  `navigator.clipboard` in a window without focus.
- **`notch-empty` carries a message count.** The window hides only if the
  renderer has seen every message sent to it, so a message that arrives in the
  same moment is not hidden.
- **Files belong to the running send.** Closing the palette during a send leaves
  its clipboard files alone; the send cleans them up itself.
- **`lastPaletteChannelTag`** is a keyed hash. The channel code itself is never
  written to `state.json`.

### Window shadow flags

All three windows set `hasShadow: false` and `thickFrame: false`, because they are
larger than the visible shape and Windows would otherwise draw a frame around the
transparent canvas. Each shape draws its own shadow in CSS.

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
returns. A half-typed code or message survives the round trip. `Escape` on the
main view closes the menu.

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
  `Escape` or a window blur closes the lightbox. It takes the keyboard focus, so
  `Escape` closes only the picture and not the reply behind it. Full images are loaded once into
  `full-image-cache.ts` and dropped with their message.
- **Copy:** round copy button on hover or focus, or `"C"` (without modifiers) for
  the image or row under the pointer, otherwise the newest message. The main
  process writes the clipboard; the check mark appears only after it succeeded.
- **Inline reply:** click the message (ignoring drag/text selection) or the reply
  button. Lock/globe toggle, `2048`-char clamp, `"Sent to …"` for `1.5s`. The
  message being answered outlives the 60s cleanup. A window blur closes the field;
  the draft stays with its message, which is then kept for another 60s. An error
  scrolls into view.
- **History ordering & pruning:** Sorted newest-first by `(min(sentAt, receivedAt), receivedAt)`
  and pruned 60s after `receivedAt`.

### Palette content (`PaletteWindow.tsx`)

- One step: target chips and message field share one panel. There is no search
  field and no second page.
- Per channel, a header (connection dot, code) and a wrapping row of chips:
  `Everyone`, then each member without yourself. The list scrolls from 332px,
  so with many channels the next name still shows and hints that there is more.
- The remembered target is preselected, else the first one
  (`resolve-palette-start-index.ts`).
- The field always keeps the focus. Up/down always move the selection;
  left/right only while the field is empty. Enter sends, `Escape` closes.
- Attach button, `Ctrl+V` image paste, `AttachmentStrip` with thumbnails and `×`,
  `2048`-char clamp, inline errors. A failed send keeps the draft, also when the
  palette was closed meanwhile: the message is back on the next open, still
  addressed to the same person even if they left. If a new target was picked or a new
  draft was started by then, a notice says that the last message was not sent.
- If the chosen member goes offline while a draft exists, a new target must be
  picked before sending. Target and text are locked while a message is on its way.
- A visually hidden status line announces the target to screen readers, because
  the focus never moves to a chip.
- Without channels the panel says so, points to the menu, and the field is
  read-only.
- Closing drops the draft and deletes its clipboard temp files.

## Live data wiring

`MenuWindow` and `PaletteWindow` read from `useAppStore()`
(`apps/windows/src/renderer/store/app-store.tsx`), fed by `get-state`,
`state-update`, `github-login-state`, `update-state`, and `relay-error`. The menu also
listens to `menu-show` and `displays-changed`, the palette to `palette-show` and
`palette-hide`.
`NotchWidget` uses `useAppStore()` for `sendChat` and `state`, while its rolling
60s history lives in `useNotchLifecycle` fed by `notch-message`, `notch-hide`,
`notch-reopen`. `NotchWidget` itself listens to `notch-pointer-check` and
`notch-copy-hovered`.

## Animations

- Notch: one element animates `width` and `height` between tab and card, 0.5s
  `--munkel-spring` to grow and 0.32s ease-out to shrink. The content stays
  mounted until the shape has finished shrinking.
- Notch ring: `notch-ring-drain` over 60s; a negative `animation-delay` starts it
  at the real age of the message.
- Reduced motion: `prefers-reduced-motion: reduce` disables notch and spinner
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
