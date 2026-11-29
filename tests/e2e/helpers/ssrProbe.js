import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * Renders a React 19 component to static HTML markup without JSX syntax
 * in `.e2e.js` files and without exporting PascalCase component symbols
 * (avoiding eslint react-refresh/only-export-components warnings).
 */
export function renderComponentHtml(Component, props = {}, children = null) {
  const element =
    children === null
      ? React.createElement(Component, props)
      : React.createElement(Component, props, children);
  return renderToStaticMarkup(element);
}

/**
 * Executes a React 19 hook inside a single SSR render pass and returns
 * the hook's return value (plus rendered markup if needed).
 */
export function renderHookValue(useHook, ...args) {
  let captured;
  function HookProbe() {
    captured = useHook(...args);
    return null;
  }
  renderToStaticMarkup(React.createElement(HookProbe));
  return captured;
}

/**
 * Normalizes valid controller return shapes across flat or nested bucket properties.
 */
export function extractControllerBuckets(result) {
  if (!result || typeof result !== 'object') {
    return {};
  }
  if (Array.isArray(result.activeNow) || Array.isArray(result.upcoming14d)) {
    return {
      activeNow: result.activeNow,
      upcoming14d: result.upcoming14d,
      seasonLong: result.seasonLong,
      unscheduled: result.unscheduled,
    };
  }
  const nested = result.buckets || result.windowed || result.filteredBuckets || {};
  return {
    activeNow: nested.activeNow,
    upcoming14d: nested.upcoming14d,
    seasonLong: nested.seasonLong,
    unscheduled: nested.unscheduled,
  };
}

/**
 * Extracts the sync FSM state object across valid controller naming variants.
 */
export function extractSyncState(result) {
  return result?.syncState ?? result?.upcomingSyncState ?? result?.eventsSyncState;
}

/**
 * Extracts the sync action handler across valid controller naming variants.
 */
export function extractSyncHandler(result) {
  return (
    result?.handleSyncLive ||
    result?.syncLive ||
    result?.onSyncLive ||
    result?.handleSyncUpcoming ||
    result?.handleSyncEvents ||
    result?.handleSync
  );
}

/**
 * Extracts the actual 2nd argument dependency array literal `[...]` from every
 * `useMemo(fn, [deps])` call using a balanced parenthesis/bracket/brace scan
 * that skips comments and string/template literals.
 */
export function extractUseMemoDepArrays(source) {
  const results = [];
  const len = source.length;

  const isIdentChar = (ch) => /[a-zA-Z0-9_$]/.test(ch);

  const skipCommentOrString = (idx) => {
    const ch = source[idx];
    const next = source[idx + 1];
    if (ch === '/' && next === '/') {
      let j = idx + 2;
      while (j < len && source[j] !== '\n') j += 1;
      return j;
    }
    if (ch === '/' && next === '*') {
      let j = idx + 2;
      while (j < len - 1 && !(source[j] === '*' && source[j + 1] === '/')) j += 1;
      return Math.min(len, j + 2);
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      let j = idx + 1;
      while (j < len) {
        if (source[j] === '\\') {
          j += 2;
          continue;
        }
        if (source[j] === quote) return j + 1;
        j += 1;
      }
      return len;
    }
    return idx;
  };

  let i = 0;
  while (i < len) {
    const afterSkip = skipCommentOrString(i);
    if (afterSkip !== i) {
      i = afterSkip;
      continue;
    }

    if (
      source.startsWith('useMemo', i) &&
      (i === 0 || !isIdentChar(source[i - 1])) &&
      !isIdentChar(source[i + 7] || '')
    ) {
      let j = i + 7;
      while (j < len && /\s/.test(source[j])) j += 1;
      if (source[j] === '(') {
        let depth = 1;
        let commaPos = -1;
        j += 1;
        while (j < len && depth > 0) {
          const skipped = skipCommentOrString(j);
          if (skipped !== j) {
            j = skipped;
            continue;
          }
          const c = source[j];
          if (c === '(' || c === '[' || c === '{') {
            depth += 1;
          } else if (c === ')' || c === ']' || c === '}') {
            depth -= 1;
            if (depth === 0) break;
          } else if (c === ',' && depth === 1 && commaPos === -1) {
            commaPos = j;
          }
          j += 1;
        }

        if (commaPos !== -1) {
          let k = commaPos + 1;
          while (k < j) {
            if (/\s/.test(source[k])) {
              k += 1;
              continue;
            }
            const skipped = skipCommentOrString(k);
            if (skipped !== k) {
              k = skipped;
              continue;
            }
            break;
          }
          if (source[k] === '[') {
            const arrStart = k;
            let arrDepth = 1;
            k += 1;
            while (k < j && arrDepth > 0) {
              const skipped = skipCommentOrString(k);
              if (skipped !== k) {
                k = skipped;
                continue;
              }
              if (source[k] === '[') arrDepth += 1;
              else if (source[k] === ']') arrDepth -= 1;
              k += 1;
            }
            if (arrDepth === 0) {
              results.push(source.slice(arrStart, k));
            }
          }
        }
        i = j + 1;
        continue;
      }
    }
    i += 1;
  }

  return results;
}
