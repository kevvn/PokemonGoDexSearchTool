import { describe, expect, test } from 'vitest';
import bundledLiveEventsSnapshot from '../../data/live_events_snapshot.json';
import bundledMetaSnapshot from '../../data/meta_snapshot.json';
import { TYPES, parseToAst, validateSearchString } from '../searchEngine';
import { createDefaultTagMap } from '../tags/tagLinter';
import {
  BUNDLED_UPCOMING_EVENTS_CACHE,
  normalizeUpcomingEventsPayload,
} from './upcomingEventsModel';
import { generateEventTagSuggestions } from './eventTagGenerator';
import {
  EVENT_SEARCH_CATEGORIES,
  buildUpcomingEventSearchStrings,
  extractEventFeaturedTypes,
  extractStandardWildFamilyIds,
  resolveEventAgeContext,
} from './eventSearchBuilder';

const TYPE_SET = new Set(TYPES);

/**
 * Self-contained Leidwesen v0.435.1 PoGO CNF simulator (mirrors triageSimulator.test.js
 * + bare type token support so mega-type-boost queries evaluate cleanly without importing
 * another .test.js file).
 */
function parseRangeExpr(expr, bareIsMax = false) {
  if (expr === '') return { min: -Infinity, max: Infinity };
  if (/^\d+$/.test(expr)) {
    const n = Number(expr);
    return bareIsMax ? { min: -Infinity, max: n } : { min: n, max: n };
  }
  const m = expr.match(/^(\d*)-(\d*)$/);
  if (!m) return null;
  const min = m[1] === '' ? -Infinity : Number(m[1]);
  const max = m[2] === '' ? Infinity : Number(m[2]);
  return { min, max };
}

function inRange(val, range) {
  return range !== null && val >= range.min && val <= range.max;
}

function ivToBar(iv) {
  if (iv === 0) return 0;
  if (iv <= 5) return 1;
  if (iv <= 10) return 2;
  if (iv <= 14) return 3;
  return 4;
}

function ivSumToStar(sum) {
  if (sum === 45) return '4*';
  if (sum >= 37) return '3*';
  if (sum >= 30) return '2*';
  if (sum >= 23) return '1*';
  return '0*';
}

function normalizeMoveKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function evaluateAtom(mon, atom, dexCounts) {
  const rawVal = atom.value.trim().toLowerCase();
  const negated = atom.negated;

  // Real PoGO quirk: `!` on IV stat bars is silently IGNORED
  const ivBarMatch = rawVal.match(/^([0-4](?:-[0-4])?)(attack|defense|hp)$/);
  if (ivBarMatch) {
    const range = parseRangeExpr(ivBarMatch[1], false);
    const statName = ivBarMatch[2];
    const statVal =
      statName === 'attack' ? mon.atk : statName === 'defense' ? mon.def : mon.hp;
    return inRange(ivToBar(statVal), range);
  }

  // Real PoGO quirk: `!mega...` hides all non-Mega species
  const megaMatch = rawVal.match(/^mega([0-4](?:-[0-4])?)$/);
  if (megaMatch) {
    if (!mon.megaCapable) return false;
    const range = parseRangeExpr(megaMatch[1], false);
    const matchesLevel = inRange(mon.megaLevel ?? 0, range);
    return negated ? !matchesLevel : matchesLevel;
  }

  const evalPositive = () => {
    if (rawVal === '#') return Array.isArray(mon.tags) && mon.tags.length > 0;
    if (rawVal.startsWith('#')) {
      const prefix = rawVal.slice(1);
      return (mon.tags || []).some(
        (t) =>
          t.toLowerCase().startsWith(prefix) ||
          t.toLowerCase().replace(/[^a-z0-9-]/g, '').startsWith(prefix.replace(/[^a-z0-9-]/g, ''))
      );
    }

    if (/^\d+(?:-\d+)?$/.test(rawVal) || /^-\d+$/.test(rawVal) || /^\d+-$/.test(rawVal)) {
      return inRange(mon.dex, parseRangeExpr(rawVal, false));
    }

    if (/^[0-4]\*$/.test(rawVal)) {
      return ivSumToStar(mon.atk + mon.def + mon.hp) === rawVal;
    }

    if (TYPE_SET.has(rawVal)) {
      return (mon.types || []).map((t) => t.toLowerCase()).includes(rawVal);
    }

    if (rawVal === 'favorite') return Boolean(mon.favorite);
    if (rawVal === 'shiny') return Boolean(mon.shiny);
    if (rawVal === 'lucky') return Boolean(mon.lucky);
    if (rawVal === 'traded') return Boolean(mon.traded);
    if (rawVal === 'shadow') return Boolean(mon.shadow);
    if (rawVal === 'purified') return Boolean(mon.purified);
    if (rawVal === 'costume') return Boolean(mon.costume);
    if (rawVal === 'legendary') return Boolean(mon.legendary);
    if (rawVal === 'mythical') return Boolean(mon.mythical);
    if (rawVal === 'ultrabeast') return Boolean(mon.ultrabeast);
    if (rawVal === 'eggsonly') return Boolean(mon.eggsonly);
    if (rawVal === 'xxl') return Boolean(mon.xxl);
    if (rawVal === 'xxs') return Boolean(mon.xxs);
    if (rawVal === 'fusion') return Boolean(mon.fusion);
    if (rawVal === 'adventureeffect') return Boolean(mon.adventureeffect);
    if (rawVal === 'dynamax') return Boolean(mon.dynamax);
    if (rawVal === 'gigantamax') return Boolean(mon.gigantamax);
    if (rawVal === 'evolve') return Boolean(mon.canEvolve);
    if (rawVal === 'tradeevolve') return Boolean(mon.tradeEvolveSpecies && !mon.traded);
    if (rawVal === 'candyxl') return Boolean(mon.candyxl);
    if (rawVal === 'locationbackground') return Boolean(mon.locationbackground);
    if (rawVal === 'specialbackground') return Boolean(mon.specialbackground);
    if (rawVal === 'profilebackground') return Boolean(mon.profilebackground);
    if (rawVal === 'background') {
      return Boolean(mon.locationbackground || mon.specialbackground || mon.profilebackground);
    }

    if (rawVal.startsWith('count')) {
      return inRange(dexCounts.get(mon.dex) || 0, parseRangeExpr(rawVal.slice(5), false));
    }
    if (rawVal.startsWith('age')) {
      return inRange(mon.age ?? 0, parseRangeExpr(rawVal.slice(3), false));
    }
    if (rawVal.startsWith('cp')) {
      return inRange(mon.cp ?? 500, parseRangeExpr(rawVal.slice(2), false));
    }
    if (rawVal.startsWith('distance')) {
      const expr = rawVal.slice('distance'.length);
      return inRange(mon.distance ?? 0, parseRangeExpr(expr, /^\d+$/.test(expr)));
    }
    if (rawVal.startsWith('buddy')) {
      return inRange(mon.buddy ?? 0, parseRangeExpr(rawVal.slice(5), false));
    }
    if (rawVal.startsWith('maxmove')) {
      const lvl = mon.maxMove ?? (mon.dynamax || mon.gigantamax || mon.crownedMax ? 1 : 0);
      if (lvl === 0) return false;
      return inRange(lvl, parseRangeExpr(rawVal.slice('maxmove'.length), false));
    }

    if (rawVal.startsWith('@')) {
      const moveQuery = rawVal.slice(1);
      // Inverted PoGO semantics: @3mov = single-moved (no 2nd charged move)
      if (moveQuery.startsWith('3mov')) return !mon.hasSecondMove;
      if (moveQuery === 'special') {
        const moves = [mon.fastMove, mon.charged1, mon.charged2]
          .filter(Boolean)
          .map(normalizeMoveKey);
        return Boolean(mon.legacyMove) || moves.includes('frustration') || moves.includes('return');
      }
      const target = normalizeMoveKey(moveQuery);
      const allMoves = [mon.fastMove, mon.charged1, mon.charged2]
        .filter(Boolean)
        .map(normalizeMoveKey);
      return allMoves.some((m) => m.startsWith(target));
    }

    throw new Error(`Unhandled PoGO search token in simulator: "${atom.raw}"`);
  };

  const pos = evalPositive();
  return negated ? !pos : pos;
}

function evaluatePogoBox(box, queryString) {
  const dexCounts = new Map();
  for (const mon of box) {
    dexCounts.set(mon.dex, (dexCounts.get(mon.dex) || 0) + 1);
  }
  const ast = parseToAst(queryString);
  return box.filter((mon) =>
    ast.clauses.every((clause) =>
      clause.atoms.some((atom) => evaluateAtom(mon, atom, dexCounts))
    )
  );
}

function createMon(overrides) {
  return {
    id: overrides.id,
    dex: overrides.dex,
    atk: 8,
    def: 7,
    hp: 9,
    cp: 800,
    age: 0,
    distance: 2,
    types: [],
    tags: [],
    favorite: false,
    shiny: false,
    lucky: false,
    traded: false,
    shadow: false,
    purified: false,
    costume: false,
    legendary: false,
    mythical: false,
    ultrabeast: false,
    eggsonly: false,
    xxl: false,
    xxs: false,
    fusion: false,
    adventureeffect: false,
    dynamax: false,
    gigantamax: false,
    crownedMax: false,
    megaCapable: false,
    megaLevel: 0,
    canEvolve: false,
    tradeEvolveSpecies: false,
    candyxl: false,
    buddy: 0,
    hasSecondMove: false,
    legacyMove: false,
    locationbackground: false,
    specialbackground: false,
    profilebackground: false,
    fastMove: 'Tackle',
    charged1: 'Body Slam',
    charged2: null,
    ...overrides,
  };
}

describe('eventSearchBuilder — 16-class grail transfer-safety simulation & scarce CD handling', () => {
  test('safe-cleanup protects all 16+ grail classes and non-featured rares while matching scarce CD junk (Pawniard #624)', () => {
    const pawniardCd = {
      id: 'pawniard-cd-2026',
      name: 'Pawniard Community Day',
      eventType: 'community-day',
      startDateKey: '2026-11-28',
      endDateKey: '2026-11-28',
      status: 'active',
      isInPerson: false,
      featuredPokemon: [
        {
          dexId: 624,
          name: 'Pawniard',
          sourceBucket: 'spawns',
          pokemonClass: 'standard',
          variantTags: [],
          familyIds: [624, 625, 983],
          preEvoIds: [624, 625],
          types: ['dark', 'steel'],
        },
      ],
      dexIds: [624],
      familyIds: [624, 625, 983],
      preEvoIds: [624, 625],
      featuredTypes: ['dark', 'steel'],
      bonuses: [{ text: '2× Catch Stardust', tier: 'free', category: 'catch' }],
      specialMoves: [{ speciesName: 'Kingambit', dexId: 624, moveName: 'Kowtow Cleave', windowNote: '5h' }],
      metaSummary: { hasPvpGl: true, hasPvpUl: true, hasPvpMl: true, hasPveTop: true, hasMaxMeta: false },
    };

    const recipes = buildUpcomingEventSearchStrings(pawniardCd, {
      untaggedOnly: true,
      referenceDate: '2026-11-28',
    });
    const cleanup = recipes.find((r) => r.id === 'safe-cleanup');
    expect(cleanup).toBeDefined();
    expect(cleanup.isTrash).toBe(true);
    expect(cleanup.actionMode).toBe('select-all');
    expect(cleanup.validation).toMatchObject({ valid: true, errors: [], warnings: [] });

    const box = [
      // 18+ Grail classes (ALL dex 624 Pawniard, caught today!)
      createMon({ id: 'grail_hundo', dex: 624, atk: 15, def: 15, hp: 15 }),
      createMon({ id: 'grail_3star', dex: 624, atk: 14, def: 14, hp: 13 }),
      createMon({ id: 'grail_shiny', dex: 624, shiny: true }),
      createMon({ id: 'grail_locbg', dex: 624, locationbackground: true }),
      createMon({ id: 'grail_specbg', dex: 624, specialbackground: true }),
      createMon({ id: 'grail_nundo', dex: 624, atk: 0, def: 0, hp: 0 }),
      createMon({ id: 'grail_pvp_0_15_15', dex: 624, atk: 0, def: 15, hp: 15 }),
      createMon({ id: 'grail_pvp_1_14_14', dex: 624, atk: 1, def: 14, hp: 14 }),
      createMon({ id: 'grail_double_moved', dex: 624, hasSecondMove: true }),
      createMon({ id: 'grail_legendary', dex: 624, legendary: true }),
      createMon({ id: 'grail_mythical', dex: 624, mythical: true }),
      createMon({ id: 'grail_ultrabeast', dex: 624, ultrabeast: true }),
      createMon({ id: 'grail_shadow', dex: 624, shadow: true, charged1: 'Frustration' }),
      createMon({ id: 'grail_costume', dex: 624, costume: true }),
      createMon({ id: 'grail_xxl', dex: 624, xxl: true }),
      createMon({ id: 'grail_xxs', dex: 624, xxs: true }),
      createMon({ id: 'grail_legacy', dex: 624, legacyMove: true }),
      createMon({ id: 'grail_buddy', dex: 624, buddy: 1 }),
      createMon({ id: 'grail_candyxl', dex: 624, candyxl: true }),
      createMon({ id: 'grail_dynamax', dex: 624, dynamax: true }),
      createMon({ id: 'grail_gigantamax', dex: 624, gigantamax: true }),
      createMon({ id: 'grail_favorite', dex: 624, favorite: true }),
      createMon({ id: 'grail_lucky', dex: 624, lucky: true }),
      createMon({ id: 'grail_traded', dex: 624, traded: true }),
      createMon({ id: 'grail_baby', dex: 624, eggsonly: true }),
      createMon({ id: 'grail_distance', dex: 624, distance: 450 }),
      createMon({ id: 'grail_fusion', dex: 624, fusion: true }),
      createMon({ id: 'grail_adveff', dex: 624, adventureeffect: true }),
      createMon({ id: 'grail_tagged', dex: 624, tags: ['CDay 26'] }),
      createMon({ id: 'grail_mega_tagged', dex: 624, megaCapable: true, megaLevel: 3, tags: ['OP-Mega'] }),
      // Non-featured scarce rares in storage
      createMon({ id: 'nonfeatured_unown', dex: 201 }),
      createMon({ id: 'nonfeatured_larvesta', dex: 636 }),
      createMon({ id: 'nonfeatured_rotom', dex: 479 }),
      // Genuine expendable featured junk
      createMon({ id: 'expendable_pawniard', dex: 624, atk: 8, def: 7, hp: 9 }),
    ];

    // Verify 0 casualties at BOTH untaggedOnly: true AND default untaggedOnly: false
    const matchedWhenUntaggedTrue = evaluatePogoBox(box, cleanup.query).map((m) => m.id);
    expect(matchedWhenUntaggedTrue).toEqual(['expendable_pawniard']);

    const defaultRecipes = buildUpcomingEventSearchStrings(pawniardCd, {
      untaggedOnly: false,
      referenceDate: '2026-11-28',
    });
    const defaultCleanup = defaultRecipes.find((r) => r.id === 'safe-cleanup');
    expect(defaultCleanup.query).toContain('!#');
    expect(defaultCleanup.query).toContain('!traded');
    expect(evaluatePogoBox(box, defaultCleanup.query).map((m) => m.id)).toEqual([
      'expendable_pawniard',
    ]);
  });

  test('boss-2x-xfer-prep protects all grail & cross-mechanic classes across 8 archetypes and matches 6/6/6 Shadow Raid Frustration bosses', () => {
    const buildGrailBox = (dex, { babyDex = dex, extraMons = [] } = {}) => [
      createMon({ id: 'g_hundo', dex, atk: 15, def: 15, hp: 15 }),
      createMon({ id: 'g_3star', dex, atk: 14, def: 13, hp: 13 }),
      createMon({ id: 'g_shiny', dex, atk: 10, def: 10, hp: 10, shiny: true }),
      createMon({ id: 'g_locbg', dex, atk: 10, def: 10, hp: 10, locationbackground: true }),
      createMon({ id: 'g_specbg', dex, atk: 10, def: 10, hp: 10, specialbackground: true }),
      createMon({ id: 'g_nundo', dex, atk: 0, def: 0, hp: 0 }),
      createMon({ id: 'g_pvp', dex, atk: 1, def: 15, hp: 14 }),
      createMon({ id: 'g_2mov', dex, atk: 10, def: 10, hp: 10, hasSecondMove: true }),
      createMon({ id: 'g_costume', dex, atk: 10, def: 10, hp: 10, costume: true }),
      createMon({ id: 'g_xxl', dex, atk: 10, def: 10, hp: 10, xxl: true }),
      createMon({ id: 'g_xxs', dex, atk: 10, def: 10, hp: 10, xxs: true }),
      createMon({ id: 'g_legacy', dex, atk: 10, def: 10, hp: 10, legacyMove: true }),
      createMon({ id: 'g_buddy', dex, atk: 10, def: 10, hp: 10, buddy: 1 }),
      createMon({ id: 'g_candyxl', dex, atk: 10, def: 10, hp: 10, candyxl: true }),
      createMon({ id: 'g_favorite', dex, atk: 10, def: 10, hp: 10, favorite: true }),
      createMon({ id: 'g_lucky', dex, atk: 10, def: 10, hp: 10, lucky: true }),
      createMon({ id: 'g_traded', dex, atk: 10, def: 10, hp: 10, traded: true }),
      createMon({ id: 'g_distance', dex, atk: 10, def: 10, hp: 10, distance: 350 }),
      createMon({ id: 'g_fusion', dex, atk: 10, def: 10, hp: 10, fusion: true }),
      createMon({ id: 'g_adveff', dex, atk: 10, def: 10, hp: 10, adventureeffect: true }),
      createMon({ id: 'g_tagged', dex, atk: 10, def: 10, hp: 10, tags: ['EV-RB26'] }),
      createMon({ id: 'g_mega_tagged', dex, atk: 10, def: 10, hp: 10, megaCapable: true, megaLevel: 2, tags: ['OP-Mega'] }),
      createMon({ id: 'g_baby', dex: babyDex, atk: 10, def: 10, hp: 10, eggsonly: true }),
      createMon({ id: 'g_dynamax', dex, atk: 10, def: 10, hp: 10, dynamax: true }),
      createMon({ id: 'g_gigantamax', dex, atk: 10, def: 10, hp: 10, gigantamax: true }),
      createMon({ id: 'g_shadow', dex, atk: 10, def: 10, hp: 10, shadow: true }),
      createMon({ id: 'g_legendary', dex, atk: 10, def: 10, hp: 10, legendary: true }),
      createMon({ id: 'g_mythical', dex, atk: 10, def: 10, hp: 10, mythical: true }),
      createMon({ id: 'g_ultrabeast', dex, atk: 10, def: 10, hp: 10, ultrabeast: true }),
      ...extraMons,
    ];

    // 1. Shadow Raid Day (Shadow Mewtwo #150): 6/6/6 Frustration boss MUST match, legacy Psystrike & all grails shielded
    const shadowMewtwoEv = {
      id: 'shadow-mewtwo-raid',
      name: 'Shadow Mewtwo Raid Day',
      eventType: 'raid-day',
      startDateKey: '2026-11-28',
      endDateKey: '2026-11-28',
      status: 'active',
      featuredPokemon: [
        { dexId: 150, name: 'Shadow Mewtwo', sourceBucket: 'raids', pokemonClass: 'legendary', variantTags: ['Shadow'], familyIds: [150], types: ['psychic'] },
      ],
      dexIds: [150],
      familyIds: [150],
    };
    const shadowPrep = buildUpcomingEventSearchStrings(shadowMewtwoEv, {
      untaggedOnly: false,
      referenceDate: '2026-11-28',
    }).find((r) => r.id === 'boss-2x-xfer-prep');
    expect(shadowPrep.query).toContain('!@special,@frustration');
    expect(shadowPrep.query).toContain('!#');
    expect(shadowPrep.query).toContain('!xxs');
    expect(shadowPrep.query).toContain('!traded');
    expect(shadowPrep.query).toContain('!maxmove1-');
    expect(shadowPrep.query).toContain('!eggsonly');
    expect(shadowPrep.query).not.toContain('!shadow');
    expect(shadowPrep.query).not.toContain('!legendary');

    const shadowBox = buildGrailBox(150, {
      extraMons: [
        createMon({ id: 'shadow_6_6_6_frustration', dex: 150, atk: 6, def: 6, hp: 6, shadow: true, legendary: true, charged1: 'Frustration' }),
        createMon({ id: 'shadow_legacy_psystrike', dex: 150, atk: 6, def: 6, hp: 6, shadow: true, legendary: true, legacyMove: true, charged1: 'Psystrike' }),
      ],
    }).filter((m) => m.id !== 'g_shadow' && m.id !== 'g_legendary');
    expect(evaluatePogoBox(shadowBox, shadowPrep.query).map((m) => m.id)).toEqual([
      'shadow_6_6_6_frustration',
    ]);

    // 2. Mega Gengar Raid (#94): G-Max Gengar, Dynamax Gastly, Shadow Gengar, XXS, Traded, Tagged Mega ALL shielded
    const megaGengarEv = {
      id: 'mega-gengar-raid',
      name: 'Mega Gengar in Mega Raids',
      eventType: 'raid-battles',
      startDateKey: '2026-11-28',
      endDateKey: '2026-11-30',
      status: 'active',
      featuredPokemon: [
        { dexId: 94, name: 'Mega Gengar', sourceBucket: 'raids', pokemonClass: 'standard', variantTags: ['Mega'], familyIds: [92, 93, 94], types: ['ghost', 'poison'] },
      ],
      dexIds: [94],
      familyIds: [92, 93, 94],
    };
    const gengarPrep = buildUpcomingEventSearchStrings(megaGengarEv, {
      untaggedOnly: false,
      referenceDate: '2026-11-28',
    }).find((r) => r.id === 'boss-2x-xfer-prep');
    const gengarBox = buildGrailBox(94, {
      extraMons: [
        createMon({ id: 'dmax_gastly', dex: 92, atk: 10, def: 10, hp: 10, dynamax: true }),
        createMon({ id: 'expendable_raid_gengar', dex: 94, atk: 10, def: 10, hp: 10 }),
      ],
    });
    expect(evaluatePogoBox(gengarBox, gengarPrep.query).map((m) => m.id)).toEqual([
      'expendable_raid_gengar',
    ]);

    // 3. Super Mega Clefable (#36, fam [35, 36, 173]): Cleffa baby (#173 eggsonly) shielded
    const clefableEv = {
      id: 'clefable-super-mega',
      name: 'Clefable Super Mega Raid Day',
      eventType: 'raid-day',
      startDateKey: '2026-11-28',
      endDateKey: '2026-11-28',
      status: 'active',
      featuredPokemon: [
        { dexId: 36, name: 'Super Mega Clefable', sourceBucket: 'raids', pokemonClass: 'standard', variantTags: ['Super Mega'], familyIds: [35, 36, 173], types: ['fairy'] },
      ],
      dexIds: [36],
      familyIds: [35, 36, 173],
    };
    const clefPrep = buildUpcomingEventSearchStrings(clefableEv, {
      untaggedOnly: false,
      referenceDate: '2026-11-28',
    }).find((r) => r.id === 'boss-2x-xfer-prep');
    const clefBox = buildGrailBox(36, {
      babyDex: 173,
      extraMons: [createMon({ id: 'expendable_clefable', dex: 36, atk: 10, def: 10, hp: 10 })],
    });
    expect(evaluatePogoBox(clefBox, clefPrep.query).map((m) => m.id)).toEqual([
      'expendable_clefable',
    ]);

    // 4. Standard Raid Hour (Mewtwo #150), 5. G-Max Snorlax (#143), 6. Hatch Day (#636), 7. Research Day (#757), 8. In-Person GO Fest (#201)
    const remainingArchetypes = [
      {
        ev: {
          id: 'mewtwo-raid-hour',
          name: 'Mewtwo Raid Hour',
          eventType: 'raid-hour',
          startDateKey: '2026-11-28',
          endDateKey: '2026-11-28',
          status: 'active',
          featuredPokemon: [{ dexId: 150, name: 'Mewtwo', sourceBucket: 'raids', pokemonClass: 'legendary', variantTags: [], familyIds: [150] }],
          dexIds: [150],
          familyIds: [150],
        },
        dex: 150,
        skipGrails: ['g_legendary'],
        target: createMon({ id: 'expendable_mewtwo', dex: 150, atk: 10, def: 10, hp: 10, legendary: true }),
      },
      {
        ev: {
          id: 'gmax-snorlax',
          name: 'Gigantamax Snorlax Max Battle Day',
          eventType: 'max-battles',
          startDateKey: '2026-11-28',
          endDateKey: '2026-11-28',
          status: 'active',
          featuredPokemon: [{ dexId: 143, name: 'Gigantamax Snorlax', sourceBucket: 'max', pokemonClass: 'standard', variantTags: ['Gigantamax'], familyIds: [143, 446] }],
          dexIds: [143],
          familyIds: [143, 446],
        },
        dex: 143,
        skipGrails: ['g_dynamax', 'g_gigantamax'],
        target: createMon({ id: 'expendable_gmax_snorlax', dex: 143, atk: 10, def: 10, hp: 10, gigantamax: true }),
      },
      {
        ev: {
          id: 'larvesta-hatch',
          name: 'Larvesta Hatch Day',
          eventType: 'event',
          startDateKey: '2026-11-28',
          endDateKey: '2026-11-28',
          status: 'active',
          featuredPokemon: [{ dexId: 636, name: 'Larvesta', sourceBucket: 'eggs', pokemonClass: 'standard', variantTags: [], familyIds: [636, 637] }],
          dexIds: [636],
          familyIds: [636, 637],
        },
        dex: 636,
        skipGrails: ['g_baby'],
        target: createMon({ id: 'expendable_larvesta', dex: 636, atk: 10, def: 10, hp: 10, eggsonly: true }),
      },
      {
        ev: {
          id: 'salandit-research',
          name: 'Salandit Research Day',
          eventType: 'research-day',
          startDateKey: '2026-11-28',
          endDateKey: '2026-11-28',
          status: 'active',
          featuredPokemon: [{ dexId: 757, name: 'Salandit', sourceBucket: 'research', pokemonClass: 'standard', variantTags: [], familyIds: [757, 758] }],
          dexIds: [757],
          familyIds: [757, 758],
        },
        dex: 757,
        skipGrails: [],
        target: createMon({ id: 'expendable_salandit', dex: 757, atk: 10, def: 10, hp: 10 }),
      },
      {
        ev: {
          id: 'gofest-nyc',
          name: 'Pokémon GO Fest 2026: New York City',
          eventType: 'pokemon-go-fest',
          isInPerson: true,
          startDateKey: '2026-11-28',
          endDateKey: '2026-11-28',
          status: 'active',
          featuredPokemon: [{ dexId: 201, name: 'Unown', sourceBucket: 'spawns', pokemonClass: 'standard', variantTags: [], familyIds: [201] }],
          dexIds: [201],
          familyIds: [201],
        },
        dex: 201,
        skipGrails: [],
        target: createMon({ id: 'expendable_unown', dex: 201, atk: 10, def: 10, hp: 10 }),
      },
    ];

    for (const { ev, dex, skipGrails, target } of remainingArchetypes) {
      const prep = buildUpcomingEventSearchStrings(ev, {
        untaggedOnly: false,
        referenceDate: '2026-11-28',
      }).find((r) => r.id === 'boss-2x-xfer-prep');
      expect(prep).toBeDefined();
      expect(prep.validation).toMatchObject({ valid: true, errors: [], warnings: [] });

      const box = buildGrailBox(dex, { extraMons: [target] }).filter(
        (m) => !skipGrails.includes(m.id)
      );
      expect(evaluatePogoBox(box, prep.query).map((m) => m.id)).toEqual([target.id]);
    }
  });
});

describe('eventSearchBuilder — boss-only isolation, regionals, evolve, mega, lifecycle & bonuses', () => {
  test('boss, egg, and research events omit isTrash safe-cleanup and emit non-destructive boss-2x-xfer-prep with bare tagSuggestion', () => {
    const bossEvents = [
      {
        id: 'clefable-super-mega',
        name: 'Clefable Super Mega Raid Day',
        eventType: 'raid-day',
        startDateKey: '2026-11-28',
        endDateKey: '2026-11-28',
        status: 'active',
        featuredPokemon: [
          { dexId: 36, name: 'Clefable', sourceBucket: 'raids', pokemonClass: 'standard', variantTags: ['Super Mega'], familyIds: [35, 36, 173], types: ['fairy'] },
        ],
        dexIds: [36],
        familyIds: [35, 36, 173],
      },
      {
        id: 'larvesta-hatch-day',
        name: 'Larvesta Hatch Day',
        eventType: 'event',
        startDateKey: '2026-12-06',
        endDateKey: '2026-12-06',
        status: 'upcoming',
        featuredPokemon: [
          { dexId: 636, name: 'Larvesta', sourceBucket: 'eggs', pokemonClass: 'standard', variantTags: [], familyIds: [636, 637], types: ['bug', 'fire'] },
        ],
        dexIds: [636],
        familyIds: [636, 637],
      },
      {
        id: 'salandit-research-day',
        name: 'Salandit Research Day',
        eventType: 'research-day',
        startDateKey: '2026-12-07',
        endDateKey: '2026-12-07',
        status: 'upcoming',
        featuredPokemon: [
          { dexId: 757, name: 'Salandit', sourceBucket: 'research', pokemonClass: 'standard', variantTags: [], familyIds: [757, 758], types: ['poison', 'fire'] },
        ],
        dexIds: [757],
        familyIds: [757, 758],
      },
    ];

    for (const ev of bossEvents) {
      expect(extractStandardWildFamilyIds(ev)).toEqual([]);
      const recipes = buildUpcomingEventSearchStrings(ev, { referenceDate: '2026-11-28' });
      expect(recipes.some((r) => r.isTrash)).toBe(false);
      expect(recipes.find((r) => r.id === 'safe-cleanup')).toBeUndefined();

      const bossPrep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
      expect(bossPrep).toBeDefined();
      expect(bossPrep.isTrash).toBe(false);
      expect(bossPrep.actionMode).toBe('review');
      expect(bossPrep.tagSuggestion).toBe('OP-2xXfer');
      expect(bossPrep.tagSuggestion.startsWith('#')).toBe(false);
    }

    // Simulate boss-2x-xfer-prep against a raid box
    const clefPrep = buildUpcomingEventSearchStrings(bossEvents[0], { referenceDate: '2026-11-28' }).find(
      (r) => r.id === 'boss-2x-xfer-prep'
    );
    const raidBox = [
      createMon({ id: 'raid_shiny', dex: 36, atk: 10, def: 10, hp: 10, shiny: true }),
      createMon({ id: 'raid_bg', dex: 36, atk: 10, def: 10, hp: 10, locationbackground: true }),
      createMon({ id: 'raid_adveff', dex: 36, atk: 10, def: 10, hp: 10, adventureeffect: true }),
      createMon({ id: 'raid_fusion', dex: 36, atk: 10, def: 10, hp: 10, fusion: true }),
      createMon({ id: 'raid_2mov', dex: 36, atk: 10, def: 10, hp: 10, hasSecondMove: true }),
      createMon({ id: 'raid_special', dex: 36, atk: 10, def: 10, hp: 10, legacyMove: true }),
      createMon({ id: 'raid_traded_pvp', dex: 36, atk: 1, def: 15, hp: 14 }),
      createMon({ id: 'raid_expendable_2star', dex: 36, atk: 10, def: 10, hp: 10 }),
    ];
    expect(evaluatePogoBox(raidBox, clefPrep.query).map((m) => m.id)).toEqual([
      'raid_expendable_2star',
    ]);
  });

  test('in-person regional spawns are excluded from safe-cleanup while Global Flabébé CD is included', () => {
    const inPersonGoFest = {
      id: 'gofest-nyc-2026',
      name: 'GO Fest NYC',
      eventType: 'pokemon-go-fest',
      isInPerson: true,
      featuredPokemon: [
        { dexId: 201, name: 'Unown', sourceBucket: 'spawns', pokemonClass: 'standard', variantTags: [], familyIds: [201] },
        { dexId: 701, name: 'Hawlucha', sourceBucket: 'spawns', pokemonClass: 'standard', variantTags: [], familyIds: [701] },
      ],
    };
    expect(extractStandardWildFamilyIds(inPersonGoFest)).toEqual([]);

    const globalFlabebeCd = {
      id: 'flabebe-cd-2026',
      name: 'Flabébé Community Day',
      eventType: 'community-day',
      isInPerson: false,
      featuredPokemon: [
        { dexId: 669, name: 'Flabébé', sourceBucket: 'spawns', pokemonClass: 'standard', variantTags: [], familyIds: [669, 670, 671] },
      ],
    };
    expect(extractStandardWildFamilyIds(globalFlabebeCd)).toEqual([669, 670, 671]);
  });

  test('exclusive-move-evolve omits !@special so Shadow Frustration & Purified Return pre-evos remain visible', () => {
    const grookeyCd = {
      id: 'grookey-cd-2026',
      name: 'Grookey Community Day',
      eventType: 'community-day',
      startDateKey: '2026-12-12',
      endDateKey: '2026-12-13',
      status: 'upcoming',
      featuredPokemon: [
        { dexId: 810, name: 'Grookey', sourceBucket: 'spawns', pokemonClass: 'standard', familyIds: [810, 811, 812], preEvoIds: [810, 811], types: ['grass'] },
      ],
      dexIds: [810],
      familyIds: [810, 811, 812],
      preEvoIds: [810, 811],
      featuredTypes: ['grass'],
      specialMoves: [{ speciesName: 'Rillaboom', dexId: 810, moveName: 'Frenzy Plant', windowNote: '5h' }],
    };

    const recipes = buildUpcomingEventSearchStrings(grookeyCd, { referenceDate: '2026-11-28' });
    const evo = recipes.find((r) => r.id === 'exclusive-move-evolve');
    expect(evo).toBeDefined();
    expect(evo.query).toBe('810-811&evolve');
    expect(evo.query).not.toContain('!@special');
    expect(evo.query).not.toContain('age');
    expect(evo.tagSuggestion).toBe('OP-EvoCD');

    const box = [
      createMon({ id: 'plain_grookey', dex: 810, canEvolve: true }),
      createMon({ id: 'shadow_grookey_frustration', dex: 810, shadow: true, charged1: 'Frustration', canEvolve: true }),
      createMon({ id: 'purified_thwackey_return', dex: 811, purified: true, charged1: 'Return', canEvolve: true }),
      createMon({ id: 'final_rillaboom', dex: 812, canEvolve: false }),
    ];
    expect(evaluatePogoBox(box, evo.query).map((m) => m.id)).toEqual([
      'plain_grookey',
      'shadow_grookey_frustration',
      'purified_thwackey_return',
    ]);

    // Non-evolving raid boss (Mewtwo #150) omits exclusive-move-evolve
    const mewtwoRaid = {
      id: 'mewtwo-raid',
      name: 'Mewtwo Raid Hour',
      eventType: 'raid-hour',
      dexIds: [150],
      familyIds: [150],
      preEvoIds: [],
      specialMoves: [{ speciesName: 'Mewtwo', dexId: 150, moveName: 'Psystrike', windowNote: '' }],
    };
    const mewtwoRecipes = buildUpcomingEventSearchStrings(mewtwoRaid);
    expect(mewtwoRecipes.find((r) => r.id === 'exclusive-move-evolve')).toBeUndefined();
  });

  test('mega-type-boost emits positive mega1-3&<types> with zero !mega and evaluates cleanly', () => {
    const types = extractEventFeaturedTypes({
      featuredTypes: ['Fairy', 'DRAGON', 'not-a-type'],
    });
    expect(types).toEqual(['dragon', 'fairy']);

    const recipes = buildUpcomingEventSearchStrings({
      id: 'dragon-fairy',
      name: 'Dragon & Fairy Event',
      eventType: 'event',
      featuredTypes: ['dragon', 'fairy'],
    });
    const mega = recipes.find((r) => r.id === 'mega-type-boost');
    expect(mega).toBeDefined();
    expect(mega.query).toBe('mega1-3&dragon,fairy');
    expect(mega.query).not.toContain('!mega');
    expect(mega.query).not.toContain('age');

    const box = [
      createMon({ id: 'mega_altaria_lv2', dex: 334, megaCapable: true, megaLevel: 2, types: ['dragon', 'fairy'] }),
      createMon({ id: 'mega_ray_lv0', dex: 384, megaCapable: true, megaLevel: 0, types: ['dragon', 'flying'] }),
      createMon({ id: 'mega_charizard_lv3', dex: 6, megaCapable: true, megaLevel: 3, types: ['fire', 'flying'] }),
      createMon({ id: 'plain_dragonite', dex: 149, megaCapable: false, types: ['dragon', 'flying'] }),
    ];
    expect(evaluatePogoBox(box, mega.query).map((m) => m.id)).toEqual(['mega_altaria_lv2']);
  });

  test('lifecycle age scoping handles active, upcoming 1d/multi-day/capped-14d, and unscheduled', () => {
    const active = resolveEventAgeContext(
      { startDateKey: '2026-11-28', endDateKey: '2026-11-28', status: 'active' },
      { referenceDate: '2026-11-28', bufferMode: 'exact' }
    );
    expect(active).toMatchObject({ status: 'active', ageScope: 'age0', isPreview: false });

    const upcoming1d = resolveEventAgeContext(
      { startDateKey: '2026-12-05', endDateKey: '2026-12-05', status: 'upcoming' },
      { referenceDate: '2026-11-28' }
    );
    expect(upcoming1d).toMatchObject({
      status: 'upcoming',
      ageScope: 'age0',
      isPreview: true,
      subtitlePrefix: 'During/after event — ',
    });

    const upcoming2d = resolveEventAgeContext(
      { startDateKey: '2026-12-12', endDateKey: '2026-12-13', status: 'upcoming' },
      { referenceDate: '2026-11-28' }
    );
    expect(upcoming2d.ageScope).toBe('age0-1');

    const upcoming30d = resolveEventAgeContext(
      { startDateKey: '2026-12-01', endDateKey: '2026-12-31', status: 'upcoming' },
      { referenceDate: '2026-11-28' }
    );
    expect(upcoming30d.ageScope).toBe('age0-14');

    const unscheduled = resolveEventAgeContext(
      { startDateKey: null, endDateKey: null, status: 'unscheduled' },
      { referenceDate: '2026-11-28' }
    );
    expect(unscheduled).toMatchObject({ status: 'unscheduled', ageScope: '', isPreview: false });
  });

  test('bonus helpers honor custom/disabled tagMap, #tag never emits +#, and empty species omits species recipes', () => {
    const baseEvent = {
      id: 'mega-bonus-event',
      name: 'Team GO Rocket & Showcase Bonanza',
      eventType: 'team-go-rocket',
      status: 'unscheduled',
      featuredPokemon: [],
      dexIds: [],
      familyIds: [],
      bonuses: [
        { text: '2× Transfer Candy', tier: 'free', category: 'catch' },
        { text: '2× Evolution XP', tier: 'free', category: 'catch' },
        { text: 'Up to two Special Trades can be made per day', tier: 'free', category: 'trade' },
        { text: 'PokéStop Showcase XXL featured', tier: 'free', category: 'exploration' },
      ],
    };

    const customMap = createDefaultTagMap();
    customMap.op_2xxfer = { name: 'CustomXfer', enabled: true };
    const recipes = buildUpcomingEventSearchStrings(baseEvent, {
      tagMap: customMap,
      primaryTag: 'CDay 26',
    });

    // Empty species omits featured-species & hundo & cleanup (never falls back to 1-9!)
    expect(recipes.find((r) => r.id === 'featured-species')).toBeUndefined();
    expect(recipes.find((r) => r.id === 'safe-cleanup')).toBeUndefined();
    expect(recipes.some((r) => r.query.includes('1-9'))).toBe(false);

    expect(recipes.find((r) => r.id === 'bonus-2x-xfer')).toMatchObject({
      query: '#customxfer&!favorite',
      tagSuggestion: 'CustomXfer',
    });
    expect(recipes.find((r) => r.id === 'bonus-2x-evolve')?.query).toBe(
      'evolve&tradeevolve,10,13,16,265,293,519'
    );
    expect(recipes.find((r) => r.id === 'bonus-rocket-tm')?.query).toBe('shadow&@frustration');
    expect(recipes.find((r) => r.id === 'bonus-showcase-xxl')?.query).toBe('xxl');
    expect(recipes.find((r) => r.id === 'bonus-trades')?.query).toBe(
      '#tr-spec,#tr-mirror,#tr-dist&!traded&!shadow&!fusion'
    );
    expect(recipes.find((r) => r.id === 'event-tag-lookup')).toMatchObject({
      query: '#cday 26',
      tagSuggestion: 'CDay 26',
    });

    // Disabling op_2xxfer and all 3 trade tags cleanly omits bonus-2x-xfer & bonus-trades
    const disabledMap = createDefaultTagMap();
    disabledMap.op_2xxfer.enabled = false;
    disabledMap.tr_spec.enabled = false;
    disabledMap.tr_mirror.enabled = false;
    disabledMap.tr_dist.enabled = false;

    const afterDisable = buildUpcomingEventSearchStrings(baseEvent, {
      tagMap: disabledMap,
      primaryTag: '+CDay26', // invalid '+' must be omitted!
    });
    expect(afterDisable.find((r) => r.id === 'bonus-2x-xfer')).toBeUndefined();
    expect(afterDisable.find((r) => r.id === 'bonus-trades')).toBeUndefined();
    expect(afterDisable.find((r) => r.id === 'event-tag-lookup')).toBeUndefined();

    // Invalid primaryTag values (including control chars \n, \r, \t, \x00) cleanly omitted
    for (const badTag of [
      'shiny',
      'A&B',
      'Foo (Bar)',
      '+#EV-CD26',
      'CDay\n26',
      'CDay\r26',
      'CDay\t26',
      'CDay\x0026',
    ]) {
      const res = buildUpcomingEventSearchStrings(baseEvent, { primaryTag: badTag });
      expect(res.find((r) => r.id === 'event-tag-lookup')).toBeUndefined();
    }

    // Hostile custom tagMap CNF injection ('Xfer,0*', '##Spec', 'Mir&4*') safely dropped
    const injMap = createDefaultTagMap();
    injMap.op_2xxfer = { name: 'Xfer,0*', enabled: true };
    injMap.tr_spec = { name: '##Spec', enabled: true };
    injMap.tr_mirror = { name: 'Mir&4*', enabled: true };
    injMap.tr_dist = { name: 'TR-Dist', enabled: false };

    const injRecipes = buildUpcomingEventSearchStrings(baseEvent, { tagMap: injMap });
    expect(injRecipes.find((r) => r.id === 'bonus-2x-xfer')).toBeUndefined();
    expect(injRecipes.find((r) => r.id === 'bonus-trades')).toBeUndefined();
    for (const r of injRecipes) {
      expect(r.query).not.toContain('###');
      expect(r.query).not.toContain('0*');
      expect(r.query).not.toContain('4*');
    }

    // Partial hostile trade tags still emit the remaining valid trade tag cleanly
    const partialInjMap = createDefaultTagMap();
    partialInjMap.tr_spec = { name: '##Spec', enabled: true };
    partialInjMap.tr_mirror = { name: 'Mir&4*', enabled: true };
    partialInjMap.tr_dist = { name: 'TR-Dist', enabled: true };
    const partialTrades = buildUpcomingEventSearchStrings(
      {
        id: 'plural-trades-only',
        name: 'Weekend Trades',
        eventType: 'event',
        status: 'unscheduled',
        bonuses: [{ text: '2 Special Trades per day', tier: 'free', category: 'general' }],
      },
      { tagMap: partialInjMap }
    ).find((r) => r.id === 'bonus-trades');
    expect(partialTrades).toMatchObject({
      query: '#tr-dist&!traded&!shadow&!fusion',
      tagSuggestion: 'TR-Dist',
    });

    // Invalid op_2xxfer falls back to bare 'OP-2xXfer' on boss-2x-xfer-prep
    const bossFallback = buildUpcomingEventSearchStrings(
      {
        id: 'boss-fallback',
        name: 'Dialga Raid Hour',
        eventType: 'raid-hour',
        dexIds: [483],
        familyIds: [483],
      },
      { tagMap: injMap }
    ).find((r) => r.id === 'boss-2x-xfer-prep');
    expect(bossFallback.tagSuggestion).toBe('OP-2xXfer');
  });

  test('untaggedOnly toggles !# on browsing recipes while locking !# ON for cleanup/boss-prep and OFF for box-wide prep', () => {
    const cdEvent = {
      id: 'grookey-toggle-cd',
      name: 'Grookey Community Day',
      eventType: 'community-day',
      startDateKey: '2026-11-28',
      endDateKey: '2026-11-28',
      status: 'active',
      featuredPokemon: [
        {
          dexId: 810,
          name: 'Grookey',
          sourceBucket: 'spawns',
          pokemonClass: 'standard',
          variantTags: [],
          familyIds: [810, 811, 812],
          preEvoIds: [810, 811],
          types: ['grass'],
        },
      ],
      dexIds: [810],
      familyIds: [810, 811, 812],
      preEvoIds: [810, 811],
      featuredTypes: ['grass'],
      bonuses: [{ text: '2× Transfer Candy', tier: 'free', category: 'catch' }],
      specialMoves: [{ speciesName: 'Rillaboom', dexId: 810, moveName: 'Frenzy Plant', windowNote: '5h' }],
    };

    const withFalse = buildUpcomingEventSearchStrings(cdEvent, {
      untaggedOnly: false,
      primaryTag: 'CDay-26',
      referenceDate: '2026-11-28',
    });
    const withTrue = buildUpcomingEventSearchStrings(cdEvent, {
      untaggedOnly: true,
      primaryTag: 'CDay-26',
      referenceDate: '2026-11-28',
    });

    const browsingIds = ['featured-species', 'shiny-bg-grails', 'hundo-high-iv', 'pvp-iv-check'];
    for (const id of browsingIds) {
      expect(withFalse.find((r) => r.id === id).query).not.toContain('!#');
      expect(withTrue.find((r) => r.id === id).query).toContain('!#');
    }

    // Destructive safe-cleanup ALWAYS locks !# ON
    expect(withFalse.find((r) => r.id === 'safe-cleanup').query).toContain('!#');
    expect(withTrue.find((r) => r.id === 'safe-cleanup').query).toContain('!#');

    // Box-wide prep ALWAYS omits !#
    const boxWideIds = ['exclusive-move-evolve', 'mega-type-boost', 'bonus-2x-xfer', 'event-tag-lookup'];
    for (const id of boxWideIds) {
      expect(withFalse.find((r) => r.id === id).query).not.toContain('!#');
      expect(withTrue.find((r) => r.id === id).query).not.toContain('!#');
    }
  });

  test('full 78-event live_events_snapshot.json sweep passes every PoGO safety invariant', () => {
    const normalized = normalizeUpcomingEventsPayload(bundledLiveEventsSnapshot, {
      metaSnapshot: bundledMetaSnapshot,
    });
    const validAccents = new Set(['teal', 'amber', 'purple', 'indigo', 'emerald', 'rose']);
    const validCategories = new Set(EVENT_SEARCH_CATEGORIES);

    let totalRecipes = 0;
    for (const ev of normalized.events) {
      const tagSuggestions = generateEventTagSuggestions(ev, {
        preset: 'compact',
        referenceDate: '2026-11-28',
      });
      const recipes = buildUpcomingEventSearchStrings(ev, {
        primaryTag: tagSuggestions.primary.tag,
        untaggedOnly: true,
        referenceDate: '2026-11-28',
      });

      totalRecipes += recipes.length;
      for (const r of recipes) {
        expect(validCategories.has(r.category)).toBe(true);
        expect(validAccents.has(r.accent)).toBe(true);
        expect(['select-all', 'review']).toContain(r.actionMode);
        expect(r.query.length).toBeGreaterThan(0);
        expect(r.query.length).toBeLessThan(4000);
        expect(r.query).not.toMatch(/!mega/i);
        expect(r.query).not.toContain('+#');
        if (r.id === 'exclusive-move-evolve') {
          expect(r.query).not.toContain('!@special');
        }
        if (r.tagSuggestion !== undefined) {
          expect(r.tagSuggestion.startsWith('#')).toBe(false);
        }

        const rechecked = validateSearchString(r.query, { isTrashContext: r.isTrash });
        expect(rechecked.valid).toBe(true);
        expect(rechecked.errors).toEqual([]);
        expect(rechecked.warnings).toEqual([]);
      }
    }

    expect(totalRecipes).toBeGreaterThan(0);
  });

  test('Dynamax-only Max Battle / Max Monday boss-2x-xfer-prep emits !gigantamax to shield G-Max grails while Gigantamax events omit !gigantamax', () => {
    // 1. Deterministic Dynamax Max Monday / Max Battle fixtures for G-Max-capable families
    const syntheticDmaxEvents = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'dmax-eevee-monday',
          name: 'Dynamax Eevee during Max Monday',
          eventType: 'max-mondays',
          start: '2026-12-14T18:00:00.000',
          end: '2026-12-14T19:00:00.000',
        },
        {
          eventID: 'dmax-gastly-monday',
          name: 'Dynamax Gastly during Max Monday',
          eventType: 'max-mondays',
          start: '2026-12-07T18:00:00.000',
          end: '2026-12-07T19:00:00.000',
        },
        {
          eventID: 'dmax-charmander-max',
          name: 'Dynamax Charmander Max Battles',
          eventType: 'max-battles',
          start: '2026-12-08T10:00:00.000',
          end: '2026-12-09T20:00:00.000',
        },
      ],
    }).events.map((e) => ({ ...e, status: 'active' }));

    const speciesChecks = [
      { ev: syntheticDmaxEvents.find((e) => e.id === 'dmax-eevee-monday'), dmaxDex: 133, gmaxDex: 133 }, // Eevee
      { ev: syntheticDmaxEvents.find((e) => e.id === 'dmax-gastly-monday'), dmaxDex: 92, gmaxDex: 94 }, // Gastly / G-Max Gengar
      { ev: syntheticDmaxEvents.find((e) => e.id === 'dmax-charmander-max'), dmaxDex: 4, gmaxDex: 6 }, // Charmander / G-Max Charizard
    ];

    for (const { ev, dmaxDex, gmaxDex } of speciesChecks) {
      const recipes = buildUpcomingEventSearchStrings(ev, {
        referenceDate: ev.startDateKey || '2026-12-08',
      });
      expect(recipes.some((r) => r.isTrash)).toBe(false);
      const bossPrep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
      expect(bossPrep).toBeDefined();
      expect(bossPrep.query).toContain('!gigantamax');

      const validation = validateSearchString(bossPrep.query, { isTrashContext: false });
      expect(validation).toMatchObject({ valid: true, errors: [], warnings: [] });

      const box = [
        createMon({ id: 'gmax-grail', dex: gmaxDex, atk: 10, def: 10, hp: 10, gigantamax: true }),
        createMon({ id: 'dmax-expendable', dex: dmaxDex, atk: 10, def: 10, hp: 10, dynamax: true }),
        createMon({ id: 'dmax-shiny', dex: dmaxDex, atk: 10, def: 10, hp: 10, dynamax: true, shiny: true }),
      ];
      expect(evaluatePogoBox(box, bossPrep.query).map((m) => m.id)).toEqual(['dmax-expendable']);
    }

    // 2. Gigantamax events (Inteleon + Snorlax) must NOT emit !gigantamax
    const gmaxNormalized = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'gmax-inteleon-day',
          name: 'Gigantamax Inteleon Max Battle Day',
          eventType: 'max-battles',
          start: '2026-12-06T14:00:00.000',
          end: '2026-12-06T17:00:00.000',
        },
        {
          eventID: 'gmax-snorlax-day',
          name: 'Gigantamax Snorlax Max Battle Day',
          eventType: 'max-battles',
          start: '2026-12-12T14:00:00.000',
          end: '2026-12-12T17:00:00.000',
        },
      ],
    });
    const gmaxInteleon = gmaxNormalized.events[0];
    const gmaxSnorlax = gmaxNormalized.events[1];

    for (const { ev, dex } of [
      { ev: { ...gmaxInteleon, status: 'active' }, dex: 818 },
      { ev: { ...gmaxSnorlax, status: 'active' }, dex: 143 },
    ]) {
      const recipes = buildUpcomingEventSearchStrings(ev, {
        referenceDate: ev.startDateKey || '2026-12-12',
      });
      const bossPrep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
      expect(bossPrep).toBeDefined();
      expect(bossPrep.query).not.toContain('!gigantamax');
      expect(validateSearchString(bossPrep.query, { isTrashContext: false })).toMatchObject({
        valid: true,
        errors: [],
        warnings: [],
      });

      const box = [
        createMon({ id: 'gmax-expendable', dex, atk: 10, def: 10, hp: 10, gigantamax: true }),
        createMon({ id: 'gmax-shiny', dex, atk: 10, def: 10, hp: 10, gigantamax: true, shiny: true }),
      ];
      expect(evaluatePogoBox(box, bossPrep.query).map((m) => m.id)).toEqual(['gmax-expendable']);
    }
  });

  test('Bug A7: bonus regexes evaluate per line so multi-bonus events never falsely emit bonus-2x-evolve or bonus-2x-xfer across unrelated lines', () => {
    const falsePositiveCases = [
      {
        id: 'eevee-cd-multi-bonus',
        name: 'Eevee Community Day',
        eventType: 'community-day',
        bonuses: [
          { text: '3× Catch XP', tier: 'free', category: 'catch' },
          { text: '2× Catch Candy', tier: 'free', category: 'catch' },
          {
            text: 'Evolve Eevee into Sylveon after earning 7 hearts (reduced Evolution requirement)',
            tier: 'free',
            category: 'general',
          },
        ],
        forbiddenRecipeIds: ['bonus-2x-evolve', 'bonus-2x-xfer'],
        forbiddenTagIds: ['op_evoxp', 'op_2xxfer'],
      },
      {
        id: 'grookey-cd-evo-note',
        name: 'Grookey Community Day',
        eventType: 'community-day',
        bonuses: [
          { text: '2× Catch XP', tier: 'free', category: 'catch' },
          { text: 'Evolve Grookey during the event to get Frenzy Plant', tier: 'free', category: 'general' },
        ],
        forbiddenRecipeIds: ['bonus-2x-evolve'],
        forbiddenTagIds: ['op_evoxp'],
      },
      {
        id: 'home-transfer-multi-bonus',
        name: 'Pokémon HOME Celebration',
        eventType: 'event',
        bonuses: [
          { text: '2× Catch Candy', tier: 'free', category: 'catch' },
          { text: 'Transfer Pokémon to Pokémon HOME for Mystery Box', tier: 'free', category: 'general' },
        ],
        forbiddenRecipeIds: ['bonus-2x-xfer'],
        forbiddenTagIds: ['op_2xxfer'],
      },
    ];

    for (const tc of falsePositiveCases) {
      const ev = {
        id: tc.id,
        name: tc.name,
        eventType: tc.eventType,
        year: 2026,
        status: 'active',
        startDateKey: '2026-12-05',
        endDateKey: '2026-12-05',
        dexIds: [133],
        familyIds: [133, 134, 135, 136, 196, 197, 470, 471, 700],
        featuredPokemon: [
          { dexId: 133, name: 'Eevee', sourceBucket: 'spawns', pokemonClass: 'standard', variantTags: [] },
        ],
        bonuses: tc.bonuses,
      };

      const recipes = buildUpcomingEventSearchStrings(ev, { referenceDate: '2026-12-05' });
      const tags = generateEventTagSuggestions(ev, { referenceDate: '2026-12-05' });
      const recipeIds = recipes.map((r) => r.id);
      const tagIds = tags.recommendedTaxonomyTags.map((t) => t.tagId);

      for (const badRecipe of tc.forbiddenRecipeIds) {
        expect(recipeIds).not.toContain(badRecipe);
      }
      for (const badTag of tc.forbiddenTagIds) {
        expect(tagIds).not.toContain(badTag);
      }
    }

    // Genuine single-line bonuses still match in both modules
    const genuineEv = {
      id: 'genuine-bonus-spotlight',
      name: 'Genuine Bonus Hour',
      eventType: 'pokemon-spotlight-hour',
      year: 2026,
      status: 'active',
      dexIds: [133],
      familyIds: [133],
      featuredPokemon: [
        { dexId: 133, name: 'Eevee', sourceBucket: 'spawns', pokemonClass: 'standard', variantTags: [] },
      ],
      bonuses: [
        { text: '2× Candy for transferring Pokémon', tier: 'free', category: 'general' },
        { text: '2× Evolving XP', tier: 'free', category: 'general' },
      ],
    };
    const genuineRecipes = buildUpcomingEventSearchStrings(genuineEv, { referenceDate: '2026-12-05' });
    const genuineTags = generateEventTagSuggestions(genuineEv, { referenceDate: '2026-12-05' });
    expect(genuineRecipes.map((r) => r.id)).toContain('bonus-2x-xfer');
    expect(genuineRecipes.map((r) => r.id)).toContain('bonus-2x-evolve');
    expect(genuineTags.recommendedTaxonomyTags.map((t) => t.tagId)).toContain('op_2xxfer');
    expect(genuineTags.recommendedTaxonomyTags.map((t) => t.tagId)).toContain('op_evoxp');
  });

  test('generic events with Spawns-section Pokémon emit spawn-inclusive featured, grail, IV, Mega, and safe-cleanup search strings', () => {
    const fixtureNormalized = normalizeUpcomingEventsPayload(
      {
        events: [
          {
            eventID: 'twilight-wishes-fixture',
            name: 'Twilight Wishes',
            eventType: 'event',
            start: '2026-11-26T10:00:00.000',
            end: '2026-11-30T20:00:00.000',
            extraData: {
              generic: {
                hasSpawns: true,
                spawns: [
                  { name: 'Clefairy', canBeShiny: true },
                  { name: 'Jigglypuff', canBeShiny: true },
                  { name: 'Staryu', canBeShiny: true },
                  { name: 'Chimecho', canBeShiny: true },
                  { name: 'Munna', canBeShiny: true },
                  { name: 'Elgyem', canBeShiny: true },
                  { name: 'Rockruff', canBeShiny: true },
                ],
              },
            },
          },
          {
            eventID: 'tropical-paradise-fixture',
            name: 'Tropical Paradise',
            eventType: 'event',
            start: '2026-12-01T10:00:00.000',
            end: '2026-12-06T20:00:00.000',
            extraData: {
              generic: {
                hasSpawns: true,
                spawns: [
                  { name: 'Slowpoke', canBeShiny: true },
                  { name: 'Shellder', canBeShiny: true },
                  { name: 'Alolan Exeggutor', canBeShiny: true },
                  { name: 'Snorlax', canBeShiny: true },
                  { name: 'Hoppip', canBeShiny: true },
                  { name: 'Lotad', canBeShiny: true },
                  { name: 'Wingull', canBeShiny: true },
                  { name: 'Shroomish', canBeShiny: true },
                  { name: 'Slakoth', canBeShiny: true },
                ],
              },
            },
          },
        ],
      },
      { metaSnapshot: bundledMetaSnapshot }
    );

    const twilight = fixtureNormalized.events.find((e) => e.id === 'twilight-wishes-fixture');
    expect(twilight).toBeDefined();

    const recipes = buildUpcomingEventSearchStrings(twilight, {
      primaryTag: 'Twilight 26',
      referenceDate: '2026-11-28',
    });
    const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));

    // Must emit all core species-scoped recipes + safe wild-spawn cleanup
    expect(byId['featured-species']).toBeDefined();
    expect(byId['shiny-bg-grails']).toBeDefined();
    expect(byId['hundo-high-iv']).toBeDefined();
    expect(byId['pvp-iv-check']).toBeDefined();
    expect(byId['mega-type-boost']).toBeDefined();
    expect(byId['safe-cleanup']).toBeDefined();

    // Every Twilight Wishes spawn species (Clefairy 35, Jigglypuff 39, Staryu 120, Chimecho 358, Munna 517, Elgyem 605, Rockruff 744) is included
    for (const spawnId of [35, 39, 120, 358, 517, 605, 744]) {
      expect(byId['featured-species'].speciesIds).toContain(spawnId);
      expect(byId['shiny-bg-grails'].speciesIds).toContain(spawnId);
      expect(byId['safe-cleanup'].speciesIds).toContain(spawnId);
    }
    expect(byId['featured-species'].query).toContain('35-36');
    expect(byId['featured-species'].query).toContain('744-745');
    expect(byId['safe-cleanup'].isTrash).toBe(true);
    expect(byId['safe-cleanup'].query).toContain('@3mov');

    // Every emitted recipe passes strict PoGO search validation with 0 errors and 0 warnings
    for (const recipe of recipes) {
      const check = validateSearchString(recipe.query, { isTrashContext: recipe.isTrash });
      expect(check.valid).toBe(true);
      expect(check.errors).toEqual([]);
      expect(check.warnings).toEqual([]);
    }

    // Tropical Paradise also includes all 9 wild spawns (Slowpoke..Alolan Exeggutor)
    const tropical = fixtureNormalized.events.find((e) => e.id === 'tropical-paradise-fixture');
    expect(tropical).toBeDefined();
    const tropicalRecipes = buildUpcomingEventSearchStrings(tropical, {
      primaryTag: 'Tropical 26',
      referenceDate: '2026-11-28',
    });
    const tropicalFeatured = tropicalRecipes.find((r) => r.id === 'featured-species');
    expect(tropicalFeatured).toBeDefined();
    for (const spawnId of [79, 90, 103, 143, 187, 270, 278, 285, 287]) {
      expect(tropicalFeatured.speciesIds).toContain(spawnId);
    }
  });
});

