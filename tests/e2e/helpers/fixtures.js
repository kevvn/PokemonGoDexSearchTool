import { expect } from 'vitest';
import { validateSearchString } from '../../../src/models/searchEngine.js';
import {
  ALL_TAG_DEFINITIONS,
  TAG_DEFINITION_BY_ID,
  createDefaultTagMap,
  lintTagName,
} from '../../../src/models/tagModel.js';

export const DEFAULT_ENABLED_TAG_NAMES = Object.freeze(
  ALL_TAG_DEFINITIONS.filter((d) => !d.optional).map((d) => d.defaultName)
);

/**
 * Extracts preset IDs structurally from `TAG_PRESET_STYLES` whether exported
 * as an array of strings, array of `{ id }`, or keyed object.
 */
export function extractPresetStyleIds(tagPresetStyles) {
  if (Array.isArray(tagPresetStyles)) {
    return tagPresetStyles.map((item) => (typeof item === 'string' ? item : item?.id));
  }
  if (tagPresetStyles && typeof tagPresetStyles === 'object') {
    return Object.keys(tagPresetStyles).map((k) => {
      const val = tagPresetStyles[k];
      if (typeof val === 'string') return val;
      if (val && typeof val === 'object' && typeof val.id === 'string') return val.id;
      return k;
    });
  }
  return [];
}

/**
 * Builds a raw ScrapedDuck `events.min.json` wire record (including a realistic
 * `cdn.leekduck.com` image URL so tests prove image stripping end-to-end).
 */
export function makeRawScrapedDuckEvent(overrides = {}) {
  const id = overrides.eventID || 'synthetic-event-2026';
  return {
    eventID: id,
    name: 'Synthetic Event 2026',
    eventType: 'event',
    heading: 'Event',
    link: `https://leekduck.com/events/${id}/`,
    image: `https://cdn.leekduck.com/assets/img/events/${id}.jpg`,
    start: '2026-12-01T10:00:00.000',
    end: '2026-12-03T20:00:00.000',
    extraData: {
      generic: { hasSpawns: false, hasFieldResearchTasks: false },
    },
    ...overrides,
  };
}

/**
 * Builds a raw ScrapedDuck `raids.min.json` wire entry using live `{ name, image }`
 * objects for `types` and `boostedWeather`.
 */
export function makeRawLiveRaid(overrides = {}) {
  return {
    name: 'Mega Clefable',
    tier: 'Mega Raids',
    canBeShiny: true,
    image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm36.fMEGA.icon.png',
    types: [
      { name: 'fairy', image: 'https://cdn.leekduck.com/assets/img/pokemon_types/fairy.png' },
    ],
    boostedWeather: [
      { name: 'cloudy', image: 'https://cdn.leekduck.com/assets/img/weather/cloudy.png' },
    ],
    combatPower: {
      normal: { min: 1326, max: 1392 },
      boosted: { min: 1658, max: 1741 },
    },
    ...overrides,
  };
}

/**
 * Builds a raw ScrapedDuck `research.min.json` wire entry (supports HTML `<span>`
 * and duplicate rewards to verify sanitization & deduplication).
 */
export function makeRawLiveResearch(overrides = {}) {
  return {
    text: '<span>Catch 5 Pokémon</span>',
    type: 'event',
    rewards: [
      {
        name: 'Pikachu',
        image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm25.icon.png',
        canBeShiny: true,
        combatPower: { min: 369, max: 402 },
      },
    ],
    ...overrides,
  };
}

/**
 * Builds a raw ScrapedDuck `eggs.min.json` wire entry.
 */
export function makeRawLiveEgg(overrides = {}) {
  return {
    name: 'Larvesta',
    eggType: '5 km',
    isAdventureSync: false,
    isRegional: false,
    isGiftExchange: false,
    canBeShiny: true,
    rarity: 5,
    image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm636.icon.png',
    combatPower: { min: 794, max: 848 },
    ...overrides,
  };
}

/**
 * Builds a raw ScrapedDuck `rocketLineups.min.json` wire entry.
 */
export function makeRawLiveRocketLineup(overrides = {}) {
  return {
    name: 'Giovanni',
    title: 'Team GO Rocket Boss',
    type: '',
    image: 'https://cdn.leekduck.com/assets/img/rocket/giovanni.png',
    firstPokemon: [
      {
        name: 'Persian',
        types: ['normal'],
        isEncounter: false,
        canBeShiny: false,
        image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm53.icon.png',
      },
    ],
    secondPokemon: [
      {
        name: 'Kangaskhan',
        types: ['normal'],
        isEncounter: false,
        canBeShiny: false,
        image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm115.icon.png',
      },
    ],
    thirdPokemon: [
      {
        name: 'Zekrom',
        types: ['dragon', 'electric'],
        isEncounter: true,
        canBeShiny: true,
        image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm644.icon.png',
      },
    ],
    ...overrides,
  };
}

/**
 * All 22 Design Spec §5.1 event patterns for comprehensive F6 cross-event
 * naming, reserved-keyword avoidance, budget action, and EV-* prefix-overlap testing.
 */
export const ALL_22_EVENT_TYPE_FIXTURES = [
  {
    key: 'cd-regular',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'grookey-community-day-2026',
      name: 'Grookey Community Day',
      eventType: 'community-day',
      heading: 'Community Day',
      start: '2026-01-18T14:00:00.000',
      end: '2026-01-18T17:00:00.000',
      extraData: { communityday: { spawns: [{ name: 'Grookey' }], shinies: [{ name: 'Grookey' }], bonuses: [{ text: '3× Catch Stardust' }], bonusDisclaimers: [], specialresearch: [] } },
    }),
  },
  {
    key: 'cd-classic',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'deino-community-day-classic-2026',
      name: 'Deino Community Day Classic',
      eventType: 'community-day',
      heading: 'Community Day Classic',
      start: '2026-05-16T14:00:00.000',
      end: '2026-05-16T17:00:00.000',
      extraData: { communityday: { spawns: [{ name: 'Deino' }], shinies: [{ name: 'Deino' }], bonuses: [{ text: '3× Catch XP' }], bonusDisclaimers: [], specialresearch: [] } },
    }),
  },
  {
    key: 'cd-december-recap',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'december-communityday2026',
      name: 'December Community Day 2026',
      eventType: 'community-day',
      heading: 'Community Day',
      start: '2026-12-12T14:00:00.000',
      end: '2026-12-13T17:00:00.000',
      extraData: { communityday: { spawns: [{ name: 'Grookey' }, { name: 'Pawniard' }], shinies: [{ name: 'Grookey' }], bonuses: [{ text: '2× Catch XP' }], bonusDisclaimers: [], specialresearch: [] } },
    }),
  },
  {
    key: 'go-fest-global',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'pokemon-go-fest-2026-global',
      name: 'Pokémon GO Fest 2026: Global',
      eventType: 'pokemon-go-fest',
      heading: 'Pokémon GO Fest',
      start: '2026-06-27T10:00:00.000',
      end: '2026-06-28T18:00:00.000',
      extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: true } },
    }),
  },
  {
    key: 'go-fest-inperson-nyc',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'pokemon-go-fest-2026-new-york',
      name: 'Pokémon GO Fest 2026: New York City',
      eventType: 'pokemon-go-fest',
      heading: 'Pokémon GO Fest',
      start: '2026-06-05T13:00:00.000Z',
      end: '2026-06-07T23:00:00.000Z',
      extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: true } },
    }),
  },
  {
    key: 'go-tour-global',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'pokemon-go-tour-2027-global',
      name: 'Pokémon GO Tour: Galar – Global',
      eventType: 'pokemon-go-tour',
      heading: 'Pokémon GO Tour',
      start: '2027-02-27T10:00:00.000',
      end: '2027-02-28T18:00:00.000',
    }),
  },
  {
    key: 'go-tour-city-la',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'pokemon-go-tour-2027-los-angeles',
      name: 'Pokémon GO Tour: Galar – Los Angeles',
      eventType: 'pokemon-go-tour',
      heading: 'Pokémon GO Tour',
      start: '2027-02-20T17:00:00.000Z',
      end: '2027-02-22T01:00:00.000Z',
    }),
  },
  {
    key: 'go-wild-area',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'go-wild-area-2026-global',
      name: 'Pokémon GO Wild Area 2026: Global',
      eventType: 'go-wild-area',
      heading: 'GO Wild Area',
      start: '2026-11-14T10:00:00.000',
      end: '2026-11-15T18:00:00.000',
    }),
  },
  {
    key: 'city-safari',
    expectedBudget: 'create',
    event: makeRawScrapedDuckEvent({
      eventID: 'city-safari-seoul-2026',
      name: 'Pokémon GO City Safari: Seoul 2026',
      eventType: 'city-safari',
      heading: 'City Safari',
      start: '2026-10-03T10:00:00.000',
      end: '2026-10-04T18:00:00.000',
    }),
  },
  {
    key: 'raid-day-standard',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'regidrago-raid-day-2026',
      name: 'Regidrago Raid Day',
      eventType: 'raid-day',
      heading: 'Raid Day',
      start: '2026-12-06T14:00:00.000',
      end: '2026-12-06T17:00:00.000',
      extraData: { raidbattles: { bosses: [{ name: 'Regidrago', canBeShiny: true }], shinies: [] } },
    }),
  },
  {
    key: 'raid-day-super-mega',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'clefable-super-mega-raid-day-2026',
      name: 'Clefable Super Mega Raid Day',
      eventType: 'raid-day',
      heading: 'Raid Day',
      start: '2026-11-28T14:00:00.000',
      end: '2026-11-28T17:00:00.000',
    }),
  },
  {
    key: 'raid-hour',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'raidhour20261202',
      name: 'Regidrago Raid Hour',
      eventType: 'raid-hour',
      heading: 'Raid Hour',
      start: '2026-12-02T18:00:00.000',
      end: '2026-12-02T19:00:00.000',
    }),
  },
  {
    key: 'raid-battles',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'mega-metagross-raid-battles-2026',
      name: 'Mega Metagross in Mega Raids',
      eventType: 'raid-battles',
      heading: 'Raid Battles',
      start: '2026-11-25T10:00:00.000',
      end: '2026-12-02T10:00:00.000',
      extraData: { raidbattles: { bosses: [{ name: 'Mega Metagross', canBeShiny: true }], shinies: [] } },
    }),
  },
  {
    key: 'spotlight-hour',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'pokemonspotlighthour2026-12-08',
      name: 'Wimpod Spotlight Hour',
      eventType: 'pokemon-spotlight-hour',
      heading: 'Pokémon Spotlight Hour',
      start: '2026-12-08T18:00:00.000',
      end: '2026-12-08T19:00:00.000',
      extraData: { spotlight: { name: 'Wimpod', canBeShiny: true, bonus: '2× Transfer Candy' } },
    }),
  },
  {
    key: 'max-battles-gmax',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'gigantamax-inteleon-max-battle-day-2026',
      name: 'Gigantamax Inteleon Max Battle Day',
      eventType: 'max-battles',
      heading: 'Max Battles',
      start: '2026-12-05T14:00:00.000',
      end: '2026-12-05T17:00:00.000',
    }),
  },
  {
    key: 'max-battles-dmax',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'dynamax-falinks-max-battles-2026',
      name: 'Dynamax Falinks Max Battles',
      eventType: 'max-battles',
      heading: 'Max Battles',
      start: '2026-12-09T10:00:00.000',
      end: '2026-12-11T20:00:00.000',
    }),
  },
  {
    key: 'max-mondays',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'max-mondays-2026-11-30',
      name: 'Dynamax Cryogonal during Max Monday',
      eventType: 'max-mondays',
      heading: 'Max Mondays',
      start: '2026-11-30T18:00:00.000',
      end: '2026-11-30T19:00:00.000',
    }),
  },
  {
    key: 'research-day',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'staryu-research-day-2026',
      name: 'Staryu Research Day',
      eventType: 'research-day',
      heading: 'Research Day',
      start: '2026-12-06T14:00:00.000',
      end: '2026-12-06T17:00:00.000',
      extraData: { generic: { hasSpawns: false, hasFieldResearchTasks: true } },
    }),
  },
  {
    key: 'hatch-day',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'riolu-hatch-day-2026',
      name: 'Riolu Hatch Day',
      eventType: 'hatch-day',
      heading: 'Hatch Day',
      start: '2026-12-07T14:00:00.000',
      end: '2026-12-07T17:00:00.000',
    }),
  },
  {
    key: 'team-go-rocket',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'team-go-rocket-takeover-2026',
      name: 'Team GO Rocket Takeover',
      eventType: 'team-go-rocket',
      heading: 'Team GO Rocket',
      start: '2026-12-02T00:00:00.000',
      end: '2026-12-06T20:00:00.000',
    }),
  },
  {
    key: 'go-battle-league',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'go-battle-weekend-2026',
      name: 'GO Battle Weekend: Twilight',
      eventType: 'go-battle-league',
      heading: 'GO Battle League',
      start: '2026-12-05T00:00:00.000Z',
      end: '2026-12-06T23:59:59.000Z',
    }),
  },
  {
    key: 'pokestop-showcase',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'pokestop-showcase-2026-12',
      name: 'Wimpod PokéStop Showcase',
      eventType: 'pokestop-showcase',
      heading: 'PokéStop Showcase',
      start: '2026-12-07T10:00:00.000',
      end: '2026-12-09T20:00:00.000',
    }),
  },
  {
    key: 'go-pass',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'go-pass-december-2026',
      name: 'GO Pass: December 2026',
      eventType: 'go-pass',
      heading: 'GO Pass',
      start: '2026-12-01T10:00:00.000',
      end: '2026-12-31T20:00:00.000',
    }),
  },
  {
    key: 'season',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'season-25-radiant-skies',
      name: 'Season 25: Radiant Skies',
      eventType: 'season',
      heading: 'Season',
      start: '2026-12-01T10:00:00.000',
      end: '2027-03-01T10:00:00.000',
    }),
  },
  {
    key: 'generic-event',
    expectedBudget: 'reuse',
    event: makeRawScrapedDuckEvent({
      eventID: 'lush-jungle-2026',
      name: 'Lush Jungle',
      eventType: 'event',
      heading: 'Event',
      start: '2026-12-03T10:00:00.000',
      end: '2026-12-08T20:00:00.000',
      extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: true } },
    }),
  },
];

// --- Pre-Built Realistic Scenario Feed Bundles ---

export const FIXTURE_DEC_CD_RECAP_2026 = {
  events: [
    makeRawScrapedDuckEvent({
      eventID: 'december-communityday2026',
      name: 'December Community Day 2026',
      eventType: 'community-day',
      heading: 'Community Day',
      start: '2026-12-12T14:00:00.000',
      end: '2026-12-13T17:00:00.000',
      extraData: {
        generic: { hasSpawns: true, hasFieldResearchTasks: true },
        communityday: {
          spawns: [
            { name: 'Grookey', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm810.icon.png' },
            { name: 'Pawniard', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm624.icon.png' },
            { name: 'Dreepy', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm885.icon.png' },
            { name: 'Frigibax', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm996.icon.png' },
          ],
          shinies: [
            { name: 'Grookey' },
            { name: 'Pawniard' },
            { name: 'Dreepy' },
            { name: 'Frigibax' },
          ],
          bonuses: [
            { text: '2× XP for catching Pokémon' },
            { text: '2× Stardust for catching Pokémon' },
            { text: '1/2 Hatch Distance when Eggs are placed in Incubators' },
            { text: 'One additional Special Trade can be made for a maximum of two for the day' },
          ],
          bonusDisclaimers: [
            '*Evolve between 9:00 a.m. and 9:00 p.m. local time to get featured attacks.',
          ],
          specialresearch: [],
        },
      },
    }),
  ],
  raids: [],
  research: [],
  eggs: [],
  rocketLineups: [],
};

export const FIXTURE_GO_FEST_GLOBAL_AND_TOKYO_2026 = {
  events: [
    makeRawScrapedDuckEvent({
      eventID: 'pokemon-go-fest-2026-global',
      name: 'Pokémon GO Fest 2026: Global',
      eventType: 'pokemon-go-fest',
      heading: 'Pokémon GO Fest',
      start: '2026-06-27T10:00:00.000',
      end: '2026-06-28T18:00:00.000',
      extraData: {
        generic: { hasSpawns: true, hasFieldResearchTasks: true },
        communityday: {
          spawns: [{ name: 'Sun Crown Pikachu' }, { name: 'Unown' }, { name: 'Zacian' }],
          shinies: [{ name: 'Sun Crown Pikachu' }, { name: 'Unown' }],
          bonuses: [
            { text: '1-hour Lure Module duration' },
            { text: 'Ticket holders: 6 Special Trades per day and increased Shiny chance' },
          ],
          bonusDisclaimers: ['*Paid ticket bonuses apply only to ticket holders.'],
        },
      },
    }),
    makeRawScrapedDuckEvent({
      eventID: 'pokemon-go-fest-2026-tokyo',
      name: 'Pokémon GO Fest 2026: Tokyo',
      eventType: 'pokemon-go-fest',
      heading: 'Pokémon GO Fest',
      start: '2026-06-26T00:00:00.000Z',
      end: '2026-06-28T09:00:00.000Z',
      extraData: {
        generic: { hasSpawns: true, hasFieldResearchTasks: true },
        communityday: {
          spawns: [{ name: 'Unown' }, { name: 'Zekrom' }],
          shinies: [{ name: 'Unown' }],
          bonuses: [
            { text: 'Up to 6 Special Trades in the event park' },
            { text: 'Location Backgrounds available from Tokyo raids' },
          ],
          bonusDisclaimers: ['*City experience add-on required for park bonuses.'],
        },
      },
    }),
  ],
  raids: [],
  research: [],
  eggs: [],
  rocketLineups: [],
};

export const FIXTURE_SUPER_MEGA_CLEFABLE_AND_GMAX_INTELEON = {
  events: [
    makeRawScrapedDuckEvent({
      eventID: 'clefable-super-mega-raid-day-2026',
      name: 'Clefable Super Mega Raid Day',
      eventType: 'raid-day',
      heading: 'Raid Day',
      start: '2026-11-28T14:00:00.000',
      end: '2026-11-28T17:00:00.000',
      extraData: {
        generic: { hasSpawns: false, hasFieldResearchTasks: false },
      },
    }),
    makeRawScrapedDuckEvent({
      eventID: 'gigantamax-inteleon-max-battle-day-2026',
      name: 'Gigantamax Inteleon Max Battle Day',
      eventType: 'max-battles',
      heading: 'Max Battles',
      start: '2026-12-05T14:00:00.000',
      end: '2026-12-05T17:00:00.000',
      extraData: {
        generic: { hasSpawns: false, hasFieldResearchTasks: false },
      },
    }),
  ],
  raids: [
    makeRawLiveRaid({
      name: 'Mega Clefable',
      tier: 'Mega Raids',
      canBeShiny: true,
      types: [
        { name: 'fairy', image: 'https://cdn.leekduck.com/assets/img/pokemon_types/fairy.png' },
      ],
      boostedWeather: [
        { name: 'cloudy', image: 'https://cdn.leekduck.com/assets/img/weather/cloudy.png' },
      ],
      combatPower: {
        normal: { min: 1326, max: 1392 },
        boosted: { min: 1658, max: 1741 },
      },
    }),
  ],
  research: [],
  eggs: [],
  rocketLineups: [],
};

export const FIXTURE_WIMPOD_SPOTLIGHT_2X_XFER = {
  events: [
    makeRawScrapedDuckEvent({
      eventID: 'pokemonspotlighthour2026-12-08',
      name: 'Wimpod Spotlight Hour',
      eventType: 'pokemon-spotlight-hour',
      heading: 'Pokémon Spotlight Hour',
      start: '2026-12-08T18:00:00.000',
      end: '2026-12-08T19:00:00.000',
      extraData: {
        spotlight: {
          name: 'Wimpod',
          canBeShiny: true,
          image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm767.icon.png',
          bonus: '2× Transfer Candy',
        },
      },
    }),
  ],
  raids: [],
  research: [],
  eggs: [],
  rocketLineups: [],
};

export const FIXTURE_TGR_TAKEOVER = {
  events: [
    makeRawScrapedDuckEvent({
      eventID: 'team-go-rocket-takeover-2026-12',
      name: 'Team GO Rocket Takeover: Shadow Zekrom',
      eventType: 'team-go-rocket',
      heading: 'Team GO Rocket',
      start: '2026-12-02T00:00:00.000',
      end: '2026-12-06T20:00:00.000',
      extraData: {
        generic: { hasSpawns: false, hasFieldResearchTasks: true },
        communityday: {
          spawns: [],
          bonuses: [
            { text: 'Use a Charged TM to help a Shadow Pokémon forget Frustration' },
            { text: 'Team GO Rocket balloons appear more frequently' },
          ],
          bonusDisclaimers: [],
        },
      },
    }),
  ],
  raids: [],
  research: [],
  eggs: [],
  rocketLineups: [
    makeRawLiveRocketLineup({ name: 'Giovanni', title: 'Team GO Rocket Boss', type: '' }),
    makeRawLiveRocketLineup({
      name: 'Cliff',
      title: 'Team GO Rocket Leader',
      type: '',
      firstPokemon: [{ name: 'Shadow Cubone', types: ['ground'], isEncounter: true, canBeShiny: true }],
      secondPokemon: [{ name: 'Aerodactyl', types: ['rock', 'flying'], isEncounter: false, canBeShiny: false }],
      thirdPokemon: [{ name: 'Tyranitar', types: ['rock', 'dark'], isEncounter: false, canBeShiny: false }],
    }),
    makeRawLiveRocketLineup({
      name: 'Arlo',
      title: 'Team GO Rocket Leader',
      type: '',
      firstPokemon: [{ name: 'Shadow Bagon', types: ['dragon'], isEncounter: true, canBeShiny: true }],
      secondPokemon: [{ name: 'Steelix', types: ['steel', 'ground'], isEncounter: false, canBeShiny: false }],
      thirdPokemon: [{ name: 'Scizor', types: ['bug', 'steel'], isEncounter: false, canBeShiny: false }],
    }),
    makeRawLiveRocketLineup({
      name: 'Grunt',
      title: 'Team GO Rocket Grunt',
      type: '',
      firstPokemon: [{ name: 'Snorlax', types: ['normal'], isEncounter: true, canBeShiny: false }],
      secondPokemon: [{ name: 'Gardevoir', types: ['psychic', 'fairy'], isEncounter: false, canBeShiny: false }],
      thirdPokemon: [{ name: 'Dragonite', types: ['dragon', 'flying'], isEncounter: false, canBeShiny: false }],
    }),
  ],
};

export const FIXTURE_HOSTILE_EDGE_PAYLOAD = {
  events: [
    makeRawScrapedDuckEvent({
      eventID: 'hostile-xss-redos-2026',
      name: '<b>Pokémon &amp; Friends</b>: CP &lt; 1500 &amp; IV &gt; 90%',
      eventType: 'event',
      heading: '&lt;script&gt;alert(1)&lt;/script&gt;Event',
      link: 'javascript:alert(1)',
      image: 'https://cdn.leekduck.com/assets/img/events/evil.jpg',
      start: '2026-12-01T10:00:00.000',
      end: '2026-12-05T20:00:00.000',
      extraData: {
        promocodes: ['GOFEST26', '<b>GOFEST26</b>', 'LUCKY26'],
        communityday: {
          spawns: [],
          bonuses: [
            { text: '<script>alert(1)</script>2&times; Catch XP for CP &lt; 1500 &amp; IV &gt; 90%' },
            { text: '&lt;b&gt;Bonus&lt;/b&gt; &amp;lt;script&amp;gt; safe' },
          ],
          bonusDisclaimers: [`${'<a '.repeat(17000)}Safe disclaimer`],
        },
      },
    }),
    makeRawScrapedDuckEvent({
      eventID: 'hostile-cdn-link-null-extra-2026',
      name: 'Mystery Announcement',
      eventType: 'event',
      link: 'https://cdn.leekduck.com/banner.jpg',
      start: '2026-12-02T00:00:00.000Z',
      end: '2026-12-04T00:00:00.000Z',
      extraData: null,
    }),
    makeRawScrapedDuckEvent({
      eventID: 'raidhour20261125',
      name: 'Deoxys (Normal, Defense, Attack, and Speed Formes) Raid Hour',
      eventType: 'raid-hour',
      heading: 'Raid Hour',
      start: null,
      end: null,
      extraData: [],
    }),
  ],
  raids: [],
  research: [],
  eggs: [],
  rocketLineups: [],
};

/**
 * Creates a deterministic zero-network mock `fetchImpl` matching ScrapedDuck URLs,
 * supporting HTTP errors, thrown network errors, non-JSON bodies, and AbortSignal.
 */
export function createMockFetchForScrapedDuck({
  events = [],
  raids = [],
  research = [],
  eggs = [],
  rocketLineups = [],
  failEndpoints = {},
  delayMs = 0,
} = {}) {
  const calls = [];

  const routeMap = [
    ['events.min.json', 'events', events],
    ['raids.min.json', 'raids', raids],
    ['research.min.json', 'research', research],
    ['eggs.min.json', 'eggs', eggs],
    ['rocketLineups.min.json', 'rocketLineups', rocketLineups],
  ];

  const fetchImpl = (url, init = {}) => {
    calls.push({ url: String(url), init });

    const matched = routeMap.find(([suffix]) => String(url).includes(suffix));
    const key = matched ? matched[1] : 'unknown';
    const data = matched ? matched[2] : [];
    const failure = failEndpoints[key];

    return new Promise((resolve, reject) => {
      const signal = init?.signal;

      const makeAbortError = () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        return err;
      };

      if (signal?.aborted) {
        reject(makeAbortError());
        return;
      }

      let timer = null;
      const onAbort = () => {
        if (timer !== null) clearTimeout(timer);
        reject(makeAbortError());
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const finish = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (failure) {
          if (failure instanceof Error) {
            reject(failure);
            return;
          }
          if (failure.throwError) {
            reject(failure.throwError);
            return;
          }
          if (failure.status) {
            const errBody = failure.body ?? { error: 'failed' };
            resolve({
              ok: failure.status >= 200 && failure.status < 300,
              status: failure.status,
              statusText: failure.statusText || 'Error',
              json: async () => errBody,
              text: async () => (typeof errBody === 'string' ? errBody : JSON.stringify(errBody)),
            });
            return;
          }
          if ('rawBody' in failure) {
            resolve({
              ok: true,
              status: 200,
              statusText: 'OK',
              json: async () => failure.rawBody,
              text: async () =>
                typeof failure.rawBody === 'string'
                  ? failure.rawBody
                  : JSON.stringify(failure.rawBody),
            });
            return;
          }
        }
        resolve({
          ok: true,
          status: 200,
          statusText: 'OK',
          json: async () => data,
          text: async () => JSON.stringify(data),
        });
      };

      if (delayMs > 0) {
        timer = setTimeout(finish, delayMs);
      } else {
        finish();
      }
    });
  };

  fetchImpl.calls = calls;
  return fetchImpl;
}

/**
 * Reusable invariant assertion for `generateEventTagSuggestions` outputs:
 * - Zero lint errors on primary, all 3 presets, and all subTags
 * - Zero lint warnings on `compact` and `namespace` presets
 * - All pokemonNicknames <= 12 chars and trimmed
 * - All recommendedTaxonomyTags strictly reference verified TAG_DEFINITION_BY_ID entries
 */
export function assertZeroLintErrors(tagResult, existingNames = DEFAULT_ENABLED_TAG_NAMES) {
  expect(tagResult).toBeTruthy();
  expect(tagResult.primary).toBeTruthy();
  expect(tagResult.primary.lint.valid).toBe(true);
  expect(tagResult.primary.lint.errors).toEqual([]);

  for (const presetKey of ['community', 'compact', 'namespace']) {
    const preset = tagResult.presets[presetKey];
    expect(preset, `preset "${presetKey}" missing`).toBeTruthy();
    expect(preset.tag).toBeTruthy();
    expect(preset.hashQuery).toMatch(/^#/);
    expect(preset.lint.valid).toBe(true);
    expect(preset.lint.errors).toEqual([]);

    const independent = lintTagName(preset.tag, existingNames);
    expect(independent.valid, `independent lint failed for ${preset.tag}`).toBe(true);
    expect(independent.errors, `independent errors for ${preset.tag}`).toEqual([]);

    if (presetKey === 'compact' || presetKey === 'namespace') {
      expect(preset.lint.warnings, `warnings on ${presetKey} tag "${preset.tag}"`).toEqual([]);
      expect(independent.warnings, `independent warnings on ${presetKey} tag "${preset.tag}"`).toEqual([]);
    }
  }

  for (const sub of tagResult.subTags || []) {
    expect(sub.tag).toBeTruthy();
    expect(sub.hashQuery).toMatch(/^#/);
    expect(sub.lint.valid).toBe(true);
    expect(sub.lint.errors).toEqual([]);
    const subLint = lintTagName(sub.tag, existingNames);
    expect(subLint.errors, `subTag "${sub.tag}" lint error`).toEqual([]);
  }

  for (const nick of tagResult.pokemonNicknames || []) {
    expect(nick.nickname.length).toBeLessThanOrEqual(12);
    expect(nick.nickname.length).toBeGreaterThan(0);
    expect(nick.nickname).toBe(nick.nickname.trim());
    expect(nick.length).toBe(nick.nickname.length);
  }

  for (const rec of tagResult.recommendedTaxonomyTags || []) {
    const def = TAG_DEFINITION_BY_ID[rec.tagId];
    expect(def, `unverified taxonomy tagId "${rec.tagId}"`).toBeTruthy();
    expect(rec.color).toBe(def.color);
    expect(rec.hashQuery).toMatch(/^#/);
  }
}

/**
 * Reusable invariant assertion for `buildUpcomingEventSearchStrings` outputs:
 * - Every recipe passes embedded & independent `validateSearchString` with 0 errors & 0 warnings
 * - Query length < 4000
 * - Zero PoGO silent traps (`!@special` on evolutions, `!mega`, `+#`, double-hashed `tagSuggestion`)
 */
export function assertAllRecipesValid(recipes, { minCount = 1 } = {}) {
  expect(Array.isArray(recipes)).toBe(true);
  expect(recipes.length).toBeGreaterThanOrEqual(minCount);
  for (const recipe of recipes) {
    expect(recipe.id).toBeTruthy();
    expect(recipe.query).toBeTruthy();
    expect(recipe.query.length).toBeLessThan(4000);
    expect(['select-all', 'review']).toContain(recipe.actionMode);
    expect(typeof recipe.isTrash).toBe('boolean');

    expect(recipe.validation.valid, `recipe ${recipe.id} invalid`).toBe(true);
    expect(recipe.validation.errors, `recipe ${recipe.id} errors`).toEqual([]);
    expect(recipe.validation.warnings, `recipe ${recipe.id} warnings`).toEqual([]);

    const check = validateSearchString(recipe.query, { isTrashContext: recipe.isTrash });
    expect(check.valid, `independent validator failed for ${recipe.id}: ${recipe.query}`).toBe(true);
    expect(check.errors, `independent errors for ${recipe.id}: ${recipe.query}`).toEqual([]);
    expect(check.warnings, `independent warnings for ${recipe.id}: ${recipe.query}`).toEqual([]);

    // Hard anti-trap checks
    expect(recipe.query).not.toMatch(/!mega/i);
    expect(recipe.query).not.toMatch(/\+#/);
    expect(recipe.query).not.toMatch(/!(?:[0-4]-[0-4]?|-[0-4]|[0-4])(?:attack|defense|hp)/i);
    expect(recipe.query).not.toMatch(/(?:^&|&$|&&)/);

    if (recipe.id === 'exclusive-move-evolve') {
      expect(recipe.query).not.toMatch(/!@special/i);
      expect(recipe.query).not.toMatch(/\bage\d/i);
    }
    if (recipe.id === 'mega-type-boost' || recipe.id === 'event-tag-lookup') {
      expect(recipe.query).not.toMatch(/\bage\d/i);
    }
    if (recipe.isTrash) {
      expect(recipe.query).not.toMatch(/!@3mov/i);
      expect(recipe.query).toMatch(/(?:^|[&,])@3mov(?:$|[&,])/i);
    }
    if (recipe.tagSuggestion !== undefined && recipe.tagSuggestion !== null) {
      expect(recipe.tagSuggestion).not.toMatch(/^#/);
    }
  }
}

export function createCustomTagMap(overrides = {}) {
  const base = createDefaultTagMap();
  const next = {};
  for (const [id, entry] of Object.entries(base)) {
    next[id] = { ...entry, ...(overrides[id] || {}) };
  }
  return next;
}
