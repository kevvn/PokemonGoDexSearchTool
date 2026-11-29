import { parseToAst, TYPES } from '../../../src/models/searchEngine.js';
import { getPokedexEntryById } from '../../../src/models/familyModel.js';

const TYPE_SET = new Set(TYPES.map((t) => t.toLowerCase()));
const REGION_FORMS = new Set(['alola', 'galar', 'hisui', 'paldea']);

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

function getMonTypes(mon) {
  if (Array.isArray(mon.types) && mon.types.length > 0) {
    return mon.types.map((t) => String(t).toLowerCase());
  }
  const entry = getPokedexEntryById(mon.dex);
  return Array.isArray(entry?.types)
    ? entry.types.map((t) => String(t).toLowerCase())
    : [];
}

function evaluateAtom(mon, atom, dexCounts) {
  const rawVal = atom.value.trim().toLowerCase();
  const negated = atom.negated;

  // Illegal Pokémon GO syntax: `+` family prefix cannot be combined with `#tag`
  if (/^\+#/.test(rawVal) || /^\+#/.test(atom.raw.trim())) {
    throw new Error(`Illegal PoGO search syntax (PLUS_ON_TAG): "${atom.raw}"`);
  }

  // PoGO quirk: `!` is silently IGNORED on IV stat bars (`!0-1attack` / `!2-attack` matches positive!)
  const ivBarMatch = rawVal.match(/^((?:[0-4]?-[0-4]?)|[0-4])(attack|defense|hp)$/);
  if (ivBarMatch && ivBarMatch[1] !== '-') {
    const range = parseRangeExpr(ivBarMatch[1], false);
    const statName = ivBarMatch[2];
    const statVal =
      statName === 'attack' ? mon.atk : statName === 'defense' ? mon.def : mon.hp;
    return inRange(ivToBar(statVal), range);
  }

  // PoGO quirk: `!mega1-3` / `!mega1-` hides ALL non-Mega-capable species
  const megaMatch = rawVal.match(/^mega((?:[0-4]?-[0-4]?)|[0-4])$/);
  if (megaMatch && megaMatch[1] !== '-') {
    if (!mon.megaCapable) return false;
    const range = parseRangeExpr(megaMatch[1], false);
    const matchesLevel = inRange(mon.megaLevel ?? 0, range);
    return negated ? !matchesLevel : matchesLevel;
  }

  const evalPositive = () => {
    if (rawVal === '#') {
      return Array.isArray(mon.tags) && mon.tags.length > 0;
    }
    if (rawVal.startsWith('#')) {
      const prefix = rawVal.slice(1);
      return (mon.tags || []).some((t) => {
        const lower = String(t).toLowerCase();
        return lower.startsWith(prefix);
      });
    }

    if (/^\d+(?:-\d+)?$/.test(rawVal) || /^-\d+$/.test(rawVal) || /^\d+-$/.test(rawVal)) {
      return inRange(mon.dex, parseRangeExpr(rawVal, false));
    }

    if (/^[0-4]\*$/.test(rawVal)) {
      return ivSumToStar(mon.atk + mon.def + mon.hp) === rawVal;
    }

    if (TYPE_SET.has(rawVal)) {
      return getMonTypes(mon).includes(rawVal);
    }

    if (REGION_FORMS.has(rawVal)) {
      return String(mon.regionalForm || '').toLowerCase() === rawVal;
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
    if (rawVal === 'ultrabeast' || rawVal === 'ultra beasts') return Boolean(mon.ultrabeast);
    if (rawVal === 'eggsonly') return Boolean(mon.eggsonly);
    if (rawVal === 'hatched') return Boolean(mon.hatched);
    if (rawVal === 'xxl') return Boolean(mon.xxl);
    if (rawVal === 'xxs') return Boolean(mon.xxs);
    if (rawVal === 'fusion') return Boolean(mon.fusion);
    if (rawVal === 'adventureeffect') return Boolean(mon.adventureeffect);
    if (rawVal === 'dynamax') return Boolean(mon.dynamax);
    if (rawVal === 'gigantamax') return Boolean(mon.gigantamax);
    if (rawVal === 'evolvenew') return Boolean(mon.evolvenew);
    if (rawVal === 'evolve') return Boolean(mon.canEvolve);
    if (rawVal === 'tradeevolve') return Boolean(mon.tradeEvolveSpecies && !mon.traded);
    if (rawVal === 'megaevolve') return Boolean(mon.megaCapable && !mon.shadow);
    if (rawVal === 'raid') return Boolean(mon.raid);
    if (rawVal === 'remoteraid') return Boolean(mon.remoteraid);
    if (rawVal === 'party') return Boolean(mon.party);
    if (rawVal === 'defender') return Boolean(mon.defender);
    if (rawVal === 'female') return mon.gender === 'female';
    if (rawVal === 'male') return mon.gender === 'male';
    if (rawVal === 'candyxl') return Boolean(mon.candyxl);

    if (rawVal.startsWith('candykm')) {
      return inRange(mon.candyKm ?? 3, parseRangeExpr(rawVal.slice('candykm'.length), false));
    }

    if (rawVal === 'locationbackground') return Boolean(mon.locationbackground);
    if (rawVal === 'specialbackground') return Boolean(mon.specialbackground);
    if (rawVal === 'profilebackground') return Boolean(mon.profilebackground);
    if (rawVal === 'background') {
      return Boolean(
        mon.locationbackground || mon.specialbackground || mon.profilebackground
      );
    }

    if (rawVal.startsWith('countcandyxl')) {
      const range = parseRangeExpr(rawVal.slice('countcandyxl'.length), true);
      return inRange(mon.candyXl ?? 0, range);
    }
    if (rawVal.startsWith('countcandy')) {
      const range = parseRangeExpr(rawVal.slice('countcandy'.length), true);
      return inRange(mon.candy ?? 0, range);
    }
    if (rawVal.startsWith('count')) {
      const range = parseRangeExpr(rawVal.slice('count'.length), false);
      return inRange(dexCounts.get(mon.dex) || 0, range);
    }

    if (rawVal.startsWith('age')) {
      return inRange(mon.age ?? 0, parseRangeExpr(rawVal.slice(3), false));
    }
    if (rawVal.startsWith('year')) {
      return inRange(mon.year ?? 2026, parseRangeExpr(rawVal.slice(4), false));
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
    if (rawVal.startsWith('maxguard')) {
      const lvl = mon.maxGuard ?? 0;
      if (!(mon.dynamax || mon.gigantamax || mon.crownedMax)) return false;
      return inRange(lvl, parseRangeExpr(rawVal.slice('maxguard'.length), false));
    }
    if (rawVal.startsWith('maxspirit')) {
      const lvl = mon.maxSpirit ?? 0;
      if (!(mon.dynamax || mon.gigantamax || mon.crownedMax)) return false;
      return inRange(lvl, parseRangeExpr(rawVal.slice('maxspirit'.length), false));
    }

    if (rawVal.startsWith('@')) {
      const moveQuery = rawVal.slice(1);
      // PoGO inverted semantics: `@3mov` = single-moved (no 2nd charged move)
      if (moveQuery.startsWith('3mov')) {
        return !mon.hasSecondMove;
      }
      if (moveQuery === 'special') {
        const moves = [mon.fastMove, mon.charged1, mon.charged2]
          .filter(Boolean)
          .map(normalizeMoveKey);
        return (
          Boolean(mon.legacyMove) ||
          moves.includes('frustration') ||
          moves.includes('return')
        );
      }
      if (moveQuery.startsWith('1')) {
        const fastTarget = normalizeMoveKey(moveQuery.slice(1));
        return normalizeMoveKey(mon.fastMove).startsWith(fastTarget);
      }
      const target = normalizeMoveKey(moveQuery);
      const allMoves = [mon.fastMove, mon.charged1, mon.charged2]
        .filter(Boolean)
        .map(normalizeMoveKey);
      const moveTypes = (mon.moveTypes || []).map((t) => String(t).toLowerCase());
      return allMoves.some((m) => m.startsWith(target)) || moveTypes.includes(target);
    }

    throw new Error(
      `Unhandled PoGO search token in E2E simulator: "${atom.raw}" (parsed "${rawVal}")`
    );
  };

  const pos = evalPositive();
  return negated ? !pos : pos;
}

/**
 * Self-contained Leidwesen v0.435.1 Pokémon GO CNF search evaluator.
 * `,` (OR) binds tighter than `&` (AND).
 */
export function evaluatePogoBox(box, queryString) {
  if (!queryString || !String(queryString).trim()) return [...box];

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

/**
 * Builds a realistic Pokémon specimen for box simulation, auto-hydrating
 * canonical types from `pokedex.json` when `types` is omitted.
 */
export function createMockMon(overrides) {
  const entry = getPokedexEntryById(overrides.dex);
  return {
    id: overrides.id,
    dex: overrides.dex,
    types: overrides.types ?? entry?.types ?? [],
    atk: 10,
    def: 10,
    hp: 10,
    cp: 800,
    age: 0,
    year: 2026,
    distance: 2,
    tags: [],
    favorite: false,
    shiny: false,
    lucky: false,
    traded: false,
    shadow: false,
    purified: false,
    costume: false,
    legendary: entry?.pokemonClass === 'legendary',
    mythical: entry?.pokemonClass === 'mythical',
    ultrabeast: entry?.pokemonClass === 'ultrabeast',
    eggsonly: false,
    hatched: false,
    xxl: false,
    xxs: false,
    fusion: false,
    adventureeffect: false,
    dynamax: false,
    gigantamax: false,
    crownedMax: false,
    maxMove: undefined,
    maxGuard: 0,
    maxSpirit: 0,
    evolvenew: false,
    canEvolve: entry ? entry.evolveCandy !== null && entry.evolveCandy !== undefined : false,
    tradeEvolveSpecies: false,
    megaCapable: false,
    megaLevel: 0,
    raid: false,
    remoteraid: false,
    party: false,
    defender: false,
    gender: 'male',
    candyxl: false,
    candyKm: 3,
    candy: 120,
    candyXl: 10,
    buddy: 0,
    locationbackground: false,
    specialbackground: false,
    profilebackground: false,
    hasSecondMove: false,
    legacyMove: false,
    fastMove: 'Tackle',
    charged1: 'Body Slam',
    charged2: null,
    moveTypes: [],
    regionalForm: null,
    ...overrides,
  };
}

/**
 * Creates a standardized 27-specimen torture box for a featured species:
 * - 24 protected grail archetypes (NONE may ever be matched by `safe-cleanup`)
 * - 3 expendable wild 0*-2* trash specimens (ALL 3 should be swept by wild `safe-cleanup`)
 * Plus any additional custom specimens in `extraMons`.
 */
export function createEventGrailAndTrashBox({
  dexId,
  familyIds = [],
  age = 0,
  extraMons = [],
} = {}) {
  const evolvedDex = familyIds.length > 1 ? familyIds[familyIds.length - 1] : dexId;
  const prefix = `mon-${dexId}`;

  const grails = [
    createMockMon({ id: `${prefix}-favorite`, dex: dexId, age, atk: 8, def: 8, hp: 8, favorite: true }),
    createMockMon({ id: `${prefix}-shiny`, dex: dexId, age, atk: 6, def: 6, hp: 6, shiny: true }),
    createMockMon({ id: `${prefix}-locbg`, dex: dexId, age, atk: 7, def: 7, hp: 7, locationbackground: true }),
    createMockMon({ id: `${prefix}-specbg`, dex: dexId, age, atk: 7, def: 7, hp: 7, specialbackground: true }),
    createMockMon({ id: `${prefix}-profbg`, dex: dexId, age, atk: 7, def: 7, hp: 7, profilebackground: true }),
    createMockMon({ id: `${prefix}-costume`, dex: dexId, age, atk: 6, def: 6, hp: 6, costume: true }),
    createMockMon({ id: `${prefix}-lucky`, dex: dexId, age, atk: 12, def: 12, hp: 12, lucky: true, traded: true }),
    createMockMon({ id: `${prefix}-shadow`, dex: dexId, age, atk: 8, def: 8, hp: 8, shadow: true, charged1: 'Frustration' }),
    createMockMon({ id: `${prefix}-dynamax`, dex: dexId, age, atk: 9, def: 9, hp: 9, dynamax: true }),
    createMockMon({ id: `${prefix}-fusion`, dex: dexId, age, atk: 8, def: 8, hp: 8, fusion: true }),
    createMockMon({ id: `${prefix}-adveffect`, dex: dexId, age, atk: 8, def: 8, hp: 8, adventureeffect: true }),
    createMockMon({ id: `${prefix}-xxl`, dex: dexId, age, atk: 8, def: 8, hp: 8, xxl: true }),
    createMockMon({ id: `${prefix}-xxs`, dex: dexId, age, atk: 8, def: 8, hp: 8, xxs: true }),
    createMockMon({ id: `${prefix}-legacy`, dex: evolvedDex, age, atk: 9, def: 9, hp: 9, legacyMove: true }),
    createMockMon({ id: `${prefix}-distance`, dex: dexId, age, atk: 7, def: 7, hp: 7, distance: 250 }),
    createMockMon({ id: `${prefix}-buddy`, dex: dexId, age, atk: 8, def: 8, hp: 8, buddy: 2 }),
    createMockMon({ id: `${prefix}-candyxl`, dex: evolvedDex, age, atk: 9, def: 9, hp: 9, candyxl: true }),
    createMockMon({ id: `${prefix}-2ndmove`, dex: evolvedDex, age, atk: 9, def: 9, hp: 9, hasSecondMove: true }),
    createMockMon({ id: `${prefix}-pvpiv`, dex: dexId, age, atk: 0, def: 15, hp: 14, cp: 1100 }),
    createMockMon({ id: `${prefix}-nundo`, dex: dexId, age, atk: 0, def: 0, hp: 0, cp: 120 }),
    createMockMon({ id: `${prefix}-hundo`, dex: dexId, age, atk: 15, def: 15, hp: 15, cp: 950 }),
    createMockMon({ id: `${prefix}-3star`, dex: dexId, age, atk: 14, def: 13, hp: 13, cp: 920 }),
    createMockMon({ id: `${prefix}-tagged`, dex: dexId, age, atk: 6, def: 6, hp: 6, tags: ['KEEP-Trophy'] }),
    createMockMon({ id: `${prefix}-eggsonly`, dex: dexId, age, atk: 10, def: 10, hp: 10, eggsonly: true }),
  ];

  const trash = [
    createMockMon({ id: `${prefix}-trash-0star`, dex: dexId, age, atk: 2, def: 3, hp: 2, cp: 240 }),
    createMockMon({ id: `${prefix}-trash-1star`, dex: dexId, age, atk: 7, def: 8, hp: 8, cp: 510 }),
    createMockMon({ id: `${prefix}-trash-2star`, dex: dexId, age, atk: 10, def: 10, hp: 10, cp: 680 }),
  ];

  return {
    grails,
    trash,
    box: [...grails, ...trash, ...extraMons],
    grailIds: new Set(grails.map((m) => m.id)),
    trashIds: new Set(trash.map((m) => m.id)),
  };
}
