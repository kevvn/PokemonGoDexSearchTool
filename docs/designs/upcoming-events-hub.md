# PokéSearch Upcoming Events Hub & Community Tag Generator — EGM Design Specification

- **Status**: Revised — Post-Goldfish Hardening (M1 Iteration 2)
- **Methodology**: Elephant-Goldfish Model (EGM) — spec-first, cold-reviewable, implementation-ready
- **Target Branch**: `feat/upcoming-events-hub` (branched fresh off `origin/main`)
- **Primary Attribution**: Event schedule & companion feeds powered by **ScrapedDuck** (`https://github.com/bigfoott/ScrapedDuck`) sourced from **LeekDuck.com** (`https://leekduck.com`) — zero ads, zero paywall, mandatory visible credit.

---

## 1. Executive Summary, Problem Statement & Traceability

### 1.1 Verbatim Problem Statement
Original user request:
> *"use the elephant goldfish skill to implement a new feature that will fetch the events for the upcoming two weeks and attempt to generate a name for for the Pokemon to tag for the event. Research online to see examples of this from the community ( for community day it could be CDay 26 or CD 26, and go fest as GoFest 26, etc ). We are looking to create an event tab that mimics the information posted on the Pokemon go blog, leekduck, and the infographics that highlight featured Pokemon, bonuses, special moves, etc and as a part of our tool we will suggest search strings to help with this event and suggest tags/names that are relevant to the event."*

### 1.2 Goals & Feature Inventory Traceability (F1–F11)
| Feature | Goal | Milestone |
| --- | --- | --- |
| **F1** | Produce this self-contained EGM design specification (`docs/designs/upcoming-events-hub.md`) and pass cold 3-stage Goldfish Review (Comprehension, Antagonistic Edge-Case, Implementation Readiness) before M2–M4 code begins. | M1 |
| **F2** | Build-time snapshot generator (`scripts/fetch_events.js` → `src/data/live_events_snapshot.json`), `npm run update:events`, weekly CI wiring in `.github/workflows/update-data.yml` (including `add-paths:`), and deterministic tests in `scripts/dataPipeline.test.js`. | M1 |
| **F3** | Pure 14-day event normalization & timezone partitioning (`upcomingEventsModel.js`): `null` timestamps, naive local ISO vs UTC `Z` timestamps, array-typed `promocodes`, safe HTML stripping, and mutually exclusive buckets (`activeNow`, `upcoming14d`, `seasonLong`, `unscheduled`). | M2 |
| **F4** | Event Pokémon name resolution (regional, Mega, Super Mega, Primal, Shadow, Dynamax, Gigantamax, costume prefixes/suffixes, parentheticals), dynamic family/pre-evo expansion (`familyModel.js`), and live PvP/PvE/Max meta enrichment (`enrichEventWithMeta`). | M2 |
| **F5** | Offline-first validated persistent store (`upcomingEventsStore`, key `pogo_upcoming_events_v1`, `schemaVersion: 1`) with bundled snapshot fallback + pure sync FSM (`upcomingEventsSyncMachine.js`). | M2 |
| **F6** | Community event tag & ≤12-character Pokémon nickname generator (`eventTagGenerator.js`) spanning 17+ event types, 3 presets (`community`, `compact`, `namespace`), reserved-keyword disambiguation, 100-tag budget guidance, verified 31-tag taxonomy recommendations, and `lintTagName()` validation. | M2 |
| **F7** | Context-aware, transfer-safe Pokémon GO search strings (`eventSearchBuilder.js`) enforcing every `AGENTS.md §5` invariant (no `!@special` on evolutions, no `!mega...`, no `+#tag`, De Morgan IV shields, positive `@3mov` via `buildSafeTrashQuery`, 0 errors / 0 warnings). | M2 |
| **F8** | Stateless ScrapedDuck network client (`upcomingEventsService.js`) with timeout/abort cleanup and graceful companion-feed degradation + Workbox `NetworkOnly` rule & `data-events` chunk in `vite.config.js` + `src/architecture.test.js` guard. | M3 |
| **F9** | Zero-`useEffect` isolated controller (`useUpcomingEventsController.js`) using `useSyncExternalStore` on both `upcomingEventsStore` and `metaCacheStore`, `useReducer`, React 19 `panelRef` unmount abort cleanup, and `useMemo` precomputation. | M4 |
| **F10** | Infographic-style mobile-first UI (`UpcomingEventsPanel.jsx`, `UpcomingEventCard.jsx`) mounted as the default first sub-tab (`upcoming`) inside `EventsHubView.jsx` (`useEventsHubController.js`) with iOS Safari / WCAG AA compliance. | M4 |
| **F11** | Opaque-box E2E suite (Tiers 1–4) + white-box Tier-5 adversarial hardening + full verification gates (`npm run test:run`, `npm run lint`, `npm run build`). | E2E, M5 |

### 1.3 Explicit Non-Goals
- **No runtime HTML scraping of `leekduck.com` or `pokemongolive.com`**: Both sites lack permissive CORS headers and break offline/client-side PWAs. All live data comes exclusively from CORS-enabled ScrapedDuck JSON (`raw.githubusercontent.com/bigfoott/ScrapedDuck/data/*.min.json`).
- **No `cdn.leekduck.com` image requests or opaque Workbox caching**: `cdn.leekduck.com` omits `Access-Control-Allow-Origin`. Every Pokémon visual resolves to a National Dex ID and renders via `<PokemonSprite src={getPixelSpriteUrl(dexId)} />` (`crossOrigin="anonymous"`, Workbox `statuses: [200]`).
- **No edits to `src/App.jsx` or mutation of the 31-tag core taxonomy count**: Live meta enrichment is obtained by subscribing directly to `metaCacheStore` inside `useUpcomingEventsController.js`, and taxonomy recommendations reference strictly the existing 31 verified IDs in `src/models/tags/tagDefinitions.js`.
- **No ads, tracking, paywalls, or external runtime CDN imports** (`esm.sh`, `unpkg.com`, etc.).

---

## 2. System Architecture & Strict 5-Layer MVC Contract

PokéSearch enforces a strictly acyclic 5-layer MVC architecture (`Data` → `Models` → `Services` → `Controllers` → `Views`) and **zero `useEffect`/`useLayoutEffect`**, mechanically guarded by `src/architecture.test.js` and `eslint.config.js`.

```mermaid
flowchart TD
  subgraph Data["src/data/ (Leaf — zero imports)"]
    LiveSnap["live_events_snapshot.json<br/>(Rollup data-events chunk)"]
    Pokedex["pokedex.json"]
    SpeciesConst["speciesConstants.js"]
  end

  subgraph Models["src/models/ (Pure JS — zero React, zero services)"]
    AgeUtils["events/eventAgeUtils.js"]
    UpcomingModel["events/upcomingEventsModel.js<br/>(normalize, 14d filter, species resolve,<br/>enrichEventWithMeta, upcomingEventsStore)"]
    TagGen["events/eventTagGenerator.js<br/>(17+ types, 3 presets, <=12ch nicknames)"]
    SearchBld["events/eventSearchBuilder.js<br/>(transfer-safe event recipes)"]
    SyncFSM["machines/upcomingEventsSyncMachine.js<br/>(pure reducer: idle|syncing|synced|offline|error)"]
    ExistingModels["Existing Models:<br/>familyModel, communityDayModel, metaCacheModel,<br/>spriteUrls, searchEngine, triageFunnelModel,<br/>tagDefinitions, tagLinter, createPersistentStore"]
  end

  subgraph Services["src/services/ (Side-effect boundary — zero React)"]
    UpcomingSvc["upcomingEventsService.js<br/>(fetchLiveUpcomingEvents, AbortController,<br/>Workbox NetworkOnly)"]
  end

  subgraph Controllers["src/controllers/ (React 19 hooks — zero useEffect)"]
    HubCtrl["useEventsHubController.js<br/>(default tab: 'upcoming')"]
    UpcomingCtrl["events/useUpcomingEventsController.js<br/>(useSyncExternalStore x2, useReducer,<br/>panelRef abort cleanup, useMemo)"]
  end

  subgraph Views["src/views/ (Presentational React 19 — React.memo)"]
    HubView["events/EventsHubView.jsx<br/>(hidden='until-found', iOS sticky offset)"]
    UpcomingPanel["events/UpcomingEventsPanel.jsx"]
    UpcomingCard["events/UpcomingEventCard.jsx<br/>(PokemonSprite, CopyActionButton,<br/>SearchRecipeCard)"]
  end

  HubView --> HubCtrl
  HubView --> UpcomingPanel
  UpcomingPanel --> UpcomingCtrl
  UpcomingPanel --> UpcomingCard
  UpcomingCard -. "read-only constants/swatches" .-> Models

  UpcomingCtrl --> UpcomingModel
  UpcomingCtrl --> TagGen
  UpcomingCtrl --> SearchBld
  UpcomingCtrl --> SyncFSM
  UpcomingCtrl --> UpcomingSvc
  UpcomingCtrl --> ExistingModels

  UpcomingSvc --> UpcomingModel

  UpcomingModel --> AgeUtils
  UpcomingModel --> ExistingModels
  UpcomingModel --> LiveSnap
  UpcomingModel --> Pokedex

  TagGen --> ExistingModels
  SearchBld --> AgeUtils
  SearchBld --> ExistingModels
  SearchBld --> SpeciesConst
```

### 2.1 Acyclic Import Verification Matrix
| New File | Allowed Imports | Forbidden / Never Imported |
| --- | --- | --- |
| `src/data/live_events_snapshot.json` | None (JSON leaf) | Everything |
| `src/models/machines/upcomingEventsSyncMachine.js` | None (pure leaf FSM) | React, services, stores |
| `src/models/events/upcomingEventsModel.js` | `src/data/live_events_snapshot.json`, `src/data/pokedex.json`, `familyModel`, `communityDayModel`, `metaCacheModel`, `spriteUrls`, `createPersistentStore`, `eventAgeUtils` | `services`, `controllers`, `views`, `react`, `tagModel`, `triageFunnelModel`, `eventArchiveModel` |
| `src/models/events/eventTagGenerator.js` | `src/models/tags/tagDefinitions`, `src/models/tags/tagLinter` | `services`, `controllers`, `views`, `react`, `tagHydration` |
| `src/models/events/eventSearchBuilder.js` | `searchEngine`, `triageFunnelModel`, `tags/tagLinter`, `eventAgeUtils`, `src/data/speciesConstants` | `services`, `controllers`, `views`, `react`, `eventArchiveModel` |
| `src/services/upcomingEventsService.js` | `src/models/events/upcomingEventsModel` | `controllers`, `views`, `react`, `react-dom` |
| `src/controllers/events/useUpcomingEventsController.js` | `react` (NO `useEffect`/`useLayoutEffect`), `upcomingEventsModel`, `eventTagGenerator`, `eventSearchBuilder`, `upcomingEventsSyncMachine`, `metaCacheModel`, `upcomingEventsService` | `views` |
| `src/views/events/UpcomingEventsPanel.jsx`, `UpcomingEventCard.jsx` | `react`, `useUpcomingEventsController`, read-only `models` constants, `views/shared/*` | `services` |

**Cycle Proof**: Neither `tagModel.js`, `triageFunnelModel.js`, `eventArchiveModel.js`, nor `eventAgeUtils.js` imports any new upcoming-events module. All edges flow strictly top-down.

### 2.2 Static Guardrail Compliance (`src/architecture.test.js` & `eslint.config.js`)
- **Zero `useEffect` / `useLayoutEffect`**: Enforced by `eslint.config.js` `no-restricted-imports` and `src/architecture.test.js`.
- **No hardcoded `1025` or year lists (`[2026, 2025, 2024]`)**: Derive max Dex IDs from `familyModel.js` (`MAX_POKEDEX_ID`) and years dynamically from parsed event timestamps.
- **No external runtime CDN imports**: Zero `esm.sh`/`unpkg.com`/`jsdelivr.net` URLs in `src/`.
- **ESLint `globals.browser` in `scripts/`**: Because `eslint.config.js` applies `globals.browser` to `**/*.{js,jsx}` without a `globals.node` override, `scripts/fetch_events.js` MUST explicitly `import process from 'node:process'` and construct `__filename`/`__dirname` via `fileURLToPath(import.meta.url)` (matching `scripts/fetch_data.js` and `scripts/fetch_meta.js`).
- **ESLint `react-hooks/preserve-manual-memoization`**: In `useUpcomingEventsController.js`, extract optional-chained store properties (`const syncedEvents = eventCache?.events;`) to local `const`s before referencing them inside `useMemo` dependency arrays.
- **PWA Guard (`src/architecture.test.js`, M3)**: Assert `vite.config.js` routes `ScrapedDuck` via `handler: 'NetworkOnly'` alongside `pvpoke`, and includes `live_events_snapshot.json` in Rollup's `data-events` chunk.

---

## 3. Data Ingestion, Snapshot Schema & Timezone Semantics

### 3.1 Upstream Endpoints, CORS & Offline PWA Policy
All 5 feeds are served from GitHub Raw (`Access-Control-Allow-Origin: *`, `Cache-Control: max-age=300`):
```js
export const SCRAPEDUCK_BASE_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data';

export const SCRAPEDUCK_ENDPOINTS = Object.freeze({
  events: `${SCRAPEDUCK_BASE_URL}/events.min.json`,
  raids: `${SCRAPEDUCK_BASE_URL}/raids.min.json`,
  research: `${SCRAPEDUCK_BASE_URL}/research.min.json`,
  eggs: `${SCRAPEDUCK_BASE_URL}/eggs.min.json`,
  rocketLineups: `${SCRAPEDUCK_BASE_URL}/rocketLineups.min.json`,
});
```
- **Workbox `NetworkOnly`** (`vite.config.js`, M3):
  ```js
  {
    urlPattern: /^https:\/\/raw\.githubusercontent\.com\/bigfoott\/ScrapedDuck\/data\/.*/i,
    handler: 'NetworkOnly',
  }
  ```
  Guarantees clicking **Sync Live** never falsely reports stale SW cache as fresh; offline fallback is served explicitly from `upcomingEventsStore` (`localStorage` → bundled `live_events_snapshot.json`).
- **`cdn.leekduck.com` CORS Hazard**: Live header verification confirmed `cdn.leekduck.com` omits `Access-Control-Allow-Origin`. Caching opaque `status: 0` responses pads Chromium/iOS storage by ~7 MB per entry and masks 5xx/captive-portal errors. Therefore:
  1. `scripts/fetch_events.js` strips ALL `image` fields from `src/data/live_events_snapshot.json` (also cutting chunk bytes by ~40%).
  2. `upcomingEventsModel.js` ignores any `image` URLs present in live ScrapedDuck responses and resolves every featured Pokémon to `getPixelSpriteUrl(dexId)` (`raw.githubusercontent.com/PokeAPI/sprites`, CORS-enabled, Workbox `statuses: [200]`, `<PokemonSprite crossOrigin="anonymous" />`).
- **Mandatory Attribution**: Both `live_events_snapshot.json` (`source: "ScrapedDuck / LeekDuck.com"`) and `UpcomingEventsPanel.jsx` visibly credit **ScrapedDuck** and **LeekDuck.com** with direct links.

### 3.2 Build-Time Snapshot Schema (`src/data/live_events_snapshot.json`)
Generated by `scripts/fetch_events.js` (`npm run update:events`) and refreshed weekly by `.github/workflows/update-data.yml`:
```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-11-28T20:00:00.000Z",
  "source": "ScrapedDuck / LeekDuck.com",
  "events": [
    {
      "eventID": "december-communityday2026",
      "name": "December Community Day 2026",
      "eventType": "community-day",
      "heading": "Community Day",
      "link": "https://leekduck.com/events/december-communityday2026/",
      "start": "2026-12-12T14:00:00.000",
      "end": "2026-12-13T17:00:00.000",
      "extraData": {
        "generic": { "hasSpawns": true, "hasFieldResearchTasks": true },
        "communityday": {
          "spawns": [{ "name": "Grookey" }],
          "bonuses": [{ "text": "2× XP for catching Pokémon" }],
          "bonusDisclaimers": ["*While most bonuses are only active during the three-hour event period..."],
          "shinies": [{ "name": "Grookey" }],
          "specialresearch": []
        }
      }
    }
  ],
  "raids": [
    {
      "name": "Sun Crown Pikachu",
      "tier": "1-Star Raids",
      "canBeShiny": true,
      "types": ["electric"],
      "boostedWeather": ["rainy"],
      "combatPower": {
        "normal": { "min": 493, "max": 536 },
        "boosted": { "min": 616, "max": 670 }
      }
    }
  ],
  "research": [
    {
      "text": "Explore 1 km",
      "type": "event",
      "rewards": [
        { "name": "Staryu", "canBeShiny": false, "combatPower": { "min": 459, "max": 495 } },
        { "name": "Elgyem", "canBeShiny": false, "combatPower": { "min": 554, "max": 593 } }
      ]
    }
  ],
  "eggs": [
    {
      "name": "Hisuian Sneasel",
      "eggType": "7 km",
      "isAdventureSync": false,
      "isRegional": false,
      "isGiftExchange": true,
      "canBeShiny": true,
      "rarity": 1,
      "combatPower": { "min": 1172, "max": 1172 }
    }
  ],
  "rocketLineups": [
    {
      "name": "Giovanni",
      "title": "Team GO Rocket Boss",
      "type": "",
      "firstPokemon": [{ "name": "Persian", "types": ["normal"], "isEncounter": false, "canBeShiny": false }],
      "secondPokemon": [{ "name": "Kangaskhan", "types": ["normal"], "isEncounter": false, "canBeShiny": false }],
      "thirdPokemon": [{ "name": "Zekrom", "types": ["dragon", "electric"], "isEncounter": true, "canBeShiny": true }]
    }
  ]
}
```
> **Dual-Shape Compatibility & Companion Feeds Contract (Snapshot vs Live Sync)**: `scripts/fetch_events.js` strips `image` fields and flattens `raids[].types` / `raids[].boostedWeather` to lowercase `string[]` (reducing the bundled Rollup chunk by ~40%). `upcomingEventsModel.js` MUST accept **both** flattened `string` entries (`"electric"`) AND live ScrapedDuck `{ name, image }` objects (`{ name: "electric", image: "..." }`) so bundled snapshot and live `upcomingEventsService.js` payloads normalize identically. All 4 companion feeds (`raids`, `research`, `eggs`, `rocketLineups`) are persisted in `UpcomingEventsCache.companionFeeds`, used to enrich matching active events (§4.3), and surfaced in `UpcomingEventsPanel.jsx` (§8.2).

### 3.3 `scripts/fetch_events.js` Canonical API & CI Integration (M1)
Reuses `fetchWithRetry` and `writeJsonAtomically` from `scripts/fetch_data.js` and guards CLI execution via `if (process.argv[1] && path.resolve(process.argv[1]) === __filename)` so Vitest imports never trigger network calls.

**Canonical Exports**:
- `SCRAPEDUCK_BASE_URL`, `SCRAPEDUCK_ENDPOINTS`, `LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION` (`1`), `LIVE_EVENTS_SOURCE_LABEL` (`'ScrapedDuck / LeekDuck.com'`)
- `stripHtmlSafe(value)`:
  1. Returns `''` for non-strings or empty strings.
  2. Runs a guaranteed **$O(N)$ linear character/index scanner (`stripHtmlMarkupLinear`)** (zero backtracking regexes — `< 5 ms` on 50 KB pathological unclosed-tag payloads like `'<a '.repeat(17000)`):
     - Precomputes `lastGt = input.lastIndexOf('>')` so any `<` with `i >= lastGt` preserves `'<'` in $O(1)$ without rescanning.
     - Consumes `<!-- ... -->` comments; if unclosed, consumes through **EOF** and emits `' '`.
     - Consumes `<script` / `<style` blocks (case-insensitive, followed by whitespace, `/`, or `>`) through matching `</script\s*>` / `</style\s*>` (supporting HTML5 whitespace like `</script >`); if the opening or closing tag is unclosed, consumes through **EOF** and emits `' '`.
     - Strips opening/closing tags (`<` followed by optional `/` and ASCII `[a-zA-Z]`) while respecting quoted attribute values (`'...'`, `"..."` such as `<a title="1 > 0">Click</a>`), emitting `' '` for `<br>` and closing block tags (`</p>`, `</div>`, `</li>`, `</h1–h6>`, etc.).
     - Preserves non-tag Pokémon GO math comparisons (`CP < 1500 & IV > 90%`, `0 < x < 5`, `<= 12 chars`) verbatim.
  3. Decodes named (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;`, `&times;`, `&ndash;`, `&mdash;`, `&hellip;`, `&eacute;`, `&Eacute;`, `&lsquo;`, `&rsquo;`, `&ldquo;`, `&rdquo;`, `&trade;`, `&reg;`, `&copy;`), decimal (`&#39;`, `&#160;`), and hex (`&#x27;`, `&#xA0;`) HTML entities in **one single-pass regex** (preventing double-unescaping of `&amp;lt;script&amp;gt;` → `&lt;script&gt;`), while rejecting invalid surrogates (`0xD800..0xDFFF`), out-of-range code points (`<= 0`, `> 0x10FFFF`), and C0/C1 control code points (`< 0x20` except `0x09`/`0x0A`/`0x0D`, and `0x7F..0x9F`).
  4. Runs `stripHtmlMarkupLinear(decoded)` **once more** (without re-decoding entities!) so entity-encoded tags like `&lt;b&gt;Bold&lt;/b&gt;` → `'Bold'` and `&lt;script&gt;alert(1)&lt;/script&gt;` → `''` are cleanly stripped and pass `validateLiveEventsSnapshot`, while `&amp;lt;script&amp;gt;` remains `'&lt;script&gt;'` and `CP &lt; 1500 &amp; IV &gt; 90%` remains `'CP < 1500 & IV > 90%'`.
  5. Collapses `[\u00a0\r\n\t]+` and repeated spaces to `' '`, then `.trim()`.
- `hasHtmlTag(value)`: Guaranteed **$O(N)$** linear tag/comment detector (precomputing `lastIndexOf('>')`, zero ReDoS backtracking) used recursively across all snapshot collections.
- `sanitizeIsoTimestamp(value)`:
  - Validates strict ISO-8601 format (`YYYY-MM-DDTHH:mm:ss[.sss][Z|±HH[:]MM]`), preserving valid naive local ISO and UTC `Z`/offset strings **verbatim** without timezone conversion.
  - Performs strict calendar round-trip validation via `Date.UTC(year, month - 1, day)` (`getUTCFullYear() === year && getUTCMonth() + 1 === month && getUTCDate() === day`), rejecting impossible calendar dates (`2026-02-30`, `2026-02-29`, `1900-02-29`, `2026-04-31`) while accepting true leap dates (`2024-02-29`, `2000-02-29`).
  - Validates explicit timezone offsets when present: `0 <= offsetHour <= 14`, `0 <= offsetMin <= 59`, and `!(offsetHour === 14 && offsetMin > 0)` (rejects `+25:99`, `+15:00`, `+05:60`).
- `sanitizeEventLink(rawLink)`:
  - Rejects control characters (`0x00..0x1F`, `0x7F`), quotes (`"`, `'`), and `/cdn\.leekduck\.com/i`.
  - Parses via `new URL(trimmed)` in `try/catch`, requiring `protocol === 'http:' || protocol === 'https:'`, non-empty `hostname`, and `hostname.toLowerCase() !== 'cdn.leekduck.com'`. Coerces invalid/unsafe links to `''`.
- `sanitizeEventRecord(rawEvent)`:
  - Drops non-objects or entries missing non-empty `eventID` or `name`.
  - Sanitizes `link` via `sanitizeEventLink`, `start`/`end` via `sanitizeIsoTimestamp` (preserving `null` dates such as `raidhour20261125`).
  - Handles all 6 ScrapedDuck `extraData` subkeys (`generic`, `communityday`, `spotlight`, `raidbattles`, `breakthrough`, and **array-typed `promocodes: string[]`**), normalizing malformed `extraData` (`null`, `[]`, primitives) to `{}` and omitting all `image` fields.
- `sanitizeResearchEntries(rawList)`:
  - Strips `<span>` HTML from `text`, normalizes missing/blank `type` to `'event'`.
  - Deduplicates `rewards[]` within each task by lowercase `name` (preserving first-seen order, OR-merging `canBeShiny`, backfilling missing valid positive CP).
  - Preserves distinct tasks sharing the same `text` across different `type` scopes (e.g., `"Hatch an Egg"` in `'event'` vs `'explore'`, `"Win a raid"` in `'event'` vs `'battle'`).
- `sanitizeRaidEntries(rawList)`:
  - Converts `-1` / non-positive / non-finite CP sentinels to `null`.
  - Flattens `types` and `boostedWeather` to deduplicated lowercase `string[]`.
  - Deduplicates by `${tier}|${name}`, omits `image`.
- `sanitizeEggEntries(rawList)`:
  - Preserves valid `min === max` CP pairs, boolean flags (`isAdventureSync`, `isRegional`, `isGiftExchange`, `canBeShiny`), non-negative integer `rarity`; deduplicates by egg pool key, omits `image`.
- `sanitizeRocketLineups(rawList)`:
  - Preserves `type: ""` for Giovanni, Leaders, and typeless Grunts; sanitizes `firstPokemon`/`secondPokemon`/`thirdPokemon`, omits `image`.
- `buildLiveEventsSnapshot(rawFeeds, { generatedAt, source } = {})`: throws if `rawFeeds.events` is not an array; deduplicates `events` by `eventID`.
- `validateLiveEventsSnapshot(snapshot)`: returns `{ valid, errors }` verifying `schemaVersion === 1`, valid ISO `generatedAt`, attribution `source` containing both `ScrapedDuck` and `LeekDuck.com`, all 5 arrays, `events.length > 0`, unique `eventID`s, strict `sanitizeIsoTimestamp` validity on every non-null `event.start`/`event.end`, strict `sanitizeEventLink` validity on every non-empty `event.link`, recursive linear-time `hasHtmlTag` checks across **all** string values in `events`, `raids`, `research`, `eggs`, and `rocketLineups`, zero duplicate rewards within any research task, and zero `image` keys or `cdn.leekduck.com` URLs anywhere in the payload.
- `fetchLiveEventsFeeds(options)`: fetches `events` (required — throws on failure/non-array) concurrently with 4 companion feeds (graceful degradation to `[]` + `warnings[]` on individual companion failure).
- `runFetchEvents(options)`: fetches, builds, and atomically writes `src/data/live_events_snapshot.json` via `writeJsonAtomically(outputPath, snapshot, validateLiveEventsSnapshot)`.

**Wiring (M1)**:
- `package.json`: `"update:events": "node scripts/fetch_events.js"` under `"scripts"`.
- `.github/workflows/update-data.yml`: add `npm run update:events` step, update PR body bullet, and **add `src/data/live_events_snapshot.json` to `add-paths:`** so automated weekly PRs actually commit refreshed snapshots.

### 3.4 Timezone Parsing & 14-Day Window Partitioning (`upcomingEventsModel.js`, M2)
Live ScrapedDuck feeds mix 3 timestamp formats:
1. **Naive local wall-clock ISO** (`"2026-12-12T14:00:00.000"`, ~79% of events — e.g. Community Day, Spotlight Hour, Raid Hour, GO Tour Global): runs at the same local clock time in every timezone.
2. **Global UTC `Z` / explicit offset ISO** (`"2026-12-01T21:00:00.000Z"`, ~19% of events — e.g. GO Battle League rotations, in-person GO Tour): simultaneous global moment.
3. **`null` timestamps** (e.g. `raidhour20261125` TBA schedule).

**Exact `parseEventTimestamp(isoStr)` Algorithm**:
```js
const ISO_TS_REGEX = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?(Z|[+-]\d{2}:?\d{2})?$/;
```
- If `!isoStr || typeof isoStr !== 'string'` or regex fails → `{ date: null, isUtc: false, dateKey: null }`.
- If group 8 (`Z` or `±HH:MM`) is present:
  - `date = new Date(isoStr)` (validated via `!Number.isNaN(date.getTime())`).
  - `isUtc = true`.
  - `dateKey` = local calendar `YYYY-MM-DD` derived from `date.getFullYear()`, `date.getMonth() + 1`, `date.getDate()`.
- Else (naive local wall-clock):
  - `date = new Date(Number(y), Number(m) - 1, Number(d), Number(H || 0), Number(M || 0), Number(S || 0))`.
  - `isUtc = false`.
  - `dateKey = "${y}-${m}-${d}"`.

**Exact `filterUpcomingEventsWindow(events, { referenceDate = null, now = null, windowDays = 14 } = {})`**:
- `effectiveRefDate`: valid `YYYY-MM-DD` `referenceDate` or `getTodayPlainDateString()`.
- `windowStart`: local `00:00:00.000` of `effectiveRefDate`.
- `windowEnd`: local `23:59:59.999` of `effectiveRefDate + windowDays`.
- `effectiveNow`: if `now instanceof Date`, use `now`; else if `effectiveRefDate === getTodayPlainDateString()`, use `new Date()`; else use local `12:00:00` of `effectiveRefDate` (so deterministic date overrides in Events Hub Options work reliably).
- Mutually exclusive bucket classification (each included event is decorated into a `WindowedEvent = { ...NormalizedEvent, status: 'active' | 'upcoming' | 'unscheduled', countdownLabel: string }` because `status` and `countdownLabel` are relative to `effectiveNow` and NEVER persisted inside `NormalizedEvent`):
  1. `!ev.startDateKey || !ev.endDateKey` → **`unscheduled`** (`status: 'unscheduled'`, `countdownLabel: 'Schedule TBA'`).
  2. `endDate < windowStart || startDate > windowEnd` → **excluded** (past or beyond 14-day horizon).
  3. `ev.isSeasonLong` (`ev.eventType === 'season' || ev.eventType === 'go-pass' || (ev.durationDays !== null && ev.durationDays > 21)`) → **`seasonLong`** (decorated with `status: 'active' | 'upcoming'`, `countdownLabel`).
  4. Active now (`startDate <= effectiveNow && endDate >= effectiveNow`) → **`activeNow`** (decorated with `status: 'active'`, `countdownLabel`, sorted by `endDate` ascending — ending soonest first!).
  5. Starts within window (`startDate > effectiveNow && startDate <= windowEnd`) → **`upcoming14d`** (decorated with `status: 'upcoming'`, `countdownLabel`, sorted by `startDate` ascending — starting soonest first!).
- Returns `{ activeNow: WindowedEvent[], upcoming14d: WindowedEvent[], seasonLong: WindowedEvent[], unscheduled: WindowedEvent[], windowStart: effectiveRefDate, windowEnd: endDateKey }`.

---

## 4. Species Resolution, Family Expansion & Live Meta Enrichment

### 4.1 `resolveEventSpeciesName(rawName, nameMap)` (`upcomingEventsModel.js`)
Existing `metaCacheModel.resolveDexId()` strips `"super"` but does **not** strip `"Mega"`, `"Super Mega"`, `"Primal"`, `"Shadow"`, `"Dynamax"`, `"Gigantamax"`, `"Shiny"`, costume prefixes (`"Sun Crown"`, `"Flower Crown"`), `"wearing ..."` suffixes, or parentheticals (`"Tornadus (Incarnate)"`, `"Basculin (White Striped)"`, `"Indeedee (Female)"`, `"Deoxys (Normal, Defense, Attack, and Speed Formes)"`). Furthermore, naive `startsWith` matching can mis-resolve `"Porygon2 wearing a scarf"` to `#137 Porygon` instead of `#233 Porygon2`.

**Deterministic 6-Step Resolution Pipeline**:
1. Normalize Unicode accents/punctuation (`NFD` strip diacritics: `Flabébé` → `flabebe`, `Farfetch'd` → `farfetchd`, `Mime Jr.`/`Mime Jr` → `mimejr`, `Mr. Mime` → `mrmime`, `♂`/`♀`).
2. Extract & record variant tags BEFORE stripping (variant keywords may appear as leading prefixes **or** post-species suffixes in event titles, e.g., `"Clefable Super Mega Raid Day"` as well as `"Super Mega Clefable"`):
   - `isSuperMega` (unanchored `/\bsuper\s+mega\b/i`)
   - `isMega` (`/\bmega\b/i` excluding species names `Meganium` / `Yanmega`)
   - `isPrimal`, `isShadow`, `isDynamax`, `isGigantamax`, `isShiny`
   - `regionalForm`: `'alola' | 'galar' | 'hisui' | 'paldea' | null` (matching `Alolan`, `Galarian`, `Hisuian`, `Paldean`)
   - `costumeLabel`: extracted from `wearing ...`, `in a ...`, `with ...`, or costume prefix (`Sun Crown`, `Moon Crown`, `Party Hat`, `Flower Crown`, `Holiday`, `Detective`, `Explorer`, `Festive`, `Costumed`, `Spooky Festival`, `Halloween Mischief`, `Visor`, `Scarf`)
   - `formLabel`: extracted from parenthetical `(...)` (e.g., `Incarnate`, `Therian`, `White Striped`, `Female`, `Origin`, `Altered`, `Crowned Sword`)
3. Strip extracted variant prefixes/suffixes, `wearing/in a/with ...` suffixes, parentheticals `(...)`, and trailing numeric pattern tags (`Spinda 4` → `Spinda`, without stripping genuine digits inside `Porygon2` or `Porygon-Z`).
4. Try exact normalized key lookup in `nameMap` (`buildNameToIdMap(pokedex)`).
5. Fall back to `resolveDexId(cleanedSlug, cleanedName, nameMap)`.
6. **Title Extraction (`extractSpeciesFromTitle(title, pokedex)`)** for events lacking `extraData` pools (e.g., `"Deoxys (...) Raid Hour"`, `"Clefable Super Mega Raid Day"`, `"Gigantamax Snorlax Max Battle Day"`):
   - Longest-name-first word-boundary matching against `pokedex.json` names (recording any unanchored title variant tags such as `Super Mega`, `Mega`, `Shadow`, `Dynamax`, `Gigantamax`).
   - Require `name.length >= 4` OR membership in explicit 3-letter Pokédex whitelist (`Mew`, `Muk`) so common English words (`"Max"`, `"Event"`, `"Raid"`, `"Day"`, `"Go"`, `"Pass"`, `"Star"`) NEVER trigger false positives.

### 4.2 Family Expansion & Decoupled Live Meta Enrichment
- For each resolved `dexId`, derive `familyIds = getFamilyIdsByDexId(dexId)`, `preEvoIds` (subset of `familyIds` where `canSpeciesEvolve(id)` is `true`), `types`, `pokemonClass` (`getPokedexEntryById(dexId)`), and `spriteUrl = getPixelSpriteUrl(dexId)`.
- **Decoupled Live Meta Enrichment (Resolving Traps T4 & T5)**:
  - `src/App.jsx` is NOT edited and does not pass `metaSnapshot` to `EventsHubView`.
  - Storing pre-computed meta badges inside `localStorage` (`pogo_upcoming_events_v1`) would go stale when the user clicks **Sync Live** in the `⚔️ Meta` tab.
  - Therefore, `upcomingEventsModel.js` exports pure `enrichEventWithMeta(normalizedEvent, metaSnapshot, metaCache)` (and optionally applies it inside `normalizeUpcomingEventsPayload` when passed).
  - `useUpcomingEventsController.js` subscribes directly to **both** `upcomingEventsStore` and `metaCacheStore` via `useSyncExternalStore`, computes `metaSnapshot = getActiveMetaSnapshot(metaCache)` in `useMemo`, and enriches displayed events reactively with badges (`GL Top 100`, `UL Top 100`, `ML Top 100`, `PvE Top`, `Max Atk`, `Max Tank`, `Max Heal`).

### 4.3 Canonical `NormalizedEvent`, Companion Feed Enrichment & Bonus/Move Derivation

#### Deterministic Derivation Rules (Bonuses & Exclusive Moves)
Because ScrapedDuck `events.min.json` emits flat `{ text }` bonus entries and omits exclusive move metadata, `normalizeUpcomingEventsPayload` applies deterministic pure rules:
- **`bonuses[].tier`**:
  - Default `'free'`.
  - Set `'paid'` when the bonus text matches `/\b(ticket|deluxe|paid|go pass deluxe|add-on)\b/i` OR when sourced from a paid/ticketed research section.
- **`bonuses[].category`** (first matching rule, defaulting to `'general'`):
  1. `'rocket'`: `/\b(rocket|frustration|shadow|balloon|mysterious component)\b/i`
  2. `'max'`: `/\b(max particle|power spot|dynamax|gigantamax|max battle)\b/i`
  3. `'trade'`: `/\b(trade|trading|lucky friend|special trade)\b/i`
  4. `'hatch'`: `/\b(hatch|egg|incubator)\b/i`
  5. `'raid'`: `/\b(raid|raid pass|premier ball)\b/i`
  6. `'shiny'`: `/\b(shiny)\b/i`
  7. `'catch'`: `/\b(catch|catching|xp|stardust|candy|lure|incense|spawn)\b/i`
  8. `'exploration'`: `/\b(buddy|pok[eé]stop|gift|walk|distance|route|snapshot|photobomb|showcase)\b/i`
  9. `'general'`: fallback when no rule above matches.
- **`specialMoves[]`**:
  - For `eventType === 'community-day'`, cross-match `COMMUNITY_DAY_EVENTS` (`src/models/communityDayModel.js`) by `(dexId, year)` or overlapping `familyIds` to populate `{ speciesName, dexId, moveName, windowNote }` (deriving `windowNote` from matching `bonusDisclaimers` when present, else `'Evolve during event hours or up to 5 hours after'`).
  - Gracefully fall back to `[]` when ScrapedDuck omits move details and no local `COMMUNITY_DAY_EVENTS` entry matches.

#### Companion Feeds Persistence & Active Event Enrichment (`raids`, `research`, `eggs`, `rocketLineups`)
All 4 companion feeds are normalized (stripping any `image` fields and flattening `{ name, image }` type/weather objects), persisted inside `UpcomingEventsCache.companionFeeds`, and joined onto matching active events inside `normalizeUpcomingEventsPayload`:
1. **`raids` → `raid-battles` / `raid-day` / `raid-hour`**: Match bosses by normalized name/Dex ID against `companionFeeds.raids` to attach raid tier, `types`, `boostedWeather`, and normal/weather-boosted `combatPower` ranges onto `normalizedEvent.raidDetails` (and populate boss entries if `extraData.raidbattles.bosses` is empty).
2. **`research` → Active Field Research Events**: For active events with `hasFieldResearch: true` (or `eventType === 'research-day'` / `'research'`), attach `companionFeeds.research` tasks where `type === 'event'` onto `normalizedEvent.eventResearchTasks`.
3. **`rocketLineups` → Active `team-go-rocket` Events**: Attach `companionFeeds.rocketLineups` (Giovanni, Leaders, Grunts & encounter slots) onto `normalizedEvent.rocketLineups`.
4. **`eggs` → Active Hatch/Egg Events & Panel Drawer**: For active `hatch-day` or egg-focused events, attach `companionFeeds.eggs` entries onto `normalizedEvent.eggPool` (keeping any egg-derived Pokémon tagged `sourceBucket: 'eggs'` so they NEVER enter wild-spawn `safe-cleanup`!). All 4 active companion collections remain inspectable in `UpcomingEventsPanel.jsx`'s collapsible **Active Rotation Companion Drawer** (§8.2).

```js
// UpcomingEventsCache (persisted in upcomingEventsStore under pogo_upcoming_events_v1, schemaVersion: 1)
{
  schemaVersion: 1,
  syncedAt: string,             // ISO-8601 UTC
  source: string,               // 'ScrapedDuck / LeekDuck.com'
  isLiveSynced: boolean,
  events: NormalizedEvent[],    // sorted by startDate asc (nulls last)
  companionFeeds: {
    raids: SanitizedRaidEntry[],
    research: SanitizedResearchEntry[],
    eggs: SanitizedEggEntry[],
    rocketLineups: SanitizedRocketLineup[],
    raidsCount: number,
    researchCount: number,
    eggsCount: number,
    rocketCount: number,
  },
}

// NormalizedEvent
{
  id: string,
  name: string,
  eventType: string,
  heading: string,
  link: string,
  startRaw: string | null,
  endRaw: string | null,
  startDateKey: string | null,
  endDateKey: string | null,
  isUtcSchedule: boolean,
  durationDays: number | null,
  year: number | null,
  isSeasonLong: boolean,
  featuredPokemon: Array<{
    name: string,
    dexId: number,
    familyIds: number[],
    preEvoIds: number[],
    types: string[],
    pokemonClass: string,
    spriteUrl: string,          // getPixelSpriteUrl(dexId) — NEVER cdn.leekduck.com
    canBeShiny: boolean,
    sourceBucket: 'spawns' | 'raids' | 'max' | 'research' | 'eggs' | 'spotlight' | 'breakthrough' | 'title',
    variantTags: string[],
    metaBadges: string[],
  }>,
  dexIds: number[],
  familyIds: number[],
  preEvoIds: number[],
  featuredTypes: string[],
  bonuses: Array<{ text: string, tier: 'free' | 'paid', category: 'catch' | 'hatch' | 'trade' | 'raid' | 'max' | 'rocket' | 'exploration' | 'shiny' | 'general' }>,
  bonusDisclaimers: string[],
  specialMoves: Array<{ speciesName: string, dexId: number | null, moveName: string, windowNote: string }>,
  promoCodes: string[],
  raidDetails: SanitizedRaidEntry[],
  eventResearchTasks: SanitizedResearchEntry[],
  eggPool: SanitizedEggEntry[],
  rocketLineups: SanitizedRocketLineup[],
  hasSpawns: boolean,
  hasFieldResearch: boolean,
  hasBackgroundLikely: boolean,
  isInPerson: boolean,
  inPersonCity: string | null,
  metaSummary: {
    hasPvpGl: boolean,
    hasPvpUl: boolean,
    hasPvpMl: boolean,
    hasPveTop: boolean,
    hasMaxMeta: boolean,
    highlightBadges: string[],
  },
}
```

---

## 5. Community Event Tag & Pokémon Nickname Generator (`eventTagGenerator.js`, M2)

### 5.1 Three Selectable Tag Presets Across 17+ Event Types
All examples below assume a 2-digit event year `YY` derived dynamically via the deterministic fallback chain:
1. `normalizedEvent.year` (if a valid 4-digit integer)
2. First 4-digit year matching `/(20\d{2})/` parsed from `normalizedEvent.id` or `normalizedEvent.name` (handles TBA events with `start: null`, e.g., `raidhour20261125` → `2026` → `26`)
3. Year of `referenceDate` (when provided)
4. `new Date().getFullYear()`

*(Never emits `null`, `undefined`, or `NaN`; never hardcodes year lists.)*

| # | Event Type / Pattern | `community` (Community Short) | `compact` (Compact Safe — 0 warnings) | `namespace` (PokéSearch `EV-` — 0 warnings, zero cross-event prefix overlap) | Budget Action |
| --- | --- | --- | --- | --- | --- |
| 1 | `community-day` (regular) | `CDay 26` *(alt sub-tag: `CD 26`)* | `CDay-26` | `EV-CD26` | `create` |
| 2 | `community-day` (Classic) | `CDC 26` | `CDC-26` | `EV-CDC26` | `create` |
| 3 | `community-day` (December Recap) | `DecCD 26` | `DecCD-26` | `EV-DecCD26` | `create` |
| 4 | `pokemon-go-fest` (Global) | `GoFest 26` | `GoFest-26` | `EV-GF26G` | `create` |
| 5 | `pokemon-go-fest` (In-Person w/ City) | `GoFest NYC` *(3-letter city)* | `GoFest-NYC26` | `EV-GF26NYC` | `create` |
| 6 | `pokemon-go-tour` (Global / City) | `GoTour 27` / `Tour LA` | `GoTour-27` / `Tour-LA27` | `EV-GT27G` / `EV-GT27LA` | `create` |
| 7 | `go-wild-area` | `WildArea 26` | `WildArea-26` | `EV-WA26` | `create` |
| 8 | `city-safari` / `safari-zone` | `Safari 26` | `Safari-26` | `EV-Saf26` | `create` |
| 9 | `raid-day` (standard) | `RaidDay 26` | `RaidDay-26` | `EV-RD26` | `reuse` |
| 10 | `raid-day` (Super Mega) | `SMega 26` | `SMega-26` | `EV-SMega26` | `reuse` |
| 11 | `raid-hour` | `RaidHr 26` | `RaidHr-26` | `EV-RH26` | `reuse` |
| 12 | `raid-battles` | `RB 26` *(avoids `raid` keyword)* | `RB-26` | `EV-RB26` | `reuse` |
| 13 | `pokemon-spotlight-hour` | `SpotHr 26` | `SpotHr-26` | `EV-Spot26` | `reuse` |
| 14 | `max-battles` (Dynamax / G-Max) | `GMax 26` / `MaxBat 26` | `GMax-26` / `MaxBat-26` | `EV-GMax26` / `EV-Max26` | `reuse` |
| 15 | `max-mondays` | `MaxMon 26` | `MaxMon-26` | `EV-MaxM26` | `reuse` |
| 16 | `research-day` / `research` / `timed-research` / `research-breakthrough` | `ResDay 26` | `ResDay-26` | `EV-Res26` | `reuse` |
| 17 | `hatch-day` | `HatchDay 26` | `HatchDay-26` | `EV-Hatch26` | `reuse` |
| 18 | `team-go-rocket` | `TGR 26` *(avoids `rocket`/`shadow`)* | `TGR-26` | `EV-TGR26` | `reuse` |
| 19 | `go-battle-league` | `GBW 26` *(avoids `gbl`)* | `GBW-26` | `EV-GBW26` | `reuse` |
| 20 | `pokestop-showcase` | `Show 26` *(avoids `xxl`)* | `Show-26` | `EV-Show26` | `reuse` |
| 21 | `go-pass` / `season` / `choose-your-path` | `Season 26` / `GoPass 26` | `Season-26` / `GoPass-26` | `EV-Szn26` / `EV-Pass26` | `reuse` |
| 22 | Generic `event` (e.g., `Lush Jungle`, `Festival of Lights`) | 2-word PascalCase/acronym + `YY` (e.g. `LushJng 26`) | `LushJng-26` | `EV-LJ26` | `reuse` |

### 5.2 Reserved-Keyword Disambiguation & `lintTagName()` Contract (Trap T1)
Every candidate runs through `lintTagName(candidate, existingEnabledNames)` from `src/models/tags/tagLinter.js`:
- **Hard Invariant (ALL 3 presets + ALL `subTags`)**: `lint.valid === true` AND `lint.errors.length === 0`.
  - Never emit forbidden operators (`&|,;:!@#<>=+`), exact `NATIVE_POGO_KEYWORDS` (`shadow`, `shiny`, `lucky`, `raid`, `mega`, `hatched`, `traded`, `costume`, `background`, `evolve`, `legendary`, `mythical`, `ultrabeast`, `dynamax`, `gigantamax`, `rocket`, etc.), numeric-prefixed operator collisions (`Mega26`, `Age26`, `Year26`, `Count26`, and `maxmove\d`/`maxguard\d`/`maxspirit\d` per `tagLinter.js:97`; avoiding bare `Max26` remains best practice for visual clarity), or pure Dex-number strings (`2026`).
  - Always auto-disambiguate collisions (`TGR`, `GBW`, `ResDay`, `RB`, `Show`, `GMax`, `SMega`).
- **Warning & Cross-Event Prefix-Overlap Contract**:
  - **`compact`** (`CDay-26`, `GoFest-26`) and **`namespace`** (`EV-CD26`, `EV-GF26G`): MUST have **0** `INTERNAL_WHITESPACE` warnings, **0** `SHORTCUT_PREFIX_COLLISION` warnings (never emit bare `MegaClef` or `Dynamax...` without safe prefix like `SMega-` / `EV-`), **0** `PREFIX_OVERLAP` warnings against the 31 default PokéSearch tags (NEVER emit `EV-Global26`, `EV-InPerson26`, `PVP-GL26`, etc.), AND **0** cross-event `EV-*` prefix overlaps across Table 5.1 (using `EV-CD26` vs `EV-DecCD26`, `EV-GF26G` vs `EV-GF26NYC`, `EV-GT27G` vs `EV-GT27LA`).
  - **`community`** (`CDay 26`, `GoFest 26`): intentionally mirrors community space-separated naming from `ORIGINAL_REQUEST.md`. `lintTagName` returns `{ valid: true, errors: [], warnings: [{ code: 'INTERNAL_WHITESPACE', ... }] }`. The UI displays this as an informative amber tip (`"Works with #CDay 26; switch to Compact Safe for 0 lint warnings"`), never as a blocking error.
  - **`subTags` Linting Peer Scope**: `subTags` (e.g., `CD26-Evo`, `GF26-Trade`) are linted against the user's enabled `tagMap` (`existingEnabledNames`), NOT against the event's own `primary` tag, since trainers typically choose either the primary event tag OR a focused action sub-tag.

### 5.3 ≤12-Character Pokémon Nicknames, Sub-Tags & 100-Tag Budget
- **`pokemonNicknames`** (up to 6 featured Pokémon): Pokémon GO enforces a hard **12-character nickname ceiling**.
  - Format: `<shortPrefix> <truncatedSpecies>` or `<shortPrefix><truncatedSpecies>` where `nickname.length <= 12` (e.g., `CD26 Vulpix` = 11 chars, `GF26 Clef` = 9 chars, `RD26 Deoxys` = 11 chars).
  - Never leave trailing whitespace or cut surrogate pairs; always verify `nickname.length <= 12`.
- **`subTags`**: 2–4 actionable variants (e.g., `CD 26` alternate community short, species-specific `CD26-<ShortMon>` or `EV-CD26-<Mon>`, action tag `CD26-Evo` / `GF26-Trade`), each passing `lintTagName(candidate, existingEnabledNames)` with `errors.length === 0`.
- **`budgetAdvice`**: `{ action: 'create' | 'reuse', headline, detail }` reminding trainers of Pokémon GO's 100-tag hard cap (create dedicated tags for annual flagships & Community Days; reuse PokéSearch's permanent `EV-*` / `OP-*` / `TR-*` taxonomy for weekly recurring hours).

### 5.4 Verified 31-Tag Taxonomy Recommendation Mapping (Trap T2)
`recommendedTaxonomyTags` MUST map strictly to verified IDs in `src/models/tags/tagDefinitions.js`, filter out tags disabled in the user's live `tagMap` (`mergedTagMap[tagId]?.enabled === true`), and **read `color` dynamically via `TAG_DEFINITION_BY_ID[tagId].color`** (NEVER hardcode namespace colors or color literals):

| Event Signal / Trigger | Verified `tagId` | Default Name | Canonical `tagDefinitions.js` Color |
| --- | --- | --- | --- |
| In-person city event (GO Fest / GO Tour / City Safari) | `ev_inperson`, `ev_locbg` | `EV-InPerson`, `EV-LocBG` | `purple`, `purple` |
| Global event with likely Special/Event Background | `ev_global`, `ev_shbg` | `EV-Global`, `EV-ShBG` | `blue`, `yellow` |
| Community Day / Exclusive evolution move | `op_evocd` | `OP-EvoCD` | `orange` |
| 2× Transfer Candy bonus / Raid-Max surplus | `op_2xxfer` | `OP-2xXfer` | `black` |
| 2× Evolve XP bonus | `op_evoxp` | `OP-EvoXP` | `orange` |
| Team GO Rocket / Frustration TM event | `op_tmfrust` | `OP-TMFrust` | `red` |
| PokéStop Showcase / XXL focus | `op_xxl` | `OP-XXL` | `blue` |
| Mega / Super Mega / Primal event | `pve_megawip`, `op_mega` | `PVE-MegaWIP`, `OP-Mega` | `blue`, `blue` |
| Featured species in PvP GL / UL / ML Top 100 | `pvp_gl`, `pvp_ul`, `pvp_ml` | `PVP-GL`, `PVP-UL`, `PVP-ML` | `blue`, `yellow`, `purple` |
| Featured species in PvE Top 30 / Type Top 10 | `pve_raid` | `PVE-Raid` | `red` |
| Max Battle / Dynamax / Gigantamax event | `max_atk`, `max_tank`, `max_heal`, `max_wip` | `MAX-Atk`, `MAX-Tank`, `MAX-Heal`, `MAX-WIP` | `pink`, `green`, `green`, `pink` |
| Extra Special Trades / Lucky / Mirror Trade bonus | `tr_spec`, `tr_mirror` | `TR-Spec`, `TR-Mirror` | `green`, `green` |
| Shiny / Costume / Trophy collector event | `keep_trophy` | `KEEP-Trophy` | `yellow` |

*(Zero invented IDs: `OP-Xfer2x`, `OP-Rocket`, and `OP-Showcase` do NOT exist in `tagDefinitions.js` and MUST NEVER appear in code or docs.)*

---

## 6. Context-Aware, Transfer-Safe Event Search Strings (`eventSearchBuilder.js`, M2)

### 6.1 Mandatory PoGO Search Safety Invariants (`AGENTS.md §5`)
Every recipe returned by `buildUpcomingEventSearchStrings(normalizedEvent, options)` is verified via `validateSearchString(query, { isTrashContext: isTrash })` and MUST satisfy:
- `validation.valid === true`
- `validation.errors.length === 0`
- `validation.warnings.length === 0`
- `query.length < 4000`
- **No `!@special` on evolution queries**: Shadow Frustration and Purified Return match `@special`; adding `!@special` hides Shadow pre-evos ready for Community Day moves.
- **No `!mega...`**: Hides all non-Mega species in Pokémon GO. Use positive `mega1-3&<featuredTypes>`.
- **No `+#tag`**: Pokémon GO does not support `+` family prefixing on `#tag`. Emit `#<tagname>` only.
- **No empty-species fallback to `1-9`**: If `familyIds.length === 0`, omit species-scoped recipes cleanly.
- **De Morgan IV shields & positive `@3mov`**: Never emit `!0-1attack` or `!@3mov` in cleanup queries; route all `isTrash: true` recipes strictly through `buildSafeTrashQuery(...)`.

### 6.2 Lifecycle `age` Scoping Rule (Trap T9)
`eventAgeUtils.calculateAgeSearchString()` returns `age0` for future events. Attaching `age0` to pre-event box prep would hide existing Pokémon in storage!
- **Box-Wide Pre-Event Prep** (`exclusive-move-evolve`, `mega-type-boost`, `bonus-helpers`, `event-tag-lookup`, `featured-box-check`): **NEVER** attach an `age` token.
- **Event-Window Catch & Cleanup** (`event-catches`, `shiny-bg-grails`, `hundo-high-iv`, `pvp-iv-check`, `safe-cleanup`):
  - When `status === 'active'`: compute `ageToken` from `calculateAgeSearchString(ev.startDateKey, ev.endDateKey, referenceDate, { bufferMode })`.
  - When `status === 'upcoming'`: compute deterministic preview token `age0` (1-day event) or `age0-${Math.min(ev.durationDays, 14)}` (multi-day event), clearly badging the subtitle `"During/after event"` so trainers can pre-save or preview without invalid/inverted ranges.
  - When `status === 'unscheduled'`: omit `age` token (box-wide).

### 6.3 Cleanup `rareSpecies` & Boss-Only Protection Policy (Trap T3)
In `src/data/speciesConstants.js`, scarce/pseudo-legendary Community Day spawns (e.g., Pawniard `#624`, Jangmo-o `#782`, Dreepy `#885`, Frigibax `#996`, Flabébé `#669`) live in `SCARCE_RARE_SPECIES_IDS`. Passing `extraExclusions: [familyRange]` with default `safetyShields.rareSpecies: true` produces `624-625,983&!624-625&...&!983` → **0 matches**! Conversely, disabling `!legendary`/`!shadow`/`!maxmove1-` on Raid/Shadow/Max boss events would risk mass-transferring bosses.

**Deterministic Resolution**:
1. Compute `standardFeaturedFamilyIds`: `familyIds` of featured Pokémon where:
   - `pokemonClass === 'standard'` AND NOT a boss-only Shadow/Max/Raid-only tier,
   - **STRICTLY wild-spawn buckets only**: `sourceBucket === 'spawns' || sourceBucket === 'spotlight'`, OR (`sourceBucket === 'title'` ONLY when `eventType === 'community-day' || eventType === 'pokemon-spotlight-hour'`) — **NEVER** `'eggs'`, `'research'`, `'raids'`, `'max'`, or `'breakthrough'` (protecting scarce hatch/research exclusives like Larvesta, Salandit, Dreepy, Tinkatink from mass-transfer!),
   - Excluding `GLOBAL_REGIONAL_ROTOM_UNOWN_IDS` unless explicitly a global Community Day spawn (`eventType === 'community-day' && !ev.isInPerson`).
2. **Standard Spawn Event (`standardFeaturedFamilyIds.length > 0`)**:
   - Emit `safe-cleanup` (`isTrash: true`, `actionMode: 'select-all'`) via:
     ```js
     buildSafeTrashQuery({
       ageScope,
       starScope: '0*,1*,2*',
       includeIvShields: true,
       extraExclusions: [compressIds(standardFeaturedFamilyIds)],
       safetyShields: { untagged: untaggedOnly, rareSpecies: false },
     })
     ```
   - Because the positive `standardFeaturedFamilyIds` AND-clause already restricts matches strictly to the featured wild standard species, setting `rareSpecies: false` eliminates the self-contradiction on pseudo-legendary CDs while keeping ALL 22 other shields (`!favorite`, `!shiny`, `!background`, `!costume`, `!legendary`, `!mythical`, `!ultrabeast`, `!shadow`, `!maxmove1-`, `!xxl`, `!xxs`, `!@special`, `!lucky`, `!eggsonly`, `!distance100-`, `!fusion`, `!adventureeffect`, `!buddy1-`, `!candyxl`, `@3mov`, PvP IV & Nundo De Morgan) locked ON.
3. **Boss-Only Event (Raid Hour, Raid Day, Shadow Raids, Max Battle Day — `standardFeaturedFamilyIds.length === 0`)**:
   - **OMIT** `isTrash: true` mass-transfer entirely!
   - Emit a non-destructive `actionMode: 'review'`, `isTrash: false` **2× Transfer Queue Prep** recipe:
     `<ageScope?>&<!#?>&<familyRanges>&0*,1*,2*&!favorite&!shiny&!background&!lucky&@3mov&!@special&!adventureeffect&!fusion&!buddy1-&!candyxl&!xxl&!distance100-`
     with bare `tagSuggestion: (mergedTagMap.op_2xxfer?.enabled && mergedTagMap.op_2xxfer?.name) ? mergedTagMap.op_2xxfer.name : 'OP-2xXfer'` so invested, Adventure Effect, Fusion, Buddy, XL, XXL, and 100km+ Distance bosses stay protected while expendable 0★–2★ bosses are manually reviewed and queued for 2× Transfer Candy Spotlight Hours.
   - **Critical `SearchRecipeCard` Contract**: `SearchRecipeCard` (`src/views/shared/SearchRecipeCard.jsx`) prepends `#` itself when rendering `#{tagSuggestion}`. Therefore `tagSuggestion` MUST ALWAYS be a **bare tag display name** (e.g. `'OP-2xXfer'`), NEVER a `#`-prefixed hash string from `getTagHash()` (which would render `##op-2xxfer`)!

### 6.4 Complete Recipe Matrix & `EventSearchRecipe` Return Shape
Each item returned by `buildUpcomingEventSearchStrings(...)` conforms to:
```js
// EventSearchRecipe
{
  id: string,
  category: 'featured' | 'grails' | 'iv' | 'evolve' | 'mega' | 'bonus' | 'tag' | 'cleanup',
  title: string,
  subtitle: string,
  badge: string,
  accent?: string,          // optional UI badge accent key (e.g. 'emerald', 'amber', 'rose', 'indigo')
  tagSuggestion?: string,   // optional BARE tag display name (NEVER '#'-prefixed; SearchRecipeCard prepends '#')
  query: string,
  actionMode: 'select-all' | 'review',
  isTrash: boolean,
  speciesIds: number[],
  validation: { valid: boolean, errors: string[], warnings: string[] },
}
```

| Recipe `id` | `category` | `actionMode` | `isTrash` | Condition | Query Pattern |
| --- | --- | --- | --- | --- | --- |
| `featured-species` | `'featured'` | `'review'` | `false` | `familyIds.length > 0` | `<age?>&<!#?>&<familyRanges>` |
| `shiny-bg-grails` | `'grails'` | `'select-all'` | `false` | `familyIds.length > 0` or active | `<age?>&<!#?>&<familyRanges?>&shiny,background,4*` |
| `hundo-high-iv` | `'iv'` | `'review'` | `false` | `familyIds.length > 0` | `<age?>&<!#?>&<familyRanges>&3*,4*` |
| `pvp-iv-check` | `'iv'` | `'review'` | `false` | `familyIds.length > 0 && (hasPvpGl \|\| hasPvpUl \|\| standardSpawn)` | `<age?>&<!#?>&<familyRanges>&0-1attack&3-4defense&3-4hp&cp-2500` |
| `exclusive-move-evolve` | `'evolve'` | `'review'` | `false` | `preEvoIds.length > 0 && (community-day \|\| specialMoves.length > 0)` | `<preEvoRanges>&evolve` *(no `!@special`, no `age`)* |
| `mega-type-boost` | `'mega'` | `'review'` | `false` | `featuredTypes.length > 0` | `mega1-3&<featuredTypes>` *(no `!mega...`, no `age`)* |
| `bonus-2x-xfer` | `'bonus'` | `'review'` | `false` | bonus mentions transfer candy **AND** `op_2xxfer` enabled | `${getTagHash('op_2xxfer', mergedTagMap)}&!favorite` *(omit recipe if `op_2xxfer` disabled — no unguarded fallback)* |
| `bonus-2x-evolve` | `'bonus'` | `'review'` | `false` | bonus mentions evolve XP | `evolve&tradeevolve,${compressIds(CANDY_12_FODDER_IDS)}` |
| `bonus-rocket-tm` | `'bonus'` | `'review'` | `false` | Rocket / Frustration event | `shadow&@frustration` |
| `bonus-showcase-xxl` | `'bonus'` | `'review'` | `false` | Showcase / XXL event | `<familyRanges?>&xxl` |
| `bonus-trades` | `'bonus'` | `'review'` | `false` | Special/Mirror trade bonus **AND** ≥1 of `tr_spec`/`tr_mirror`/`tr_dist` enabled | `${joinOr(enabledTradeHashes)}&!traded&!shadow&!fusion` *(comma-joined via `joinOr(...)`; untradeable guards per `AGENTS.md §5`; omit recipe if none of `tr_spec`/`tr_mirror`/`tr_dist` are enabled)* |
| `event-tag-lookup` | `'tag'` | `'review'` | `false` | valid `primaryTag` | `#<primaryTag.toLowerCase()>` *(never `+#tag`)* |
| `safe-cleanup` | `'cleanup'` | `'select-all'` | `true` | `standardFeaturedFamilyIds.length > 0` | `buildSafeTrashQuery(...)` *(0 errors, 0 warnings)* |
| `boss-2x-xfer-prep` | `'cleanup'` | `'review'` | `false` | `familyIds.length > 0 && standardFeaturedFamilyIds.length === 0` | `<age?>&<!#?>&<familyRanges>&0*,1*,2*&!favorite&!shiny&!background&!lucky&@3mov&!@special&!adventureeffect&!fusion&!buddy1-&!candyxl&!xxl&!distance100-` *(bare `tagSuggestion`)* |

---

## 7. Sync FSM, Persistent Store & Zero-`useEffect` Controller

### 7.1 `upcomingEventsSyncMachine.js` (M2)
```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> syncing : START_SYNC
  synced --> syncing : START_SYNC
  offline --> syncing : START_SYNC
  error --> syncing : START_SYNC
  syncing --> syncing : START_SYNC (no-op guard)
  idle --> offline : SYNC_OFFLINE
  syncing --> offline : SYNC_OFFLINE
  syncing --> synced : SYNC_SUCCESS (updates lastSyncedAt)
  syncing --> error : SYNC_ERROR (preserves lastSyncedAt)
  synced --> idle : DISMISS_MESSAGE
  offline --> idle : DISMISS_MESSAGE
  error --> idle : DISMISS_MESSAGE
```

- `INITIAL_UPCOMING_SYNC_STATE = Object.freeze({ status: 'idle', message: null, lastSyncedAt: null })`
- `upcomingEventsSyncReducer(state, event)`: pure reducer preserving `lastSyncedAt` across `SYNC_OFFLINE`, `SYNC_ERROR`, and `DISMISS_MESSAGE`; ignores duplicate `START_SYNC` while `status === 'syncing'`; keeps `status: 'syncing'` if `DISMISS_MESSAGE` arrives mid-flight.

### 7.2 `upcomingEventsStore` Persistent Store Contract (Trap T10)
Created via `createPersistentStore` (`src/models/storage/createPersistentStore.js`):
- `key: 'pogo_upcoming_events_v1'`
- `schemaVersion: 1`
- `getDefaultValue: () => BUNDLED_UPCOMING_EVENTS_CACHE` (deep-frozen once at module load for strict React 19 `useSyncExternalStore` referential stability!)
- `deserialize: (rawJsonString) => hydrateStoredUpcomingEvents(rawJsonString)` — note that `createPersistentStore` ALWAYS passes a **JSON string** to `deserialize` even when `schemaVersion !== null` (unwrapping `{ __v, data }` and re-stringifying `data`). `hydrateStoredUpcomingEvents` parses safely, validates `schemaVersion === 1`, `Array.isArray(events)`, and event record integrity, falling back to `BUNDLED_UPCOMING_EVENTS_CACHE` on any corruption without throwing.
- Exports `commitSyncedUpcomingEvents(payload)` and `resetUpcomingEventsToBundled()`.

### 7.3 Live Network Service (`src/services/upcomingEventsService.js`, M3)
- `fetchLiveUpcomingEvents({ fetchImpl = fetch, timeoutMs = 10000, signal = null, pokedex, metaSnapshot = null, metaCache = null } = {})`:
  - Uses internal `AbortController` + `setTimeout(timeoutMs)` + external `signal` listener with guaranteed `finally` cleanup.
  - Passes `cache: 'no-cache'`.
  - Fetches `SCRAPEDUCK_ENDPOINTS.events` (required; throws descriptive `Error` on HTTP error, timeout, abort, or non-array JSON) concurrently with the 4 companion feeds (`raids`, `research`, `eggs`, `rocketLineups`) wrapped in `.catch(() => [])`.
  - Returns normalized `UpcomingEventsCache` via `normalizeUpcomingEventsPayload(..., { isLiveSynced: true })` without mutating any store.

### 7.4 Isolated Zero-`useEffect` Controller (`useUpcomingEventsController.js`, M4)
- Subscribes to `upcomingEventsStore` AND `metaCacheStore` via `useSyncExternalStore`.
- Uses `useReducer(upcomingEventsSyncReducer, INITIAL_UPCOMING_SYNC_STATE)`.
- Uses React 19 ref cleanup callback (`panelRef`) to abort any in-flight `AbortController` on unmount (zero `useEffect`).
- Checks `typeof navigator !== 'undefined' && navigator.onLine === false` before network dispatch (`SYNC_OFFLINE`).
- Local UI state: `categoryFilter` (`'all' | 'community-day' | 'raids' | 'max' | 'spotlight' | 'major' | 'research'`), `searchQuery`, `tagPreset` (`'community' | 'compact' | 'namespace'`), `showSeasonLong` (`boolean`, default `false`).
- Precomputes in `useMemo` (with extracted local `const` dependencies for `react-hooks/preserve-manual-memoization`):
  - `metaSnapshot = getActiveMetaSnapshot(metaCache)`
  - `enrichedEvents` via `enrichEventWithMeta`
  - 14-day partitioned buckets via `filterUpcomingEventsWindow`
  - `tagsByEventId` via `generateEventTagSuggestions`
  - `searchStringsByEventId` via `buildUpcomingEventSearchStrings`
  - Views NEVER call tag or search builders inside `.map()`.

---

## 8. Infographic UI, Hub Integration & Mobile/iOS Safari A11y (M4)

### 8.1 Events Hub Tab Integration
- `src/controllers/useEventsHubController.js`:
  - Prepend `{ id: 'upcoming', icon: '📆', label: 'Upcoming (14d)' }` as the first entry of `EVENT_HUB_TABS`.
  - Default `activeSubTab` to `'upcoming'`.
- `src/views/events/EventsHubView.jsx`:
  - Mount `<UpcomingEventsPanel pokemonList={pokemonList} tagMap={tagMap} untaggedOnly={untaggedOnly} referenceDate={referenceDate} bufferMode={bufferMode} onLoadSearchString={onLoadSearchString} onSelectSpeciesInGrid={onSelectSpeciesInGrid} />` inside `<div id={`${tabBaseId}-panel-upcoming`} ref={panelBeforeMatchRefs.upcoming} role="tabpanel" aria-labelledby={`${tabBaseId}-tab-upcoming`} hidden={activeSubTab !== 'upcoming' ? 'until-found' : undefined}>`.
  - Align sticky sub-tab header offset (currently `top-[84px] md:top-[56px]`) to match `TradesHubView.jsx`: `top-[calc(106px+env(safe-area-inset-top,0px))] md:top-[calc(64px+env(safe-area-inset-top,0px))]` (Trap T11).

### 8.2 Infographic Card Layout (`UpcomingEventsPanel.jsx` & `UpcomingEventCard.jsx`)
Both wrapped in `React.memo`. Mimics Pokémon GO Blog, LeekDuck, and community infographics:
1. **Top Control Bar**: Sync Live button + status banner (live/bundled/offline/error + last synced timestamp) + 14-day window indicator + Tag Preset selector (`Community Short` / `Compact Safe` / `PokéSearch EV-`) + Category pills + Search input (`text-base` ≥ 16px on mobile to prevent iOS Safari zoom).
2. **Section Partitioning**:
   - **Live Now** (`activeNow`, `#1d7a4d` WCAG AA emerald live badge, ending soonest first)
   - **Next 14 Days** (`upcoming14d`, starting soonest first)
   - **Season-Long & GO Pass** (`seasonLong`, collapsible toggle so long-running seasons don't bury this week's Community Day or Raid Hour)
   - **Schedule TBA** (`unscheduled`, shown cleanly with `"Schedule TBA"` pill when present)
   - **Active Rotation Companion Drawer**: Collapsible summary panel inside `UpcomingEventsPanel.jsx` surfacing the 4 synced companion feeds (`Current Raids` w/ CP & weather boosts, `Active Event Research`, `Current Egg Pools`, and `Team GO Rocket Lineups`) with live counts from `companionFeeds`.
3. **Infographic Event Card (`UpcomingEventCard.jsx`)**:
   - **Hero Header**: Category pill, Live/Countdown badge (`#1d7a4d` for Live Now), local vs UTC schedule clarity, external LeekDuck guide link (`rel="noopener noreferrer"`).
   - **Bonuses & Disclaimers**: Visually separates Free bonuses vs Paid/Ticketed bonuses + collapsible disclaimers + promo code pills.
   - **Featured Pokémon Grid**: CORS-safe `<PokemonSprite src={p.spriteUrl} alt={p.name} />` cards with Shiny ✨ indicator, variant tags (`Gigantamax`, `Super Mega`, `Shadow`, `Alolan`), live PvP/PvE/Max meta badges, and "Open in Pokédex Grid" action (`onSelectSpeciesInGrid`).
   - **Companion Context Callouts**: Compact collapsible sections inside matching active cards for enriched Raid Boss CP/weather details (`raidDetails`), Event Field Research tasks (`eventResearchTasks`), Hatch/Egg pool entries (`eggPool`), and Team GO Rocket lineups (`rocketLineups`).
   - **Exclusive Moves Callout**: Highlighted banner for Community Day / Raid exclusive moves & evolution window note.
   - **Community Tag & Nickname Generator**:
     - Primary tag badge + 3-preset quick comparison + lint status indicator (green pass or informative amber note for spaced `Community Short`).
     - Copy button uses **`<CopyActionButton text={tag} syncToDock={false} ariaLabel={`Copy tag ${tag}`} ... />`** directly (NEVER `EventCopyChip`, which lacks `syncToDock`, resolving Trap T7!).
     - Pokémon ≤12-char nickname chips (`syncToDock={false}`), sub-tags (`syncToDock={false}`), verified PokéSearch taxonomy tags (`#op-evocd`, `#op-2xxfer`, etc. colored from `TAG_DEFINITION_BY_ID[tagId].color`), and 100-tag budget guidance pill (`Create Tag` vs `Reuse Permanent Tag`).
   - **Event Search Strings**: Rendered via `SearchRecipeCard` (copy with `syncToDock={true}` + Load to Search Dock + Select Species in Grid; passes bare `tagSuggestion` without `#`), clearly distinguishing **Select All** (`actionMode === 'select-all'`) vs **Sort by # & Pick** (`actionMode === 'review'`).
4. **Mandatory Attribution Footer**: Visible credit & links to **ScrapedDuck** (`https://github.com/bigfoott/ScrapedDuck`) and **LeekDuck.com** (`https://leekduck.com`).
5. **Accessibility**: `.mwg-touch-scope` 44px coarse tap targets, `>= 16px` mobile inputs/selects, `#1d7a4d` emerald badges (≥ 4.5:1 contrast), explicit `ariaLabel` on every `CopyActionButton`, `aria-labelledby` on every `role="tabpanel"`, visible focus rings.

---

## 9. Antagonistic Edge-Case & Failure-Mode Matrix (Goldfish Stage 2 Verification)

| # | Adversarial Scenario | Expected Deterministic Behavior | Layer / Owner |
| --- | --- | --- | --- |
| E1 | Offline airplane mode cold start (empty `localStorage`) | Renders bundled `live_events_snapshot.json` immediately; clicking Sync Live dispatches `SYNC_OFFLINE` without throwing. | M2, M4 |
| E2 | Corrupted/truncated JSON in `localStorage['pogo_upcoming_events_v1']` | `hydrateStoredUpcomingEvents` rejects invalid shape and returns frozen `BUNDLED_UPCOMING_EVENTS_CACHE` cleanly. | M2 |
| E3 | `events.min.json` succeeds, `raids.min.json` returns HTTP 500 | Companion feed degrades to `[]` (+ warning); events render & sync succeeds cleanly. | M1, M3 |
| E4 | `events.min.json` returns HTTP 500 / times out | Build script preserves existing snapshot untouched (atomic write never invoked); client sync dispatches `SYNC_ERROR` keeping cached data intact. | M1, M3, M4 |
| E5 | User switches tabs mid-sync | React 19 `panelRef` cleanup calls `abortController.abort()`, preventing stale state commits. | M4 |
| E6 | Event has `start: null, end: null` (e.g., `raidhour20261125`) | Preserved as `null` in snapshot & model; routed to `unscheduled` bucket with `"Schedule TBA"`; tag generator falls back to 4-digit year from `id`/`name` → `referenceDate` → current year (never `null`/`NaN`). | M1, M2 |
| E7 | Mixed naive local ISO vs UTC `Z` timestamps + impossible dates (`2026-02-30`, `2026-02-29`, `1900-02-29`, `2026-04-31`) & invalid offsets (`+25:99`, `+15:00`, `+05:60`) | `sanitizeIsoTimestamp` enforces `Date.UTC` calendar round-trip & `±14:00` offset bounds (coercing invalid values to `null` and failing `validateLiveEventsSnapshot` if tampered); valid naive local and UTC timestamps are preserved verbatim without DST conversion. | M1, M2 |
| E8 | `extraData.promocodes` is `string[]` or `extraData` is `null`/`[]` | Sanitizer preserves deduplicated `string[]` for `promocodes` and normalizes malformed `extraData` to `{}`. | M1, M2 |
| E9 | Pathological 50 KB ReDoS payloads (`'<a '.repeat(17000)`), unclosed `<script>`/`<style>`/`<!--`, `</script >`, quoted `>` in attributes (`<a title="1 > 0">`), entity-encoded tags (`&lt;b&gt;Bold&lt;/b&gt;`, `&lt;script&gt;`), C0/C1 control entities (`&#1;`), double-escaped `&amp;lt;script&amp;gt;`, and PoGO math (`CP < 1500 & IV > 90%`) | Linear $O(N)$ `stripHtmlMarkupLinear` + single-pass entity decode (rejecting C0/C1 controls) + one post-decode linear strip pass runs in `< 10 ms` on 50 KB inputs, truncates unclosed `<script>`/`<style>`/`<!--` to EOF, strips entity-encoded tags cleanly, preserves `&amp;lt;` → `&lt;` (zero double-unescaping) and `CP < 1500 & IV > 90%`, and passes linear-time recursive `hasHtmlTag` validation. | M1, M2 |
| E10 | Duplicate research rewards + same task text in different scopes (`Hatch an Egg` in `'event'` vs `'explore'`) | Deduplicates rewards within each task (merging `canBeShiny` & valid CP) while preserving both distinct task scopes. | M1, M2 |
| E11 | Complex Pokémon names & post-species variant order (`"Clefable Super Mega Raid Day"`, `"Super Mega Clefable"`, `"Porygon2 wearing a scarf"`, `"Basculin (White Striped)"`, `"Flabébé"`) | `resolveEventSpeciesName` uses unanchored `/\bsuper\s+mega\b/i`, extracts prefix/suffix variant tags, strips prefixes/suffixes/parentheticals, matches exact `#233 Porygon2` (not `#137 Porygon`). | M2 |
| E12 | Zero-species placeholder event (future unannounced CD / generic announcement) | Omits species-scoped queries (never falls back to `1-9`); still generates valid event tags and generic bonus/tag helpers. | M2 |
| E13 | Pseudo-legendary/scarce CD cleanup (Pawniard, Dreepy, Frigibax, Jangmo-o) vs egg/research scarce exclusives | `buildSafeTrashQuery` sets `rareSpecies: false` ONLY for wild-spawn buckets (`spawns`/`spotlight`/CD-or-Spotlight `title`), never `'eggs'` or `'research'`, keeping all 22 other shields ON. | M2 |
| E14 | Boss-only Raid/Shadow/Max event cleanup | Omits `isTrash: true` mass-transfer; emits non-destructive `review` `boss-2x-xfer-prep` query with full `!@special&!adventureeffect&!fusion&!buddy1-&!candyxl&!xxl&!distance100-` shields and bare `tagSuggestion` (`OP-2xXfer`, never `#op-2xxfer`). | M2 |
| E15 | Spaced community tag (`CDay 26`) vs Compact (`CDay-26`) vs `EV-` (`EV-CD26`, `EV-DecCD26`, `EV-GF26G`, `EV-GF26NYC`) vs reserved keywords (`Rocket`, `Raid`, `Mega26`) | All candidates pass `lintTagName` with `errors: []`; `compact`/`namespace` have 0 warnings & 0 prefix overlaps (including cross-event); reserved keywords disambiguated (`TGR`, `RB`, `SMega`). | M2 |
| E16 | Copying raw tag (`CDay 26`) or nickname (`CD26 Vulpix`) | Uses `<CopyActionButton syncToDock={false} />` directly so the active Search Dock query is never overwritten. | M4 |
| E17 | User clicks `Sync Live` in `⚔️ Meta` tab | `useUpcomingEventsController` subscribes to `metaCacheStore` via `useSyncExternalStore` and recomputes `enrichEventWithMeta` immediately. | M2, M4 |
| E18 | Hostile or malformed `event.link` (`https://cdn.leekduck.com/...`, `https://`, `javascript:alert(1)`, `https://x.com\r\nEvil`, quotes) | `sanitizeEventLink` rejects control chars, quotes, `cdn.leekduck.com`, non-`http(s):` protocols, and unparseable URLs to `''`; `validateLiveEventsSnapshot` rejects any tampered link. | M1, M2 |

---

## 10. Architectural Decision Records & Implementation Readiness Plan (Goldfish Stage 3)

### 10.1 Architectural Decision Records (ADR-007 – ADR-011)
- **ADR-007 — ScrapedDuck Dual-Layer Ingestion (Build Snapshot + `NetworkOnly` Live Sync)**: Combines a committed build-time snapshot (`live_events_snapshot.json`, refreshed weekly via GitHub Actions) with live client-side sync (`upcomingEventsService.js`) under Workbox `NetworkOnly`. Guarantees instant offline startup during congested GO Fest cell networks while remaining truthful when live sync fails.
- **ADR-008 — Strip `cdn.leekduck.com` Images & Render CORS-Safe `<PokemonSprite>`**: Eliminates opaque `status: 0` Workbox caching hazards and cuts snapshot payload size by ~40% while maintaining visual consistency with PokéSearch's uniform PokeAPI pixel sprites.
- **ADR-009 — Decouple Event Cache from Live Meta Enrichment**: Persists normalized event structures in `pogo_upcoming_events_v1` and applies `enrichEventWithMeta()` reactively against `metaCacheStore` in controller `useMemo`, ensuring `⚔️ Meta` syncs immediately refresh event badges without modifying `src/App.jsx`.
- **ADR-010 — Three-Preset Community Tag Engine with Linter-Guaranteed Safety**: Offers `Community Short` (`CDay 26`, `GoFest 26`), `Compact Safe` (`CDay-26`, `GoFest-26`), and `PokéSearch EV-` (`EV-CD26`, `EV-GF26G`), matching community conventions requested by users while guaranteeing zero `lintTagName()` errors, zero cross-event `EV-*` prefix overlaps, and strict adherence to the verified 31-tag taxonomy (reading colors dynamically from `TAG_DEFINITION_BY_ID`).
- **ADR-011 — Wild-Scoped `rareSpecies: false` & Boss-Only Transfer Omission**: Prevents `SCARCE_RARE_SPECIES_IDS` self-contradictions on featured wild pseudo-legendary Community Days without ever exposing scarce egg/research exclusives or Raid/Shadow/Max bosses to accidental mass-transfer.

### 10.2 Milestone Ownership & Implementation Readiness Matrix (M1–M4)
| Milestone | Exclusive Owned Files | Key Exports / Deliverables | Verification |
| --- | --- | --- | --- |
| **M1** | `docs/designs/upcoming-events-hub.md`, `scripts/fetch_events.js`, `src/data/live_events_snapshot.json`, `package.json`, `.github/workflows/update-data.yml`, `scripts/dataPipeline.test.js` | EGM spec, hardened ScrapedDuck snapshot pipeline (`SCRAPEDUCK_BASE_URL`, `SCRAPEDUCK_ENDPOINTS`, `LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION`, `LIVE_EVENTS_SOURCE_LABEL`, `stripHtmlSafe`, `hasHtmlTag`, `sanitizeIsoTimestamp`, `sanitizeEventLink`, `sanitizeEventRecord`, `sanitizeResearchEntries`, `sanitizeRaidEntries`, `sanitizeEggEntries`, `sanitizeRocketLineups`, `buildLiveEventsSnapshot`, `validateLiveEventsSnapshot`, `fetchLiveEventsFeeds`, `runFetchEvents`), live-generated snapshot, `update:events` script, CI `add-paths`, unit & adversarial tests | `npm run test:run`, `npm run lint`, `npm run build` |
| **M2** | `src/models/events/upcomingEventsModel.js` + `.test.js`, `src/models/events/eventTagGenerator.js` + `.test.js`, `src/models/events/eventSearchBuilder.js` + `.test.js`, `src/models/machines/upcomingEventsSyncMachine.js`, `src/models/machines/stateMachines.test.js` | Pure normalization + companion feed enrichment, 14-day `WindowedEvent` filter, unanchored variant species resolver, meta enrichment, persistent store, 17-type 3-preset tag/nickname generator, transfer-safe search builder (`EventSearchRecipe`), sync FSM | Full Vitest unit suites + `src/architecture.test.js` + `lint` + `build` |
| **M3** | `src/services/upcomingEventsService.js`, `src/services/services.test.js`, `vite.config.js`, `src/architecture.test.js` | `fetchLiveUpcomingEvents`, Workbox `NetworkOnly` for ScrapedDuck, `data-events` chunk inclusion, architecture guard | `npm run test:run`, `npm run lint`, `npm run build` |
| **M4** | `src/controllers/events/useUpcomingEventsController.js`, `src/views/events/UpcomingEventsPanel.jsx`, `src/views/events/UpcomingEventCard.jsx`, `src/controllers/useEventsHubController.js`, `src/views/events/EventsHubView.jsx` | Zero-`useEffect` controller, infographic UI + companion rotation drawer, `upcoming` default tab #0 (`aria-labelledby`), iOS sticky offset, attribution footer | `npm run test:run`, `npm run lint`, `npm run build` |
