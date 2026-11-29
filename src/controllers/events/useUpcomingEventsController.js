import { useCallback, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import {
  UPCOMING_EVENTS_SOURCE_LABEL,
  commitSyncedUpcomingEvents,
  enrichEventWithMeta,
  filterUpcomingEventsWindow,
  resetUpcomingEventsToBundled,
  upcomingEventsStore,
} from '../../models/events/upcomingEventsModel';
import { generateEventTagSuggestions } from '../../models/events/eventTagGenerator';
import { buildUpcomingEventSearchStrings } from '../../models/events/eventSearchBuilder';
import {
  INITIAL_UPCOMING_SYNC_STATE,
  upcomingEventsSyncReducer,
} from '../../models/machines/upcomingEventsSyncMachine';
import { getActiveMetaSnapshot, metaCacheStore } from '../../models/metaCacheModel';
import { fetchLiveUpcomingEvents } from '../../services/upcomingEventsService';

export const UPCOMING_CATEGORY_FILTERS = Object.freeze([
  { id: 'all', icon: '🌟', label: 'All Events' },
  { id: 'community-day', icon: '✨', label: 'Comm Day' },
  { id: 'raids', icon: '⚔️', label: 'Raids' },
  { id: 'max', icon: '💥', label: 'Max Battles' },
  { id: 'spotlight', icon: '🔦', label: 'Spotlight' },
  { id: 'major', icon: '🎟️', label: 'Major' },
  { id: 'research', icon: '🔬', label: 'Research' },
]);

const EMPTY_LIST = Object.freeze([]);
const EMPTY_COMPANION_FEEDS = Object.freeze({
  raids: EMPTY_LIST,
  research: EMPTY_LIST,
  eggs: EMPTY_LIST,
  rocketLineups: EMPTY_LIST,
  raidsCount: 0,
  researchCount: 0,
  eggsCount: 0,
  rocketCount: 0,
});

const CATEGORY_EVENT_TYPES = Object.freeze(
  Object.assign(Object.create(null), {
    'community-day': new Set(['community-day']),
    raids: new Set(['raid-battles', 'raid-day', 'raid-hour']),
    max: new Set(['max-battles', 'max-mondays']),
    spotlight: new Set(['pokemon-spotlight-hour']),
    major: new Set([
      'pokemon-go-fest',
      'pokemon-go-tour',
      'go-wild-area',
      'city-safari',
      'safari-zone',
    ]),
    research: new Set([
      'research',
      'research-day',
      'timed-research',
      'research-breakthrough',
      'special-research',
      'choose-your-path',
      'go-pass',
    ]),
  })
);

function matchesCategoryFilter(ev, categoryFilter) {
  if (!categoryFilter || categoryFilter === 'all') return true;
  const eventType = String(ev?.eventType || '').toLowerCase();
  const allowed = Object.hasOwn(CATEGORY_EVENT_TYPES, categoryFilter)
    ? CATEGORY_EVENT_TYPES[categoryFilter]
    : null;
  if (!allowed) return true;
  return allowed.has(eventType);
}

function matchesSearchQuery(ev, normalizedQuery) {
  if (!normalizedQuery) return true;
  if (String(ev?.name || '').toLowerCase().includes(normalizedQuery)) return true;
  if (String(ev?.heading || '').toLowerCase().includes(normalizedQuery)) return true;
  if (String(ev?.eventType || '').toLowerCase().includes(normalizedQuery)) return true;
  if (ev?.inPersonCity && String(ev.inPersonCity).toLowerCase().includes(normalizedQuery)) {
    return true;
  }

  const featured = Array.isArray(ev?.featuredPokemon) ? ev.featuredPokemon : EMPTY_LIST;
  for (const mon of featured) {
    if (String(mon?.name || '').toLowerCase().includes(normalizedQuery)) return true;
    if (String(mon?.canonicalName || '').toLowerCase().includes(normalizedQuery)) return true;
    if (
      Array.isArray(mon?.types) &&
      mon.types.some((t) => String(t).toLowerCase().includes(normalizedQuery))
    ) {
      return true;
    }
    if (
      Array.isArray(mon?.variantTags) &&
      mon.variantTags.some((v) => String(v).toLowerCase().includes(normalizedQuery))
    ) {
      return true;
    }
  }

  const bonuses = Array.isArray(ev?.bonuses) ? ev.bonuses : EMPTY_LIST;
  for (const bonus of bonuses) {
    if (String(bonus?.text || '').toLowerCase().includes(normalizedQuery)) return true;
  }

  const specialMoves = Array.isArray(ev?.specialMoves) ? ev.specialMoves : EMPTY_LIST;
  for (const move of specialMoves) {
    if (String(move?.moveName || '').toLowerCase().includes(normalizedQuery)) return true;
    if (String(move?.speciesName || '').toLowerCase().includes(normalizedQuery)) return true;
  }

  const promoCodes = Array.isArray(ev?.promoCodes) ? ev.promoCodes : EMPTY_LIST;
  for (const code of promoCodes) {
    if (String(code || '').toLowerCase().includes(normalizedQuery)) return true;
  }

  return false;
}

function filterBucketEvents(events, categoryFilter, normalizedQuery) {
  if (!Array.isArray(events) || events.length === 0) return EMPTY_LIST;
  if ((!categoryFilter || categoryFilter === 'all') && !normalizedQuery) {
    return events;
  }
  return events.filter(
    (ev) => matchesCategoryFilter(ev, categoryFilter) && matchesSearchQuery(ev, normalizedQuery)
  );
}

/**
 * Isolated Upcoming Events Hub controller.
 * Subscribes to both `upcomingEventsStore` and `metaCacheStore` via `useSyncExternalStore`,
 * manages live ScrapedDuck sync via `upcomingEventsSyncReducer` + React 19 `panelRef` unmount
 * abort cleanup, and precomputes all event tags and search recipes inside `useMemo`.
 */
export function useUpcomingEventsController(options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const pokemonList = Array.isArray(safeOptions.pokemonList)
    ? safeOptions.pokemonList
    : EMPTY_LIST;
  const tagMap =
    safeOptions.tagMap && typeof safeOptions.tagMap === 'object' ? safeOptions.tagMap : null;
  const untaggedOnly =
    safeOptions.untaggedOnly !== undefined ? Boolean(safeOptions.untaggedOnly) : true;
  const referenceDate =
    typeof safeOptions.referenceDate === 'string' && safeOptions.referenceDate.trim().length > 0
      ? safeOptions.referenceDate
      : null;
  const bufferMode =
    typeof safeOptions.bufferMode === 'string' && safeOptions.bufferMode.trim().length > 0
      ? safeOptions.bufferMode
      : 'evening-safe';

  const eventCache = useSyncExternalStore(
    upcomingEventsStore.subscribe,
    upcomingEventsStore.getSnapshot,
    upcomingEventsStore.getServerSnapshot
  );

  const metaCache = useSyncExternalStore(
    metaCacheStore.subscribe,
    metaCacheStore.getSnapshot,
    metaCacheStore.getServerSnapshot
  );

  const [syncState, dispatchSync] = useReducer(
    upcomingEventsSyncReducer,
    INITIAL_UPCOMING_SYNC_STATE
  );

  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [tagPreset, setTagPreset] = useState('community');
  const [showSeasonLong, setShowSeasonLong] = useState(false);

  const syncAbortRef = useRef(null);
  const syncInFlightRef = useRef(false);

  const panelRef = useCallback((node) => {
    if (!node) return undefined;
    return () => {
      syncAbortRef.current?.abort();
      syncAbortRef.current = null;
      syncInFlightRef.current = false;
    };
  }, []);

  // Extract optional-chained properties before memoization for React Compiler compatibility.
  const cachedEvents = eventCache?.events;
  const rawCompanionFeeds = eventCache?.companionFeeds;
  const companionFeeds = rawCompanionFeeds || EMPTY_COMPANION_FEEDS;
  const syncStatus = syncState.status;
  const isLiveSynced = Boolean(eventCache?.isLiveSynced);
  const syncedAt = isLiveSynced
    ? (eventCache?.syncedAt || syncState.lastSyncedAt || null)
    : (eventCache?.syncedAt || null);
  const sourceLabel = eventCache?.source || UPCOMING_EVENTS_SOURCE_LABEL;

  const metaSnapshot = useMemo(() => getActiveMetaSnapshot(metaCache), [metaCache]);

  const enrichedEvents = useMemo(() => {
    const list = Array.isArray(cachedEvents) ? cachedEvents : EMPTY_LIST;
    return list.map((ev) => enrichEventWithMeta(ev, metaSnapshot, metaCache));
  }, [cachedEvents, metaSnapshot, metaCache]);

  const windowed = useMemo(
    () => filterUpcomingEventsWindow(enrichedEvents, { referenceDate, windowDays: 14 }),
    [enrichedEvents, referenceDate]
  );

  const totalWindowCounts = useMemo(
    () => ({
      activeNow: windowed.activeNow.length,
      upcoming14d: windowed.upcoming14d.length,
      seasonLong: windowed.seasonLong.length,
      unscheduled: windowed.unscheduled.length,
      total:
        windowed.activeNow.length +
        windowed.upcoming14d.length +
        windowed.seasonLong.length +
        windowed.unscheduled.length,
    }),
    [windowed]
  );

  const filteredBuckets = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return {
      activeNow: filterBucketEvents(windowed.activeNow, categoryFilter, normalizedQuery),
      upcoming14d: filterBucketEvents(windowed.upcoming14d, categoryFilter, normalizedQuery),
      seasonLong: filterBucketEvents(windowed.seasonLong, categoryFilter, normalizedQuery),
      unscheduled: filterBucketEvents(windowed.unscheduled, categoryFilter, normalizedQuery),
    };
  }, [windowed, categoryFilter, searchQuery]);

  const allWindowEvents = useMemo(
    () => [
      ...windowed.activeNow,
      ...windowed.upcoming14d,
      ...windowed.seasonLong,
      ...windowed.unscheduled,
    ],
    [windowed]
  );

  const tagsByEventId = useMemo(() => {
    const map = Object.create(null);
    for (const ev of allWindowEvents) {
      map[ev.id] = generateEventTagSuggestions(ev, {
        preset: tagPreset,
        tagMap,
        referenceDate,
      });
    }
    return map;
  }, [allWindowEvents, tagPreset, tagMap, referenceDate]);

  const searchStringsByEventId = useMemo(() => {
    const map = Object.create(null);
    for (const ev of allWindowEvents) {
      const suggestion = tagsByEventId[ev.id];
      const primaryTag = suggestion && suggestion.primary ? suggestion.primary.tag : null;
      map[ev.id] = buildUpcomingEventSearchStrings(ev, {
        tagMap,
        primaryTag,
        untaggedOnly,
        referenceDate,
        bufferMode,
      });
    }
    return map;
  }, [allWindowEvents, tagsByEventId, tagMap, untaggedOnly, referenceDate, bufferMode]);

  const handleSyncLive = useCallback(async () => {
    if (syncStatus === 'syncing' || syncInFlightRef.current) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      dispatchSync({
        type: 'SYNC_OFFLINE',
        message: 'You are offline — showing cached upcoming events.',
      });
      return;
    }

    syncInFlightRef.current = true;
    syncAbortRef.current?.abort();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    syncAbortRef.current = controller;

    dispatchSync({ type: 'START_SYNC' });
    try {
      const updated = await fetchLiveUpcomingEvents({
        signal: controller?.signal,
        pokedex: pokemonList.length > 0 ? pokemonList : undefined,
        metaSnapshot,
        metaCache,
      });
      if (controller?.signal.aborted || !syncInFlightRef.current) return;
      commitSyncedUpcomingEvents(updated);
      const raidsCount = updated.companionFeeds ? updated.companionFeeds.raidsCount : 0;
      dispatchSync({
        type: 'SYNC_SUCCESS',
        syncedAt: updated.syncedAt,
        message: `Synced ${updated.events.length} events & ${raidsCount} raids from ScrapedDuck.`,
      });
    } catch (err) {
      if (controller?.signal.aborted || !syncInFlightRef.current) return;
      dispatchSync({
        type: 'SYNC_ERROR',
        message: `Sync failed (${err?.message || 'network error'}). Showing cached upcoming events.`,
      });
    } finally {
      if (syncAbortRef.current === controller) {
        syncAbortRef.current = null;
        syncInFlightRef.current = false;
      }
    }
  }, [syncStatus, pokemonList, metaSnapshot, metaCache]);

  const handleDismissSyncMessage = useCallback(() => {
    dispatchSync({ type: 'DISMISS_MESSAGE' });
  }, []);

  const handleResetToBundled = useCallback(() => {
    const wasSyncing = syncStatus === 'syncing' || syncInFlightRef.current;
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
    syncInFlightRef.current = false;
    resetUpcomingEventsToBundled();
    if (wasSyncing) {
      dispatchSync({ type: 'SYNC_ERROR', message: '' });
    }
    dispatchSync({ type: 'DISMISS_MESSAGE' });
  }, [syncStatus]);

  const resetFilters = useCallback(() => {
    setCategoryFilter('all');
    setSearchQuery('');
  }, []);

  const windowStart = windowed.windowStart;
  const windowEnd = windowed.windowEnd;
  const activeNow = filteredBuckets.activeNow;
  const upcoming14d = filteredBuckets.upcoming14d;
  const seasonLong = filteredBuckets.seasonLong;
  const unscheduled = filteredBuckets.unscheduled;

  return useMemo(
    () => ({
      panelRef,
      syncState,
      isLiveSynced,
      syncedAt,
      sourceLabel,
      windowStart,
      windowEnd,
      companionFeeds,
      totalWindowCounts,
      activeNow,
      upcoming14d,
      seasonLong,
      unscheduled,
      tagsByEventId,
      searchStringsByEventId,
      categoryFilter,
      setCategoryFilter,
      searchQuery,
      setSearchQuery,
      tagPreset,
      setTagPreset,
      showSeasonLong,
      setShowSeasonLong,
      handleSyncLive,
      handleDismissSyncMessage,
      handleResetToBundled,
      resetFilters,
    }),
    [
      panelRef,
      syncState,
      isLiveSynced,
      syncedAt,
      sourceLabel,
      windowStart,
      windowEnd,
      companionFeeds,
      totalWindowCounts,
      activeNow,
      upcoming14d,
      seasonLong,
      unscheduled,
      tagsByEventId,
      searchStringsByEventId,
      categoryFilter,
      searchQuery,
      tagPreset,
      showSeasonLong,
      handleSyncLive,
      handleDismissSyncMessage,
      handleResetToBundled,
      resetFilters,
    ]
  );
}
