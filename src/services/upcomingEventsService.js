import {
  SCRAPEDUCK_ENDPOINTS,
  UPCOMING_EVENTS_SOURCE_LABEL,
  isValidUpcomingEventsCache,
  normalizeUpcomingEventsPayload,
} from '../models/events/upcomingEventsModel';

export const DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS = 10000;

const MAX_SAFE_TIMEOUT_MS = 2_147_483_647;
const COMPANION_FEED_KEYS = Object.freeze(['raids', 'research', 'eggs', 'rocketLineups']);

function normalizeTimeoutMs(timeoutMs) {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS;
  }
  return Math.max(1, Math.min(Math.floor(timeoutMs), MAX_SAFE_TIMEOUT_MS));
}

function createAbortError(reason) {
  if (reason instanceof Error && reason.name === 'AbortError') {
    return reason;
  }

  let message = 'ScrapedDuck request aborted';
  if (typeof reason === 'string' && reason.trim()) {
    message = reason;
  } else if (reason instanceof Error && reason.message) {
    message = reason.message;
  } else if (
    reason !== null &&
    typeof reason === 'object' &&
    typeof reason.message === 'string' &&
    reason.message.trim()
  ) {
    message = reason.message;
  }

  const err =
    typeof DOMException !== 'undefined'
      ? new DOMException(message, 'AbortError')
      : Object.assign(new Error(message), { name: 'AbortError' });

  if (reason !== undefined) {
    err.cause = reason;
  }

  return err;
}

function invokeSafely(fn) {
  try {
    return Promise.resolve(fn());
  } catch (err) {
    return Promise.reject(err);
  }
}

/**
 * Pure stateless network service: fetches ScrapedDuck's primary events feed concurrently
 * with its 4 companion feeds (raids, research, eggs, rocketLineups) and returns a
 * normalized, validated `UpcomingEventsCache` payload without mutating any store.
 */
export async function fetchLiveUpcomingEvents(options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const {
    fetchImpl = typeof fetch === 'function' ? fetch : null,
    timeoutMs = DEFAULT_UPCOMING_EVENTS_TIMEOUT_MS,
    signal = null,
    pokedex = undefined,
    metaSnapshot = null,
    metaCache = null,
    syncedAt = null,
  } = safeOptions;

  // 1. Pre-abort gate BEFORE fetch validation, timers, or event listeners.
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  // 2. Validate injectable fetch implementation.
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchLiveUpcomingEvents requires a valid fetch function.');
  }

  const effectiveTimeoutMs = normalizeTimeoutMs(timeoutMs);
  const internalController = typeof AbortController !== 'undefined' ? new AbortController() : null;

  let externallyAborted = false;
  let timedOut = false;
  let timeoutId = null;
  let isCancelled = false;
  let cancelReason = null;
  let settledAll = false;
  const cancelWaiters = new Set();

  const triggerCancel = (reason) => {
    if (isCancelled) return;
    isCancelled = true;
    cancelReason = reason;
    for (const resolveWaiter of cancelWaiters) {
      resolveWaiter(reason);
    }
    cancelWaiters.clear();
  };

  const raceWithCancellation = (workPromise) => {
    // Wrap workPromise into a settled outcome object so if cancellation wins the race,
    // a later rejection from a non-cooperative fetch mock never becomes an unhandled rejection.
    const guardedWork = Promise.resolve(workPromise).then(
      (value) => ({ status: 'fulfilled', value }),
      (error) => ({ status: 'rejected', error })
    );

    if (isCancelled) {
      return Promise.resolve({ status: 'cancelled', reason: cancelReason });
    }

    let waiter = null;
    const cancelPromise = new Promise((resolve) => {
      waiter = (reason) => resolve({ status: 'cancelled', reason });
      cancelWaiters.add(waiter);
    });

    return Promise.race([guardedWork, cancelPromise]).finally(() => {
      if (waiter) {
        cancelWaiters.delete(waiter);
      }
    });
  };

  const onExternalAbort = () => {
    if (externallyAborted) return;
    externallyAborted = true;
    const abortErr = createAbortError(signal?.reason);
    internalController?.abort(abortErr);
    triggerCancel(abortErr);
  };

  const onTimeout = () => {
    if (externallyAborted) return;
    if (signal?.aborted) {
      onExternalAbort();
      return;
    }
    timedOut = true;
    const timeoutErr = new Error(
      `ScrapedDuck events request timed out after ${effectiveTimeoutMs}ms`
    );
    internalController?.abort(timeoutErr);
    triggerCancel(timeoutErr);
  };

  const hasAbortListenerApi = Boolean(signal && typeof signal.addEventListener === 'function');
  if (hasAbortListenerApi) {
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  timeoutId = setTimeout(onTimeout, effectiveTimeoutMs);

  const fetchFeedJson = async (url, label) => {
    if (signal?.aborted && !externallyAborted) {
      onExternalAbort();
    }
    if (isCancelled) {
      throw cancelReason;
    }

    const responseOutcome = await raceWithCancellation(
      invokeSafely(() =>
        fetchImpl(url, {
          cache: 'no-cache',
          signal: internalController?.signal,
        })
      )
    );

    if (responseOutcome.status === 'cancelled') {
      throw responseOutcome.reason;
    }
    if (responseOutcome.status === 'rejected') {
      throw responseOutcome.error;
    }

    const response = responseOutcome.value;
    if (!response || typeof response !== 'object') {
      throw new Error(`ScrapedDuck returned an invalid response for ${label}`);
    }
    if (!response.ok) {
      throw new Error(`ScrapedDuck HTTP ${response.status} for ${label}`);
    }
    if (typeof response.json !== 'function') {
      throw new Error(`ScrapedDuck response missing json() for ${label}`);
    }

    if (signal?.aborted && !externallyAborted) {
      onExternalAbort();
    }
    if (isCancelled) {
      throw cancelReason;
    }

    const jsonOutcome = await raceWithCancellation(
      invokeSafely(() => response.json())
    );

    if (jsonOutcome.status === 'cancelled') {
      throw jsonOutcome.reason;
    }
    if (jsonOutcome.status === 'rejected') {
      throw jsonOutcome.error;
    }

    return jsonOutcome.value;
  };

  const fetchPrimaryEvents = async () => {
    try {
      const data = await fetchFeedJson(SCRAPEDUCK_ENDPOINTS.events, 'events');
      if (!Array.isArray(data)) {
        throw new Error('ScrapedDuck events payload is not an array');
      }
      return data;
    } catch (err) {
      if (externallyAborted || signal?.aborted) {
        throw createAbortError(signal?.reason);
      }
      if (timedOut) {
        throw new Error(`ScrapedDuck events request timed out after ${effectiveTimeoutMs}ms`);
      }
      internalController?.abort(err);
      triggerCancel(err);
      throw err;
    }
  };

  const fetchCompanionFeed = async (feedKey) => {
    try {
      const data = await fetchFeedJson(SCRAPEDUCK_ENDPOINTS[feedKey], feedKey);
      return Array.isArray(data) ? data : [];
    } catch {
      if (externallyAborted || signal?.aborted) {
        throw createAbortError(signal?.reason);
      }
      return [];
    }
  };

  let events;
  let raids;
  let research;
  let eggs;
  let rocketLineups;

  try {
    [events, raids, research, eggs, rocketLineups] = await Promise.all([
      fetchPrimaryEvents(),
      ...COMPANION_FEED_KEYS.map((key) => fetchCompanionFeed(key)),
    ]);
    settledAll = true;
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    if (signal && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onExternalAbort);
    }
    if (!settledAll || externallyAborted || signal?.aborted) {
      if (internalController && !internalController.signal.aborted) {
        internalController.abort();
      }
      triggerCancel(
        externallyAborted || signal?.aborted
          ? createAbortError(signal?.reason)
          : new Error('ScrapedDuck sync cancelled')
      );
    }
    cancelWaiters.clear();
  }

  // External abort check ONLY (do NOT check timedOut here so companion timeouts degrade cleanly).
  if (externallyAborted || signal?.aborted) {
    throw createAbortError(signal?.reason);
  }

  const normalized = normalizeUpcomingEventsPayload(
    { events, raids, research, eggs, rocketLineups },
    {
      ...(Array.isArray(pokedex) ? { pokedex } : {}),
      metaSnapshot,
      metaCache,
      ...(syncedAt ? { syncedAt } : {}),
      source: UPCOMING_EVENTS_SOURCE_LABEL,
      isLiveSynced: true,
    }
  );

  if (events.length > 0 && normalized.events.length === 0) {
    throw new Error('ScrapedDuck events payload contained no valid events');
  }

  if (!isValidUpcomingEventsCache(normalized)) {
    throw new Error('ScrapedDuck normalized upcoming events payload failed validation');
  }

  return normalized;
}
