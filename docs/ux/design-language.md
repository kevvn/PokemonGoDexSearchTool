# Cerulean Field Kit — PokéSearch Design Language System

**Cerulean Field Kit** is the unified design language spanning **PokéSearch (`/`)** and the **Offline Solo Raid Archive (`/raid-sim/`)**. Inspired by the modern Pokémon GO Pokédex frosted-ice aesthetic and engineered for **one-handed outdoor mobile play in bright sunlight**.

> See also: [Screen Inventory & UX Audit](screen-inventory-and-audit.md) · [User Stories & Player Flows](user-stories-and-flows.md) · [Interactive Figma-Like UX Canvas](figma-ux-canvas.html)

---

## 1. Five Core Design Pillars

1. **Thumb-First One-Handed Ergonomics**: Primary copy/advance actions belong at comfortable reach with `44×44px` minimum hit targets on coarse touchscreens (`@media (pointer: coarse)`). Secondary navigation strips always expose **scroll-edge fades** so no tab disappears silently off-screen.
2. **Zero Accidental Destructive Taps**: Destructive actions (`Clear`, `Delete`, `Reset`, `Remove`) never sit within overlapping halos of safe actions. Every state-wiping action either uses a **2-tap armed confirmation** (`resetConfirmMachine.js`, 3.5s auto-disarm) or stays strictly separated (`>=10–16px` physical gap, zero negative halo bleed).
3. **Outdoor Daylight & Glare Legibility**: Every interactive label, badge, and body line avoids sub-11px micro-text and translucent parent-card dimming (`opacity-60`/`opacity-75`). All text pairings maintain **WCAG 2.1 AA `>= 4.5:1`** (enforced mechanically by `pokesearch/wcag-color-contrast`).
4. **Universal Accessibility Beyond Screen Readers**: Never communicate state with color, strikethrough, or bare dots alone. Every PoGO tag dot carries a **visible color label** (`Purple`, `Black`), every shield toggle carries `✓`/`✕`, every copy button exposes a clear state label (`Copy` → `✓ Copied`), and keyboard focus always displays a crisp `:focus-visible` outline.
5. **Progressive Disclosure of PoGO Engine Complexity**: Surface the **3-second answer** first (verdict, Hundo CP, `✓ Select All` vs `👁 Sort by # & Pick`, 1-tap `Copy`). tuck 14-spawn rosters, compiler proofs, raw query previews, and fine-print disclaimers behind native `<details>` disclosures and `"Show all"` toggles.

---

## 2. Four-Tier Design Token Architecture (`src/styles/pogoDesignSystem.css` + `tailwind.config.js`)

### Tier 1 — Literal Sky, Cerulean & Type Palette
| Token | Hex | Role |
| --- | --- | --- |
| `--pogo-sky-50` | `#f2fbfe` | Frosted card highlight & light input fill |
| `--pogo-sky-100` | `#dff6fc` | Secondary surface & soft pill fill (shared light-bg for `/raid-sim/`) |
| `--pogo-sky-200` | `#bfeaf6` | App canvas base, `theme-color`, subtle borders |
| `--pogo-sky-300` | `#90dcf2` | Mid-canvas gradient stop |
| `--pogo-sky-400` | `#6dc7eb` | Deep-canvas gradient stop |
| `--pogo-cerulean-600` | `#0d7da8` | Primary interactive pill (white text = `4.65:1` AA) |
| `--pogo-cerulean-700` | `#0b698e` | Headings, active links, hover primary (`6.0:1` on white) |
| `--pogo-cerulean-800` | `#094f6c` | High-contrast `:focus-visible` ring & deep accents |
| `--pogo-cerulean-900` | `#073b50` | Dark code surface (`--pogo-code-surface`, `#dff6fc` text = `11.1:1`) |

### Tier 2 — Semantic Ink & Status Tokens (Verified WCAG 2.1 AA)
| Token | Hex | Contrast on White | Contrast on `--pogo-sky-100` | Usage |
| --- | --- | --- | --- | --- |
| `--pogo-ink-strong` | `#123c4d` | `11.7:1` | `10.5:1` | Titles, body emphasis, `Black` tag pill bg |
| `--pogo-ink-primary` | `#1b4d60` | `9.2:1` | `8.2:1` | Primary body copy, tab labels |
| `--pogo-ink-secondary` | `#285d72` | `7.1:1` | `6.4:1` | Subtitles, placeholders (replaces failing `/70`–`/75`!), metadata |
| `--pogo-ink-muted` | `#396d82` | `5.6:1` | `5.0:1` | Helper captions, counters (never dim further with `opacity-*`) |
| `--pogo-emerald-safe` | `#1d7a4d` | `5.33:1` | `4.79:1` | `✓ Select All`, `Copied`, `Offline Ready`, Solo Clear `Good` (replaces banned `#2b9e66`!) |
| `--pogo-emerald-hover` | `#15633d` | `7.1:1` | `6.4:1` | Hover/active state for safe emerald controls |
| `--pogo-purple-event` | `#7c52b5` | `5.63:1` | `5.06:1` | In-person events, Location BGs, Max Battle highlights |
| `--pogo-purple-deep` | `#5d3696` | `8.5:1` | `7.6:1` | Text on `bg-purple-100` badges |
| `--pogo-danger` | `#e11d48` | `4.70:1` | `4.22:1` (use `rose-700` on sky!) | Destructive confirmations, collision errors, excluded states |
| `--pogo-danger-deep` | `#be123c` | `6.24:1` | `5.60:1` | Hover/active danger & text on `bg-rose-50/100` |

### Tier 3 — Elevation, Glass & Blur Tokens (`tailwind.config.js`)
- `shadow-2xs`: `0 1px 2px 0 rgba(9, 88, 120, 0.07)` (explicitly defined in Tailwind v3.4.19 config so all chip/badge surfaces render consistent crisp separation).
- `backdrop-blur-xs`: `2px` (mobile drawer backdrop blur fallback).
- `pogo-glass-card`: Frosted white (`rgba(248, 253, 255, 0.94)`), `1.5px solid rgba(255, 255, 255, 0.88)`, `border-radius: 1.25rem`.
- `pogo-summary-card`: Primary section hero (`rgba(242, 252, 255, 0.88)`), `2px` frosted white rim, `border-radius: 1.35rem`.

### Tier 4 — Cross-App Bridge (`/` Light Sky ↔ `/raid-sim/` Light & Dark Deck)
| Semantic Role | PokéSearch `/` (Light) | Raid Sim `/raid-sim/` Light Mode | Raid Sim `/raid-sim/` Dark Mode |
| --- | --- | --- | --- |
| Page Canvas | Sky gradient (`#c6effa → #6ec8ec`) | `#dff6fc` (`--bg-light`) | `#0b1120` (`--bg-dark`) |
| Card Surface | `#f8fdff` / `rgba(248,253,255,.94)` | `#f8fdff` (`--surface-light`) | `#131c31` (`--surface-dark`) |
| Alt Surface | `#e6f6fc` | `#e6f6fc` (`--surface-alt-light`) | `#1d2942` (`--surface-alt-dark`) |
| Brand Action | `#0d7da8` / `#0b698e` | `#0b698e` (`--brand-light`) | `#60a5fa` (`--brand-dark`) |
| Primary Ink | `#123c4d` | `#123c4d` (`--text-light`) | `#f8fafc` (`--text-dark`) |
| Safe / Clear Good | `#1d7a4d` | `#1d7a4d` (`--good-light`) | `#4ade80` (`--good-dark`) |

---

## 3. Typography & Outdoor Readability Scale

- **Display Headings**: `Outfit` (`font-display`), uppercase tracking for section titles, `text-wrap: balance`.
- **UI Body & Controls**: `Plus Jakarta Sans` (`font-sans`), `text-wrap: pretty`.
- **Search Strings, Dex IDs, CP & Combat Metrics**: `JetBrains Mono` (`font-mono`, `tabular-nums` in raid HUD/tables).
- **Hard Size Floors**:
  - **Mobile text inputs, `<select>`, `<textarea>`**: **`>= 16px`** (`text-base sm:text-xs` — mechanically enforced by `pokesearch/no-ios-input-zoom` to stop iOS Safari auto-zoom).
  - **Body, cards & primary buttons**: **`12px–14px`** (`text-xs` / `text-sm`).
  - **Compact pills, badges & species names on mobile**: **`>= 11px`** (`text-[11px]` minimum; avoid `9px`/`10px` on readable words or numbers).

---

## 4. Action-Mode Visual Grammar & Component Contracts

Every query card, copy chip, and tag row across PokéSearch speaks **one consistent visual grammar**:

| Intent | Visual Treatment | Label & Icon | Dock Sync Default |
| --- | --- | --- | --- |
| **Safe Bulk Tag (`select-all`)** | Emerald `bg-emerald-100 text-[#1d7a4d] border-emerald-300` | `✓ Select All` | `true` (query copy) |
| **Manual Review (`review`)** | Amber `bg-amber-100 text-amber-900 border-amber-300` | `👁 Sort by # & Pick` | `true` (query copy) |
| **Transfer-Safe Purge (`isTrash`)** | Amber primary button `bg-amber-400 text-[#123c4d]`, rose/amber ring & shield strip | `🛡️ Transfer-Safe Purge` | `true` |
| **Bare Tag Name Copy** | Frosted pill `pogo-pill`, no `#` prefix | `Copy Name` (e.g. `EV-ShBG`) | **`false`** (never clobbers Dock!) |
| **Tag Search Query Copy** | Color swatch badge (`TAG_COLOR_SWATCHES`) | `#ev-shbg` | `true` |
| **Destructive Reset / Clear / Delete** | 2-tap armed state (`bg-rose-600 text-white`, 3.5s auto-disarm) | `Clear` → `Clear?` / `Reset` → `Confirm Reset?` | n/a |
| **Cross-Tab Builder Jump** | Secondary white pill (`gap-2+` from `Copy`), compass/grid `BuilderIcon` | `Builder` (visible text on mobile!) | Switches tab |
| **Solo Raid Sim Deep-Link** | High-contrast cerulean/indigo pill linking `/raid-sim/?boss=...` | `⚔️ Solo Raid Sim` | Opens `/raid-sim/` |

### Single Canonical 9-Color PoGO Tag Swatch Map (`src/views/shared/tagColors.js`)
Every tag surface (`TagSystemView`, `TagHydrationWalkthrough`, `TriageStepCard`, `UpcomingEventCard`) consumes `TAG_COLOR_SWATCHES` (`purple`, `yellow`, `blue`, `red`, `pink`, `green`, `orange`, `black`, `grey`), each providing:
- `dot`: Saturated indicator circle (paired with visible `label` text for CVD safety!).
- `badge`: `>=4.5:1` AA pill background + ink + border (`black` consistently uses dark `bg-[#123c4d] text-white border-[#0b698e]`).
- `label`: Human-readable color name (`'Purple'`, `'Yellow'`, `'Blue'`, `'Red'`, `'Pink'`, `'Green'`, `'Orange'`, `'Black'`, `'Grey'`).

---

## 5. Touch Target & Anti-Misclick Geometry

- **Baseline Coarse Floor**: `44×44px` via `.mwg-touch-scope` (`src/index.css`), now including `<summary>` disclosure headers.
- **No Invisible Halo Overlap**: Never place two `.mwg-icon-hit` (`inset: -8px`) controls closer than `16px` apart, and never place `.mwg-icon-hit` inside a text input overlay where it steals caret taps.
- **Safe Separation**: Primary `Copy` buttons sit at least `8px–10px` (`gap-2` / `gap-2.5`) from secondary navigation buttons (`Builder`, `Load in Builder`).
- **Scroll-Edge Fades**: All horizontal pill navigation strips (`AppHeader`, `EventsHubView`, `TradesHubView`, `RegionSelector`) use `.mwg-tablist` or `.mwg-scroll-strip` with `@supports (animation-timeline: scroll())` and `IntersectionObserver` fallback (`tablistRef.js`).

---

## 6. Mechanical Enforcement

All design-language rules that can be checked statically are enforced as first-layer errors in `eslint.config.js` / `eslint/pokesearchPlugin.js` and `src/architecture.test.js`:
- `pokesearch/wcag-color-contrast` (zero `#2b9e66`, `>=4.5:1` normal / `>=3.0:1` large)
- `pokesearch/no-ios-input-zoom` (`>=16px` mobile inputs)
- `pokesearch/no-outline-none-without-focus-ring` (keyboard visibility)
- `pokesearch/ui-integrity-and-no-dark-patterns` (accessible names, no nested interactive elements, zoom unlocked)
- `pokesearch/no-use-effect` & `pokesearch/enforce-mvc-boundaries`
