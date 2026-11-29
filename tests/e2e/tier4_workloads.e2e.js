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
import { loadProjectModule } from './helpers/moduleLoader.js';
import { installMockBrowserEnv } from './helpers/storageMock.js';
import { renderComponentHtml } from './helpers/ssrProbe.js';
import {
  createEventGrailAndTrashBox,
  createMockMon,
  evaluatePogoBox,
} from './helpers/pogoBoxSimulator.js';
import {
  FIXTURE_DEC_CD_RECAP_2026,
  FIXTURE_GO_FEST_GLOBAL_AND_TOKYO_2026,
  FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON,
  FIXTURE_TGR_TAKEOVER,
  FIXTURE_WIMPOD_SPOTLIGHT_2X_XFER,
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

describe('Tier 4 — Real-World Pokémon GO Live-Event Player Journeys (7 Workloads)', () => {
  it('Workload 1: December Community Day Recap Weekend (ingestion -> moves -> tags -> Shadow-safe evo -> 25-mon grail/trash sweep -> SSR)', async () => {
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
    const { default: SearchRecipeCard } = await loadProjectModule(
      'src/views/shared/SearchRecipeCard.jsx'
    );
    const { default: CopyActionButton } = await loadProjectModule(
      'src/views/shared/CopyActionButton.jsx'
    );

    const normalized = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
      metaSnapshot: bundledMetaSnapshot,
      metaCache: bundledMetaCache,
    });
    const enriched = normalized.events.map((ev) =>
      enrichEventWithMeta(ev, bundledMetaSnapshot, bundledMetaCache)
    );
    const windowed = filterUpcomingEventsWindow(enriched, {
      referenceDate: '2026-12-13',
      now: new Date(2026, 11, 13, 15, 30, 0),
    });

    expect(windowed.activeNow).toHaveLength(1);
    const decCd = windowed.activeNow[0];
    expect(decCd.status).toBe('active');
    expect(decCd.isUtcSchedule).toBe(false);
    expect(decCd.dexIds).toEqual(expect.arrayContaining([624, 810, 885, 996]));
    expect(decCd.familyIds).toEqual(
      expect.arrayContaining([624, 625, 983, 810, 811, 812, 885, 886, 887, 996, 997, 998])
    );
    expect(decCd.preEvoIds).toEqual(expect.arrayContaining([624, 625, 810, 811, 885, 886, 996, 997]));
    expect(decCd.specialMoves.some((m) => /Frenzy Plant/i.test(m.moveName))).toBe(true);
    expect(decCd.specialMoves.some((m) => /Kowtow Cleave/i.test(m.moveName))).toBe(true);
    expect(decCd.specialMoves.some((m) => /Glaive Rush/i.test(m.moveName))).toBe(true);
    expect(decCd.specialMoves[0].windowNote).toMatch(/9:00/i);

    // Tag suggestions
    const tags = generateEventTagSuggestions(decCd);
    assertZeroLintErrors(tags);
    expect(tags.presets.community.tag).toBe('DecCD 26');
    expect(tags.presets.compact.tag).toBe('DecCD-26');
    expect(tags.presets.namespace.tag).toBe('EV-DecCD26');
    expect(lintTagName('EV-DecCD26', ['EV-CD26']).warnings).toEqual([]);
    expect(tags.budgetAdvice.action).toBe('create');
    expect(tags.recommendedTaxonomyTags.some((t) => t.tagId === 'op_evocd')).toBe(true);

    // Search recipes
    const recipes = buildUpcomingEventSearchStrings(decCd, {
      primaryTag: tags.presets.namespace.tag,
      untaggedOnly: true,
      referenceDate: '2026-12-13',
      bufferMode: 'evening-safe',
    });
    assertAllRecipesValid(recipes);

    // Shadow-safe exclusive-move evolution proof
    const evoRecipe = recipes.find((r) => r.id === 'exclusive-move-evolve');
    expect(evoRecipe).toBeTruthy();
    const evoBox = [
      createMockMon({
        id: 'shadow-pawniard',
        dex: 624,
        shadow: true,
        charged1: 'Frustration',
        canEvolve: true,
        age: 120,
      }),
      createMockMon({ id: 'grookey-3star', dex: 810, atk: 14, def: 14, hp: 14, canEvolve: true }),
      createMockMon({ id: 'kingambit-evolved', dex: 983, canEvolve: false }),
    ];
    expect(evaluatePogoBox(evoBox, evoRecipe.query).map((m) => m.id)).toEqual([
      'shadow-pawniard',
      'grookey-3star',
    ]);

    // 25+ Pokémon box sweep proof (including non-event Bidoof bystander)
    const cleanup = recipes.find((r) => r.id === 'safe-cleanup');
    expect(cleanup?.isTrash).toBe(true);
    expect(cleanup?.actionMode).toBe('select-all');

    const { box: pawniardBox, grailIds, trashIds } = createEventGrailAndTrashBox({
      dexId: 624,
      familyIds: [624, 625, 983],
      age: 0,
      extraMons: [
        createMockMon({ id: 'dreepy-trash', dex: 885, age: 0, atk: 4, def: 5, hp: 4 }),
        createMockMon({ id: 'frigibax-trash', dex: 996, age: 1, atk: 6, def: 6, hp: 6 }),
        createMockMon({ id: 'grookey-trash', dex: 810, age: 0, atk: 3, def: 4, hp: 3 }),
        createMockMon({ id: 'non-event-bidoof', dex: 399, age: 0, atk: 2, def: 2, hp: 2 }),
      ],
    });
    const swept = evaluatePogoBox(pawniardBox, cleanup.query).map((m) => m.id);
    for (const gid of grailIds) {
      expect(swept).not.toContain(gid);
    }
    expect(swept).not.toContain('non-event-bidoof');
    for (const tid of [...trashIds, 'dreepy-trash', 'frigibax-trash', 'grookey-trash']) {
      expect(swept).toContain(tid);
    }

    // SSR verification for SearchRecipeCard + CopyActionButton(syncToDock=false)
    for (const recipe of recipes) {
      const cardHtml = renderComponentHtml(SearchRecipeCard, {
        badge: recipe.badge,
        title: recipe.title,
        tagSuggestion: recipe.tagSuggestion,
        subtitle: recipe.subtitle,
        searchString: recipe.query,
        speciesIds: recipe.speciesIds,
        onLoadToBar: vi.fn(),
        onSelectSpeciesInGrid: vi.fn(),
      });
      expect(cardHtml).not.toContain('##');
      expect(cardHtml).toMatch(/aria-label="[^"]+"/);
    }

    const tagBtnHtml = renderComponentHtml(CopyActionButton, {
      text: tags.primary.tag,
      syncToDock: false,
      ariaLabel: `Copy tag ${tags.primary.tag}`,
    });
    expect(tagBtnHtml).toContain('data-sync-dock="false"');
    expect(tagBtnHtml).toContain(`aria-label="Copy tag ${tags.primary.tag}"`);
  });

  it('Workload 2: GO Fest Global + In-Person Tokyo Weekend (city detection, Free/Paid bonuses, zero prefix-overlap, custom taxonomy colors)', async () => {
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
      ev_inperson: { name: 'LiveCity', enabled: true },
      ev_locbg: { name: 'CityCard', enabled: true },
      ev_global: { name: 'GlobalBG', enabled: true },
      ev_shbg: { name: 'ShGrail', enabled: true },
      tr_spec: { name: 'SpecTrade', enabled: true },
    });

    const normalized = normalizeUpcomingEventsPayload(FIXTURE_GO_FEST_GLOBAL_AND_TOKYO_2026, {
      pokedex: pokedexData,
    });
    const globalEv = normalized.events.find((e) => e.id === 'pokemon-go-fest-2026-global');
    const tokyoEv = normalized.events.find((e) => e.id === 'pokemon-go-fest-2026-tokyo');

    expect(globalEv.isInPerson).toBe(false);
    expect(tokyoEv.isInPerson).toBe(true);
    expect(tokyoEv.inPersonCity).toMatch(/Tokyo/i);
    expect(globalEv.hasBackgroundLikely).toBe(true);
    expect(tokyoEv.hasBackgroundLikely).toBe(true);

    // Free vs Paid bonuses + disclaimers
    expect(globalEv.bonuses.some((b) => b.tier === 'free')).toBe(true);
    expect(globalEv.bonuses.some((b) => b.tier === 'paid')).toBe(true);
    expect(globalEv.bonusDisclaimers.length).toBeGreaterThan(0);

    // Tags + box prefix isolation
    const globalTags = generateEventTagSuggestions(globalEv, { tagMap: customTagMap });
    const tokyoTags = generateEventTagSuggestions(tokyoEv, { tagMap: customTagMap });
    assertZeroLintErrors(globalTags);
    assertZeroLintErrors(tokyoTags);

    expect(globalTags.presets.community.tag).toBe('GoFest 26');
    expect(globalTags.presets.compact.tag).toBe('GoFest-26');
    expect(globalTags.presets.namespace.tag).toMatch(/^EV-GF26[A-Z0-9]*$/);
    expect(tokyoTags.presets.community.tag).toMatch(/^GoFest\s+TYO/i);
    expect(tokyoTags.presets.compact.tag).toMatch(/^GoFest-TYO26$/i);
    expect(tokyoTags.presets.namespace.tag).toBe('EV-GF26TYO');

    expect(
      lintTagName(globalTags.presets.namespace.tag, [tokyoTags.presets.namespace.tag]).warnings
    ).toEqual([]);

    const goFestBox = [
      createMockMon({ id: 'global-pika', dex: 25, tags: [globalTags.presets.namespace.tag] }),
      createMockMon({ id: 'tokyo-zekrom', dex: 644, tags: [tokyoTags.presets.namespace.tag] }),
    ];
    expect(
      evaluatePogoBox(goFestBox, `#${globalTags.presets.namespace.tag.toLowerCase()}`).map(
        (m) => m.id
      )
    ).toEqual(['global-pika']);
    expect(
      evaluatePogoBox(goFestBox, `#${tokyoTags.presets.namespace.tag.toLowerCase()}`).map(
        (m) => m.id
      )
    ).toEqual(['tokyo-zekrom']);

    // Custom taxonomy names with canonical TAG_DEFINITION_BY_ID colors
    const tokyoRecs = Object.fromEntries(
      tokyoTags.recommendedTaxonomyTags.map((r) => [r.tagId, r])
    );
    expect(tokyoRecs.ev_inperson?.tagName).toBe('LiveCity');
    expect(tokyoRecs.ev_inperson?.color).toBe(TAG_DEFINITION_BY_ID.ev_inperson.color);
    expect(tokyoRecs.ev_locbg?.tagName).toBe('CityCard');
    expect(tokyoRecs.ev_locbg?.color).toBe(TAG_DEFINITION_BY_ID.ev_locbg.color);

    const globalRecs = Object.fromEntries(
      globalTags.recommendedTaxonomyTags.map((r) => [r.tagId, r])
    );
    expect(globalRecs.ev_global?.tagName).toBe('GlobalBG');
    expect(globalRecs.ev_global?.color).toBe(TAG_DEFINITION_BY_ID.ev_global.color);
    expect(globalRecs.ev_shbg?.tagName).toBe('ShGrail');
    expect(globalRecs.ev_shbg?.color).toBe(TAG_DEFINITION_BY_ID.ev_shbg.color);

    // Trade query untradeable safety proof
    const globalRecipes = buildUpcomingEventSearchStrings(
      { ...globalEv, status: 'active' },
      { tagMap: customTagMap, referenceDate: '2026-06-27' }
    );
    assertAllRecipesValid(globalRecipes);
    const trades = globalRecipes.find((r) => r.id === 'bonus-trades');
    expect(trades).toBeTruthy();
    expect(trades.query).toContain('#spectrade');

    const tradeBox = [
      createMockMon({ id: 'valid-spec', dex: 25, tags: ['SpecTrade'] }),
      createMockMon({ id: 'already-traded', dex: 25, tags: ['SpecTrade'], traded: true }),
      createMockMon({ id: 'shadow-blocked', dex: 25, tags: ['SpecTrade'], shadow: true }),
      createMockMon({ id: 'fusion-blocked', dex: 800, tags: ['SpecTrade'], fusion: true }),
    ];
    expect(evaluatePogoBox(tradeBox, trades.query).map((m) => m.id)).toEqual(['valid-spec']);

    // Zero cdn.leekduck.com & valid PokeAPI sprites
    expect(JSON.stringify(normalized).toLowerCase()).not.toContain('cdn.leekduck.com');
    expect(globalEv.featuredPokemon.length).toBeGreaterThan(0);
    expect(tokyoEv.featuredPokemon.length).toBeGreaterThan(0);
    for (const mon of [...globalEv.featuredPokemon, ...tokyoEv.featuredPokemon]) {
      expect(mon.spriteUrl).toBe(getPixelSpriteUrl(mon.dexId));
    }
  });

  it('Workload 3: Clefable Super Mega Raid Day + Gigantamax Inteleon Max Battle Day (variants, live raid CP, Mega boost, boss protection)', async () => {
    const { normalizeUpcomingEventsPayload, enrichEventWithMeta } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const normalized = normalizeUpcomingEventsPayload(
      FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON,
      { pokedex: pokedexData }
    );
    const clefEv = enrichEventWithMeta(
      normalized.events.find((e) => e.id === 'clefable-super-mega-raid-day-2026'),
      bundledMetaSnapshot,
      bundledMetaCache
    );
    const gmaxEv = enrichEventWithMeta(
      normalized.events.find((e) => e.id === 'gigantamax-inteleon-max-battle-day-2026'),
      bundledMetaSnapshot,
      bundledMetaCache
    );

    // Variant + family + companion raid CP enrichment
    expect(clefEv.dexIds).toContain(36);
    expect(clefEv.familyIds).toEqual([35, 36, 173]);
    expect(clefEv.raidDetails.length).toBeGreaterThan(0);
    expect(clefEv.raidDetails[0].types).toEqual(['fairy']);
    expect(clefEv.raidDetails[0].boostedWeather).toEqual(['cloudy']);
    expect(clefEv.raidDetails[0].combatPower.normal.max).toBe(1392);
    expect(JSON.stringify(clefEv).toLowerCase()).not.toContain('cdn.leekduck.com');

    expect(gmaxEv.dexIds).toContain(818);
    expect(gmaxEv.familyIds).toEqual([816, 817, 818]);
    expect(gmaxEv.metaSummary.hasMaxMeta).toBe(true);
    expect(clefEv.metaSummary.hasPvpGl).toBe(true);
    expect(clefEv.metaSummary.hasPveTop).toBe(true);

    // Tags
    const clefTags = generateEventTagSuggestions(clefEv);
    const gmaxTags = generateEventTagSuggestions(gmaxEv);
    assertZeroLintErrors(clefTags);
    assertZeroLintErrors(gmaxTags);
    expect(clefTags.presets.community.tag).toBe('SMega 26');
    expect(clefTags.presets.compact.tag).toBe('SMega-26');
    expect(clefTags.presets.namespace.tag).toBe('EV-SMega26');
    expect(clefTags.budgetAdvice.action).toBe('reuse');
    expect(clefTags.recommendedTaxonomyTags.some((r) => r.tagId === 'pve_megawip' || r.tagId === 'op_mega')).toBe(true);

    expect(gmaxTags.presets.community.tag).toBe('GMax 26');
    expect(gmaxTags.presets.compact.tag).toBe('GMax-26');
    expect(gmaxTags.presets.namespace.tag).toBe('EV-GMax26');
    expect(gmaxTags.budgetAdvice.action).toBe('reuse');
    expect(gmaxTags.recommendedTaxonomyTags.some((r) => r.tagId === 'max_atk' || r.tagId === 'max_wip')).toBe(true);

    // Mega boost query execution
    const clefRecipes = buildUpcomingEventSearchStrings(
      { ...clefEv, status: 'active' },
      { untaggedOnly: true, referenceDate: '2026-11-28' }
    );
    const gmaxRecipes = buildUpcomingEventSearchStrings(
      { ...gmaxEv, status: 'active' },
      { untaggedOnly: true, referenceDate: '2026-12-05' }
    );
    assertAllRecipesValid(clefRecipes);
    assertAllRecipesValid(gmaxRecipes);

    const clefMega = clefRecipes.find((r) => r.id === 'mega-type-boost');
    const gmaxMega = gmaxRecipes.find((r) => r.id === 'mega-type-boost');
    expect(clefMega?.query).toBe('mega1-3&fairy');
    expect(gmaxMega?.query).toBe('mega1-3&water');

    const megaBox = [
      createMockMon({ id: 'mega-gardevoir-lv2', dex: 282, types: ['psychic', 'fairy'], megaCapable: true, megaLevel: 2 }),
      createMockMon({ id: 'mega-swampert-lv3', dex: 260, types: ['water', 'ground'], megaCapable: true, megaLevel: 3 }),
      createMockMon({ id: 'non-mega-clefable', dex: 36, types: ['fairy'], megaCapable: false }),
      createMockMon({ id: 'mega-charizard-lv0', dex: 6, types: ['fire', 'flying'], megaCapable: true, megaLevel: 0 }),
    ];
    expect(evaluatePogoBox(megaBox, clefMega.query).map((m) => m.id)).toEqual(['mega-gardevoir-lv2']);
    expect(evaluatePogoBox(megaBox, gmaxMega.query).map((m) => m.id)).toEqual(['mega-swampert-lv3']);

    // Boss-only zero isTrash & protected boss-2x-xfer-prep proof
    expect(clefRecipes.some((r) => r.isTrash)).toBe(false);
    expect(gmaxRecipes.some((r) => r.isTrash)).toBe(false);

    const gmaxPrep = gmaxRecipes.find((r) => r.id === 'boss-2x-xfer-prep');
    expect(gmaxPrep?.actionMode).toBe('review');
    expect(gmaxPrep?.isTrash).toBe(false);
    expect(gmaxPrep?.tagSuggestion).toBe('OP-2xXfer');

    const inteleonBossBox = [
      createMockMon({ id: 'expendable-gmax', dex: 818, atk: 10, def: 10, hp: 10, gigantamax: true }),
      createMockMon({ id: 'shiny-gmax', dex: 818, atk: 10, def: 10, hp: 10, shiny: true, gigantamax: true }),
      createMockMon({ id: 'bg-gmax', dex: 818, atk: 10, def: 10, hp: 10, specialbackground: true, gigantamax: true }),
      createMockMon({ id: 'xl-gmax', dex: 818, atk: 10, def: 10, hp: 10, candyxl: true, gigantamax: true }),
      createMockMon({ id: '2mov-gmax', dex: 818, atk: 10, def: 10, hp: 10, hasSecondMove: true, gigantamax: true }),
    ];
    expect(evaluatePogoBox(inteleonBossBox, gmaxPrep.query).map((m) => m.id)).toEqual([
      'expendable-gmax',
    ]);
  });

  it('Workload 4: Wimpod Spotlight Hour (2x Transfer Candy, upcoming->active transition, #op-2xxfer&!favorite, wild cleanup safety)', async () => {
    const { normalizeUpcomingEventsPayload, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const normalized = normalizeUpcomingEventsPayload(FIXTURE_WIMPOD_SPOTLIGHT_2X_XFER, {
      pokedex: pokedexData,
    });

    // Upcoming preview on Dec 5
    const previewWin = filterUpcomingEventsWindow(normalized.events, {
      referenceDate: '2026-12-05',
      now: new Date(2026, 11, 5, 12, 0, 0),
    });
    expect(previewWin.upcoming14d).toHaveLength(1);
    const previewEv = previewWin.upcoming14d[0];

    // Live active on Dec 8 at 18:20
    const liveWin = filterUpcomingEventsWindow(normalized.events, {
      referenceDate: '2026-12-08',
      now: new Date(2026, 11, 8, 18, 20, 0),
    });
    expect(liveWin.activeNow).toHaveLength(1);
    const liveEv = liveWin.activeNow[0];

    // Tags
    const tags = generateEventTagSuggestions(liveEv);
    assertZeroLintErrors(tags);
    expect(tags.presets.community.tag).toBe('SpotHr 26');
    expect(tags.presets.compact.tag).toBe('SpotHr-26');
    expect(tags.presets.namespace.tag).toBe('EV-Spot26');
    expect(tags.budgetAdvice.action).toBe('reuse');
    const xferRec = tags.recommendedTaxonomyTags.find((r) => r.tagId === 'op_2xxfer');
    expect(xferRec).toBeTruthy();
    expect(xferRec.color).toBe(TAG_DEFINITION_BY_ID.op_2xxfer.color);

    // Search recipes (preview vs live)
    const previewRecipes = buildUpcomingEventSearchStrings(previewEv, {
      referenceDate: '2026-12-05',
      untaggedOnly: true,
    });
    const liveRecipes = buildUpcomingEventSearchStrings(liveEv, {
      referenceDate: '2026-12-08',
      untaggedOnly: true,
    });
    assertAllRecipesValid(previewRecipes);
    assertAllRecipesValid(liveRecipes);

    expect(previewRecipes.find((r) => r.id === 'featured-species').subtitle).toMatch(/during\/after/i);
    expect(liveRecipes.find((r) => r.id === 'featured-species').query).toContain('age0');

    // 2x Transfer Candy query proof
    const xferQuery = liveRecipes.find((r) => r.id === 'bonus-2x-xfer');
    expect(xferQuery?.query).toBe('#op-2xxfer&!favorite');
    const xferBox = [
      createMockMon({ id: 'raid-leftover', dex: 644, tags: ['OP-2xXfer'], favorite: false }),
      createMockMon({ id: 'fav-legendary', dex: 644, tags: ['OP-2xXfer'], favorite: true }),
    ];
    expect(evaluatePogoBox(xferBox, xferQuery.query).map((m) => m.id)).toEqual(['raid-leftover']);

    // Wild Wimpod cleanup safety proof
    const cleanup = liveRecipes.find((r) => r.id === 'safe-cleanup');
    expect(cleanup?.isTrash).toBe(true);
    const { box, grailIds, trashIds } = createEventGrailAndTrashBox({
      dexId: 767,
      familyIds: [767, 768],
      age: 0,
    });
    const swept = evaluatePogoBox(box, cleanup.query).map((m) => m.id);
    for (const gid of grailIds) {
      expect(swept).not.toContain(gid);
    }
    for (const tid of trashIds) {
      expect(swept).toContain(tid);
    }
  });

  it('Workload 5: Team GO Rocket Takeover (reserved keyword disambiguation, rocketLineups, shadow&@frustration, zero Shadow transfer)', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const normalized = normalizeUpcomingEventsPayload(FIXTURE_TGR_TAKEOVER, {
      pokedex: pokedexData,
      syncedAt: '2026-12-03T12:00:00.000Z',
    });
    const tgrEv = { ...normalized.events[0], status: 'active' };

    expect(tgrEv.rocketLineups.length).toBeGreaterThanOrEqual(4);
    expect(tgrEv.rocketLineups.find((r) => r.name === 'Giovanni')?.type).toBe('');
    expect(JSON.stringify(tgrEv).toLowerCase()).not.toContain('cdn.leekduck.com');

    const tags = generateEventTagSuggestions(tgrEv);
    assertZeroLintErrors(tags);
    expect(tags.presets.community.tag).toBe('TGR 26');
    expect(tags.presets.compact.tag).toBe('TGR-26');
    expect(tags.presets.namespace.tag).toBe('EV-TGR26');
    const frustRec = tags.recommendedTaxonomyTags.find((r) => r.tagId === 'op_tmfrust');
    expect(frustRec).toBeTruthy();
    expect(frustRec.color).toBe(TAG_DEFINITION_BY_ID.op_tmfrust.color);

    const recipes = buildUpcomingEventSearchStrings(tgrEv, { referenceDate: '2026-12-03' });
    assertAllRecipesValid(recipes);
    expect(recipes.some((r) => r.isTrash)).toBe(false);

    const tmRecipe = recipes.find((r) => r.id === 'bonus-rocket-tm');
    expect(tmRecipe?.query).toBe('shadow&@frustration');

    const rocketBox = [
      createMockMon({ id: 'shadow-zekrom-frust', dex: 644, shadow: true, charged1: 'Frustration' }),
      createMockMon({ id: 'shadow-swinub-frust', dex: 220, shadow: true, charged1: 'Frustration' }),
      createMockMon({ id: 'shadow-mamoswine-tmed', dex: 473, shadow: true, charged1: 'Avalanche' }),
      createMockMon({ id: 'purified-sableye', dex: 302, purified: true, charged1: 'Return' }),
    ];
    expect(evaluatePogoBox(rocketBox, tmRecipe.query).map((m) => m.id)).toEqual([
      'shadow-zekrom-frust',
      'shadow-swinub-frust',
    ]);
  });

  it('Workload 6: Offline Subway Play (corrupted storage fallback -> offline guard -> partial-failure sync recovery -> EventsHubView SSR)', async () => {
    activeBrowserEnv = installMockBrowserEnv({
      initialStorage: { pogo_upcoming_events_v1: '{"__v":1,"data":BROKEN' },
      onLine: false,
    });

    const { upcomingEventsStore, commitSyncedUpcomingEvents } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );
    const { default: EventsHubView } = await loadProjectModule(
      'src/views/events/EventsHubView.jsx'
    );
    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );

    // 1. Subway cold start recovers cleanly from corrupted storage
    upcomingEventsStore.reloadFromStorage();
    const bundledSnap = upcomingEventsStore.getSnapshot();
    expect(Object.isFrozen(bundledSnap)).toBe(true);
    expect(bundledSnap.isLiveSynced).toBe(false);
    expect(bundledSnap.events.length).toBeGreaterThanOrEqual(50);

    // 2. Offline tap dispatches SYNC_OFFLINE without throwing
    expect(globalThis.navigator.onLine).toBe(false);
    let fsm = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, {
      type: 'SYNC_OFFLINE',
      message: 'Offline mode — showing bundled schedule',
    });
    expect(fsm.status).toBe('offline');
    expect(fsm.lastSyncedAt).toBeNull();

    // 3. Reconnect above ground with partial companion failure (raids HTTP 500)
    activeBrowserEnv.setOnLine(true);
    expect(globalThis.navigator.onLine).toBe(true);

    fsm = upcomingEventsSyncReducer(fsm, { type: 'START_SYNC' });
    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
      research: [makeRawLiveResearch()],
      eggs: [makeRawLiveEgg()],
      rocketLineups: [makeRawLiveRocketLineup()],
      failEndpoints: { raids: { status: 500 } },
    });

    const liveCache = await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });
    fsm = upcomingEventsSyncReducer(fsm, {
      type: 'SYNC_SUCCESS',
      message: 'Live sync succeeded',
      syncedAt: liveCache.syncedAt,
      lastSyncedAt: liveCache.syncedAt,
    });
    commitSyncedUpcomingEvents(liveCache);

    expect(fsm.status).toBe('synced');
    expect(liveCache.isLiveSynced).toBe(true);
    expect(liveCache.companionFeeds.raidsCount).toBe(0);
    expect(liveCache.companionFeeds.researchCount).toBeGreaterThan(0);
    expect(liveCache.companionFeeds.eggsCount).toBeGreaterThan(0);
    expect(liveCache.companionFeeds.rocketCount).toBeGreaterThan(0);

    // Verify persistence round-trip
    upcomingEventsStore.reloadFromStorage();
    expect(upcomingEventsStore.getSnapshot().isLiveSynced).toBe(true);
    expect(upcomingEventsStore.getSnapshot().events[0].id).toBe('december-communityday2026');

    // 4. Full SSR verification of EventsHubView & UpcomingEventsPanel
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const hubHtml = renderComponentHtml(EventsHubView, {
      pokemonList: pokedexData,
      customTagMap: createDefaultTagMap(),
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });
    const upcomingTabTag = hubHtml.match(/<button[^>]*id="[^"]*-tab-upcoming"[^>]*>/)?.[0] || '';
    expect(upcomingTabTag).toBeTruthy();
    expect(upcomingTabTag).toContain('aria-selected="true"');
    expect(hubHtml).toContain('https://github.com/bigfoott/ScrapedDuck');
    expect(hubHtml).toContain('https://leekduck.com');
    expect(hubHtml.toLowerCase()).not.toContain('cdn.leekduck.com');

    const panelHtml = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });
    expect(panelHtml).toContain('raw.githubusercontent.com/PokeAPI/sprites');
    expect(panelHtml).toMatch(/crossOrigin="anonymous"/i);
  });

  it('Workload 7: Custom User Taxonomy + Live Meta Sync Reactivity (Bidoof GL elevation -> tags -> searches -> panel SSR)', async () => {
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
    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );

    const customTagMap = createCustomTagMap({
      op_2xxfer: { name: 'Bin2x', enabled: true },
      op_evocd: { name: 'HoldCD', enabled: true },
      tr_dist: { enabled: false },
      op_purify1k: { enabled: true },
    });

    const bidoofEventRaw = makeRawScrapedDuckEvent({
      eventID: 'bidoof-community-day-2026',
      name: 'Bidoof Community Day',
      eventType: 'community-day',
      start: '2026-12-06T14:00:00.000',
      end: '2026-12-06T17:00:00.000',
      extraData: {
        communityday: {
          spawns: [{ name: 'Bidoof' }],
          bonuses: [
            { text: '2× Transfer Candy' },
            { text: 'Up to 3 Special Trades' },
          ],
        },
      },
    });

    const normalized = normalizeUpcomingEventsPayload(
      { events: [bidoofEventRaw] },
      { pokedex: pokedexData }
    );

    // Before live PvPoke sync: Bidoof is NOT in GL Top 100
    const before = enrichEventWithMeta(
      normalized.events[0],
      getActiveMetaSnapshot(),
      bundledMetaCache
    );
    expect(before.metaSummary.hasPvpGl).toBe(false);

    // Live PvPoke sync elevates Bidoof (#399) to Rank #1 GL
    const liveMeta = mergeSyncedPvPokeCache(
      {
        great_league: [
          {
            speciesId: 'bidoof',
            speciesName: 'Bidoof',
            score: 100,
            moveset: ['TAKE_DOWN', 'CRUNCH', 'HYPER_FANG'],
          },
        ],
        ultra_league: [],
        master_league: [],
      },
      pokedexData
    );
    commitSyncedMetaCache(liveMeta);

    const after = enrichEventWithMeta(normalized.events[0], getActiveMetaSnapshot(), liveMeta);
    expect(after.metaSummary.hasPvpGl).toBe(true);
    expect(
      after.featuredPokemon.find((p) => p.dexId === 399)?.metaBadges.some((b) => /GL/i.test(b))
    ).toBe(true);

    // Custom taxonomy propagation
    const tags = generateEventTagSuggestions(after, { tagMap: customTagMap });
    assertZeroLintErrors(tags);
    const recById = Object.fromEntries(tags.recommendedTaxonomyTags.map((r) => [r.tagId, r]));
    expect(recById.pvp_gl).toBeTruthy();
    expect(recById.op_evocd?.tagName).toBe('HoldCD');
    expect(recById.op_2xxfer?.tagName).toBe('Bin2x');
    expect(recById.tr_dist).toBeUndefined();

    const recipes = buildUpcomingEventSearchStrings(
      { ...after, status: 'active' },
      { tagMap: customTagMap, referenceDate: '2026-12-06' }
    );
    assertAllRecipesValid(recipes);
    expect(recipes.find((r) => r.id === 'bonus-2x-xfer')?.query).toBe('#bin2x&!favorite');
    expect(recipes.find((r) => r.id === 'pvp-iv-check')).toBeTruthy();
    const trades = recipes.find((r) => r.id === 'bonus-trades');
    expect(trades).toBeTruthy();
    expect(trades.query).toContain('#tr-spec');
    expect(trades.query).toContain('#tr-mirror');
    expect(trades.query).not.toContain('#tr-dist');
    expect(trades.query).toContain('!traded&!shadow&!fusion');

    // UpcomingEventsPanel SSR with customTagMap
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const panelHtml = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: customTagMap,
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });
    expect(panelHtml).toContain('data-sync-dock="false"');
    expect(panelHtml).not.toContain('##');
  });
});
