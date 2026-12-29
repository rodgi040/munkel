# Munkel Windows UI Specification

This document describes the Windows-native Electron UI (`apps/windows/src/renderer/`)
mirroring the macOS Munkel UI (`apps/macos/Sources/MunkelApp/`).

## Design principles

- **One to one with macOS.** Sizes, texts, states and motion come from the Swift
  sources, with 1 CSS px for 1 pt. If the two differ, the Swift code is right,
  except for the deviations listed at the end.
- **The notch is always black**, like the hardware it imitates. The menu and the
  palette follow the Windows Light/Dark setting, as on the Mac.
- **Idle costs nothing.** No window exists until it is needed, no timer runs
  without a message on screen, and nothing animates forever except spinners.
- **Motion is transform and opacity only,** so the GPU can do it without layout
  or paint. No `backdrop-filter`.
- **Stable, deterministic colors.** Avatars and channel dots derive colors
  deterministically so every sender/channel looks the same across sessions.
- **Channel terminology.** User-facing UI copy uses **channel** / **channels**
  (`word-word-word-word-NN` English codes on Windows) while internal IPC/state keys remain stable.

## Color palette

### Surfaces

The values live in `global.css`: the notch uses `:root`, the menu and the palette
override them on `.menu-stage` / `.palette-stage` for dark and light.

| Token | Dark | Light | Usage |
|-------|------|-------|-------|
| `--munkel-surface` | `#2a2a2c` | `#ececec` | Menu and palette panel |
| `--munkel-popup` | `#323234` | `#f3f3f3` | Dropdown menus |
| `--munkel-control` | `rgba(255, 255, 255, 0.11)` | `rgba(0, 0, 0, 0.075)` | Buttons |
| `--munkel-accent` | `#0a84ff` | `#007aff` | Selection, focus, primary action |
| `--munkel-green` / `-orange` / `-red` | `#30d158` / `#ff9f0a` / `#ff453a` | `#28cd41` / `#ff9500` / `#ff3b30` | Status |
| `.notch-widget` | `#000` | `#000` | Notch |

### Text

| Token | Dark | Light |
|-------|------|-------|
| `--munkel-text-primary` | `rgba(255, 255, 255, 0.85)` | `rgba(0, 0, 0, 0.85)` |
| `--munkel-text-secondary` | `rgba(255, 255, 255, 0.55)` | `rgba(0, 0, 0, 0.55)` |
| `--munkel-text-tertiary` | `rgba(255, 255, 255, 0.3)` | `rgba(0, 0, 0, 0.28)` |

### Channel dots (from `GroupColor.swift`)

The palette deliberately excludes green/orange because those already mean
"online"/"offline" in the menu. Windows uses the same order and the dark
variants of the macOS system colors:

```
blue (#0a84ff), purple (#bf5af2), pink (#ff375f),
teal (#40c8e0), yellow (#ffd60a), indigo (#5e5ce6),
mint (#63e6e2), brown (#ac8e68)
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
a mount-only entrance and pulse ring for a newly arrived message.

## Typography

- Text: `Segoe UI Variable`, falling back to `Segoe UI`. Codes: `Cascadia Mono`,
  falling back to `Consolas`. Apple does not license SF Pro and SF Mono for
  Windows, so these are the closest system fonts.
- Notch: message 13px / 600, header 11px, channel 10px mono, history rows 11px.
- Menu: 13px, captions 11px.
- Avatar initials: `size * 0.38` / 700

## Window behaviors

### Lifetime

`main.ts` creates each window when it is first needed and
`idle-window-disposer.ts` destroys it after it has been hidden for a while: menu
10 min, notch 2 min, palette 5 min. An open file dialog, a running GitHub login, an
unsent draft or a message still on its way (`set-window-held`) keeps the window, and
the notch stays 60 s after its last message. After that no page is
loaded; Chromium only keeps one empty spare process, which makes the next window
appear faster. A new menu receives the current update, login and
relay state on `renderer-ready`.

## Window behaviors

### Menu window

- **Size:** the panel is 320px wide and as tall as its content. The transparent
  window around it is 480 × 760px (clamped to the `workArea`), which leaves room
  for the shadow and for a submenu beside the panel. Only the channel list
  scrolls (from 400px, earlier on small displays).
- **Position:** the panel sits 12px from the taskbar corner of the display under
  the cursor. `menu-placement.ts` derives the taskbar edge from the `workArea`
  inset and pushes it as `menu-show`, so the panel hangs from the top with a top
  taskbar and moves left with a left one. An auto-hiding taskbar counts as bottom.
- **Frame:** none; transparent background; `alwaysOnTop: true` (`pop-up-menu`).
- **Style:** opaque panel, 18px corners, 1px edge.
- **Interaction:** tray left-click/double-click toggles visibility; right-click
  opens a context menu (`Show Menu`, `Quick send…`, `Check for Updates…`,
  `Quit`, plus dev-only `Inject fake notch messages`). Clicking the transparent
  part of the window closes it. Blur-dismisses via `menu-dismiss.ts`
  (suppressed during active GitHub login, an open file dialog, or open DevTools).
  Every open starts with the dropdown closed.

### Notch widget

- **Window:** a fixed, transparent **360 × 680px** canvas
  (`NOTCH_WINDOW_WIDTH`/`HEIGHT`), limited to the work area on small screens.
  It never follows the content; the notch grows and shrinks inside it.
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
  `forward` installs a system-wide mouse hook, so it is only set while the notch is
  visible.
- **Shape:** 280px wide (250px content, 15px insets), flush with the top edge,
  10px concave ears, 20px bottom corners with the macOS curve
  (`corner-shape: superellipse(1.49)`), `box-shadow: 0 0 20px rgba(0, 0, 0, 0.5)`.
  The top 32px stay free: there a MacBook has its camera.
- **States** (`NotchView` in `NotchWidget.tsx`):

  | State | Height | Shows |
  |-------|--------|-------|
  | `hidden` | −24px | nothing, the shadow is outside too |
  | `strip` | 33px | the countdown ring at the left |
  | `teaser` | 58px, 69px with images | avatar and copy button beside the camera, one line of text below |
  | `card` | content | the message in full, its reply field, older messages |

  A new message shows the `teaser` for 4–8 s depending on the text length
  (`3 s + 40 ms` per character), 6 s with images. DND/Away messages go straight to
  the `strip`. Hovering opens the `card`; it stays open while hovered, answered or
  behind the lightbox, and closes 1 s after the pointer has left, or right after
  `Sent to …` if the pointer is elsewhere. On a screen too low for the whole card, it
  scrolls. A message is always announced, even if its sender's clock is slow; only
  while the card is open does an older one just join the rows.
- **Previews:** `setNotchPreviewMode(win, mode)` enlarges the window to the work
  area around the same center, so the card does not move under the pointer.
  `hover` never takes focus or clicks; `lightbox` takes both and returns them on
  close. The compact bounds are computed fresh each time.
- **Renderer crash:** `render-process-gone` drops the window. The next message
  builds a new one and waits for its `renderer-ready`.

### Palette window

- **Size:** the panel is 380px wide and as tall as its content; the transparent
  window around it is `444 × 600px` (clamped to the `workArea`).
- **Position:** centered horizontally on the preferred display, or on Auto on the
  display with the mouse pointer. The panel's top
  edge sits at 32% of the `workArea` height and stays there, so the panel grows
  downwards instead of jumping while its content changes.
- **Frame:** none; transparent background.
- **Style:** opaque panel, 16px corners.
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

1. **Header:** `BrandGlyph`, `Munkel`, and the gear that opens the settings menu.
2. **Notices:**
   - `relay-error-banner` appears only while a channel is really disconnected
     (`Offline. Reconnecting…`, or the channel's name if others still work). It
     clears itself on reconnect and can be dismissed. Technical details stay in
     the log.
   - `UpdateStatus` covers `available`, `downloading` (`%`), `downloaded`
     (`Install`), `confirm` (`Later` / `Restart`), and `error` (`Retry`).
     `checking` and `Munkel is up to date.` show only after a manual check. The tray icon swaps to
     `tray-icon-badge-*.png` while `available | downloaded | confirm`.
3. **Channel cards (`ChannelCard`)**, or a one-line hint without channels:
   - Header: connection dot (`#34c759` / `#ff9f0a`), monospace code, copy button
     (checkmark after copying), leave button (opens `LeaveDialog` with focus trap
     and `Escape`).
   - `RecipientChips` (`role="radiogroup"`, roving `tabIndex`, arrow keys): globe
     for everyone plus one avatar chip per member, without yourself. Hovering or
     focusing a chip shows the name in an in-window label. Picking a chip moves
     the focus into the field.
   - Composer: `2048`-char clamped input (`Ctrl+V` pastes a clipboard image, max 8),
     send button (checkmark after sending),
     `AttachmentStrip` with thumbnails and `×`, inline errors.
   - If the chosen member goes offline while a draft exists, sending is blocked
     until a new recipient is picked. A private draft never falls back to everyone.
4. **Join area (`JoinForm`):** code input (`Your channel`), dice button
   (`generateWordCode()` via `crypto.getRandomValues`), `Join`, inline
   `join-error`. `Custom Relay…` in the settings menu adds the relay URL field.
5. **Quick send (`QuickSendRow`):** opens the palette. The shortcut capsule next
   to it records a new combination in place and shows the binding the OS
   confirmed, or `Record Shortcut`. A reset button appears when it differs from the
   default.
6. **Account (`AccountFooter`):** avatar, name, and `StatusPicker` when signed
   in; otherwise `Sign in with GitHub`, which is optional. The device flow
   replaces the row: `requesting`, `awaiting` (code, copy, cancel, open browser
   again), `fetching`, `failed` (`Retry` / `Dismiss`).

### Settings menu (`SettingsMenu.tsx`)

The gear opens a dropdown like the macOS gear menu, built with `PopupMenu.tsx`
(`role="menu"`, arrow keys, `Home`/`End`, submenus, `Escape` closes):

- `About Munkel`, `Update to <version>…` when there is one, `Check for Updates…`,
  `Check Automatically` (default on), `Quick send…`
- `Launch at Login` (default off)
- `Preferred Display` (`Automatic` plus each connected display, refreshed on
  `displays-changed`; a saved but unplugged display is listed as `Not connected`)
- `Show Sent Messages in Notch` (default on), `Change Name…` (edits the name in the
  account row), `Custom Relay…` (shows the relay field), and dev-only
  `Allow in screenshots` (default off)
- `Sign out` when signed in, `Quit Munkel`

### Notch content

`NotchWidget.tsx` decides the state and wires the parts; the parts are
`NotchTeaser`, `NotchMessage` (with `MessageHeader`, `ImageGrid`,
`LinkPreviewCard`), `NotchReply`, `NotchHistory` and `CountdownRing`.

- **Teaser:** avatar, then audience icon and text in one line. A text that does not
  fit scrolls once per loop at 24px/s after 1.6 s (`TickerText`). Up to three image
  thumbnails, then `+n`.
- **Card header:** 34px avatar (16px above images), sender (or `Me → <counterpart>`
  for own DMs), lock/globe, channel in the mono font. If space is short, the channel
  shrinks first.
- **Own-Message Echo:** Non-silent GUI Menu/Palette sends (`!entry.isOwn || !entry.silent`)
  show the teaser. Silent own sends (CLI or inline notch replies) only join the
  60s history, without opening the notch or cancelling `"Sent to …"`.
- **Text:** wraps and is never cut off. `url-tokens.ts` turns
  `http://`/`https://` URLs into `<a class="message-link">` links that call
  `openExternalUrl` (only when drag `<= 6px` and no text selection, without
  opening the reply).
- **Link preview:** the first link gets a card with title, site and picture. It is
  requested when the card opens, never for the teaser, and only for the message
  shown in full.
- **Images:** one image fills the width, more form a grid of up to 4 columns. Hovering for
  `180ms` shows `ImagePreviewOverlay` as a click-through glance; a click opens it as
  `image-lightbox-overlay`, next to the card and not inside it. Any click,
  `Escape` or a window blur closes the lightbox. It takes the keyboard focus, so
  `Escape` closes only the picture and not the reply behind it. Full images are
  loaded once, when their message is shown in full, into `full-image-cache.ts` and dropped with their
  message.
- **Copy:** round copy button, or `"C"` (without modifiers) for the image or row under
  the pointer, otherwise the message shown in full. The main process writes the
  clipboard; the check mark appears only after it succeeded.
- **Inline reply:** click the message (ignoring drag/text selection) or its reply
  button. Lock/globe toggle, paperclip, `2048`-char clamp, `Ctrl+V` for images,
  `Enter` sends (after a picture still being pasted has arrived), `Escape` closes, then `"Sent to …"` for `1.2s`. The message being
  answered outlives the 60s cleanup. A window blur closes the field; the draft stays
  with its message, which is then kept for another 60s. If a newer message arrives
  meanwhile, the older row shows a `Draft` button that returns to it.
- **Older messages:** one line each below a hairline. A click unfolds the whole list.
- **Countdown ring:** the time the newest message really has left, redrawn once per
  second and only while the `strip` is showing.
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

- Notch: a black slab taller than the window only moves up and down
  (`translateY`), and its content moves the opposite way, so it stands still. Both
  must always use the same transition. The curves are the SwiftUI springs, sampled
  as `linear()`: open 0.6/0.7, message 0.42/0.82, expand 0.35/0.75,
  collapse 0.4/0.8, avatar 0.55/0.6. The old content stays mounted for 320ms until
  the notch has finished shrinking.
- Ticker: `steps()` with two steps per pixel instead of one per display frame, which
  halves its cost on a fast display.
- Reduced motion: `prefers-reduced-motion: reduce` disables notch and spinner
  transitions.
- Palette enter: `scale(0.97) → scale(1)`, opacity 0 → 1, 0.18s; exit: opacity, 0.12s.
- Menu and palette drop their transitions under `prefers-reduced-motion: reduce`.
- Field focus: 0.15s box-shadow transition; Spinner: 0.8s linear rotation.

## Capture-Proof Surfaces

All app windows (`menu`, `notch`, `palette`) call `win.setContentProtection(true)`
on creation (`SetWindowDisplayAffinity` `WDA_EXCLUDEFROMCAPTURE` on Windows 10
2004+, `WDA_MONITOR` fallback on older versions). No tooltips are rendered
inside the notch/palette to preserve macOS parity. Dev builds expose an
unspoofable `!app.isPackaged`-gated `Allow in screenshots` toggle.

## Deviations from macOS

- **No frosted glass.** Windows shows its acrylic only for the focused window, and
  the notch never takes the focus. All panels are opaque.
- **Fonts:** see Typography.
- **The camera area is empty**, because a PC has no camera there. The proportions
  stay the same on purpose.
- **Sign-in is optional**, and leaving a channel asks for confirmation.
- **The GitHub code** appears in the menu, not in the notch.
- **`Draft` button** on older messages: on the Mac, a draft can only belong to the
  newest message.
