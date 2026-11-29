import { afterEach, describe, expect, test, vi } from 'vitest';
import pokedex from '../data/pokedex.json';
import {
  SCRAPEDUCK_ENDPOINTS,
  UPCOMING_EVENTS_SCHEMA_VERSION,
  UPCOMING_EVENTS_SOURCE_LABEL,
  isValidUpcomingEventsCache,
  upcomingEventsStore,
} from '../models/events/upcomingEventsModel';
import { MAX_IMPORT_FILE_BYTES, readJsonFile } from './fileTransferService';
import { fetchLivePvPokeMeta } from './metaNetworkService';
import { QR_TOO_LONG_ERROR, generateOfflineQrDataUrl } from './qrCodeService';
import {
  DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS,
  fetchLiveUpcomingEvents,
} from './upcomingEventsService';

describe('services boundary unit tests', () => {
  test('readJsonFile enforces 5 MB safety limit and parses valid JSON blobs', async () => {
    await expect(readJsonFile(null)).rejects.toThrow(/No file selected/);
    await expect(
      readJsonFile({ size: MAX_IMPORT_FILE_BYTES + 1, text: async () => '{}' })
    ).rejects.toThrow(/5 MB/);

    const parsed = await readJsonFile({
      size: 20,
      text: async () => JSON.stringify({ hello: 'pogo' }),
    });
    expect(parsed).toEqual({ hello: 'pogo' });
  });

  test('fetchLivePvPokeMeta fetches all leagues in parallel and stays pure (no store mutation)', async () => {
    const requestedUrls = [];
    const mockFetch = vi.fn(async (url) => {
      requestedUrls.push(url);
      if (url.includes('gamemaster')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ speciesId: 'clodsire', dex: 980, defaultIVs: { cp1500: [30, 0, 14, 13] } }],
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => [
          { speciesId: 'clodsire', speciesName: 'Clodsire', score: 95, moveset: ['POISON_STING', 'EARTHQUAKE'] },
        ],
      };
    });

    const result = await fetchLivePvPokeMeta(pokedex, { fetchImpl: mockFetch, timeoutMs: 2000 });
    expect(requestedUrls).toHaveLength(4);
    expect(result.isLiveSynced).toBe(true);
    expect(result.pvp.great_league.entries[0].dexId).toBe(980);
  });

  test('generateOfflineQrDataUrl lazily generates PNG data URLs and handles empty/oversized strings', async () => {
    const empty = await generateOfflineQrDataUrl('');
    expect(empty.ok).toBe(false);

    const valid = await generateOfflineQrDataUrl('4*&shiny&!#');
    expect(valid.ok).toBe(true);
    expect(valid.dataUrl.startsWith('data:image/png;base64,')).toBe(true);

    const tooLong = await generateOfflineQrDataUrl('a'.repeat(5000));
    expect(tooLong.ok).toBe(false);
    expect(tooLong.error).toBe(QR_TOO_LONG_ERROR);
  });
});

function createSampleScrapedDuckEvent(overrides = {}) {
  return {
    eventID: 'december-communityday2026',
    name: '<b>December Community Day 2026</b>',
    eventType: 'community-day',
    heading: 'Community Day',
    link: 'https://leekduck.com/events/december-communityday2026/',
    image: 'https://cdn.leekduck.com/assets/img/events/dec-cd.jpg',
    start: '2026-12-12T14:00:00.000',
    end: '2026-12-13T17:00:00.000',
    extraData: {
      generic: { hasSpawns: true, hasFieldResearchTasks: true },
      promocodes: ['CDAY2026', 'CDAY2026'],
      communityday: {
        spawns: [
          {
            name: 'Pikachu',
            image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/pm25.icon.png',
          },
        ],
        bonuses: [
          {
            text: '<span>2&times; Catch Stardust</span>',
            image: 'https://cdn.leekduck.com/assets/img/bonuses/stardust.png',
          },
        ],
        bonusDisclaimers: ['*Active during event hours'],
        shinies: [{ name: 'Pikachu' }],
      },
    },
    ...overrides,
  };
}

function createSampleCompanionFeeds() {
  return {
    raids: [
      {
        name: 'Pikachu',
        tier: '1-Star Raids',
        canBeShiny: true,
        image: 'https://cdn.leekduck.com/assets/img/raids/pikachu.png',
        types: [{ name: 'Electric', image: 'https://cdn.leekduck.com/assets/img/types/electric.png' }],
        boostedWeather: [{ name: 'Rainy', image: 'https://cdn.leekduck.com/assets/img/weather/rainy.png' }],
        combatPower: {
          normal: { min: 493, max: 536 },
          boosted: { min: 616, max: 670 },
        },
      },
    ],
    research: [
      {
        text: '<span class="event">Catch 3 Electric-type Pok&eacute;mon</span>',
        type: 'event',
        rewards: [
          {
            name: 'Pikachu',
            canBeShiny: true,
            image: 'https://cdn.leekduck.com/assets/img/research/pikachu.png',
            combatPower: { min: 369, max: 402 },
          },
        ],
      },
    ],
    eggs: [
      {
        name: 'Pichu',
        eggType: '2 km',
        isAdventureSync: false,
        isRegional: false,
        isGiftExchange: false,
        canBeShiny: true,
        rarity: 1,
        image: 'https://cdn.leekduck.com/assets/img/eggs/pichu.png',
        combatPower: { min: 245, max: 270 },
      },
    ],
    rocketLineups: [
      {
        name: 'Giovanni',
        title: 'Team GO Rocket Boss',
        type: '',
        image: 'https://cdn.leekduck.com/assets/img/rocket/giovanni.png',
        firstPokemon: [
          {
            name: 'Persian',
            types: [{ name: 'Normal', image: 'https://cdn.leekduck.com/assets/img/types/normal.png' }],
            isEncounter: false,
            canBeShiny: false,
          },
        ],
        secondPokemon: [],
        thirdPokemon: [
          {
            name: 'Zekrom',
            types: ['dragon', 'electric'],
            isEncounter: true,
            canBeShiny: true,
          },
        ],
      },
    ],
  };
}

function makeJsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

function createAbortablePendingFetch(capturedSignals) {
  return (_url, init) =>
    new Promise((_resolve, reject) => {
      if (init?.signal) {
        capturedSignals.push(init.signal);
        if (init.signal.aborted) {
          reject(init.signal.reason || new DOMException('Aborted', 'AbortError'));
          return;
        }
        init.signal.addEventListener(
          'abort',
          () => {
            reject(init.signal.reason || new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      }
    });
}

describe('upcomingEventsService (ScrapedDuck live sync)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test('fetches all 5 ScrapedDuck endpoints with no-cache, normalizes dual-shape payloads, strips HTML/cdn.leekduck.com, and never mutates upcomingEventsStore', async () => {
    vi.useFakeTimers();
    const companions = createSampleCompanionFeeds();
    const calls = [];
    const beforeSnapshot = upcomingEventsStore.getSnapshot();
    const setStateSpy = vi.spyOn(upcomingEventsStore, 'setState');

    const mockFetch = vi.fn(async (url, init) => {
      calls.push({ url, init });
      if (url === SCRAPEDUCK_ENDPOINTS.events) return makeJsonResponse([createSampleScrapedDuckEvent()]);
      if (url === SCRAPEDUCK_ENDPOINTS.raids) return makeJsonResponse(companions.raids);
      if (url === SCRAPEDUCK_ENDPOINTS.research) return makeJsonResponse(companions.research);
      if (url === SCRAPEDUCK_ENDPOINTS.eggs) return makeJsonResponse(companions.eggs);
      if (url === SCRAPEDUCK_ENDPOINTS.rocketLineups) return makeJsonResponse(companions.rocketLineups);
      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await fetchLiveUpcomingEvents({
      fetchImpl: mockFetch,
      syncedAt: '2026-12-12T15:00:00.000Z',
    });

    expect(calls).toHaveLength(5);
    expect(new Set(calls.map((c) => c.url))).toEqual(new Set(Object.values(SCRAPEDUCK_ENDPOINTS)));
    for (const call of calls) {
      expect(call.init.cache).toBe('no-cache');
      expect(call.init.signal).toBeInstanceOf(AbortSignal);
      expect(call.init.signal.aborted).toBe(false);
    }

    expect(isValidUpcomingEventsCache(result)).toBe(true);
    expect(result.schemaVersion).toBe(UPCOMING_EVENTS_SCHEMA_VERSION);
    expect(result.source).toBe(UPCOMING_EVENTS_SOURCE_LABEL);
    expect(result.isLiveSynced).toBe(true);
    expect(result.syncedAt).toBe('2026-12-12T15:00:00.000Z');
    expect(result.events).toHaveLength(1);
    expect(result.events[0].name).toBe('December Community Day 2026');
    expect(result.events[0].bonuses[0].text).toBe('2× Catch Stardust');
    expect(result.events[0].promoCodes).toEqual(['CDAY2026']);

    expect(result.companionFeeds.raidsCount).toBe(1);
    expect(result.companionFeeds.raids[0].types).toEqual(['electric']);
    expect(result.companionFeeds.raids[0].boostedWeather).toEqual(['rainy']);
    expect(result.companionFeeds.researchCount).toBe(1);
    expect(result.companionFeeds.research[0].text).toBe('Catch 3 Electric-type Pokémon');
    expect(result.companionFeeds.eggsCount).toBe(1);
    expect(result.companionFeeds.rocketCount).toBe(1);
    expect(result.companionFeeds.rocketLineups[0].firstPokemon[0].types).toEqual(['normal']);

    // Zero cdn.leekduck.com URLs or raw HTML tags leaked anywhere in normalized payload.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toMatch(/cdn\.leekduck\.com/i);
    expect(serialized).not.toContain('<b>');
    expect(serialized).not.toContain('<span');

    // Stateless: upcomingEventsStore was never mutated and all timers were cleaned up.
    expect(upcomingEventsStore.getSnapshot()).toBe(beforeSnapshot);
    expect(setStateSpy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('degrades cleanly on partial (single companion HTTP 500) and total companion failures including sync throws', async () => {
    const companions = createSampleCompanionFeeds();

    // Case A: Partial companion degradation (only raids returns HTTP 500)
    const partialFetch = vi.fn(async (url) => {
      if (url === SCRAPEDUCK_ENDPOINTS.events) return makeJsonResponse([createSampleScrapedDuckEvent()]);
      if (url === SCRAPEDUCK_ENDPOINTS.raids) return makeJsonResponse({ error: 'boom' }, 500);
      if (url === SCRAPEDUCK_ENDPOINTS.research) return makeJsonResponse(companions.research);
      if (url === SCRAPEDUCK_ENDPOINTS.eggs) return makeJsonResponse(companions.eggs);
      if (url === SCRAPEDUCK_ENDPOINTS.rocketLineups) return makeJsonResponse(companions.rocketLineups);
      throw new Error(`Unexpected URL: ${url}`);
    });

    const partialResult = await fetchLiveUpcomingEvents({ fetchImpl: partialFetch });
    expect(partialResult.isLiveSynced).toBe(true);
    expect(partialResult.events).toHaveLength(1);
    expect(partialResult.companionFeeds.raids).toEqual([]);
    expect(partialResult.companionFeeds.raidsCount).toBe(0);
    expect(partialResult.companionFeeds.researchCount).toBe(1);
    expect(partialResult.companionFeeds.eggsCount).toBe(1);
    expect(partialResult.companionFeeds.rocketCount).toBe(1);

    // Case B: Total companion degradation (HTTP 500, network reject, non-array JSON, SyntaxError JSON)
    const totalFailFetch = vi.fn((url) => {
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        return Promise.resolve(makeJsonResponse([createSampleScrapedDuckEvent()]));
      }
      if (url === SCRAPEDUCK_ENDPOINTS.raids) {
        return Promise.resolve(makeJsonResponse({ error: 'down' }, 500));
      }
      if (url === SCRAPEDUCK_ENDPOINTS.research) {
        return Promise.reject(new Error('ECONNRESET'));
      }
      if (url === SCRAPEDUCK_ENDPOINTS.eggs) {
        return Promise.resolve(makeJsonResponse({ unexpected: true }, 200));
      }
      if (url === SCRAPEDUCK_ENDPOINTS.rocketLineups) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected token < in JSON');
          },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const totalFailResult = await fetchLiveUpcomingEvents({ fetchImpl: totalFailFetch });
    expect(totalFailResult.isLiveSynced).toBe(true);
    expect(totalFailResult.events).toHaveLength(1);
    expect(totalFailResult.companionFeeds.raids).toEqual([]);
    expect(totalFailResult.companionFeeds.research).toEqual([]);
    expect(totalFailResult.companionFeeds.eggs).toEqual([]);
    expect(totalFailResult.companionFeeds.rocketLineups).toEqual([]);

    // Case C: Companion synchronous throw from fetchImpl still degrades cleanly
    const syncThrowCompanionFetch = vi.fn((url) => {
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        return Promise.resolve(makeJsonResponse([createSampleScrapedDuckEvent()]));
      }
      if (url === SCRAPEDUCK_ENDPOINTS.raids) {
        throw new Error('Synchronous fetch failure on raids');
      }
      return Promise.resolve(makeJsonResponse([]));
    });

    const syncThrowResult = await fetchLiveUpcomingEvents({ fetchImpl: syncThrowCompanionFetch });
    expect(syncThrowResult.isLiveSynced).toBe(true);
    expect(syncThrowResult.events).toHaveLength(1);
    expect(syncThrowResult.companionFeeds.raids).toEqual([]);
  });

  test('rejects on primary HTTP 404/500, cancels hanging companions immediately, cleans up timers, and leaves store untouched', async () => {
    vi.useFakeTimers();
    const beforeSnapshot = upcomingEventsStore.getSnapshot();
    const setStateSpy = vi.spyOn(upcomingEventsStore, 'setState');

    for (const status of [404, 500]) {
      const companionSignals = [];
      const hangCompanion = createAbortablePendingFetch(companionSignals);
      const mockFetch = vi.fn((url, init) => {
        if (url === SCRAPEDUCK_ENDPOINTS.events) {
          return Promise.resolve(makeJsonResponse({ error: 'unavailable' }, status));
        }
        return hangCompanion(url, init);
      });

      await expect(
        fetchLiveUpcomingEvents({ fetchImpl: mockFetch, timeoutMs: 5000 })
      ).rejects.toThrow(new RegExp(`ScrapedDuck HTTP ${status} for events`));

      expect(companionSignals).toHaveLength(4);
      expect(companionSignals.every((sig) => sig.aborted)).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    }

    expect(upcomingEventsStore.getSnapshot()).toBe(beforeSnapshot);
    expect(setStateSpy).not.toHaveBeenCalled();
  });

  test('handles primary hostile inputs: network error, sync throw, bad JSON, non-array JSON, all-garbage array, mixed valid+garbage, and invalid fetchImpl', async () => {
    const beforeSnapshot = upcomingEventsStore.getSnapshot();

    // Network rejection
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: vi.fn(async () => {
          throw new Error('Network offline');
        }),
      })
    ).rejects.toThrow(/Network offline/);

    // Synchronous throw on primary
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: vi.fn(() => {
          throw new Error('Sync transport crash');
        }),
      })
    ).rejects.toThrow(/Sync transport crash/);

    // Invalid JSON (SyntaxError from captive portal HTML)
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: vi.fn(async (url) => {
          if (url === SCRAPEDUCK_ENDPOINTS.events) {
            return {
              ok: true,
              status: 200,
              json: async () => {
                throw new SyntaxError('Unexpected token < in JSON at position 0');
              },
            };
          }
          return makeJsonResponse([]);
        }),
      })
    ).rejects.toThrow(SyntaxError);

    // Non-array JSON ({} and null)
    for (const nonArray of [{ events: [] }, null]) {
      await expect(
        fetchLiveUpcomingEvents({
          fetchImpl: vi.fn(async (url) =>
            url === SCRAPEDUCK_ENDPOINTS.events ? makeJsonResponse(nonArray) : makeJsonResponse([])
          ),
        })
      ).rejects.toThrow(/not an array/i);
    }

    // All-garbage non-empty array rejects to protect cached offline data
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: vi.fn(async (url) =>
          url === SCRAPEDUCK_ENDPOINTS.events
            ? makeJsonResponse([null, {}, { bad: 1 }, { eventID: '', name: '<b></b>' }])
            : makeJsonResponse([])
        ),
      })
    ).rejects.toThrow(/no valid events/i);

    // Mixed valid + garbage array retains the valid record cleanly
    const mixedResult = await fetchLiveUpcomingEvents({
      fetchImpl: vi.fn(async (url) =>
        url === SCRAPEDUCK_ENDPOINTS.events
          ? makeJsonResponse([createSampleScrapedDuckEvent(), null, {}, { bad: 1 }])
          : makeJsonResponse([])
      ),
    });
    expect(mixedResult.events).toHaveLength(1);
    expect(mixedResult.isLiveSynced).toBe(true);

    // Malformed response object (null / missing json())
    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: vi.fn(async (url) =>
          url === SCRAPEDUCK_ENDPOINTS.events ? null : makeJsonResponse([])
        ),
      })
    ).rejects.toThrow(/invalid response/i);

    await expect(
      fetchLiveUpcomingEvents({
        fetchImpl: vi.fn(async (url) =>
          url === SCRAPEDUCK_ENDPOINTS.events ? { ok: true, status: 200 } : makeJsonResponse([])
        ),
      })
    ).rejects.toThrow(/missing json\(\)/i);

    // Non-function fetchImpl throws TypeError
    await expect(fetchLiveUpcomingEvents({ fetchImpl: null })).rejects.toThrow(TypeError);
    await expect(fetchLiveUpcomingEvents({ fetchImpl: 'not-a-fn' })).rejects.toThrow(TypeError);

    expect(upcomingEventsStore.getSnapshot()).toBe(beforeSnapshot);
  });

  test('rejects primary timeout with non-AbortError Error for both signal-aware and signal-ignoring fetchImpl and clears timers', async () => {
    vi.useFakeTimers();

    // Case A: Signal-aware fetchImpl hanging past timeoutMs
    const capturedSignals = [];
    const signalAwareFetch = vi.fn(createAbortablePendingFetch(capturedSignals));
    const promiseA = fetchLiveUpcomingEvents({
      fetchImpl: signalAwareFetch,
      timeoutMs: 250,
    }).catch((err) => err);

    await vi.advanceTimersByTimeAsync(250);
    const errA = await promiseA;

    expect(errA).toBeInstanceOf(Error);
    expect(errA.name).not.toBe('AbortError');
    expect(errA.message).toMatch(/timed out/i);
    expect(capturedSignals.length).toBeGreaterThan(0);
    expect(capturedSignals.every((sig) => sig.aborted)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    // Case B: Non-cooperative fetchImpl that completely ignores options.signal
    const signalIgnoringFetch = vi.fn(() => new Promise(() => {}));
    const promiseB = fetchLiveUpcomingEvents({
      fetchImpl: signalIgnoringFetch,
      timeoutMs: 300,
    }).catch((err) => err);

    await vi.advanceTimersByTimeAsync(300);
    const errB = await promiseB;

    expect(errB).toBeInstanceOf(Error);
    expect(errB.name).not.toBe('AbortError');
    expect(errB.message).toMatch(/timed out/i);
    expect(vi.getTimerCount()).toBe(0);

    // Case C: Primary headers resolve quickly, but response.json() hangs past timeoutMs
    const slowJsonFetch = vi.fn(async (url) => {
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        return {
          ok: true,
          status: 200,
          json: () => new Promise(() => {}),
        };
      }
      return makeJsonResponse([]);
    });

    const promiseC = fetchLiveUpcomingEvents({
      fetchImpl: slowJsonFetch,
      timeoutMs: 200,
    }).catch((err) => err);

    await vi.advanceTimersByTimeAsync(200);
    const errC = await promiseC;

    expect(errC).toBeInstanceOf(Error);
    expect(errC.name).not.toBe('AbortError');
    expect(errC.message).toMatch(/timed out/i);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('succeeds when primary resolves before timeoutMs even if a companion hangs past timeoutMs', async () => {
    vi.useFakeTimers();

    const mockFetch = vi.fn((url) => {
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        return Promise.resolve(makeJsonResponse([createSampleScrapedDuckEvent()]));
      }
      if (url === SCRAPEDUCK_ENDPOINTS.raids) {
        // Non-cooperative hanging companion feed
        return new Promise(() => {});
      }
      return Promise.resolve(makeJsonResponse([]));
    });

    const resultPromise = fetchLiveUpcomingEvents({
      fetchImpl: mockFetch,
      timeoutMs: 400,
    });

    await vi.advanceTimersByTimeAsync(400);
    const result = await resultPromise;

    expect(result.isLiveSynced).toBe(true);
    expect(result.events).toHaveLength(1);
    expect(result.companionFeeds.raids).toEqual([]);
    expect(result.companionFeeds.raidsCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('falls back to DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS for invalid timeoutMs values (0, negative, NaN, Infinity)', async () => {
    vi.useFakeTimers();

    for (const invalidTimeout of [0, -50, Number.NaN, Number.POSITIVE_INFINITY]) {
      let resolveEvents;
      const mockFetch = vi.fn((url) => {
        if (url === SCRAPEDUCK_ENDPOINTS.events) {
          return new Promise((resolve) => {
            resolveEvents = resolve;
          });
        }
        return Promise.resolve(makeJsonResponse([]));
      });

      const pending = fetchLiveUpcomingEvents({
        fetchImpl: mockFetch,
        timeoutMs: invalidTimeout,
      });

      // Advance 50ms: if invalidTimeout had coerced to 0ms or 1ms, this would have timed out.
      await vi.advanceTimersByTimeAsync(50);
      resolveEvents(makeJsonResponse([createSampleScrapedDuckEvent()]));

      const result = await pending;
      expect(result.isLiveSynced).toBe(true);
      expect(result.events).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    }

    // Confirm invalid timeout still enforces the 10,000ms default ceiling.
    const hangingPromise = fetchLiveUpcomingEvents({
      fetchImpl: vi.fn(() => new Promise(() => {})),
      timeoutMs: Number.NaN,
    }).catch((err) => err);

    await vi.advanceTimersByTimeAsync(DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS - 1);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    const err = await hangingPromise;
    expect(err).toBeInstanceOf(Error);
    expect(err.name).not.toBe('AbortError');
    expect(err.message).toContain(`${DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS}ms`);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('pre-aborted external AbortSignal rejects immediately with AbortError, preserves custom reason, makes 0 fetch calls, 0 listeners, and 0 timers', async () => {
    vi.useFakeTimers();

    // Case A: Default abort()
    const defaultAc = new AbortController();
    defaultAc.abort();
    const addListenerSpyA = vi.spyOn(defaultAc.signal, 'addEventListener');
    const mockFetchA = vi.fn();

    const errA = await fetchLiveUpcomingEvents({
      fetchImpl: mockFetchA,
      signal: defaultAc.signal,
    }).catch((err) => err);

    expect(errA).toBeInstanceOf(Error);
    expect(errA.name).toBe('AbortError');
    expect(mockFetchA).not.toHaveBeenCalled();
    expect(addListenerSpyA).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    // Case B: Custom string reason preserved in err.cause
    const customAc = new AbortController();
    customAc.abort('tab-switched');
    const addListenerSpyB = vi.spyOn(customAc.signal, 'addEventListener');
    const mockFetchB = vi.fn();

    const errB = await fetchLiveUpcomingEvents({
      fetchImpl: mockFetchB,
      signal: customAc.signal,
    }).catch((err) => err);

    expect(errB).toBeInstanceOf(Error);
    expect(errB.name).toBe('AbortError');
    expect(errB.cause).toBe('tab-switched');
    expect(mockFetchB).not.toHaveBeenCalled();
    expect(addListenerSpyB).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('mid-flight external AbortSignal aborts cleanly while primary is pending AND after primary resolves while companion is pending', async () => {
    vi.useFakeTimers();

    // Case A: Abort while primary and companions are all pending (all 5 fetches launched synchronously)
    const acA = new AbortController();
    const removeListenerSpyA = vi.spyOn(acA.signal, 'removeEventListener');
    const capturedSignalsA = [];
    const mockFetchA = vi.fn(createAbortablePendingFetch(capturedSignalsA));

    const promiseA = fetchLiveUpcomingEvents({
      fetchImpl: mockFetchA,
      signal: acA.signal,
      timeoutMs: 5000,
    }).catch((err) => err);

    expect(capturedSignalsA).toHaveLength(5);
    acA.abort('panel-unmounted');
    const errA = await promiseA;

    expect(errA).toBeInstanceOf(Error);
    expect(errA.name).toBe('AbortError');
    expect(errA.cause).toBe('panel-unmounted');
    expect(capturedSignalsA).toHaveLength(5);
    expect(capturedSignalsA.every((sig) => sig.aborted)).toBe(true);
    expect(removeListenerSpyA).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);

    // Case B: Primary response.json() resolves completely, then external abort fires while raids companion is still pending
    const acB = new AbortController();
    const removeListenerSpyB = vi.spyOn(acB.signal, 'removeEventListener');
    const capturedSignalsB = [];
    const hangCompanionB = createAbortablePendingFetch(capturedSignalsB);
    let primaryJsonResolved = false;
    let resolvePrimaryJsonBarrier;
    const primaryJsonBarrier = new Promise((resolve) => {
      resolvePrimaryJsonBarrier = resolve;
    });

    const mockFetchB = vi.fn((url, init) => {
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve([createSampleScrapedDuckEvent()]).then((data) => {
              primaryJsonResolved = true;
              resolvePrimaryJsonBarrier();
              return data;
            }),
        });
      }
      if (url === SCRAPEDUCK_ENDPOINTS.raids) {
        return hangCompanionB(url, init);
      }
      return Promise.resolve(makeJsonResponse([]));
    });

    const promiseB = fetchLiveUpcomingEvents({
      fetchImpl: mockFetchB,
      signal: acB.signal,
      timeoutMs: 5000,
    }).catch((err) => err);

    // Wait deterministically until primary response.json() resolves and fetchPrimaryEvents settles
    await primaryJsonBarrier;
    await vi.advanceTimersByTimeAsync(0);
    expect(primaryJsonResolved).toBe(true);

    acB.abort('late-tab-switch');

    const errB = await promiseB;
    expect(errB).toBeInstanceOf(Error);
    expect(errB.name).toBe('AbortError');
    expect(errB.cause).toBe('late-tab-switch');
    expect(capturedSignalsB).toHaveLength(1);
    expect(capturedSignalsB[0].aborted).toBe(true);
    expect(removeListenerSpyB).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });

  test('external AbortSignal firing mid-response.json() rejects with AbortError, cleans up listeners/timers, and skips json() if already cancelled', async () => {
    vi.useFakeTimers();

    // Case A: External abort fires while primary response.json() is pending
    const ac = new AbortController();
    const removeListenerSpy = vi.spyOn(ac.signal, 'removeEventListener');
    const capturedSignals = [];
    let jsonStarted = false;
    let resolveJsonStarted;
    const jsonStartedBarrier = new Promise((resolve) => {
      resolveJsonStarted = resolve;
    });

    const mockFetch = vi.fn((url, init) => {
      if (init?.signal) capturedSignals.push(init.signal);
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => {
            jsonStarted = true;
            resolveJsonStarted();
            return new Promise(() => {});
          },
        });
      }
      return Promise.resolve(makeJsonResponse([]));
    });

    const pending = fetchLiveUpcomingEvents({
      fetchImpl: mockFetch,
      signal: ac.signal,
      timeoutMs: 5000,
    }).catch((err) => err);

    await jsonStartedBarrier;
    expect(jsonStarted).toBe(true);

    ac.abort('aborted-during-json');
    const err = await pending;

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('AbortError');
    expect(err.cause).toBe('aborted-during-json');
    expect(capturedSignals).toHaveLength(5);
    expect(capturedSignals.every((sig) => sig.aborted)).toBe(true);
    expect(removeListenerSpy).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);

    // Case B: If cancellation fires synchronously inside primary fetchImpl, remaining companion fetches are not launched
    const acSync = new AbortController();
    const syncCalls = [];
    const syncAbortFetch = vi.fn((url) => {
      syncCalls.push(url);
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        acSync.abort('sync-abort-during-fetch');
      }
      return new Promise(() => {});
    });

    const errSync = await fetchLiveUpcomingEvents({
      fetchImpl: syncAbortFetch,
      signal: acSync.signal,
      timeoutMs: 5000,
    }).catch((e) => e);

    expect(errSync).toBeInstanceOf(Error);
    expect(errSync.name).toBe('AbortError');
    expect(errSync.cause).toBe('sync-abort-during-fetch');
    expect(syncCalls).toEqual([SCRAPEDUCK_ENDPOINTS.events]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('duck-typed signal without addEventListener/removeEventListener rejects cleanly with AbortError instead of hanging when .aborted flips mid-flight', async () => {
    vi.useFakeTimers();

    // Case A: Duck-typed signal flips .aborted = true while fetch is hanging; onTimeout converts to AbortError
    const duckSignalA = { aborted: false, reason: 'duck-abort' };
    const capturedSignalsA = [];
    const mockFetchA = vi.fn(createAbortablePendingFetch(capturedSignalsA));

    const promiseA = fetchLiveUpcomingEvents({
      fetchImpl: mockFetchA,
      signal: duckSignalA,
      timeoutMs: 50,
    }).catch((err) => err);

    expect(capturedSignalsA).toHaveLength(5);
    duckSignalA.aborted = true;

    await vi.advanceTimersByTimeAsync(50);
    const errA = await promiseA;

    expect(errA).toBeInstanceOf(Error);
    expect(errA.name).toBe('AbortError');
    expect(errA.cause).toBe('duck-abort');
    expect(capturedSignalsA.every((sig) => sig.aborted)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    // Case B: Duck-typed signal flips .aborted = true before response.json() is invoked; json() is never called
    const duckSignalB = { aborted: false, reason: 'duck-before-json' };
    const jsonSpy = vi.fn(async () => [createSampleScrapedDuckEvent()]);
    let resolvePrimaryResponse;
    const mockFetchB = vi.fn((url) => {
      if (url === SCRAPEDUCK_ENDPOINTS.events) {
        return new Promise((resolve) => {
          resolvePrimaryResponse = resolve;
        });
      }
      return Promise.resolve(makeJsonResponse([]));
    });

    const promiseB = fetchLiveUpcomingEvents({
      fetchImpl: mockFetchB,
      signal: duckSignalB,
      timeoutMs: 5000,
    }).catch((err) => err);

    duckSignalB.aborted = true;
    resolvePrimaryResponse({ ok: true, status: 200, json: jsonSpy });

    const errB = await promiseB;
    expect(errB).toBeInstanceOf(Error);
    expect(errB.name).toBe('AbortError');
    expect(errB.cause).toBe('duck-before-json');
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('clamps positive fractional timeoutMs (0.5) to 1ms rather than 0ms or DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS', async () => {
    vi.useFakeTimers();

    const hangingFetch = vi.fn(() => new Promise(() => {}));
    const pending = fetchLiveUpcomingEvents({
      fetchImpl: hangingFetch,
      timeoutMs: 0.5,
    }).catch((err) => err);

    expect(vi.getTimerCount()).toBe(1);

    // At 0ms, the clamped 1ms timeout must not have fired yet
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);

    // Advancing 1ms triggers the clamped 1ms timeout
    await vi.advanceTimersByTimeAsync(1);
    const err = await pending;

    expect(err).toBeInstanceOf(Error);
    expect(err.name).not.toBe('AbortError');
    expect(err.message).toMatch(/timed out after 1ms/i);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('normalizes valid empty events: [] array and forwards optional pokedex and metaSnapshot without mutating store', async () => {
    const beforeSnapshot = upcomingEventsStore.getSnapshot();
    const setStateSpy = vi.spyOn(upcomingEventsStore, 'setState');

    // Empty events array is valid per design spec §7.3 & upcomingEventsModel.js
    const emptyResult = await fetchLiveUpcomingEvents({
      fetchImpl: vi.fn(async () => makeJsonResponse([])),
    });
    expect(isValidUpcomingEventsCache(emptyResult)).toBe(true);
    expect(emptyResult.isLiveSynced).toBe(true);
    expect(emptyResult.events).toEqual([]);

    // Optional pokedex + metaSnapshot passthrough enriches featured species cleanly
    const metaSnapshot = {
      pvp: {
        gl: { top100: { all: [25] } },
        ul: { top100: { all: [] } },
        ml: { top100: { all: [] } },
      },
      pve: { top30: [], byTypeTop10: {} },
      max: { attackers: [], tanks: [], healers: [] },
    };

    const enrichedResult = await fetchLiveUpcomingEvents({
      fetchImpl: vi.fn(async (url) =>
        url === SCRAPEDUCK_ENDPOINTS.events
          ? makeJsonResponse([createSampleScrapedDuckEvent()])
          : makeJsonResponse([])
      ),
      pokedex,
      metaSnapshot,
    });

    expect(enrichedResult.events).toHaveLength(1);
    expect(enrichedResult.events[0].metaSummary.hasPvpGl).toBe(true);
    expect(enrichedResult.events[0].featuredPokemon[0].metaBadges).toContain('GL Top 100');

    expect(upcomingEventsStore.getSnapshot()).toBe(beforeSnapshot);
    expect(setStateSpy).not.toHaveBeenCalled();
  });
});
