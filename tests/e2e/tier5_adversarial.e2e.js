import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pokedexData from '../../src/data/pokedex.json';
import bundledMetaSnapshot from '../../src/data/meta_snapshot.json';
import { FALLBACK_SPRITE } from '../../src/models/spriteUrls.js';
import { createDefaultTagMap } from '../../src/models/tagModel.js';
import { validateSearchString } from '../../src/models/searchEngine.js';
import { loadProjectModule, readRepoFile, readRepoJson } from './helpers/moduleLoader.js';
import { installMockBrowserEnv } from './helpers/storageMock.js';
import { renderComponentHtml, renderHookValue } from './helpers/ssrProbe.js';
import { createMockMon, evaluatePogoBox } from './helpers/pogoBoxSimulator.js';
import {
  assertAllRecipesValid,
  assertZeroLintErrors,
  makeRawScrapedDuckEvent,
} from './helpers/fixtures.js';

let activeBrowserEnv = null;

afterEach(async () => {
  vi.useRealTimers();
  try {
    const mod = await loadProjectModule('src/models/events/upcomingEventsModel.js');
    mod.resetUpcomingEventsToBundled?.();
  } catch {
    // Ignore cleanup errors
  }
  if (activeBrowserEnv) {
    activeBrowserEnv.restore();
    activeBrowserEnv = null;
  }
});

describe('Tier 5 — Domain A: Transfer Safety, Snapshot Integrity & Tag/Nickname Hardening (Bugs A1–A9)', () => {
  it('T5-A1-01: Dynamax-only Max Monday & Max Battle boss-2x-xfer-prep shields untagged Gigantamax grails across real snapshot and synthetic families', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const snapshot = readRepoJson('src/data/live_events_snapshot.json');
    const normalized = normalizeUpcomingEventsPayload(snapshot, {
      pokedex: pokedexData,
      metaSnapshot: bundledMetaSnapshot,
    });

    // All 5 shipped Dynamax-only Max Monday events must emit !gigantamax
    const shippedMaxMondays = normalized.events.filter((ev) => ev.eventType === 'max-mondays');
    expect(shippedMaxMondays.length).toBeGreaterThanOrEqual(5);
    for (const ev of shippedMaxMondays) {
      const recipes = buildUpcomingEventSearchStrings(
        { ...ev, status: 'active' },
        { referenceDate: '2026-12-14' }
      );
      assertAllRecipesValid(recipes);
      const prep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
      expect(prep, `${ev.id} missing boss-2x-xfer-prep`).toBeTruthy();
      expect(prep.query, `${ev.id} must shield !gigantamax`).toContain('!gigantamax');
      expect(validateSearchString(prep.query, { isTrashContext: false })).toMatchObject({
        valid: true,
        errors: [],
        warnings: [],
      });
    }

    // Real Dynamax Eevee (#133) + synthetic Dynamax Gastly (#92/#94), Charmander (#4/#6), Sobble (#816/#818)
    const dmaxEevee = normalized.events.find((ev) => ev.id === 'max-mondays-2026-12-14');
    expect(dmaxEevee).toBeTruthy();

    const syntheticDmax = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'dmax-gastly-monday',
            name: 'Dynamax Gastly during Max Monday',
            eventType: 'max-mondays',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'dmax-charmander-max',
            name: 'Dynamax Charmander Max Battles',
            eventType: 'max-battles',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'dmax-sobble-max',
            name: 'Dynamax Sobble Max Battles',
            eventType: 'max-battles',
          }),
        ],
      },
      { pokedex: pokedexData }
    ).events;

    const checks = [
      { ev: dmaxEevee, dmaxDex: 133, gmaxDex: 133 },
      { ev: syntheticDmax.find((e) => e.id === 'dmax-gastly-monday'), dmaxDex: 92, gmaxDex: 94 },
      { ev: syntheticDmax.find((e) => e.id === 'dmax-charmander-max'), dmaxDex: 4, gmaxDex: 6 },
      { ev: syntheticDmax.find((e) => e.id === 'dmax-sobble-max'), dmaxDex: 816, gmaxDex: 818 },
    ];

    for (const { ev, dmaxDex, gmaxDex } of checks) {
      const recipes = buildUpcomingEventSearchStrings(
        { ...ev, status: 'active' },
        { referenceDate: ev.startDateKey || '2026-12-14' }
      );
      const prep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
      expect(prep.query).toContain('!gigantamax');

      const box = [
        createMockMon({ id: 'gmax-2star-grail', dex: gmaxDex, atk: 10, def: 10, hp: 10, gigantamax: true }),
        createMockMon({ id: 'dmax-2star-expendable', dex: dmaxDex, atk: 10, def: 10, hp: 10, dynamax: true }),
        createMockMon({ id: 'dmax-shiny-grail', dex: dmaxDex, atk: 10, def: 10, hp: 10, dynamax: true, shiny: true }),
      ];
      expect(
        evaluatePogoBox(box, prep.query).map((m) => m.id),
        `${ev.id} query="${prep.query}"`
      ).toEqual(['dmax-2star-expendable']);
    }
  });

  it('T5-A1-02: Gigantamax Max Battle events omit !gigantamax so expendable 0*-2* G-Max catches match while G-Max grails stay shielded', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const snapshot = readRepoJson('src/data/live_events_snapshot.json');
    const normalized = normalizeUpcomingEventsPayload(snapshot, { pokedex: pokedexData });
    const gmaxInteleon = normalized.events.find(
      (ev) => ev.id === 'gigantamax-inteleon-max-battle-day-2026'
    );
    expect(gmaxInteleon).toBeTruthy();

    const gmaxSnorlax = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'gmax-snorlax-day',
            name: 'Gigantamax Snorlax Max Battle Day',
            eventType: 'max-battles',
          }),
        ],
      },
      { pokedex: pokedexData }
    ).events[0];

    for (const { ev, dex } of [
      { ev: gmaxInteleon, dex: 818 },
      { ev: gmaxSnorlax, dex: 143 },
    ]) {
      const recipes = buildUpcomingEventSearchStrings(
        { ...ev, status: 'active' },
        { referenceDate: ev.startDateKey || '2026-12-12' }
      );
      assertAllRecipesValid(recipes);
      const prep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
      expect(prep).toBeTruthy();
      expect(prep.query).not.toContain('!gigantamax');

      const box = [
        createMockMon({ id: 'gmax-expendable', dex, atk: 10, def: 10, hp: 10, gigantamax: true }),
        createMockMon({ id: 'gmax-shiny', dex, atk: 10, def: 10, hp: 10, gigantamax: true, shiny: true }),
        createMockMon({ id: 'gmax-bg', dex, atk: 10, def: 10, hp: 10, gigantamax: true, specialbackground: true }),
        createMockMon({ id: 'gmax-2mov', dex, atk: 10, def: 10, hp: 10, gigantamax: true, hasSecondMove: true }),
      ];
      expect(evaluatePogoBox(box, prep.query).map((m) => m.id)).toEqual(['gmax-expendable']);
    }
  });

  it('T5-A2-01: shipped live_events_snapshot.json raid join eliminates Shadow Tornadus pollution on non-Shadow Therian Forme events', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const snapshot = readRepoJson('src/data/live_events_snapshot.json');
    const normalized = normalizeUpcomingEventsPayload(snapshot, {
      pokedex: pokedexData,
      metaSnapshot: bundledMetaSnapshot,
    });

    const shadowTornadus = normalized.events.find((ev) =>
      /Shadow Tornadus \(Incarnate Forme\) in Shadow Raids/i.test(ev.name)
    );
    expect(shadowTornadus).toBeTruthy();
    expect(shadowTornadus.raidDetails).toHaveLength(1);
    expect(shadowTornadus.raidDetails[0].name).toBe('Shadow Tornadus (Incarnate)');

    const nonShadowTherian = normalized.events.filter(
      (ev) => /Tornadus/i.test(ev.name) && /Therian/i.test(ev.name) && !/\bShadow\b/i.test(ev.name)
    );
    expect(nonShadowTherian.length).toBeGreaterThanOrEqual(2);
    for (const ev of nonShadowTherian) {
      expect(ev.raidDetails, `${ev.id} must not inherit Shadow Tornadus raidDetails`).toEqual([]);
    }
  });

  it('T5-A2-02: matchRaidDetails blocks single-entry and multi-entry Shadow/Mega cross-variant leaks without breaking Shadow Rider Calyrex', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cp = { normal: { min: 2294, max: 2387 }, boosted: { min: 2868, max: 2984 } };
    const incompatibleCases = [
      {
        event: makeRawScrapedDuckEvent({
          eventID: 'mewtwo-rh',
          name: 'Mewtwo Raid Hour',
          eventType: 'raid-hour',
        }),
        raids: [{ name: 'Shadow Mewtwo', tier: '5-Star Shadow Raids', combatPower: cp }],
      },
      {
        event: makeRawScrapedDuckEvent({
          eventID: 'gengar-rh',
          name: 'Gengar Raid Hour',
          eventType: 'raid-hour',
        }),
        raids: [{ name: 'Mega Gengar', tier: 'Mega Raids', combatPower: cp }],
      },
      {
        event: makeRawScrapedDuckEvent({
          eventID: 'mega-meta-rd',
          name: 'Mega Metagross Raid Day',
          eventType: 'raid-day',
        }),
        raids: [{ name: 'Shadow Metagross', tier: '3-Star Shadow Raids', combatPower: cp }],
      },
      {
        event: makeRawScrapedDuckEvent({
          eventID: 'shadow-mewtwo-rd',
          name: 'Shadow Mewtwo Raid Day',
          eventType: 'raid-day',
        }),
        raids: [{ name: 'Mewtwo', tier: '5-Star Raids', combatPower: cp }],
      },
      {
        event: makeRawScrapedDuckEvent({
          eventID: 'mewtwo-rh-multi',
          name: 'Mewtwo Raid Hour',
          eventType: 'raid-hour',
        }),
        raids: [
          { name: 'Shadow Mewtwo', tier: '5-Star Shadow Raids', combatPower: cp },
          { name: 'Mega Mewtwo X', tier: 'Mega Raids', combatPower: cp },
        ],
      },
    ];

    for (const { event, raids } of incompatibleCases) {
      const res = normalizeUpcomingEventsPayload(
        { events: [event], raids },
        { pokedex: pokedexData }
      ).events[0];
      expect(res.raidDetails, `${event.eventID} leaked incompatible raids`).toEqual([]);
    }

    // Shadow Rider Calyrex (not Shadow Pokemon) still matches regular 5-Star Shadow Rider Calyrex raid
    const riderEvent = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'shadow-rider-calyrex-raids',
            name: 'Shadow Rider Calyrex in 5-Star Raids',
            eventType: 'raid-battles',
          }),
        ],
        raids: [
          { name: 'Shadow Rider Calyrex', tier: '5-Star Raids', combatPower: cp },
          { name: 'Shadow Calyrex', tier: '5-Star Shadow Raids', combatPower: cp },
        ],
      },
      { pokedex: pokedexData }
    ).events[0];
    expect(riderEvent.raidDetails.map((r) => r.name)).toEqual(['Shadow Rider Calyrex']);
  });

  it('T5-A3-01: Road to lead-up & Ultra Unlock events stay non-in-person, avoid flagship tag collisions, and omit ev_inperson/ev_locbg', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { extractCityCode, generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const leadUps = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'rt-tour-la',
            name: 'Road to GO Tour: Los Angeles',
            eventType: 'event',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'rt-tour-kalos-la',
            name: 'Road to Pokémon GO Tour: Kalos - Los Angeles',
            eventType: 'event',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'rt-tour-kalos',
            name: 'Road to Pokémon GO Tour: Kalos',
            eventType: 'event',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'rt-fest-nyc',
            name: 'Road to GO Fest: New York City',
            eventType: 'event',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'rt-wild-fuk',
            name: 'Road to GO Wild Area: Fukuoka',
            eventType: 'event',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'gf-ultra-unlock',
            name: 'Pokémon GO Fest 2026: Ultra Unlock',
            eventType: 'event',
          }),
        ],
      },
      { pokedex: pokedexData }
    ).events;

    const flagshipCollisions = new Set([
      'Tour LA',
      'GoTour 26',
      'GoFest NYC',
      'GoFest 26',
      'WildArea 26',
    ]);

    for (const ev of leadUps) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();

      const tags = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-07-01' });
      assertZeroLintErrors(tags);
      expect(flagshipCollisions.has(tags.presets.community.tag)).toBe(false);
      expect(tags.presets.namespace.tag).not.toMatch(/^EV-(?:GT26|GF26|WA26)/);
      expect(tags.budgetAdvice.action).toBe('reuse');
      const recIds = tags.recommendedTaxonomyTags.map((t) => t.tagId);
      expect(recIds).not.toContain('ev_inperson');
      expect(recIds).not.toContain('ev_locbg');
    }
  });

  it('T5-A3-02: GO Fest Max Finale & Finale normalize as Global flagship events and never emit profane GoFest MF', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { extractCityCode, generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const finales = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'gf-max-finale-2026',
            name: 'Pokémon GO Fest 2026: Max Finale',
            eventType: 'pokemon-go-fest',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'gf-finale-2026',
            name: 'Pokémon GO Fest 2026: Finale',
            eventType: 'pokemon-go-fest',
          }),
        ],
      },
      { pokedex: pokedexData }
    ).events;

    for (const ev of finales) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();

      const tags = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-08-22' });
      assertZeroLintErrors(tags);
      expect(tags.presets.community.tag).toBe('GoFest 26');
      expect(tags.presets.compact.tag).toBe('GoFest-26');
      expect(tags.presets.namespace.tag).toBe('EV-GF26G');
      expect(tags.presets.community.tag).not.toBe('GoFest MF');
    }
  });

  it('T5-A4-01: cleanSpeciesForNickname & buildPokemonNickname preserve Calyrex riders, Origin Forme legendaries, Crowned/Fused/Apex forms, and Nidoran♀/♂', async () => {
    const { buildPokemonNickname, generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    expect(buildPokemonNickname('RB26', 'Shadow Rider Calyrex')).toBe('RB26 Calyrex');
    expect(buildPokemonNickname('RB26', 'Ice Rider Calyrex')).toBe('RB26 Calyrex');

    const riderTags = generateEventTagSuggestions({
      id: 'rider-raid-day',
      name: 'Shadow Rider Calyrex Raid Day',
      eventType: 'raid-day',
      year: 2026,
      featuredPokemon: [{ name: 'Shadow Rider Calyrex', dexId: 898 }],
    });
    assertZeroLintErrors(riderTags);
    expect(riderTags.subTags.some((s) => /Calyre/i.test(s.tag))).toBe(true);
    expect(riderTags.subTags.some((s) => /Riderc|Icerid/i.test(s.tag))).toBe(false);

    const originNames = [
      buildPokemonNickname('RB26', 'Origin Forme Dialga'),
      buildPokemonNickname('RB26', 'Origin Forme Palkia'),
      buildPokemonNickname('RB26', 'Origin Forme Giratina'),
    ];
    expect(new Set(originNames).size).toBe(3);
    expect(originNames[0]).toContain('Dialga');
    expect(originNames[1]).toContain('Palkia');
    expect(originNames[2]).toContain('Girat');
    for (const nick of originNames) {
      expect(nick).not.toContain('OriForm');
      expect(nick.length).toBeLessThanOrEqual(12);
    }

    expect(buildPokemonNickname('RB26', 'Crowned Sword Zacian')).toContain('Zacian');
    expect(buildPokemonNickname('RB26', 'Crowned Shield Zamazenta')).toContain('Zama');
    expect(buildPokemonNickname('RB26', 'Dusk Mane Necrozma')).toContain('Necroz');
    expect(buildPokemonNickname('RB26', 'Dawn Wings Necrozma')).toContain('Necroz');
    expect(buildPokemonNickname('RB26', 'Apex Shadow Lugia')).toContain('Lugia');

    const nidoF = buildPokemonNickname('RS26', 'Nidoran (Female)');
    const nidoM = buildPokemonNickname('RS26', 'Nidoran (Male)');
    expect(nidoF.endsWith('♀')).toBe(true);
    expect(nidoM.endsWith('♂')).toBe(true);
    expect(nidoF.length).toBeLessThanOrEqual(12);
    expect(nidoM.length).toBeLessThanOrEqual(12);
    expect(nidoF).not.toBe(nidoM);
  });

  it('T5-A5-01: official Pokémon GO Blog transfer-candy and evolve-XP bonus phrases achieve 100% parity between eventTagGenerator and eventSearchBuilder', async () => {
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const phrases = [
      { text: '2× Candy for transferring Pokémon', tagId: 'op_2xxfer', recipeId: 'bonus-2x-xfer' },
      { text: 'Double Candy for transferring Pokémon', tagId: 'op_2xxfer', recipeId: 'bonus-2x-xfer' },
      { text: '2× Evolving XP', tagId: 'op_evoxp', recipeId: 'bonus-2x-evolve' },
    ];

    for (const { text, tagId, recipeId } of phrases) {
      const ev = {
        id: `blog-bonus-${tagId}`,
        name: 'Official Blog Bonus Hour',
        eventType: 'pokemon-spotlight-hour',
        year: 2026,
        status: 'active',
        dexIds: [133],
        familyIds: [133, 134, 135, 136, 196, 197, 470, 471, 700],
        featuredPokemon: [{ name: 'Eevee', dexId: 133, sourceBucket: 'spawns', pokemonClass: 'standard' }],
        bonuses: [{ text, tier: 'free', category: 'general' }],
      };

      const tags = generateEventTagSuggestions(ev, { referenceDate: '2026-12-01' });
      const recipes = buildUpcomingEventSearchStrings(ev, { referenceDate: '2026-12-01' });
      assertAllRecipesValid(recipes);
      expect(tags.recommendedTaxonomyTags.map((t) => t.tagId)).toContain(tagId);
      expect(recipes.some((r) => r.id === recipeId)).toBe(true);
    }
  });

  it('T5-A6-01: tampered localStorage caches with non-array variantTags or sibling array fields are rejected by validator and never crash eventTagGenerator', async () => {
    const {
      BUNDLED_UPCOMING_EVENTS_CACHE,
      UPCOMING_EVENTS_SCHEMA_VERSION,
      hydrateStoredUpcomingEvents,
      isValidUpcomingEventsCache,
    } = await loadProjectModule('src/models/events/upcomingEventsModel.js');
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const baseCache = {
      schemaVersion: UPCOMING_EVENTS_SCHEMA_VERSION,
      syncedAt: '2026-12-01T12:00:00.000Z',
      source: 'ScrapedDuck / LeekDuck.com',
      events: [
        {
          id: 'tampered-ev',
          name: 'Tampered Raid Event',
          eventType: 'raid-day',
          year: 2026,
          featuredPokemon: [
            {
              dexId: 36,
              name: 'Clefable',
              canBeShiny: false,
              variantTags: ['Super Mega'],
              types: ['fairy'],
              familyIds: [35, 36, 173],
              preEvoIds: [35, 173],
              metaBadges: [],
            },
          ],
          dexIds: [36],
          familyIds: [35, 36, 173],
          preEvoIds: [35, 173],
          bonuses: [],
        },
      ],
      companionFeeds: { raids: [], research: [], eggs: [], rocketLineups: [] },
    };
    expect(isValidUpcomingEventsCache(baseCache)).toBe(true);

    for (const badVal of ['Mega', 42, {}, null]) {
      const tampered = {
        ...baseCache,
        events: [
          {
            ...baseCache.events[0],
            featuredPokemon: [{ ...baseCache.events[0].featuredPokemon[0], variantTags: badVal }],
          },
        ],
      };
      expect(isValidUpcomingEventsCache(tampered)).toBe(false);
      expect(hydrateStoredUpcomingEvents(JSON.stringify(tampered))).toBe(
        BUNDLED_UPCOMING_EVENTS_CACHE
      );

      // Direct invocation with malformed variantTags also never throws
      expect(() =>
        generateEventTagSuggestions(tampered.events[0], { referenceDate: '2026-12-01' })
      ).not.toThrow();
      const tags = generateEventTagSuggestions(tampered.events[0], {
        referenceDate: '2026-12-01',
      });
      assertZeroLintErrors(tags);
    }
  });

  it('T5-A7-01: multi-bonus events evaluate transfer-candy and evolve-XP regexes per line with zero cross-line false positives and 100% parity', async () => {
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const eeveeCd = {
      id: 'eevee-cd-2026',
      name: 'Eevee Community Day',
      eventType: 'community-day',
      year: 2026,
      status: 'active',
      startDateKey: '2026-12-05',
      endDateKey: '2026-12-05',
      dexIds: [133],
      familyIds: [133, 134, 135, 136, 196, 197, 470, 471, 700],
      featuredPokemon: [
        { dexId: 133, name: 'Eevee', sourceBucket: 'spawns', pokemonClass: 'standard', variantTags: [] },
      ],
      bonuses: [
        { text: '3× Catch XP', tier: 'free', category: 'catch' },
        { text: '2× Catch Candy', tier: 'free', category: 'catch' },
        {
          text: 'Evolve Eevee into Sylveon after earning 7 hearts (reduced Evolution requirement)',
          tier: 'free',
          category: 'general',
        },
      ],
    };
    const eeveeRecipes = buildUpcomingEventSearchStrings(eeveeCd, { referenceDate: '2026-12-05' });
    const eeveeTags = generateEventTagSuggestions(eeveeCd, { referenceDate: '2026-12-05' });
    assertAllRecipesValid(eeveeRecipes);
    expect(eeveeRecipes.map((r) => r.id)).not.toContain('bonus-2x-evolve');
    expect(eeveeRecipes.map((r) => r.id)).not.toContain('bonus-2x-xfer');
    expect(eeveeTags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('op_evoxp');
    expect(eeveeTags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('op_2xxfer');

    const homeEvent = {
      id: 'home-xfer-event',
      name: 'Pokémon HOME Event',
      eventType: 'event',
      year: 2026,
      status: 'active',
      dexIds: [808],
      familyIds: [808, 809],
      featuredPokemon: [
        { dexId: 808, name: 'Meltan', sourceBucket: 'spawns', pokemonClass: 'mythical', variantTags: [] },
      ],
      bonuses: [
        { text: '2× Catch Candy', tier: 'free', category: 'catch' },
        { text: 'Transfer Pokémon to Pokémon HOME for Mystery Box', tier: 'free', category: 'general' },
      ],
    };
    const homeRecipes = buildUpcomingEventSearchStrings(homeEvent, { referenceDate: '2026-12-05' });
    const homeTags = generateEventTagSuggestions(homeEvent, { referenceDate: '2026-12-05' });
    assertAllRecipesValid(homeRecipes);
    expect(homeRecipes.map((r) => r.id)).not.toContain('bonus-2x-xfer');
    expect(homeTags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('op_2xxfer');
  });

  it('T5-A8-01: matchRaidDetails isolates Primal Raids from regular 5-Star Raids and honors extraData.raidbattles.bosses variant tags', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cp = { normal: { min: 2260, max: 2351 }, boosted: { min: 2825, max: 2939 } };

    const kyogreReg = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'kyogre-rh',
            name: 'Kyogre Raid Hour',
            eventType: 'raid-hour',
          }),
        ],
        raids: [{ name: 'Primal Kyogre', tier: 'Primal Raids', combatPower: cp }],
      },
      { pokedex: pokedexData }
    ).events[0];
    expect(kyogreReg.raidDetails).toEqual([]);

    const kyogrePrimal = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'primal-kyogre-rd',
            name: 'Primal Kyogre Raid Day',
            eventType: 'raid-day',
          }),
        ],
        raids: [{ name: 'Kyogre', tier: '5-Star Raids', combatPower: cp }],
      },
      { pokedex: pokedexData }
    ).events[0];
    expect(kyogrePrimal.raidDetails).toEqual([]);

    const groudonPrimal = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'primal-groudon-rd',
            name: 'Primal Groudon Raid Day',
            eventType: 'raid-day',
          }),
        ],
        raids: [
          { name: 'Primal Groudon', tier: 'Primal Raids', combatPower: cp },
          { name: 'Groudon', tier: '5-Star Raids', combatPower: cp },
        ],
      },
      { pokedex: pokedexData }
    ).events[0];
    expect(groudonPrimal.raidDetails.map((r) => r.name)).toEqual(['Primal Groudon']);

    const hoennMegaRotation = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'hoenn-mega-rot',
            name: 'Hoenn Raid Rotation',
            eventType: 'raid-battles',
            extraData: { raidbattles: { bosses: [{ name: 'Mega Rayquaza' }] } },
          }),
        ],
        raids: [
          { name: 'Mega Rayquaza', tier: 'Mega Raids', combatPower: cp },
          { name: 'Rayquaza', tier: '5-Star Raids', combatPower: cp },
        ],
      },
      { pokedex: pokedexData }
    ).events[0];
    expect(hoennMegaRotation.raidDetails.map((r) => r.name)).toEqual(['Mega Rayquaza']);

    const weekendShadowRotation = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'weekend-shadow-rot',
            name: 'Weekend 5-Star Rotation',
            eventType: 'raid-battles',
            extraData: { raidbattles: { bosses: [{ name: 'Shadow Lugia' }] } },
          }),
        ],
        raids: [
          { name: 'Shadow Lugia', tier: '5-Star Shadow Raids', combatPower: cp },
          { name: 'Lugia', tier: '5-Star Raids', combatPower: cp },
        ],
      },
      { pokedex: pokedexData }
    ).events[0];
    expect(weekendShadowRotation.raidDetails.map((r) => r.name)).toEqual(['Shadow Lugia']);
  });

  it('T5-A9-01: dash-to-colon non-city subtitles, numbered Part/Day subtitles, and Road to City Safari stay global and never emit Tour MAX, GoFest PAR, or Safari 26 collisions', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { extractCityCode, generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const tourSubtitles = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'tour-kalos-max-finale',
            name: 'Pokémon GO Tour: Kalos - Max Finale',
            eventType: 'pokemon-go-tour',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'tour-kalos-encore',
            name: 'Pokémon GO Tour: Kalos - Encore',
            eventType: 'pokemon-go-tour',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'tour-kalos-finale',
            name: 'Pokémon GO Tour: Kalos - Finale',
            eventType: 'pokemon-go-tour',
          }),
        ],
      },
      { pokedex: pokedexData }
    ).events;

    for (const ev of tourSubtitles) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();
      const tags = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-03-01' });
      assertZeroLintErrors(tags);
      expect(tags.presets.community.tag).toBe('GoTour 26');
      expect(tags.presets.namespace.tag).toBe('EV-GT26G');
      expect(tags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('ev_inperson');
      expect(tags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('ev_locbg');
    }

    const numberedFests = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'gofest-part-1',
            name: 'Pokémon GO Fest 2026: Part 1',
            eventType: 'pokemon-go-fest',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'gofest-day-1',
            name: 'Pokémon GO Fest 2026: Day 1',
            eventType: 'pokemon-go-fest',
          }),
        ],
      },
      { pokedex: pokedexData }
    ).events;

    for (const ev of numberedFests) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();
      const tags = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-07-04' });
      assertZeroLintErrors(tags);
      expect(tags.presets.community.tag).toBe('GoFest 26');
      expect(tags.presets.community.tag).not.toBe('GoFest PAR');
      expect(tags.presets.namespace.tag).toBe('EV-GF26G');
    }

    const roadToCitySafari = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'road-to-city-safari-bcn',
            name: 'Road to City Safari: Barcelona',
            eventType: 'event',
          }),
        ],
      },
      { pokedex: pokedexData }
    ).events[0];
    expect(roadToCitySafari.isInPerson).toBe(false);
    expect(roadToCitySafari.inPersonCity).toBeNull();
    const roadTags = generateEventTagSuggestions(roadToCitySafari, {
      preset: 'community',
      referenceDate: '2026-09-20',
    });
    assertZeroLintErrors(roadTags);
    expect(roadTags.presets.community.tag).not.toBe('Safari 26');
    expect(roadTags.budgetAdvice.action).toBe('reuse');
  });
});

describe('Tier 5 — Domain B: Controllers, React 19 hidden="until-found" & Adversarial View Hardening (Bugs B1–B6 & Gap B7)', () => {
  it('T5-B1-01: useEventsHubController safely handles prototype keys, null options, malformed refs, and full keyboard wrap-around navigation', async () => {
    const { EVENT_HUB_TABS, useEventsHubController } = await loadProjectModule(
      'src/controllers/useEventsHubController.js'
    );

    const hub = renderHookValue(useEventsHubController, {});
    expect(hub.activeSubTab).toBe('upcoming');
    expect(Object.getPrototypeOf(hub.tabRefHandlers)).toBeNull();

    for (const protoKey of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__']) {
      expect(() => hub.selectSubTab(protoKey, { focus: true })).not.toThrow();
    }

    expect(() => hub.selectSubTab('upcoming', null)).not.toThrow();
    hub.tabRefHandlers.upcoming({ notFocusable: true });
    expect(() => hub.selectSubTab('upcoming', { focus: true })).not.toThrow();
    hub.tabRefHandlers.upcoming({ focus: () => {}, scrollIntoView: true });
    expect(() => hub.selectSubTab('upcoming', { focus: true })).not.toThrow();

    // Verify full keyboard nav: ArrowRight, ArrowLeft wrap (0 -> 5 & 5 -> 0), Home, End, and ignored keys
    const tabSpies = {};
    for (const tab of EVENT_HUB_TABS) {
      tabSpies[tab.id] = { focus: vi.fn(), scrollIntoView: vi.fn() };
      hub.tabRefHandlers[tab.id](tabSpies[tab.id]);
    }

    const prevDef = vi.fn();
    hub.handleTabKeyDown({ key: 'ArrowRight', preventDefault: prevDef }, 0);
    expect(tabSpies[EVENT_HUB_TABS[1].id].focus).toHaveBeenCalledTimes(1);
    expect(tabSpies[EVENT_HUB_TABS[1].id].scrollIntoView).toHaveBeenCalledTimes(1);

    hub.handleTabKeyDown({ key: 'ArrowLeft', preventDefault: prevDef }, 0);
    expect(tabSpies[EVENT_HUB_TABS[EVENT_HUB_TABS.length - 1].id].focus).toHaveBeenCalledTimes(1);

    hub.handleTabKeyDown({ key: 'ArrowRight', preventDefault: prevDef }, EVENT_HUB_TABS.length - 1);
    expect(tabSpies[EVENT_HUB_TABS[0].id].focus).toHaveBeenCalledTimes(1);

    hub.handleTabKeyDown({ key: 'End', preventDefault: prevDef }, 0);
    expect(tabSpies[EVENT_HUB_TABS[EVENT_HUB_TABS.length - 1].id].focus).toHaveBeenCalledTimes(2);

    hub.handleTabKeyDown({ key: 'Home', preventDefault: prevDef }, 3);
    expect(tabSpies[EVENT_HUB_TABS[0].id].focus).toHaveBeenCalledTimes(2);
    expect(prevDef).toHaveBeenCalledTimes(5);

    // Ignored keys do not call preventDefault
    hub.handleTabKeyDown({ key: 'Enter', preventDefault: prevDef }, 0);
    expect(prevDef).toHaveBeenCalledTimes(5);
  });

  it('T5-B2-01: SearchRecipeCard blocks prototype-key CSS injection, tolerates null speciesIds, and strips leading #/##', async () => {
    const { default: SearchRecipeCard } = await loadProjectModule(
      'src/views/shared/SearchRecipeCard.jsx'
    );

    for (const badAccent of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__', 'unknown']) {
      const html = renderComponentHtml(SearchRecipeCard, {
        badge: 'Adversarial',
        title: 'Accent Check',
        searchString: 'shiny',
        accent: badAccent,
      });
      expect(html).toContain('pogo-glass-card');
      expect(html).toContain('bg-[#0d7da8] text-white');
      expect(html).not.toContain('[native code]');
      expect(html).not.toContain('[object Object]');
    }

    const nullIdsHtml = renderComponentHtml(SearchRecipeCard, {
      badge: 'Null IDs',
      title: 'Null Species Guard',
      searchString: 'shiny',
      speciesIds: null,
      onSelectSpeciesInGrid: vi.fn(),
    });
    expect(nullIdsHtml).toContain('Null Species Guard');
    expect(nullIdsHtml).not.toContain('Open species in Pokédex Grid');

    const hashHtml = renderComponentHtml(SearchRecipeCard, {
      badge: 'Tag',
      title: 'Single Hash Guard',
      tagSuggestion: '##OP-2xXfer',
      searchString: '#op-2xxfer&!favorite',
    });
    expect(hashHtml).toContain('#OP-2xXfer');
    expect(hashHtml).not.toContain('##');
  });

  it('T5-B3-01: EventsHubView panel ref applies hidden="until-found" on inactive panels, removes hidden on active panel, wires beforematch, and guards BUFFER_LABELS', async () => {
    const { default: EventsHubView } = await loadProjectModule(
      'src/views/events/EventsHubView.jsx'
    );
    const hubSource = readRepoFile('src/views/events/EventsHubView.jsx');
    expect(hubSource).toContain('Object.create(null)');
    expect(hubSource).toContain('Object.hasOwn(BUFFER_LABELS');

    let renderedTree = null;
    function ProbeHub() {
      renderedTree = EventsHubView.type({
        pokemonList: pokedexData,
        customTagMap: createDefaultTagMap(),
        onLoadSearchString: vi.fn(),
        onSelectSpeciesInGrid: vi.fn(),
      });
      return renderedTree;
    }
    const html = renderToStaticMarkup(React.createElement(ProbeHub));
    expect(html).toContain('data-tab-id="upcoming"');
    expect(html).toContain('data-tab-id="events-db"');

    const panelRefMap = new Map();
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const child of node) visit(child);
        return;
      }
      if (node.props?.['data-tab-id'] && typeof node.props?.ref === 'function') {
        panelRefMap.set(node.props['data-tab-id'], node.props.ref);
      }
      if (node.props?.children) visit(node.props.children);
    };
    visit(renderedTree);

    expect(panelRefMap.size).toBe(6);

    const createPanelNode = (tabId) => {
      const attrs = new Map();
      const listeners = new Map();
      return {
        dataset: { tabId },
        listeners,
        setAttribute: (name, value) => attrs.set(name, String(value)),
        removeAttribute: (name) => attrs.delete(name),
        getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
        addEventListener: (type, fn) => listeners.set(type, fn),
        removeEventListener: (type, fn) => {
          if (listeners.get(type) === fn) listeners.delete(type);
        },
      };
    };

    // Active upcoming panel removes hidden
    const activeNode = createPanelNode('upcoming');
    activeNode.setAttribute('hidden', 'until-found');
    const cleanActive = panelRefMap.get('upcoming')(activeNode);
    expect(activeNode.getAttribute('hidden')).toBeNull();
    expect(typeof cleanActive).toBe('function');
    cleanActive();

    // Inactive sibling panels receive exact hidden="until-found" + working beforematch listener & cleanup
    for (const tabId of ['events-db', 'year-slicer', 'community-days', 'meta-sync', 'cnf-combiner']) {
      const inactiveNode = createPanelNode(tabId);
      const cleanInactive = panelRefMap.get(tabId)(inactiveNode);
      expect(inactiveNode.getAttribute('hidden')).toBe('until-found');
      expect(typeof inactiveNode.listeners.get('beforematch')).toBe('function');
      expect(() => inactiveNode.listeners.get('beforematch')()).not.toThrow();
      cleanInactive();
      expect(inactiveNode.listeners.has('beforematch')).toBe(false);
    }
  });

  it('T5-B4-01: UpcomingEventCard aligns schedule formatting on inverted/dateKey-only events and resists XSS, javascript: links, cdn.leekduck.com sprites, and prototype keys', async () => {
    const { default: UpcomingEventCard } = await loadProjectModule(
      'src/views/events/UpcomingEventCard.jsx'
    );

    // 1. Inverted unscheduled dates -> Schedule TBA (never inverted Dec 10 -> Dec 9)
    const invertedHtml = renderComponentHtml(UpcomingEventCard, {
      event: {
        id: 'inverted-tba',
        name: 'Inverted Timestamp Event',
        eventType: 'event',
        heading: 'Event',
        startRaw: '2026-12-10T18:00:00.000',
        endRaw: '2026-12-09T18:00:00.000',
        startDateKey: '2026-12-10',
        endDateKey: '2026-12-09',
        status: 'unscheduled',
        countdownLabel: 'Schedule TBA',
        featuredPokemon: [],
        bonuses: [],
        specialMoves: [],
        promoCodes: [],
      },
      tagSuggestions: null,
      searchRecipes: [],
    });
    expect(invertedHtml).toContain('Schedule TBA');
    expect(invertedHtml).toContain('Dates pending official announcement');
    expect(invertedHtml).not.toContain('Dec 10');

    // 2. dateKey-only upcoming event -> formatted dates (never Schedule TBA)
    const dateKeyHtml = renderComponentHtml(UpcomingEventCard, {
      event: {
        id: 'datekey-upcoming',
        name: 'DateKey Only Event',
        eventType: 'event',
        heading: 'Event',
        startRaw: null,
        endRaw: null,
        startDateKey: '2026-12-10',
        endDateKey: '2026-12-12',
        status: 'upcoming',
        countdownLabel: 'Starts in 2d',
        featuredPokemon: [],
        bonuses: [],
        specialMoves: [],
        promoCodes: [],
      },
      tagSuggestions: null,
      searchRecipes: [],
    });
    expect(dateKeyHtml).toContain('Dec 10');
    expect(dateKeyHtml).toContain('Dec 12');
    expect(dateKeyHtml).not.toContain('Schedule TBA');

    // 3. Adversarial props: XSS payload, javascript: link, cdn.leekduck.com sprite, prototype keys, ## tag
    const hostileHtml = renderComponentHtml(UpcomingEventCard, {
      event: {
        id: 'hostile-event',
        name: '<script>window.__xss=1</script>Malicious Event',
        eventType: 'event',
        heading: '<img src=x onerror=alert(1)>',
        link: 'javascript:alert(1)',
        startRaw: '2026-12-05T10:00:00.000',
        endRaw: '2026-12-06T20:00:00.000',
        status: 'upcoming',
        countdownLabel: 'Starts in 3d',
        featuredPokemon: [
          {
            name: 'Pikachu',
            canonicalName: 'Pikachu',
            dexId: 25,
            sourceBucket: 'constructor',
            spriteUrl: 'https://cdn.leekduck.com/assets/img/pokemon/pikachu.png',
            variantTags: [],
            types: ['electric'],
          },
        ],
        bonuses: [
          { text: '2× Catch Stardust', tier: 'free', category: 'toString' },
        ],
        specialMoves: [],
        promoCodes: [],
      },
      tagSuggestions: {
        primary: { tag: '##CDay 26', hashQuery: '#cday 26', color: 'constructor', style: 'community', reason: 'Test' },
        presets: {
          community: { tag: 'CDay 26', hashQuery: '#cday 26', color: 'toString' },
          compact: { tag: 'CDay-26', hashQuery: '#cday-26', color: 'blue' },
          namespace: { tag: 'EV-CD26', hashQuery: '#ev-cd26', color: 'blue' },
        },
        subTags: [{ tag: '#CD26-Pika', hashQuery: '#cd26-pika', label: 'Pika', color: 'valueOf' }],
        pokemonNicknames: [{ speciesName: 'Pikachu', dexId: 25, nickname: 'CD26 Pikachu', length: 12 }],
        recommendedTaxonomyTags: [],
        budgetAdvice: { action: 'create', headline: 'Create tag', detail: 'Details' },
      },
      searchRecipes: [
        {
          id: 'hostile-recipe',
          badge: 'Test',
          title: 'Hostile Recipe',
          tagSuggestion: '##OP-2xXfer',
          query: 'shiny',
          accent: 'toString',
          speciesIds: null,
        },
      ],
    });
    expect(hostileHtml).not.toContain('<script>');
    expect(hostileHtml).not.toContain('javascript:alert');
    expect(hostileHtml).not.toContain('cdn.leekduck.com');
    expect(hostileHtml).not.toContain('[native code]');
    expect(hostileHtml).not.toContain('##');
  });

  it('T5-B5-01: UpcomingEventsPanel derives filtered season-long expansion cleanly during render without useEffect and exposes Reset Filters bar', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );
    const panelSource = readRepoFile('src/views/events/UpcomingEventsPanel.jsx');
    expect(panelSource).not.toMatch(/\buseEffect\b|\buseLayoutEffect\b/);
    expect(panelSource).toMatch(/isSeasonAutoExpanded\s*=\s*[\s\S]*hasActiveFilters\s*&&\s*activeNow\.length\s*===\s*0\s*&&\s*upcoming14d\.length\s*===\s*0/);
    expect(panelSource).toMatch(/isSeasonExpanded\s*=\s*showSeasonLong\s*\|\|\s*isSeasonAutoExpanded/);
    expect(panelSource).toContain('aria-expanded={isSeasonExpanded}');
    expect(panelSource).toContain('{isSeasonExpanded && (');

    // Unfiltered render keeps Season-Long collapsed by default with aria-expanded="false"
    const html = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });
    expect(html).toContain('Show Season-Long');
    expect(html).toContain('aria-expanded="false"');
  });

  it('T5-B6-01: PokemonSprite handles non-string truthy src and fallbackSrc safely without throwing and preserves crossOrigin="anonymous"', async () => {
    const { default: PokemonSprite } = await loadProjectModule(
      'src/views/shared/PokemonSprite.jsx'
    );

    expect(FALLBACK_SPRITE.startsWith('data:image/svg+xml,')).toBe(true);
    for (const badSrc of [12345, {}, [], true]) {
      const html = renderComponentHtml(PokemonSprite, {
        src: badSrc,
        fallbackSrc: 9876,
        alt: 'Eevee',
      });
      expect(html).toContain('src="data:image/svg+xml,');
      expect(html).not.toContain('crossorigin');
      expect(html).toContain('alt="Eevee"');
    }

    const validHtml = renderComponentHtml(PokemonSprite, {
      src: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/133.png',
      alt: 'Eevee',
    });
    expect(validHtml).toContain('crossorigin="anonymous"');
  });

  it('T5-B7-01: useUpcomingEventsController enforces offline guard, syncInFlightRef re-entrancy, panelRef unmount abort, and handleResetToBundled cancellation', async () => {
    activeBrowserEnv = installMockBrowserEnv({ onLine: false });

    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );
    const { upcomingEventsStore } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { metaCacheStore } = await loadProjectModule('src/models/metaCacheModel.js');

    // Verify useSyncExternalStore referential stability for both stores
    expect(Object.is(upcomingEventsStore.getSnapshot(), upcomingEventsStore.getSnapshot())).toBe(true);
    expect(
      Object.is(upcomingEventsStore.getServerSnapshot(), upcomingEventsStore.getServerSnapshot())
    ).toBe(true);
    expect(Object.is(metaCacheStore.getSnapshot(), metaCacheStore.getSnapshot())).toBe(true);
    expect(Object.is(metaCacheStore.getServerSnapshot(), metaCacheStore.getServerSnapshot())).toBe(true);

    const originalFetch = globalThis.fetch;
    try {
      // 1. Offline guard: navigator.onLine === false must short-circuit with 0 fetch calls
      const offlineFetch = vi.fn();
      globalThis.fetch = offlineFetch;

      const offlineCtrl = renderHookValue(useUpcomingEventsController, {
        pokemonList: pokedexData,
        tagMap: createDefaultTagMap(),
        referenceDate: '2026-11-28',
      });
      await offlineCtrl.handleSyncLive();
      expect(offlineFetch).not.toHaveBeenCalled();

      // 2. Re-entrancy guard & panelRef unmount abort: rapid double call only fires 1 cycle, unmount aborts it and prevents stale commit
      activeBrowserEnv.setOnLine(true);
      const capturedSignals = [];
      let resolveEventsFetch;
      const pendingFetch = vi.fn((url, opts = {}) => {
        if (opts.signal) capturedSignals.push(opts.signal);
        if (String(url).includes('events.min.json')) {
          return new Promise((resolve) => {
            resolveEventsFetch = () =>
              resolve({
                ok: true,
                status: 200,
                json: async () => [
                  makeRawScrapedDuckEvent({
                    eventID: 'stale-aborted-event',
                    name: 'Stale Aborted Event',
                    eventType: 'event',
                  }),
                ],
              });
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => [] });
      });
      globalThis.fetch = pendingFetch;

      const onlineCtrl = renderHookValue(useUpcomingEventsController, {
        pokemonList: pokedexData,
        tagMap: createDefaultTagMap(),
        referenceDate: '2026-11-28',
      });
      const unmountCleanup = onlineCtrl.panelRef({ tagName: 'DIV' });
      expect(typeof unmountCleanup).toBe('function');

      const p1 = onlineCtrl.handleSyncLive();
      const p2 = onlineCtrl.handleSyncLive();
      // Only 1 ScrapedDuck sync cycle (5 feeds), NOT 2 cycles (10 feeds)
      expect(pendingFetch).toHaveBeenCalledTimes(5);

      // Unmount mid-flight aborts signal and prevents stale commit
      unmountCleanup();
      expect(capturedSignals.length).toBeGreaterThan(0);
      expect(capturedSignals.every((s) => s.aborted)).toBe(true);

      resolveEventsFetch?.();
      await Promise.all([p1, p2]);
      expect(upcomingEventsStore.getSnapshot().isLiveSynced).toBe(false);
      expect(
        upcomingEventsStore.getSnapshot().events.some((ev) => ev.id === 'stale-aborted-event')
      ).toBe(false);

      // 3. handleResetToBundled aborts in-flight sync and restores bundled snapshot
      const resetSignals = [];
      let resolveResetFetch;
      globalThis.fetch = vi.fn((url, opts = {}) => {
        if (opts.signal) resetSignals.push(opts.signal);
        if (String(url).includes('events.min.json')) {
          return new Promise((resolve) => {
            resolveResetFetch = () =>
              resolve({ ok: true, status: 200, json: async () => [] });
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => [] });
      });

      const resetCtrl = renderHookValue(useUpcomingEventsController, {
        pokemonList: pokedexData,
        tagMap: createDefaultTagMap(),
        referenceDate: '2026-11-28',
      });
      const syncPromise = resetCtrl.handleSyncLive();
      resetCtrl.handleResetToBundled();
      expect(resetSignals.length).toBeGreaterThan(0);
      expect(resetSignals.every((s) => s.aborted)).toBe(true);

      resolveResetFetch?.();
      await syncPromise;
      expect(upcomingEventsStore.getSnapshot().isLiveSynced).toBe(false);

      // 4. Dismiss & resetFilters callbacks execute cleanly without throwing
      expect(() => resetCtrl.handleDismissSyncMessage()).not.toThrow();
      expect(() => resetCtrl.resetFilters()).not.toThrow();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
