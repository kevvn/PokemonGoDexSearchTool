import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pokedexData from '../../src/data/pokedex.json';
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
  extractSyncState,
  extractUseMemoDepArrays,
  renderComponentHtml,
  renderHookValue,
} from './helpers/ssrProbe.js';
import {
  createEventGrailAndTrashBox,
  createMockMon,
  evaluatePogoBox,
} from './helpers/pogoBoxSimulator.js';
import {
  ALL_22_EVENT_TYPE_FIXTURES,
  DEFAULT_ENABLED_TAG_NAMES,
  FIXTURE_DEC_CD_RECAP_2026,
  assertAllRecipesValid,
  assertZeroLintErrors,
  createCustomTagMap,
  createMockFetchForScrapedDuck,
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
// F1 — Spec Negative & Completeness Boundaries (5 tests)
// ============================================================================
describe('Tier 2 — F1: Spec Negative & Completeness Boundaries', () => {
  it('T2-F1-01: design spec explicitly prohibits all 5 banned anti-patterns', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    expect(spec).toContain('cdn.leekduck.com');
    expect(spec).toContain('!@special');
    expect(spec).toContain('!mega...');
    expect(spec).toContain('+#tag');
    expect(spec).toContain('OP-Xfer2x');
    expect(spec).toContain('OP-Rocket');
    expect(spec).toContain('OP-Showcase');
  });

  it('T2-F1-02: design spec contains zero unresolved TODO, TBD, or FIXME placeholders', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    expect(spec).not.toMatch(/\b(?:TODO|TBD|FIXME)\b/);
  });

  it('T2-F1-03: every edge-case identifier E1 through E18 is documented in Section 9', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    const sec9Index = spec.indexOf('## 9.');
    expect(sec9Index).toBeGreaterThan(-1);
    const sec9 = spec.slice(sec9Index);
    for (let i = 1; i <= 18; i++) {
      expect(sec9, `Missing edge case E${i}`).toMatch(new RegExp(`\\|\\s*E${i}\\s*\\|`));
    }
  });

  it('T2-F1-04: every ADR (ADR-007 through ADR-011) has a substantive rationale paragraph', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    for (const adr of ['ADR-007', 'ADR-008', 'ADR-009', 'ADR-010', 'ADR-011']) {
      const match = spec.match(new RegExp(`\\*\\*${adr}[^\\n]+`));
      expect(match, `Missing line for ${adr}`).toBeTruthy();
      expect(match[0].length, `Rationale too short for ${adr}`).toBeGreaterThan(80);
    }
  });

  it('T2-F1-05: every core tag ID cited in Design Spec Section 5.4 exists verbatim in TAG_DEFINITION_BY_ID with matching canonical color', () => {
    const spec = readRepoFile('docs/designs/upcoming-events-hub.md');
    const startIdx = spec.indexOf('### 5.4');
    const endIdx = spec.indexOf('## 6.');
    expect(startIdx).toBeGreaterThan(-1);
    expect(endIdx).toBeGreaterThan(startIdx);

    const section54 = spec.slice(startIdx, endIdx);
    const tableLines = section54
      .split('\n')
      .filter((line) => line.startsWith('|') && !line.includes('---') && !line.includes('Verified `tagId`'));

    expect(tableLines.length).toBeGreaterThanOrEqual(10);
    for (const line of tableLines) {
      const cols = line.split('|').map((c) => c.trim()).filter(Boolean);
      const tagIds = Array.from(cols[1].matchAll(/`([a-z0-9_]+)`/g), (m) => m[1]);
      const colors = Array.from(cols[3].matchAll(/`([a-z]+)`/g), (m) => m[1]);
      expect(tagIds.length).toBeGreaterThan(0);
      expect(tagIds.length).toBe(colors.length);

      tagIds.forEach((tagId, idx) => {
        const def = TAG_DEFINITION_BY_ID[tagId];
        expect(def, `Spec §5.4 cites non-existent tagId "${tagId}"`).toBeTruthy();
        expect(def.color, `Color mismatch for "${tagId}"`).toBe(colors[idx]);
      });
    }
  });
});

// ============================================================================
// F2 — Snapshot Pipeline Adversarial & Sanitization Boundaries (8 tests)
// ============================================================================
describe('Tier 2 — F2: Snapshot Pipeline Adversarial & Sanitization Boundaries', () => {
  it('T2-F2-01 (E7): sanitizeIsoTimestamp rejects impossible calendar dates while accepting true leap dates', async () => {
    const { sanitizeIsoTimestamp } = await loadProjectModule('scripts/fetch_events.js');

    for (const bad of [
      '2026-02-30T10:00:00.000',
      '2026-02-29T10:00:00.000',
      '1900-02-29T10:00:00.000',
      '2026-04-31T10:00:00.000',
      '2026-13-01T00:00:00.000',
    ]) {
      expect(sanitizeIsoTimestamp(bad), `Should reject ${bad}`).toBeNull();
    }

    expect(sanitizeIsoTimestamp('2024-02-29T10:00:00.000')).toBe('2024-02-29T10:00:00.000');
    expect(sanitizeIsoTimestamp('2000-02-29T10:00:00.000Z')).toBe('2000-02-29T10:00:00.000Z');
  });

  it('T2-F2-02 (E7): sanitizeIsoTimestamp rejects out-of-range offsets while preserving valid offsets verbatim', async () => {
    const { sanitizeIsoTimestamp } = await loadProjectModule('scripts/fetch_events.js');

    for (const bad of [
      '2026-12-01T10:00:00.000+25:99',
      '2026-12-01T10:00:00.000+15:00',
      '2026-12-01T10:00:00.000-15:00',
      '2026-12-01T10:00:00.000+14:01',
      '2026-12-01T10:00:00.000+05:60',
    ]) {
      expect(sanitizeIsoTimestamp(bad), `Should reject ${bad}`).toBeNull();
    }

    for (const good of [
      '2026-12-01T10:00:00.000+14:00',
      '2026-12-01T10:00:00.000-12:00',
      '2026-12-01T10:00:00.000+09:00',
      '2026-12-01T10:00:00.000Z',
    ]) {
      expect(sanitizeIsoTimestamp(good), `Should preserve ${good}`).toBe(good);
    }
  });

  it('T2-F2-03 (E9): 50 KB pathological ReDoS payloads execute in linear O(N) time (<500ms) with verified outputs', async () => {
    const { stripHtmlSafe, hasHtmlTag } = await loadProjectModule('scripts/fetch_events.js');
    const unclosedTags = '<a '.repeat(17000);
    const unclosedComments = '<!--'.repeat(12500);

    // Warm up JIT once before timing
    stripHtmlSafe('<b>warmup</b>');
    hasHtmlTag('<b>warmup</b>');

    const start = Date.now();
    const cleanedTags = stripHtmlSafe(unclosedTags);
    const cleanedComments = stripHtmlSafe(unclosedComments);
    const detectedTags = hasHtmlTag(unclosedTags);
    const detectedComments = hasHtmlTag(unclosedComments);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(500);
    expect(typeof cleanedTags).toBe('string');
    expect(hasHtmlTag(cleanedTags)).toBe(false);
    expect(cleanedComments).toBe('');
    expect(detectedTags).toBe(false);
    expect(detectedComments).toBe(true);
  });

  it('T2-F2-04 (E9): sanitizes entity-smuggled XSS, unclosed script/style/comments, HTML5 close tags, controls while preserving PoGO math', async () => {
    const { stripHtmlSafe, hasHtmlTag } = await loadProjectModule('scripts/fetch_events.js');

    expect(stripHtmlSafe('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('');
    expect(stripHtmlSafe('&lt;b&gt;Bold&lt;/b&gt;')).toBe('Bold');
    expect(stripHtmlSafe('Safe <script>alert(1)')).toBe('Safe');
    expect(stripHtmlSafe('Safe <style>body{display:none}')).toBe('Safe');
    expect(stripHtmlSafe('Safe <!-- unclosed comment')).toBe('Safe');
    expect(stripHtmlSafe('<script>x</script >Clean')).toBe('Clean');
    expect(stripHtmlSafe('<a title="1 > 0">Click</a>')).toBe('Click');
    const controlResult = stripHtmlSafe('A&#1;B&#x80;C&#xD800;D');
    const hasControlOrSurrogate = Array.from(controlResult).some((ch) => {
      const code = ch.charCodeAt(0);
      return (
        (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
        (code >= 0x7f && code <= 0x9f) ||
        (code >= 0xd800 && code <= 0xdfff)
      );
    });
    expect(hasControlOrSurrogate).toBe(false);
    expect(stripHtmlSafe('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');

    const math = stripHtmlSafe('CP &lt; 1500 &amp; IV &gt; 90% and 0 < x < 5');
    expect(math).toBe('CP < 1500 & IV > 90% and 0 < x < 5');
    expect(hasHtmlTag(math)).toBe(false);
  });

  it('T2-F2-05 (E18): sanitizeEventLink coerces hostile/CDN/malformed links to empty string and validator rejects tampered links', async () => {
    const { sanitizeEventLink, validateLiveEventsSnapshot } = await loadProjectModule(
      'scripts/fetch_events.js'
    );

    for (const hostile of [
      'https://cdn.leekduck.com/banner.jpg',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://',
      'https://leekduck.com/\r\nEvil',
      'https://leekduck.com/"onclick="evil()',
    ]) {
      expect(sanitizeEventLink(hostile), `Should reject link ${hostile}`).toBe('');
    }
    expect(sanitizeEventLink('https://leekduck.com/events/test/')).toBe(
      'https://leekduck.com/events/test/'
    );

    const snapshot = readRepoJson('src/data/live_events_snapshot.json');
    const tampered = {
      ...snapshot,
      events: [{ ...snapshot.events[0], link: 'javascript:alert(1)' }, ...snapshot.events.slice(1)],
    };
    const check = validateLiveEventsSnapshot(tampered);
    expect(check.valid).toBe(false);
    expect(check.errors.length).toBeGreaterThan(0);
  });

  it('T2-F2-06 (E8, E10): sanitizeEventRecord handles array promocodes & malformed extraData; sanitizeResearchEntries preserves cross-scope tasks', async () => {
    const { sanitizeEventRecord, sanitizeResearchEntries } = await loadProjectModule(
      'scripts/fetch_events.js'
    );

    const withPromo = sanitizeEventRecord(
      makeRawScrapedDuckEvent({
        eventID: 'promo-ev',
        extraData: { promocodes: ['PROMO1', '<b>PROMO1</b>', 'PROMO2'] },
      })
    );
    expect(withPromo.extraData.promocodes).toEqual(['PROMO1', 'PROMO2']);

    for (const badExtra of [null, [], 'corrupt', 42]) {
      const sanitized = sanitizeEventRecord(
        makeRawScrapedDuckEvent({ eventID: 'bad-extra', extraData: badExtra })
      );
      expect(sanitized.extraData).toEqual({});
    }

    const research = sanitizeResearchEntries([
      {
        text: '<span>Hatch an Egg</span>',
        type: 'event',
        rewards: [
          { name: 'Staryu', canBeShiny: false, combatPower: { min: -1, max: -1 } },
          { name: 'staryu', canBeShiny: true, combatPower: { min: 459, max: 495 } },
        ],
      },
      {
        text: 'Hatch an Egg',
        type: 'explore',
        rewards: [{ name: 'Exeggcute', canBeShiny: true, combatPower: { min: 460, max: 503 } }],
      },
    ]);

    expect(research).toHaveLength(2);
    expect(research.map((r) => r.type).sort()).toEqual(['event', 'explore']);
    const eventTask = research.find((r) => r.type === 'event');
    expect(eventTask.rewards).toHaveLength(1);
    expect(eventTask.rewards[0].canBeShiny).toBe(true);
    expect(eventTask.rewards[0].combatPower).toEqual({ min: 459, max: 495 });
  });

  it('T2-F2-07: buildLiveEventsSnapshot throws on non-array events and validateLiveEventsSnapshot rejects corrupted invariants', async () => {
    const { buildLiveEventsSnapshot, validateLiveEventsSnapshot } = await loadProjectModule(
      'scripts/fetch_events.js'
    );

    expect(() => buildLiveEventsSnapshot({ events: null })).toThrow();
    expect(() => buildLiveEventsSnapshot({ events: 'not-array' })).toThrow();

    const base = readRepoJson('src/data/live_events_snapshot.json');
    expect(validateLiveEventsSnapshot({ ...base, schemaVersion: 2 }).valid).toBe(false);
    expect(validateLiveEventsSnapshot({ ...base, source: 'Unknown' }).valid).toBe(false);
    expect(
      validateLiveEventsSnapshot({
        ...base,
        events: [base.events[0], base.events[0]],
      }).valid
    ).toBe(false);
    expect(
      validateLiveEventsSnapshot({
        ...base,
        events: [{ ...base.events[0], image: 'https://example.com/a.png' }],
      }).valid
    ).toBe(false);
    expect(
      validateLiveEventsSnapshot({
        ...base,
        research: [{ ...base.research[0], text: '<span>Dirty</span>' }],
      }).valid
    ).toBe(false);
  });

  it('T2-F2-08 (E3, E4): fetchLiveEventsFeeds degrades companion HTTP 500 with warning, and runFetchEvents preserves existing snapshot on events HTTP 500', async () => {
    const { fetchLiveEventsFeeds, runFetchEvents } = await loadProjectModule(
      'scripts/fetch_events.js'
    );

    // E3: companion feed HTTP 500 degrades gracefully to [] with warning while events succeeds
    const partialFetch = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
      failEndpoints: { raids: { status: 500, statusText: 'Internal Server Error' } },
    });
    const feeds = await fetchLiveEventsFeeds({
      fetchImpl: partialFetch,
      retries: 1,
      baseDelayMs: 0,
    });
    expect(feeds.events).toHaveLength(1);
    expect(feeds.raids).toEqual([]);
    expect(feeds.warnings.length).toBeGreaterThan(0);
    expect(feeds.warnings.some((w) => /raids/i.test(w))).toBe(true);

    // E4: events.min.json HTTP 500 rejects and preserves existing file untouched without atomic overwrite
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokesearch-e2e-f2-'));
    const outFile = path.join(tmpDir, 'live_events_snapshot.json');
    const sentinel = JSON.stringify({ sentinel: 'preserve-existing-snapshot', schemaVersion: 1 });
    fs.writeFileSync(outFile, sentinel, 'utf8');

    try {
      const fatalFetch = createMockFetchForScrapedDuck({
        failEndpoints: { events: { status: 500, statusText: 'Internal Server Error' } },
      });
      await expect(
        runFetchEvents({
          outputPath: outFile,
          fetchImpl: fatalFetch,
          retries: 1,
          baseDelayMs: 0,
        })
      ).rejects.toThrow();

      expect(fs.readFileSync(outFile, 'utf8')).toBe(sentinel);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// ============================================================================
// F3 — Timezone, Window Boundary & Normalization Edge Cases (7 tests)
// ============================================================================
describe('Tier 2 — F3: Timezone, Window Boundary & Normalization Edge Cases', () => {
  it('T2-F3-01 (E6): null start/end timestamps normalize safely into unscheduled bucket with Schedule TBA', async () => {
    const { normalizeUpcomingEventsPayload, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({ eventID: 'both-null', start: null, end: null }),
          makeRawScrapedDuckEvent({ eventID: 'end-null', start: '2026-12-01T10:00:00.000', end: null }),
        ],
      },
      { pokedex: pokedexData }
    );

    const win = filterUpcomingEventsWindow(cache.events, { referenceDate: '2026-11-28' });
    expect(win.unscheduled.map((e) => e.id).sort()).toEqual(['both-null', 'end-null']);
    for (const ev of win.unscheduled) {
      expect(ev.status).toBe('unscheduled');
      expect(ev.countdownLabel).toMatch(/TBA/i);
    }
  });

  it('T2-F3-02 (E7): parseEventTimestamp rejects impossible dates, invalid offsets, null, undefined, and garbage strings', async () => {
    const { parseEventTimestamp } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    for (const bad of [
      '2026-02-30T10:00:00.000',
      '2026-02-29T10:00:00.000',
      '1900-02-29T10:00:00.000',
      '2026-12-01T10:00:00.000+25:99',
      '2026-12-01T10:00:00.000+15:00',
      '2026-12-01T10:00:00.000+05:60',
      null,
      undefined,
      '',
      'not-a-timestamp',
    ]) {
      expect(parseEventTimestamp(bad), `Should reject ${String(bad)}`).toEqual({
        date: null,
        isUtc: false,
        dateKey: null,
      });
    }
  });

  it('T2-F3-03: exact Day-0, Day-14, Day-15, and midnight window boundary inclusion/exclusion', async () => {
    const { normalizeUpcomingEventsPayload, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'ended-day-minus-1',
            start: '2026-11-26T10:00:00.000',
            end: '2026-11-27T23:59:59.000',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'ends-midnight-day-0',
            start: '2026-11-27T10:00:00.000',
            end: '2026-11-28T00:00:00.000',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'starts-day-14-late',
            start: '2026-12-12T23:59:59.000',
            end: '2026-12-13T10:00:00.000',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'starts-day-15-midnight',
            start: '2026-12-13T00:00:00.000',
            end: '2026-12-13T10:00:00.000',
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const win = filterUpcomingEventsWindow(cache.events, {
      referenceDate: '2026-11-28',
      now: new Date(2026, 10, 28, 0, 0, 0),
      windowDays: 14,
    });

    const allIncluded = [
      ...win.activeNow,
      ...win.upcoming14d,
      ...win.seasonLong,
      ...win.unscheduled,
    ].map((e) => e.id);

    expect(allIncluded).not.toContain('ended-day-minus-1');
    expect(allIncluded).toContain('ends-midnight-day-0');
    expect(win.upcoming14d.map((e) => e.id)).toContain('starts-day-14-late');
    expect(allIncluded).not.toContain('starts-day-15-midnight');
  });

  it('T2-F3-04 (E7): DST transition dates preserve naive local wall-clock hour while UTC Z and explicit ±HH:MM offsets preserve exact instant', async () => {
    const { parseEventTimestamp } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const springForward = parseEventTimestamp('2026-03-08T14:00:00.000');
    expect(springForward.isUtc).toBe(false);
    expect(springForward.dateKey).toBe('2026-03-08');
    expect(springForward.date.getHours()).toBe(14);

    const fallBack = parseEventTimestamp('2026-11-01T14:00:00.000');
    expect(fallBack.isUtc).toBe(false);
    expect(fallBack.dateKey).toBe('2026-11-01');
    expect(fallBack.date.getHours()).toBe(14);

    const utcGlobal = parseEventTimestamp('2026-12-01T21:00:00.000Z');
    expect(utcGlobal.isUtc).toBe(true);
    expect(utcGlobal.date.getTime()).toBe(Date.parse('2026-12-01T21:00:00.000Z'));

    const tokyoOffset = parseEventTimestamp('2026-06-26T09:00:00.000+09:00');
    expect(tokyoOffset.isUtc).toBe(true);
    expect(tokyoOffset.date.getTime()).toBe(Date.parse('2026-06-26T09:00:00.000+09:00'));

    const nycOffset = parseEventTimestamp('2026-11-01T14:00:00.000-05:00');
    expect(nycOffset.isUtc).toBe(true);
    expect(nycOffset.date.getTime()).toBe(Date.parse('2026-11-01T14:00:00.000-05:00'));
  });

  it('T2-F3-05: seasonLong threshold boundary (21d stays standard, 22d becomes seasonLong, season/go-pass always seasonLong)', async () => {
    const { normalizeUpcomingEventsPayload, filterUpcomingEventsWindow } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'event-21-days',
            eventType: 'event',
            start: '2026-11-28T10:00:00.000',
            end: '2026-12-19T10:00:00.000',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'event-22-days',
            eventType: 'event',
            start: '2026-11-28T10:00:00.000',
            end: '2026-12-20T10:00:00.000',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'short-go-pass',
            eventType: 'go-pass',
            start: '2026-11-28T10:00:00.000',
            end: '2026-12-05T10:00:00.000',
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const win = filterUpcomingEventsWindow(cache.events, {
      referenceDate: '2026-11-28',
      now: new Date(2026, 10, 28, 12, 0, 0),
    });

    expect(win.activeNow.map((e) => e.id)).toContain('event-21-days');
    expect(win.seasonLong.map((e) => e.id)).toEqual(
      expect.arrayContaining(['event-22-days', 'short-go-pass'])
    );
    expect(win.seasonLong.map((e) => e.id)).not.toContain('event-21-days');
  });

  it('T2-F3-06 (E8): normalizeUpcomingEventsPayload handles null/array/corrupt extraData and deduplicates array promocodes', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({ eventID: 'null-extra', extraData: null }),
          makeRawScrapedDuckEvent({ eventID: 'arr-extra', extraData: [] }),
          makeRawScrapedDuckEvent({ eventID: 'str-extra', extraData: 'corrupt' }),
          makeRawScrapedDuckEvent({
            eventID: 'promo-extra',
            extraData: { promocodes: ['CODE1', '<b>CODE1</b>', 'CODE2'] },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    expect(cache.events).toHaveLength(4);
    const promoEv = cache.events.find((e) => e.id === 'promo-extra');
    expect(promoEv.promoCodes).toEqual(['CODE1', 'CODE2']);
  });

  it('T2-F3-07 (E9, E18): upcomingEventsModel stripHtmlSafe & normalization defend against 50 KB ReDoS (<500ms), full E9 XSS parity, and hostile links', async () => {
    const { stripHtmlSafe, normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    // Warm up JIT once before timing
    stripHtmlSafe('<b>warmup</b>');

    const huge = `${'<a '.repeat(17000)}Safe`;
    const start = Date.now();
    const cleaned = stripHtmlSafe(huge);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(500);
    expect(cleaned).toContain('Safe');

    const math = stripHtmlSafe('CP &lt; 1500 &amp; IV &gt; 90% and 0 < x < 5');
    expect(math).toBe('CP < 1500 & IV > 90% and 0 < x < 5');
    expect(stripHtmlSafe('&lt;script&gt;alert(1)&lt;/script&gt;Hello')).toBe('Hello');
    expect(stripHtmlSafe('&lt;b&gt;Bold&lt;/b&gt;')).toBe('Bold');
    expect(stripHtmlSafe('Safe <script>alert(1)')).toBe('Safe');
    expect(stripHtmlSafe('Safe <style>body{display:none}')).toBe('Safe');
    expect(stripHtmlSafe('Safe <!-- unclosed comment')).toBe('Safe');
    expect(stripHtmlSafe('<script>x</script >Clean')).toBe('Clean');
    expect(stripHtmlSafe('<a title="1 > 0">Click</a>')).toBe('Click');
    const controlResult = stripHtmlSafe('A&#1;B&#x80;C&#xD800;D');
    const hasControlOrSurrogate = Array.from(controlResult).some((ch) => {
      const code = ch.charCodeAt(0);
      return (
        (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
        (code >= 0x7f && code <= 0x9f) ||
        (code >= 0xd800 && code <= 0xdfff)
      );
    });
    expect(hasControlOrSurrogate).toBe(false);
    expect(stripHtmlSafe('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'evil-links',
            link: 'javascript:alert(1)',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'cdn-links',
            link: 'https://cdn.leekduck.com/banner.jpg',
          }),
        ],
      },
      { pokedex: pokedexData }
    );
    expect(cache.events.every((e) => e.link === '')).toBe(true);
    expect(JSON.stringify(cache).toLowerCase()).not.toContain('cdn.leekduck.com');
  });
});

// ============================================================================
// F4 — Species Resolution & Meta Enrichment Corner Cases (6 tests)
// ============================================================================
describe('Tier 2 — F4: Species Resolution & Meta Enrichment Corner Cases', () => {
  it('T2-F4-01 (E11): Porygon2 wearing a scarf resolves strictly to #233 (never #137), and Porygon-Z to #474', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'porygon2-costume',
            name: 'Holiday Event',
            extraData: {
              communityday: {
                spawns: [{ name: 'Porygon2 wearing a scarf' }, { name: 'Porygon-Z' }],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const ev = cache.events[0];
    expect(ev.dexIds).toContain(233);
    expect(ev.dexIds).toContain(474);
    expect(ev.dexIds).not.toContain(137);
  });

  it('T2-F4-02 (E11): Meganium (#154) and Yanmega (#469) never trigger false-positive Mega tags, unlike Clefable Super Mega & Mega Metagross', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'mega-substring-guard',
            name: 'Grass & Bug Event',
            extraData: {
              communityday: { spawns: [{ name: 'Meganium' }, { name: 'Yanmega' }] },
            },
          }),
          makeRawScrapedDuckEvent({
            eventID: 'clefable-super-mega',
            name: 'Clefable Super Mega Raid Day',
            eventType: 'raid-day',
            extraData: {},
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const guardEv = cache.events.find((e) => e.id === 'mega-substring-guard');
    expect(guardEv.dexIds).toEqual(expect.arrayContaining([154, 469]));
    expect(guardEv.featuredPokemon.length).toBeGreaterThanOrEqual(2);
    for (const p of guardEv.featuredPokemon) {
      expect(p.variantTags.join(' ').toLowerCase()).not.toMatch(/mega/);
    }

    const clefEv = cache.events.find((e) => e.id === 'clefable-super-mega');
    expect(clefEv.dexIds).toContain(36);
    const clef = clefEv.featuredPokemon.find((p) => p.dexId === 36);
    expect(clef.variantTags.join(' ').toLowerCase()).toMatch(/super[\s-]*mega/i);
  });

  it('T2-F4-03: 3-letter common English words trigger zero false species matches, while Mew (#151) and Muk (#89) match', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'english-words-only',
            name: 'Max Day Go Pass Sun Red One',
            eventType: 'event',
            extraData: {},
          }),
          makeRawScrapedDuckEvent({
            eventID: 'mew-research-day',
            name: 'Mew Research Day',
            eventType: 'research-day',
            extraData: {},
          }),
          makeRawScrapedDuckEvent({
            eventID: 'muk-spotlight',
            name: 'Muk Spotlight Hour',
            eventType: 'pokemon-spotlight-hour',
            extraData: {},
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const byId = Object.fromEntries(cache.events.map((e) => [e.id, e]));
    expect(byId['english-words-only'].dexIds).toEqual([]);
    expect(byId['mew-research-day'].dexIds).toContain(151);
    expect(byId['muk-spotlight'].dexIds).toContain(89);
  });

  it('T2-F4-04 (E11): diacritics, punctuation, gender symbols, parentheticals, and Spinda pattern numbers all resolve', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'tricky-names',
            name: 'Special Names Event',
            extraData: {
              communityday: {
                spawns: [
                  { name: 'Flabébé' },
                  { name: "Farfetch'd" },
                  { name: 'Mr. Mime' },
                  { name: 'Mime Jr.' },
                  { name: 'Spinda 4' },
                  { name: 'Nidoran♀' },
                  { name: 'Nidoran♂' },
                  { name: 'Indeedee (Female)' },
                ],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    expect(cache.events[0].dexIds).toEqual(
      expect.arrayContaining([29, 32, 83, 122, 327, 439, 669, 876])
    );
  });

  it('T2-F4-05 (E12): unannounced placeholder events resolve empty species arrays without errors', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'unannounced-raid-hour',
            name: 'Unannounced Raid Hour',
            eventType: 'raid-hour',
            extraData: {},
          }),
          makeRawScrapedDuckEvent({
            eventID: 'mystery-event',
            name: 'Mystery Event',
            eventType: 'event',
            extraData: {},
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    expect(cache.events).toHaveLength(2);
    for (const ev of cache.events) {
      expect(ev.featuredPokemon).toEqual([]);
      expect(ev.dexIds).toEqual([]);
      expect(ev.familyIds).toEqual([]);
      expect(ev.preEvoIds).toEqual([]);
    }
  });

  it('T2-F4-06: enrichEventWithMeta handles null or empty meta gracefully and never emits cdn.leekduck.com spriteUrl', async () => {
    const { normalizeUpcomingEventsPayload, enrichEventWithMeta } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const cache = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
    });

    const withNull = enrichEventWithMeta(cache.events[0], null, null);
    expect(withNull).toBeTruthy();
    expect(withNull.metaSummary).toBeTruthy();
    expect(withNull.featuredPokemon.length).toBeGreaterThan(0);
    for (const p of withNull.featuredPokemon) {
      expect(Array.isArray(p.metaBadges)).toBe(true);
      expect(p.spriteUrl.toLowerCase()).not.toContain('cdn.leekduck.com');
    }

    const withEmpty = enrichEventWithMeta(cache.events[0], {}, {});
    expect(withEmpty.metaSummary.hasPvpGl).toBe(false);
    expect(withEmpty.metaSummary.hasPvpUl).toBe(false);
    expect(withEmpty.metaSummary.hasPvpMl).toBe(false);
    expect(withEmpty.metaSummary.hasPveTop).toBe(false);
    expect(withEmpty.metaSummary.hasMaxMeta).toBe(false);
    expect(withEmpty.featuredPokemon.length).toBeGreaterThan(0);
    for (const p of withEmpty.featuredPokemon) {
      expect(p.metaBadges).toEqual([]);
      expect(p.spriteUrl.toLowerCase()).not.toContain('cdn.leekduck.com');
    }
  });
});

// ============================================================================
// F5 — Persistent Store Corruption, Quota & FSM Edge Cases (6 tests)
// ============================================================================
describe('Tier 2 — F5: Persistent Store Corruption, Quota & FSM Edge Cases', () => {
  it('T2-F5-01 (E2): corrupted truncated JSON in localStorage falls back cleanly to bundled snapshot', async () => {
    activeBrowserEnv = installMockBrowserEnv({
      initialStorage: { pogo_upcoming_events_v1: '{"__v":1,"data":BROKEN' },
    });
    const { upcomingEventsStore } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    expect(() => upcomingEventsStore.reloadFromStorage()).not.toThrow();
    const snap = upcomingEventsStore.getSnapshot();
    expect(snap.isLiveSynced).toBe(false);
    expect(snap.events.length).toBeGreaterThan(0);
  });

  it('T2-F5-02 (E2): structurally invalid storage envelopes are rejected cleanly in favor of bundled snapshot', async () => {
    const { upcomingEventsStore } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    for (const badEnvelope of [
      JSON.stringify({ __v: 1, data: { schemaVersion: 99, events: 'not-array' } }),
      JSON.stringify({ __v: 1, data: { schemaVersion: 1, events: [] } }),
      JSON.stringify({ __v: 2, data: { schemaVersion: 1, events: [{ id: 'x' }] } }),
    ]) {
      if (activeBrowserEnv) activeBrowserEnv.restore();
      activeBrowserEnv = installMockBrowserEnv({
        initialStorage: { pogo_upcoming_events_v1: badEnvelope },
      });
      upcomingEventsStore.reloadFromStorage();
      const snap = upcomingEventsStore.getSnapshot();
      expect(snap.isLiveSynced).toBe(false);
      expect(snap.events.length).toBeGreaterThan(0);
    }
  });

  it('T2-F5-03: QuotaExceededError during commitSyncedUpcomingEvents updates memory safely and records lastWriteError', async () => {
    activeBrowserEnv = installMockBrowserEnv({
      initialStorage: {},
      throwQuotaOnSet: true,
    });
    const {
      upcomingEventsStore,
      commitSyncedUpcomingEvents,
      normalizeUpcomingEventsPayload,
    } = await loadProjectModule('src/models/events/upcomingEventsModel.js');

    const syncedPayload = normalizeUpcomingEventsPayload(FIXTURE_DEC_CD_RECAP_2026, {
      pokedex: pokedexData,
      syncedAt: '2026-11-28T22:00:00.000Z',
      isLiveSynced: true,
    });

    expect(() => commitSyncedUpcomingEvents(syncedPayload)).not.toThrow();
    expect(upcomingEventsStore.getSnapshot().isLiveSynced).toBe(true);
    expect(upcomingEventsStore.getLastWriteError()).toBeTruthy();
  });

  it('T2-F5-04: upcomingEventsSyncReducer ignores duplicate START_SYNC while syncing (same reference)', async () => {
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );

    const syncing = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, { type: 'START_SYNC' });
    const duplicate = upcomingEventsSyncReducer(syncing, { type: 'START_SYNC' });
    expect(Object.is(duplicate, syncing)).toBe(true);
  });

  it('T2-F5-05: DISMISS_MESSAGE mid-flight keeps syncing status and unknown/null actions return state unchanged', async () => {
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );

    const syncing = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, { type: 'START_SYNC' });
    const dismissedMidFlight = upcomingEventsSyncReducer(syncing, { type: 'DISMISS_MESSAGE' });
    expect(dismissedMidFlight.status).toBe('syncing');

    expect(upcomingEventsSyncReducer(syncing, { type: 'UNKNOWN_EVENT' })).toEqual(syncing);
    expect(upcomingEventsSyncReducer(syncing, null)).toEqual(syncing);
  });

  it('T2-F5-06: preserves lastSyncedAt across SYNC_ERROR, SYNC_OFFLINE, and DISMISS_MESSAGE after prior success', async () => {
    const { INITIAL_UPCOMING_SYNC_STATE, upcomingEventsSyncReducer } = await loadProjectModule(
      'src/models/machines/upcomingEventsSyncMachine.js'
    );

    const ts = '2026-11-28T20:00:00.000Z';
    let s = upcomingEventsSyncReducer(INITIAL_UPCOMING_SYNC_STATE, { type: 'START_SYNC' });
    s = upcomingEventsSyncReducer(s, {
      type: 'SYNC_SUCCESS',
      message: 'OK',
      syncedAt: ts,
      lastSyncedAt: ts,
    });
    s = upcomingEventsSyncReducer(s, { type: 'START_SYNC' });
    s = upcomingEventsSyncReducer(s, { type: 'SYNC_ERROR', message: 'Timeout' });
    expect(s.lastSyncedAt).toBe(ts);

    s = upcomingEventsSyncReducer(s, { type: 'SYNC_OFFLINE', message: 'Offline' });
    expect(s.lastSyncedAt).toBe(ts);

    s = upcomingEventsSyncReducer(s, { type: 'DISMISS_MESSAGE' });
    expect(s.status).toBe('idle');
    expect(s.lastSyncedAt).toBe(ts);
  });
});

// ============================================================================
// F6 — Tag Linter, Keyword Disambiguation & Cross-Event Prefix Boundaries (8 tests)
// ============================================================================
describe('Tier 2 — F6: Tag Linter, Keyword Disambiguation & Cross-Event Prefix Boundaries', () => {
  it('T2-F6-01 (E6): TBA null-date events derive year from ID or referenceDate fallback without null/undefined/NaN', async () => {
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
            eventID: 'raidhour20261125',
            name: 'Deoxys Raid Hour',
            eventType: 'raid-hour',
            start: null,
            end: null,
          }),
          makeRawScrapedDuckEvent({
            eventID: 'mystery-tba',
            name: 'Mystery Event',
            eventType: 'event',
            start: null,
            end: null,
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const fromId = generateEventTagSuggestions(cache.events.find((e) => e.id === 'raidhour20261125'));
    expect(fromId.presets.namespace.tag).toContain('26');
    assertZeroLintErrors(fromId);

    const yearless = generateEventTagSuggestions(cache.events.find((e) => e.id === 'mystery-tba'), {
      referenceDate: '2027-03-15',
    });
    expect(yearless.presets.namespace.tag).toContain('27');
    expect(yearless.presets.compact.tag).toContain('27');
    for (const key of ['community', 'compact', 'namespace']) {
      expect(yearless.presets[key].tag).not.toMatch(/null|undefined|nan/i);
    }
    assertZeroLintErrors(yearless);
  });

  it('T2-F6-02 (E15): reserved PoGO keywords never produce NATIVE_KEYWORD_COLLISION or numeric-operator collisions', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const trickyTitles = [
      { id: 'kw-rocket', name: 'Rocket Shadow Raid', eventType: 'team-go-rocket' },
      { id: 'kw-raid', name: 'Raid Battles', eventType: 'raid-battles' },
      { id: 'kw-gbl', name: 'GBL Weekend', eventType: 'go-battle-league' },
      { id: 'kw-showcase', name: 'XXL Showcase', eventType: 'pokestop-showcase' },
      { id: 'kw-gmax', name: 'Gigantamax Snorlax', eventType: 'max-battles' },
      { id: 'kw-mega', name: 'Mega Event', eventType: 'event' },
      { id: 'kw-age', name: 'Age Year Count Shiny Shadow Hatched', eventType: 'event' },
    ];

    const cache = normalizeUpcomingEventsPayload(
      {
        events: trickyTitles.map((t) =>
          makeRawScrapedDuckEvent({ eventID: t.id, name: t.name, eventType: t.eventType })
        ),
      },
      { pokedex: pokedexData }
    );

    expect(cache.events).toHaveLength(trickyTitles.length);
    for (const ev of cache.events) {
      const res = generateEventTagSuggestions(ev);
      assertZeroLintErrors(res);
      for (const presetKey of ['community', 'compact', 'namespace']) {
        expect(res.presets[presetKey].tag).not.toMatch(/^(?:mega|age|year|count|maxmove|maxguard|maxspirit)\d+/i);
      }
    }
  });

  it('T2-F6-03 (E15): full 22+ event-pattern EV-* cross-event prefix-overlap matrix produces 0 errors and 0 warnings', async () => {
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

    const evTags = cache.events.map((ev) => ({
      id: ev.id,
      nsTag: generateEventTagSuggestions(ev).presets.namespace.tag,
    }));
    expect(evTags).toHaveLength(ALL_22_EVENT_TYPE_FIXTURES.length);

    for (let i = 0; i < evTags.length; i++) {
      const peers = [
        ...DEFAULT_ENABLED_TAG_NAMES,
        ...evTags.filter((_, idx) => idx !== i).map((x) => x.nsTag),
      ];
      const check = lintTagName(evTags[i].nsTag, peers);
      expect(check.errors, `Error on ${evTags[i].id} (${evTags[i].nsTag})`).toEqual([]);
      expect(check.warnings, `Warning on ${evTags[i].id} (${evTags[i].nsTag})`).toEqual([]);
    }
  });

  it('T2-F6-04: ultra-long species names produce <= 12 char trimmed pokemonNicknames', async () => {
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
            eventID: 'long-names-2026',
            name: 'Long Species Festival',
            eventType: 'community-day',
            extraData: {
              communityday: {
                spawns: [
                  { name: 'Crabominable' },
                  { name: 'Basculegion' },
                  { name: 'Poltchageist' },
                  { name: 'Alolan Sandshrew' },
                  { name: 'Gigantamax Centiskorch' },
                  { name: 'Fletchinder' },
                ],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const res = generateEventTagSuggestions(cache.events[0]);
    expect(res.pokemonNicknames.length).toBeGreaterThan(0);
    for (const entry of res.pokemonNicknames) {
      expect(entry.nickname.length).toBeLessThanOrEqual(12);
      expect(entry.nickname).toBe(entry.nickname.trim());
      expect(entry.length).toBe(entry.nickname.length);
    }
  });

  it('T2-F6-05: disabled tags in custom tagMap are excluded from recommendedTaxonomyTags while renamed tags keep canonical colors', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const customTagMap = createCustomTagMap({
      op_evocd: { name: 'My-CD-Queue', enabled: true },
      ev_global: { enabled: false },
    });

    const cdRaw = ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'cd-regular').event;
    const cache = normalizeUpcomingEventsPayload({ events: [cdRaw] }, { pokedex: pokedexData });
    const res = generateEventTagSuggestions(cache.events[0], { tagMap: customTagMap });

    expect(res.recommendedTaxonomyTags.some((r) => r.tagId === 'ev_global')).toBe(false);
    const evoRec = res.recommendedTaxonomyTags.find((r) => r.tagId === 'op_evocd');
    expect(evoRec).toBeTruthy();
    expect(evoRec.tagName).toBe('My-CD-Queue');
    expect(evoRec.hashQuery).toBe('#my-cd-queue');
    expect(evoRec.color).toBe(TAG_DEFINITION_BY_ID.op_evocd.color);
  });

  it('T2-F6-06: custom user tagMap colliding with generated candidate disambiguates or avoids silent unflagged duplicate errors', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const collidingMap = createCustomTagMap({
      ev_global: { name: 'EV-CD26', enabled: true },
    });
    const enabledNames = Object.values(collidingMap)
      .filter((t) => t.enabled)
      .map((t) => t.name);

    const cdRaw = ALL_22_EVENT_TYPE_FIXTURES.find((f) => f.key === 'cd-regular').event;
    const cache = normalizeUpcomingEventsPayload({ events: [cdRaw] }, { pokedex: pokedexData });
    const res = generateEventTagSuggestions(cache.events[0], {
      preset: 'namespace',
      tagMap: collidingMap,
    });

    const check = lintTagName(res.presets.namespace.tag, enabledNames);
    expect(check.errors).toEqual([]);
    expect(res.presets.namespace.lint.errors).toEqual([]);
  });

  it('T2-F6-07: hostile operator-laden event title strips all FORBIDDEN_TAG_CHAR_REGEX characters and passes lint', async () => {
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
            eventID: 'hostile-title-2026',
            name: 'Pokémon & Friends: 100% #1! @Home <Go> +Bonus | Raid',
            eventType: 'event',
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const res = generateEventTagSuggestions(cache.events[0]);
    assertZeroLintErrors(res);
    for (const k of ['community', 'compact', 'namespace']) {
      expect(res.presets[k].tag).not.toMatch(/[&|,;:!@#<>=+]/);
    }
  });

  it('T2-F6-08: across all 22+ event types, recommendedTaxonomyTags never emits invented tag IDs', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { generateEventTagSuggestions } = await loadProjectModule(
      'src/models/events/eventTagGenerator.js'
    );

    const banned = new Set([
      'OP-Xfer2x',
      'OP-Rocket',
      'OP-Showcase',
      'op_xfer2x',
      'op_rocket',
      'op_showcase',
    ]);

    const cache = normalizeUpcomingEventsPayload(
      { events: ALL_22_EVENT_TYPE_FIXTURES.map((f) => f.event) },
      { pokedex: pokedexData }
    );

    expect(cache.events).toHaveLength(ALL_22_EVENT_TYPE_FIXTURES.length);
    let totalInspectedRecs = 0;
    for (const ev of cache.events) {
      const res = generateEventTagSuggestions(ev);
      totalInspectedRecs += res.recommendedTaxonomyTags.length;
      for (const rec of res.recommendedTaxonomyTags) {
        expect(banned.has(rec.tagId)).toBe(false);
        expect(banned.has(rec.tagName)).toBe(false);
        expect(TAG_DEFINITION_BY_ID[rec.tagId]).toBeTruthy();
      }
    }
    expect(totalInspectedRecs).toBeGreaterThan(0);
  });
});

// ============================================================================
// F7 — Transfer-Safe Search String Safety Traps & Edge Cases (8 tests)
// ============================================================================
describe('Tier 2 — F7: Transfer-Safe Search String Safety Traps & Edge Cases', () => {
  it('T2-F7-01 (E12): zero-species placeholder event omits species-scoped recipes and NEVER falls back to 1-9', async () => {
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
            eventID: 'placeholder-empty',
            name: 'Unannounced Mystery Event',
            eventType: 'event',
            extraData: {},
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'upcoming' },
      { primaryTag: 'MystEv 26', referenceDate: '2026-12-01' }
    );

    assertAllRecipesValid(recipes);
    expect(recipes.length).toBeGreaterThan(0);
    const ids = new Set(recipes.map((r) => r.id));
    expect(ids.has('event-tag-lookup')).toBe(true);
    for (const omitted of [
      'featured-species',
      'hundo-high-iv',
      'pvp-iv-check',
      'exclusive-move-evolve',
      'safe-cleanup',
      'boss-2x-xfer-prep',
    ]) {
      expect(ids.has(omitted), `Should omit "${omitted}" on empty-species event`).toBe(false);
    }
    for (const r of recipes) {
      expect(r.query).not.toMatch(/(?:^|[&,])1-9(?:$|[&,])/);
    }
  });

  it('T2-F7-02 (E13): scarce pseudo-legendary wild CD omits self-contradictory rareSpecies exclusions while sweeping trash & shielding all 24 grails in pogoBoxSimulator', async () => {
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
      { untaggedOnly: true, referenceDate: '2026-12-13' }
    );

    assertAllRecipesValid(recipes);
    const cleanup = recipes.find((r) => r.id === 'safe-cleanup');
    expect(cleanup).toBeTruthy();
    expect(cleanup.isTrash).toBe(true);
    expect(cleanup.query).not.toContain('!624');
    expect(cleanup.query).not.toContain('!885');
    expect(cleanup.query).not.toContain('!996');
    expect(cleanup.query).toContain('@3mov');
    expect(cleanup.query).toContain('!favorite');
    expect(cleanup.query).toContain('!shiny');
    expect(cleanup.query).toContain('!background');
    expect(cleanup.query).toContain('!legendary');
    expect(cleanup.query).toContain('!shadow');
    expect(cleanup.query).toContain('!maxmove1-');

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
      const matchedIds = new Set(evaluatePogoBox(box, cleanup.query).map((m) => m.id));
      for (const gid of grailIds) {
        expect(matchedIds.has(gid), `Grail casualty ${gid} in E13 wild CD cleanup`).toBe(false);
      }
      for (const tid of trashIds) {
        expect(matchedIds.has(tid), `Missed expendable wild trash ${tid} in E13 cleanup`).toBe(
          true
        );
      }
    }
  });

  it('T2-F7-03 (E13): scarce egg/research exclusive events NEVER emit isTrash safe-cleanup', async () => {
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
            eventID: 'larvesta-hatch-day',
            name: 'Larvesta Hatch Day',
            eventType: 'hatch-day',
            extraData: { generic: { hasSpawns: false, hasFieldResearchTasks: false } },
          }),
          makeRawScrapedDuckEvent({
            eventID: 'salandit-research-day',
            name: 'Salandit Research Day',
            eventType: 'research-day',
            extraData: { generic: { hasSpawns: false, hasFieldResearchTasks: true } },
          }),
        ],
        eggs: [
          { name: 'Larvesta', eggType: '5 km', canBeShiny: true },
          { name: 'Tinkatink', eggType: '10 km', canBeShiny: true },
        ],
        research: [
          { text: 'Catch 3 Pokémon', type: 'event', rewards: [{ name: 'Salandit', canBeShiny: true }] },
        ],
      },
      { pokedex: pokedexData }
    );

    expect(cache.events).toHaveLength(2);
    for (const ev of cache.events) {
      expect(ev.dexIds.length, `Expected resolved species for ${ev.id}`).toBeGreaterThan(0);
      const recipes = buildUpcomingEventSearchStrings(
        { ...ev, status: 'active' },
        { referenceDate: '2026-12-01' }
      );
      assertAllRecipesValid(recipes);
      expect(recipes.some((r) => r.isTrash), `Event ${ev.id} must NOT emit isTrash`).toBe(false);
    }
  });

  it('T2-F7-04 (E14): boss-only Raid, Shadow Raid, and Max Battle events never emit isTrash and emit all 12 shields on boss-2x-xfer-prep verified in pogoBoxSimulator', async () => {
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
            eventID: 'regidrago-raid-hour',
            name: 'Regidrago Raid Hour',
            eventType: 'raid-hour',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'shadow-tornadus-raids',
            name: 'Shadow Tornadus (Incarnate Forme) in Shadow Raids',
            eventType: 'raid-battles',
          }),
          makeRawScrapedDuckEvent({
            eventID: 'gmax-snorlax-day',
            name: 'Gigantamax Snorlax Max Battle Day',
            eventType: 'max-battles',
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const REQUIRED_BOSS_SHIELDS = [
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
    ];

    expect(cache.events).toHaveLength(3);
    for (const ev of cache.events) {
      expect(ev.dexIds.length).toBeGreaterThan(0);
      const recipes = buildUpcomingEventSearchStrings(
        { ...ev, status: 'active' },
        { referenceDate: '2026-12-02' }
      );
      assertAllRecipesValid(recipes);
      expect(recipes.some((r) => r.isTrash)).toBe(false);
      const prep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
      expect(prep).toBeTruthy();
      expect(prep.actionMode).toBe('review');
      expect(prep.isTrash).toBe(false);
      expect(prep.tagSuggestion).toBeTruthy();
      expect(prep.tagSuggestion).not.toMatch(/^#/);

      for (const shield of REQUIRED_BOSS_SHIELDS) {
        expect(prep.query, `${ev.id} boss-2x-xfer-prep missing "${shield}"`).toContain(shield);
      }

      const dex = ev.dexIds[0];
      const bossBox = [
        createMockMon({ id: 'boss-expendable', dex, atk: 10, def: 10, hp: 10 }),
        createMockMon({ id: 'boss-fav', dex, atk: 10, def: 10, hp: 10, favorite: true }),
        createMockMon({ id: 'boss-shiny', dex, atk: 10, def: 10, hp: 10, shiny: true }),
        createMockMon({ id: 'boss-locbg', dex, atk: 10, def: 10, hp: 10, locationbackground: true }),
        createMockMon({ id: 'boss-profbg', dex, atk: 10, def: 10, hp: 10, profilebackground: true }),
        createMockMon({ id: 'boss-lucky', dex, atk: 12, def: 12, hp: 12, lucky: true }),
        createMockMon({ id: 'boss-2mov', dex, atk: 10, def: 10, hp: 10, hasSecondMove: true }),
        createMockMon({ id: 'boss-legacy', dex, atk: 10, def: 10, hp: 10, legacyMove: true }),
        createMockMon({ id: 'boss-adv', dex, atk: 10, def: 10, hp: 10, adventureeffect: true }),
        createMockMon({ id: 'boss-fusion', dex, atk: 10, def: 10, hp: 10, fusion: true }),
        createMockMon({ id: 'boss-buddy', dex, atk: 10, def: 10, hp: 10, buddy: 1 }),
        createMockMon({ id: 'boss-xl', dex, atk: 10, def: 10, hp: 10, candyxl: true }),
        createMockMon({ id: 'boss-xxl', dex, atk: 10, def: 10, hp: 10, xxl: true }),
        createMockMon({ id: 'boss-dist', dex, atk: 10, def: 10, hp: 10, distance: 150 }),
        createMockMon({ id: 'boss-3star', dex, atk: 14, def: 14, hp: 13 }),
      ];
      expect(evaluatePogoBox(bossBox, prep.query).map((m) => m.id)).toEqual(['boss-expendable']);
    }
  });

  it('T2-F7-05: anti-trap invariants across all 22+ event patterns (zero !@special on evo, zero !mega, zero +#, zero !IV, zero !@3mov in trash)', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const cache = normalizeUpcomingEventsPayload(
      { events: ALL_22_EVENT_TYPE_FIXTURES.map((f) => f.event) },
      { pokedex: pokedexData }
    );

    expect(cache.events).toHaveLength(ALL_22_EVENT_TYPE_FIXTURES.length);
    let totalRecipes = 0;
    for (const ev of cache.events) {
      const recipes = buildUpcomingEventSearchStrings(
        { ...ev, status: 'active' },
        { primaryTag: 'EV-Test26', referenceDate: '2026-12-01' }
      );
      totalRecipes += recipes.length;
      assertAllRecipesValid(recipes);
    }
    expect(totalRecipes).toBeGreaterThan(0);
  });

  it('T2-F7-06: disabled operational and trade tags cleanly omit dependent recipes without unguarded fallback', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const disabledMap = createCustomTagMap({
      op_2xxfer: { enabled: false },
      tr_spec: { enabled: false },
      tr_mirror: { enabled: false },
      tr_dist: { enabled: false },
    });

    const partialTradeMap = createCustomTagMap({
      tr_spec: { name: 'SpecBox', enabled: true },
      tr_mirror: { enabled: false },
      tr_dist: { enabled: false },
    });

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'bonus-xfer-trade',
            name: 'Transfer & Trade Event',
            eventType: 'event',
            extraData: {
              communityday: {
                spawns: [{ name: 'Wimpod' }],
                bonuses: [
                  { text: '2× Transfer Candy' },
                  { text: '2 Special Trades per day' },
                ],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const omitted = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { tagMap: disabledMap, referenceDate: '2026-12-01' }
    );
    assertAllRecipesValid(omitted);
    expect(omitted.find((r) => r.id === 'bonus-2x-xfer')).toBeUndefined();
    expect(omitted.find((r) => r.id === 'bonus-trades')).toBeUndefined();

    const partial = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { tagMap: partialTradeMap, referenceDate: '2026-12-01' }
    );
    assertAllRecipesValid(partial);
    const trades = partial.find((r) => r.id === 'bonus-trades');
    expect(trades).toBeTruthy();
    expect(trades.query).toBe('#specbox&!traded&!shadow&!fusion');
  });

  it('T2-F7-07: untaggedOnly false omits !# cleanly and unscheduled status omits age tokens cleanly', async () => {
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
            eventID: 'unscheduled-wimpod',
            name: 'Wimpod Spotlight Hour',
            eventType: 'pokemon-spotlight-hour',
            start: null,
            end: null,
            extraData: { spotlight: { name: 'Wimpod', canBeShiny: true } },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const withoutUntagged = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'unscheduled' },
      { untaggedOnly: false, referenceDate: '2026-12-01' }
    );
    assertAllRecipesValid(withoutUntagged);
    expect(withoutUntagged.length).toBeGreaterThan(0);
    const nonTrashWithoutUntagged = withoutUntagged.filter((r) => !r.isTrash);
    expect(nonTrashWithoutUntagged.length).toBeGreaterThan(0);
    for (const r of nonTrashWithoutUntagged) {
      expect(r.query).not.toContain('!#');
    }
    for (const r of withoutUntagged) {
      expect(r.query).not.toMatch(/\bage\d/i);
    }

    const withUntagged = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'unscheduled' },
      { untaggedOnly: true, referenceDate: '2026-12-01' }
    );
    assertAllRecipesValid(withUntagged);
    expect(withUntagged.find((r) => r.id === 'featured-species').query).toContain('!#');
  });

  it('T2-F7-08: 25-family December CD Recap stress test stays strictly < 4000 chars with 0 errors and 0 warnings', async () => {
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const twentyFiveSpecies = [
      'Grookey', 'Pawniard', 'Dreepy', 'Frigibax', 'Jangmo-o',
      'Vulpix', 'Scorbunny', 'Sobble', 'Tinkatink', 'Lechonk',
      'Deino', 'Gible', 'Zorua', 'Nickit', 'Piplup',
      'Sprigatito', 'Fuecoco', 'Quaxly', 'Ralts', 'Totodile',
      'Vanillite', 'Solosis', 'Rookidee', 'Pikipek', 'Flabébé',
    ];

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'mega-recap-25-families',
            name: 'December Community Day 2026',
            eventType: 'community-day',
            start: '2026-12-12T14:00:00.000',
            end: '2026-12-13T17:00:00.000',
            extraData: {
              communityday: {
                spawns: twentyFiveSpecies.map((name) => ({ name })),
                bonuses: [{ text: '2× Catch XP' }],
              },
            },
          }),
        ],
      },
      { pokedex: pokedexData }
    );

    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { untaggedOnly: true, primaryTag: 'EV-DecCD26', referenceDate: '2026-12-13' }
    );

    expect(recipes.length).toBeGreaterThanOrEqual(5);
    assertAllRecipesValid(recipes);
    for (const r of recipes) {
      expect(r.query.length).toBeLessThan(4000);
      expect(validateSearchString(r.query, { isTrashContext: r.isTrash })).toMatchObject({
        valid: true,
        errors: [],
        warnings: [],
      });
    }
  });
});

// ============================================================================
// F8 — Network Failure, Partial Degradation & Abort Boundaries (6 tests)
// ============================================================================
describe('Tier 2 — F8: Network Failure, Partial Degradation & Abort Boundaries', () => {
  it('T2-F8-01 (E4): events.min.json HTTP 500 or 404 rejects with descriptive Error and leaves store untouched', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );
    const { upcomingEventsStore } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );

    const before = upcomingEventsStore.getSnapshot();
    for (const status of [500, 404]) {
      const fetchImpl = createMockFetchForScrapedDuck({
        failEndpoints: { events: { status, statusText: 'Server Error' } },
      });
      await expect(fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData })).rejects.toThrow();
    }
    expect(Object.is(upcomingEventsStore.getSnapshot(), before)).toBe(true);
  });

  it('T2-F8-02 (E4): events.min.json returning non-array JSON rejects cleanly', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    for (const rawBody of [{ error: 'rate limit' }, null, 'oops']) {
      const fetchImpl = createMockFetchForScrapedDuck({
        failEndpoints: { events: { rawBody } },
      });
      await expect(fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData })).rejects.toThrow();
    }
  });

  it('T2-F8-03 (E3): partial failure of all 4 companion feeds degrades gracefully while events.min.json succeeds', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
      failEndpoints: {
        raids: { status: 500 },
        research: { rawBody: { bad: true } },
        eggs: { throwError: new TypeError('Failed to fetch') },
        rocketLineups: { status: 404 },
      },
    });

    const result = await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });
    expect(result.isLiveSynced).toBe(true);
    expect(result.events).toHaveLength(1);
    expect(result.companionFeeds.raids).toEqual([]);
    expect(result.companionFeeds.research).toEqual([]);
    expect(result.companionFeeds.eggs).toEqual([]);
    expect(result.companionFeeds.rocketLineups).toEqual([]);
  });

  it('T2-F8-04 (E4): timeoutMs aborts stalled fetch cleanly within < 500ms', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    const fetchImpl = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
      delayMs: 5000,
    });

    const start = Date.now();
    await expect(
      fetchLiveUpcomingEvents({ fetchImpl, timeoutMs: 25, pokedex: pokedexData })
    ).rejects.toThrow();
    expect(Date.now() - start).toBeLessThan(500);
  });

  it('T2-F8-05 (E5): external AbortController (pre-aborted and mid-flight abort) rejects cleanly', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    const preAborted = new AbortController();
    preAborted.abort();
    const fetch1 = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
    });
    await expect(
      fetchLiveUpcomingEvents({ fetchImpl: fetch1, signal: preAborted.signal, pokedex: pokedexData })
    ).rejects.toThrow();

    const midFlight = new AbortController();
    const fetch2 = createMockFetchForScrapedDuck({
      events: FIXTURE_DEC_CD_RECAP_2026.events,
      delayMs: 2000,
    });
    setTimeout(() => midFlight.abort(), 15);
    await expect(
      fetchLiveUpcomingEvents({ fetchImpl: fetch2, signal: midFlight.signal, pokedex: pokedexData })
    ).rejects.toThrow();
  });

  it('T2-F8-06 (E9, E18): live network payload strips cdn.leekduck.com images, javascript: links, and HTML bonuses', async () => {
    const { fetchLiveUpcomingEvents } = await loadProjectModule(
      'src/services/upcomingEventsService.js'
    );

    const fetchImpl = createMockFetchForScrapedDuck({
      events: [
        makeRawScrapedDuckEvent({
          eventID: 'hostile-live-ev',
          name: '<script>alert(1)</script>Live Event',
          link: 'javascript:alert(1)',
          image: 'https://cdn.leekduck.com/evil.jpg',
          extraData: {
            communityday: {
              spawns: [{ name: 'Grookey', image: 'https://cdn.leekduck.com/g.png' }],
              bonuses: [{ text: '<b>2&times; Stardust</b>' }],
            },
          },
        }),
      ],
    });

    const result = await fetchLiveUpcomingEvents({ fetchImpl, pokedex: pokedexData });
    expect(result.events[0].name).toBe('Live Event');
    expect(result.events[0].link).toBe('');
    expect(result.events[0].bonuses[0].text).toBe('2× Stardust');
    expect(JSON.stringify(result).toLowerCase()).not.toContain('cdn.leekduck.com');
  });
});

// ============================================================================
// F9 — Controller Negative, Empty & Offline Guard Boundaries (5 tests)
// ============================================================================
describe('Tier 2 — F9: Controller Negative, Empty & Offline Guard Boundaries', () => {
  it('T2-F9-01: useUpcomingEventsController handles empty pokemonList, null tagMap, and null referenceDate without throwing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );

    const result = renderHookValue(useUpcomingEventsController, {
      pokemonList: [],
      tagMap: null,
      untaggedOnly: false,
      referenceDate: null,
      bufferMode: 'evening-safe',
    });

    const buckets = extractControllerBuckets(result);
    expect(Array.isArray(buckets.activeNow)).toBe(true);
    expect(Array.isArray(buckets.upcoming14d)).toBe(true);
    expect(result.tagsByEventId).toBeTruthy();
    expect(result.searchStringsByEventId).toBeTruthy();
  });

  it('T2-F9-02: far-future referenceDate 2099-01-01 yields empty activeNow and upcoming14d without throwing', async () => {
    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );

    const result = renderHookValue(useUpcomingEventsController, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2099-01-01',
      bufferMode: 'evening-safe',
    });

    const buckets = extractControllerBuckets(result);
    expect(buckets.activeNow).toEqual([]);
    expect(buckets.upcoming14d).toEqual([]);
  });

  it('T2-F9-03 (E1): offline guard checks navigator.onLine false and dispatches SYNC_OFFLINE', () => {
    const ctrlSource = readRepoFile('src/controllers/events/useUpcomingEventsController.js');
    expect(ctrlSource).toMatch(/navigator\??\.onLine\s*===\s*false|!\s*navigator\??\.onLine/);
    expect(ctrlSource).toContain('SYNC_OFFLINE');
  });

  it('T2-F9-04: ESLint react-hooks compliance — balanced useMemo deps contain zero optional chaining and panelRef returns runnable cleanup', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const ctrlSource = readRepoFile('src/controllers/events/useUpcomingEventsController.js');
    expect(ctrlSource).toContain('AbortController');
    expect(ctrlSource).toMatch(/\.abort\s*\(/);
    expect(ctrlSource).toMatch(/return\s*(?:\(\s*\)\s*=>|function\b|[a-zA-Z_$][\w$]*)/);

    const depArrays = extractUseMemoDepArrays(ctrlSource);
    expect(depArrays.length).toBeGreaterThan(0);
    for (const depArr of depArrays) {
      expect(depArr, `Optional chaining in useMemo deps: ${depArr}`).not.toContain('?.');
    }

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
    expect(typeof result.panelRef).toBe('function');
    const cleanup = result.panelRef({});
    expect(typeof cleanup).toBe('function');
    expect(() => cleanup()).not.toThrow();
  });

  it('T2-F9-05: handles malformed/invalid referenceDate and missing optional arguments cleanly without throwing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { useUpcomingEventsController } = await loadProjectModule(
      'src/controllers/events/useUpcomingEventsController.js'
    );

    for (const badDate of ['not-a-date', '2026-02-30', '']) {
      const res = renderHookValue(useUpcomingEventsController, {
        pokemonList: pokedexData,
        referenceDate: badDate,
      });
      const buckets = extractControllerBuckets(res);
      expect(Array.isArray(buckets.activeNow)).toBe(true);
      expect(Array.isArray(buckets.upcoming14d)).toBe(true);
      expect(extractSyncState(res)?.status).toBe('idle');
    }

    const noArgs = renderHookValue(useUpcomingEventsController, {});
    expect(Array.isArray(extractControllerBuckets(noArgs).activeNow)).toBe(true);
    expect(extractSyncState(noArgs)?.status).toBe('idle');
  });
});

// ============================================================================
// F10 — UI Edge-Case SSR & A11y Safety Boundaries (5 tests)
// ============================================================================
describe('Tier 2 — F10: UI Edge-Case SSR & A11y Safety Boundaries', () => {
  it('T2-F10-01 (E6, E12): UpcomingEventsPanel SSR renders bundled TBA event cleanly with Schedule TBA and no empty search inputs', async () => {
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

    expect(html).toMatch(/Schedule TBA/i);
    // Search recipe readonly inputs should be present and never render empty value=""
    const readonlyInputs = html.match(/<input[^>]*readOnly[^>]*>/gi) || [];
    expect(readonlyInputs.length).toBeGreaterThan(0);
    for (const inputTag of readonlyInputs) {
      expect(inputTag).not.toMatch(/value=""/);
    }
  });

  it('T2-F10-02 (E14): boss-2x-xfer-prep rendered through UpcomingEventsPanel and SearchRecipeCard never emits ## double-hash', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );
    const { default: SearchRecipeCard } = await loadProjectModule(
      'src/views/shared/SearchRecipeCard.jsx'
    );
    const { normalizeUpcomingEventsPayload } = await loadProjectModule(
      'src/models/events/upcomingEventsModel.js'
    );
    const { buildUpcomingEventSearchStrings } = await loadProjectModule(
      'src/models/events/eventSearchBuilder.js'
    );

    const customTagMap = createCustomTagMap({ op_2xxfer: { name: 'Bin2x', enabled: true } });

    const panelHtml = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: customTagMap,
      untaggedOnly: true,
      referenceDate: '2026-11-28',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });
    expect(panelHtml).not.toContain('##');

    const cache = normalizeUpcomingEventsPayload(
      {
        events: [
          makeRawScrapedDuckEvent({
            eventID: 'clefable-raid-day-check',
            name: 'Clefable Super Mega Raid Day',
            eventType: 'raid-day',
          }),
        ],
      },
      { pokedex: pokedexData }
    );
    const recipes = buildUpcomingEventSearchStrings(
      { ...cache.events[0], status: 'active' },
      { tagMap: customTagMap, referenceDate: '2026-11-28' }
    );
    const prep = recipes.find((r) => r.id === 'boss-2x-xfer-prep');
    expect(prep).toBeTruthy();

    const cardHtml = renderComponentHtml(SearchRecipeCard, {
      badge: prep.badge,
      title: prep.title,
      tagSuggestion: prep.tagSuggestion,
      subtitle: prep.subtitle,
      searchString: prep.query,
      speciesIds: prep.speciesIds,
      onLoadToBar: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });
    expect(cardHtml).toContain('#Bin2x');
    expect(cardHtml).not.toContain('##');
  });

  it('T2-F10-03 (E18): SSR markup renders zero empty href="", zero javascript: links, zero cdn.leekduck.com URLs, and UpcomingEventCard conditionally guards event.link', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );
    const cardSource = readRepoFile('src/views/events/UpcomingEventCard.jsx');
    expect(cardSource).toMatch(
      /(?:(?:event\??\.link|\b[a-zA-Z_$][\w$]*(?:link|url)\b|\blink\b|\burl\b)[^;\n]{0,80}(?:&&|(?<!\?)\?(?!\.|\?))|if\s*\([^)]*(?:event\??\.link|\b[a-zA-Z_$][\w$]*(?:link|url)\b|\blink\b|\burl\b)[^)]*\))[\s\S]{0,400}<a\b/i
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

    expect(html).not.toMatch(/href=""/i);
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html.toLowerCase()).not.toContain('cdn.leekduck.com');
  });

  it('T2-F10-04: UpcomingEventsPanel SSR on empty far-future window (2099-01-01) renders empty-state guidance while preserving sync & attribution', async () => {
    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );

    const html = renderComponentHtml(UpcomingEventsPanel, {
      pokemonList: pokedexData,
      tagMap: createDefaultTagMap(),
      untaggedOnly: true,
      referenceDate: '2099-01-01',
      bufferMode: 'evening-safe',
      onLoadSearchString: vi.fn(),
      onSelectSpeciesInGrid: vi.fn(),
    });

    expect(html).toContain('https://github.com/bigfoott/ScrapedDuck');
    expect(html).toContain('https://leekduck.com');
    expect(html).toMatch(/sync/i);
    expect(html).toMatch(
      /no\s+(?:[\w\s/-]{0,30})events|0\s+(?:active|upcoming)\s+events|nothing\s+scheduled/i
    );
  });

  it('T2-F10-05 (E15, E16): community spaced preset renders non-blocking whitespace/compact guidance and preserves syncToDock=false', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0));

    const { default: UpcomingEventsPanel } = await loadProjectModule(
      'src/views/events/UpcomingEventsPanel.jsx'
    );
    const cardSource = readRepoFile('src/views/events/UpcomingEventCard.jsx');
    expect(cardSource).toMatch(/syncToDock=\{false\}/);
    expect(cardSource).not.toMatch(/\bEventCopyChip\b/);
    expect(cardSource).toMatch(/\.warnings\b|\{\s*[^}]*\bwarnings\b/);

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
    const textContent = html.replace(/<[^>]+>/g, ' ');
    expect(textContent).toMatch(
      /spaces?\s+inside\s+tag|consider\s+using\s+(?:&quot;|["'`])-(?:&quot;|["'`])|whitespace|lint\s+warning|0\s+(?:lint\s+)?warnings?|contains?\s+spaces?|uses?\s+spaces?|tag\s+has\s+a?\s*spaces?|space\s+in\s+tag|spaced?\s+tag|switch\s+to\s+compact|compact\s+safe\s+for\s+0|works\s+with\s+#/i
    );
    expect(html).not.toMatch(/role="alert"[^>]*>[^<]*(?:invalid|error)/i);
  });
});
