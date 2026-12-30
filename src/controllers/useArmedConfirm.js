import { useCallback, useState, useSyncExternalStore } from 'react';
import {
  createKeyedResetConfirmStore,
  createResetConfirmStore,
} from '../models/machines/resetConfirmMachine';

/**
 * React 19 controller hook for two-step confirmation of a single destructive action.
 */
export function useArmedConfirm(onConfirmed, timeoutMs = 3500) {
  const [store] = useState(() => createResetConfirmStore(timeoutMs));
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot
  );

  const trigger = useCallback(() => store.handleClick(onConfirmed), [store, onConfirmed]);

  return [state === 'armed', trigger];
}

/**
 * React 19 controller hook for two-step confirmation across keyed list-item actions.
 */
export function useKeyedArmedConfirm(timeoutMs = 3500) {
  const [store] = useState(() => createKeyedResetConfirmStore(timeoutMs));
  const armedKey = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot
  );

  const trigger = useCallback(
    (key, onConfirmed) => store.handleClick(key, onConfirmed),
    [store]
  );

  return [armedKey, trigger];
}
