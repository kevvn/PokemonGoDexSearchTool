/**
 * Node-compatible browser environment mock for testing createPersistentStore,
 * offline guards (navigator.onLine), corrupted localStorage recovery, and
 * QuotaExceededError handling inside Vitest's `node` environment.
 */
export function installMockBrowserEnv({
  initialStorage = {},
  onLine = true,
  throwQuotaOnSet = false,
} = {}) {
  const prevWindow = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;
  const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevOnLineDesc =
    globalThis.navigator &&
    Object.getOwnPropertyDescriptor(globalThis.navigator, 'onLine');

  const backingStore = new Map(Object.entries(initialStorage));
  const listeners = new Map();
  let quotaErrorEnabled = Boolean(throwQuotaOnSet);
  let currentOnLine = Boolean(onLine);

  const storage = {
    get length() {
      return backingStore.size;
    },
    key(index) {
      return Array.from(backingStore.keys())[index] ?? null;
    },
    getItem(key) {
      return backingStore.has(String(key)) ? backingStore.get(String(key)) : null;
    },
    setItem(key, value) {
      if (quotaErrorEnabled) {
        throw typeof DOMException !== 'undefined'
          ? new DOMException('Storage quota exceeded', 'QuotaExceededError')
          : Object.assign(new Error('Storage quota exceeded'), { name: 'QuotaExceededError' });
      }
      backingStore.set(String(key), String(value));
    },
    removeItem(key) {
      backingStore.delete(String(key));
    },
    clear() {
      backingStore.clear();
    },
    dump() {
      return Object.fromEntries(backingStore.entries());
    },
  };

  const win = {
    localStorage: storage,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const fns = listeners.get(event?.type);
      if (fns) {
        for (const fn of Array.from(fns)) {
          fn(event);
        }
      }
      return true;
    },
  };

  globalThis.window = win;
  globalThis.localStorage = storage;

  const applyNavigatorOnLine = (val) => {
    currentOnLine = Boolean(val);
    if (globalThis.navigator && typeof globalThis.navigator === 'object') {
      try {
        Object.defineProperty(globalThis.navigator, 'onLine', {
          configurable: true,
          enumerable: true,
          get: () => currentOnLine,
        });
        return;
      } catch {
        // Fallback: override globalThis.navigator descriptor if navigator.onLine is non-configurable
      }
    }
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: {
        ...(globalThis.navigator || {}),
        onLine: currentOnLine,
      },
    });
  };

  applyNavigatorOnLine(currentOnLine);

  const setOnLine = (next) => {
    applyNavigatorOnLine(next);
  };

  const setThrowQuota = (enabled) => {
    quotaErrorEnabled = Boolean(enabled);
  };

  const restore = () => {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }

    if (prevLocalStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prevLocalStorage;
    }

    if (prevOnLineDesc && globalThis.navigator) {
      try {
        Object.defineProperty(globalThis.navigator, 'onLine', prevOnLineDesc);
      } catch {
        // Ignore if navigator was replaced below
      }
    } else if (globalThis.navigator && 'onLine' in globalThis.navigator && !prevOnLineDesc) {
      try {
        delete globalThis.navigator.onLine;
      } catch {
        // Ignore non-deletable built-in
      }
    }

    if (prevNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc);
    } else {
      delete globalThis.navigator;
    }
  };

  return {
    storage,
    win,
    setOnLine,
    setThrowQuota,
    restore,
  };
}
