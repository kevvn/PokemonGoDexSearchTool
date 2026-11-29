import { afterEach, describe, expect, it, vi } from 'vitest';
import pokedexData from '../../src/data/pokedex.json';
import bundledMetaCache from '../../src/data/meta_cache.json';
import bundledMetaSnapshot from '../../src/data/meta_snapshot.json';
import {
  commitSyncedMetaCache,
  getActiveMetaSnapshot,
  mergeSyncedPvPokeCache,
  resetMetaCacheToBundled,
} from '../../src/models/metaCacheModel.js';
import { getPixelSpriteUrl } from '../../src/models/spriteUrls.js';
import {
  TAG_DEFINITION_BY_ID,
  createDefaultTagMap,
  lintTagName,
} from '../../src/models/tagModel.js';
import { loadProjectModule, readRepoFile, readRepoJson } from './helpers/moduleLoader.js';
import { installMockBrowserEnv } from './helpers/storageMock.js';
import { renderComponentHtml } from './helpers/ssrProbe.js';
import {
  createEventGrailAndTrashBox,
  createMockMon,
  evaluatePogoBox,
} from './helpers/pogoBoxSimulator.js';
import {
  ALL_22_EVENT_TYPE_FIXTURES,
  DEFAULT_ENABLED_TAG_NAMES,
  FIXTURE_DEC_CD_RECAP_2026,
  FIXTURE_HOSTILE_EDGE_PAYLOAD,
  FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON,
  assertAllRecipesValid,
  assertZeroLintErrors,
  createCustomTagMap,
  createMockFetchForScrapedDuck,
  makeRawLiveEgg,
  makeRawLiveResearch,
  makeRawLiveRocketLineup,
  makeRawScrapedDuckEvent,
} from './helpers/fixtures.js';

let activeBrowserEnv = null;

afterEach(async () => {
  vi.useRealTimers();
  resetMetaCacheToBundled();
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

describe('Tier 3 — Cross-Feature Combinations (F2-F10)', () => {
  it('T3.01: bundled snapshot full pipeline (F2->F3->F4->F6->F7) passes all invariants across every windowed event', async () => {
    const { validateLiveEventsSnapshot } = await loadProjectModule('scripts/fetch_events.js');
    const {
      normalizeUpcomingEventsPayload,
      enrichEventWithMeta,
      filterUpcomingEventsWindow,
    } = await loadProjectModule('src/models/events/upcomingEventsModel.js');
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const committed = readRepoJson('src/data/live_events_snapshot.json');
    expect(validateLiveEventsSnapshot(committed)).toEqual({ valid: true, errors: [] });

    const normalized = normalizeUpcomingEventsPayload(committed, {
      pokedex: pokedexData,
      metaSnapshot: bundledMetaSnapshot,
      metaCache: bundledMetaCache,
    });
    const enrichedEvents = normalized.events.map((ev) =>
      enrichEventWithMeta(ev, bundledMetaSnapshot, bundledMetaCache)
    );
    const windowed = filterUpcomingEventsWindow(enrichedEvents, {
      referenceDate: '2026-11-28',
      now: new Date(2026, 10, 28, 15, 0, 0),
    });

    const allWindowed = [
      ...windowed.activeNow,
      ...windowed.upcoming14d,
      ...windowed.seasonLong,
      ...windowed.unscheduled,
    ];
    expect(allWindowed.length).toBeGreaterThan(5);

    const tagMap = createDefaultTagMap();
    let totalFeatured = 0;
    for (const ev of allWindowed) {
      totalFeatured += ev.featuredPokemon.length;
      for (const mon of ev.featuredPokemon) {
        expect(mon.spriteUrl).toBe(getPixelSpriteUrl(mon.dexId));
        expect(mon.spriteUrl.toLowerCase()).not.toContain('cdn.leekduck.com');
      }

      const tags = generateEventTagSuggestions(ev, { tagMap, referenceDate: '2026-11-28' });
      assertZeroLintErrors(tags, DEFAULT_ENABLED_TAG_NAMES);

      const recipes = buildUpcomingEventSearchStrings(ev, {
        tagMap,
        primaryTag: tags.primary.tag,
        untaggedOnly: true,
        referenceDate: '2026-11-28',
        bufferMode: 'evening-safe',
      });
      assertAllRecipesValid(recipes);
    }
    expect(totalFeatured).toBeGreaterThan(0);

    expect(JSON.stringify(normalized).toLowerCase()).not.toContain('cdn.leekduck.com');
  });

  it('T3.02: dual-shape companion feed equivalence (snapshot flattened vs live ScrapedDuck { name, image })', async () => {
    const { buildLiveEventsSnapshot } = await loadProjectModule('scripts/fetch_events.js');
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    const rawBundle = {
      events: [
        ...FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.events,
        makeRawScrapedDuckEvent({
          eventID: 'tgr-dual-shape',
          name: 'Team GO Rocket Takeover',
          eventType: 'team-go-rocket',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'hatch-dual-shape',
          name: 'Larvesta Hatch Day',
          eventType: 'hatch-day',
        }),
        makeRawScrapedDuckEvent({
          eventID: 'research-dual-shape',
          name: 'Pikachu Research Day',
          eventType: 'research-day',
          extraData: { generic: { hasSpawns: false, hasFieldResearchTasks: true } },
        }),
      ],
      raids: FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON.raids,
      research: [makeRawLiveResearch()],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
    };

    const snapshot = buildLiveEventsSnapshot(rawBundle, {
      generatedAt: '2026-11-28T20:00:00.000Z',
    });
    const fromSnapshot = normalizeUpcomingEventsPayload(snapshot, {
      pokedex: pokedexData,
      syncedAt: '2026-11-28T20:00:00.000Z',
      isLiveSynced: false,
    });

    const fetchImpl = createMockFetchForScrapedDuck(rawBundle);
    const fromLive = await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });

    expect(fromLive.events.map((e) => e.id)).toEqual(fromSnapshot.events.map((e) => e.id));
    expect(fromLive.companionFeeds.raids).toEqual(fromSnapshot.companionFeeds.raids);
    expect(fromLive.companionFeeds.research).toEqual(fromSnapshot.companionFeeds.research);
    expect(fromLive.companionFeeds.eggs).toEqual(fromSnapshot.companionFeeds.eggs);
    expect(fromLive.companionFeeds.rocketLineups).toEqual(fromSnapshot.companionFeeds.rocketLineups);
    expect(JSON.stringify(fromLive).toLowerCase()).not.toContain('cdn.leekduck.com');
    expect(JSON.stringify(fromLive)).not.toMatch(/"image"\s*:/);
  });

  it('T3.03: mixed timestamps -> window partitioning -> year fallback -> lifecycle age scoping', async () => {
    const { normalizeUpcomingEventsPayload, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'active-cd',
            name: 'Grookey Community Day',
            eventType: 'community-day',
            start: '2026-11-28T14:00:00.000',
            end: '2026-11-28T17:00:00.000',
            extraData: { communityday: { spawns: [{ name: 'Grookey' }], bonuses: [] } },
          }),
          makeRawScrapedDuckEvent({
            eventID: 'upcoming-utc-event',
            name: 'GO Battle Weekend',
            eventType: 'go-battle-league',
            start: '2026-12-05T00:00:00.000Z',
            end: '2026-12-06T23:59:59.000Z',
            extraData: { communityday: { spawns: [{ name: 'Wimpod' }], bonuses: [] } },
          }),
          makeRawScrapedDuckEvent({
            eventID: 'long-season-25',
            name: 'Season 25',
            eventType: 'season',
            start: '2026-11-01T10:00:00.000',
            end: '2027-02-01T10:00:00.000',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'raidhour20261125',
            name: 'Deoxys Raid Hour',
            eventType: 'raid-hour',
            start: null,
            end: null,
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const win = filterUpcomingEventsWindow(cache.events, {
      referenceDate: '2026-11-28',
      now: new Date(2026, 10, 28, 15, 0, 0),
    });

    expect(win.activeNow.map((e) => e.id)).toEqual(['active-cd']);
    expect(win.upcoming14d.map((e) => e.id)).toEqual(['upcoming-utc-event']);
    expect(win.seasonLong.map((e) => e.id)).toEqual(['long-season-25']);
    expect(win.unscheduled.map((e) => e.id)).toEqual(['raidhour20261125']);

    const tbaTags = generateEventTagSuggestions(win.unscheduled[0]);
    expect(tbaTags.presets.namespace.tag).toContain('26');
    expect(tbaTags.presets.community.tag).not.toMatch(/null|nan/i);

    const activeRecipes = buildUpcomingEventSearchStrings(win.activeNow[0], {
      primaryTag: 'EV-CD26',
      referenceDate: '2026-11-28',
    });
    const upcomingRecipes = buildUpcomingEventSearchStrings(win.upcoming14d[0], {
      referenceDate: '2026-11-28',
    });
    const tbaRecipes = buildUpcomingEventSearchStrings(win.unscheduled[0], {
      referenceDate: '2026-11-28',
    });

    expect(activeRecipes.find((r) => r.id === 'featured-species').query).toMatch(/age\d/);
    expect(upcomingRecipes.find((r) => r.id === 'featured-species').query).toMatch(/age0/);
    expect(tbaRecipes.find((r) => r.id === 'featured-species').query).not.toMatch(/age\d/);

    for (const prepId of ['exclusive-move-evolve', 'mega-type-boost', 'event-tag-lookup']) {
      const rec = activeRecipes.find((r) => r.id === prepId);
      expect(rec, `Missing expected prep recipe "${prepId}"`).toBeTruthy();
      expect(rec.query).not.toMatch(/\bage\d/i);
    }
  });

  it('T3.04: complex variant species parsing -> family/pre-evo expansion -> mega-type-boost search generation', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'complex-variants-1',
            name: 'Clefable Super Mega Raid Day',
            eventType: 'raid-day',
            extraData: {},
          }),
          makeRawScrapedDuckEvent({
            eventID: 'complex-variants-2',
            name: 'Mixed Species Festival',
            eventType: 'community-day',
            extraData: {
              communityday: {
                spawns: [
                  { name: 'Super Mega Clefable' },
                  { name: 'Porygon2 wearing a scarf' },
                  { name: 'Basculin (White Striped)' },
                  { name: 'Flabébé' },
                  { name: 'Meganium' },
                  { name: 'Yanmega' },
                  { name: 'Mew' },
                  { name: 'Muk' },
                ],
              },
            },
          }),
          makeRawScrapedDuckEvent({
            eventID: 'max-event-day-words',
            name: 'Max Event Day',
            eventType: 'event',
            extraData: {},
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const byId = Object.fromEntries(cache.events.map((e) => [e.id, e]));
    expect(byId['complex-variants-1'].dexIds).toContain(36);
    expect(byId['complex-variants-1'].familyIds).toEqual(expect.arrayContaining([35, 36, 173]));

    const mixed = byId['complex-variants-2'];
    expect(mixed.dexIds).toEqual(expect.arrayContaining([36, 89, 151, 154, 233, 469, 550, 669]));
    expect(mixed.dexIds).not.toContain(137);
    expect(mixed.familyIds).toEqual(expect.arrayContaining([173, 474, 902]));

    for (const nonMegaId of [154, 469]) {
      const entry = mixed.featuredPokemon.find((p) => p.dexId === nonMegaId);
      expect(entry.variantTags.join(' ').toLowerCase()).not.toMatch(/mega/);
    }

    expect(byId['max-event-day-words'].dexIds).toEqual([]);

    const clefRecipes = buildUpcomingEventSearchStrings(
      { ...byId['complex-variants-1'], status: 'active' },
      { referenceDate: '2026-11-28' }
    );
    assertAllRecipesValid(clefRecipes);
    const megaBoost = clefRecipes.find((r) => r.id === 'mega-type-boost');
    expect(megaBoost).toBeTruthy();
    expect(megaBoost.query).toBe('mega1-3&fairy');
  });

  it('T3.05: live metaCacheStore PvPoke sync -> reactive enrichEventWithMeta -> tag & PvP search updates for Bidoof (#399)', async () => {
    activeBrowserEnv = installMockBrowserEnv({ initialStorage: {} });
    const { normalizeUpcomingEventsPayload, enrichEventWithMeta } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'bidoof-raid-day',
            name: 'Bidoof Raid Day',
            eventType: 'raid-day',
            extraData: { raidbattles: { bosses: [{ name: 'Bidoof' }], shinies: [] } },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const beforeEnrich = enrichEventWithMeta(
      cache.events[0],
      getActiveMetaSnapshot(),
      bundledMetaCache
    );
    expect(beforeEnrich.metaSummary.hasPvpGl).toBe(false);

    // Elevate Bidoof (#399) to Rank #1 in Great League via live PvPoke merge
    const liveMeta = mergeSyncedPvPokeCache(
      {
        great_league: [
          {
            speciesId: 'bidoof',
            speciesName: 'Bidoof',
            score: 99.9,
            moveset: ['TAKE_DOWN', 'CRUNCH', 'GRASS_KNOT'],
          },
        ],
        ultra_league: [],
        master_league: [],
      },
      pokedexData
    );
    commitSyncedMetaCache(liveMeta);

    const afterEnrich = enrichEventWithMeta(
      cache.events[0],
      getActiveMetaSnapshot(),
      liveMeta
    );
    expect(afterEnrich.metaSummary.hasPvpGl).toBe(true);
    const bidoofEntry = afterEnrich.featuredPokemon.find((p) => p.dexId === 399);
    expect(bidoofEntry.metaBadges.some((b) => /GL/i.test(b))).toBe(true);

    const tags = generateEventTagSuggestions(afterEnrich);
    expect(tags.recommendedTaxonomyTags.some((t) => t.tagId === 'pvp_gl')).toBe(true);

    const recipes = buildUpcomingEventSearchStrings(
      { ...afterEnrich, status: 'active' },
      { referenceDate: '2026-12-01' }
    );
    assertAllRecipesValid(recipes);
    expect(recipes.find((r) => r.id === 'pvp-iv-check')).toBeTruthy();
  });

  it('T3.06: custom renamed tagMap propagates consistently through F6 taxonomy recommendations and F7 bonus/prep recipes', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const customTagMap = createCustomTagMap({
      op_2xxfer: { name: 'Bin2x', enabled: true },
      tr_spec: { name: 'LuckyBox', enabled: true },
      ev_locbg: { name: 'CityCard', enabled: true },
      op_evocd: { name: 'HoldCD', enabled: true },
    });

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'go-fest-tokyo-custom',
            name: 'Pokémon GO Fest 2026: Tokyo',
            eventType: 'pokemon-go-fest',
            extraData: {
              raidbattles: { bosses: [{ name: 'Zekrom' }], shinies: [] },
              communityday: {
                spawns: [],
                bonuses: [
                  { text: '2× Transfer Candy' },
                  { text: 'Up to 6 Special Trades per day' },
                ],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const ev = { ...cache.events[0], status: 'active' };
    const tags = generateEventTagSuggestions(ev, { tagMap: customTagMap });
    const locBg = tags.recommendedTaxonomyTags.find((t) => t.tagId === 'ev_locbg');
    expect(locBg?.tagName).toBe('CityCard');
    expect(locBg?.hashQuery).toBe('#citycard');
    expect(locBg?.color).toBe(TAG_DEFINITION_BY_ID.ev_locbg.color);

    const recipes = buildUpcomingEventSearchStrings(ev, {
      tagMap: customTagMap,
      referenceDate: '2026-12-01',
    });
    assertAllRecipesValid(recipes);
    expect(recipes.find((r) => r.id === 'bonus-2x-xfer')?.query).toBe('#bin2x&!favorite');
    expect(recipes.find((r) => r.id === 'bonus-trades')?.query).toContain('#luckybox');
    expect(recipes.find((r) => r.id === 'bonus-trades')?.query).toContain('!traded&!shadow&!fusion');
    expect(recipes.find((r) => r.id === 'boss-2x-xfer-prep')?.tagSuggestion).toBe('Bin2x');
  });

  it('T3.07: disabled taxonomy tags omit dependent bonus recipes safely without unguarded fallback', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const disabledMap = createCustomTagMap({
      op_2xxfer: { enabled: false },
      tr_spec: { enabled: false },
      tr_mirror: { enabled: false },
      tr_dist: { enabled: false },
      ev_global: { enabled: false },
    });

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'raid-day-disabled-tags',
            name: 'Regidrago Raid Day',
            eventType: 'raid-day',
            extraData: {
              raidbattles: { bosses: [{ name: 'Regidrago' }], shinies: [] },
              communityday: {
                spawns: [],
                bonuses: [
                  { text: '2× Transfer Candy' },
                  { text: 'Extra Special Trades' },
                ],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const ev = { ...cache.events[0], status: 'active' };
    const tags = generateEventTagSuggestions(ev, { tagMap: disabledMap });
    for (const disabledId of ['op_2xxfer', 'tr_spec', 'tr_mirror', 'tr_dist', 'ev_global']) {
      expect(tags.recommendedTaxonomyTags.some((t) => t.tagId === disabledId)).toBe(false);
    }

    const recipes = buildUpcomingEventSearchStrings(ev, {
      tagMap: disabledMap,
      referenceDate: '2026-12-01',
    });
    assertAllRecipesValid(recipes);
    expect(recipes.find((r) => r.id === 'bonus-2x-xfer')).toBeUndefined();
    expect(recipes.find((r) => r.id === 'bonus-trades')).toBeUndefined();
    expect(recipes.find((r) => r.id === 'boss-2x-xfer-prep')?.tagSuggestion).toBe('OP-2xXfer');
  });

  it('T3.08: cross-preset & cross-event EV-* zero prefix-overlap matrix + pogoBoxSimulator prefix isolation', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      { events: ALL_22_EVENT_TYPE_FIXTURES.map((f) => f.event) },
      { pokedex: pokedexData }
    );

    expect(cache.events).toHaveLength(ALL_22_EVENT_TYPE_FIXTURES.length);
    const resultsById = {};
    for (const ev of cache.events) {
      const tagRes = generateEventTagSuggestions(ev);
      assertZeroLintErrors(tagRes, DEFAULT_ENABLED_TAG_NAMES);
      resultsById[ev.id] = tagRes;

      const recipes = buildUpcomingEventSearchStrings(
        { ...ev, status: 'upcoming' },
        { primaryTag: tagRes.presets.namespace.tag, referenceDate: '2026-11-28' }
      );
      assertAllRecipesValid(recipes);
      const lookup = recipes.find((r) => r.id === 'event-tag-lookup');
      expect(lookup?.query).toBe(`#${tagRes.presets.namespace.tag.toLowerCase()}`);
    }

    // Box simulator prefix isolation proof: #ev-cd26 vs EV-DecCD26, and Global GO Fest vs NYC GO Fest
    const cdTag = resultsById['grookey-community-day-2026'].presets.namespace.tag;
    const decCdTag = resultsById['december-communityday2026'].presets.namespace.tag;
    const gfGlobalTag = resultsById['pokemon-go-fest-2026-global'].presets.namespace.tag;
    const gfNycTag = resultsById['pokemon-go-fest-2026-new-york'].presets.namespace.tag;

    expect(lintTagName(cdTag, [decCdTag]).warnings).toEqual([]);
    expect(lintTagName(gfGlobalTag, [gfNycTag]).warnings).toEqual([]);

    const box = [
      createMockMon({ id: 'cd-mon', dex: 810, tags: [cdTag] }),
      createMockMon({ id: 'deccd-mon', dex: 810, tags: [decCdTag] }),
      createMockMon({ id: 'gf-global-mon', dex: 25, tags: [gfGlobalTag] }),
      createMockMon({ id: 'gf-nyc-mon', dex: 25, tags: [gfNycTag] }),
    ];

    expect(evaluatePogoBox(box, `#${cdTag.toLowerCase()}`).map((m) => m.id)).toEqual(['cd-mon']);
    expect(evaluatePogoBox(box, `#${decCdTag.toLowerCase()}`).map((m) => m.id)).toEqual(['deccd-mon']);
    expect(evaluatePogoBox(box, `#${gfGlobalTag.toLowerCase()}`).map((m) => m.id)).toEqual([
      'gf-global-mon',
    ]);
    expect(evaluatePogoBox(box, `#${gfNycTag.toLowerCase()}`).map((m) => m.id)).toEqual([
      'gf-nyc-mon',
    ]);
  });

  it('T3.09: wild pseudo-legendary CD spawn (rareSpecies false) sweeps trash safely while egg/research scarce exclusives omit isTrash', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cdCache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
    });
    const cdRecipes = buildUpcomingEventSearchStrings(
      { ...cdCache.events[0], status: 'active' },
      { untaggedOnly: true, referenceDate: '2026-12-13' }
    );
    const cleanup = cdRecipes.find((r) => r.id === 'safe-cleanup');
    expect(cleanup?.isTrash).toBe(true);

    for (const [dexId, familyIds] of [
      [624, [624, 625, 983]],
      [885, [885, 886, 887]],
      [996, [996, 997, 998]],
    ]) {
      const { box, grailIds, trashIds } = createEventGrailAndTrashBox({
        dexId,
        familyIds,
        age: 0,
      });
      const matched = evaluatePogoBox(box, cleanup.query);
      const matchedIds = new Set(matched.map((m) => m.id));
      for (const gid of grailIds) {
        expect(matchedIds.has(gid), `Grail casualty ${gid} in wild CD cleanup!`).toBe(false);
      }
      for (const tid of trashIds) {
        expect(matchedIds.has(tid), `Missed expendable trash ${tid} in wild CD cleanup!`).toBe(true);
      }
    }

    // Egg/research scarce exclusive protection
    const scarceCache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'larvesta-egg-event',
            name: 'Larvesta Hatch Day',
            eventType: 'hatch-day',
          }),
        ],
        eggs: [makeRawLiveEgg({ name: 'Larvesta' }), makeRawLiveEgg({ name: 'Salandit' })],
      },
      { pokedex: pokedexData }
    );
    const scarceRecipes = buildUpcomingEventSearchStrings(
      { ...scarceCache.events[0], status: 'active' },
      { referenceDate: '2026-12-01' }
    );
    expect(scarceRecipes.some((r) => r.isTrash)).toBe(false);
  });

  it('T3.10: boss-only Raid/Shadow/Max events omit mass-transfer & shield all invested bosses in pogoBoxSimulator', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'zekrom-raid-hour',
            name: 'Zekrom Raid Hour',
            eventType: 'raid-hour',
            extraData: { raidbattles: { bosses: [{ name: 'Zekrom' }], shinies: [] } },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { untaggedOnly: true, referenceDate: '2026-12-01' }
    );
    assertAllRecipesValid(recipes);
    expect(recipes.some((r) => r.isTrash)).toBe(false);

    const prep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
    expect(prep).toBeTruthy();

    const bossBox = [
      createMockMon({ id: 'boss-trash-2star', dex: 644, atk: 10, def: 10, hp: 10, raid: true }),
      createMockMon({ id: 'boss-shiny', dex: 644, atk: 10, def: 10, hp: 10, shiny: true }),
      createMockMon({ id: 'boss-bg', dex: 644, atk: 10, def: 10, hp: 10, locationbackground: true }),
      createMockMon({ id: 'boss-lucky', dex: 644, atk: 12, def: 12, hp: 12, lucky: true }),
      createMockMon({ id: 'boss-legacy', dex: 644, atk: 10, def: 10, hp: 10, legacyMove: true }),
      createMockMon({ id: 'boss-adv', dex: 644, atk: 10, def: 10, hp: 10, adventureeffect: true }),
      createMockMon({ id: 'boss-fusion', dex: 644, atk: 10, def: 10, hp: 10, fusion: true }),
      createMockMon({ id: 'boss-buddy', dex: 644, atk: 10, def: 10, hp: 10, buddy: 1 }),
      createMockMon({ id: 'boss-xl', dex: 644, atk: 10, def: 10, hp: 10, candyxl: true }),
      createMockMon({ id: 'boss-xxl', dex: 644, atk: 10, def: 10, hp: 10, xxl: true }),
      createMockMon({ id: 'boss-dist', dex: 644, atk: 10, def: 10, hp: 10, distance: 150 }),
      createMockMon({ id: 'boss-fav', dex: 644, atk: 10, def: 10, hp: 10, favorite: true }),
      createMockMon({ id: 'boss-2mov', dex: 644, atk: 10, def: 10, hp: 10, hasSecondMove: true }),
      createMockMon({ id: 'boss-3star', dex: 644, atk: 14, def: 14, hp: 13 }),
    ];

    const matched = evaluatePogoBox(bossBox, prep.query);
    expect(matched.map((m) => m.id)).toEqual(['boss-trash-2star']);
  });

  it('T3.11: exclusive-move Community Day derivation -> op_evocd tag -> Shadow-safe evolution query matches Frustration Shadow pre-evo', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
    });
    const ev = { ...cache.events[0], status: 'active' };

    expect(ev.specialMoves.some((m) => /Kowtow Cleave/i.test(m.moveName))).toBe(true);
    expect(ev.specialMoves.some((m) => /Frenzy Plant/i.test(m.moveName))).toBe(true);
    expect(ev.specialMoves[0].windowNote).toMatch(/9:00/i);

    const tags = generateEventTagSuggestions(ev);
    expect(tags.recommendedTaxonomyTags.some((t) => t.tagId === 'op_evocd')).toBe(true);

    const recipes = buildUpcomingEventSearchStrings(ev, { referenceDate: '2026-12-13' });
    const evo = recipes.find((r) => r.id === 'exclusive-move-evolve');
    expect(evo).toBeTruthy();
    expect(evo.query).not.toMatch(/!@special/i);
    expect(evo.query).not.toMatch(/\bage\d/i);

    const evoBox = [
      createMockMon({
        id: 'shadow-pawniard-frustration',
        dex: 624,
        shadow: true,
        charged1: 'Frustration',
        canEvolve: true,
        age: 180,
      }),
      createMockMon({
        id: 'kingambit-final',
        dex: 983,
        canEvolve: false,
      }),
    ];
    expect(evaluatePogoBox(evoBox, evo.query).map((m) => m.id)).toEqual([
      'shadow-pawniard-frustration',
    ]);
  });

  it('T3.12: live service partial companion-feed degradation -> Sync FSM -> persistent store round-trip', async () => {
    activeBrowserEnv = installMockBrowserEnv({ initialStorage: {} });
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );
    const { upcomingEventsStore, commitSyncedUpcomingEvents } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );

    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
      research: [makeRawLiveResearch()],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
      failEndpoints: { raids: { status: 500 } },
    });

    let fsm = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, { type: 'START_SYNC' });
    expect(fsm.status).toBe('syncing');

    const synced = await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });
    expect(synced.isLiveSynced).toBe(true);
    expect(synced.companionFeeds.raidsCount).toBe(0);
    expect(synced.companionFeeds.researchCount).toBe(1);
    expect(synced.companionFeeds.eggsCount).toBe(1);
    expect(synced.companionFeeds.rocketCount).toBe(1);

    fsm = upcomingEventsSyncReducer(fsm, {
      type: 'SYNC_SUCCESS',
      message: 'Synced',
      syncedAt: synced.syncedAt,
      lastSyncedAt: synced.syncedAt,
    });
    expect(fsm.status).toBe('synced');
    expect(fsm.lastSyncedAt).toBe(synced.syncedAt);

    commitSyncedUpcomingEvents(synced);
    const storedRaw = activeBrowserEnv.storage.getItem('pogo_upcoming_events_v1');
    expect(JSON.parse(storedRaw).__v).toBe(1);

    upcomingEventsStore.reloadFromStorage();
    expect(upcomingEventsStore.getSnapshot().isLiveSynced).toBe(true);
    expect(upcomingEventsStore.getSnapshot().events[0].id).toBe('december-communityday2026');
  });

  it('T3.13: live service fatal failure / timeout / abort -> FSM SYNC_ERROR preserves cache & lastSyncedAt', async () => {
    activeBrowserEnv = installMockBrowserEnv({ initialStorage: {} });
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );
    const {
      upcomingEventsStore,
      commitSyncedUpcomingEvents,
      normalizeUpcomingEventsPayload,
    } = await loadProjectModule('src/models/events/upcomingEventsModel.js');
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );

    const priorTs = '2026-11-28T10:00:00.000Z';
    const priorCache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
      syncedAt: priorTs,
      isLiveSynced: true,
    });
    commitSyncedUpcomingEvents(priorCache);

    let fsm = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, { type: 'START_SYNC' });
    fsm = upcomingEventsSyncReducer(fsm, {
      type: 'SYNC_SUCCESS',
      message: 'Prior sync',
      syncedAt: priorTs,
      lastSyncedAt: priorTs,
    });

    fsm = upcomingEventsSyncReducer(fsm, { type: 'START_SYNC' });
    const dup = upcomingEventsSyncReducer(fsm, { type: 'START_SYNC' });
    expect(Object.is(dup, fsm)).toBe(true);

    // (a) HTTP 500
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: createMockFetchForScrapedDuck({ failEndpoints: { events: { status: 500 } } }),
        pokedex: pokedexData,
      })
    ).rejects.toThrow();

    // (b) Pre-aborted AbortController
    const ac = new AbortController();
    ac.abort();
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: createMockFetchForScrapedDuck({ events: FIXTURE_DEC_CD_RECAP_2026.events }),
        signal: ac.signal,
        pokedex: pokedexData,
      })
    ).rejects.toThrow();

    // (c) Timeout
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: createMockFetchForScrapedDuck({
          events: FIXTURE_DEC_CD_RECAP_2026.events,
          delayMs: 5000,
        }),
        timeoutMs: 20,
        pokedex: pokedexData,
      })
    ).rejects.toThrow();

    fsm = upcomingEventsSyncReducer(fsm, { type: 'SYNC_ERROR', message: 'Sync failed' });
    expect(fsm.status).toBe('error');
    expect(fsm.lastSyncedAt).toBe(priorTs);
    expect(upcomingEventsStore.getSnapshot().syncedAt).toBe(priorTs);
  });

  it('T3.14: corrupted / truncated / wrong-schema localStorage recovers to frozen bundled snapshot for full pipeline', async () => {
    const { upcomingEventsStore, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const corruptPayloads = [
      '{truncated',
      JSON.stringify({ __v: 1, data: { schemaVersion: 99, events: null } }),
      JSON.stringify({ __v: 1, data: { schemaVersion: 1, events: [] } }),
    ];

    for (const bad of corruptPayloads) {
      if (activeBrowserEnv) activeBrowserEnv.restore();
      activeBrowserEnv = installMockBrowserEnv({
        initialStorage: { pogo_upcoming_events_v1: bad },
      });
      upcomingEventsStore.reloadFromStorage();
      const snap = upcomingEventsStore.getSnapshot();
      expect(Object.isFrozen(snap)).toBe(true);
      expect(Object.is(snap, upcomingEventsStore.getSnapshot())).toBe(true);
      expect(snap.isLiveSynced).toBe(false);
      expect(snap.events.length).toBeGreaterThan(0);

      const win = filterUpcomingEventsWindow(snap.events, { referenceDate: '2026-11-28' });
      const sample = win.activeNow[0] || win.upcoming14d[0];
      expect(sample).toBeTruthy();
      const sampleTags = generateEventTagSuggestions(sample);
      assertZeroLintErrors(sampleTags);
      assertAllRecipesValid(
        buildUpcomingEventSearchStrings(sample, {
          primaryTag: sampleTags.primary.tag,
          referenceDate: '2026-11-28',
        })
      );
    }
  });

  it('T3.15: adversarial HTML / XSS / ReDoS / entity-smuggled / hostile-link pipeline defense', async () => {
    const { buildLiveEventsSnapshot, hasHtmlTag, validateLiveEventsSnapshot } =
      await loadProjectModule('scripts/fetch_events.js');
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    // Warm up JIT once before timing ReDoS linear-time bounds
    buildLiveEventsSnapshot({
      events: [makeRawScrapedDuckEvent({ eventID: 'redos-warmup' })],
    });

    const snapStart = Date.now();
    const snap = buildLiveEventsSnapshot(FIXTURE_HOSTILE_EDGE_PAYLOAD, {
      generatedAt: '2026-11-28T20:00:00.000Z',
    });
    expect(validateLiveEventsSnapshot(snap)).toEqual({ valid: true, errors: [] });
    const snapElapsed = Date.now() - snapStart;
    expect(snapElapsed).toBeLessThan(500);

    const normalized = normalizeUpcomingEventsPayload(snap, { pokedex: pokedexData });
    const totalElapsed = Date.now() - snapStart;
    expect(totalElapsed).toBeLessThan(1500);

    const hostileEv = normalized.events.find((e) => e.id === 'hostile-xss-redos-2026');
    expect(hostileEv.name).toContain('CP < 1500 & IV > 90%');
    expect(hostileEv.link).toBe('');
    expect(hasHtmlTag(hostileEv.name)).toBe(false);
    expect(hasHtmlTag(hostileEv.heading)).toBe(false);
    expect(hostileEv.bonuses.length).toBeGreaterThanOrEqual(2);
    for (const b of hostileEv.bonuses) {
      expect(hasHtmlTag(b.text)).toBe(false);
    }
    expect(JSON.stringify(normalized).toLowerCase()).not.toContain('cdn.leekduck.com');

    const hostileTags = generateEventTagSuggestions(hostileEv);
    assertZeroLintErrors(hostileTags);
    assertAllRecipesValid(
      buildUpcomingEventSearchStrings(
        { ...hostileEv, status: 'upcoming' },
        { primaryTag: hostileTags.primary.tag, referenceDate: '2026-11-28' }
      )
    );
  });

  it('T3.16: zero-species placeholder + malformed extraData: null + array promocodes across F2/F3/F6/F7', async () => {
    const { buildLiveEventsSnapshot } = await loadProjectModule('scripts/fetch_events.js');
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const snap = buildLiveEventsSnapshot(FIXTURE_HOSTILE_EDGE_PAYLOAD, {
      generatedAt: '2026-11-28T20:00:00.000Z',
    });
    const normalized = normalizeUpcomingEventsPayload(snap, { pokedex: pokedexData });

    const promoEv = normalized.events.find((e) => e.id === 'hostile-xss-redos-2026');
    expect(promoEv.promoCodes).toEqual(['GOFEST26', 'LUCKY26']);

    const nullExtraEv = normalized.events.find((e) => e.id === 'hostile-cdn-link-null-extra-2026');
    expect(nullExtraEv.dexIds).toEqual([]);
    const tags = generateEventTagSuggestions(nullExtraEv);
    assertZeroLintErrors(tags);
    expect(tags.budgetAdvice.action).toBe('reuse');

    const recipes = buildUpcomingEventSearchStrings(
      { ...nullExtraEv, status: 'upcoming' },
      { primaryTag: tags.primary.tag, referenceDate: '2026-11-28' }
    );
    assertAllRecipesValid(recipes);
    expect(recipes.some((r) => r.id === 'event-tag-lookup')).toBe(true);
    for (const r of recipes) {
      expect(r.query).not.toMatch(/(?:^|[&,])1-9(?:$|[&,])/);
    }
  });

  it('T3.17: untaggedOnly toggle & bufferMode (evening-safe / exact / plus-minus-1) propagation into pogoBoxSimulator', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
    });
    const activeEv = { ...cache.events[0], status: 'active' };

    const miniBox = [
      createMockMon({ id: 'untagged-day0', dex: 810, age: 0, tags: [] }),
      createMockMon({ id: 'tagged-day0', dex: 810, age: 0, tags: ['KEEP-Trophy'] }),
    ];

    for (const bufferMode of ['evening-safe', 'exact', 'plus-minus-1']) {
      for (const untaggedOnly of [true, false]) {
        const recipes = buildUpcomingEventSearchStrings(activeEv, {
          untaggedOnly,
          bufferMode,
          primaryTag: 'EV-DecCD26',
          referenceDate: '2026-12-13',
        });
        assertAllRecipesValid(recipes);

        const featured = recipes.find((r) => r.id === 'featured-species');
        const matched = evaluatePogoBox(miniBox, featured.query).map((m) => m.id);
        if (untaggedOnly) {
          expect(featured.query).toContain('!#');
          expect(matched).toEqual(['untagged-day0']);
        } else {
          expect(featured.query).not.toContain('!#');
          expect(matched).toEqual(['untagged-day0', 'tagged-day0']);
        }

        const evo = recipes.find((r) => r.id === 'exclusive-move-evolve');
        expect(evo.query).not.toMatch(/\bage\d/i);
      }
    }
  });

  it('T3.18: full EventsHubView SSR integration (upcoming default tab #0, hidden="until-found", sticky offset, attribution, CORS sprites)', async () => {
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

    const firstTabMatch = html.match(/<button[^>]*role="tab"[^>]*>/);
    expect(firstTabMatch?.[0]).toContain('-tab-upcoming');
    expect(firstTabMatch?.[0]).toContain('aria-selected="true"');

    const upcomingPanelTag = html.match(/<div[^>]*id="[^"]*-panel-upcoming"[^>]*>/)?.[0] || '';
    expect(upcomingPanelTag).toContain('role="tabpanel"');
    expect(upcomingPanelTag).not.toMatch(/\bhidden\b/);

    // React 19 renderToStaticMarkup serializes hidden="until-found" as hidden=""
    const otherPanels = ['events-db', 'year-slicer', 'community-days', 'meta-sync', 'cnf-combiner'];
    for (const id of otherPanels) {
      const tag = html.match(new RegExp(`<div[^>]*id="[^"]*-panel-${id}"[^>]*>`))?.[0] || '';
      expect(tag, `Missing sibling panel ${id}`).toBeTruthy();
      expect(tag).toMatch(/\bhidden(?:="(?:until-found)?")?/);
    }

    expect(html).toContain('calc(106px+env(safe-area-inset-top,0px))');
    expect(html).toContain('https://github.com/bigfoott/ScrapedDuck');
    expect(html).toContain('https://leekduck.com');
    expect(html.toLowerCase()).not.toContain('cdn.leekduck.com');

    const imgTags = html.match(/<img[^>]*>/gi) || [];
    expect(imgTags.length).toBeGreaterThan(0);
    const nonDataImgs = imgTags.filter((img) => !img.includes('src="data:'));
    expect(nonDataImgs.length).toBeGreaterThan(0);
    for (const img of nonDataImgs) {
      expect(img, `Image missing crossOrigin="anonymous": ${img}`).toMatch(
        /crossOrigin="anonymous"/i
      );
    }
  });

  it('T3.19: UpcomingEventsPanel SSR with custom tagMap (syncToDock=false, zero ##, a11y labels, >=16px inputs, #1d7a4d contrast)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );

    const customTagMap = createCustomTagMap({
      op_2xxfer: { name: 'Bin2x', enabled: true },
      op_evocd: { name: 'HoldCD', enabled: true },
    });

    const html = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: customTagMap,
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });

    expect(html).toContain('data-sync-dock="false"');
    expect(html).not.toContain('##');
    expect(html).toContain('text-base');
    expect(html.toLowerCase()).toContain('#1d7a4d');
    expect(html).toContain('Clefable Super Mega Raid Day');
    expect(html).toContain('raw.githubusercontent.com/PokeAPI/sprites');

    const copyButtons = html.match(/<button[^>]*command="--copy"[^>]*>/gi) || [];
    expect(copyButtons.length).toBeGreaterThan(0);
    for (const btn of copyButtons) {
      expect(btn).toMatch(/aria-label="[^"]+"/);
    }
  });

  it('T3.20: PWA Workbox & MVC contract integration check (NetworkOnly + data-events + zero useEffect + zero cdn.leekduck.com)', () => {
    const viteConfig = readRepoFile('vite.config.js');
    expect(viteConfig).toMatch(
      /\{[^{}]*ScrapedDuck[^{}]*NetworkOnly[^{}]*\}|\{[^{}]*NetworkOnly[^{}]*ScrapedDuck[^{}]*\}/i
    );
    expect(viteConfig).toMatch(/live_events_snapshot[\s\S]{0,160}data-events/);

    const files = [
      'src/services/upcomingEventsService.js',
      'src/controllers/events/useUpcomingEventsController.js',
      'src/views/events/UpcomingEventsPanel.jsx',
      'src/views/events/UpcomingEventCard.jsx',
    ];
    for (const f of files) {
      const src = readRepoFile(f);
      expect(src, `${f} must not use useEffect`).not.toMatch(/\buseEffect\b/);
      expect(src, `${f} must not use useLayoutEffect`).not.toMatch(/\buseLayoutEffect\b/);
      expect(src.toLowerCase(), `${f} must not fetch cdn.leekduck.com`).not.toContain(
        'cdn.leekduck.com'
      );
    }
  });
});
