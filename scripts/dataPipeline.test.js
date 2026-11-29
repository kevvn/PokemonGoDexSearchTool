import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

import {
  EXPECTED_POKEDEX_COUNT,
  REGIONS,
  getRegion,
  getSpriteUrl,
  normalizePokemonClass,
  fetchWithRetry,
  transformPokedexData,
  validatePokedex,
  writeJsonAtomically,
} from './fetch_data.js';

import {
  ALL_TYPES,
  SPECIAL_LISTS,
  isShadowPokemonId,
  isMegaOrPrimalPokemonId,
  pokebattlerShadowToPvpokeId,
  formatMoveDisplayName,
  computeComprehensiveDpsTdo,
  parsePokechespinMaxLists,
  extractFastMoves500ms,
  parsePokeMinersFallback,
  validateMetaSnapshot,
} from './fetch_meta.js';

import {
  SCRAPEDUCK_BASE_URL,
  SCRAPEDUCK_ENDPOINTS,
  LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION,
  LIVE_EVENTS_SOURCE_LABEL,
  stripHtmlSafe,
  hasHtmlTag,
  sanitizeIsoTimestamp,
  sanitizeEventLink,
  sanitizeEventRecord,
  sanitizeResearchEntries,
  sanitizeRaidEntries,
  sanitizeEggEntries,
  sanitizeRocketLineups,
  extractSpawnsFromEventHtml,
  enrichEventsWithLeekDuckSpawns,
  buildLiveEventsSnapshot,
  validateLiveEventsSnapshot,
  fetchLiveEventsFeeds,
  runFetchEvents,
} from './fetch_events.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const pokedex = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/pokedex.json'), 'utf8'));
const metaSnapshot = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/meta_snapshot.json'), 'utf8'));
const liveEventsSnapshot = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/data/live_events_snapshot.json'), 'utf8')
);

describe('pokedex.json build-time snapshot', () => {
  it('passes full schema validation with 1,025 contiguous entries', () => {
    const result = validatePokedex(pokedex);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(pokedex).toHaveLength(EXPECTED_POKEDEX_COUNT);
    expect(pokedex[0].id).toBe(1);
    expect(pokedex[1024].id).toBe(1025);
  });

  it('uses uniform PokeAPI pixel sprite URLs for every entry', () => {
    for (const p of pokedex) {
      expect(p.sprite).toBe(getSpriteUrl(p.id));
    }
  });

  it('splits 10 regions accurately including Hisui (#899–#905) separate from Galar (#810–#898)', () => {
    expect(REGIONS).toHaveLength(10);
    expect(getRegion(898)).toBe('Galar');
    expect(getRegion(899)).toBe('Hisui');
    expect(getRegion(902)).toBe('Hisui');
    expect(getRegion(905)).toBe('Hisui');
    expect(getRegion(906)).toBe('Paldea');

    const hisuiEntries = pokedex.filter((p) => p.region === 'Hisui');
    expect(hisuiEntries.map((p) => p.id)).toEqual([899, 900, 901, 902, 903, 904, 905]);
    const galarEntries = pokedex.filter((p) => p.region === 'Galar');
    expect(galarEntries).toHaveLength(89);
  });

  it('patches #902 Basculegion cleanly in Hisui with Basculin evolution family', () => {
    const basculegion = pokedex[901];
    expect(basculegion.id).toBe(902);
    expect(basculegion.name).toBe('Basculegion');
    expect(basculegion.region).toBe('Hisui');
    expect(basculegion.types).toEqual(['water', 'ghost']);
    expect(basculegion.familyId).toBe(550);
    expect(basculegion.familyDexes).toEqual([550, 902]);
  });

  it('computes true connected-component evolutionary families (Pikachu, Eevee, Wooper/Clodsire, Scyther/Kleavor)', () => {
    expect(pokedex[24].familyDexes).toEqual([25, 26, 172]); // Pikachu
    expect(pokedex[171].familyDexes).toEqual([25, 26, 172]); // Pichu
    expect(pokedex[132].familyDexes).toEqual([133, 134, 135, 136, 196, 197, 470, 471, 700]); // Eevee
    expect(pokedex[699].familyDexes).toEqual([133, 134, 135, 136, 196, 197, 470, 471, 700]); // Sylveon
    expect(pokedex[193].familyDexes).toEqual([194, 195, 980]); // Wooper -> Quagsire + Clodsire
    expect(pokedex[979].familyDexes).toEqual([194, 195, 980]); // Clodsire
    expect(pokedex[122].familyDexes).toEqual([123, 212, 900]); // Scyther -> Scizor + Kleavor
  });

  it('normalizes pokemonClass, evolveCandy, Mega/Gmax flags, and regional forms', () => {
    expect(normalizePokemonClass('POKEMON_CLASS_MYTHIC')).toBe('mythical');
    expect(normalizePokemonClass('POKEMON_CLASS_ULTRA_BEAST')).toBe('ultrabeast');
    expect(pokedex[9].evolveCandy).toBe(12); // Caterpie
    expect(pokedex[128].evolveCandy).toBe(400); // Magikarp
    expect(pokedex[383].pokemonClass).toBe('legendary'); // Rayquaza
    expect(pokedex[383].hasMega).toBe(true);
    expect(pokedex[792].pokemonClass).toBe('ultrabeast'); // Nihilego
    expect(pokedex[193].regionalForms).toContain('paldea'); // Wooper
  });
});

describe('atomic file writing & retry resilience', () => {
  it('aborts without clobbering existing file when validation fails', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pogo-atomic-test-'));
    const targetPath = path.join(tmpDir, 'snapshot.json');
    const originalContent = JSON.stringify({ sentinel: 'keep-me' });
    fs.writeFileSync(targetPath, originalContent, 'utf8');

    expect(() =>
      writeJsonAtomically(targetPath, { bad: true }, () => ({ valid: false, errors: ['corrupt payload'] }))
    ).toThrow(/Validation failed/);

    // Original file must remain intact and no temp files left behind
    expect(fs.readFileSync(targetPath, 'utf8')).toBe(originalContent);
    expect(fs.readdirSync(tmpDir)).toEqual(['snapshot.json']);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('retries HTTP 503 responses with backoff and succeeds on recovery', async () => {
    let attempts = 0;
    const mockFetch = async () => {
      attempts++;
      if (attempts < 3) {
        return { ok: false, status: 503, statusText: 'Service Unavailable' };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };

    const res = await fetchWithRetry('https://example.test/api', {
      retries: 3,
      baseDelayMs: 1,
      fetchImpl: mockFetch,
    });
    expect(attempts).toBe(3);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('rejects non-array pokedex payloads', () => {
    expect(() => transformPokedexData({ invalid: true })).toThrow(/not an array/);
  });
});

describe('meta_snapshot.json build-time snapshot', () => {
  it('passes full schema & domain sanity validation', () => {
    const result = validateMetaSnapshot(metaSnapshot);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(metaSnapshot.schemaVersion).toBe(1);
    expect(metaSnapshot.specialLists).toEqual(SPECIAL_LISTS);
  });

  it('populates PvP Top 100 GL/UL/ML with Low-Atk vs High-Atk/XL split and family expansion', () => {
    expect(metaSnapshot.pvp.gl.top100.all.length).toBeGreaterThanOrEqual(80);
    expect(metaSnapshot.pvp.gl.top100.lowAtk.length).toBeGreaterThan(metaSnapshot.pvp.gl.top100.highAtk.length);
    expect(metaSnapshot.pvp.ul.top100.highAtk.length).toBeGreaterThanOrEqual(15);
    expect(metaSnapshot.pvp.ml.top100.all.length).toBeGreaterThanOrEqual(60);
    expect(metaSnapshot.pvp.allShadow.length).toBeGreaterThanOrEqual(40);
    expect(metaSnapshot.pvp.allTradeReroll.length).toBeGreaterThanOrEqual(5);

    // Every included dex in gl.top100.all must have its entire evolution family included
    const glSet = new Set(metaSnapshot.pvp.gl.top100.all);
    for (const dex of metaSnapshot.pvp.gl.top100.all) {
      for (const famDex of pokedex[dex - 1].familyDexes) {
        expect(glSet.has(famDex)).toBe(true);
      }
    }
  });

  it('populates PvE Top 10 for all 18 types with realistic raid staples & evolved-only Mega separation', () => {
    expect(Object.keys(metaSnapshot.pve.byType).sort()).toEqual(ALL_TYPES);
    expect(metaSnapshot.pve.byType.dragon).toContain(384); // Rayquaza
    expect(metaSnapshot.pve.byType.flying).toContain(384); // Rayquaza
    expect(metaSnapshot.pve.byType.ground).toContain(383); // Groudon
    expect(metaSnapshot.pve.byType.water).toContain(382); // Kyogre
    expect(metaSnapshot.pve.byType.psychic).toContain(150); // Mewtwo
    expect(metaSnapshot.pve.byType.fighting).toContain(448); // Lucario
    expect(metaSnapshot.pve.byType.ghost).toContain(800); // Necrozma Dawn Wings
    expect(metaSnapshot.pve.byType.steel).toContain(800); // Necrozma Dusk Mane
    expect(metaSnapshot.pve.byType.steel).toContain(888); // Zacian Crowned
    expect(metaSnapshot.pve.byType.ice).toContain(646); // Kyurem White/Black
    expect(metaSnapshot.pve.byType.ice).toContain(473); // Shadow Mamoswine

    // topMegaEvolved must be strictly evolved-only (e.g., Lucario #448 present, pre-evo Riolu #447 absent!)
    expect(metaSnapshot.pve.topMegaEvolved).toContain(448);
    expect(metaSnapshot.pve.topMegaEvolved).not.toContain(447);
    // topMegaFamily must expand to include pre-evos like Riolu #447
    expect(metaSnapshot.pve.topMegaFamily).toContain(448);
    expect(metaSnapshot.pve.topMegaFamily).toContain(447);
  });

  it('populates Max Battles Attackers, Tanks, Healers, and 25 verified 0.5s Fast Moves', () => {
    expect(metaSnapshot.maxBattles.attackers).toContain(890); // Eternatus
    expect(metaSnapshot.maxBattles.attackers).toContain(888); // Crowned Zacian
    expect(metaSnapshot.maxBattles.attackers).toContain(94); // G-Max Gengar
    expect(metaSnapshot.maxBattles.tanks).toContain(242); // Blissey
    expect(metaSnapshot.maxBattles.tanks).toContain(889); // Crowned Zamazenta
    expect(metaSnapshot.maxBattles.healers).toContain(242); // Blissey
    expect(metaSnapshot.maxBattles.healers).toContain(113); // Chansey
    expect(metaSnapshot.maxBattles.fastMoves500ms).toHaveLength(25);
    expect(metaSnapshot.maxBattles.fastMoves500ms).toEqual(
      expect.arrayContaining(['Bug Bite', 'Dragon Breath', 'Lock-On', 'Metal Claw', 'Pound', 'Shadow Claw', 'Water Gun'])
    );
  });
});

describe('fetch_meta.js pure calculator & parser helpers', () => {
  it('avoids false positives on MARSHADOW, MEGANIUM, and YANMEGA', () => {
    expect(isShadowPokemonId('MARSHADOW')).toBe(false);
    expect(isShadowPokemonId('MEWTWO_SHADOW_FORM')).toBe(true);
    expect(isMegaOrPrimalPokemonId('MEGANIUM')).toBe(false);
    expect(isMegaOrPrimalPokemonId('YANMEGA')).toBe(false);
    expect(isMegaOrPrimalPokemonId('RAYQUAZA_MEGA')).toBe(true);
    expect(isMegaOrPrimalPokemonId('GROUDON_PRIMAL')).toBe(true);
    expect(pokebattlerShadowToPvpokeId('PALKIA_ORIGIN_SHADOW_FORM')).toBe('palkia_origin_shadow');
  });

  it('formats special move names accurately', () => {
    expect(formatMoveDisplayName('LOCK_ON_FAST')).toBe('Lock-On');
    expect(formatMoveDisplayName('BUG_BITE_FAST')).toBe('Bug Bite');
    expect(formatMoveDisplayName('SHADOW_CLAW_FAST')).toBe('Shadow Claw');
  });

  it('scores Shadow attackers higher in DPS than non-Shadow of the same species', () => {
    const base = {
      stats: { baseAttack: 247, baseDefense: 146, baseStamina: 242 },
      types: ['ice', 'ground'],
      isMega: false,
    };
    const fm = { type: 'POKEMON_TYPE_ICE', power: 6, durationMs: 1000, energyDelta: 15 };
    const cm = { type: 'POKEMON_TYPE_ICE', power: 90, durationMs: 2500, damageWindowStartMs: 2000, energyDelta: -50 };
    const regular = computeComprehensiveDpsTdo({ ...base, isShadow: false }, fm, cm, 'ice');
    const shadow = computeComprehensiveDpsTdo({ ...base, isShadow: true }, fm, cm, 'ice');
    expect(shadow.dps).toBeGreaterThan(regular.dps);
    expect(shadow.edps).toBeGreaterThan(regular.edps);
  });

  it('fails fast when PokéChespin DynamaxPokemon is missing required anchors', () => {
    const badTs = `
      static UpcomingGMaxPokemon = ["EEVEE_GIGANTAMAX"];
      static DynamaxPokemon = ["WOOLOO", "SKWOVET"];
    `;
    expect(() => parsePokechespinMaxLists(badTs)).toThrow(/missing required anchor/);
  });

  it('extracts 500ms moves and parses PokeMiners fallback entries cleanly', () => {
    const fallback = parsePokeMinersFallback([
      {
        templateId: 'V0242_POKEMON_BLISSEY',
        data: {
          pokemonSettings: {
            pokemonId: 'BLISSEY',
            type: 'POKEMON_TYPE_NORMAL',
            stats: { baseAttack: 129, baseDefense: 169, baseStamina: 496 },
            quickMoves: ['POUND_FAST'],
            cinematicMoves: ['DAZZLING_GLEAM'],
          },
        },
      },
      {
        templateId: 'V0205_MOVE_POUND_FAST',
        data: {
          moveSettings: {
            movementId: 'POUND_FAST',
            pokemonType: 'POKEMON_TYPE_NORMAL',
            power: 7,
            durationMs: 500,
            energyDelta: 6,
          },
        },
      },
    ]);
    expect(fallback.pokemon).toHaveLength(1);
    expect(fallback.pokemon[0].pokedex.pokemonNum).toBe(242);
    expect(extractFastMoves500ms(fallback.moves)).toEqual(['Pound']);
  });
});

describe('live_events_snapshot.json build-time snapshot', () => {
  it('passes full schema, attribution, HTML-sanitization, and zero-image-leak validation', () => {
    const result = validateLiveEventsSnapshot(liveEventsSnapshot);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(liveEventsSnapshot.schemaVersion).toBe(LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION);
    expect(Number.isNaN(Date.parse(liveEventsSnapshot.generatedAt))).toBe(false);
    expect(liveEventsSnapshot.source).toMatch(/ScrapedDuck/i);
    expect(liveEventsSnapshot.source).toMatch(/LeekDuck\.com/i);
    expect(liveEventsSnapshot.events.length).toBeGreaterThan(0);
    expect(Array.isArray(liveEventsSnapshot.raids)).toBe(true);
    expect(Array.isArray(liveEventsSnapshot.research)).toBe(true);
    expect(Array.isArray(liveEventsSnapshot.eggs)).toBe(true);
    expect(Array.isArray(liveEventsSnapshot.rocketLineups)).toBe(true);
  });

  it('contains zero raw HTML tags, zero duplicate research rewards, and zero cdn.leekduck.com image leaks', () => {
    const serialized = JSON.stringify(liveEventsSnapshot);
    expect(serialized).not.toMatch(/cdn\.leekduck\.com/i);
    expect(serialized).not.toMatch(/"image"\s*:/);

    for (const task of liveEventsSnapshot.research) {
      expect(task.text).not.toMatch(/<\/?[a-zA-Z][^>]*>/);
      expect(task.type.length).toBeGreaterThan(0);
      const seen = new Set();
      for (const rw of task.rewards) {
        const key = rw.name.toLowerCase();
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });
});

describe('fetch_events.js pure sanitization, validation & resilience helpers', () => {
  it('exposes canonical ScrapedDuck endpoints and source metadata', () => {
    expect(SCRAPEDUCK_BASE_URL).toBe('https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data');
    expect(SCRAPEDUCK_ENDPOINTS.events).toBe(`${SCRAPEDUCK_BASE_URL}/events.min.json`);
    expect(SCRAPEDUCK_ENDPOINTS.raids).toBe(`${SCRAPEDUCK_BASE_URL}/raids.min.json`);
    expect(SCRAPEDUCK_ENDPOINTS.research).toBe(`${SCRAPEDUCK_BASE_URL}/research.min.json`);
    expect(SCRAPEDUCK_ENDPOINTS.eggs).toBe(`${SCRAPEDUCK_BASE_URL}/eggs.min.json`);
    expect(SCRAPEDUCK_ENDPOINTS.rocketLineups).toBe(`${SCRAPEDUCK_BASE_URL}/rocketLineups.min.json`);
    expect(LIVE_EVENTS_SOURCE_LABEL).toBe('ScrapedDuck / LeekDuck.com');
  });

  it('strips HTML safely in a single pass without double-unescaping or breaking math comparisons', () => {
    expect(stripHtmlSafe('<span>Catch 10 Pokémon</span>')).toBe('Catch 10 Pokémon');
    expect(stripHtmlSafe('2&times; Stardust &amp; Candy&nbsp;&mdash; Trainer&#39;s Pick&#x21;')).toBe(
      "2× Stardust & Candy — Trainer's Pick!"
    );
    expect(stripHtmlSafe('Line 1<br>Line 2<br/>Line 3<br />Line 4')).toBe('Line 1 Line 2 Line 3 Line 4');
    expect(stripHtmlSafe('<p>Check <a href="https://leekduck.com">LeekDuck</a> &amp; <strong>Bonuses</strong></p>')).toBe(
      'Check LeekDuck & Bonuses'
    );
    expect(stripHtmlSafe('&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;'
    );
    expect(stripHtmlSafe('Safe<script>alert("xss")</script> text<style>.x{}</style>')).toBe('Safe text');
    expect(stripHtmlSafe('CP < 1500 & IV > 90%')).toBe('CP < 1500 & IV > 90%');
    expect(stripHtmlSafe(null)).toBe('');
    expect(stripHtmlSafe(undefined)).toBe('');
    expect(stripHtmlSafe(42)).toBe('');
    expect(stripHtmlSafe({})).toBe('');
  });

  it('sanitizes event records preserving null dates, naive local vs UTC Z timestamps, array promocodes, and stripping images', () => {
    const nullDates = sanitizeEventRecord({
      eventID: 'raidhour20261125',
      name: 'Deoxys Raid Hour',
      eventType: 'raid-hour',
      heading: 'Raid Hour',
      link: 'https://leekduck.com/events/raidhour20261125/',
      image: 'https://cdn.leekduck.com/assets/img/events/deoxys.jpg',
      start: null,
      end: null,
      extraData: { generic: { hasSpawns: false, hasFieldResearchTasks: false } },
    });
    expect(nullDates.start).toBeNull();
    expect(nullDates.end).toBeNull();
    expect('image' in nullDates).toBe(false);

    const naiveLocal = sanitizeEventRecord({
      eventID: 'dec-cd-2026',
      name: 'December Community Day 2026',
      eventType: 'community-day',
      heading: 'Community Day',
      link: 'https://leekduck.com/events/dec-cd-2026/',
      start: '2026-12-12T14:00:00.000',
      end: '2026-12-13T17:00:00.000',
      extraData: {
        communityday: {
          spawns: [{ name: 'Grookey', image: 'https://cdn.leekduck.com/x.png' }],
          bonuses: [{ text: '2&times; <strong>XP</strong>', image: 'https://cdn.leekduck.com/b.png' }],
          bonusDisclaimers: ['*Line 1<br>Line 2&nbsp;'],
          shinies: [{ name: 'Grookey', image: 'https://cdn.leekduck.com/s.png' }],
          specialresearch: [
            {
              name: 'Step 1',
              step: 1,
              tasks: [{ text: '<span>Catch 15</span>', reward: { text: '<b>Grookey</b>', image: 'x' } }],
              rewards: [{ text: '1000 Stardust', image: 'y' }],
            },
          ],
        },
      },
    });
    expect(naiveLocal.start).toBe('2026-12-12T14:00:00.000');
    expect(naiveLocal.end).toBe('2026-12-13T17:00:00.000');
    expect(naiveLocal.extraData.communityday.bonuses).toEqual([{ text: '2× XP' }]);
    expect(naiveLocal.extraData.communityday.bonusDisclaimers).toEqual(['*Line 1 Line 2']);
    expect(naiveLocal.extraData.communityday.specialresearch[0].tasks[0]).toEqual({
      text: 'Catch 15',
      reward: { text: 'Grookey' },
    });
    expect(JSON.stringify(naiveLocal)).not.toContain('cdn.leekduck.com');

    const utcAndPromo = sanitizeEventRecord({
      eventID: 'promo-2026',
      name: 'Promo Event',
      eventType: 'research',
      heading: 'Research',
      start: '2026-12-01T21:00:00.000Z',
      end: 'not-a-date',
      extraData: {
        promocodes: ['ADIDASxPOKEMON', '  ADIDASxPOKEMON  ', ''],
        breakthrough: {
          name: 'Lapras',
          canBeShiny: true,
          image: 'https://cdn.leekduck.com/lapras.png',
          list: [{ name: 'Lapras', canBeShiny: true, image: 'https://cdn.leekduck.com/lapras.png' }],
        },
      },
    });
    expect(utcAndPromo.start).toBe('2026-12-01T21:00:00.000Z');
    expect(utcAndPromo.end).toBeNull();
    expect(utcAndPromo.extraData.promocodes).toEqual(['ADIDASxPOKEMON']);
    expect(utcAndPromo.extraData.breakthrough).toEqual({
      name: 'Lapras',
      canBeShiny: true,
      list: [{ name: 'Lapras', canBeShiny: true }],
    });

    const malformedExtra = sanitizeEventRecord({
      eventID: 'bad-extra',
      name: 'Bad Extra',
      start: '',
      end: undefined,
      extraData: ['not', 'an', 'object'],
    });
    expect(malformedExtra.start).toBeNull();
    expect(malformedExtra.end).toBeNull();
    expect(malformedExtra.extraData).toEqual({});

    expect(sanitizeEventRecord(null)).toBeNull();
    expect(sanitizeEventRecord({})).toBeNull();
    expect(sanitizeEventRecord({ eventID: '', name: 'X' })).toBeNull();
    expect(sanitizeEventRecord({ eventID: 'id', name: '<span></span>' })).toBeNull();
  });

  it('deduplicates research rewards with shiny/CP merge while preserving distinct task type scopes', () => {
    const cleaned = sanitizeResearchEntries([
      {
        text: '<span>Explore 1 km</span>',
        rewards: [
          { name: 'Staryu', image: 'https://cdn.leekduck.com/a.png', canBeShiny: false, combatPower: { min: 0, max: 0 } },
          { name: 'Elgyem', image: 'https://cdn.leekduck.com/b.png', canBeShiny: false, combatPower: { min: 554, max: 593 } },
          { name: 'Staryu', image: 'https://cdn.leekduck.com/a.png', canBeShiny: true, combatPower: { min: 459, max: 495 } },
          { name: 'Elgyem', image: 'https://cdn.leekduck.com/b.png', canBeShiny: false, combatPower: { min: 554, max: 593 } },
        ],
      },
      {
        text: '<span>Hatch an Egg</span>',
        rewards: [{ name: 'Maschiff', canBeShiny: false, combatPower: { min: 500, max: 540 } }],
      },
      {
        text: '<span>Hatch an Egg</span>',
        type: 'explore',
        rewards: [{ name: 'Chansey', canBeShiny: true, combatPower: { min: 490, max: 537 } }],
      },
    ]);

    expect(cleaned).toHaveLength(3);
    expect(cleaned[0].text).toBe('Explore 1 km');
    expect(cleaned[0].type).toBe('event');
    expect(cleaned[0].rewards).toEqual([
      { name: 'Staryu', canBeShiny: true, combatPower: { min: 459, max: 495 } },
      { name: 'Elgyem', canBeShiny: false, combatPower: { min: 554, max: 593 } },
    ]);
    expect(cleaned[1]).toMatchObject({ text: 'Hatch an Egg', type: 'event' });
    expect(cleaned[2]).toMatchObject({ text: 'Hatch an Egg', type: 'explore' });
  });

  it('sanitizes raids (-1 CP sentinel & flattened types), eggs (min===max CP), and rocket lineups (empty type)', () => {
    const raids = sanitizeRaidEntries([
      {
        name: 'Sun Crown Pikachu',
        tier: '1-Star Raids',
        canBeShiny: true,
        types: [{ name: 'Electric', image: 'https://leekduck.com/e.png' }, 'electric'],
        boostedWeather: [{ name: 'Rainy', image: 'https://leekduck.com/r.png' }],
        combatPower: { normal: { min: -1, max: 536 }, boosted: { min: 616, max: -1 } },
        image: 'https://cdn.leekduck.com/pika.png',
      },
      {
        name: 'Sun Crown Pikachu',
        tier: '1-Star Raids',
        canBeShiny: false,
        types: ['electric'],
        boostedWeather: ['rainy'],
        combatPower: { normal: { min: 493, max: 536 }, boosted: { min: 616, max: 670 } },
      },
    ]);
    expect(raids).toHaveLength(1);
    expect(raids[0]).toEqual({
      name: 'Sun Crown Pikachu',
      tier: '1-Star Raids',
      canBeShiny: true,
      types: ['electric'],
      boostedWeather: ['rainy'],
      combatPower: { normal: { min: null, max: 536 }, boosted: { min: 616, max: null } },
    });

    const eggs = sanitizeEggEntries([
      {
        name: 'Hisuian Sneasel',
        eggType: '7 km',
        isAdventureSync: false,
        isRegional: false,
        isGiftExchange: true,
        canBeShiny: true,
        rarity: 4,
        combatPower: { min: 1172, max: 1172 },
        image: 'https://cdn.leekduck.com/sneasel.png',
      },
    ]);
    expect(eggs).toEqual([
      {
        name: 'Hisuian Sneasel',
        eggType: '7 km',
        isAdventureSync: false,
        isRegional: false,
        isGiftExchange: true,
        canBeShiny: true,
        rarity: 4,
        combatPower: { min: 1172, max: 1172 },
      },
    ]);

    const rockets = sanitizeRocketLineups([
      {
        name: 'Giovanni',
        title: 'Team GO Rocket Boss',
        type: '',
        firstPokemon: [
          { name: 'Persian', types: ['Normal'], isEncounter: false, canBeShiny: false, image: 'x' },
          { name: '', types: ['normal'], isEncounter: false, canBeShiny: false },
        ],
        secondPokemon: [{ name: 'Kangaskhan', types: ['normal'], isEncounter: false, canBeShiny: false }],
        thirdPokemon: [{ name: 'Zekrom', types: ['dragon', 'electric'], isEncounter: true, canBeShiny: true }],
      },
    ]);
    expect(rockets).toHaveLength(1);
    expect(rockets[0].type).toBe('');
    expect(rockets[0].firstPokemon).toEqual([
      { name: 'Persian', types: ['normal'], isEncounter: false, canBeShiny: false },
    ]);
    expect(rockets[0].thirdPokemon[0].isEncounter).toBe(true);
  });

  it('rejects invalid snapshots in buildLiveEventsSnapshot and validateLiveEventsSnapshot', () => {
    expect(() => buildLiveEventsSnapshot({ events: 'not-array' })).toThrow(/not an array/);

    const bad = validateLiveEventsSnapshot({
      schemaVersion: 2,
      generatedAt: 'invalid',
      source: 'Unknown',
      events: [],
      raids: 'bad',
      research: [
        {
          text: '<span>Raw</span>',
          type: 'event',
          rewards: [
            { name: 'Pikachu', image: 'https://cdn.leekduck.com/p.png' },
            { name: 'pikachu' },
          ],
        },
      ],
      eggs: [],
      rocketLineups: [],
    });
    expect(bad.valid).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(6);
  });

  it('degrades companion feeds gracefully, writes atomically on success, and preserves existing file on primary failure', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pogo-events-test-'));
    const outPath = path.join(tmpDir, 'live_events_snapshot.json');

    try {
      const sampleEvents = [
        {
          eventID: 'test-cd-2026',
          name: 'Test Community Day',
          eventType: 'community-day',
          heading: 'Community Day',
          link: 'https://leekduck.com/events/test-cd-2026/',
          start: '2026-12-12T14:00:00.000',
          end: '2026-12-12T17:00:00.000',
          extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: true } },
        },
      ];

      // 1. Companion feed failure degrades gracefully while events succeeds
      const partialMockFetch = async (url) => {
        if (url === SCRAPEDUCK_ENDPOINTS.events) {
          return { ok: true, status: 200, json: async () => sampleEvents };
        }
        if (url === SCRAPEDUCK_ENDPOINTS.raids) {
          return { ok: false, status: 500, statusText: 'Internal Server Error' };
        }
        return { ok: true, status: 200, json: async () => [] };
      };

      const feeds = await fetchLiveEventsFeeds({
        fetchImpl: partialMockFetch,
        retries: 0,
        baseDelayMs: 1,
      });
      expect(feeds.events).toHaveLength(1);
      expect(feeds.raids).toEqual([]);
      expect(feeds.warnings).toHaveLength(1);
      expect(feeds.warnings[0]).toMatch(/raids/);

      // 2. Full runFetchEvents writes validated snapshot atomically
      const written = await runFetchEvents({
        outputPath: outPath,
        fetchImpl: partialMockFetch,
        retries: 0,
        baseDelayMs: 1,
        generatedAt: '2026-11-28T20:00:00.000Z',
      });
      expect(written.events).toHaveLength(1);
      const savedContent = fs.readFileSync(outPath, 'utf8');
      expect(validateLiveEventsSnapshot(JSON.parse(savedContent)).valid).toBe(true);

      // 3. Primary events.min.json failure throws and preserves existing snapshot untouched
      const failingEventsFetch = async () => ({
        ok: false,
        status: 500,
        statusText: 'Upstream Down',
      });
      await expect(
        runFetchEvents({
          outputPath: outPath,
          fetchImpl: failingEventsFetch,
          retries: 0,
          baseDelayMs: 1,
        })
      ).rejects.toThrow(/HTTP 500/);

      expect(fs.readFileSync(outPath, 'utf8')).toBe(savedContent);
      expect(fs.readdirSync(tmpDir)).toEqual(['live_events_snapshot.json']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('truncates unclosed script/style/comment blocks, handles whitespace closing tags, quoted attributes, entity-encoded tags, and C0/C1 controls', () => {
    // Unclosed blocks & HTML5 whitespace closing tags
    expect(stripHtmlSafe('Safe <script>evil()')).toBe('Safe');
    expect(stripHtmlSafe('Safe <SCRIPT>evil()')).toBe('Safe');
    expect(stripHtmlSafe('Safe <script>evil()</script > World')).toBe('Safe World');
    expect(stripHtmlSafe('Safe <style>body{color:red}')).toBe('Safe');
    expect(stripHtmlSafe('Safe <style>body{}</style \t> Tail')).toBe('Safe Tail');
    expect(stripHtmlSafe('Safe <!-- secret comment')).toBe('Safe');
    expect(stripHtmlSafe('Before <!-- hidden --> After')).toBe('Before After');

    // Quoted '>' inside HTML attributes
    expect(stripHtmlSafe('<a title="1 > 0">Click</a>')).toBe('Click');
    expect(stripHtmlSafe("<span data-x='2 > 1'>Tap</span>")).toBe('Tap');

    // Entity-encoded tags stripped in one post-decode pass WITHOUT double-unescaping
    expect(stripHtmlSafe('&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;'
    );
    expect(stripHtmlSafe('&lt;b&gt;Bold&lt;/b&gt;')).toBe('Bold');
    expect(stripHtmlSafe('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('');
    expect(stripHtmlSafe('CP &lt; 1500 &amp; IV &gt; 90%')).toBe('CP < 1500 & IV > 90%');
    expect(stripHtmlSafe('0 < x < 5 and <= 12 chars')).toBe('0 < x < 5 and <= 12 chars');

    // C0/C1 control code points rejected (no control bytes emitted), whitespace entities allowed
    expect(stripHtmlSafe('a&#1;b')).toBe('a&#1;b');
    expect(stripHtmlSafe('a&#x7F;b')).toBe('a&#x7F;b');
    expect(stripHtmlSafe('a&#x85;b')).toBe('a&#x85;b');
    expect(stripHtmlSafe('a&#x9F;b')).toBe('a&#x9F;b');
    expect(stripHtmlSafe('a&#9;b&#10;c&#13;d')).toBe('a b c d');

    // Entity-encoded title passes full build -> validate round-trip
    const snap = buildLiveEventsSnapshot({
      events: [
        { eventID: 'enc-1', name: '&lt;b&gt;Bold Event&lt;/b&gt;' },
        { eventID: 'enc-2', name: 'Safe &lt;script&gt;alert(1)&lt;/script&gt; Day' },
      ],
    });
    expect(snap.events[0].name).toBe('Bold Event');
    expect(snap.events[1].name).toBe('Safe Day');
    expect(validateLiveEventsSnapshot(snap)).toEqual({ valid: true, errors: [] });
  });

  it('processes pathological 50 KB ReDoS payloads in strictly linear O(N) time (< 200 ms)', () => {
    const payloads = [
      '<a '.repeat(17000),
      '<br    '.repeat(7200),
      '<style>'.repeat(7200),
      '<!--'.repeat(12500),
      '<script>'.repeat(6250),
      '<script a=1>'.repeat(4200),
      '<a "'.repeat(5000) + "' > '",
      '<'.repeat(10000) + '<b>' + 'b>'.repeat(10000),
    ];

    for (const payload of payloads) {
      const t0 = performance.now();
      const stripped = stripHtmlSafe(payload);
      const elapsedStrip = performance.now() - t0;
      expect(elapsedStrip).toBeLessThan(200);
      expect(typeof stripped).toBe('string');
      expect(hasHtmlTag(stripped)).toBe(false);

      const t1 = performance.now();
      const detected = hasHtmlTag(payload);
      const elapsedDetect = performance.now() - t1;
      expect(elapsedDetect).toBeLessThan(200);
      expect(typeof detected).toBe('boolean');
    }

    const hugeUnclosed = '<a '.repeat(17000);
    const t2 = performance.now();
    const res = validateLiveEventsSnapshot({
      schemaVersion: 1,
      generatedAt: '2026-11-28T20:00:00.000Z',
      source: LIVE_EVENTS_SOURCE_LABEL,
      events: [{ eventID: 'perf-1', name: hugeUnclosed, start: null, end: null, link: '' }],
      raids: [],
      research: [],
      eggs: [],
      rocketLineups: [],
    });
    const elapsedVal = performance.now() - t2;
    expect(elapsedVal).toBeLessThan(200);
    expect(res.valid).toBe(true);
  });

  it('eliminates nested and entity-smuggled HTML/comment payloads in O(N) time without double-unescaping or harming math expressions', () => {
    expect(stripHtmlSafe('&lt;&lt;b&gt;script&gt;alert(1)&lt;/&lt;b&gt;script&gt;')).toBe('');
    expect(stripHtmlSafe('&#60;&#60;b&#62;script&#62;alert(1)&#60;/&#60;b&#62;script&#62;')).toBe('');
    expect(stripHtmlSafe('<<<b>b>b>hello')).toBe('hello');
    expect(stripHtmlSafe('&lt;&lt;b&gt;b&gt;hello')).toBe('hello');
    expect(stripHtmlSafe('<!<<b>b>--secret')).toBe('');
    expect(stripHtmlSafe('&lt;!&lt;b&gt;--secret')).toBe('');

    const deepNested = '<'.repeat(10000) + '<b>' + 'b>'.repeat(10000);
    const t0 = performance.now();
    const deepStripped = stripHtmlSafe(deepNested);
    const elapsed = performance.now() - t0;
    expect(hasHtmlTag(deepStripped)).toBe(false);
    expect(elapsed).toBeLessThan(200);

    // Zero double-unescaping and preserved math comparisons
    expect(stripHtmlSafe('&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;'
    );
    expect(stripHtmlSafe('CP < 1500 & IV > 90%')).toBe('CP < 1500 & IV > 90%');
    expect(stripHtmlSafe('0 < x < 5')).toBe('0 < x < 5');
    expect(stripHtmlSafe('<= 12 chars')).toBe('<= 12 chars');
    expect(stripHtmlSafe('CP &lt; 1500 &amp; IV &gt; 90%')).toBe('CP < 1500 & IV > 90%');

    // Full build -> validate round-trip produces zero self-contradiction
    const smuggledSnap = buildLiveEventsSnapshot({
      events: [
        { eventID: 'nest-1', name: 'Safe &lt;&lt;b&gt;script&gt;alert(1)&lt;/&lt;b&gt;script&gt;' },
        { eventID: 'nest-2', name: 'Safe &#60;&#60;b&#62;script&#62;alert(1)&#60;/&#60;b&#62;script&#62;' },
        { eventID: 'nest-3', name: '<<<b>b>b>hello' },
        { eventID: 'nest-4', name: '&lt;&lt;b&gt;b&gt;hello' },
        { eventID: 'nest-5', name: 'Safe <!<<b>b>--secret' },
        { eventID: 'nest-6', name: 'Safe &lt;!&lt;b&gt;--secret' },
        { eventID: 'nest-7', name: deepNested },
      ],
    });
    expect(smuggledSnap.events.map((e) => e.name).slice(0, 6)).toEqual([
      'Safe',
      'Safe',
      'hello',
      'hello',
      'Safe',
      'Safe',
    ]);
    expect(validateLiveEventsSnapshot(smuggledSnap)).toEqual({ valid: true, errors: [] });
  });

  it('rejects impossible calendar dates and out-of-range timezone offsets while preserving valid timestamps', () => {
    // Impossible calendar dates -> null
    expect(sanitizeIsoTimestamp('2026-02-30T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-02-29T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('1900-02-29T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-04-31T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-06-31T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-09-31T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-11-31T10:00:00.000')).toBeNull();

    // Invalid timezone offsets -> null
    expect(sanitizeIsoTimestamp('2026-05-01T10:00:00+25:99')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-12T10:00:00+15:00')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-12T10:00:00-15:00')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-12T10:00:00+05:60')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-12T10:00:00+14:01')).toBeNull();

    // Valid leap year, naive local, UTC Z, and valid offsets -> preserved verbatim
    expect(sanitizeIsoTimestamp('2024-02-29T14:00:00.000')).toBe('2024-02-29T14:00:00.000');
    expect(sanitizeIsoTimestamp('2000-02-29T14:00:00.000Z')).toBe('2000-02-29T14:00:00.000Z');
    expect(sanitizeIsoTimestamp('2026-12-12T14:00:00+09:00')).toBe('2026-12-12T14:00:00+09:00');
    expect(sanitizeIsoTimestamp('2026-12-12T14:00:00+14:00')).toBe('2026-12-12T14:00:00+14:00');
    expect(sanitizeIsoTimestamp('2026-12-12T14:00:00-12:00')).toBe('2026-12-12T14:00:00-12:00');
  });

  it('sanitizes event.link strictly via URL parsing and validates recursive HTML/timestamps across all collections', () => {
    expect(sanitizeEventLink('https://leekduck.com/events/test/')).toBe('https://leekduck.com/events/test/');
    expect(sanitizeEventLink('https://cdn.leekduck.com/assets/banner.jpg')).toBe('');
    expect(sanitizeEventLink('https://example.com/?img=cdn.leekduck.com/a.png')).toBe('');
    expect(sanitizeEventLink('https://')).toBe('');
    expect(sanitizeEventLink('https://example.com\r\nEvil')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/a" onclick="alert(1)')).toBe('');
    expect(sanitizeEventLink("https://leekduck.com/a' onclick='alert(1)")).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/events/<b>test</b>/')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/?q=<script>alert(1)</script>')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/events/<!--comment-->')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/events/a b')).toBe('');
    expect(sanitizeEventLink('javascript:alert(1)')).toBe('');
    expect(sanitizeEventLink('data:text/html,<script>alert(1)</script>')).toBe('');

    // Sanitized cdn.leekduck.com and HTML/space-bearing links become '' and pass validateLiveEventsSnapshot
    const cleanedSnap = buildLiveEventsSnapshot({
      events: [
        {
          eventID: 'link-test',
          name: 'Link Test',
          link: 'https://cdn.leekduck.com/assets/banner.jpg',
          start: '2026-02-30T10:00:00.000',
          end: '2026-05-01T10:00:00+25:99',
        },
        {
          eventID: 'link-html',
          name: 'HTML Link Test',
          link: 'https://leekduck.com/events/<b>test</b>/',
        },
        {
          eventID: 'link-script',
          name: 'Script Link Test',
          link: 'https://leekduck.com/?q=<script>alert(1)</script>',
        },
        {
          eventID: 'link-comment',
          name: 'Comment Link Test',
          link: 'https://leekduck.com/events/<!--comment-->',
        },
        {
          eventID: 'link-space',
          name: 'Space Link Test',
          link: 'https://leekduck.com/events/a b',
        },
      ],
    });
    expect(cleanedSnap.events.every((e) => e.link === '')).toBe(true);
    expect(cleanedSnap.events[0].start).toBeNull();
    expect(cleanedSnap.events[0].end).toBeNull();
    expect(validateLiveEventsSnapshot(cleanedSnap)).toEqual({ valid: true, errors: [] });

    // Tampered snapshot with calendar-rollover generatedAt, case-variant Image key, HTML in nested collections, and invalid timestamps/links fails validation
    const tampered = validateLiveEventsSnapshot({
      schemaVersion: 1,
      generatedAt: '2026-02-30T10:00:00.000Z',
      source: LIVE_EVENTS_SOURCE_LABEL,
      events: [
        {
          eventID: 'tampered-1',
          name: 'OK Name',
          link: 'https://example.com\r\nInjected',
          start: '2026-02-30T10:00:00.000',
          end: '2026-12-12T10:00:00+25:99',
          Image: 'https://example.com/leaked.png',
          extraData: { spotlight: { bonus: '<b>2x Stardust</b>' } },
        },
      ],
      raids: [{ name: '<i>Mewtwo</i>', tier: '5-Star' }],
      research: [],
      eggs: [{ name: '<em>Riolu</em>', eggType: '10 km' }],
      rocketLineups: [{ name: 'Giovanni', title: '<script>x</script>' }],
    });
    expect(tampered.valid).toBe(false);
    expect(tampered.errors.some((e) => e.includes('generatedAt'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('Forbidden "image" field'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('events[0].start'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('events[0].end'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('events[0].link'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('spotlight.bonus'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('raids[0].name'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('eggs[0].name'))).toBe(true);
    expect(tampered.errors.some((e) => e.includes('rocketLineups[0].title'))).toBe(true);
  });

  it('extracts Spawns-section Pokémon across multiple wild lists without leaking Raids/Eggs or raw HTML', () => {
    const sampleHtml = `
      <article>
        <h2 id="features" class="event-section-header features">Features</h2>
        <ul class="pkmn-list-flex"><li class="pkmn-list-item"><div class="pkmn-name">Espeon</div></li></ul>
        <h2 id="spawns" class="event-section-header spawns">Spawns <img src="https://cdn.leekduck.com/wild.png" /></h2>
        <p>Wild spawns:</p>
        <ul class="pkmn-list-flex">
          <li class="pkmn-list-item">
            <div class="pkmn-list-img"><img src="https://cdn.leekduck.com/035.png" /><span class="pokemon-cutout-shiny" aria-label="Can be Shiny"></span></div>
            <div class="pkmn-name">Clefairy</div>
          </li>
          <li class="pkmn-list-item">
            <div class="pkmn-list-img"><img src="https://cdn.leekduck.com/083.png" /></div>
            <div class="pkmn-name">Farfetch&#39;d &amp; <b>Flab&eacute;b&eacute;</b></div>
          </li>
        </ul>
        <h3 id="later-rotation">Later rotation</h3>
        <ul class="pkmn-list-flex">
          <li class="pkmn-list-item">
            <div class="pkmn-list-img"><img class="shiny-icon" src="https://cdn.leekduck.com/shiny.png" /></div>
            <div class="pkmn-name">Rockruff</div>
          </li>
          <li class="pkmn-list-item">
            <div class="pkmn-name">clefairy</div>
          </li>
        </ul>
        <h2 id="raids" class="event-section-header raids">Raids</h2>
        <ul class="pkmn-list-flex"><li class="pkmn-list-item"><div class="pkmn-name">Darkrai</div></li></ul>
      </article>
    `;

    const spawns = extractSpawnsFromEventHtml(sampleHtml);
    expect(spawns).toEqual([
      { name: 'Clefairy', canBeShiny: true },
      { name: "Farfetch'd & Flabébé", canBeShiny: false },
      { name: 'Rockruff', canBeShiny: true },
    ]);
    // Must not leak Features ("Espeon") or Raids ("Darkrai") or any cdn.leekduck.com URLs
    expect(spawns.some((s) => s.name === 'Espeon' || s.name === 'Darkrai')).toBe(false);
    expect(JSON.stringify(spawns)).not.toContain('cdn.leekduck.com');
  });

  it('enrichEventsWithLeekDuckSpawns enriches hasSpawns generic events, guards hosts, and degrades gracefully on errors', async () => {
    const requestedUrls = [];
    const mockFetch = async (url) => {
      requestedUrls.push(url);
      if (url === 'https://leekduck.com/events/ok-event/') {
        return {
          ok: true,
          status: 200,
          text: async () =>
            '<h2 id="spawns" class="event-section-header spawns">Spawns</h2>' +
            '<ul class="pkmn-list-flex"><li class="pkmn-list-item">' +
            '<span class="pokemon-cutout-shiny"></span><div class="pkmn-name">Staryu</div></li></ul>' +
            '<h2 id="raids" class="event-section-header raids">Raids</h2>',
        };
      }
      return { ok: false, status: 503, statusText: 'Service Unavailable' };
    };

    const rawEvents = [
      {
        eventID: 'ok-event',
        name: 'OK Generic Event',
        eventType: 'event',
        link: 'https://leekduck.com/events/ok-event/',
        extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: false } },
      },
      {
        eventID: 'failing-event',
        name: 'Failing Generic Event',
        eventType: 'event',
        link: 'https://leekduck.com/events/failing-event/',
        extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: false } },
      },
      {
        eventID: 'untrusted-host',
        name: 'Untrusted Host Event',
        eventType: 'event',
        link: 'https://evil.example.com/events/ssrf/',
        extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: false } },
      },
      {
        eventID: 'spotlight-skip',
        name: 'Wimpod Spotlight Hour',
        eventType: 'pokemon-spotlight-hour',
        link: 'https://leekduck.com/events/wimpod-spotlight/',
        extraData: {
          generic: { hasSpawns: true, hasFieldResearchTasks: false },
          spotlight: { name: 'Wimpod', canBeShiny: true, bonus: '2x Candy', list: [] },
        },
      },
    ];

    const result = await enrichEventsWithLeekDuckSpawns(rawEvents, {
      fetchImpl: mockFetch,
      retries: 0,
      baseDelayMs: 1,
    });

    expect(requestedUrls).toEqual([
      'https://leekduck.com/events/ok-event/',
      'https://leekduck.com/events/failing-event/',
    ]);
    expect(result.enrichedCount).toBe(1);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/failing-event/);
    expect(result.events[0].extraData.generic.spawns).toEqual([
      { name: 'Staryu', canBeShiny: true },
    ]);

    const snap = buildLiveEventsSnapshot({ events: result.events });
    expect(validateLiveEventsSnapshot(snap)).toEqual({ valid: true, errors: [] });
    expect(snap.events[0].extraData.generic.spawns).toEqual([{ name: 'Staryu', canBeShiny: true }]);
  });

  it('committed live_events_snapshot.json populates generic.spawns for active/upcoming generic wild-spawn events', () => {
    const twilight = liveEventsSnapshot.events.find((e) => e.eventID === 'twilight-wishes-2026');
    expect(twilight?.extraData?.generic?.spawns?.map((s) => s.name)).toEqual(
      expect.arrayContaining(['Clefairy', 'Jigglypuff', 'Staryu', 'Chimecho', 'Munna', 'Elgyem', 'Rockruff'])
    );

    const tropical = liveEventsSnapshot.events.find((e) => e.eventID === 'tropical-paradise-2026');
    expect(tropical?.extraData?.generic?.spawns?.map((s) => s.name)).toEqual(
      expect.arrayContaining([
        'Slowpoke',
        'Shellder',
        'Wingull',
        'Slakoth',
        'Snorlax',
        'Hoppip',
        'Lotad',
        'Shroomish',
        'Alolan Exeggutor',
      ])
    );

    const champions = liveEventsSnapshot.events.find(
      (e) => e.eventID === 'pokemon-champions-celebration-event-2026'
    );
    expect(champions?.extraData?.generic?.spawns?.map((s) => s.name)).toEqual(
      expect.arrayContaining(['Charmander', 'Starly', 'Grookey', 'Absol', 'Gible'])
    );
  });
});

