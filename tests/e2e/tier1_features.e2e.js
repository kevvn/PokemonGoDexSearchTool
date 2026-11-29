import { afterEach, describe, expect, it, vi } from 'vitest';
import pokedexData from '../../src/data/pokedex.json';
import bundledMetaCache from '../../src/data/meta_cache.json';
import bundledMetaSnapshot from '../../src/data/meta_snapshot.json';
import { CANDY_12_FODDER_IDS } from '../../src/data/speciesConstants.js';
import { getPixelSpriteUrl } from '../../src/models/spriteUrls.js';
import {
  TAG_DEFINITION_BY_ID,
  createDefaultTagMap,
  lintTagName,
} from '../../src/models/tagModel.js';
import { validateSearchString } from '../../src/models/searchEngine.js';
import { loadProjectModule, readRepoFile, readRepoJson } from './helpers/moduleLoader.js';
import { installMockBrowserEnv } from './helpers/storageMock.js';
import {
  extractControllerBuckets,
  extractSyncHandler,
  extractSyncState,
  renderComponentHtml,
  renderHookValue,
} from './helpers/ssrProbe.js';
import {
  createEventGrailAndTrashBox,
  evaluatePogoBox,
} from './helpers/pogoBoxSimulator.js';
import {
  ALL_22_EVENT_TYPE_FIXTURES,
  DEFAULT_ENABLED_TAG_NAMES,
  FIXTURE_DEC_CD_RECAP_2026,
  FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON,
  assertAllRecipesValid,
  assertZeroLintErrors,
  createCustomTagMap,
  createMockFetchForScrapedDuck,
  extractPresetStyleIds,
  makeRawLiveEgg,
  makeRawLiveRaid,
  makeRawLiveResearch,
  makeRawLiveRocketLineup,
  makeRawScrapedDuckEvent,
} from './helpers/fixtures.js';

let activeBrowserEnv = null;

afterEach(async () => {
  vi.useRealTimers();
  if (activeBrowserEnv) {
    activeBrowserEnv.restore();
    activeBrowserEnv = null;
  }
  try {
    const mod = await loadProjectModule('src/models/events/upcomingEventsModel.js');
    if (typeof mod.resetUpcomingEventsToBundled === 'function') {
      mod.resetUpcomingEventsToBundled();
    }
  } catch {
    // Module not yet created during pre-M2 runs
  }
});

// ============================================================================
// F1 — Elephant-Goldfish Model (EGM) Design Spec (6 tests)
// ============================================================================
describe('Tier 1 — F1: Elephant-Goldfish Model (EGM) Design Spec', () => {
  it('T1-F1-01: design spec exists, is comprehensive (>15 KB), and declares EGM + ScrapedDuck/LeekDuck attribution', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    expect(spec.length).toBeGreaterThan(15000);
    expect(spec).toMatch(/Elephant-Goldfish Model/i);
    expect(spec).toContain('ScrapedDuck');
    expect(spec).toContain('LeekDuck.com');
  });

  it('T1-F1-02: contains verbatim ORIGINAL_REQUEST.md traceability and community tag examples', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    expect(spec).toContain('ORIGINAL_REQUEST.md');
    expect(spec).toContain('CDay 26');
    expect(spec).toContain('CD 26');
    expect(spec).toContain('GoFest 26');
    expect(spec).toMatch(/upcoming two weeks/i);
    expect(spec).toMatch(/pokemon go blog/i);
    expect(spec).toMatch(/leekduck/i);
    expect(spec).toMatch(/infographics/i);
    expect(spec).toMatch(/search strings/i);
  });

  it('T1-F1-03: enumerates every feature F1 through F11 with assigned milestones', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    for (let i = 1; i <= 11; i++) {
      expect(spec, `Missing feature F${i} in design spec`).toMatch(new RegExp(`\\bF${i}\\b`));
    }
    for (const milestone of ['M1', 'M2', 'M3', 'M4', 'M5', 'E2E']) {
      expect(spec).toMatch(new RegExp(`\\b${milestone}\\b`));
    }
  });

  it('T1-F1-04: documents 5-layer acyclic MVC architecture with mermaid diagram, import matrix, and cycle proof', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    expect(spec).toContain('```mermaid');
    expect(spec).toContain('src/data/');
    expect(spec).toContain('src/models/');
    expect(spec).toContain('src/services/');
    expect(spec).toContain('src/controllers/');
    expect(spec).toContain('src/views/');
    expect(spec).toMatch(/Acyclic Import Verification Matrix/i);
    expect(spec).toMatch(/Cycle Proof/i);
  });

  it('T1-F1-05: documents all 5 Architectural Decision Records (ADR-007 through ADR-011)', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    for (const adr of ['ADR-007', 'ADR-008', 'ADR-009', 'ADR-010', 'ADR-011']) {
      expect(spec).toContain(adr);
    }
  });

  it('T1-F1-06: includes Antagonistic Edge-Case Matrix (E1-E18) and Milestone Ownership Matrix (M1-M4)', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    expect(spec).toMatch(/Antagonistic Edge-Case/i);
    expect(spec).toMatch(/\bE1\b/);
    expect(spec).toMatch(/\bE18\b/);
    expect(spec).toMatch(/Milestone Ownership/i);
  });
});

// ============================================================================
// F2 — Build-Time Event Snapshot & Refresh Pipeline (6 tests)
// ============================================================================
describe('Tier 1 — F2: Build-Time Event Snapshot & Refresh Pipeline', () => {
  it('T1-F2-01: committed live_events_snapshot.json conforms to schemaVersion 1, valid ISO generatedAt, and attribution', () => {
    const snapshot = readRepoJson('src/data/live_events_snapshot.json');
    expect(snapshot.schemaVersion).toBe(1);
    expect(typeof snapshot.generatedAt).toBe('string');
    expect(Number.isNaN(Date.parse(snapshot.generatedAt))).toBe(false);
    expect(snapshot.source).toContain('ScrapedDuck');
    expect(snapshot.source).toContain('LeekDuck.com');
  });

  it('T1-F2-02: committed snapshot has all 5 populated arrays with zero image keys and zero cdn.leekduck.com URLs', () => {
    const rawText = readRepoFile('src/data/live_events_snapshot.json');
    expect(rawText.toLowerCase()).not.toContain('cdn.leekduck.com');
    expect(rawText).not.toMatch(/"image"\s*:/);

    const snapshot = JSON.parse(rawText);
    for (const key of ['events', 'raids', 'research', 'eggs', 'rocketLineups']) {
      expect(Array.isArray(snapshot[key]), `${key} should be an array`).toBe(true);
      expect(snapshot[key].length, `${key} should be populated`).toBeGreaterThan(0);
    }
  });

  it('T1-F2-03: validateLiveEventsSnapshot(committedSnapshot) passes with zero errors', async () => {
    const { validateLiveEventsSnapshot } = await loadProjectModule('scripts/fetch_events.js');
    const snapshot = readRepoJson('src/data/live_events_snapshot.json');
    const result = validateLiveEventsSnapshot(snapshot);
    expect(result).toEqual({ valid: true, errors: [] });
  });

  it('T1-F2-04: buildLiveEventsSnapshot sanitizes HTML, strips images, flattens raids, deduplicates IDs/rewards, and preserves promocodes', async () => {
    const { buildLiveEventsSnapshot, validateLiveEventsSnapshot } = await loadProjectModule(
      'scripts/fetch_events.js'
    );

    const syntheticFeeds = {
      events: [
        makeRawScrapedDuckEvent({
          eventID: 'dedup-ev-1',
          name: '<b>Grookey</b> Community Day',
          extraData: {
            promocodes: ['CODE1', '<b>CODE1</b>', 'CODE2'],
            communityday: {
              spawns: [{ name: 'Grookey', image: 'https://cdn.leekduck.com/grookey.png' }],
              bonuses: [{ text: '<span>2&times; Catch XP</span>' }],
              bonusDisclaimers: ['<i>Local hours only</i>'],
              shinies: [{ name: 'Grookey', image: 'https://cdn.leekduck.com/s.png' }],
              specialresearch: [],
            },
          },
        }),
        makeRawScrapedDuckEvent({
          eventID: 'dedup-ev-1',
          name: 'Duplicate should be dropped',
        }),
      ],
      raids: [makeRawLiveRaid()],
      research: [
        makeRawLiveResearch({
          text: '<span>Catch 5 Pok&eacute;mon</span>',
          rewards: [
            { name: 'Pikachu', image: 'https://cdn.leekduck.com/p.png', canBeShiny: false, combatPower: { min: 369, max: 402 } },
            { name: 'pikachu', image: 'https://cdn.leekduck.com/p2.png', canBeShiny: true, combatPower: { min: 369, max: 402 } },
          ],
        }),
      ],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
    };

    const built = buildLiveEventsSnapshot(syntheticFeeds, {
      generatedAt: '2026-11-28T20:00:00.000Z',
    });

    expect(built.events).toHaveLength(1);
    expect(built.events[0].name).toBe('Grookey Community Day');
    expect(built.events[0].extraData.promocodes).toEqual(['CODE1', 'CODE2']);
    expect(built.raids[0].types).toEqual(['fairy']);
    expect(built.raids[0].boostedWeather).toEqual(['cloudy']);
    expect(built.research[0].text).toBe('Catch 5 Pokémon');
    expect(built.research[0].rewards).toHaveLength(1);
    expect(built.research[0].rewards[0].canBeShiny).toBe(true);
    expect(JSON.stringify(built).toLowerCase()).not.toContain('cdn.leekduck.com');
    expect(validateLiveEventsSnapshot(built)).toEqual({ valid: true, errors: [] });
  });

  it('T1-F2-05: package.json defines update:events script pointing to scripts/fetch_events.js', () => {
    const pkg = readRepoJson('package.json');
    expect(pkg.scripts['update:events']).toBe('node scripts/fetch_events.js');
  });

  it('T1-F2-06: weekly CI workflow runs npm run update:events and commits src/data/live_events_snapshot.json in add-paths', () => {
    const workflow = readRepoFile('.github/workflows/update-data.yml');
    expect(workflow).toContain('npm run update:events');
    const addPathsMatch = workflow.match(/add-paths:\s*\|\n((?:[ \t]+[^\n]+\n?)+)/);
    expect(addPathsMatch, 'Missing add-paths block in update-data.yml').toBeTruthy();
    expect(addPathsMatch[1]).toContain('src/data/live_events_snapshot.json');
  });
});

// ============================================================================
// F3 — 14-Day Event Normalization & Timezone Filtering (6 tests)
// ============================================================================
describe('Tier 1 — F3: 14-Day Event Normalization & Timezone Filtering', () => {
  it('T1-F3-01: stripHtmlSafe removes tags, decodes entities, and collapses whitespace cleanly', async () => {
    const { stripHtmlSafe } = await loadProjectModule('src/models/events/upcomingEventsModel.js');
    expect(stripHtmlSafe('<span>2&times; Catch XP</span><br>for <b>Pok&eacute;mon</b> &amp; Friends')).toBe(
      '2× Catch XP for Pokémon & Friends'
    );
  });

  it('T1-F3-02: parseEventTimestamp distinguishes naive local wall-clock ISO from UTC Z and explicit ±HH:MM offsets', async () => {
    const { parseEventTimestamp } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const localTs = parseEventTimestamp('2026-12-12T14:00:00.000');
    expect(localTs.isUtc).toBe(false);
    expect(localTs.dateKey).toBe('2026-12-12');
    expect(localTs.date).toBeInstanceOf(Date);
    expect(localTs.date.getHours()).toBe(14);
    expect(localTs.date.getMinutes()).toBe(0);

    const utcTs = parseEventTimestamp('2026-12-01T21:00:00.000Z');
    expect(utcTs.isUtc).toBe(true);
    expect(utcTs.date).toBeInstanceOf(Date);
    expect(utcTs.date.getTime()).toBe(Date.parse('2026-12-01T21:00:00.000Z'));
    expect(utcTs.dateKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const plusOffset = parseEventTimestamp('2026-12-01T18:00:00.000+09:00');
    expect(plusOffset.isUtc).toBe(true);
    expect(plusOffset.date).toBeInstanceOf(Date);
    expect(plusOffset.date.getTime()).toBe(Date.parse('2026-12-01T18:00:00.000+09:00'));

    const minusOffset = parseEventTimestamp('2026-12-01T08:30:00.000-05:00');
    expect(minusOffset.isUtc).toBe(true);
    expect(minusOffset.date).toBeInstanceOf(Date);
    expect(minusOffset.date.getTime()).toBe(Date.parse('2026-12-01T08:30:00.000-05:00'));
  });

  it('T1-F3-03: normalizeUpcomingEventsPayload normalizes snapshot flattened feeds and live { name, image } payloads equivalently', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildLiveEventsSnapshot } = await loadProjectModule('scripts/fetch_events.js');

    const rawLive = {
      events: FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.events,
      raids: FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.raids,
      research: [makeRawLiveResearch()],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
    };
    const flattened = buildLiveEventsSnapshot(rawLive, {
      generatedAt: '2026-11-28T20:00:00.000Z',
    });

    const fromLive = normalizeUpcomingEventsPayload(rawLive, {
      pokedex: pokedexData,
      syncedAt: '2026-11-28T20:00:00.000Z',
      isLiveSynced: true,
    });
    const fromSnap = normalizeUpcomingEventsPayload(flattened, {
      pokedex: pokedexData,
      syncedAt: '2026-11-28T20:00:00.000Z',
      isLiveSynced: false,
    });

    expect(fromLive.schemaVersion).toBe(1);
    expect(fromSnap.schemaVersion).toBe(1);
    expect(fromLive.events.map((e) => e.id)).toEqual(fromSnap.events.map((e) => e.id));
    expect(fromLive.companionFeeds.raids).toEqual(fromSnap.companionFeeds.raids);
    expect(fromLive.companionFeeds.research).toEqual(fromSnap.companionFeeds.research);
    expect(fromLive.companionFeeds.eggs).toEqual(fromSnap.companionFeeds.eggs);
    expect(fromLive.companionFeeds.rocketLineups).toEqual(fromSnap.companionFeeds.rocketLineups);
  });

  it('T1-F3-04: filterUpcomingEventsWindow partitions mutually exclusively, sorts properly, and attaches status/countdownLabel', async () => {
    const { normalizeUpcomingEventsPayload, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const payload = {
      events: [
        makeRawScrapedDuckEvent({
          eventID: 'active-later-end',
          name: 'Active Later End',
          start: '2026-11-27T10:00:00.000',
          end: '2026-11-30T20:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'active-soon-end',
          name: 'Active Soon End',
          start: '2026-11-28T14:00:00.000',
          end: '2026-11-28T17:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'upcoming-day-10',
          name: 'Upcoming Day 10',
          start: '2026-12-08T18:00:00.000',
          end: '2026-12-08T19:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'upcoming-day-2',
          name: 'Upcoming Day 2',
          start: '2026-11-30T18:00:00.000',
          end: '2026-11-30T19:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'season-active',
          name: 'Season 24',
          eventType: 'season',
          start: '2026-09-01T10:00:00.000',
          end: '2026-12-01T10:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'tba-event',
          name: 'Deoxys Raid Hour',
          eventType: 'raid-hour',
          start: null,
          end: null,
        }),
        makeRawScrapedDuckEvent({
          eventID: 'past-event',
          name: 'Past Event',
          start: '2026-11-01T10:00:00.000',
          end: '2026-11-02T20:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'far-future',
          name: 'Beyond 14d Event',
          start: '2026-12-20T10:00:00.000',
          end: '2026-12-21T20:00:00.000',
        }),
      ],
    };

    const normalized = normalizeUpcomingEventsPayload(payload, { pokedex: pokedexData });
    const result = filterUpcomingEventsWindow(normalized.events, {
      referenceDate: '2026-11-28',
      now: new Date(2026, 10, 28, 15, 0, 0),
      windowDays: 14,
    });

    expect(result.windowStart).toBe('2026-11-28');
    expect(result.windowEnd).toBe('2026-12-12');
    expect(result.activeNow.map((e) => e.id)).toEqual(['active-soon-end', 'active-later-end']);
    expect(result.upcoming14d.map((e) => e.id)).toEqual(['upcoming-day-2', 'upcoming-day-10']);
    expect(result.seasonLong.map((e) => e.id)).toEqual(['season-active']);
    expect(result.unscheduled.map((e) => e.id)).toEqual(['tba-event']);

    // Mutually exclusive & excluded past/far-future
    const allIds = [
      ...result.activeNow,
      ...result.upcoming14d,
      ...result.seasonLong,
      ...result.unscheduled,
    ].map((e) => e.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds).not.toContain('past-event');
    expect(allIds).not.toContain('far-future');

    for (const ev of result.activeNow) {
      expect(ev.status).toBe('active');
      expect(typeof ev.countdownLabel).toBe('string');
      expect(ev.countdownLabel.length).toBeGreaterThan(0);
    }
    for (const ev of result.upcoming14d) {
      expect(ev.status).toBe('upcoming');
      expect(ev.countdownLabel.length).toBeGreaterThan(0);
    }
    expect(result.unscheduled[0].status).toBe('unscheduled');
    expect(result.unscheduled[0].countdownLabel).toMatch(/TBA/i);
  });

  it('T1-F3-05: companion feeds enrich matching raid, field research, rocket, and hatch-day events', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const payload = {
      events: [
        makeRawScrapedDuckEvent({
          eventID: 'clefable-raid-day',
          name: 'Clefable Super Mega Raid Day',
          eventType: 'raid-day',
          start: '2026-11-28T14:00:00.000',
          end: '2026-11-28T17:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'pikachu-research-day',
          name: 'Pikachu Research Day',
          eventType: 'research-day',
          start: '2026-11-28T10:00:00.000',
          end: '2026-11-28T20:00:00.000',
          extraData: { generic: { hasSpawns: false, hasFieldResearchTasks: true } },
        }),
        makeRawScrapedDuckEvent({
          eventID: 'tgr-takeover',
          name: 'Team GO Rocket Takeover',
          eventType: 'team-go-rocket',
          start: '2026-11-27T00:00:00.000',
          end: '2026-11-30T20:00:00.000',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'larvesta-hatch-day',
          name: 'Larvesta Hatch Day',
          eventType: 'hatch-day',
          start: '2026-11-28T10:00:00.000',
          end: '2026-11-28T20:00:00.000',
        }),
      ],
      raids: [makeRawLiveRaid({ name: 'Mega Clefable' })],
      research: [
        makeRawLiveResearch({ text: 'Catch 5 Pokémon', type: 'event' }),
        makeRawLiveResearch({ text: 'Hatch an Egg', type: 'explore' }),
      ],
      eggs: [makeRawLiveEgg({ name: 'Larvesta' })],
      rocketLineups: [makeRawLiveRocketLineup({ name: 'Giovanni' })],
    };

    const cache = normalizeUpcomingEventsPayload(payload, {
      pokedex: pokedexData,
      syncedAt: '2026-11-28T15:00:00.000Z',
    });
    const byId = Object.fromEntries(cache.events.map((e) => [e.id, e]));

    expect(byId['clefable-raid-day'].raidDetails.length).toBeGreaterThan(0);
    expect(byId['pikachu-research-day'].eventResearchTasks.length).toBeGreaterThan(0);
    expect(byId['pikachu-research-day'].eventResearchTasks.every((r) => r.type === 'event')).toBe(
      true
    );
    expect(byId['tgr-takeover'].rocketLineups.length).toBeGreaterThan(0);
    expect(byId['larvesta-hatch-day'].eggPool.length).toBeGreaterThan(0);
    const larvestaEntry = byId['larvesta-hatch-day'].featuredPokemon.find((p) => p.dexId === 636);
    expect(larvestaEntry).toBeTruthy();
    expect(larvestaEntry.sourceBucket).toBe('eggs');
  });

  it('T1-F3-06: derives Free vs Paid bonus tiers, all 9 categories, and Community Day exclusive moves', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const payload = {
      events: [
        makeRawScrapedDuckEvent({
          eventID: 'pawniard-cd-2026',
          name: 'Pawniard Community Day',
          eventType: 'community-day',
          start: '2026-11-21T14:00:00.000',
          end: '2026-11-21T17:00:00.000',
          extraData: {
            communityday: {
              spawns: [{ name: 'Pawniard' }],
              bonuses: [
                { text: 'Use a Charged TM to remove Frustration from Shadow Pokémon' },
                { text: '2× Max Particles from Power Spots' },
                { text: '1 additional Special Trade per day' },
                { text: '1/2 Hatch Distance for Eggs' },
                { text: '2 extra Raid Passes from Gyms' },
                { text: 'Increased Shiny encounter rate' },
                { text: '3× Catch Stardust' },
                { text: 'Earn extra Buddy hearts while walking' },
                { text: 'Special event confetti on the map' },
                { text: 'GO Pass Deluxe ticket holders unlock bonus research' },
              ],
              bonusDisclaimers: ['*Evolve within 5 hours after the event for Kowtow Cleave.'],
            },
          },
        }),
      ],
    };

    const cache = normalizeUpcomingEventsPayload(payload, { pokedex: pokedexData });
    const ev = cache.events[0];
    const categories = new Set(ev.bonuses.map((b) => b.category));
    for (const expectedCat of [
      'rocket',
      'max',
      'trade',
      'hatch',
      'raid',
      'shiny',
      'catch',
      'exploration',
      'general',
    ]) {
      expect(categories.has(expectedCat), `Missing bonus category "${expectedCat}"`).toBe(true);
    }

    const paidBonuses = ev.bonuses.filter((b) => b.tier === 'paid');
    const freeBonuses = ev.bonuses.filter((b) => b.tier === 'free');
    expect(paidBonuses.length).toBeGreaterThanOrEqual(1);
    expect(freeBonuses.length).toBeGreaterThanOrEqual(8);

    expect(ev.specialMoves.length).toBeGreaterThanOrEqual(1);
    expect(ev.specialMoves.some((m) => /Kowtow Cleave/i.test(m.moveName))).toBe(true);
  });
});

// ============================================================================
// F4 — Species Resolution, Family Expansion & Meta Enrichment (6 tests)
// ============================================================================
describe('Tier 1 — F4: Species Resolution, Family Expansion & Meta Enrichment', () => {
  it('T1-F4-01: resolves standard and regional forms (Alolan, Galarian, Hisuian, Paldean) to exact Dex IDs', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'regional-spawns-test',
            name: 'Regional Showcase',
            eventType: 'community-day',
            extraData: {
              communityday: {
                spawns: [
                  { name: 'Vulpix' },
                  { name: 'Alolan Vulpix' },
                  { name: 'Galarian Ponyta' },
                  { name: 'Hisuian Sneasel' },
                  { name: 'Paldean Wooper' },
                ],
                bonuses: [],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const ev = cache.events[0];
    expect(ev.dexIds).toEqual(expect.arrayContaining([37, 77, 194, 215]));
    const alolan = ev.featuredPokemon.find((p) => /alolan/i.test(p.name));
    const galarian = ev.featuredPokemon.find((p) => /galarian/i.test(p.name));
    const hisuian = ev.featuredPokemon.find((p) => /hisuian/i.test(p.name));
    const paldean = ev.featuredPokemon.find((p) => /paldean/i.test(p.name));
    expect(alolan?.dexId).toBe(37);
    expect(galarian?.dexId).toBe(77);
    expect(hisuian?.dexId).toBe(215);
    expect(paldean?.dexId).toBe(194);
    expect(alolan?.variantTags.join(' ').toLowerCase()).toMatch(/alola/);
    expect(galarian?.variantTags.join(' ').toLowerCase()).toMatch(/galar/);
    expect(hisuian?.variantTags.join(' ').toLowerCase()).toMatch(/hisui/);
    expect(paldean?.variantTags.join(' ').toLowerCase()).toMatch(/paldea/);
  });

  it('T1-F4-02: resolves Mega, Super Mega, Primal, Shadow, Dynamax, and Gigantamax forms with variant tags', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'mechanics-forms-test',
            name: 'Mega & Max Showcase',
            eventType: 'raid-battles',
            extraData: {
              raidbattles: {
                bosses: [
                  { name: 'Mega Metagross' },
                  { name: 'Super Mega Clefable' },
                  { name: 'Primal Kyogre' },
                  { name: 'Shadow Tornadus (Incarnate Forme)' },
                  { name: 'Dynamax Cryogonal' },
                  { name: 'Gigantamax Inteleon' },
                ],
                shinies: [],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const ev = cache.events[0];
    expect(ev.dexIds).toEqual(expect.arrayContaining([36, 376, 382, 615, 641, 818]));
    const byDex = Object.fromEntries(ev.featuredPokemon.map((p) => [p.dexId, p]));
    expect(byDex[376].variantTags.join(' ').toLowerCase()).toMatch(/mega/);
    expect(byDex[36].variantTags.join(' ').toLowerCase()).toMatch(/super[\s-]*mega/i);
    expect(byDex[382].variantTags.join(' ').toLowerCase()).toMatch(/primal/);
    expect(byDex[641].variantTags.join(' ').toLowerCase()).toMatch(/shadow/);
    expect(byDex[615].variantTags.join(' ').toLowerCase()).toMatch(/dynamax/);
    expect(byDex[818].variantTags.join(' ').toLowerCase()).toMatch(/gigantamax/);
  });

  it('T1-F4-03: resolves costume prefixes, wearing suffixes, and parenthetical forms to exact Dex IDs', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'costume-parenthetical-test',
            name: 'Costume & Forme Festival',
            eventType: 'community-day',
            extraData: {
              communityday: {
                spawns: [
                  { name: 'Sun Crown Pikachu' },
                  { name: 'Pikachu wearing a party hat' },
                  { name: 'Basculin (White Striped)' },
                  { name: 'Deoxys (Normal, Defense, Attack, and Speed Formes)' },
                ],
                bonuses: [],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const ev = cache.events[0];
    expect(ev.dexIds).toEqual(expect.arrayContaining([25, 386, 550]));
  });

  it('T1-F4-04: title-only extraction recovers featured Pokemon when extraData lacks pools', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'clefable-title-only',
            name: 'Clefable Super Mega Raid Day',
            eventType: 'raid-day',
            extraData: {},
          }),
          makeRawScrapedDuckEvent({
            eventID: 'inteleon-title-only',
            name: 'Gigantamax Inteleon Max Battle Day',
            eventType: 'max-battles',
            extraData: {},
          }),
          makeRawScrapedDuckEvent({
            eventID: 'deoxys-title-only',
            name: 'Deoxys (Normal, Defense, Attack, and Speed Formes) Raid Hour',
            eventType: 'raid-hour',
            extraData: {},
          }),
          makeRawScrapedDuckEvent({
            eventID: 'cryogonal-title-only',
            name: 'Dynamax Cryogonal during Max Monday',
            eventType: 'max-mondays',
            extraData: {},
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const byId = Object.fromEntries(cache.events.map((e) => [e.id, e]));
    expect(byId['clefable-title-only'].dexIds).toContain(36);
    expect(byId['inteleon-title-only'].dexIds).toContain(818);
    expect(byId['deoxys-title-only'].dexIds).toContain(386);
    expect(byId['cryogonal-title-only'].dexIds).toContain(615);
  });

  it('T1-F4-05: expands cross-gen families and preEvoIds dynamically and assigns CORS-safe PokeAPI spriteUrl', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'pikachu-family-test',
            name: 'Pikachu Spotlight',
            eventType: 'pokemon-spotlight-hour',
            extraData: { spotlight: { name: 'Pikachu', canBeShiny: true } },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const ev = cache.events[0];
    expect(ev.familyIds).toEqual([25, 26, 172]);
    expect(ev.preEvoIds).toContain(25);
    expect(ev.preEvoIds).toContain(172);
    expect(ev.preEvoIds).not.toContain(26);

    const pika = ev.featuredPokemon.find((p) => p.dexId === 25);
    expect(pika.spriteUrl).toBe(getPixelSpriteUrl(25));
    expect(pika.spriteUrl.toLowerCase()).not.toContain('cdn.leekduck.com');
  });

  it('T1-F4-06: enrichEventWithMeta attaches PvP, PvE, and Max badges and populates metaSummary', async () => {
    const { normalizeUpcomingEventsPayload, enrichEventWithMeta } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'meta-rich-event',
            name: 'Meta Showcase',
            eventType: 'community-day',
            extraData: {
              communityday: {
                spawns: [{ name: 'Grookey' }, { name: 'Inteleon' }, { name: 'Snorlax' }],
                bonuses: [],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const enriched = enrichEventWithMeta(cache.events[0], bundledMetaSnapshot, bundledMetaCache);
    expect(enriched.metaSummary.hasPvpGl).toBe(true);
    expect(enriched.metaSummary.hasPvpUl).toBe(true);
    expect(enriched.metaSummary.hasPvpMl).toBe(true);
    expect(enriched.metaSummary.hasPveTop).toBe(true);
    expect(enriched.metaSummary.hasMaxMeta).toBe(true);
    expect(enriched.metaSummary.highlightBadges.length).toBeGreaterThan(0);

    const inteleon = enriched.featuredPokemon.find((p) => p.dexId === 818);
    expect(inteleon.metaBadges.some((b) => /max/i.test(b))).toBe(true);
  });
});

// ============================================================================
// F5 — Offline-First Persistent Event Cache & Sync FSM (6 tests)
// ============================================================================
describe('Tier 1 — F5: Offline-First Persistent Event Cache & Sync FSM', () => {
  it('T1-F5-01: upcomingEventsStore falls back cleanly to bundled snapshot on cold start with empty storage', async () => {
    activeBrowserEnv = installMockBrowserEnv({ initialStorage: {} });
    const { upcomingEventsStore } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    upcomingEventsStore.reloadFromStorage();

    const snap = upcomingEventsStore.getSnapshot();
    expect(snap.schemaVersion).toBe(1);
    expect(snap.isLiveSynced).toBe(false);
    expect(Array.isArray(snap.events)).toBe(true);
    expect(snap.events.length).toBeGreaterThan(0);
    expect(snap.companionFeeds).toBeTruthy();
    expect(snap.companionFeeds.raidsCount).toBeGreaterThan(0);
  });

  it('T1-F5-02: strict React 19 useSyncExternalStore referential stability on getSnapshot and getServerSnapshot', async () => {
    const { upcomingEventsStore } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const a = upcomingEventsStore.getSnapshot();
    const b = upcomingEventsStore.getSnapshot();
    expect(Object.is(a, b)).toBe(true);

    const s1 = upcomingEventsStore.getServerSnapshot();
    const s2 = upcomingEventsStore.getServerSnapshot();
    expect(Object.is(s1, s2)).toBe(true);
  });

  it('T1-F5-03: commitSyncedUpcomingEvents updates snapshot, notifies subscribers once, and persists versioned envelope', async () => {
    activeBrowserEnv = installMockBrowserEnv({ initialStorage: {} });
    const {
      upcomingEventsStore,
      commitSyncedUpcomingEvents,
      normalizeUpcomingEventsPayload,
    } = await loadProjectModule('src/models/events/upcomingEventsModel.js');

    const listener = vi.fn();
    const unsub = upcomingEventsStore.subscribe(listener);

    const syncedPayload = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
      syncedAt: '2026-11-28T21:00:00.000Z',
      isLiveSynced: true,
    });

    commitSyncedUpcomingEvents(syncedPayload);
    unsub();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(upcomingEventsStore.getSnapshot().isLiveSynced).toBe(true);
    expect(upcomingEventsStore.getSnapshot().events[0].id).toBe('december-communityday2026');

    const rawStored = activeBrowserEnv.storage.getItem('pogo_upcoming_events_v1');
    expect(rawStored).toBeTruthy();
    const envelope = JSON.parse(rawStored);
    expect(envelope.__v).toBe(1);
    expect(envelope.data.schemaVersion).toBe(1);
    expect(envelope.data.isLiveSynced).toBe(true);
  });

  it('T1-F5-04: resetUpcomingEventsToBundled clears localStorage, notifies subscribers, and restores bundled snapshot', async () => {
    activeBrowserEnv = installMockBrowserEnv({ initialStorage: {} });
    const {
      upcomingEventsStore,
      commitSyncedUpcomingEvents,
      resetUpcomingEventsToBundled,
      normalizeUpcomingEventsPayload,
    } = await loadProjectModule('src/models/events/upcomingEventsModel.js');

    const syncedPayload = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
      syncedAt: '2026-11-28T21:00:00.000Z',
      isLiveSynced: true,
    });
    commitSyncedUpcomingEvents(syncedPayload);
    expect(activeBrowserEnv.storage.getItem('pogo_upcoming_events_v1')).toBeTruthy();

    const listener = vi.fn();
    const unsub = upcomingEventsStore.subscribe(listener);
    resetUpcomingEventsToBundled();
    unsub();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(activeBrowserEnv.storage.getItem('pogo_upcoming_events_v1')).toBeNull();
    expect(upcomingEventsStore.getSnapshot().isLiveSynced).toBe(false);
  });

  it('T1-F5-05: upcomingEventsSyncReducer executes idle -> syncing -> synced -> idle cycle preserving lastSyncedAt', async () => {
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );

    expect(INITIAL_UPCOMING_SYNC_STATE).toEqual({
      status: 'idle',
      message: null,
      lastSyncedAt: null,
    });

    const syncing = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, {
      type: 'START_SYNC',
    });
    expect(syncing.status).toBe('syncing');
    expect(syncing.message).toBeNull();

    const ts = '2026-11-28T21:15:00.000Z';
    const synced = upcomingEventsSyncReducer(syncing, {
      type: 'SYNC_SUCCESS',
      message: 'Synced 78 events',
      syncedAt: ts,
      lastSyncedAt: ts,
    });
    expect(synced.status).toBe('synced');
    expect(synced.lastSyncedAt).toBe(ts);
    expect(synced.message).toBeTruthy();

    const dismissed = upcomingEventsSyncReducer(synced, { type: 'DISMISS_MESSAGE' });
    expect(dismissed.status).toBe('idle');
    expect(dismissed.message).toBeNull();
    expect(dismissed.lastSyncedAt).toBe(ts);
  });

  it('T1-F5-06: upcomingEventsSyncReducer handles SYNC_OFFLINE and SYNC_ERROR with recovery via DISMISS_MESSAGE and START_SYNC', async () => {
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );

    const offline = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, {
      type: 'SYNC_OFFLINE',
      message: 'Device is offline',
    });
    expect(offline.status).toBe('offline');
    expect(offline.message).toBeTruthy();

    const dismissedOffline = upcomingEventsSyncReducer(offline, { type: 'DISMISS_MESSAGE' });
    expect(dismissedOffline.status).toBe('idle');

    const retrying = upcomingEventsSyncReducer(offline, { type: 'START_SYNC' });
    expect(retrying.status).toBe('syncing');

    const errored = upcomingEventsSyncReducer(retrying, {
      type: 'SYNC_ERROR',
      message: 'HTTP 500',
    });
    expect(errored.status).toBe('error');
    expect(errored.message).toBeTruthy();

    const retryAfterErr = upcomingEventsSyncReducer(errored, { type: 'START_SYNC' });
    expect(retryAfterErr.status).toBe('syncing');
  });
});

// ============================================================================
// F6 — Community Event Tag & Pokémon Name Generator (6 tests)
// ============================================================================
describe('Tier 1 — F6: Community Event Tag & Pokémon Name Generator', () => {
  it('T1-F6-01: generates requested community examples across all 3 TAG_PRESET_STYLES for CD, CDC, DecCD, and Global/NYC GO Fest', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { TAG_PRESET_STYLES, generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const styleIds = extractPresetStyleIds(TAG_PRESET_STYLES);
    expect(styleIds).toEqual(expect.arrayContaining(['community', 'compact', 'namespace']));

    const subsetKeys = [
      'cd-regular',
      'cd-classic',
      'cd-december-recap',
      'go-fest-global',
      'go-fest-inperson-nyc',
    ];
    const events = ALL_22_EVENT_TYPE_FIXTURES.filter((f) => subsetKeys.includes(f.key)).map(
      (f) => f.event
    );
    const cache = normalizeUpcomingEventsPayload({ events }, { pokedex: pokedexData });
    const byId = Object.fromEntries(cache.events.map((e) => [e.id, e]));

    const cd = generateEventTagSuggestions(byId['grookey-community-day-2026']);
    expect(cd.presets.community.tag).toBe('CDay 26');
    expect(cd.presets.compact.tag).toBe('CDay-26');
    expect(cd.presets.namespace.tag).toBe('EV-CD26');

    const cdc = generateEventTagSuggestions(byId['deino-community-day-classic-2026']);
    expect(cdc.presets.community.tag).toBe('CDC 26');
    expect(cdc.presets.compact.tag).toBe('CDC-26');
    expect(cdc.presets.namespace.tag).toBe('EV-CDC26');

    const decCd = generateEventTagSuggestions(byId['december-communityday2026']);
    expect(decCd.presets.community.tag).toBe('DecCD 26');
    expect(decCd.presets.compact.tag).toBe('DecCD-26');
    expect(decCd.presets.namespace.tag).toBe('EV-DecCD26');

    const gfGlobal = generateEventTagSuggestions(byId['pokemon-go-fest-2026-global']);
    const gfNyc = generateEventTagSuggestions(byId['pokemon-go-fest-2026-new-york']);
    expect(gfGlobal.presets.community.tag).toBe('GoFest 26');
    expect(gfGlobal.presets.compact.tag).toBe('GoFest-26');
    expect(gfGlobal.presets.namespace.tag).toMatch(/^EV-GF26[A-Z0-9]*$/);
    expect(gfNyc.presets.community.tag).toMatch(/^GoFest\s+NYC/i);
    expect(gfNyc.presets.compact.tag).toMatch(/^GoFest-NYC26$/i);
    expect(gfNyc.presets.namespace.tag).toBe('EV-GF26NYC');

    // Structural non-overlap guarantee between Global & In-Person GO Fest namespace tags
    const overlapCheck = lintTagName(gfGlobal.presets.namespace.tag, [
      gfNyc.presets.namespace.tag,
    ]);
    expect(overlapCheck.errors).toEqual([]);
    expect(overlapCheck.warnings.filter((w) => w.code === 'PREFIX_OVERLAP')).toEqual([]);
  });

  it('T1-F6-02: covers all 17+ event types with valid, non-empty tags across all 3 presets', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      { events: ALL_22_EVENT_TYPE_FIXTURES.map((f) => f.event) },
      { pokedex: pokedexData }
    );

    const namespaceTags = new Set();
    for (const ev of cache.events) {
      const res = generateEventTagSuggestions(ev);
      assertZeroLintErrors(res, DEFAULT_ENABLED_TAG_NAMES);
      namespaceTags.add(res.presets.namespace.tag);
    }
    expect(namespaceTags.size).toBeGreaterThanOrEqual(17);
  });

  it('T1-F6-03: pokemonNicknames returns up to 6 featured entries all <= 12 chars and trimmed', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'many-spawns-cd-2026',
            name: 'December Community Day 2026',
            eventType: 'community-day',
            extraData: {
              communityday: {
                spawns: [
                  { name: 'Grookey' },
                  { name: 'Pawniard' },
                  { name: 'Dreepy' },
                  { name: 'Frigibax' },
                  { name: 'Vulpix' },
                  { name: 'Scorbunny' },
                  { name: 'Sobble' },
                  { name: 'Tinkatink' },
                ],
                bonuses: [],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const res = generateEventTagSuggestions(cache.events[0]);
    expect(res.pokemonNicknames.length).toBeGreaterThan(0);
    expect(res.pokemonNicknames.length).toBeLessThanOrEqual(6);
    for (const entry of res.pokemonNicknames) {
      expect(entry.speciesName).toBeTruthy();
      expect(Number.isInteger(entry.dexId)).toBe(true);
      expect(entry.nickname.length).toBeLessThanOrEqual(12);
      expect(entry.length).toBe(entry.nickname.length);
      expect(entry.nickname).toBe(entry.nickname.trim());
    }
  });

  it('T1-F6-04: subTags provides actionable variants including CD 26 alternate with 0 lint errors', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const cdRaw = ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'cd-regular').event;
    const cache = normalizeUpcomingEventsPayload({ events: [cdRaw] }, { pokedex: pokedexData });
    const res = generateEventTagSuggestions(cache.events[0]);

    expect(res.subTags.length).toBeGreaterThanOrEqual(2);
    expect(res.subTags.some((s) => s.tag === 'CD 26')).toBe(true);
    for (const sub of res.subTags) {
      expect(sub.hashQuery).toMatch(/^#/);
      expect(sub.lint.valid).toBe(true);
      expect(sub.lint.errors).toEqual([]);
      expect(lintTagName(sub.tag, DEFAULT_ENABLED_TAG_NAMES).errors).toEqual([]);
    }
  });

  it('T1-F6-05: recommendedTaxonomyTags maps strictly to verified 31-tag IDs with dynamic TAG_DEFINITION_BY_ID colors', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const customTagMap = createCustomTagMap({
      op_evocd: { name: 'HoldCD', enabled: true },
    });

    const events = [
      ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'cd-regular').event,
      ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'team-go-rocket').event,
      ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'raid-day-super-mega').event,
      ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'go-fest-inperson-nyc').event,
      ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'max-battles-gmax').event,
      ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'pokestop-showcase').event,
    ];

    const cache = normalizeUpcomingEventsPayload({ events }, { pokedex: pokedexData });
    const byId = Object.fromEntries(cache.events.map((e) => [e.id, e]));

    const cdRecs = generateEventTagSuggestions(byId['grookey-community-day-2026'], {
      tagMap: customTagMap,
    }).recommendedTaxonomyTags;
    const evoCdRec = cdRecs.find((r) => r.tagId === 'op_evocd');
    expect(evoCdRec).toBeTruthy();
    expect(evoCdRec.tagName).toBe('HoldCD');
    expect(evoCdRec.hashQuery).toBe('#holdcd');
    expect(evoCdRec.color).toBe(TAG_DEFINITION_BY_ID.op_evocd.color);

    const rocketRecs = generateEventTagSuggestions(byId['team-go-rocket-takeover-2026'])
      .recommendedTaxonomyTags;
    expect(rocketRecs.some((r) => r.tagId === 'op_tmfrust')).toBe(true);

    const megaRecs = generateEventTagSuggestions(byId['clefable-super-mega-raid-day-2026'])
      .recommendedTaxonomyTags;
    expect(megaRecs.some((r) => r.tagId === 'pve_megawip' || r.tagId === 'op_mega')).toBe(true);

    const nycRecs = generateEventTagSuggestions(byId['pokemon-go-fest-2026-new-york'])
      .recommendedTaxonomyTags;
    expect(nycRecs.some((r) => r.tagId === 'ev_inperson' || r.tagId === 'ev_locbg')).toBe(true);

    const showRecs = generateEventTagSuggestions(byId['pokestop-showcase-2026-12'])
      .recommendedTaxonomyTags;
    expect(showRecs.some((r) => r.tagId === 'op_xxl')).toBe(true);

    expect(cache.events).toHaveLength(6);
    let totalRecs = 0;
    for (const ev of cache.events) {
      const recs = generateEventTagSuggestions(ev).recommendedTaxonomyTags;
      totalRecs += recs.length;
      for (const r of recs) {
        expect(TAG_DEFINITION_BY_ID[r.tagId]).toBeTruthy();
        expect(r.color).toBe(TAG_DEFINITION_BY_ID[r.tagId].color);
      }
    }
    expect(totalRecs).toBeGreaterThan(0);
  });

  it('T1-F6-06: budgetAdvice returns create for flagships/CDs and reuse for recurring/generic events with zero lint errors', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      { events: ALL_22_EVENT_TYPE_FIXTURES.map((f) => f.event) },
      { pokedex: pokedexData }
    );
    const expectedById = Object.fromEntries(
      ALL_22_EVENT_TYPE_FIXTURES.map((f) => [f.event.eventID, f.expectedBudget])
    );

    expect(cache.events).toHaveLength(ALL_22_EVENT_TYPE_FIXTURES.length);
    for (const ev of cache.events) {
      const res = generateEventTagSuggestions(ev);
      expect(res.budgetAdvice.action, `budgetAdvice for ${ev.id}`).toBe(expectedById[ev.id]);
      expect(res.budgetAdvice.headline).toBeTruthy();
      expect(res.budgetAdvice.detail).toBeTruthy();
      assertZeroLintErrors(res);
    }
  });
});

// ============================================================================
// F7 — Context-Aware, Transfer-Safe Event Search Strings (6 tests)
// ============================================================================
describe('Tier 1 — F7: Context-Aware, Transfer-Safe Event Search Strings', () => {
  it('T1-F7-01: generates core discovery recipes with lifecycle age scoping and 0 validator errors/warnings', async () => {
    const { normalizeUpcomingEventsPayload, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
    });
    const activeWindow = filterUpcomingEventsWindow(cache.events, {
      referenceDate: '2026-12-13',
      now: new Date(2026, 11, 13, 15, 0, 0),
    });
    const activeEv = activeWindow.activeNow[0];
    const recipes = buildUpcomingEventSearchStrings(activeEv, {
      referenceDate: '2026-12-13',
      untaggedOnly: true,
    });

    assertAllRecipesValid(recipes);
    const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
    expect(byId['featured-species']).toBeTruthy();
    expect(byId['shiny-bg-grails']).toBeTruthy();
    expect(byId['hundo-high-iv']).toBeTruthy();
    expect(byId['pvp-iv-check']).toBeTruthy();
    expect(byId['featured-species'].query).toMatch(/age\d/);
    expect(byId['featured-species'].speciesIds.length).toBeGreaterThan(0);
  });

  it('T1-F7-02: exclusive-move-evolve omits !@special and age; mega-type-boost emits mega1-3&<types> without !mega or age', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
    });
    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { referenceDate: '2026-12-13' }
    );
    assertAllRecipesValid(recipes);

    const evo = recipes.find((r) => r.id === 'exclusive-move-evolve');
    const mega = recipes.find((r) => r.id === 'mega-type-boost');
    expect(evo).toBeTruthy();
    expect(evo.query).toContain('evolve');
    expect(evo.query).not.toMatch(/!@special/i);
    expect(evo.query).not.toMatch(/\bage\d/i);

    expect(mega).toBeTruthy();
    expect(mega.query).toMatch(/^mega1-3&/i);
    expect(mega.query).not.toMatch(/!mega/i);
    expect(mega.query).not.toMatch(/\bage\d/i);
  });

  it('T1-F7-03: all 5 bonus helper recipes emit accurately when triggered by event signals', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const megaBonusEvent = makeRawScrapedDuckEvent({
      eventID: 'all-bonuses-festival-2026',
      name: 'Wimpod PokéStop Showcase & Team GO Rocket Festival',
      eventType: 'pokestop-showcase',
      extraData: {
        communityday: {
          spawns: [{ name: 'Wimpod' }],
          bonuses: [
            { text: '2× Transfer Candy for transferring Pokémon' },
            { text: '2× Evolve XP for evolving Pokémon' },
            { text: 'Use a Charged TM to remove Frustration from Shadow Pokémon' },
            { text: 'Up to 6 Special Trades per day' },
          ],
        },
      },
    });

    const cache = normalizeUpcomingEventsPayload(
      { events: [megaBonusEvent] },
      { pokedex: pokedexData }
    );
    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { tagMap: createDefaultTagMap(), referenceDate: '2026-12-02' }
    );
    assertAllRecipesValid(recipes);

    const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
    expect(byId['bonus-2x-xfer']?.query).toBe('#op-2xxfer&!favorite');
    expect(byId['bonus-2x-evolve']?.query).toContain('evolve');
    expect(byId['bonus-2x-evolve']?.query).toContain('tradeevolve');
    for (const fodderId of CANDY_12_FODDER_IDS) {
      expect(byId['bonus-2x-evolve'].query).toContain(String(fodderId));
    }
    expect(byId['bonus-rocket-tm']?.query).toBe('shadow&@frustration');
    expect(byId['bonus-showcase-xxl']?.query).toContain('xxl');
    expect(byId['bonus-trades']?.query).toContain('!traded');
    expect(byId['bonus-trades']?.query).toContain('!shadow');
    expect(byId['bonus-trades']?.query).toContain('!fusion');
  });

  it('T1-F7-04: event-tag-lookup emits #<primaryTag.toLowerCase()> without +# or age', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
    });
    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { primaryTag: 'EV-DecCD26', referenceDate: '2026-12-13' }
    );
    assertAllRecipesValid(recipes);

    const tagLookup = recipes.find((r) => r.id === 'event-tag-lookup');
    expect(tagLookup).toBeTruthy();
    expect(tagLookup.query).toBe('#ev-deccd26');
    expect(tagLookup.query).not.toContain('+#');
  });

  it('T1-F7-05: safe-cleanup for wild spawn event has isTrash true, actionMode select-all, all shields, and passes isTrashContext validation', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const wimpodRaw = ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'spotlight-hour').event;
    const cache = normalizeUpcomingEventsPayload({ events: [wimpodRaw] }, { pokedex: pokedexData });
    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { untaggedOnly: true, referenceDate: '2026-12-08' }
    );

    assertAllRecipesValid(recipes);
    const cleanup = recipes.find((r) => r.id === 'safe-cleanup');
    expect(cleanup).toBeTruthy();
    expect(cleanup.isTrash).toBe(true);
    expect(cleanup.actionMode).toBe('select-all');
    for (const token of [
      '@3mov',
      '!favorite',
      '!shiny',
      '!background',
      '!costume',
      '!legendary',
      '!mythical',
      '!ultrabeast',
      '!shadow',
      '!maxmove1-',
      '!@special',
      '2-4attack,0-2defense,0-2hp',
      '1-4attack,1-4defense,1-4hp',
    ]) {
      expect(cleanup.query, `safe-cleanup missing shield "${token}"`).toContain(token);
    }
    expect(validateSearchString(cleanup.query, { isTrashContext: true })).toMatchObject({
      valid: true,
      errors: [],
      warnings: [],
    });

    const { box, grailIds, trashIds } = createEventGrailAndTrashBox({
      dexId: 767,
      familyIds: [767, 768],
      age: 0,
    });
    const matchedIds = new Set(evaluatePogoBox(box, cleanup.query).map((m) => m.id));
    for (const gid of grailIds) {
      expect(matchedIds.has(gid), `Grail casualty ${gid} in T1-F7-05 cleanup`).toBe(false);
    }
    for (const tid of trashIds) {
      expect(matchedIds.has(tid), `Missed trash ${tid} in T1-F7-05 cleanup`).toBe(true);
    }
  });

  it('T1-F7-06: boss-2x-xfer-prep for Raid/Max boss event is non-destructive review with bare tagSuggestion honoring custom tagMap', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const customTagMap = createCustomTagMap({
      op_2xxfer: { name: 'Bin2x', enabled: true },
    });

    const cache = normalizeUpcomingEventsPayload(FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON, {
      pokedex: pokedexData,
    });
    const gmaxEv = cache.events.find((e) => e.id === 'gigantamax-inteleon-max-battle-day-2026');
    const recipes = buildUpcomingEventSearchStrings(
      { ...gmaxEv, status: 'active' },
      { tagMap: customTagMap, referenceDate: '2026-12-05' }
    );

    assertAllRecipesValid(recipes);
    expect(recipes.some((r) => r.isTrash)).toBe(false);

    const prep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
    expect(prep).toBeTruthy();
    expect(prep.isTrash).toBe(false);
    expect(prep.actionMode).toBe('review');
    expect(prep.tagSuggestion).toBe('Bin2x');
    for (const shield of [
      '!favorite',
      '!shiny',
      '!background',
      '!lucky',
      '@3mov',
      '!@special',
      '!adventureeffect',
      '!fusion',
      '!buddy1-',
      '!candyxl',
      '!xxl',
      '!distance100-',
    ]) {
      expect(prep.query, `boss-2x-xfer-prep missing "${shield}"`).toContain(shield);
    }
  });
});

// ============================================================================
// F8 — Live ScrapedDuck Network Service & Workbox NetworkOnly (6 tests)
// ============================================================================
describe('Tier 1 — F8: Live ScrapedDuck Network Service & Workbox NetworkOnly', () => {
  it('T1-F8-01: fetchLiveUpcomingEvents fetches all 5 SCRAPEDUCK_ENDPOINTS with cache no-cache', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );
    const { SCRAPEDUCK_ENDPOINTS } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
      raids: [makeRawLiveRaid()],
      research: [makeRawLiveResearch()],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
    });

    await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });

    const calledUrls = fetchImpl.calls.map((c) => c.url);
    for (const endpoint of Object.values(SCRAPEDUCK_ENDPOINTS)) {
      expect(calledUrls).toContain(endpoint);
    }
    for (const call of fetchImpl.calls) {
      expect(call.init?.cache).toBe('no-cache');
    }
  });

  it('T1-F8-02: fetchLiveUpcomingEvents returns normalized UpcomingEventsCache with isLiveSynced true and companionFeeds', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.events,
      raids: FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.raids,
      research: [makeRawLiveResearch()],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
    });

    const result = await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });
    expect(result.schemaVersion).toBe(1);
    expect(result.isLiveSynced).toBe(true);
    expect(result.source).toContain('ScrapedDuck');
    expect(result.source).toContain('LeekDuck.com');
    expect(result.events).toHaveLength(2);
    expect(result.companionFeeds.raidsCount).toBe(1);
    expect(result.companionFeeds.researchCount).toBe(1);
    expect(result.companionFeeds.eggsCount).toBe(1);
    expect(result.companionFeeds.rocketCount).toBe(1);
  });

  it('T1-F8-03: pure service invariant — fetchLiveUpcomingEvents never mutates upcomingEventsStore or localStorage', async () => {
    activeBrowserEnv = installMockBrowserEnv({ initialStorage: {} });
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );
    const { upcomingEventsStore } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const beforeSnap = upcomingEventsStore.getSnapshot();
    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
    });

    await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });

    expect(Object.is(upcomingEventsStore.getSnapshot(), beforeSnap)).toBe(true);
    expect(activeBrowserEnv.storage.getItem('pogo_upcoming_events_v1')).toBeNull();
  });

  it('T1-F8-04: live { name, image } payloads and cdn.leekduck.com URLs are stripped clean', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.events,
      raids: FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.raids,
      research: [makeRawLiveResearch()],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
    });

    const result = await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });
    expect(JSON.stringify(result).toLowerCase()).not.toContain('cdn.leekduck.com');
    expect(result.companionFeeds.raids[0].types).toEqual(['fairy']);
    expect(result.companionFeeds.raids[0].boostedWeather).toEqual(['cloudy']);
  });

  it('T1-F8-05: vite.config.js sets NetworkOnly for ScrapedDuck and routes live_events_snapshot.json into data-events chunk', () => {
    const viteConfig = readRepoFile('vite.config.js');
    expect(viteConfig).toMatch(
      /\{[^{}]*ScrapedDuck[^{}]*NetworkOnly[^{}]*\}|\{[^{}]*NetworkOnly[^{}]*ScrapedDuck[^{}]*\}/i
    );
    expect(viteConfig).toMatch(/live_events_snapshot[\s\S]{0,160}data-events/);
  });

  it('T1-F8-06: src/architecture.test.js guards ScrapedDuck NetworkOnly and upcomingEventsService imports zero React/controllers/views', () => {
    const archTest = readRepoFile('src/architecture.test.js');
    expect(archTest).toMatch(/ScrapedDuck/i);

    const serviceSource = readRepoFile('src/services/upcomingEventsService.js');
    expect(serviceSource).not.toMatch(/from\s+['"]react/);
    expect(serviceSource).not.toMatch(/from\s+['"][^'"]*controllers/);
    expect(serviceSource).not.toMatch(/from\s+['"][^'"]*views/);
  });
});

// ============================================================================
// F9 — Zero-useEffect Upcoming Events Controller (6 tests)
// ============================================================================
describe('Tier 1 — F9: Zero-useEffect Upcoming Events Controller', () => {
  it('T1-F9-01: zero useEffect/useLayoutEffect in controller and views, and zero services imports in views', () => {
    const ctrlSource = readRepoFile('src/controllers/events/useUpcomingEventsController.js');
    const panelSource = readRepoFile('src/views/events/UpcomingEventsPanel.jsx');
    const cardSource = readRepoFile('src/views/events/UpcomingEventCard.jsx');

    for (const src of [ctrlSource, panelSource, cardSource]) {
      expect(src).not.toMatch(/\buseEffect\b/);
      expect(src).not.toMatch(/\buseLayoutEffect\b/);
    }
    for (const viewSrc of [panelSource, cardSource]) {
      expect(viewSrc).not.toMatch(/from\s+['"][^'"]*services/);
    }
  });

  it('T1-F9-02: SSR probe hydrates bundled snapshot and returns non-empty partitioned buckets at 2026-11-28', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );

    const result = renderHookValue(useUpcomingEventsController, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
    });

    const buckets = extractControllerBuckets(result);
    expect(Array.isArray(buckets.activeNow)).toBe(true);
    expect(Array.isArray(buckets.upcoming14d)).toBe(true);
    expect(Array.isArray(buckets.seasonLong)).toBe(true);
    expect(Array.isArray(buckets.unscheduled)).toBe(true);
    expect(buckets.activeNow.length + buckets.upcoming14d.length).toBeGreaterThan(0);
    expect(buckets.seasonLong.length).toBeGreaterThan(0);
    expect(buckets.unscheduled.length).toBeGreaterThan(0);
  });

  it('T1-F9-03: precomputes tagsByEventId and searchStringsByEventId covering every visible event', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );

    const result = renderHookValue(useUpcomingEventsController, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
    });

    expect(result.tagsByEventId).toBeTruthy();
    expect(result.searchStringsByEventId).toBeTruthy();

    const buckets = extractControllerBuckets(result);
    const visibleEvents = [
      ...(buckets.activeNow || []),
      ...(buckets.upcoming14d || []),
      ...(buckets.unscheduled || []),
    ];
    expect(visibleEvents.length).toBeGreaterThan(0);
    for (const ev of visibleEvents) {
      expect(result.tagsByEventId[ev.id], `Missing tagsByEventId[${ev.id}]`).toBeTruthy();
      expect(
        Array.isArray(result.searchStringsByEventId[ev.id]),
        `Missing searchStringsByEventId[${ev.id}]`
      ).toBe(true);
    }
  });

  it('T1-F9-04: exposes UI filter state, defaults showSeasonLong false, and exposes panelRef cleanup callback', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );

    const result = renderHookValue(useUpcomingEventsController, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
    });

    expect(result.categoryFilter).toBe('all');
    expect(result.searchQuery).toBe('');
    expect(result.tagPreset).toBe('community');
    expect(result.showSeasonLong).toBe(false);
    expect(typeof result.panelRef).toBe('function');
  });

  it('T1-F9-05: controller subscribes to both upcomingEventsStore and metaCacheStore via useSyncExternalStore and enriches via enrichEventWithMeta', () => {
    const ctrlSource = readRepoFile('src/controllers/events/useUpcomingEventsController.js');
    const syncMatches = ctrlSource.match(/\buseSyncExternalStore\s*\(/g) || [];
    expect(syncMatches.length).toBeGreaterThanOrEqual(2);
    expect(ctrlSource).toContain('upcomingEventsStore');
    expect(ctrlSource).toContain('metaCacheStore');
    expect(ctrlSource).toContain('enrichEventWithMeta');
    expect(ctrlSource).toContain('getActiveMetaSnapshot');
  });

  it('T1-F9-06: exposes syncState initialized to idle and a sync action function guarded against offline state', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );
    const ctrlSource = readRepoFile('src/controllers/events/useUpcomingEventsController.js');

    const result = renderHookValue(useUpcomingEventsController, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
    });

    const syncState = extractSyncState(result);
    expect(syncState).toBeTruthy();
    expect(syncState.status).toBe('idle');
    const syncFn = extractSyncHandler(result);
    expect(typeof syncFn).toBe('function');
    expect(ctrlSource).toMatch(/navigator\??\.onLine\s*===\s*false|!\s*navigator\??\.onLine/);
    expect(ctrlSource).toContain('SYNC_OFFLINE');
  });
});

// ============================================================================
// F10 — Infographic Upcoming Events Tab & Hub Integration (6 tests)
// ============================================================================
describe('Tier 1 — F10: Infographic Upcoming Events Tab & Hub Integration', () => {
  it('T1-F10-01: EVENT_HUB_TABS places upcoming first and useEventsHubController defaults activeSubTab to upcoming', async () => {
    const { EVENT_HUB_TABS, useEventsHubController } = await loadProjectModule(
      'src/controllers/useEventsHubController.js'
    );

    expect(EVENT_HUB_TABS[0].id).toBe('upcoming');
    const combinedLabel = `${EVENT_HUB_TABS[0].icon ?? ''} ${EVENT_HUB_TABS[0].label ?? ''}`;
    expect(combinedLabel).toMatch(/upcoming/i);
    expect(combinedLabel).toMatch(/14d/i);

    const hub = renderHookValue(useEventsHubController, {});
    expect(hub.activeSubTab).toBe('upcoming');
  });

  it('T1-F10-02: EventsHubView SSR renders active upcoming tabpanel without hidden, siblings with hidden="until-found", and iOS safe-area sticky offset', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: EventsHubView } = await loadProjectModule(
      'src/views/events/EventsHubView.jsx'
    );
    const hubSource = readRepoFile('src/views/events/EventsHubView.jsx');
    expect(hubSource).toMatch(/hidden=\{[^}]*['"]until-found['"][^}]*\}/);

    const html = renderComponentHtml(EventsHubView, {
      pokemonList: pokedexData,
      customTagMap: createDefaultTagMap(),
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });

    const upcomingTabTag = html.match(/<button[^>]*id="[^"]*-tab-upcoming"[^>]*>/)?.[0] || '';
    expect(upcomingTabTag).toBeTruthy();
    expect(upcomingTabTag).toContain('role="tab"');
    expect(upcomingTabTag).toContain('aria-selected="true"');

    const upcomingPanelTag = html.match(/<div[^>]*id="[^"]*-panel-upcoming"[^>]*>/)?.[0] || '';
    expect(upcomingPanelTag).toBeTruthy();
    expect(upcomingPanelTag).toContain('role="tabpanel"');
    expect(upcomingPanelTag).toMatch(/aria-labelledby="[^"]*-tab-upcoming"/);
    expect(upcomingPanelTag).not.toMatch(/\bhidden\b/);

    // React 19 renderToStaticMarkup serializes hidden="until-found" as hidden=""
    for (const sibling of ['events-db', 'year-slicer', 'community-days', 'meta-sync', 'cnf-combiner']) {
      const siblingTag = html.match(new RegExp(`<div[^>]*id="[^"]*-panel-${sibling}"[^>]*>`))?.[0] || '';
      expect(siblingTag, `Missing sibling panel ${sibling}`).toBeTruthy();
      expect(siblingTag).toMatch(/\bhidden(?:="(?:until-found)?")?/);
    }

    expect(html).toContain('env(safe-area-inset-top');
  });

  it('T1-F10-03: UpcomingEventsPanel SSR renders Live Now, Next 14 Days, Season-Long toggle, Schedule TBA, Companion Drawer, and tag presets', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );

    const html = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });

    expect(html).toMatch(/Live Now/i);
    expect(html).toMatch(/Next 14 Days/i);
    expect(html).toMatch(/Season/i);
    expect(html).toMatch(/TBA/i);
    expect(html).toMatch(/Raid|Research|Egg|Rocket/i);
    expect(html).toMatch(/Community/i);
    expect(html).toMatch(/Compact/i);
  });

  it('T1-F10-04: UpcomingEventsPanel + UpcomingEventCard SSR renders CORS-safe PokeAPI sprites with zero cdn.leekduck.com URLs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );
    const cardSource = readRepoFile('src/views/events/UpcomingEventCard.jsx');
    expect(cardSource.toLowerCase()).not.toContain('cdn.leekduck.com');
    expect(cardSource).toContain('PokemonSprite');

    const html = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });

    expect(html.toLowerCase()).not.toContain('cdn.leekduck.com');
    expect(html).toContain('raw.githubusercontent.com/PokeAPI/sprites');
    expect(html).toMatch(/crossOrigin="anonymous"/i);
  });

  it('T1-F10-05: raw tag and nickname copy buttons use CopyActionButton with syncToDock={false} (never EventCopyChip) and zero ## double-hash', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );
    const cardSource = readRepoFile('src/views/events/UpcomingEventCard.jsx');
    expect(cardSource).not.toContain('EventCopyChip');
    expect(cardSource).toContain('CopyActionButton');
    expect(cardSource).toContain('syncToDock={false}');

    const html = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });

    expect(html).toContain('data-sync-dock="false"');
    expect(html).not.toContain('##');
    const copyButtons = html.match(/<button[^>]*command="--copy"[^>]*>/g) || [];
    expect(copyButtons.length).toBeGreaterThan(0);
    for (const btn of copyButtons) {
      expect(btn).toMatch(/aria-label="[^"]+"/);
    }
  });

  it('T1-F10-06: UpcomingEventsPanel SSR renders ScrapedDuck & LeekDuck.com attribution, >=16px mobile input, touch scope, and #1d7a4d badge contrast', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );
    const panelSource = readRepoFile('src/views/events/UpcomingEventsPanel.jsx');
    const cardSource = readRepoFile('src/views/events/UpcomingEventCard.jsx');

    const html = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });

    const scrapedDuckAnchor = html.match(/<a\b[^>]*href="https:\/\/github\.com\/bigfoott\/ScrapedDuck[^"]*"[^>]*>/i)?.[0] || '';
    const leekDuckAnchor = html.match(/<a\b[^>]*href="https:\/\/leekduck\.com[^"]*"[^>]*>/i)?.[0] || '';
    expect(scrapedDuckAnchor, 'Missing ScrapedDuck attribution link').toBeTruthy();
    expect(leekDuckAnchor, 'Missing LeekDuck attribution link').toBeTruthy();
    for (const anchor of [scrapedDuckAnchor, leekDuckAnchor]) {
      const relMatch = anchor.match(/\brel="([^"]+)"/i);
      expect(relMatch, `Missing rel attribute on ${anchor}`).toBeTruthy();
      expect(relMatch[1]).toMatch(/\bnoopener\b/i);
      expect(relMatch[1]).toMatch(/\bnoreferrer\b/i);
    }

    // Scope >= 16px (`text-base`) specifically to interactive non-readonly inputs & selects
    const controlTags = html.match(/<(?:input|select)\b[^>]*>/gi) || [];
    const interactiveControls = controlTags.filter(
      (tag) =>
        !/\breadonly\b/i.test(tag) &&
        !/\btype="(?:checkbox|radio|hidden)"/i.test(tag)
    );
    expect(interactiveControls.length).toBeGreaterThan(0);
    for (const ctrl of interactiveControls) {
      expect(ctrl, `Mobile control missing >=16px text-base: ${ctrl}`).toMatch(
        /\btext-base\b|text-\[1[6-9]px\]|text-\[2\dpx\]/
      );
    }

    // `.mwg-touch-scope` is applied at the app shell (`src/App.jsx`) or panel root
    expect(
      html.includes('mwg-touch-scope') || readRepoFile('src/App.jsx').includes('mwg-touch-scope')
    ).toBe(true);

    // `#1d7a4d` WCAG-compliant green must be used by UpcomingEventsPanel / UpcomingEventCard itself
    expect(
      panelSource.toLowerCase().includes('#1d7a4d') || cardSource.toLowerCase().includes('#1d7a4d')
    ).toBe(true);
    expect(html.toLowerCase()).toContain('#1d7a4d');
  });
});
