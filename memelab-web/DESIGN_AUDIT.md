# BAKAITI 2.0 — Design Audit (Phase 0) + Design System (Phase 1)

Method: every route/component read, plus headless-Chrome screenshots of `/`,
`/explore`, `/templates`, `/login`, `/editor`, `/users/[username]`,
`/admin/trends` at desktop and mobile widths (before changes).

## Current problems (priority order)

1. **Dead dark mode.** A full `.dark` token set existed but no provider or
   toggle could ever enable it; its `--primary` flipped to near-white and
   `--sidebar-primary` was a leftover blue — brand identity would have
   silently vanished. Editor canvas area was hard-coded light.
2. **Flat light theme.** Page background, cards, sidebar and popovers were
   all pure white; only hairline borders separated them. No surface hierarchy.
3. **Sidebar footer floated mid-column** (no `mt-auto`) with a dead half
   screen below it; on the tablet icon rail logout is hidden entirely.
4. **No elevation/type tokens.** Shadows were arbitrary `shadow-[...oklch(0_0_0/…)]`
   values repeated at call sites (invisible in dark); font sizes were
   scattered `text-[15px]/[17px]/[22px]` values with competing headings.
5. **Component drift at call sites.** Hand-rolled error panel in the feed
   (vs shared `ErrorState`), hand-rolled cards while `ui/Card`/`Badge` sit
   unused, raw links without `focus-visible` rings, `Avatar` missing the
   `xl` size (profile used a `size-16` class hack), inconsistent CTA color
   (marigold `bg-primary` vs black `bg-foreground` pills).
6. **Per-route issues (measured, deferred to their phases):** Explore text
   tiles are oversized empty muted blocks, score badge is hover-only;
   Templates has two redundant filter rows + a wrapping topics pill strip
   that eats a mobile viewport; editor canvas is fixed-size with horizontal
   scroll on phones and the right rail is never idle-collapsed; discovery
   rail is unreachable below `lg`; containers differ per route
   (680 / 640 / 576 / `max-w-6xl`); no toast system exists (feedback is
   inline banners + a "Copied" label — errors correctly stay inline).

## Keep (working design, do not rebuild)

- All `components/ui/*` primitives (Base UI + semantic tokens, `ring-3`
  focus system) — alignment fixes only.
- Feed architecture: 680px timeline column, composer, discovery rail
  (Trending / Popular templates / Categories) fed by real APIs.
- `PostCard` as a flat `border-b` timeline row (not a floating card),
  optimistic like with spring feedback, inline delete confirm.
- App shell split: sidebar routes vs bare `/editor`/`/login`/`/register`;
  mobile top bar + bottom nav with raised Create action.
- Auth split layout + brand panel collage; editor 3-pane structure and
  dot-grid canvas; Fabric content colors (`#fff`/`#000`) — those are meme
  artwork, not chrome, and stay white in both themes.
- Motion foundations: `MotionConfig reducedMotion="user"` + CSS
  reduced-motion kill-switch; shared-layout nav pills.

## Redesign (by phase)

| Phase | Work |
|---|---|
| 1 Design system | ✅ Tokens (below), theme provider + toggle, shadow/type tokens, Avatar `xl`, dark editor canvas |
| 2 Home feed | ✅ Surface hierarchy (white column on soft bg), pinned sidebar footer + theme toggle, shared `ErrorState`, mobile nav active states |
| 3 Explore | Text-tile treatment, touch-visible score, small-screen columns, shared pagination/actions |
| 4 Templates | Collapse duplicate filter rows (esp. mobile), image-first cards already good — keep |
| 5 Editor | Fluid canvas scaling, pinned mobile actions, idle right rail, skeleton template thumbs, proper slider/color controls |
| 6 Auth/Profile | Drop `h-10`/`rounded-[10px]`/`h-9` overrides (add sizes to primitives), edit-profile into Dialog/Sheet, remove double-framed posts |
| 7 Motion | Extract shared variants (`lib/motion`), unify 150–250ms; remove page-enter + stagger double animation |
| 8 Responsive | Tablet (768–1023) dead zone is the big one: sidebar `md`, rail/editor/auth `lg` — align breakpoints; sub-`lg` discovery access |

## Proposed design system (implemented in Phase 1)

- **Color:** light page `oklch(0.98 0 0)`, surfaces white, near-black text
  `0.18`, muted `0.54`, borders `0.92`; one accent — marigold
  `oklch(0.58 0.185 48)` light / lifted `oklch(0.73 0.155 48)` dark so it
  survives as text and fill; `color-scheme` set per theme.
- **Type (Geist):** `--text-display` 22 / `--text-title` 20 /
  `--text-body` 15 / `--text-caption` 13, `--leading-body` 1.55.
  Existing `text-[15px]` etc. map 1:1 — adoption is a rename.
- **Radius:** `--radius` 10px scale (`rounded-lg` = 10, `xl` ≈ 14) — already
  existed; new code must use tokens, not `rounded-[10px]`.
- **Elevation:** `--shadow-card` / `--shadow-pop` per theme → `shadow-card`,
  `shadow-pop` utilities. Replaces all arbitrary black shadows.
- **Focus:** shared `focus-visible:ring-3 ring/50` on primitives;
  raw links get `ring-2 ring/70` (Phase 2 applied to PostCard/TemplateCard).
- **Theming:** `ThemeProvider` (light/dark/system, persisted to
  `localStorage: bakaiti-theme`, live OS changes) + blocking
  `beforeInteractive` init script in root layout (no flash) + `ThemeToggle`
  in sidebar footer and mobile top bar.
- **Motion:** existing 150–250ms durations kept; page `body` cross-fades
  background/color over 200ms on theme change (cancelled by the
  reduced-motion kill-switch).
- **Toasts:** deliberately **not** added yet — no call sites exist today and
  errors must stay inline; add a minimal toast in Phase 5/6 when
  publish/copy/save feedback migrates. Listed here so it isn't forgotten.

## Implementation order / status

1. Phase 0 audit (this file) — done.
2. Phase 1 design system (tokens, theming, Avatar `xl`, shadow adoption) — done.
3. Phase 2 homepage (surface hierarchy, sidebar footer, mobile nav,
   shared error state, focus rings) — done.
4. Phases 3–8 per table above, one controlled pass each with
   lint → build → screenshots.
