import { describe, expect, test } from 'vitest';
import bundledLiveEventsSnapshot from '../../data/live_events_snapshot.json';
import {
  ALL_TAG_DEFINITIONS,
  TAG_COLOR_LABELS,
  TAG_DEFINITION_BY_ID,
} from '../tags/tagDefinitions';
import { createDefaultTagMap, lintTagName } from '../tags/tagLinter';
import { normalizeUpcomingEventsPayload } from './upcomingEventsModel';
import { buildUpcomingEventSearchStrings } from './eventSearchBuilder';
import {
  MAX_POGO_NICKNAME_LENGTH,
  POGO_MAX_TAG_BUDGET,
  TAG_PRESET_OPTIONS,
  TAG_PRESET_STYLES,
  buildPokemonNickname,
  ensureLintSafeTag,
  extractCityCode,
  generateEventTagSuggestions,
  resolveEventYear,
} from './eventTagGenerator';

const ALL_31_DEFAULT_ENABLED_NAMES = ALL_TAG_DEFINITIONS.filter((d) => !d.optional).map(
  (d) => d.defaultName
);

const TABLE_5_1_CASES = [
  {
    label: 'Row 1: Community Day Regular',
    event: { id: 'grookey-cd-2026', name: 'Grookey Community Day', eventType: 'community-day', year: 2026 },
    community: 'CDay 26',
    compact: 'CDay-26',
    namespace: 'EV-CD26',
    budget: 'create',
  },
  {
    label: 'Row 2: Community Day Classic',
    event: { id: 'beldum-cdc-2026', name: 'Beldum Community Day Classic', eventType: 'community-day', year: 2026 },
    community: 'CDC 26',
    compact: 'CDC-26',
    namespace: 'EV-CDC26',
    budget: 'create',
  },
  {
    label: 'Row 3: December Community Day Recap',
    event: { id: 'december-communityday2026', name: 'December Community Day 2026', eventType: 'community-day', year: 2026 },
    community: 'DecCD 26',
    compact: 'DecCD-26',
    namespace: 'EV-DecCD26',
    budget: 'create',
  },
  {
    label: 'Row 4: GO Fest Global',
    event: { id: 'gofest-global-2026', name: 'Pokémon GO Fest 2026: Global', eventType: 'pokemon-go-fest', year: 2026 },
    community: 'GoFest 26',
    compact: 'GoFest-26',
    namespace: 'EV-GF26G',
    budget: 'create',
  },
  {
    label: 'Row 5: GO Fest In-Person NYC',
    event: {
      id: 'gofest-nyc-2026',
      name: 'Pokémon GO Fest 2026: New York City',
      eventType: 'pokemon-go-fest',
      year: 2026,
      isInPerson: true,
      inPersonCity: 'New York City',
    },
    community: 'GoFest NYC',
    compact: 'GoFest-NYC26',
    namespace: 'EV-GF26NYC',
    budget: 'create',
  },
  {
    label: 'Row 6a: GO Tour Global',
    event: { id: 'gotour-alola-global-2027', name: 'Pokémon GO Tour: Alola - Global 2027', eventType: 'pokemon-go-tour', year: 2027 },
    community: 'GoTour 27',
    compact: 'GoTour-27',
    namespace: 'EV-GT27G',
    budget: 'create',
  },
  {
    label: 'Row 6b: GO Tour In-Person LA',
    event: {
      id: 'gotour-alola-la-2027',
      name: 'Pokémon GO Tour: Alola - Los Angeles 2027',
      eventType: 'pokemon-go-tour',
      year: 2027,
      isInPerson: true,
      inPersonCity: 'Los Angeles',
    },
    community: 'Tour LA',
    compact: 'Tour-LA27',
    namespace: 'EV-GT27LA',
    budget: 'create',
  },
  {
    label: 'Row 6c: GO Tour In-Person Kaohsiung',
    event: {
      id: 'gotour-alola-kaohsiung-2027',
      name: 'Pokémon GO Tour: Alola - Kaohsiung 2027',
      eventType: 'pokemon-go-tour',
      year: 2027,
      isInPerson: true,
      inPersonCity: 'Kaohsiung',
    },
    community: 'Tour KHH',
    compact: 'Tour-KHH27',
    namespace: 'EV-GT27KHH',
    budget: 'create',
  },
  {
    label: 'Row 7: GO Wild Area',
    event: { id: 'wild-area-2026', name: 'Pokémon GO Wild Area: Global', eventType: 'go-wild-area', year: 2026 },
    community: 'WildArea 26',
    compact: 'WildArea-26',
    namespace: 'EV-WA26',
    budget: 'create',
  },
  {
    label: 'Row 8: City Safari',
    event: { id: 'city-safari-seoul-2026', name: 'Pokémon GO City Safari: Seoul', eventType: 'city-safari', year: 2026, isInPerson: true, inPersonCity: 'Seoul' },
    community: 'Safari 26',
    compact: 'Safari-26',
    namespace: 'EV-Saf26',
    budget: 'create',
  },
  {
    label: 'Row 9: Raid Day Standard',
    event: { id: 'raid-day-2026', name: 'Hisuian Samurott Raid Day', eventType: 'raid-day', year: 2026 },
    community: 'RaidDay 26',
    compact: 'RaidDay-26',
    namespace: 'EV-RD26',
    budget: 'reuse',
  },
  {
    label: 'Row 10: Raid Day Super Mega',
    event: { id: 'clefable-super-mega-raid-day', name: 'Clefable Super Mega Raid Day', eventType: 'raid-day', year: 2026 },
    community: 'SMega 26',
    compact: 'SMega-26',
    namespace: 'EV-SMega26',
    budget: 'reuse',
  },
  {
    label: 'Row 11: Raid Hour',
    event: { id: 'raidhour20261125', name: 'Deoxys Raid Hour', eventType: 'raid-hour', year: 2026 },
    community: 'RaidHr 26',
    compact: 'RaidHr-26',
    namespace: 'EV-RH26',
    budget: 'reuse',
  },
  {
    label: 'Row 12: Raid Battles',
    event: { id: 'raid-battles-2026', name: 'Dialga in 5-Star Raids', eventType: 'raid-battles', year: 2026 },
    community: 'RB 26',
    compact: 'RB-26',
    namespace: 'EV-RB26',
    budget: 'reuse',
  },
  {
    label: 'Row 13: Spotlight Hour',
    event: { id: 'spotlight-2026', name: 'Plusle Spotlight Hour', eventType: 'pokemon-spotlight-hour', year: 2026 },
    community: 'SpotHr 26',
    compact: 'SpotHr-26',
    namespace: 'EV-Spot26',
    budget: 'reuse',
  },
  {
    label: 'Row 14a: Max Battles Gigantamax',
    event: { id: 'gmax-inteleon-2026', name: 'Gigantamax Inteleon Max Battle Day', eventType: 'max-battles', year: 2026 },
    community: 'GMax 26',
    compact: 'GMax-26',
    namespace: 'EV-GMax26',
    budget: 'reuse',
  },
  {
    label: 'Row 14b: Max Battles Dynamax',
    event: { id: 'dmax-2026', name: 'Dynamax Latias Max Battle Weekend', eventType: 'max-battles', year: 2026 },
    community: 'MaxBat 26',
    compact: 'MaxBat-26',
    namespace: 'EV-Max26',
    budget: 'reuse',
  },
  {
    label: 'Row 15: Max Mondays',
    event: { id: 'max-monday-2026', name: 'Dynamax Alolan Sandshrew during Max Monday', eventType: 'max-mondays', year: 2026 },
    community: 'MaxMon 26',
    compact: 'MaxMon-26',
    namespace: 'EV-MaxM26',
    budget: 'reuse',
  },
  {
    label: 'Row 16: Research Day',
    event: { id: 'research-day-2026', name: 'Charged Up Research Day', eventType: 'research-day', year: 2026 },
    community: 'ResDay 26',
    compact: 'ResDay-26',
    namespace: 'EV-Res26',
    budget: 'reuse',
  },
  {
    label: 'Row 17: Hatch Day (even with eventType: "event")',
    event: { id: 'hatch-day-december-2026', name: 'Hatch Day', eventType: 'event', year: 2026 },
    community: 'HatchDay 26',
    compact: 'HatchDay-26',
    namespace: 'EV-Hatch26',
    budget: 'reuse',
  },
  {
    label: 'Row 18: Team GO Rocket',
    event: { id: 'rocket-2026', name: 'Team GO Rocket Takeover', eventType: 'team-go-rocket', year: 2026 },
    community: 'TGR 26',
    compact: 'TGR-26',
    namespace: 'EV-TGR26',
    budget: 'reuse',
  },
  {
    label: 'Row 19: GO Battle League',
    event: { id: 'gbl-2026', name: 'Great League: Mega Edition', eventType: 'go-battle-league', year: 2026 },
    community: 'GBW 26',
    compact: 'GBW-26',
    namespace: 'EV-GBW26',
    budget: 'reuse',
  },
  {
    label: 'Row 20: PokéStop Showcase',
    event: { id: 'showcase-2026', name: 'Grass-type PokéStop Showcase', eventType: 'pokestop-showcase', year: 2026 },
    community: 'Show 26',
    compact: 'Show-26',
    namespace: 'EV-Show26',
    budget: 'reuse',
  },
  {
    label: 'Row 21a: Season',
    event: { id: 'season-2026', name: 'Season of Legends', eventType: 'season', year: 2026 },
    community: 'Season 26',
    compact: 'Season-26',
    namespace: 'EV-Szn26',
    budget: 'reuse',
  },
  {
    label: 'Row 21b: GO Pass',
    event: { id: 'go-pass-2026', name: 'GO Pass: December', eventType: 'go-pass', year: 2026 },
    community: 'GoPass 26',
    compact: 'GoPass-26',
    namespace: 'EV-Pass26',
    budget: 'reuse',
  },
  {
    label: 'Row 22: Generic Event (Lush Jungle)',
    event: { id: 'lush-jungle-2026', name: 'Lush Jungle', eventType: 'event', year: 2026 },
    community: 'LushJng 26',
    compact: 'LushJng-26',
    namespace: 'EV-LJ26',
    budget: 'reuse',
  },
];

describe('eventTagGenerator — Table 5.1 22-row matrix × 3 presets & cross-event prefix safety', () => {
  test('exports expected preset constants and budget limits', () => {
    expect(TAG_PRESET_STYLES).toEqual(['community', 'compact', 'namespace']);
    expect(TAG_PRESET_OPTIONS).toHaveLength(3);
    expect(MAX_POGO_NICKNAME_LENGTH).toBe(12);
    expect(POGO_MAX_TAG_BUDGET).toBe(100);
  });

  test.each(TABLE_5_1_CASES)(
    '$label generates exact 3 presets, valid colors, and 0 lint errors',
    ({ event, community, compact, namespace, budget }) => {
      const res = generateEventTagSuggestions(event, { preset: 'community' });
      expect(res.presets.community.tag).toBe(community);
      expect(res.presets.compact.tag).toBe(compact);
      expect(res.presets.namespace.tag).toBe(namespace);
      expect(res.budgetAdvice.action).toBe(budget);

      for (const style of TAG_PRESET_STYLES) {
        const entry = res.presets[style];
        expect(entry.hashQuery).toBe(`#${entry.tag.toLowerCase()}`);
        expect(entry.hashQuery.startsWith('+#')).toBe(false);
        expect(TAG_COLOR_LABELS).toHaveProperty(entry.color);
        expect(entry.lint.valid).toBe(true);
        expect(entry.lint.errors).toEqual([]);
        if (style === 'community') {
          expect(entry.lint.warnings.every((w) => w.code === 'INTERNAL_WHITESPACE')).toBe(true);
        } else {
          expect(entry.lint.warnings).toEqual([]);
        }
      }

      for (const sub of res.subTags) {
        expect(sub.lint.valid).toBe(true);
        expect(sub.lint.errors).toEqual([]);
        expect(sub.hashQuery).toBe(`#${sub.tag.toLowerCase()}`);
      }
    }
  );

  test('zero pairwise cross-event prefix overlap across all Table 5.1 compact and namespace tags', () => {
    const allCompact = TABLE_5_1_CASES.map(
      (c) => generateEventTagSuggestions(c.event).presets.compact.tag
    );
    const allNamespace = TABLE_5_1_CASES.map(
      (c) => generateEventTagSuggestions(c.event).presets.namespace.tag
    );

    for (let i = 0; i < allCompact.length; i++) {
      const peers = [
        ...ALL_31_DEFAULT_ENABLED_NAMES,
        ...allCompact.filter((_, idx) => idx !== i),
      ];
      const lint = lintTagName(allCompact[i], peers);
      expect(lint.valid).toBe(true);
      expect(lint.errors).toEqual([]);
      expect(lint.warnings).toEqual([]);
    }

    for (let i = 0; i < allNamespace.length; i++) {
      const peers = [
        ...ALL_31_DEFAULT_ENABLED_NAMES,
        ...allNamespace.filter((_, idx) => idx !== i),
      ];
      const lint = lintTagName(allNamespace[i], peers);
      expect(lint.valid).toBe(true);
      expect(lint.errors).toEqual([]);
      expect(lint.warnings).toEqual([]);
    }
  });

  test('Row 1 Community Day includes "CD 26" alias in subTags', () => {
    const res = generateEventTagSuggestions({
      id: 'grookey-cd-2026',
      name: 'Grookey Community Day',
      eventType: 'community-day',
      year: 2026,
    });
    expect(res.subTags.some((s) => s.tag === 'CD 26')).toBe(true);
    expect(res.subTags.some((s) => s.tag === 'CD26-Evo')).toBe(true);
  });
});

describe('eventTagGenerator — year fallback, city codes, nicknames, taxonomy & collisions', () => {
  test('resolveEventYear handles TBA year===null via id/name -> referenceDate -> current year', () => {
    expect(resolveEventYear({ year: null, id: 'raidhour20261125', name: 'Raid Hour' })).toBe(2026);
    expect(
      resolveEventYear({ year: null, id: 'mystery-event', name: 'Mystery' }, '2028-05-10')
    ).toBe(2028);
    expect(
      resolveEventYear({ year: null, id: 'mystery-event', name: 'Mystery' }, new Date(2029, 3, 1))
    ).toBe(2029);

    const tbaSuggested = generateEventTagSuggestions(
      { year: null, id: 'mystery-event', name: 'Mystery Event', eventType: 'event' },
      { referenceDate: '2028-05-10' }
    );
    expect(tbaSuggested.presets.compact.tag).toContain('28');
    expect(tbaSuggested.presets.compact.tag).not.toMatch(/null|undefined|NaN/i);
  });

  test('extractCityCode handles curated cities (Fukuoka->FKO never FUK), excludes regions, and falls back safely', () => {
    expect(extractCityCode({ name: 'GO Fest: Fukuoka 2026', isInPerson: true, inPersonCity: 'Fukuoka' })).toBe('FKO');
    expect(extractCityCode({ name: 'GO Tour: Alola - Kaohsiung 2027', isInPerson: true, inPersonCity: 'Kaohsiung' })).toBe('KHH');
    expect(extractCityCode({ name: 'GO Tour: Alola - Los Angeles 2027', isInPerson: true, inPersonCity: 'Los Angeles' })).toBe('LA');
    expect(extractCityCode({ name: 'GO Fest 2026: New York City', isInPerson: true, inPersonCity: 'New York City' })).toBe('NYC');
    expect(extractCityCode({ name: 'GO Fest 2026: London', isInPerson: true, inPersonCity: 'London' })).toBe('LON');
    expect(extractCityCode({ name: 'GO Fest 2026: Osaka', isInPerson: true, inPersonCity: 'Osaka' })).toBe('OSA');

    // Global Alola tour must NOT treat "Alola" as a city
    expect(
      extractCityCode({ name: 'Pokémon GO Tour: Alola - Global 2027', isInPerson: false, inPersonCity: null })
    ).toBeNull();

    // Unknown future in-person cities
    expect(extractCityCode({ name: 'City Safari: Lisbon', isInPerson: true, inPersonCity: 'Lisbon' })).toBe('LIS');
    expect(extractCityCode({ name: 'City Safari: San Diego', isInPerson: true, inPersonCity: 'San Diego' })).toBe('SD');

    // Non-in-person generic lead-up events ("Road to Los Angeles") must NOT extract a city or recommend ev_inperson/ev_locbg
    const roadToLa = {
      id: 'road-to-los-angeles-2027',
      name: 'Road to Los Angeles',
      eventType: 'event',
      year: 2027,
      isInPerson: false,
      inPersonCity: null,
    };
    expect(extractCityCode(roadToLa)).toBeNull();
    const roadToLaRecs = generateEventTagSuggestions(roadToLa).recommendedTaxonomyTags.map(
      (t) => t.tagId
    );
    expect(roadToLaRecs).not.toContain('ev_inperson');
    expect(roadToLaRecs).not.toContain('ev_locbg');
  });

  test('GO Fest/Tour G*-initial cities (Goyang) hyphenate cleanly with 0 prefix overlap against Global EV-GF26G/EV-GT26G', () => {
    const gfGlobal = generateEventTagSuggestions({
      id: 'gofest-global-2026',
      name: 'Pokémon GO Fest 2026: Global',
      eventType: 'pokemon-go-fest',
      year: 2026,
    });
    const gfGoyang = generateEventTagSuggestions({
      id: 'gofest-goyang-2026',
      name: 'Pokémon GO Fest 2026: Goyang',
      eventType: 'pokemon-go-fest',
      year: 2026,
      isInPerson: true,
      inPersonCity: 'Goyang',
    });
    const gtGlobal = generateEventTagSuggestions({
      id: 'gotour-global-2026',
      name: 'Pokémon GO Tour 2026: Global',
      eventType: 'pokemon-go-tour',
      year: 2026,
    });
    const gtGoyang = generateEventTagSuggestions({
      id: 'gotour-goyang-2026',
      name: 'Pokémon GO Tour 2026: Goyang',
      eventType: 'pokemon-go-tour',
      year: 2026,
      isInPerson: true,
      inPersonCity: 'Goyang',
    });

    expect(gfGlobal.presets.namespace.tag).toBe('EV-GF26G');
    expect(gfGoyang.presets.namespace.tag).toBe('EV-GF26-GOY');
    expect(gtGlobal.presets.namespace.tag).toBe('EV-GT26G');
    expect(gtGoyang.presets.namespace.tag).toBe('EV-GT26-GOY');
    expect(gfGoyang.presets.namespace.tag.toLowerCase().startsWith('ev-gf26g')).toBe(false);
    expect(gtGoyang.presets.namespace.tag.toLowerCase().startsWith('ev-gt26g')).toBe(false);

    const gfLint = lintTagName(gfGoyang.presets.namespace.tag, [
      ...ALL_31_DEFAULT_ENABLED_NAMES,
      gfGlobal.presets.namespace.tag,
    ]);
    expect(gfLint).toMatchObject({ valid: true, errors: [], warnings: [] });

    const gtLint = lintTagName(gtGoyang.presets.namespace.tag, [
      ...ALL_31_DEFAULT_ENABLED_NAMES,
      gtGlobal.presets.namespace.tag,
    ]);
    expect(gtLint).toMatchObject({ valid: true, errors: [], warnings: [] });

    // Featured species namespace sub-tags for G* cities (curated Goyang & fallback Geneva) must align with primary and avoid PREFIX_OVERLAP against Global EV-GF26G / EV-GT26G
    const gCityCases = [
      {
        event: {
          id: 'gofest-goyang-2026',
          name: 'Pokémon GO Fest 2026: Goyang',
          eventType: 'pokemon-go-fest',
          year: 2026,
          isInPerson: true,
          inPersonCity: 'Goyang',
          featuredPokemon: [{ name: 'Pikachu', dexId: 25 }],
        },
        expectedPrimary: 'EV-GF26-GOY',
        expectedSpeciesSubTag: 'EV-GF26-GOY-Pikach',
        globalPeer: gfGlobal.presets.namespace.tag,
      },
      {
        event: {
          id: 'gotour-goyang-2026',
          name: 'Pokémon GO Tour 2026: Goyang',
          eventType: 'pokemon-go-tour',
          year: 2026,
          isInPerson: true,
          inPersonCity: 'Goyang',
          featuredPokemon: [{ name: 'Pikachu', dexId: 25 }],
        },
        expectedPrimary: 'EV-GT26-GOY',
        expectedSpeciesSubTag: 'EV-GT26-GOY-Pikach',
        globalPeer: gtGlobal.presets.namespace.tag,
      },
      {
        event: {
          id: 'gofest-geneva-2026',
          name: 'Pokémon GO Fest 2026: Geneva',
          eventType: 'pokemon-go-fest',
          year: 2026,
          isInPerson: true,
          inPersonCity: 'Geneva',
          featuredPokemon: [{ name: 'Pikachu', dexId: 25 }],
        },
        expectedPrimary: 'EV-GF26-GEN',
        expectedSpeciesSubTag: 'EV-GF26-GEN-Pikach',
        globalPeer: gfGlobal.presets.namespace.tag,
      },
    ];

    for (const { event, expectedPrimary, expectedSpeciesSubTag, globalPeer } of gCityCases) {
      const res = generateEventTagSuggestions(event, { preset: 'namespace' });
      expect(res.primary.tag).toBe(expectedPrimary);
      const subTagNames = res.subTags.map((s) => s.tag);
      expect(subTagNames).toContain(expectedSpeciesSubTag);

      const peers = [
        ...ALL_31_DEFAULT_ENABLED_NAMES,
        gfGlobal.presets.namespace.tag,
        gtGlobal.presets.namespace.tag,
      ];
      const speciesLint = lintTagName(expectedSpeciesSubTag, peers);
      expect(speciesLint).toMatchObject({ valid: true, errors: [], warnings: [] });
      expect(expectedSpeciesSubTag.toLowerCase().startsWith(globalPeer.toLowerCase())).toBe(false);

      for (const sub of res.subTags) {
        const subLint = lintTagName(sub.tag, peers);
        expect(subLint).toMatchObject({ valid: true, errors: [], warnings: [] });
      }
    }
  });

  test('buildPokemonNickname produces <=12-char surrogate-safe distinct nicknames for complex species', () => {
    expect(buildPokemonNickname('CD26', 'Vulpix')).toBe('CD26 Vulpix');
    expect(buildPokemonNickname('RD26', 'Deoxys (Normal, Defense, Attack, and Speed Formes)')).toBe('RD26 Deoxys');
    expect(buildPokemonNickname('MM26', 'Dynamax Alolan Sandshrew')).toBe('MM26 A-Sands');
    expect(buildPokemonNickname('SM26', 'Super Mega Clefable')).toBe('SM26 Clefabl');

    const nidoF = buildPokemonNickname('CD26', 'Nidoran♀');
    const nidoM = buildPokemonNickname('CD26', 'Nidoran♂');
    expect(nidoF).not.toBe(nidoM);
    expect(nidoF.length).toBeLessThanOrEqual(12);
    expect(nidoM.length).toBeLessThanOrEqual(12);

    const pory1 = buildPokemonNickname('RB26', 'Porygon');
    const pory2 = buildPokemonNickname('RB26', 'Porygon2');
    const poryZ = buildPokemonNickname('RB26', 'Porygon-Z');
    expect(new Set([pory1, pory2, poryZ]).size).toBe(3);

    const tapuK = buildPokemonNickname('RB26', 'Tapu Koko');
    const tapuL = buildPokemonNickname('RB26', 'Tapu Lele');
    expect(tapuK).not.toBe(tapuL);

    const namesToCheck = [
      'Crabominable',
      'Brambleghast',
      'Flabébé',
      "Farfetch'd",
      'Mr. Mime',
      'Mime Jr.',
      'Iron Valiant',
      'Type: Null',
      'Sun Crown Pikachu',
    ];
    for (const sp of namesToCheck) {
      const nick = buildPokemonNickname('CD26', sp);
      expect(nick.length).toBeLessThanOrEqual(12);
      expect(nick).toBe(nick.trim());
    }

    // Caps at 6 and deduplicates colliding nicknames cleanly
    const suggestions = generateEventTagSuggestions({
      id: 'multi-cd-2026',
      name: 'Multi CD',
      eventType: 'community-day',
      year: 2026,
      featuredPokemon: [
        { dexId: 1, name: 'Crabominable' },
        { dexId: 2, name: 'Crabominable (Alt)' },
        { dexId: 3, name: 'Vulpix' },
        { dexId: 4, name: 'Grookey' },
        { dexId: 5, name: 'Scorbunny' },
        { dexId: 6, name: 'Sobble' },
        { dexId: 7, name: 'Pikachu' },
      ],
    });
    expect(suggestions.pokemonNicknames).toHaveLength(6);
    const uniqueNicks = new Set(suggestions.pokemonNicknames.map((n) => n.nickname.toLowerCase()));
    expect(uniqueNicks.size).toBe(6);
    for (const entry of suggestions.pokemonNicknames) {
      expect(entry.nickname.length).toBeLessThanOrEqual(12);
      expect(entry.length).toBe(entry.nickname.length);
    }

    // CJK multi-word compaction preserves Unicode letters cleanly without emptying out
    const cjkNick = buildPokemonNickname('CD26', 'ピカチュウ ホリデー');
    expect(cjkNick.length).toBeLessThanOrEqual(12);
    expect(cjkNick.length).toBeGreaterThan('CD26'.length);
    expect(cjkNick.startsWith('CD26 ')).toBe(true);

    // Pre-existing lone UTF-16 surrogates are stripped while valid emoji surrogate pairs stay intact
    const hasLoneSurrogate = (s) => {
      for (let i = 0; i < s.length; i += 1) {
        const c = s.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff) {
          const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
          if (next < 0xdc00 || next > 0xdfff) return true;
          i += 1;
        } else if (c >= 0xdc00 && c <= 0xdfff) {
          return true;
        }
      }
      return false;
    };

    const loneHigh = buildPokemonNickname('CD26', 'Pika\uD83Dchu');
    const loneLow = buildPokemonNickname('CD26', 'Pika\uDE00chu');
    const emojiPair = buildPokemonNickname('CD26', '✨Pikachu🔥Charizard');
    expect(loneHigh).toBe('CD26 Pikachu');
    expect(loneLow).toBe('CD26 Pikachu');
    expect(hasLoneSurrogate(loneHigh)).toBe(false);
    expect(hasLoneSurrogate(loneLow)).toBe(false);
    expect(hasLoneSurrogate(emojiPair)).toBe(false);
    expect(emojiPair.length).toBeLessThanOrEqual(12);
  });

  test('ensureLintSafeTag disambiguates hostile generic titles and colliding custom tagMap entries', () => {
    const hostileNames = [
      'Mega Evolution Event',
      'Dynamax Discovery',
      'Count the Stars',
      'Global Festival',
      '4* Shiny Shadow & Raid!',
      '2026',
      '',
    ];

    for (const title of hostileNames) {
      const res = generateEventTagSuggestions({
        id: 'hostile-ev',
        name: title,
        eventType: 'event',
        year: 2026,
      });
      for (const style of TAG_PRESET_STYLES) {
        expect(res.presets[style].lint.valid).toBe(true);
        expect(res.presets[style].lint.errors).toEqual([]);
        if (style !== 'community') {
          expect(res.presets[style].lint.warnings).toEqual([]);
        }
      }
    }

    // Colliding custom tagMap (both exact duplicate and short prefix overlap!)
    const collidingMap = createDefaultTagMap();
    collidingMap.ev_global = { name: 'CDay', enabled: true };
    collidingMap.ev_inperson = { name: 'EV-CD', enabled: true };

    const disambig = generateEventTagSuggestions(
      { id: 'grookey-cd', name: 'Grookey Community Day', eventType: 'community-day', year: 2026 },
      { preset: 'compact', tagMap: collidingMap }
    );
    expect(disambig.presets.compact.lint.valid).toBe(true);
    expect(disambig.presets.compact.lint.errors).toEqual([]);
    expect(disambig.presets.compact.lint.warnings).toEqual([]);
    expect(disambig.presets.namespace.lint.valid).toBe(true);
    expect(disambig.presets.namespace.lint.errors).toEqual([]);
    expect(disambig.presets.namespace.lint.warnings).toEqual([]);

    // Disabled colliding tag does NOT interfere
    const disabledMap = createDefaultTagMap();
    disabledMap.ev_global = { name: 'CDay-26', enabled: false };
    const untouched = generateEventTagSuggestions(
      { id: 'grookey-cd', name: 'Grookey Community Day', eventType: 'community-day', year: 2026 },
      { preset: 'compact', tagMap: disabledMap }
    );
    expect(untouched.presets.compact.tag).toBe('CDay-26');

    const safeDirect = ensureLintSafeTag('shiny', { style: 'compact' });
    expect(safeDirect.lint.valid).toBe(true);
    expect(safeDirect.lint.warnings).toEqual([]);

    // Hostile 8-tag custom tagMap blocking Ev/Go/Pk/Pg/Alt + 1-letter 'X' + 'X100-Evt-26'
    const hostile8TagMap = {
      ev_inperson: { name: 'CDay', enabled: true },
      ev_locbg: { name: 'Ev', enabled: true },
      ev_global: { name: 'Go', enabled: true },
      ev_shbg: { name: 'Pk', enabled: true },
      keep_trophy: { name: 'Pg', enabled: true },
      pvp_gl: { name: 'Alt', enabled: true },
      pvp_ul: { name: 'X', enabled: true },
      pvp_ml: { name: 'X100-Evt-26', enabled: true },
    };
    const hostileRes = generateEventTagSuggestions(
      { id: 'cd-reg', name: 'Grookey Community Day', eventType: 'community-day', year: 2026 },
      { preset: 'compact', tagMap: hostile8TagMap }
    );
    expect(hostileRes.primary.lint.valid).toBe(true);
    expect(hostileRes.primary.lint.errors).toEqual([]);
    expect(hostileRes.primary.lint.warnings).toEqual([]);
    expect(hostileRes.presets.namespace.lint.valid).toBe(true);
    expect(hostileRes.presets.namespace.lint.errors).toEqual([]);
    expect(hostileRes.presets.namespace.lint.warnings).toEqual([]);
  });

  test('recommendedTaxonomyTags uses dynamic TAG_DEFINITION_BY_ID colors and honors custom/disabled tagMap', () => {
    const customMap = createDefaultTagMap();
    customMap.op_2xxfer = { name: 'Xfer2x', enabled: true };
    customMap.op_evocd = { name: 'OP-EvoCD', enabled: false };

    const res = generateEventTagSuggestions(
      {
        id: 'mega-cd-2026',
        name: 'Community Day',
        eventType: 'community-day',
        year: 2026,
        hasBackgroundLikely: true,
        bonuses: [{ text: '2× Transfer Candy', tier: 'free', category: 'catch' }],
        metaSummary: { hasPvpGl: true, hasPvpUl: true, hasPvpMl: true, hasPveTop: true, hasMaxMeta: true },
      },
      { tagMap: customMap }
    );

    const byId = new Map(res.recommendedTaxonomyTags.map((t) => [t.tagId, t]));
    expect(byId.has('op_evocd')).toBe(false); // Disabled tag omitted
    expect(byId.get('op_2xxfer')).toMatchObject({
      tagId: 'op_2xxfer',
      tagName: 'Xfer2x',
      hashQuery: '#xfer2x',
      color: TAG_DEFINITION_BY_ID.op_2xxfer.color,
    });

    for (const item of res.recommendedTaxonomyTags) {
      expect(TAG_DEFINITION_BY_ID).toHaveProperty(item.tagId);
      expect(item.color).toBe(TAG_DEFINITION_BY_ID[item.tagId].color);
    }

    // Pluralized bonuses ("2× Max Particles from Power Spots", "2 Special Trades per day") trigger taxonomy tags cleanly
    const pluralRes = generateEventTagSuggestions({
      id: 'plural-bonus-event',
      name: 'Weekend Bonus',
      eventType: 'event',
      year: 2026,
      bonuses: [
        { text: '2× Max Particles from Power Spots', tier: 'free', category: 'max' },
        { text: '2 Special Trades per day', tier: 'free', category: 'trade' },
      ],
    });
    const pluralIds = pluralRes.recommendedTaxonomyTags.map((t) => t.tagId);
    expect(pluralIds).toContain('max_atk');
    expect(pluralIds).toContain('max_wip');
    expect(pluralIds).toContain('tr_spec');
    expect(pluralIds).toContain('tr_mirror');
  });

  test('full 78-event live_events_snapshot.json sweep passes lint across all 3 presets', () => {
    const normalized = normalizeUpcomingEventsPayload(bundledLiveEventsSnapshot);
    expect(normalized.events.length).toBeGreaterThanOrEqual(70);

    for (const ev of normalized.events) {
      for (const preset of TAG_PRESET_STYLES) {
        const res = generateEventTagSuggestions(ev, { preset, referenceDate: '2026-11-28' });
        expect(res.primary.style).toBe(preset);
        expect(res.primary.tag).not.toMatch(/null|undefined|NaN/i);
        expect(res.primary.lint.valid).toBe(true);
        expect(res.primary.lint.errors).toEqual([]);
        if (preset !== 'community') {
          expect(res.primary.lint.warnings).toEqual([]);
        }
        for (const sub of res.subTags) {
          expect(sub.lint.valid).toBe(true);
          expect(sub.lint.errors).toEqual([]);
        }
        for (const nick of res.pokemonNicknames) {
          expect(nick.nickname.length).toBeLessThanOrEqual(12);
          expect(nick.nickname).not.toMatch(/null|undefined|NaN/i);
        }
      }
    }

    // Check specific real snapshot events
    const tbaRaidHour = normalized.events.find((e) => e.id === 'raidhour20261125');
    if (tbaRaidHour) {
      const tbaTags = generateEventTagSuggestions(tbaRaidHour);
      expect(tbaTags.presets.compact.tag).toBe('RaidHr-26');
      expect(tbaTags.presets.namespace.tag).toBe('EV-RH26');
    }

    const clefable = normalized.events.find((e) => /clefable/i.test(e.name));
    if (clefable) {
      const clefTags = generateEventTagSuggestions(clefable);
      expect(clefTags.presets.compact.tag).toBe('SMega-26');
      expect(clefTags.presets.namespace.tag).toBe('EV-SMega26');
    }

    const hatchDay = normalized.events.find((e) => /^hatch day$/i.test(e.name));
    if (hatchDay) {
      const hatchTags = generateEventTagSuggestions(hatchDay);
      expect(hatchTags.presets.compact.tag).toBe('HatchDay-26');
      expect(hatchTags.presets.namespace.tag).toBe('EV-Hatch26');
    }
  });

  test('Bug A3: Road to lead-ups, Ultra Unlock, and Max Finale/Finale never collide with flagship tags or emit profane GoFest MF', () => {
    const leadUpEvents = normalizeUpcomingEventsPayload({
      events: [
        { eventID: 'rt-tour-la', name: 'Road to GO Tour: Los Angeles', eventType: 'event' },
        { eventID: 'rt-tour-kalos-la', name: 'Road to Pokémon GO Tour: Kalos - Los Angeles', eventType: 'event' },
        { eventID: 'rt-tour-kalos', name: 'Road to Pokémon GO Tour: Kalos', eventType: 'event' },
        { eventID: 'rt-fest-nyc', name: 'Road to GO Fest: New York City', eventType: 'event' },
        { eventID: 'rt-wild-fuk', name: 'Road to GO Wild Area: Fukuoka', eventType: 'event' },
        { eventID: 'gf-ultra-unlock', name: 'Pokémon GO Fest 2026: Ultra Unlock', eventType: 'event' },
      ].map((e) => ({
        ...e,
        start: '2026-07-01T10:00:00.000',
        end: '2026-07-05T20:00:00.000',
      })),
    }).events;

    const forbiddenFlagshipTags = new Set([
      'Tour LA',
      'GoTour 26',
      'GoFest NYC',
      'GoFest 26',
      'WildArea 26',
      'EV-GT26LA',
      'EV-GT26G',
      'EV-GF26NYC',
      'EV-GF26G',
      'EV-WA26',
    ]);

    for (const ev of leadUpEvents) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();

      const res = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-07-01' });
      expect(forbiddenFlagshipTags.has(res.presets.community.tag)).toBe(false);
      expect(forbiddenFlagshipTags.has(res.presets.namespace.tag)).toBe(false);
      expect(res.presets.namespace.tag).not.toMatch(/^EV-(?:GT26|GF26|WA26)/);
      expect(res.budgetAdvice.action).toBe('reuse');
      const recIds = res.recommendedTaxonomyTags.map((t) => t.tagId);
      expect(recIds).not.toContain('ev_inperson');
      expect(recIds).not.toContain('ev_locbg');
    }

    // Non-city global subtitles: Max Finale & Finale normalize global and never emit GoFest MF
    const finaleEvents = normalizeUpcomingEventsPayload({
      events: [
        { eventID: 'gf-max-finale', name: 'Pokémon GO Fest 2026: Max Finale', eventType: 'pokemon-go-fest' },
        { eventID: 'gf-finale', name: 'Pokémon GO Fest 2026: Finale', eventType: 'pokemon-go-fest' },
      ].map((e) => ({
        ...e,
        start: '2026-08-22T10:00:00.000',
        end: '2026-08-23T18:00:00.000',
      })),
    }).events;

    for (const ev of finaleEvents) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();

      const res = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-08-22' });
      expect(res.presets.community.tag).toBe('GoFest 26');
      expect(res.presets.compact.tag).toBe('GoFest-26');
      expect(res.presets.namespace.tag).toBe('EV-GF26G');
      expect(res.presets.community.tag).not.toBe('GoFest MF');
      expect(res.presets.namespace.tag).not.toContain('MF');
    }

    // Even if stale/unnormalized inPersonCity: 'Max Finale' is passed directly, MF is blocked
    expect(
      extractCityCode({
        id: 'stale-mf',
        name: 'Pokémon GO Fest 2026: Max Finale',
        eventType: 'pokemon-go-fest',
        isInPerson: true,
        inPersonCity: 'Max Finale',
      })
    ).toBeNull();
  });

  test('Bug A4: cleanSpeciesForNickname preserves Calyrex riders, Origin Forme legendaries, Crowned/Fused/Apex bosses, and Nidoran gender symbols', () => {
    expect(buildPokemonNickname('RB26', 'Shadow Rider Calyrex')).toBe('RB26 Calyrex');
    expect(buildPokemonNickname('RB26', 'Ice Rider Calyrex')).toBe('RB26 Calyrex');

    const riderSuggestions = generateEventTagSuggestions({
      id: 'calyrex-raids',
      name: 'Shadow Rider Calyrex & Ice Rider Calyrex Raid Day',
      eventType: 'raid-day',
      year: 2026,
      featuredPokemon: [
        { name: 'Shadow Rider Calyrex', dexId: 898 },
        { name: 'Ice Rider Calyrex', dexId: 898 },
      ],
    });
    const subTagNames = riderSuggestions.subTags.map((s) => s.tag);
    expect(subTagNames.some((t) => /Calyre/i.test(t))).toBe(true);
    expect(subTagNames.some((t) => /Riderc|Icerid/i.test(t))).toBe(false);

    // Origin Forme legendaries must remain distinct and keep species names
    const oDialga = buildPokemonNickname('RB26', 'Origin Forme Dialga');
    const oPalkia = buildPokemonNickname('RB26', 'Origin Forme Palkia');
    const oGiratina = buildPokemonNickname('RB26', 'Origin Forme Giratina');
    expect(new Set([oDialga, oPalkia, oGiratina]).size).toBe(3);
    expect(oDialga).toContain('Dialga');
    expect(oPalkia).toContain('Palkia');
    expect(oGiratina).toContain('Girat');
    expect(oDialga).not.toContain('OriForm');

    expect(buildPokemonNickname('RB26', 'Crowned Sword Zacian')).toContain('Zacian');
    expect(buildPokemonNickname('RB26', 'Crowned Shield Zamazenta')).toContain('Zama');
    expect(buildPokemonNickname('RB26', 'Dusk Mane Necrozma')).toContain('Necroz');
    expect(buildPokemonNickname('RB26', 'Dawn Wings Necrozma')).toContain('Necroz');
    expect(buildPokemonNickname('RB26', 'Apex Shadow Lugia')).toContain('Lugia');

    const nidoF = buildPokemonNickname('RS26', 'Nidoran (Female)');
    const nidoM = buildPokemonNickname('RS26', 'Nidoran (Male)');
    expect(nidoF.endsWith('♀')).toBe(true);
    expect(nidoM.endsWith('♂')).toBe(true);
    expect(nidoF.length).toBeLessThanOrEqual(MAX_POGO_NICKNAME_LENGTH);
    expect(nidoM.length).toBeLessThanOrEqual(MAX_POGO_NICKNAME_LENGTH);
    expect(nidoF).not.toBe(nidoM);
  });

  test('Bug A5: official Pokémon GO Blog transfer-candy and evolve-XP bonus wording maintains 100% parity with eventSearchBuilder', () => {
    const cases = [
      {
        bonusText: '2× Candy for transferring Pokémon',
        expectedTagId: 'op_2xxfer',
        expectedRecipeId: 'bonus-2x-xfer',
      },
      {
        bonusText: 'Double Candy for transferring Pokémon',
        expectedTagId: 'op_2xxfer',
        expectedRecipeId: 'bonus-2x-xfer',
      },
      {
        bonusText: '2× Evolving XP',
        expectedTagId: 'op_evoxp',
        expectedRecipeId: 'bonus-2x-evolve',
      },
    ];

    for (const { bonusText, expectedTagId, expectedRecipeId } of cases) {
      const ev = {
        id: `parity-${expectedTagId}`,
        name: 'Official Blog Bonus Spotlight',
        eventType: 'pokemon-spotlight-hour',
        year: 2026,
        status: 'active',
        bonuses: [{ text: bonusText, tier: 'free', category: 'general' }],
        dexIds: [25],
        familyIds: [25, 26, 172],
        featuredPokemon: [{ name: 'Pikachu', dexId: 25, sourceBucket: 'spawns', pokemonClass: 'standard' }],
      };

      const tags = generateEventTagSuggestions(ev, { referenceDate: '2026-12-01' });
      const recipes = buildUpcomingEventSearchStrings(ev, { referenceDate: '2026-12-01' });
      expect(tags.recommendedTaxonomyTags.map((t) => t.tagId)).toContain(expectedTagId);
      expect(recipes.some((r) => r.id === expectedRecipeId)).toBe(true);
    }
  });

  test('Bug A6: generateEventTagSuggestions tolerates tampered non-array variantTags without throwing', () => {
    for (const badVariantTags of ['Mega', 42, {}, null]) {
      const tamperedEvent = {
        id: 'tampered-variant-tags',
        name: 'Tampered Cache Event',
        eventType: 'raid-day',
        year: 2026,
        featuredPokemon: [
          {
            dexId: 36,
            name: 'Clefable',
            canBeShiny: false,
            variantTags: badVariantTags,
          },
        ],
      };

      expect(() =>
        generateEventTagSuggestions(tamperedEvent, { referenceDate: '2026-12-01' })
      ).not.toThrow();
      const res = generateEventTagSuggestions(tamperedEvent, { referenceDate: '2026-12-01' });
      expect(res.primary.lint.valid).toBe(true);
      expect(res.primary.lint.errors).toEqual([]);
    }
  });

  test('Bug A9: compound non-city subtitles, numbered Part/Day subtitles, and Road to City Safari never emit bogus city or flagship tags', () => {
    const globalTourSubtitles = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'tour-kalos-max-finale',
          name: 'Pokémon GO Tour: Kalos - Max Finale',
          eventType: 'pokemon-go-tour',
        },
        {
          eventID: 'tour-kalos-encore',
          name: 'Pokémon GO Tour: Kalos - Encore',
          eventType: 'pokemon-go-tour',
        },
        {
          eventID: 'tour-kalos-finale',
          name: 'Pokémon GO Tour: Kalos - Finale',
          eventType: 'pokemon-go-tour',
        },
      ].map((e) => ({
        ...e,
        start: '2026-03-01T10:00:00.000',
        end: '2026-03-02T18:00:00.000',
      })),
    }).events;

    for (const ev of globalTourSubtitles) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();
      const tags = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-03-01' });
      expect(tags.presets.community.tag).toBe('GoTour 26');
      expect(tags.presets.compact.tag).toBe('GoTour-26');
      expect(tags.presets.namespace.tag).toBe('EV-GT26G');
      expect(tags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('ev_inperson');
      expect(tags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('ev_locbg');
    }

    const numberedGoFest = normalizeUpcomingEventsPayload({
      events: [
        { eventID: 'gf-part-1', name: 'Pokémon GO Fest 2026: Part 1', eventType: 'pokemon-go-fest' },
        { eventID: 'gf-day-1', name: 'Pokémon GO Fest 2026: Day 1', eventType: 'pokemon-go-fest' },
      ].map((e) => ({
        ...e,
        start: '2026-07-04T10:00:00.000',
        end: '2026-07-05T18:00:00.000',
      })),
    }).events;

    for (const ev of numberedGoFest) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
      expect(extractCityCode(ev)).toBeNull();
      const tags = generateEventTagSuggestions(ev, { preset: 'community', referenceDate: '2026-07-04' });
      expect(tags.presets.community.tag).toBe('GoFest 26');
      expect(tags.presets.community.tag).not.toBe('GoFest PAR');
      expect(tags.presets.namespace.tag).toBe('EV-GF26G');
    }

    // Stale unnormalized inPersonCity / isInPerson direct calls also stay guarded
    expect(
      extractCityCode({
        id: 'stale-part1',
        name: 'Pokémon GO Fest 2026: Part 1',
        eventType: 'pokemon-go-fest',
        isInPerson: true,
        inPersonCity: 'Part 1',
      })
    ).toBeNull();
    expect(
      extractCityCode({
        id: 'stale-kalos-mf',
        name: 'Pokémon GO Tour: Kalos - Max Finale',
        eventType: 'pokemon-go-tour',
        isInPerson: true,
        inPersonCity: 'Kalos - Max Finale',
      })
    ).toBeNull();
    expect(
      extractCityCode({
        id: 'stale-kalos-mf-no-city',
        name: 'Pokémon GO Tour: Kalos - Max Finale',
        eventType: 'pokemon-go-tour',
        isInPerson: true,
        inPersonCity: null,
      })
    ).toBeNull();

    // Row 8 symmetry: "Road to City Safari: Barcelona" (eventType: 'event') must NOT collide with Safari 26
    const roadToSafari = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'road-to-city-safari-bcn',
          name: 'Road to City Safari: Barcelona',
          eventType: 'event',
          start: '2026-09-20T10:00:00.000',
          end: '2026-09-25T20:00:00.000',
        },
      ],
    }).events[0];
    expect(roadToSafari.isInPerson).toBe(false);
    expect(roadToSafari.inPersonCity).toBeNull();
    const roadToSafariTags = generateEventTagSuggestions(roadToSafari, {
      preset: 'community',
      referenceDate: '2026-09-20',
    });
    expect(roadToSafariTags.presets.community.tag).not.toBe('Safari 26');
    expect(roadToSafariTags.presets.namespace.tag).not.toBe('EV-Saf26');
    expect(roadToSafariTags.budgetAdvice.action).toBe('reuse');
    expect(roadToSafariTags.recommendedTaxonomyTags.map((t) => t.tagId)).not.toContain('ev_inperson');

    // Real City Safari: Barcelona still classifies as Safari 26 with BCN city sub-tag
    const realSafari = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'city-safari-bcn',
          name: 'Pokémon GO City Safari: Barcelona',
          eventType: 'city-safari',
          start: '2026-09-26T10:00:00.000',
          end: '2026-09-27T18:00:00.000',
        },
      ],
    }).events[0];
    expect(realSafari.isInPerson).toBe(true);
    expect(realSafari.inPersonCity).toBe('Barcelona');
    const realSafariTags = generateEventTagSuggestions(realSafari, {
      preset: 'community',
      referenceDate: '2026-09-26',
    });
    expect(realSafariTags.presets.community.tag).toBe('Safari 26');
    expect(realSafariTags.subTags.some((s) => s.tag === 'Saf-BCN26')).toBe(true);
  });
});
