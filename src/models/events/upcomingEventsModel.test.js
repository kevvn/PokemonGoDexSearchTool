import { afterEach, describe, expect, test } from 'vitest';
import bundledLiveEventsSnapshot from '../../data/live_events_snapshot.json';
import bundledMetaSnapshot from '../../data/meta_snapshot.json';
import {
  BUNDLED_UPCOMING_EVENTS_CACHE,
  SCRAPEDUCK_ENDPOINTS,
  UPCOMING_EVENTS_SCHEMA_VERSION,
  UPCOMING_EVENTS_STORAGE_KEY,
  commitSyncedUpcomingEvents,
  enrichEventWithMeta,
  extractSpeciesFromTitle,
  filterUpcomingEventsWindow,
  getActiveUpcomingEventsCache,
  hasHtmlTag,
  hydrateStoredUpcomingEvents,
  isValidUpcomingEventsCache,
  normalizeUpcomingEventsPayload,
  parseEventTimestamp,
  resetUpcomingEventsToBundled,
  resolveEventSpeciesName,
  sanitizeEventLink,
  sanitizeIsoTimestamp,
  stripHtmlSafe,
  upcomingEventsStore,
} from './upcomingEventsModel';

describe('upcomingEventsModel — hardened sanitizers (mirrored from fetch_events.js)', () => {
  test('stripHtmlSafe strips XSS, nested/spliced tags, entity-smuggled tags, and preserves math', () => {
    expect(stripHtmlSafe('<span class="hl">Explore 1 km</span>')).toBe('Explore 1 km');
    expect(stripHtmlSafe('<script>alert(1)</script>2&times; Stardust')).toBe('2× Stardust');
    expect(stripHtmlSafe('<script>unclosed payload')).toBe('');
    expect(stripHtmlSafe('<style>body{display:none}</style >Safe Text')).toBe('Safe Text');
    expect(stripHtmlSafe('<!-- hidden comment -->Visible')).toBe('Visible');
    expect(stripHtmlSafe('<!-- unclosed comment')).toBe('');
    expect(stripHtmlSafe('<a title="1 > 0">Click</a>')).toBe('Click');

    // Single-pass entity decoding: no double-unescaping, entity-smuggled tags stripped
    expect(stripHtmlSafe('&lt;b&gt;Bold&lt;/b&gt;')).toBe('Bold');
    expect(stripHtmlSafe('&lt;script&gt;alert(1)&lt;/script&gt;Safe')).toBe('Safe');
    expect(stripHtmlSafe('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');

    // Nested tag splicing protection: <<script>x</script>script>alert(1)<</script>/script>
    const spliced = stripHtmlSafe('<scr<b>ipt>alert(1)</scr</b>ipt>');
    expect(hasHtmlTag(spliced)).toBe(false);

    // Reject C0/C1 control entities while preserving valid PoGO math comparisons
    expect(stripHtmlSafe('CP &lt; 1500 &amp; IV &gt; 90%')).toBe('CP < 1500 & IV > 90%');
    expect(stripHtmlSafe('0 < x < 5 and <= 12 chars')).toBe('0 < x < 5 and <= 12 chars');
    const ctrlResult = stripHtmlSafe('Null&#0;Ctrl&#1;Test');
    expect(ctrlResult).toContain('Test');
    expect(Array.from(ctrlResult).some((ch) => ch.charCodeAt(0) < 0x20)).toBe(false);
  });

  test('stripHtmlSafe handles 50KB pathological unclosed tags in linear O(N) time', () => {
    // Warm up JIT before measuring so parallel CI/ESLint CPU contention cannot flake
    stripHtmlSafe('<a '.repeat(200));

    const pathological = '<a '.repeat(17000);
    const t0 = performance.now();
    const out = stripHtmlSafe(pathological);
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(1000);
    expect(hasHtmlTag(out)).toBe(false);
  });

  test('sanitizeIsoTimestamp enforces calendar round-trip and ±14:00 offset bounds', () => {
    expect(sanitizeIsoTimestamp('2026-12-12T14:00:00.000')).toBe('2026-12-12T14:00:00.000');
    expect(sanitizeIsoTimestamp('2026-12-01T21:00:00.000Z')).toBe('2026-12-01T21:00:00.000Z');
    expect(sanitizeIsoTimestamp('2024-02-29T10:00:00Z')).toBe('2024-02-29T10:00:00Z');
    expect(sanitizeIsoTimestamp('2000-02-29T00:00:00+14:00')).toBe('2000-02-29T00:00:00+14:00');
    expect(sanitizeIsoTimestamp('2026-12-01T00:00:00-12:00')).toBe('2026-12-01T00:00:00-12:00');

    // Impossible calendar dates & out-of-range offsets rejected
    expect(sanitizeIsoTimestamp('2026-02-29T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-02-30T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('1900-02-29T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-04-31T10:00:00.000')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-01T25:00:00Z')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-01T10:00:00+15:00')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-01T10:00:00+14:01')).toBeNull();
    expect(sanitizeIsoTimestamp('2026-12-01T10:00:00+05:60')).toBeNull();
    expect(sanitizeIsoTimestamp(null)).toBeNull();
  });

  test('sanitizeEventLink blocks unsafe characters, non-http(s) protocols, and cdn.leekduck.com', () => {
    expect(sanitizeEventLink('https://leekduck.com/events/december-communityday2026/')).toBe(
      'https://leekduck.com/events/december-communityday2026/'
    );
    expect(sanitizeEventLink('https://cdn.leekduck.com/assets/img/foo.png')).toBe('');
    expect(sanitizeEventLink('javascript:alert(1)')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/events/foo bar')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/events/foo<script>')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/events/foo"bar')).toBe('');
    expect(sanitizeEventLink('https://leekduck.com/events/\r\nX-Injected')).toBe('');
    expect(sanitizeEventLink('https://')).toBe('');
  });
});

describe('upcomingEventsModel — timestamps & 14-day window partitioning', () => {
  test('parseEventTimestamp distinguishes naive local ISO from UTC Z without date shift', () => {
    const naive = parseEventTimestamp('2026-12-12T14:00:00.000');
    expect(naive.isUtc).toBe(false);
    expect(naive.dateKey).toBe('2026-12-12');
    expect(naive.date).toBeInstanceOf(Date);
    expect(naive.date.getHours()).toBe(14);

    const utc = parseEventTimestamp('2026-12-01T21:00:00.000Z');
    expect(utc.isUtc).toBe(true);
    expect(utc.date).toBeInstanceOf(Date);
    expect(utc.date.toISOString()).toBe('2026-12-01T21:00:00.000Z');

    const bad = parseEventTimestamp('2026-02-30T10:00:00.000');
    expect(bad).toEqual({ date: null, isUtc: false, dateKey: null });
    // Invalid ISO-8601 date-only with timezone suffix must be rejected
    expect(parseEventTimestamp('2026-12-01Z')).toEqual({ date: null, isUtc: false, dateKey: null });
    expect(parseEventTimestamp('2026-12-01+02:00')).toEqual({
      date: null,
      isUtc: false,
      dateKey: null,
    });
    expect(parseEventTimestamp(null)).toEqual({ date: null, isUtc: false, dateKey: null });
  });

  test('filterUpcomingEventsWindow partitions into mutually exclusive buckets and sorts accurately', () => {
    const samplePayload = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'past-event',
          name: 'Past Event',
          eventType: 'event',
          start: '2026-11-01T10:00:00.000',
          end: '2026-11-05T20:00:00.000',
        },
        {
          eventID: 'active-later-end',
          name: 'Active Later End',
          eventType: 'event',
          start: '2026-11-27T10:00:00.000',
          end: '2026-12-03T20:00:00.000',
        },
        {
          eventID: 'active-sooner-end',
          name: 'Active Sooner End',
          eventType: 'raid-battles',
          start: '2026-11-26T10:00:00.000',
          end: '2026-11-29T10:00:00.000',
        },
        {
          eventID: 'upcoming-day-10',
          name: 'Upcoming Day 10',
          eventType: 'community-day',
          start: '2026-12-08T14:00:00.000',
          end: '2026-12-08T17:00:00.000',
        },
        {
          eventID: 'upcoming-day-2',
          name: 'Upcoming Day 2',
          eventType: 'pokemon-spotlight-hour',
          start: '2026-11-30T18:00:00.000',
          end: '2026-11-30T19:00:00.000',
        },
        {
          eventID: 'too-far-future',
          name: 'Too Far Future',
          eventType: 'event',
          start: '2026-12-20T10:00:00.000',
          end: '2026-12-22T20:00:00.000',
        },
        {
          eventID: 'season-active',
          name: 'Winter Season',
          eventType: 'season',
          start: '2026-11-01T10:00:00.000',
          end: '2027-02-01T10:00:00.000',
        },
        {
          eventID: 'tba-event',
          name: 'TBA Raid Hour',
          eventType: 'raid-hour',
          start: null,
          end: null,
        },
      ],
    });

    const refNow = new Date(2026, 10, 28, 12, 0, 0, 0); // 2026-11-28 12:00 local
    const result = filterUpcomingEventsWindow(samplePayload.events, {
      referenceDate: '2026-11-28',
      now: refNow,
      windowDays: 14,
    });

    expect(result.windowStart).toBe('2026-11-28');
    expect(result.windowEnd).toBe('2026-12-12');

    // activeNow sorted by endDate asc
    expect(result.activeNow.map((e) => e.id)).toEqual(['active-sooner-end', 'active-later-end']);
    expect(result.activeNow[0].status).toBe('active');
    expect(result.activeNow[0].countdownLabel).toMatch(/^Ends in /);

    // upcoming14d sorted by startDate asc
    expect(result.upcoming14d.map((e) => e.id)).toEqual(['upcoming-day-2', 'upcoming-day-10']);
    expect(result.upcoming14d[0].status).toBe('upcoming');
    expect(result.upcoming14d[0].countdownLabel).toMatch(/^Starts in /);

    // seasonLong & unscheduled isolated
    expect(result.seasonLong.map((e) => e.id)).toEqual(['season-active']);
    expect(result.unscheduled.map((e) => e.id)).toEqual(['tba-event']);
    expect(result.unscheduled[0].status).toBe('unscheduled');
    expect(result.unscheduled[0].countdownLabel).toBe('Schedule TBA');
  });

  test('filterUpcomingEventsWindow routes inverted schedules to unscheduled, excludes same-day ended events, and handles DST spring-forward', () => {
    const payload = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'inverted-schedule',
          name: 'Broken Inverted Event',
          eventType: 'event',
          start: '2026-12-05T10:00:00.000',
          end: '2026-12-01T10:00:00.000',
        },
        {
          eventID: 'ended-earlier-today',
          name: 'Morning Event',
          eventType: 'event',
          start: '2026-11-28T08:00:00.000',
          end: '2026-11-28T11:00:00.000',
        },
      ],
    });

    const refNow = new Date(2026, 10, 28, 12, 0, 0, 0);
    const res = filterUpcomingEventsWindow(payload.events, {
      referenceDate: '2026-11-28',
      now: refNow,
      windowDays: 14,
    });

    expect(res.activeNow).toEqual([]);
    expect(res.upcoming14d).toEqual([]);
    expect(res.unscheduled.map((e) => e.id)).toEqual(['inverted-schedule']);
    expect(res.unscheduled[0].status).toBe('unscheduled');
    expect(res.unscheduled[0].countdownLabel).toBe('Schedule TBA');

    // DST spring-forward boundary (2026-03-01 + 14d = 2026-03-15)
    const dstPayload = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'dst-day-14',
          name: 'Day 14 Late',
          eventType: 'event',
          start: '2026-03-15T23:59:00.000',
          end: '2026-03-16T01:00:00.000',
        },
        {
          eventID: 'dst-day-15',
          name: 'Day 15 Outside',
          eventType: 'event',
          start: '2026-03-16T00:00:00.000',
          end: '2026-03-16T10:00:00.000',
        },
      ],
    });
    const dstWin = filterUpcomingEventsWindow(dstPayload.events, {
      referenceDate: '2026-03-01',
      now: new Date(2026, 2, 1, 12, 0, 0, 0),
      windowDays: 14,
    });
    expect(dstWin.windowStart).toBe('2026-03-01');
    expect(dstWin.windowEnd).toBe('2026-03-15');
    expect(dstWin.upcoming14d.map((e) => e.id)).toEqual(['dst-day-14']);
  });
});

describe('upcomingEventsModel — 6-step species resolution & title extraction', () => {
  test('resolves Mega, Super Mega, Shadow, Dynamax, Gigantamax, regional, costume, parenthetical, gender, Porygon2, and Spinda 4', () => {
    const superMega = resolveEventSpeciesName('Super Mega Clefable');
    expect(superMega.dexId).toBe(36);
    expect(superMega.isSuperMega).toBe(true);
    expect(superMega.variantTags).toContain('Super Mega');

    const porygon2 = resolveEventSpeciesName('Porygon2 wearing a scarf');
    expect(porygon2.dexId).toBe(233);
    expect(porygon2.costumeLabel).toBe('scarf');

    const spinda4 = resolveEventSpeciesName('Spinda 4');
    expect(spinda4.dexId).toBe(327);

    const nidoF = resolveEventSpeciesName('Nidoran♀');
    const nidoM = resolveEventSpeciesName('Nidoran♂');
    expect(nidoF.dexId).toBe(29);
    expect(nidoM.dexId).toBe(32);

    const flabebe = resolveEventSpeciesName('Flabébé');
    expect(flabebe.dexId).toBe(669);

    const tornadus = resolveEventSpeciesName('Tornadus (Incarnate)');
    expect(tornadus.dexId).toBe(641);
    expect(tornadus.formLabel).toBe('Incarnate');

    const sandshrew = resolveEventSpeciesName('Dynamax Alolan Sandshrew');
    expect(sandshrew.dexId).toBe(27);
    expect(sandshrew.isDynamax).toBe(true);
    expect(sandshrew.regionalForm).toBe('alola');
    expect(sandshrew.variantTags).toContain('Dynamax');
    expect(sandshrew.variantTags).toContain('Alolan');

    const meganium = resolveEventSpeciesName('Meganium');
    expect(meganium.dexId).toBe(154);
    expect(meganium.isMega).toBe(false);

    const sunPikachu = resolveEventSpeciesName('Sun Crown Pikachu');
    expect(sunPikachu.dexId).toBe(25);
    expect(sunPikachu.costumeLabel).toBe('Sun Crown');

    // Parenthetical Nidoran gender & Rider Calyrex forms
    const nidoParenF = resolveEventSpeciesName('Nidoran (Female)');
    const nidoParenM = resolveEventSpeciesName('Nidoran (Male)');
    expect(nidoParenF.dexId).toBe(29);
    expect(nidoParenF.canonicalName).toBe('Nidoran♀');
    expect(nidoParenM.dexId).toBe(32);
    expect(nidoParenM.canonicalName).toBe('Nidoran♂');

    const shadowRider = resolveEventSpeciesName('Shadow Rider Calyrex');
    expect(shadowRider.dexId).toBe(898);
    expect(shadowRider.canonicalName).toBe('Calyrex');
    expect(shadowRider.isShadow).toBe(false);
    expect(shadowRider.formLabel).toBe('Shadow Rider');
    expect(shadowRider.variantTags).not.toContain('Shadow');

    const iceRider = resolveEventSpeciesName('Ice Rider Calyrex');
    expect(iceRider.dexId).toBe(898);
    expect(iceRider.canonicalName).toBe('Calyrex');
    expect(iceRider.isShadow).toBe(false);
    expect(iceRider.formLabel).toBe('Ice Rider');
  });

  test('extractSpeciesFromTitle preserves order, handles post-species Super Mega, and avoids false positives', () => {
    const clef = extractSpeciesFromTitle('Clefable Super Mega Raid Day');
    expect(clef.map((h) => h.dexId)).toEqual([36]);
    expect(clef[0].isSuperMega).toBe(true);
    expect(clef[0].variantTags).toContain('Super Mega');

    const trio = extractSpeciesFromTitle(
      'Tornadus (Therian Forme), Thundurus (Therian Forme), and Landorus (Therian Forme) Raid Hour'
    );
    expect(trio.map((h) => h.dexId)).toEqual([641, 642, 645]);

    const deoxys = extractSpeciesFromTitle(
      'Deoxys (Normal, Defense, Attack, and Speed Formes) Raid Hour'
    );
    expect(deoxys.map((h) => h.dexId)).toEqual([386]);

    // Short non-Pokemon words like Max, Day, Pass, Go must never match
    expect(extractSpeciesFromTitle('Max Battle Day: Go Pass Event')).toEqual([]);

    // Whitelisted 3-letter species Mew & Muk still resolve cleanly
    expect(extractSpeciesFromTitle('Shiny Mew Masterwork Research').map((h) => h.dexId)).toEqual([
      151,
    ]);
  });

  test('handles Shadow Raid title propagation, multi-species Spotlight, and GBL Mega Edition exclusion', () => {
    const normalized = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'shadow-tornadus',
          name: 'Shadow Tornadus (Incarnate Forme) in Shadow Raids',
          eventType: 'raid-battles',
          start: '2026-12-01T10:00:00.000',
          end: '2026-12-07T20:00:00.000',
          extraData: {
            raidbattles: {
              bosses: [{ name: 'Tornadus (Incarnate)', canBeShiny: true }],
              shinies: [],
            },
          },
        },
        {
          eventID: 'plusle-minun-spot',
          name: 'Plusle and Minun Spotlight Hour',
          eventType: 'pokemon-spotlight-hour',
          start: '2026-12-08T18:00:00.000',
          end: '2026-12-08T19:00:00.000',
          extraData: {
            spotlight: {
              name: 'Plusle',
              canBeShiny: true,
              bonus: '2× Transfer Candy',
              list: [
                { name: 'Plusle', canBeShiny: true },
                { name: 'Minun', canBeShiny: true },
              ],
            },
          },
        },
        {
          eventID: 'gbl-mega-edition',
          name: 'Great League: Mega Edition',
          eventType: 'go-battle-league',
          start: '2026-12-01T21:00:00.000Z',
          end: '2026-12-08T21:00:00.000Z',
        },
      ],
    });

    const shadowEv = normalized.events.find((e) => e.id === 'shadow-tornadus');
    expect(shadowEv.featuredPokemon[0].dexId).toBe(641);
    expect(shadowEv.featuredPokemon[0].variantTags).toContain('Shadow');

    const spotEv = normalized.events.find((e) => e.id === 'plusle-minun-spot');
    expect(spotEv.dexIds).toEqual([311, 312]);
    expect(spotEv.bonuses[0].text).toBe('2× Transfer Candy');

    const gblEv = normalized.events.find((e) => e.id === 'gbl-mega-edition');
    expect(gblEv.featuredPokemon).toEqual([]);
    expect(gblEv.dexIds).toEqual([]);

    // Shadow Rider Calyrex raid title must NOT propagate Shadow Raid variant tag,
    // and pluralized bonus phrases must classify into their canonical categories
    const riderAndBonusNorm = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'shadow-rider-raid',
          name: 'Shadow Rider Calyrex in 5-Star Raids',
          eventType: 'raid-battles',
          start: '2026-12-01T10:00:00.000',
          end: '2026-12-07T20:00:00.000',
          extraData: {
            raidbattles: {
              bosses: [{ name: 'Shadow Rider Calyrex', canBeShiny: false }],
              shinies: [],
            },
            bonuses: [
              { text: '2× Max Particles from Power Spots' },
              { text: '2 Special Trades per day' },
              { text: 'Bonus PokéStop Showcases' },
            ],
          },
        },
      ],
    });
    const riderEv = riderAndBonusNorm.events[0];
    expect(riderEv.featuredPokemon[0].dexId).toBe(898);
    expect(riderEv.featuredPokemon[0].variantTags).not.toContain('Shadow');
    expect(riderEv.featuredPokemon[0].variantTags).toContain('Shadow Rider');
    expect(riderEv.bonuses.map((b) => b.category)).toEqual(['max', 'trade', 'exploration']);

    // Shadow Rider Calyrex Raid Hour companion raid matching (Cases A–D):
    const shadowRiderRaidHourEvent = {
      eventID: 'shadow-rider-raid-hour',
      name: 'Shadow Rider Calyrex Raid Hour',
      eventType: 'raid-hour',
      heading: 'Raid Hour',
      start: '2026-12-02T18:00:00.000',
      end: '2026-12-02T19:00:00.000',
      extraData: {
        raidbattles: {
          bosses: [{ name: 'Shadow Rider Calyrex', canBeShiny: false }],
          shinies: [],
        },
      },
    };
    const calyrexCp = {
      normal: { min: 2000, max: 2100 },
      boosted: { min: 2500, max: 2600 },
    };

    // Case A: [Calyrex (Tier 5), Shadow Calyrex (Tier 5 Shadow)] -> ONLY Calyrex (Tier 5)
    const riderCaseA = normalizeUpcomingEventsPayload({
      events: [shadowRiderRaidHourEvent],
      raids: [
        {
          name: 'Calyrex',
          tier: 'Tier 5',
          canBeShiny: false,
          types: ['psychic', 'ghost'],
          boostedWeather: ['windy', 'fog'],
          combatPower: calyrexCp,
        },
        {
          name: 'Shadow Calyrex',
          tier: 'Tier 5 Shadow',
          canBeShiny: false,
          types: ['psychic', 'ghost'],
          boostedWeather: ['windy', 'fog'],
          combatPower: calyrexCp,
        },
      ],
    }).events[0];
    expect(riderCaseA.raidDetails).toHaveLength(1);
    expect(riderCaseA.raidDetails[0].name).toBe('Calyrex');
    expect(riderCaseA.raidDetails[0].tier).toBe('Tier 5');

    // Case B: [Shadow Rider Calyrex (5-Star Raids), Shadow Calyrex (Tier 5 Shadow)] -> ONLY Shadow Rider Calyrex (5-Star Raids)
    const riderCaseB = normalizeUpcomingEventsPayload({
      events: [shadowRiderRaidHourEvent],
      raids: [
        {
          name: 'Shadow Rider Calyrex',
          tier: '5-Star Raids',
          canBeShiny: false,
          types: ['psychic', 'ghost'],
          boostedWeather: ['windy', 'fog'],
          combatPower: calyrexCp,
        },
        {
          name: 'Shadow Calyrex',
          tier: 'Tier 5 Shadow',
          canBeShiny: false,
          types: ['psychic', 'ghost'],
          boostedWeather: ['windy', 'fog'],
          combatPower: calyrexCp,
        },
      ],
    }).events[0];
    expect(riderCaseB.raidDetails).toHaveLength(1);
    expect(riderCaseB.raidDetails[0].name).toBe('Shadow Rider Calyrex');
    expect(riderCaseB.raidDetails[0].tier).toBe('5-Star Raids');

    // Case C: [Shadow Rider Calyrex (5-Star Raids), Ice Rider Calyrex (5-Star Raids)] -> includes Shadow Rider Calyrex (NOT dropped!)
    const riderCaseC = normalizeUpcomingEventsPayload({
      events: [shadowRiderRaidHourEvent],
      raids: [
        {
          name: 'Shadow Rider Calyrex',
          tier: '5-Star Raids',
          canBeShiny: false,
          types: ['psychic', 'ghost'],
          boostedWeather: ['windy', 'fog'],
          combatPower: calyrexCp,
        },
        {
          name: 'Ice Rider Calyrex',
          tier: '5-Star Raids',
          canBeShiny: false,
          types: ['psychic', 'ice'],
          boostedWeather: ['windy', 'snow'],
          combatPower: calyrexCp,
        },
      ],
    }).events[0];
    expect(riderCaseC.raidDetails.map((r) => r.name)).toContain('Shadow Rider Calyrex');
    expect(riderCaseC.raidDetails).toHaveLength(2);

    // Case D: Shadow Calyrex in Shadow Raids with [Shadow Rider Calyrex (5-Star Raids), Shadow Calyrex (5-Star Raids)] -> ONLY Shadow Calyrex (5-Star Raids)
    const shadowCalyrexCaseD = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'shadow-calyrex-raids',
          name: 'Shadow Calyrex in Shadow Raids',
          eventType: 'raid-battles',
          heading: 'Raid Battles',
          start: '2026-12-05T10:00:00.000',
          end: '2026-12-06T20:00:00.000',
          extraData: {
            raidbattles: {
              bosses: [{ name: 'Shadow Calyrex', canBeShiny: false }],
              shinies: [],
            },
          },
        },
      ],
      raids: [
        {
          name: 'Shadow Rider Calyrex',
          tier: '5-Star Raids',
          canBeShiny: false,
          types: ['psychic', 'ghost'],
          boostedWeather: ['windy', 'fog'],
          combatPower: calyrexCp,
        },
        {
          name: 'Shadow Calyrex',
          tier: '5-Star Raids',
          canBeShiny: false,
          types: ['psychic', 'ghost'],
          boostedWeather: ['windy', 'fog'],
          combatPower: calyrexCp,
        },
      ],
    }).events[0];
    expect(shadowCalyrexCaseD.raidDetails).toHaveLength(1);
    expect(shadowCalyrexCaseD.raidDetails[0].name).toBe('Shadow Calyrex');
    expect(shadowCalyrexCaseD.raidDetails[0].tier).toBe('5-Star Raids');
  });
});

describe('upcomingEventsModel — companion feeds, live meta enrichment & store persistence', () => {
  afterEach(() => {
    resetUpcomingEventsToBundled();
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  test('normalizes dual-shape live ScrapedDuck companion feeds and enriches active events', () => {
    const normalized = normalizeUpcomingEventsPayload(
      {
        events: [
          {
            eventID: 'live-raid',
            name: 'Pikachu Raid Battles',
            eventType: 'raid-battles',
            start: '2026-12-01T10:00:00.000',
            end: '2026-12-10T20:00:00.000',
            extraData: {
              generic: { hasFieldResearchTasks: true },
              raidbattles: {
                bosses: [{ name: 'Sun Crown Pikachu', canBeShiny: true }],
              },
            },
          },
          {
            eventID: 'live-rocket',
            name: 'Team GO Rocket Takeover',
            eventType: 'team-go-rocket',
            start: '2026-12-01T10:00:00.000',
            end: '2026-12-10T20:00:00.000',
          },
        ],
        raids: [
          {
            name: 'Sun Crown Pikachu',
            tier: '1-Star Raids',
            canBeShiny: true,
            image: 'https://cdn.leekduck.com/assets/img/pikachu.png',
            types: [{ name: 'Electric', image: 'https://cdn.leekduck.com/electric.png' }],
            boostedWeather: [{ name: 'Rainy', image: 'https://cdn.leekduck.com/rainy.png' }],
            combatPower: {
              normal: { min: 493, max: 536 },
              boosted: { min: -1, max: 670 },
            },
          },
        ],
        research: [
          {
            text: '<span>Win 1 raid</span>',
            type: 'event',
            rewards: [{ name: 'Pikachu', canBeShiny: true, combatPower: { min: 400, max: 450 } }],
          },
        ],
        eggs: [],
        rocketLineups: [
          {
            name: 'Giovanni',
            title: 'Team GO Rocket Boss',
            type: '',
            firstPokemon: [
              {
                name: 'Persian',
                types: [{ name: 'Normal', image: 'https://cdn.leekduck.com/normal.png' }],
                isEncounter: false,
                canBeShiny: false,
              },
            ],
            secondPokemon: [],
            thirdPokemon: [],
          },
        ],
      },
      { syncedAt: '2026-12-05T12:00:00.000Z', isLiveSynced: true }
    );

    expect(normalized.isLiveSynced).toBe(true);
    expect(normalized.companionFeeds.raids[0].types).toEqual(['electric']);
    expect(normalized.companionFeeds.raids[0].boostedWeather).toEqual(['rainy']);
    expect(normalized.companionFeeds.raids[0].combatPower.boosted.min).toBeNull();
    expect(JSON.stringify(normalized)).not.toContain('cdn.leekduck.com');

    const raidEv = normalized.events.find((e) => e.id === 'live-raid');
    expect(raidEv.raidDetails.length).toBe(1);
    expect(raidEv.eventResearchTasks.length).toBe(1);
    expect(raidEv.eventResearchTasks[0].text).toBe('Win 1 raid');

    const rocketEv = normalized.events.find((e) => e.id === 'live-rocket');
    expect(rocketEv.rocketLineups.length).toBe(1);
    expect(rocketEv.rocketLineups[0].firstPokemon[0].types).toEqual(['normal']);
  });

  test('enrichEventWithMeta attaches live GL/UL/ML/PvE/Max badges without mutating input', () => {
    const basePayload = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'snorlax-max',
          name: 'Gigantamax Snorlax Max Battle Day',
          eventType: 'max-battles',
          start: '2026-12-05T14:00:00.000',
          end: '2026-12-05T17:00:00.000',
        },
      ],
    });
    const baseEvent = basePayload.events[0];
    expect(baseEvent.metaSummary.highlightBadges).toEqual([]);

    const enriched = enrichEventWithMeta(baseEvent, bundledMetaSnapshot);
    expect(enriched).not.toBe(baseEvent);
    expect(baseEvent.metaSummary.highlightBadges).toEqual([]);
    expect(enriched.metaSummary.hasMaxMeta).toBe(true);
    expect(enriched.metaSummary.highlightBadges).toContain('Max Heal');
    expect(enriched.featuredPokemon[0].metaBadges).toContain('Max Heal');
  });

  test('upcomingEventsStore persists valid payloads and falls back safely on corrupted localStorage', () => {
    expect(Object.isFrozen(BUNDLED_UPCOMING_EVENTS_CACHE)).toBe(true);
    expect(upcomingEventsStore.getSnapshot()).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);
    expect(upcomingEventsStore.getServerSnapshot()).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);
    expect(SCRAPEDUCK_ENDPOINTS.events).toContain('raw.githubusercontent.com/bigfoott/ScrapedDuck');

    const bundledMs = Date.parse(BUNDLED_UPCOMING_EVENTS_CACHE.syncedAt);
    const fresherSyncedAt = new Date(
      (Number.isFinite(bundledMs) ? bundledMs : Date.now()) + 60_000
    ).toISOString();

    const livePayload = normalizeUpcomingEventsPayload(
      {
        events: [
          {
            eventID: 'fresh-live-event',
            name: 'Fresh Live Event',
            eventType: 'event',
            start: '2026-12-10T10:00:00.000',
            end: '2026-12-12T20:00:00.000',
          },
        ],
      },
      { syncedAt: fresherSyncedAt, isLiveSynced: true }
    );

    expect(isValidUpcomingEventsCache(livePayload)).toBe(true);
    commitSyncedUpcomingEvents(livePayload);
    expect(getActiveUpcomingEventsCache().events[0].id).toBe('fresh-live-event');

    // Invalid payload rejected
    expect(() => commitSyncedUpcomingEvents({ schemaVersion: 999 })).toThrow();

    // Corrupted JSON or invalid schema falls back cleanly to frozen bundled cache
    expect(hydrateStoredUpcomingEvents('{not-valid-json')).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);
    expect(hydrateStoredUpcomingEvents({ schemaVersion: 99, events: [] })).toBe(
      BUNDLED_UPCOMING_EVENTS_CACHE
    );
    expect(
      hydrateStoredUpcomingEvents(
        JSON.stringify({
          schemaVersion: UPCOMING_EVENTS_SCHEMA_VERSION,
          syncedAt: fresherSyncedAt,
          source: 'Test',
          events: [
            {
              id: 'bad-sprite',
              name: 'Bad Sprite',
              featuredPokemon: [{ spriteUrl: 'https://cdn.leekduck.com/bad.png' }],
              dexIds: [],
              familyIds: [],
              preEvoIds: [],
              bonuses: [],
            },
          ],
          companionFeeds: { raids: [], research: [], eggs: [], rocketLineups: [] },
        })
      )
    ).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);

    // Tampered localStorage XSS/protocol payloads in ev.link, mon.spriteUrl, ev.name, and ev.id are rejected
    const baseValidCache = {
      schemaVersion: UPCOMING_EVENTS_SCHEMA_VERSION,
      syncedAt: fresherSyncedAt,
      source: 'ScrapedDuck / LeekDuck.com',
      events: [
        {
          id: 'safe-ev',
          name: 'Safe Event',
          link: 'https://leekduck.com/events/safe-ev/',
          featuredPokemon: [
            {
              spriteUrl:
                'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png',
            },
          ],
          dexIds: [25],
          familyIds: [25],
          preEvoIds: [],
          bonuses: [],
        },
      ],
      companionFeeds: { raids: [], research: [], eggs: [], rocketLineups: [] },
    };
    expect(isValidUpcomingEventsCache(baseValidCache)).toBe(true);

    const hostileCaches = [
      { ...baseValidCache, events: [{ ...baseValidCache.events[0], link: 'javascript:alert(1)' }] },
      { ...baseValidCache, events: [{ ...baseValidCache.events[0], link: 'data:text/html,<h1>x</h1>' }] },
      { ...baseValidCache, events: [{ ...baseValidCache.events[0], link: 'https://leekduck.com/a<script>' }] },
      { ...baseValidCache, events: [{ ...baseValidCache.events[0], link: 12345 }] },
      {
        ...baseValidCache,
        events: [
          {
            ...baseValidCache.events[0],
            featuredPokemon: [{ spriteUrl: 'javascript:alert(1)' }],
          },
        ],
      },
      {
        ...baseValidCache,
        events: [{ ...baseValidCache.events[0], name: '<script>alert(1)</script>Evil' }],
      },
      {
        ...baseValidCache,
        events: [{ ...baseValidCache.events[0], id: '<b>bad</b>' }],
      },
    ];
    for (const hostile of hostileCaches) {
      expect(isValidUpcomingEventsCache(hostile)).toBe(false);
      expect(hydrateStoredUpcomingEvents(hostile)).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);
      expect(hydrateStoredUpcomingEvents(JSON.stringify(hostile))).toBe(
        BUNDLED_UPCOMING_EVENTS_CACHE
      );
    }

    // Unconditionally verify real localStorage reload paths under Vitest's node environment
    const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const originalWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const storageMap = new Map();
    const memoryStorage = {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => {
        storageMap.set(k, String(v));
      },
      removeItem: (k) => {
        storageMap.delete(k);
      },
      clear: () => {
        storageMap.clear();
      },
    };
    const windowListeners = new Map();
    const mockWindow = {
      localStorage: memoryStorage,
      addEventListener(type, fn) {
        if (!windowListeners.has(type)) windowListeners.set(type, new Set());
        windowListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        windowListeners.get(type)?.delete(fn);
      },
      dispatchEvent(event) {
        for (const fn of windowListeners.get(event.type) || []) {
          fn(event);
        }
      },
    };

    try {
      Object.defineProperty(globalThis, 'localStorage', {
        value: memoryStorage,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'window', {
        value: mockWindow,
        configurable: true,
        writable: true,
      });

      // 1. Corrupt JSON falls back cleanly to frozen bundled cache
      memoryStorage.setItem(UPCOMING_EVENTS_STORAGE_KEY, '{corrupt');
      upcomingEventsStore.reloadFromStorage();
      expect(getActiveUpcomingEventsCache()).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);

      // 2. v0 envelope triggers migrate (parsed object) and keeps Object.is snapshot stability
      memoryStorage.setItem(
        UPCOMING_EVENTS_STORAGE_KEY,
        JSON.stringify({ __v: 0, data: livePayload })
      );
      upcomingEventsStore.reloadFromStorage();
      const v0Snap = upcomingEventsStore.getSnapshot();
      expect(v0Snap.events[0].id).toBe('fresh-live-event');
      expect(Object.is(v0Snap, upcomingEventsStore.getSnapshot())).toBe(true);

      // 3. Tampered v1 payload with javascript: link falls back cleanly to bundled cache
      const tamperedV1Cache = {
        ...baseValidCache,
        events: [{ ...baseValidCache.events[0], link: 'javascript:alert(1)' }],
      };
      memoryStorage.setItem(
        UPCOMING_EVENTS_STORAGE_KEY,
        JSON.stringify({ __v: 1, data: tamperedV1Cache })
      );
      upcomingEventsStore.reloadFromStorage();
      expect(getActiveUpcomingEventsCache()).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);

      // 4. Proper v1 envelope triggers deserialize (JSON string) and keeps Object.is snapshot stability
      memoryStorage.setItem(
        UPCOMING_EVENTS_STORAGE_KEY,
        JSON.stringify({ __v: 1, data: livePayload })
      );
      upcomingEventsStore.reloadFromStorage();
      const v1Snap = upcomingEventsStore.getSnapshot();
      expect(v1Snap.events[0].id).toBe('fresh-live-event');
      expect(Object.is(v1Snap, upcomingEventsStore.getSnapshot())).toBe(true);
    } finally {
      resetUpcomingEventsToBundled();
      if (originalLocalStorageDesc) {
        Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDesc);
      } else {
        delete globalThis.localStorage;
      }
      if (originalWindowDesc) {
        Object.defineProperty(globalThis, 'window', originalWindowDesc);
      } else {
        delete globalThis.window;
      }
    }
  });

  test('full live_events_snapshot.json sweep normalizes cleanly with zero cdn.leekduck.com leaks', () => {
    const normalized = normalizeUpcomingEventsPayload(bundledLiveEventsSnapshot, {
      metaSnapshot: bundledMetaSnapshot,
    });

    expect(normalized.events.length).toBe(bundledLiveEventsSnapshot.events.length);
    expect(normalized.events.length).toBeGreaterThan(0);
    expect(isValidUpcomingEventsCache(normalized)).toBe(true);

    const serialized = JSON.stringify(normalized);
    expect(serialized).not.toContain('cdn.leekduck.com');

    for (const ev of normalized.events) {
      expect(ev.id.length).toBeGreaterThan(0);
      expect(ev.name.length).toBeGreaterThan(0);
      expect(hasHtmlTag(ev.name)).toBe(false);
      expect(ev.isUtc).toBe(ev.isUtcSchedule);
      expect(ev.promocodes).toEqual(ev.promoCodes);
      expect(ev.hasFieldResearch).toBe(ev.hasResearchTasks);
      for (const mon of ev.featuredPokemon) {
        expect(mon.dexId).toBeGreaterThan(0);
        expect(mon.spriteUrl).toContain('PokeAPI/sprites');
        expect(mon.spriteUrl).not.toContain('cdn.leekduck.com');
      }
    }

    // Verify Super Mega & TBA null-timestamp edge cases on deterministic fixtures (rotation-safe)
    const edgeNormalized = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'clefable-super-mega-fixture',
          name: 'Clefable Super Mega Raid Day',
          eventType: 'raid-day',
          start: '2026-11-28T14:00:00.000',
          end: '2026-11-28T17:00:00.000',
        },
        {
          eventID: 'tba-raid-hour-fixture',
          name: 'Deoxys Raid Hour',
          eventType: 'raid-hour',
          start: null,
          end: null,
        },
      ],
    });
    const clefable = edgeNormalized.events.find((e) => e.id === 'clefable-super-mega-fixture');
    expect(clefable.dexIds).toContain(36);
    expect(clefable.featuredPokemon[0].variantTags).toContain('Super Mega');

    const tba = edgeNormalized.events.find((e) => e.id === 'tba-raid-hour-fixture');
    expect(tba.startRaw).toBeNull();
    expect(tba.startDateKey).toBeNull();
  });

  test('hydrateStoredUpcomingEvents prefers fresher weekly bundled snapshot over stale localStorage cache', () => {
    const bundledMs = Date.parse(BUNDLED_UPCOMING_EVENTS_CACHE.syncedAt);
    const staleCache = normalizeUpcomingEventsPayload(
      {
        events: [
          {
            eventID: 'stale-old-event',
            name: 'Stale Old Event',
            eventType: 'event',
            start: '2025-01-01T10:00:00.000',
            end: '2025-01-02T20:00:00.000',
          },
        ],
      },
      {
        syncedAt: new Date(bundledMs - 60_000).toISOString(),
        isLiveSynced: true,
      }
    );
    expect(hydrateStoredUpcomingEvents(staleCache)).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);
    expect(hydrateStoredUpcomingEvents(JSON.stringify(staleCache))).toBe(
      BUNDLED_UPCOMING_EVENTS_CACHE
    );

    const fresherCache = normalizeUpcomingEventsPayload(
      {
        events: [
          {
            eventID: 'fresher-live-event',
            name: 'Fresher Live Event',
            eventType: 'event',
            start: '2027-01-01T10:00:00.000',
            end: '2027-01-02T20:00:00.000',
          },
        ],
      },
      {
        syncedAt: new Date(bundledMs + 60_000).toISOString(),
        isLiveSynced: true,
      }
    );
    expect(hydrateStoredUpcomingEvents(fresherCache)).toEqual(fresherCache);
  });

  test('matchRaidDetails strictly enforces Shadow/Mega variant compatibility on real snapshot and cross-variant matrices', () => {
    // 1. Deterministic Shadow vs non-Shadow Therian Forme isolation (rotation-safe)
    const cp = { normal: { min: 2294, max: 2387 }, boosted: { min: 2868, max: 2984 } };
    const tornadusNormalized = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'shadow-tornadus-raids',
          name: 'Shadow Tornadus (Incarnate Forme) in Shadow Raids',
          eventType: 'raid-battles',
          start: '2026-12-01T10:00:00.000',
          end: '2026-12-07T20:00:00.000',
        },
        {
          eventID: 'therian-trio-raids',
          name: 'Tornadus, Thundurus, and Landorus (Therian Formes) in 5-Star Raid Battles',
          eventType: 'raid-battles',
          start: '2026-12-08T10:00:00.000',
          end: '2026-12-15T20:00:00.000',
        },
      ],
      raids: [
        {
          name: 'Shadow Tornadus (Incarnate)',
          tier: '5-Star Shadow Raids',
          canBeShiny: true,
          combatPower: cp,
        },
      ],
    });
    const shadowTornadus = tornadusNormalized.events.find((e) => e.id === 'shadow-tornadus-raids');
    expect(shadowTornadus.raidDetails).toHaveLength(1);
    expect(shadowTornadus.raidDetails[0].name).toBe('Shadow Tornadus (Incarnate)');

    const therianEvent = tornadusNormalized.events.find((e) => e.id === 'therian-trio-raids');
    expect(therianEvent.raidDetails).toEqual([]);

    // 2. Single-entry & multi-entry cross-variant incompatibility matrix (never fall back to incompatible variants)
    const cases = [
      {
        event: { eventID: 'mewtwo-rh', name: 'Mewtwo Raid Hour', eventType: 'raid-hour' },
        raids: [{ name: 'Shadow Mewtwo', tier: '5-Star Shadow Raids', combatPower: cp }],
      },
      {
        event: { eventID: 'gengar-rh', name: 'Gengar Raid Hour', eventType: 'raid-hour' },
        raids: [{ name: 'Mega Gengar', tier: 'Mega Raids', combatPower: cp }],
      },
      {
        event: { eventID: 'mega-meta-rd', name: 'Mega Metagross Raid Day', eventType: 'raid-day' },
        raids: [{ name: 'Shadow Metagross', tier: '3-Star Shadow Raids', combatPower: cp }],
      },
      {
        event: { eventID: 'shadow-mewtwo-rd', name: 'Shadow Mewtwo Raid Day', eventType: 'raid-day' },
        raids: [{ name: 'Mewtwo', tier: '5-Star Raids', combatPower: cp }],
      },
      {
        event: { eventID: 'mewtwo-rh-multi', name: 'Mewtwo Raid Hour', eventType: 'raid-hour' },
        raids: [
          { name: 'Shadow Mewtwo', tier: '5-Star Shadow Raids', combatPower: cp },
          { name: 'Mega Mewtwo X', tier: 'Mega Raids', combatPower: cp },
        ],
      },
    ];

    for (const { event, raids } of cases) {
      const res = normalizeUpcomingEventsPayload({
        events: [
          {
            ...event,
            start: '2026-12-05T18:00:00.000',
            end: '2026-12-05T19:00:00.000',
          },
        ],
        raids,
      }).events[0];
      expect(res.raidDetails).toEqual([]);
    }
  });

  test('detectInPersonAndCity keeps Road to lead-ups, Ultra Unlock, and Finale/Max Finale subtitles global (isInPerson: false)', () => {
    const rawEvents = [
      { eventID: 'rt-tour-la', name: 'Road to GO Tour: Los Angeles', eventType: 'event' },
      { eventID: 'rt-tour-kalos-la', name: 'Road to Pokémon GO Tour: Kalos - Los Angeles', eventType: 'event' },
      { eventID: 'rt-tour-kalos', name: 'Road to Pokémon GO Tour: Kalos', eventType: 'event' },
      { eventID: 'rt-fest-nyc', name: 'Road to GO Fest: New York City', eventType: 'event' },
      { eventID: 'rt-wild-fuk', name: 'Road to GO Wild Area: Fukuoka', eventType: 'event' },
      { eventID: 'gf-max-finale', name: 'Pokémon GO Fest 2026: Max Finale', eventType: 'pokemon-go-fest' },
      { eventID: 'gf-finale', name: 'Pokémon GO Fest 2026: Finale', eventType: 'pokemon-go-fest' },
      { eventID: 'gf-ultra-unlock', name: 'Pokémon GO Fest 2026: Ultra Unlock', eventType: 'event' },
    ];

    const normalized = normalizeUpcomingEventsPayload({
      events: rawEvents.map((e) => ({
        ...e,
        start: '2026-07-01T10:00:00.000',
        end: '2026-07-05T20:00:00.000',
      })),
    });

    for (const ev of normalized.events) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
    }
  });

  test('Bug A6: isValidUpcomingEventsCache rejects non-array variantTags and sibling array fields on tampered caches', () => {
    const bundledMs = Date.parse(BUNDLED_UPCOMING_EVENTS_CACHE.syncedAt);
    const fresherSyncedAt = new Date(
      (Number.isFinite(bundledMs) ? bundledMs : Date.now()) + 60_000
    ).toISOString();

    const validBase = {
      schemaVersion: UPCOMING_EVENTS_SCHEMA_VERSION,
      syncedAt: fresherSyncedAt,
      source: 'ScrapedDuck / LeekDuck.com',
      events: [
        {
          id: 'safe-ev',
          name: 'Safe Event',
          featuredPokemon: [
            {
              dexId: 25,
              name: 'Pikachu',
              variantTags: ['Shiny'],
              types: ['electric'],
              familyIds: [25, 26, 172],
              preEvoIds: [25, 172],
              metaBadges: [],
            },
          ],
          dexIds: [25],
          familyIds: [25, 26, 172],
          preEvoIds: [25, 172],
          featuredTypes: ['electric'],
          bonuses: [],
          bonusDisclaimers: [],
          specialMoves: [],
          promoCodes: [],
          promocodes: [],
          raidDetails: [],
          eventResearchTasks: [],
          eggPool: [],
          rocketLineups: [],
          metaSummary: { highlightBadges: [] },
        },
      ],
      companionFeeds: { raids: [], research: [], eggs: [], rocketLineups: [] },
    };
    expect(isValidUpcomingEventsCache(validBase)).toBe(true);

    const badValues = ['Mega', 42, {}, null];
    for (const badVal of badValues) {
      for (const monField of ['variantTags', 'types', 'familyIds', 'preEvoIds', 'metaBadges']) {
        const tampered = {
          ...validBase,
          events: [
            {
              ...validBase.events[0],
              featuredPokemon: [{ ...validBase.events[0].featuredPokemon[0], [monField]: badVal }],
            },
          ],
        };
        expect(isValidUpcomingEventsCache(tampered)).toBe(false);
        expect(hydrateStoredUpcomingEvents(JSON.stringify(tampered))).toBe(
          BUNDLED_UPCOMING_EVENTS_CACHE
        );
      }
      for (const evField of [
        'featuredTypes',
        'bonusDisclaimers',
        'specialMoves',
        'promoCodes',
        'promocodes',
        'raidDetails',
        'eventResearchTasks',
        'eggPool',
        'rocketLineups',
      ]) {
        const tamperedEv = {
          ...validBase,
          events: [{ ...validBase.events[0], [evField]: badVal }],
        };
        expect(isValidUpcomingEventsCache(tamperedEv)).toBe(false);
        expect(hydrateStoredUpcomingEvents(tamperedEv)).toBe(BUNDLED_UPCOMING_EVENTS_CACHE);
      }
    }

    expect(
      isValidUpcomingEventsCache({
        ...validBase,
        events: [{ ...validBase.events[0], metaSummary: 'corrupt' }],
      })
    ).toBe(false);
    expect(
      isValidUpcomingEventsCache({
        ...validBase,
        events: [{ ...validBase.events[0], metaSummary: { highlightBadges: 'GL Top 100' } }],
      })
    ).toBe(false);
  });

  test('Bug A8: matchRaidDetails enforces Primal Raid isolation and honors extraData.raidbattles.bosses variant metadata', () => {
    const cp = { normal: { min: 2260, max: 2351 }, boosted: { min: 2825, max: 2939 } };
    const mkEv = (overrides) => ({
      start: '2026-12-05T14:00:00.000',
      end: '2026-12-05T17:00:00.000',
      ...overrides,
    });

    // 1. Regular Kyogre Raid Hour must NOT attach Primal Kyogre
    const kyogreReg = normalizeUpcomingEventsPayload({
      events: [mkEv({ eventID: 'kyogre-rh', name: 'Kyogre Raid Hour', eventType: 'raid-hour' })],
      raids: [{ name: 'Primal Kyogre', tier: 'Primal Raids', combatPower: cp }],
    }).events[0];
    expect(kyogreReg.raidDetails).toEqual([]);

    // 2. Primal Kyogre Raid Day must NOT attach regular 5-Star Kyogre
    const kyogrePrimal = normalizeUpcomingEventsPayload({
      events: [
        mkEv({ eventID: 'primal-kyogre-rd', name: 'Primal Kyogre Raid Day', eventType: 'raid-day' }),
      ],
      raids: [{ name: 'Kyogre', tier: '5-Star Raids', combatPower: cp }],
    }).events[0];
    expect(kyogrePrimal.raidDetails).toEqual([]);

    // 3. Primal Groudon Raid Day with both Primal and 5-Star Groudon attaches ONLY Primal Groudon
    const groudonPrimal = normalizeUpcomingEventsPayload({
      events: [
        mkEv({
          eventID: 'primal-groudon-rd',
          name: 'Primal Groudon Raid Day',
          eventType: 'raid-day',
        }),
      ],
      raids: [
        { name: 'Primal Groudon', tier: 'Primal Raids', combatPower: cp },
        { name: 'Groudon', tier: '5-Star Raids', combatPower: cp },
      ],
    }).events[0];
    expect(groudonPrimal.raidDetails.map((r) => r.name)).toEqual(['Primal Groudon']);

    // 4. Regular Groudon Raid Hour excludes BOTH Primal and Shadow Groudon
    const groudonReg = normalizeUpcomingEventsPayload({
      events: [
        mkEv({ eventID: 'groudon-rh', name: 'Regular Groudon Raid Hour', eventType: 'raid-hour' }),
      ],
      raids: [
        { name: 'Primal Groudon', tier: 'Primal Raids', combatPower: cp },
        { name: 'Shadow Groudon', tier: '5-Star Shadow Raids', combatPower: cp },
      ],
    }).events[0];
    expect(groudonReg.raidDetails).toEqual([]);

    // 5. Generic-title rotation with Mega Rayquaza in extraData.raidbattles.bosses attaches ONLY Mega Rayquaza
    const hoennMega = normalizeUpcomingEventsPayload({
      events: [
        mkEv({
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
    }).events[0];
    expect(hoennMega.raidDetails.map((r) => r.name)).toEqual(['Mega Rayquaza']);

    // 6. Generic-title rotation with Shadow Lugia in extraData.raidbattles.bosses attaches ONLY Shadow Lugia
    const shadowLugia = normalizeUpcomingEventsPayload({
      events: [
        mkEv({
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
    }).events[0];
    expect(shadowLugia.raidDetails.map((r) => r.name)).toEqual(['Shadow Lugia']);

    // 7. Mixed rotation (Mega Rayquaza + regular Latios) matches each species strictly by its own variant
    const mixedRotation = normalizeUpcomingEventsPayload({
      events: [
        mkEv({
          eventID: 'mixed-hoenn-rot',
          name: 'Hoenn Raid Rotation',
          eventType: 'raid-battles',
          extraData: { raidbattles: { bosses: [{ name: 'Mega Rayquaza' }, { name: 'Latios' }] } },
        }),
      ],
      raids: [
        { name: 'Mega Rayquaza', tier: 'Mega Raids', combatPower: cp },
        { name: 'Rayquaza', tier: '5-Star Raids', combatPower: cp },
        { name: 'Latios', tier: '5-Star Raids', combatPower: cp },
        { name: 'Mega Latios', tier: 'Mega Raids', combatPower: cp },
      ],
    }).events[0];
    expect(mixedRotation.raidDetails.map((r) => r.name)).toEqual(['Mega Rayquaza', 'Latios']);
  });

  test('Bug A9: detectInPersonAndCity prevents dash-to-colon fallthrough and rejects numbered non-city subtitles', () => {
    const rawEvents = [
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
      {
        eventID: 'gofest-part-1',
        name: 'Pokémon GO Fest 2026: Part 1',
        eventType: 'pokemon-go-fest',
      },
      {
        eventID: 'gofest-day-1',
        name: 'Pokémon GO Fest 2026: Day 1',
        eventType: 'pokemon-go-fest',
      },
      {
        eventID: 'gofest-week-2',
        name: 'Pokémon GO Fest 2026: Week 2',
        eventType: 'pokemon-go-fest',
      },
    ];

    const normalized = normalizeUpcomingEventsPayload({
      events: rawEvents.map((e) => ({
        ...e,
        start: '2026-07-01T10:00:00.000',
        end: '2026-07-05T20:00:00.000',
      })),
    });

    for (const ev of normalized.events) {
      expect(ev.isInPerson).toBe(false);
      expect(ev.inPersonCity).toBeNull();
    }

    // Real in-person events remain intact
    const realVenues = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'tour-kalos-la',
          name: 'Pokémon GO Tour: Kalos - Los Angeles',
          eventType: 'pokemon-go-tour',
          start: '2026-02-21T10:00:00.000',
          end: '2026-02-23T18:00:00.000',
        },
        {
          eventID: 'gofest-paris',
          name: 'Pokémon GO Fest 2026: Paris',
          eventType: 'pokemon-go-fest',
          start: '2026-06-12T10:00:00.000',
          end: '2026-06-14T18:00:00.000',
        },
      ],
    }).events;
    expect(realVenues[0]).toMatchObject({ isInPerson: true, inPersonCity: 'Los Angeles' });
    expect(realVenues[1]).toMatchObject({ isInPerson: true, inPersonCity: 'Paris' });
  });

  test('resolves extraData.generic.spawns and top-level extraData.spawns into featuredPokemon, dexIds, familyIds, and featuredTypes', () => {
    const normalized = normalizeUpcomingEventsPayload({
      events: [
        {
          eventID: 'custom-spawns-event',
          name: 'Starlight Wild Event',
          eventType: 'event',
          start: '2026-12-01T10:00:00.000',
          end: '2026-12-07T20:00:00.000',
          extraData: {
            generic: {
              hasSpawns: true,
              hasFieldResearchTasks: false,
              spawns: [
                { name: 'Clefairy', canBeShiny: true },
                { name: 'Alolan Exeggutor', canBeShiny: true },
                { name: 'Minior (Meteor Form)', canBeShiny: false },
              ],
            },
          },
        },
        {
          eventID: 'top-level-spawns-event',
          name: 'Legacy Top-Level Spawns Event',
          eventType: 'event',
          start: '2026-12-02T10:00:00.000',
          end: '2026-12-06T20:00:00.000',
          extraData: {
            spawns: [{ name: 'Rockruff', canBeShiny: true }],
          },
        },
      ],
    });

    const starlight = normalized.events.find((e) => e.id === 'custom-spawns-event');
    expect(starlight.hasSpawns).toBe(true);
    expect(starlight.dexIds).toEqual([35, 103, 774]);
    expect(starlight.familyIds).toEqual(expect.arrayContaining([35, 36, 102, 103, 173, 774]));
    expect(starlight.featuredPokemon.every((m) => m.sourceBucket === 'spawns')).toBe(true);
    expect(starlight.featuredPokemon.find((m) => m.dexId === 103).variantTags).toContain('Alolan');
    expect(starlight.featuredPokemon.find((m) => m.dexId === 103).regionalForm).toBe('alola');
    expect(starlight.featuredPokemon.find((m) => m.dexId === 774).variantTags).toContain('Meteor Form');

    const topLevel = normalized.events.find((e) => e.id === 'top-level-spawns-event');
    expect(topLevel.hasSpawns).toBe(true);
    expect(topLevel.dexIds).toEqual([744]);
    expect(topLevel.familyIds).toEqual([744, 745]);
  });

  test('bundled snapshot includes Spawns-section Pokémon for generic events and preserves them during live ScrapedDuck sync', () => {
    const genericSpawnRawEvents = bundledLiveEventsSnapshot.events.filter((ev) => {
      const hasGenericSpawns =
        Array.isArray(ev?.extraData?.generic?.spawns) && ev.extraData.generic.spawns.length > 0;
      const hasStructuredWildPool =
        (Array.isArray(ev?.extraData?.communityday?.spawns) &&
          ev.extraData.communityday.spawns.length > 0) ||
        Boolean(ev?.extraData?.spotlight?.name) ||
        (Array.isArray(ev?.extraData?.spotlight?.list) && ev.extraData.spotlight.list.length > 0);
      return hasGenericSpawns && !hasStructuredWildPool;
    });
    expect(genericSpawnRawEvents.length).toBeGreaterThan(0);

    const normalizedCandidates = genericSpawnRawEvents
      .map((raw) => {
        const id = raw.eventID || raw.id;
        const bundledEv = BUNDLED_UPCOMING_EVENTS_CACHE.events.find((e) => e.id === id);
        return { raw, bundledEv };
      })
      .filter(({ bundledEv }) =>
        bundledEv?.featuredPokemon?.some((m) => m.sourceBucket === 'spawns')
      );
    expect(normalizedCandidates.length).toBeGreaterThan(0);

    for (const { raw, bundledEv } of normalizedCandidates) {
      const bundledSpawnDexIds = bundledEv.featuredPokemon
        .filter((m) => m.sourceBucket === 'spawns')
        .map((m) => m.dexId);
      expect(bundledSpawnDexIds.length).toBeGreaterThan(0);
      expect(bundledEv.dexIds).toEqual(expect.arrayContaining(bundledSpawnDexIds));

      // Simulate live ScrapedDuck sync payload where generic.spawns is omitted (only hasSpawns: true)
      const liveNormalized = normalizeUpcomingEventsPayload(
        {
          events: [
            {
              eventID: raw.eventID || raw.id,
              name: raw.name,
              eventType: raw.eventType || 'event',
              start: raw.start,
              end: raw.end,
              extraData: { generic: { hasSpawns: true, hasFieldResearchTasks: false } },
            },
          ],
        },
        { isLiveSynced: true }
      );
      const liveEv = liveNormalized.events[0];
      expect(liveEv.dexIds).toEqual(expect.arrayContaining(bundledSpawnDexIds));
      const liveSpawnDexIds = liveEv.featuredPokemon
        .filter((m) => m.sourceBucket === 'spawns')
        .map((m) => m.dexId);
      expect(liveSpawnDexIds).toEqual(expect.arrayContaining(bundledSpawnDexIds));
    }
  });
});

