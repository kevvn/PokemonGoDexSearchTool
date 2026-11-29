/**
 * Pure finite state machine for live ScrapedDuck upcoming events synchronization.
 * Leaf module (zero imports) — transitions `idle | syncing | synced | offline | error`
 * with double-submit guard and `lastSyncedAt` preservation across transient failures.
 */

export const INITIAL_UPCOMING_SYNC_STATE = Object.freeze({
  status: 'idle', // 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
  message: null,
  lastSyncedAt: null,
});

export function upcomingEventsSyncReducer(state, event) {
  switch (event?.type) {
    case 'START_SYNC':
      if (state.status === 'syncing') return state;
      return {
        status: 'syncing',
        message: null,
        lastSyncedAt: state.lastSyncedAt,
      };

    case 'SYNC_OFFLINE':
      return {
        status: 'offline',
        message:
          event.message ||
          'Offline mode active — showing cached upcoming events.',
        lastSyncedAt: state.lastSyncedAt,
      };

    case 'SYNC_SUCCESS':
      return {
        status: 'synced',
        message: String(event.message ?? 'Synced live upcoming events from ScrapedDuck.'),
        lastSyncedAt: event.syncedAt ?? event.lastSyncedAt ?? state.lastSyncedAt,
      };

    case 'SYNC_ERROR':
      return {
        status: 'error',
        message: String(event.message ?? 'Sync failed — showing cached upcoming events.'),
        lastSyncedAt: state.lastSyncedAt,
      };

    case 'DISMISS_MESSAGE':
      if (!state.message && state.status === 'idle') return state;
      return {
        status: state.status === 'syncing' ? 'syncing' : 'idle',
        message: null,
        lastSyncedAt: state.lastSyncedAt,
      };

    default:
      return state;
  }
}
