# Project documentation

Index of maintained documentation for the munkel monorepo.

## Domain & Architecture

- [Domain glossary (`CONTEXT.md`)](../CONTEXT.md) — pure domain vocabulary for Munkel
- [Architecture (`ARCHITECTURE.md`)](./ARCHITECTURE.md) — system overview, macOS, Windows, relay, and crypto
- [Architecture Decision Records (`adr/`)](./adr/) — key architectural trade-offs (`0001`–`0005`)

## Guides

| Document | Description |
|----------|-------------|
| [Launch platforms](./launch-platforms.md) | Where Munkel launches; Windows distribution & badge track |

## Windows integration

Windows-specific plans, specifications, and QA gates live under
[`apps/windows/docs/`](../apps/windows/docs/):

- [Execution plans index](../apps/windows/docs/plans/README.md)
- [IPC contract](../apps/windows/docs/ipc-contract.md)
- [UI spec](../apps/windows/docs/ui-spec.md)
- [Features & user stories (`v0.18.3` parity)](../apps/windows/docs/features-and-user-stories.md)
- [Fork-internal review resolution ledger](../apps/windows/docs/r2-codebase-review-2026-12-08.md)
- [Manual GUI & release verification checklist](../apps/windows/docs/gui-verification-checklist.md)

## Audits

| Document | Date | Description |
|----------|------|-------------|
| [Ponytail audit](./audits/ponytail-audit-2026-06-30.md) | 2026-06-30 | Repo-wide over-engineering / complexity audit |

## Bugs

| Document | Date | Description |
|----------|------|-------------|
| [Windows notch UX](./bugs/windows-notch-ux-2026-06-30.md) | 2026-06-30 | Oversized notch, missing message history, broken reply/send (WIN-NOTCH-001–003) |

---

## Next task

> **Windows manual GUI QA & final human review**
>
> - **Status:** Milestones `M1`–`M4` (`security-ci-transport`, `core-state-hardening`, `renderer-parity-polish`, `tests-docs-comments`) bring `apps/windows` to verified `v0.18.3` readiness on top of `platform/windows/v2-clean`.
> - **Next step:** Run the manual Windows hardware checklist in [`apps/windows/docs/gui-verification-checklist.md`](../apps/windows/docs/gui-verification-checklist.md) (`rodgi040/munkel#117`, `rodgi040/munkel#53`/`rodgi040/munkel#69`, `rodgi040/munkel#60`), strip local tooling artifacts (`rodgi040/munkel#118`) in the final upstream prep PR, and prepare the human-reviewed PR to `main`.

## Open tasks

| Task | Status | Owner | Notes |
|------|--------|-------|-------|
| **Implement [Ponytail audit](./audits/ponytail-audit-2026-06-30.md) quick wins** | Done | — | All implementable findings merged via fork PRs `rodgi040/munkel#31`, `rodgi040/munkel#33`, `rodgi040/munkel#34`, `rodgi040/munkel#35`, `rodgi040/munkel#36`. Deferred: #1 (Swift/TS shared core, post-`main` milestone), #8 (window factories, after scratchpad drafts), #12 (Unix socket client, after transport settles), #24 (landing Button refactor, UI refresh). Rejected: #18 (keep `Logger` abstraction). See [`ponytail-implementation-tracker.md`](../.planning/ponytail-implementation-tracker.md) for details. |
| **Fix [Windows notch UX bugs](./bugs/windows-notch-ux-2026-06-30.md)** | Fixed | — | All P0–P2 issues (WIN-NOTCH-001/002/003) are addressed. Plan 05 (history/peek, PR `rodgi040/munkel#22`), Plan 06 (menu click-away dismiss, merge `1c7c0c2`), and Plan 07 (hover-stuck retract deadlock, merge `1b63d37`) are merged into `platform/windows/v2-clean`. See the bug doc for details. |
| **Remove "Test notch" demo pipeline** | Done | — | Demo pipeline removed from code: `runNotchDemo`, `test-notch` IPC, preload/types bindings, renderer button. A few historical plan references remain in `apps/windows/docs/plans/02-github-oauth-windows.md` and `apps/windows/docs/plans/README.md`. Real notch behavior is untouched. |
| **Integrate official logo assets** | Done (placeholder) | — | SVG from `main` (`apps/landing/public/favicon.svg`) copied to `apps/windows/assets/logo.svg` as a temporary stand-in. Icon (`assets/icon.ico`) and tray images (`tray-icon*.png`) regenerated. Verified via `bun run typecheck`, `bun test`, `bun run build`, and `bun run pack:dir`. **⚠️ The final correct brand logo is pending and must replace `assets/logo.svg` when delivered.** |
| **Implement auto-update** | Done | — | Implemented via `electron-updater` with GitHub Releases feed (`rodgi040/munkel`). Auto-check on launch and every 24h; user-consent install; dev-mode skip; signature-verification disabled for unsigned beta with TODO to re-enable after Authenticode signing. See Plan 11 / PR `rodgi040/munkel#40`. |
| **Circle leave confirmation dialog** | Done | — | Merged via PR `rodgi040/munkel#38` (`803f0fc`). Frosted confirmation mini-popup with Leave/Cancel, Escape/backdrop dismissal, focus trap, and ARIA attributes. |
| **Hand over NSIS installer to `main`** | Partially done | — | NSIS one-click installer with Start Menu shortcuts is merged into `platform/windows/v2-clean` (PR `rodgi040/munkel#25`). No draft PR to `main` currently exists; the final human-reviewed PR needs to be prepared. |
| **Fix notch vertical oversize (WIN-NOTCH-004)** | Fixed (QA checklist) | — | CSS height constraints + single-message wrapper implemented; visual QA tracked in [`gui-verification-checklist.md`](../apps/windows/docs/gui-verification-checklist.md). See [Plan 12](../apps/windows/docs/plans/12-notch-oversize-fix.md) and [`docs/bugs/windows-notch-regression-2026-07-06.md`](./bugs/windows-notch-regression-2026-07-06.md). |
| **Fix notch peek loading ring (WIN-NOTCH-005)** | Fixed (QA checklist) | — | Loading/activity ring during peek: sliver repositioned, peek/retracted exposed heights adjusted. See [Plan 13](../apps/windows/docs/plans/13-notch-loading-ring-fix.md) and [`docs/bugs/windows-notch-regression-2026-07-06.md`](./bugs/windows-notch-regression-2026-07-06.md). |
| **Fix notch hover reopen (WIN-NOTCH-006)** | Fixed (QA checklist) | — | Hover target moved to visible bottom sliver; z-index clarified. See [Plan 14](../apps/windows/docs/plans/14-notch-hover-reopen-fix.md) and [`docs/bugs/windows-notch-regression-2026-07-06.md`](./bugs/windows-notch-regression-2026-07-06.md). |
| **Fix notch hover stage-2 preview / timer reset (WIN-NOTCH-007)** | Fixed (QA checklist) | — | `ui` state, stage-2 preview on hover, click-to-open. See [Plan 15](../apps/windows/docs/plans/15-notch-hover-stage2-fix.md) and [`docs/bugs/windows-notch-regression-2026-07-06.md`](./bugs/windows-notch-regression-2026-07-06.md). |
| **Fix notch recent history not displayed (WIN-NOTCH-008)** | Fixed (QA checklist) | — | History list rendered in `full`, `open`, and reply-open states. See [Plan 16](../apps/windows/docs/plans/16-notch-history-display-fix.md) and [`docs/bugs/windows-notch-regression-2026-07-06.md`](./bugs/windows-notch-regression-2026-07-06.md). |
| **Circle Presence 2-person visual confirmation** | Manual/QA gate | — | Code fix is merged (PR `rodgi040/munkel#19`). Final visual confirmation with a second person is still outstanding. |
| **Manual QA: menu click-away dismiss** | Manual/QA gate | — | Plan 06 code merged; live Windows runtime validation required. |
| **Manual QA: notch auto-hide/retract sequence** | Manual/QA gate | — | Plan 07 code merged; live animation QA on Windows required. |
| **Presence / online status with auto-away and DND** | Fixed (pending human QA) | — | Implemented in `platform/windows/feature/presence-status` (Plan 17). Automated tests green (195 pass / 2 skip / 0 fail). Manual QA on Windows still outstanding. |

> **Note:** Execution Plans 05–07 are merged into `platform/windows/v2-clean`.
