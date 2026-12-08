# Munkel Windows — Manual GUI & Release Verification Checklist

Manual runtime QA gate for Windows 10 (2004+) / Windows 11 hardware (`rodgi040/munkel#117`, `rodgi040/munkel#53`/`rodgi040/munkel#69`, `rodgi040/munkel#60`). Automated unit/build checks cannot verify native DWM transparency, capture exclusion, multi-monitor DPI scaling, DPAPI user-profile binding, or OS installer behavior.

---

## 1. Multi-Monitor, DPI Scaling & Taskbar Clearance

- [ ] **100% / 125% / 150% DPI Scaling:** Verify Menu (`320×520`), Palette (`640×440`), and Notch (`280px` wide, `40–480px` tall) render crisp typography without blurred borders, clipped buttons, or `ResizeObserver` resize oscillation at 100%, 125%, and 150% display scaling.
- [ ] **Mixed-DPI Multi-Monitor:** Connect two displays with different scaling factors (e.g., 100% primary + 150% secondary). Open Settings → **Preferred display**, switch between `Auto (Primary)` and the secondary display, and verify both the Notch and Quick-Send Palette reposition cleanly into the target display's `workArea`.
- [ ] **Top / Side / Bottom Taskbar Clearance:** Move the Windows taskbar to top, left, right, and bottom edges. Verify the compact notch sits at `display.workArea.y` (never covered by a top taskbar) and opening **Hover Quick-Look** (`ImagePreviewOverlay`) or the click lightbox widens strictly to `display.workArea` without covering the taskbar.
- [ ] **Monitor Hotplug While Preview Open:** Open an image Quick-Look overlay on a secondary monitor (`Preferred display` set to that monitor), then unplug/disable that monitor. Verify `display-removed` re-anchors `compactBounds` and moves the notch onto the fallback primary monitor without leaving it off-screen when the preview closes.

## 2. Theme, Visual Chrome & Capture Exclusion (`WDA_EXCLUDEFROMCAPTURE`)

- [ ] **Windows Light Mode & Dark Mode:** Toggle Windows OS personalization between Light and Dark mode. Verify Menu, Notch, Palette, and Settings dropdowns/buttons remain dark (`color-scheme: dark`, dark surface `#121214` / `#08080a`) with readable contrast.
- [ ] **Capture Exclusion (Release Build):** In a packaged release/unpacked build (`win-unpacked/Munkel.exe`), open Menu, Notch (with an active message & channel code), and Palette. Capture full screen using **Snipping Tool**, **OBS Display/Window Capture**, and a **Teams/Zoom screen share**. Verify all Munkel surfaces are completely invisible in captures while remaining visible on the physical monitor.
- [ ] **Dev Screenshot Toggle (`Allow in screenshots`):** In `bun run dev`, verify Settings shows `Allow in screenshots` (default unchecked) and toggling it on reveals the windows in Snipping Tool; verify the checkbox does **not** appear in `win-unpacked/Munkel.exe`.

## 3. Notch Lifecycle, Rich Media & Own-Message Echo

- [ ] **Full → Peek → Retracted → Unread Dot → Reopen:** Receive a message without hovering. Verify:
  1. `FULL` shows avatar + pulse ring + `TickerText` (if overflowing, 1.6s pause then single smooth scroll).
  2. At `5s`, notch collapses to `PEEK` with 30s draining ring.
  3. At `35s`, ring disappears and the blue `.notch-unread-dot` is visible in the retracted sliver (`unread`).
  4. Hovering the sliver reopens the 60s history list and clears the unread dot.
- [ ] **Clickable `https?://` URLs:** Send a message containing `https://example.com/path?a=1.` in both single-message ticker and reopened history rows. Verify:
  1. Trailing `.` is not part of the link.
  2. Clicking the link opens the default browser without opening the inline reply box.
  3. Dragging across the link to select text does **not** trigger navigation on mouse-up.
  4. Unsafe schemes (e.g. `javascript:`, `file://`, `\\server\share`) are rendered as plain text, not clickable links.
- [ ] **Incoming Animated GIF Playback & Copy:** Send an animated GIF from macOS (or relay fixture with `mime: 'image/gif'`). Verify it animates in the Hover Quick-Look overlay and click lightbox, and clicking the per-image copy button or pressing `C` while hovering copies a valid PNG image to the Windows clipboard.
- [ ] **Hover-`"C"` & `Escape` Dismiss:** Hover the second thumbnail in a 2+ image album; verify Quick-Look opens, pressing `C` copies that second image (not the first), and pressing `Escape` closes the Hover Quick-Look overlay cleanly and restores focus.
- [ ] **Own-Send Echo & Opt-Out (`Show sent messages in notch`):**
  1. With `Show sent messages in notch` checked (default), send a broadcast and a DM from Menu and Palette; verify both wake the notch (`Me → <counterpart>` for DMs) and clicking `↩` on own DM targets the counterpart.
  2. Send via `munkel` CLI and via inline notch reply; verify history updates silently without stealing focus or cancelling the `"Sent to …"` chip.
  3. Uncheck `Show sent messages in notch` and verify Menu/Palette sends no longer wake the notch.

## 4. DPAPI Persistence (`state.json` v4) & Corrupt Recovery

- [ ] **Encrypted Storage at Rest:** Join a channel (e.g. via the dice button producing `word-word-word-word-NN`), inspect `%APPDATA%\munkel\state.json`, and verify `"version": 4`, a non-empty `"localSaltEnc"` when DPAPI is active (or `"localSalt"` fallback if `safeStorage` is unavailable), `"codeEnc"` (no plaintext `"code"`), and `"codeTag"`. Restart the app and confirm the channel reconnects automatically.
- [ ] **Corrupt Recovery & `.tmp` Cleanup:** Stop the app, corrupt `%APPDATA%\munkel\state.json` with invalid JSON, and leave a stale `state.json.99999.tmp` file alongside it. Launch the app and verify `state.json.99999.tmp` is swept, the corrupt file is preserved as `state.json.corrupt` (or timestamped `state.json.corrupt-<timestamp>` if a backup already exists), and the app boots cleanly with defaults.

## 5. Clipboard Temp Files, CLI Cold-Start & GitHub Device Flow

- [ ] **Clipboard Temp Lifecycle:** Paste an image via `Ctrl+V` in Menu or Palette, inspect `%TEMP%\munkel-clipboard-dir-*`, then click `×` on the attachment chip (`discardClipboardImage`) and verify the PNG file is deleted immediately. Paste again and send; verify the PNG is deleted upon successful send.
- [ ] **CLI Cold-Start & `munkel image` (`rodgi040/munkel#121`):** Quit the desktop app completely, verify `%LOCALAPPDATA%\Munkel\control.pipe` is gone, then run `munkel channels` (with `MUNKEL_EXE` or installed app on `PATH`). Verify `munkel` auto-launches the desktop app, discovers the new randomized `control.pipe`, and prints joined channels. Then run `munkel image <peer> .\shot.png --caption "test"` without specifying a channel and verify delivery.
- [ ] **Cross-User Named-Pipe Isolation (`rodgi040/munkel#53`, `rodgi040/munkel#69`):** Under a second unprivileged Windows local user account on the same machine, attempt to open or write to the first user's `\\.\pipe\Munkel-<user>-<hex>` pipe and `%LOCALAPPDATA%\Munkel\control.pipe`. Verify Windows denies access.
- [ ] **GitHub OAuth Device Flow:** Click **Sign in** in Menu, verify browser opens to GitHub, click the new **Copy** button next to the user code (`Copied` feedback), complete auth, verify avatar and display name populate, and click **Sign out** to confirm clean logout without dropping channels.

## 6. NSIS Installer, Auto-Update & Tray Badge (`rodgi040/munkel#60`)

- [ ] **NSIS Install & Shortcuts:** Run `Munkel-Setup-<version>.exe` on a clean Windows VM. Record SmartScreen behavior (unsigned beta: **More info → Run anyway** until `rodgi040/munkel#60` Authenticode signing is configured), verify Start Menu + Desktop shortcuts, and verify **Launch at login** toggle adds/removes the Windows startup entry.
- [ ] **Tray Update Badge & `electron-updater`:** Trigger an update against a test GitHub release feed (`available` → `downloaded` → `confirm` → `Install now`). Verify the tray icon swaps to the badged icon (`tray-icon-badge-*.png`), the restart prompt appears, and joined channels + `state.json` survive the in-place update.
- [ ] **NSIS Uninstall:** Uninstall Munkel from Windows Settings → Installed apps and verify `%APPDATA%\munkel` is removed (`deleteAppDataOnUninstall: true`).
- [ ] **macOS ↔ Windows E2E Interop:** Exchange text broadcasts, DMs, `word-word-NN` channel joins, presence changes (`Online` / `DND` / `Away`), and multi-image albums (AVIF + GIF) between a live macOS build and the Windows build.
