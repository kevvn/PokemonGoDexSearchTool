# PokéSearch — Pokémon GO Player User Stories, Information Priority & Flows

This document captures the real-world workflows of three primary Pokémon GO player archetypes playing **one-handed on mobile**, often outdoors in bright sunlight or on congested event cell networks. Every screen optimization and design token in [Cerulean Field Kit](design-language.md) traces directly back to the **3-second information needs** mapped here.

> See also: [Screen Inventory & UX Audit](screen-inventory-and-audit.md) · [Cerulean Field Kit Design Language](design-language.md) · [Interactive Figma-Like UX Canvas](figma-ux-canvas.html)

---

## Player Personas & "3-Second Information Hierarchy"

| Persona | Context | What They Need First (< 3 sec) | What Belongs Behind Progressive Disclosure |
| --- | --- | --- | --- |
| **Solo / Short-Man Raider** (*"Maya"*, Lv48, wants to solo Mega/T5 or duo Shadow T5) | Standing at a gym lobby with 90s on the clock | **1.** Can I solo/duo it? (Verdict + `1P`/`2P` odds)<br>**2.** 100% Hundo CP (Normal & Boosted)<br>**3.** 1-tap **Copy PoGO Counter Search String** | Monte Carlo trial count, empty-arena HP regen sliders, 300s canvas replay, raw eDPS iso-curves |
| **Inventory Cleaner** (*"Devon"*, 7,800/7,800 bag during GO Fest / CDay) | Walking fast with full storage during an active spawn window | **1.** Clear "Keep vs Purge" visual distinction<br>**2.** Which step did I just finish? ("Where Was I?")<br>**3.** Zero accidental loss of shinies, PvP IVs, or double-moved builds | Exact De Morgan algebra rationale, full 24-toggle safety shield customization, CNF distribution |
| **Tag System Architect** (*"Sora"*, building a permanent 31-tag taxonomy) | Sitting at home bootstrapping or renaming tags under PoGO's 100-tag cap | **1.** Bare tag name to paste into PoGO (`EV-ShBG`, no `#`)<br>**2.** Visible tag color name (`Purple`, `Green`)<br>**3.** **`✓ Select All`** vs **`👁 Sort by # & Pick`** safety badge | Namespace umbrella prefix formulas, JSON backup tools, linter rule explanations |

---

## Track 1 — Solo / Short-Man Raid Archive (`/raid-sim/` + Events + Meta)

### `US-R1`: From Upcoming Raid Card to Live Solo Feasibility Check
- **As a** solo raider planning for this week's 5★ / Shadow 5★ / Mega / Super Mega boss,
- **I want to** see the boss's **100% IV Hundo CP** (normal and weather-boosted) directly on the Upcoming Event card and jump straight into `/raid-sim/?boss=<KEY>` in 1 tap,
- **So that** I don't miss an easy solo window or waste a raid pass on an impossible blind moveset.
- **Screen Flow**: `S14` `UpcomingEventCard` (inline Raid Hundo CP + `⚔️ Test in Solo Raid Sim` link) → `S05`/`S06` `/raid-sim/?boss=DIALGA` (auto-selects boss, displays `1P`/`2P`/`3P` feasibility pills & blind moveset confidence strip).
- **UX Fixes Applied**:
  - Added inline Hundo CP callout (`100% Hundo` / `Boosted Hundo`) & `⚔️ Test in Solo Raid Sim` deep-link inside `UpcomingEventCard.jsx`.
  - Added `⚔️ Open Raid Sim` links on `UpcomingEventsPanel` `Current Raids` rows and `MetaExplorerPanel` header.
  - Added scroll-edge fades on `AppHeader` primary nav so `⚔️ Raid Sim` is discoverable on 360px–390px phones.
  - Bridged `/raid-sim/` light theme to Cerulean Field Kit (`#dff6fc` / `#0b698e` / `#1d7a4d`) and kept `← PokéSearch` visible immediately without waiting for JS.

### `US-R2`: Testing Solo / Duo Tech (Weather, Party Power, Catch Tank `#6`, Primal Recycle)
- **As a** short-man raider chasing a tight `≥95%` clear,
- **I want to** toggle Weather, `PP 2×`, `Catch Tank #6`, `Stagger Duo`, and `Team Lv40/45/50` in one tap while watching `Your Team DMG`, `Time-to-Win`, and blind-entry moveset pills update live,
- **So that** I know whether to invest XL candy or switch strategies before entering the gym.
- **Screen Flow**: `S06` Quick Tweak Bar → `S07` 6-Slot Party Deck (tap any tile for 1-tap Smart Substitutes & Breakpoints) → `S08` `≥95% Clear Finder` & `300s Arena`.
- **Anti-Misclick Guard**: Added 2-tap armed confirmation (`Confirm Reset?`, 3.5s auto-disarm) on `#btn-reset` inside `#panel-team` so thumb slips beside `↻ Re-Run` never wipe a customized squad or imported PokeGenie CSV team.

### `US-R3`: 1-Tap Counter Squad Search String → Pokémon GO Raid Lobby
- **As a** solo raider standing outside with the lobby countdown ticking,
- **I want to** copy my 6-Pokémon simulator team (or the filtered `Top 6 Counters`) as a valid comma-separated Pokémon GO search string (`384,473,448`),
- **So that** I can paste it straight into Pokémon GO's lobby search bar and pick my best powered-up counters in seconds.
- **Screen Flow**: `S07` `#btn-copy-team-query` (`📋 Copy Team PoGO String`) **or** `S08` `#btn-copy-top6-query` (`📋 Copy Top 6 PoGO String`) → Toast confirmation → Paste in PoGO lobby.

### `US-R4`: Checking Owned Built Raid Attackers in `⚔️ Meta` Without `!#` Self-Sabotage
- **As a** trainer searching `MetaExplorerPanel` for top Raid Attackers against a Dragon/Flying boss,
- **I want to** filter attackers by **attacking type**, see **`eDPS`**, **Party Power rating**, and **Elite TM / Legacy** warnings, and copy search strings that **include** my tagged `#PVE-Raid` builds by default,
- **So that** copying `#1 Dusk Mane Necrozma` doesn't return zero results because I already tagged it!
- **Screen Flow**: `S18` `MetaExplorerPanel` → `🔥 Raid Attacker` tab → `✓ Including Tagged Keepers` (default ON) → Type pill (e.g. `ice`) → `📋 Copy Top 6 Counters` (`473,144,461...`).

---

## Track 2 — Inventory Cleanup (`Triage Funnels` + `Trades Hub` + `Community Days`)

### `US-C1`: Mid-Event 30-Second Bag-Full Emergency Dump
- **As a** trainer whose Pokémon storage just hit `7,800 / 7,800` mid-event,
- **I want** the Emergency Dump (`E1` Purge, `E2` Grails, `E3` Nundos) immediately reachable with unambiguous **amber Transfer-Safe Purge** vs **cerulean Review** visual cues,
- **So that** I can safely clear 50–100 trash catches in seconds without accidentally deleting a shiny, PvP IV, or double-moved build.
- **Screen Flow**: `S09` Emergency Dump → `E1` Copy (amber button + `🛡️ Transfer-Safe Purge` header) → Paste in PoGO → Select All → Transfer 50–100 → `E2`/`E3` favorite keepers.

### `US-C2`: Post-Catch `age0-2` Funnel with "Where Was I?" Step Memory
- **As a** trainer bouncing back and forth between PokéSearch and Pokémon GO 10 times to clear a weekend haul,
- **I want** the app to remember which step I last copied, let me check off completed steps (`✓ Done`), and keep my active Mode / Age Scope / PvE Type intact if I glance at `Tag System` or `Pokédex Builder`,
- **So that** I never lose my place or accidentally re-run the wrong step.
- **Screen Flow**: `S10` `Mode A` → Copy `A1` (`Last Copied` ring) → Tag in PoGO → Return → Tap `✓ Done` → Continue `A2..A7` (persisted in `pogo_triage_ui_v1`).
- **De-Clutter Fix**: Non-applicable `Age Scope` & `Safety Shields` panels collapse neatly on Modes `C`/`D` when Emergency Dump is collapsed.

### `US-C3`: Anti-Hoarding Trade Audit & Duplicate Cap Pruning
- **As a** trainer sitting on 600 stale "maybe someone wants this" spares,
- **I want to** clear dead already-traded leaks first, identify genuine Tier S/A tradeables, prune `count4-` duplicates using `Sort by #`, and match friends' offline wishlists before transferring the rest,
- **So that** I free hundreds of storage slots without ruining a friend's lucky trade target.
- **Screen Flow**: `S20` `Hoard Audit` Steps 1–4 → `S22` `Friend Wishlists` (with species sprites + formatted names + 2-tap delete safety) → Tag Group Wants → Clean Unwanted Surplus.

### `US-C4`: Community Day Shiny Surplus Cleanup
- **As a** player who caught 35 Community Day shinies,
- **I want to** tag my best keepers & 1–3 trade spares in Step 1 (`shiny&<family>`), then safely isolate only untagged surplus in Step 2 (`!#&!favorite&shiny&...`) for Pokémon HOME or transfer, and hold 3★/4★ pre-evos in Step 3 without `!@special` hiding Shadow pre-evos.
- **Screen Flow**: `S17` `CommunityDaysPanel` → Select CD → Step 1 (Tag) → Step 2 (Transfer/HOME) → Step 3 (Legacy Move Hold).

---

## Track 3 — Tag System Architecture & Box Hydration (`Tag System` + `Upcoming Events`)

### `US-T1`: Creating 31 Collision-Free Tags in Pokémon GO (Bare Name + Visible Color)
- **As a** player setting up PokéSearch's 31-tag taxonomy in Pokémon GO for the first time,
- **I want to** tap **`Copy Name`** to copy the **bare tag name** (`EV-ShBG` with **no `#`**) and read the **explicit color label** (`Yellow`, `Purple`, `Black`) next to the swatch dot,
- **So that** I don't hit invalid-character errors in PoGO's Create Tag dialog or guess dot colors in bright sunlight or with red-green color-vision deficiency.
- **Screen Flow**: `S13` `TagSystemView` → Namespace header (collapsible) → `Copy Name` (does not overwrite bottom Search Dock!) + visible color badge (`Purple`, `Blue`, `Green`, etc.).

### `US-T2`: Safe Stage 1→6 Box Hydration Cascade (`✓ Select All` vs `👁 Sort by # & Pick`)
- **As a** player bootstrapping my existing 4,000-Pokémon box using the 6-Stage Walkthrough,
- **I want** every walkthrough query to display its **`✓ Select All`** (emerald) or **`👁 Sort by # & Pick`** (amber) safety badge AND its caution note right next to the `Copy` button, with `Copy` clearly separated from `"Builder"`,
- **So that** I never accidentally `Select All` a duplicate-review bucket or get yanked into Pokédex Builder mid-walkthrough.
- **Screen Flow**: `S12` `TagHydrationWalkthrough` (open state persisted in `pogo_tag_ui_v1`) → Stages 1→6 top-to-bottom → Check off each row → 2-tap armed `Reset Checklist` if restarting.

### `US-T3`: Custom Tag Renaming with Live Collision Linting
- **As a** veteran player who prefers short custom tag names (e.g. `Bin2x` instead of `OP-2xXfer`),
- **I want** instant collision warnings when a name collides with a native PoGO keyword (`shiny`, `shadow`, `raid`) or prefix-overlaps another tag, and automatic live propagation across Triage, Events, Trades, and Hydration queries,
- **So that** my personal box taxonomy stays 100% safe and consistent across the entire app.
- **Screen Flow**: `S13` Edit tag `<input>` (44px accessible switch beside it) → Live lint banner (`ERROR:`/`WARN:`) → Switch to `S10` `Mode D` (`#bin2x&!favorite`).

### `US-T4`: Event-Day Tag & `≤12`-Char Nickname Prep
- **As a** trainer preparing for an upcoming GO Fest or Community Day,
- **I want** compact, scan-friendly event cards (capped at 6 featured sprites with `"Show all"` toggle), a clear **3-preset tag switcher** (`CDay 26` / `CDay-26` / `EV-CD26`), **visible species labels** on every `≤12`-char nickname (`Pikachu: CD26 Pika 9/12`), and mobile-visible taxonomy tag reasons,
- **So that** I can prep my event tags and nickname templates in under 15 seconds while waiting for spawns to start.
- **Screen Flow**: `S14` `UpcomingEventCard` → Tap preset (`Compact Safe` for 0 lint warnings) → `Copy Tag` (`syncToDock={false}`) → Copy nickname / pre-event evolution prep query.
