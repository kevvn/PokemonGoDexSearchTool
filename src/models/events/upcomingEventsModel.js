/**
 * Pure domain model for the Upcoming Events (Next 14 Days) Hub.
 *
 * Responsibilities:
 * - Linear-time O(N) HTML/XSS sanitization, strict ISO timestamp validation, and link sanitization
 *   (mirrored from scripts/fetch_events.js for defense-in-depth on live ScrapedDuck responses)
 * - Timezone-safe naive local ISO vs UTC `Z`/offset parsing & 14-day window partitioning
 * - 6-step Pokémon species resolution (Mega, Super Mega, Primal, Shadow, Dynamax, Gigantamax,
 *   regional forms, costumes, parentheticals, title extraction) + dynamic family expansion
 * - Companion feed dual-shape normalization & active event enrichment (raids, research, eggs, rocket)
 * - Decoupled live PvP/PvE/Max meta enrichment (`enrichEventWithMeta`)
 * - Offline-first validated persistent store (`upcomingEventsStore`, key `pogo_upcoming_events_v1`)
 */
import bundledLiveEventsSnapshot from '../../data/live_events_snapshot.json';
import bundledPokedex from '../../data/pokedex.json';
import { COMMUNITY_DAY_EVENTS } from '../communityDayModel';
import {
  canSpeciesEvolve,
  getFamilyIdsByDexId,
  getPokedexEntryById,
} from '../familyModel';
import {
  buildNameToIdMap,
  getActiveMetaSnapshot,
  resolveDexId,
} from '../metaCacheModel';
import { getPixelSpriteUrl } from '../spriteUrls';
import { createPersistentStore } from '../storage/createPersistentStore';
import {
  getTodayPlainDateString,
  isValidIsoDateString,
} from './eventAgeUtils';

export const SCRAPEDUCK_BASE_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data';

export const SCRAPEDUCK_ENDPOINTS = Object.freeze({
  events: `${SCRAPEDUCK_BASE_URL}/events.min.json`,
  raids: `${SCRAPEDUCK_BASE_URL}/raids.min.json`,
  research: `${SCRAPEDUCK_BASE_URL}/research.min.json`,
  eggs: `${SCRAPEDUCK_BASE_URL}/eggs.min.json`,
  rocketLineups: `${SCRAPEDUCK_BASE_URL}/rocketLineups.min.json`,
});

export const UPCOMING_EVENTS_STORAGE_KEY = 'pogo_upcoming_events_v1';
export const UPCOMING_EVENTS_SCHEMA_VERSION = 1;
export const UPCOMING_EVENTS_SOURCE_LABEL = 'ScrapedDuck / LeekDuck.com';

const NAMED_HTML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  times: '×',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  eacute: 'é',
  Eacute: 'É',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  trade: '™',
  reg: '®',
  copy: '©',
});

const ISO_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:(Z)|([+-])(\d{2}):?(\d{2}))?$/;

const FLEXIBLE_EVENT_TS_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:(Z)|([+-])(\d{2}):?(\d{2}))?)?$/;

const BLOCK_SPACE_TAGS = new Set([
  'p',
  'div',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'tr',
  'td',
  'th',
  'blockquote',
  'section',
  'article',
]);

const SHORT_SPECIES_WHITELIST = new Set(['mew', 'muk']);

const TITLE_EXTRACTION_SKIP_TYPES = new Set([
  'go-battle-league',
  'season',
  'go-pass',
  'choose-your-path',
]);

const MAJOR_CITY_EVENT_TYPES = new Set([
  'pokemon-go-fest',
  'pokemon-go-tour',
  'city-safari',
  'safari-zone',
  'go-wild-area',
]);

const POKEMON_REGION_NAMES = new Set([
  'kanto',
  'johto',
  'hoenn',
  'sinnoh',
  'unova',
  'kalos',
  'alola',
  'galar',
  'hisui',
  'paldea',
  'global',
]);

const NON_CITY_EVENT_SUBTITLES = new Set([
  'finale',
  'max finale',
  'global finale',
  'ultra unlock',
  'encore',
]);

const BACKGROUND_LIKELY_TYPES = new Set([
  'pokemon-go-fest',
  'pokemon-go-tour',
  'go-wild-area',
  'city-safari',
  'safari-zone',
  'community-day',
]);

// Longest phrases first so prefix matching never leaves fragments behind
const COSTUME_PREFIXES = Object.freeze([
  'Halloween Mischief',
  'Spooky Festival',
  "Captain's Hat",
  'Captain Hat',
  'Flower Crown',
  'Festive Hat',
  "New Year's",
  'Safari Hat',
  'Moon Crown',
  'Moon Scarf',
  'Blue Scarf',
  'Party Hat',
  'Witch Hat',
  'Santa Hat',
  'Sun Crown',
  'Sun Scarf',
  'Red Scarf',
  'Sunglasses',
  'Rock Star',
  'Detective',
  'New Year',
  'Pop Star',
  'Explorer',
  'Costumed',
  'Horizons',
  'Armored',
  'Holiday',
  'Festive',
  'Balloon',
  'Flying',
  'Summer',
  'Winter',
  'Spring',
  'Autumn',
  'Ph.D.',
  'Clone',
  'Visor',
  'Scarf',
  'Libre',
  'Belle',
  'Tiara',
  'Crown',
  'Cake',
]);

const CANONICAL_META_BADGE_ORDER = Object.freeze([
  'GL Top 100',
  'UL Top 100',
  'ML Top 100',
  'PvE Top',
  'Max Atk',
  'Max Tank',
  'Max Heal',
]);

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_MINUTE = 60 * 1000;

const DEFAULT_NAME_TO_ID_MAP = buildNameToIdMap(bundledPokedex);
const TITLE_INDEX_CACHE = new WeakMap();

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isAsciiLetter(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagNameChar(code) {
  return (
    isAsciiLetter(code) ||
    (code >= 48 && code <= 57) ||
    code === 45 ||
    code === 58
  );
}

function isHtmlWhitespace(code) {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

function hasUnsafeLinkChars(str) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (
      code <= 0x20 ||
      code === 0x7f ||
      code === 34 ||
      code === 39 ||
      code === 60 ||
      code === 62
    ) {
      return true;
    }
  }
  return false;
}

function positiveIntOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object' || Object.isFrozen(obj)) return obj;
  Object.freeze(obj);
  for (const value of Object.values(obj)) {
    deepFreeze(value);
  }
  return obj;
}

function validateCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() + 1 === month &&
    utcDate.getUTCDate() === day
  );
}

function validateOffset(offsetHour, offsetMin) {
  return !(
    offsetHour < 0 ||
    offsetHour > 14 ||
    offsetMin < 0 ||
    offsetMin > 59 ||
    (offsetHour === 14 && offsetMin > 0)
  );
}

/**
 * Strict ISO-8601 timestamp validator preserving valid naive local ISO and UTC/offset
 * timestamps verbatim while rejecting impossible calendar dates and out-of-range offsets.
 */
export function sanitizeIsoTimestamp(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = ISO_TIMESTAMP_REGEX.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (hour > 23 || minute > 59 || second > 59) return null;
  if (!validateCalendarDate(year, month, day)) return null;

  if (match[8]) {
    const offsetHour = Number(match[9]);
    const offsetMin = Number(match[10]);
    if (!validateOffset(offsetHour, offsetMin)) return null;
  }

  return trimmed;
}

/**
 * Strict event URL sanitizer blocking control chars, whitespace, quotes, angle brackets,
 * non-http(s) protocols, and CORS-unsafe `cdn.leekduck.com` URLs.
 */
export function sanitizeEventLink(rawLink) {
  if (typeof rawLink !== 'string') return '';
  const trimmed = rawLink.trim();
  if (!trimmed || hasUnsafeLinkChars(trimmed)) return '';
  if (/cdn\.leekduck\.com/i.test(trimmed)) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
    if (parsed.hostname.toLowerCase() === 'cdn.leekduck.com') return '';
    return trimmed;
  } catch {
    return '';
  }
}

/**
 * Guaranteed O(N) HTML tag/comment detector.
 */
export function hasHtmlTag(value) {
  if (typeof value !== 'string' || value.length < 3) return false;
  if (value.includes('<!--')) return true;

  const lastGt = value.lastIndexOf('>');
  if (lastGt === -1) return false;

  let i = 0;
  while (i < lastGt) {
    const lt = value.indexOf('<', i);
    if (lt === -1 || lt >= lastGt) return false;

    const nextCode = value.charCodeAt(lt + 1);
    const nameStart = nextCode === 47 ? lt + 2 : lt + 1;
    if (nameStart < lastGt && isAsciiLetter(value.charCodeAt(nameStart))) {
      return true;
    }
    i = lt + 1;
  }

  return false;
}

function findClosingBlockTag(lowerInput, tagName, fromIdx) {
  const needle = `</${tagName}`;
  const len = lowerInput.length;
  let pos = fromIdx;

  while (pos < len) {
    const idx = lowerInput.indexOf(needle, pos);
    if (idx === -1) return -1;
    let after = idx + needle.length;
    while (after < len && isHtmlWhitespace(lowerInput.charCodeAt(after))) {
      after += 1;
    }
    if (after < len && lowerInput.charCodeAt(after) === 62) {
      return after;
    }
    pos = after;
  }

  return -1;
}

function endsWithTagPrefix(chunks) {
  let suffix = '';
  for (let idx = chunks.length - 1; idx >= 0 && suffix.length < 3; idx--) {
    const chunk = chunks[idx];
    if (!chunk) continue;
    const needed = 3 - suffix.length;
    suffix = (chunk.length > needed ? chunk.slice(-needed) : chunk) + suffix;
  }
  return (
    suffix.endsWith('<') ||
    suffix.endsWith('</') ||
    suffix.endsWith('<!') ||
    suffix.endsWith('<!-')
  );
}

/**
 * Guaranteed O(N) linear HTML markup stripper with splicing protection.
 */
function stripHtmlMarkupLinear(input, { guardSplicing = false } = {}) {
  const len = input.length;
  if (len === 0 || !input.includes('<')) return input;

  const lastGt = input.lastIndexOf('>');
  let lastSingleQuote = -2;
  let lastDoubleQuote = -2;
  let lowerInput = null;

  const findTagClose = (startPos) => {
    if (startPos > lastGt) return -1;

    if (lastSingleQuote === -2) {
      lastSingleQuote = input.lastIndexOf("'");
      lastDoubleQuote = input.lastIndexOf('"');
    }

    let pos = startPos;
    while (pos <= lastGt) {
      const ch = input.charCodeAt(pos);
      if (ch === 62) {
        return pos;
      }

      if (ch === 34 && pos < lastDoubleQuote) {
        const endQ = input.indexOf('"', pos + 1);
        if (endQ !== -1 && endQ < lastGt) {
          pos = endQ + 1;
          continue;
        }
      } else if (ch === 39 && pos < lastSingleQuote) {
        const endQ = input.indexOf("'", pos + 1);
        if (endQ !== -1 && endQ < lastGt) {
          pos = endQ + 1;
          continue;
        }
      }

      pos += 1;
    }

    return -1;
  };

  const out = [];
  let i = 0;
  let chunkStart = 0;

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) break;

    if (input.startsWith('<!--', lt)) {
      if (lt > chunkStart) out.push(input.slice(chunkStart, lt));
      out.push(' ');
      const closeComment = input.indexOf('-->', lt + 4);
      if (closeComment === -1) {
        chunkStart = len;
        i = len;
        break;
      }
      i = closeComment + 3;
      chunkStart = i;
      continue;
    }

    if (lt + 1 >= len) {
      i = lt + 1;
      continue;
    }

    const nextCode = input.charCodeAt(lt + 1);
    const isClosing = nextCode === 47;
    const nameStart = isClosing ? lt + 2 : lt + 1;
    if (nameStart >= len || !isAsciiLetter(input.charCodeAt(nameStart))) {
      i = lt + 1;
      continue;
    }

    let nameEnd = nameStart + 1;
    while (nameEnd < len && isTagNameChar(input.charCodeAt(nameEnd))) {
      nameEnd += 1;
    }
    const tagName = input.slice(nameStart, nameEnd).toLowerCase();

    if (!isClosing && (tagName === 'script' || tagName === 'style')) {
      const boundaryCode = nameEnd < len ? input.charCodeAt(nameEnd) : -1;
      const isValidBlockBoundary =
        boundaryCode === -1 ||
        isHtmlWhitespace(boundaryCode) ||
        boundaryCode === 47 ||
        boundaryCode === 62;

      if (isValidBlockBoundary) {
        if (lt > chunkStart) out.push(input.slice(chunkStart, lt));
        out.push(' ');
        const openGt = findTagClose(nameEnd);
        if (openGt === -1) {
          chunkStart = len;
          i = len;
          break;
        }
        if (lowerInput === null) lowerInput = input.toLowerCase();
        const closeGt = findClosingBlockTag(lowerInput, tagName, openGt + 1);
        if (closeGt === -1) {
          chunkStart = len;
          i = len;
          break;
        }
        i = closeGt + 1;
        chunkStart = i;
        continue;
      }
    }

    if (lt >= lastGt) {
      i = lt + 1;
      continue;
    }

    const closeGt = findTagClose(nameEnd);
    if (closeGt === -1) {
      i = lt + 1;
      continue;
    }

    if (lt > chunkStart) out.push(input.slice(chunkStart, lt));
    if (
      tagName === 'br' ||
      (isClosing && BLOCK_SPACE_TAGS.has(tagName)) ||
      (guardSplicing && endsWithTagPrefix(out))
    ) {
      out.push(' ');
    }
    i = closeGt + 1;
    chunkStart = i;
  }

  if (chunkStart < len) {
    out.push(input.slice(chunkStart));
  }

  return out.join('');
}

function decodeHtmlEntitiesSinglePass(input) {
  if (!input.includes('&')) return input;
  return input.replace(
    /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z][a-zA-Z0-9]+));/g,
    (match, hex, dec, named) => {
      if (named) {
        return Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, named)
          ? NAMED_HTML_ENTITIES[named]
          : match;
      }
      const codePoint = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
      const isDisallowedControl =
        (codePoint < 0x20 && codePoint !== 0x09 && codePoint !== 0x0a && codePoint !== 0x0d) ||
        (codePoint >= 0x7f && codePoint <= 0x9f);
      if (
        !Number.isInteger(codePoint) ||
        codePoint <= 0 ||
        codePoint > 0x10ffff ||
        (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
        isDisallowedControl
      ) {
        return match;
      }
      if (codePoint === 0xa0) return ' ';
      return String.fromCodePoint(codePoint);
    }
  );
}

function neutralizeResidualHtmlTagsLinear(input) {
  const len = input.length;
  if (len < 3) return input;

  const lastGt = input.lastIndexOf('>');
  const out = [];
  let i = 0;
  let chunkStart = 0;

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) break;

    let shouldNeutralize = false;
    if (input.startsWith('<!--', lt)) {
      shouldNeutralize = true;
    } else if (lt < lastGt && lt + 1 < len) {
      const nextCode = input.charCodeAt(lt + 1);
      const nameStart = nextCode === 47 ? lt + 2 : lt + 1;
      if (nameStart < lastGt && isAsciiLetter(input.charCodeAt(nameStart))) {
        shouldNeutralize = true;
      }
    }

    if (shouldNeutralize) {
      out.push(input.slice(chunkStart, lt + 1), ' ');
      chunkStart = lt + 1;
    }
    i = lt + 1;
  }

  if (chunkStart === 0) return input;
  if (chunkStart < len) out.push(input.slice(chunkStart));
  return out.join('');
}

/**
 * Strips HTML markup in strict linear O(N) time and decodes HTML entities in a single pass
 * without double-unescaping, neutralizing any nested or entity-smuggled tags/comments.
 */
export function stripHtmlSafe(value) {
  if (typeof value !== 'string' || value.length === 0) return '';

  const strippedRaw = stripHtmlMarkupLinear(value);
  const decoded = decodeHtmlEntitiesSinglePass(strippedRaw);
  let cleaned = decoded;

  if (cleaned.includes('<')) {
    cleaned = stripHtmlMarkupLinear(cleaned);
    if (hasHtmlTag(cleaned)) {
      cleaned = stripHtmlMarkupLinear(cleaned, { guardSplicing: true });
      if (hasHtmlTag(cleaned)) {
        cleaned = neutralizeResidualHtmlTagsLinear(cleaned);
      }
    }
  }

  return cleaned
    .replace(/[\u00a0\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Parses naive local ISO wall-clock timestamps, UTC `Z`/offset ISO timestamps, and date-only strings.
 * Preserves naive local wall-clock dates without UTC shift.
 */
export function parseEventTimestamp(isoStr) {
  if (typeof isoStr !== 'string') {
    return { date: null, isUtc: false, dateKey: null };
  }
  const trimmed = isoStr.trim();
  const match = FLEXIBLE_EVENT_TS_REGEX.exec(trimmed);
  if (!match) {
    return { date: null, isUtc: false, dateKey: null };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const frac = match[7] || '';
  const hasUtcSuffix = Boolean(match[8] || match[9]);

  if (hour > 23 || minute > 59 || second > 59 || !validateCalendarDate(year, month, day)) {
    return { date: null, isUtc: false, dateKey: null };
  }

  if (match[9]) {
    const offsetHour = Number(match[10]);
    const offsetMin = Number(match[11]);
    if (!validateOffset(offsetHour, offsetMin)) {
      return { date: null, isUtc: false, dateKey: null };
    }
  }

  if (hasUtcSuffix) {
    const date = new Date(trimmed);
    if (Number.isNaN(date.getTime())) {
      return { date: null, isUtc: false, dateKey: null };
    }
    return {
      date,
      isUtc: true,
      dateKey: formatLocalDateKey(date),
    };
  }

  const ms = frac ? Number(frac.slice(0, 3).padEnd(3, '0')) : 0;
  const date = new Date(year, month - 1, day, hour, minute, second, ms);
  if (Number.isNaN(date.getTime())) {
    return { date: null, isUtc: false, dateKey: null };
  }

  return {
    date,
    isUtc: false,
    dateKey: `${match[1]}-${match[2]}-${match[3]}`,
  };
}

function formatCountdown(prefix, diffMs) {
  const safeMs = Math.max(0, diffMs);
  const totalMinutes = Math.max(1, Math.ceil(safeMs / MS_PER_MINUTE));
  if (totalMinutes < 60) {
    return `${prefix} ${totalMinutes}m`;
  }
  const totalHours = Math.floor(safeMs / MS_PER_HOUR);
  const remMinutes = Math.floor((safeMs % MS_PER_HOUR) / MS_PER_MINUTE);
  if (totalHours < 24) {
    return remMinutes > 0 ? `${prefix} ${totalHours}h ${remMinutes}m` : `${prefix} ${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (prefix === 'Starts in') {
    return days < 3 && remHours > 0 ? `${prefix} ${days}d ${remHours}h` : `${prefix} ${days}d`;
  }
  return days < 7 && remHours > 0 ? `${prefix} ${days}d ${remHours}h` : `${prefix} ${days}d`;
}

/**
 * Partitions normalized events into mutually exclusive 14-day window buckets without mutating input.
 */
export function filterUpcomingEventsWindow(
  events,
  { referenceDate = null, now = null, windowDays = 14 } = {}
) {
  const safeWindowDays =
    Number.isFinite(windowDays) && windowDays >= 0 ? Math.floor(windowDays) : 14;
  const todayStr = getTodayPlainDateString();
  const effectiveRefDate = isValidIsoDateString(referenceDate) ? referenceDate : todayStr;
  const [ry, rm, rd] = effectiveRefDate.split('-').map(Number);

  const windowStart = new Date(ry, rm - 1, rd, 0, 0, 0, 0);
  const windowEndDate = new Date(ry, rm - 1, rd + safeWindowDays, 23, 59, 59, 999);
  const windowEndKey = formatLocalDateKey(windowEndDate);

  let effectiveNow;
  if (now instanceof Date && !Number.isNaN(now.getTime())) {
    effectiveNow = now;
  } else if (effectiveRefDate === todayStr) {
    effectiveNow = new Date();
  } else {
    effectiveNow = new Date(ry, rm - 1, rd, 12, 0, 0, 0);
  }

  const activeNow = [];
  const upcoming14d = [];
  const seasonLong = [];
  const unscheduled = [];

  for (const ev of Array.isArray(events) ? events : []) {
    if (!isPlainObject(ev)) continue;

    const startParsed = parseEventTimestamp(ev.startRaw || ev.startDateKey);
    const endParsed = parseEventTimestamp(ev.endRaw || ev.endDateKey);

    if (!ev.startDateKey || !ev.endDateKey || !startParsed.date || !endParsed.date) {
      unscheduled.push({
        ...ev,
        status: 'unscheduled',
        countdownLabel: 'Schedule TBA',
      });
      continue;
    }

    const startDate = startParsed.date;
    const endDate = endParsed.date;

    if (endDate < startDate) {
      unscheduled.push({
        ...ev,
        status: 'unscheduled',
        countdownLabel: 'Schedule TBA',
      });
      continue;
    }

    if (endDate < windowStart || startDate > windowEndDate) {
      continue;
    }

    let status = null;
    let countdownLabel = '';
    if (startDate <= effectiveNow && endDate >= effectiveNow) {
      status = 'active';
      countdownLabel = formatCountdown('Ends in', endDate.getTime() - effectiveNow.getTime());
    } else if (startDate > effectiveNow) {
      status = 'upcoming';
      countdownLabel = formatCountdown('Starts in', startDate.getTime() - effectiveNow.getTime());
    } else {
      // Ended earlier today before effectiveNow
      continue;
    }

    const decorated = {
      ...ev,
      status,
      countdownLabel,
      _startMs: startDate.getTime(),
      _endMs: endDate.getTime(),
    };

    if (ev.isSeasonLong) {
      seasonLong.push(decorated);
    } else if (status === 'active') {
      activeNow.push(decorated);
    } else {
      upcoming14d.push(decorated);
    }
  }

  activeNow.sort(
    (a, b) => a._endMs - b._endMs || a._startMs - b._startMs || String(a.id).localeCompare(String(b.id))
  );
  upcoming14d.sort(
    (a, b) => a._startMs - b._startMs || a._endMs - b._endMs || String(a.id).localeCompare(String(b.id))
  );
  seasonLong.sort(
    (a, b) =>
      (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) ||
      a._endMs - b._endMs ||
      String(a.id).localeCompare(String(b.id))
  );
  unscheduled.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

  const stripInternal = (list) =>
    list.map((item) => {
      const { _startMs: _s, _endMs: _e, ...rest } = item;
      return rest;
    });

  return {
    activeNow: stripInternal(activeNow),
    upcoming14d: stripInternal(upcoming14d),
    seasonLong: stripInternal(seasonLong),
    unscheduled,
    windowStart: effectiveRefDate,
    windowEnd: windowEndKey,
  };
}

function normalizeSpeciesInputText(raw) {
  return stripHtmlSafe(raw)
    .replace(/♀/g, ' female')
    .replace(/♂/g, ' male')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildVariantTagsList({
  isSuperMega,
  isMega,
  isPrimal,
  isGigantamax,
  isDynamax,
  isShadow,
  regionalForm,
  formLabel,
  costumeLabel,
  isShiny,
}) {
  const tags = [];
  if (isSuperMega) tags.push('Super Mega');
  else if (isMega) tags.push('Mega');
  if (isPrimal) tags.push('Primal');
  if (isGigantamax) tags.push('Gigantamax');
  if (isDynamax) tags.push('Dynamax');
  if (isShadow) tags.push('Shadow');
  if (regionalForm === 'alola') tags.push('Alolan');
  else if (regionalForm === 'galar') tags.push('Galarian');
  else if (regionalForm === 'hisui') tags.push('Hisuian');
  else if (regionalForm === 'paldea') tags.push('Paldean');
  if (formLabel) tags.push(formLabel);
  if (costumeLabel) tags.push(`Costume: ${costumeLabel}`);
  if (isShiny) tags.push('Shiny');
  return tags;
}

/**
 * Deterministic 6-step species resolver handling regional forms, Mega/Super Mega, Primal,
 * Shadow, Dynamax, Gigantamax, costumes, parentheticals, Nidoran gender symbols,
 * Porygon2 vs Porygon, and Spinda pattern numbers.
 */
export function resolveEventSpeciesName(rawName, nameMap = DEFAULT_NAME_TO_ID_MAP) {
  const emptyResult = {
    dexId: null,
    canonicalName: null,
    cleanedName: '',
    variantTags: [],
    regionalForm: null,
    costumeLabel: null,
    formLabel: null,
    isSuperMega: false,
    isMega: false,
    isPrimal: false,
    isShadow: false,
    isDynamax: false,
    isGigantamax: false,
    isShiny: false,
  };

  if (typeof rawName !== 'string' || !rawName.trim()) {
    return emptyResult;
  }

  // Step 1: Normalize Unicode, gender symbols, and punctuation
  const text = normalizeSpeciesInputText(rawName);
  if (!text) return emptyResult;

  // Step 2: Extract & record variant tags BEFORE stripping (prefix & unanchored positions)
  const isSuperMega = /\bsuper\s+mega\b/i.test(text);
  const isMega = !isSuperMega && /\bmega\b/i.test(text);
  const isPrimal = /\bprimal\b/i.test(text);
  const isShadow = /\bshadow\b/i.test(text) && !/\bshadow\s+rider\b/i.test(text);
  const isGigantamax = /\bgigantamax\b|\bg-?max\b/i.test(text);
  const isDynamax = /\bdynamax\b|\bd-?max\b/i.test(text);
  const isShiny = /\bshiny\b/i.test(text);

  let regionalForm = null;
  if (/\balolan\b/i.test(text)) regionalForm = 'alola';
  else if (/\bgalarian\b/i.test(text)) regionalForm = 'galar';
  else if (/\bhisuian\b/i.test(text)) regionalForm = 'hisui';
  else if (/\bpaldean\b/i.test(text)) regionalForm = 'paldea';

  const parenMatch = text.match(/\(([^)]+)\)/);
  let formLabel = parenMatch ? parenMatch[1].trim() : null;
  if (formLabel && /^(?:female|male)$/i.test(formLabel) && /\bnidoran\b/i.test(text)) {
    // Keep gender on Nidoran cleanly without duplicating form label
    formLabel = null;
  }
  if (!formLabel) {
    if (/\bshadow\s+rider\b/i.test(text)) formLabel = 'Shadow Rider';
    else if (/\bice\s+rider\b/i.test(text)) formLabel = 'Ice Rider';
  }

  let costumeLabel = null;
  const suffixCostumeMatch = text.match(/\s+(?:wearing|in|with)\s+(?:an?\s+)?(.+)$/i);
  if (suffixCostumeMatch) {
    costumeLabel = suffixCostumeMatch[1].replace(/\([^)]*\)/g, '').trim();
  }

  // Step 3: Strip extracted modifiers to isolate base species name
  let working = text
    .replace(/\bnidoran\s*\(\s*(female|male)\s*\)/gi, 'Nidoran $1')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+(?:wearing|in|with)\s+.+$/i, '')
    .replace(/\bsuper\s+mega\b/gi, ' ')
    .replace(/\bmega\b/gi, ' ')
    .replace(/\bprimal\b/gi, ' ')
    .replace(/\b(?:shadow|ice)\s+rider\b/gi, ' ')
    .replace(/\bshadow\b/gi, ' ')
    .replace(/\bgigantamax\b|\bg-?max\b/gi, ' ')
    .replace(/\bdynamax\b|\bd-?max\b/gi, ' ')
    .replace(/\bshiny\b/gi, ' ')
    .replace(/\b(?:alolan|galarian|hisuian|paldean)\b/gi, ' ')
    .replace(/\b(?:origin|altered|incarnate|therian)\s+forme\b/gi, ' ')
    .replace(/\b(?:crowned\s+sword|crowned\s+shield|dusk\s+mane|dawn\s+wings|unbound|apex)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Check leading costume prefix if not already extracted via suffix
  for (const prefix of COSTUME_PREFIXES) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^${escaped}\\s+(.+)$`, 'i');
    const m = working.match(re);
    if (m && m[1].trim().length > 0) {
      if (!costumeLabel) costumeLabel = prefix;
      working = m[1].trim();
      break;
    }
  }

  // Strip ONLY space-separated trailing numeric pattern tags (e.g. "Spinda 4" -> "Spinda", preserving "Porygon2")
  const cleanedName = working.replace(/\s+\d+$/, '').replace(/\s+/g, ' ').trim();

  // Step 4: Exact normalized key lookup in nameMap (resolves Porygon2 #233 before any startsWith fallback)
  let dexId = null;
  if (cleanedName && nameMap instanceof Map) {
    const exactKey = cleanedName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (exactKey && nameMap.has(exactKey)) {
      dexId = nameMap.get(exactKey);
    }

    // Step 5: Fallback to resolveDexId
    if (dexId === null && exactKey) {
      const cleanedSlug = cleanedName.toLowerCase().replace(/\s+/g, '_');
      dexId = resolveDexId(cleanedSlug, cleanedName, nameMap);
    }
  }

  const canonicalEntry = dexId !== null ? getPokedexEntryById(dexId) : null;
  const variantTags = buildVariantTagsList({
    isSuperMega,
    isMega,
    isPrimal,
    isGigantamax,
    isDynamax,
    isShadow,
    regionalForm,
    formLabel,
    costumeLabel,
    isShiny,
  });

  return {
    dexId,
    canonicalName: canonicalEntry?.name || null,
    cleanedName,
    variantTags,
    regionalForm,
    costumeLabel,
    formLabel,
    isSuperMega,
    isMega,
    isPrimal,
    isShadow,
    isDynamax,
    isGigantamax,
    isShiny,
  };
}

function normalizeForTokenBoundary(text) {
  return normalizeSpeciesInputText(text)
    .toLowerCase()
    .replace(/['’]s(?=\s|$|[^a-z0-9])/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTitleSearchIndex(pokedex) {
  const list = Array.isArray(pokedex) ? pokedex : bundledPokedex;
  const cached = TITLE_INDEX_CACHE.get(list);
  if (cached) return cached;

  const entries = [];
  const seenToken = new Set();

  for (const p of list) {
    if (!p?.name || !Number.isInteger(p.id)) continue;
    const token = normalizeForTokenBoundary(p.name);
    if (!token) continue;
    const compactLen = token.replace(/\s+/g, '').length;
    if (compactLen < 4 && !SHORT_SPECIES_WHITELIST.has(token)) continue;
    if (seenToken.has(token)) continue;
    seenToken.add(token);
    entries.push({
      dexId: p.id,
      canonicalName: p.name,
      token,
      needle: ` ${token} `,
      len: token.length,
    });
  }

  // Longest-name-first so "porygon2" claims span before "porygon" and "mewtwo" before "mew"
  entries.sort((a, b) => b.len - a.len || a.dexId - b.dexId);
  TITLE_INDEX_CACHE.set(list, entries);
  return entries;
}

/**
 * Extracts species mentioned in event titles when `extraData` has no structured pools.
 * Longest-name-first token-boundary scan preserving title appearance order and unanchored variant tags.
 */
export function extractSpeciesFromTitle(title, pokedex = bundledPokedex) {
  if (typeof title !== 'string' || !title.trim()) return [];
  const normalizedRaw = normalizeSpeciesInputText(title);
  if (!normalizedRaw) return [];

  const tokenText = normalizeForTokenBoundary(normalizedRaw);
  if (!tokenText) return [];
  const padded = ` ${tokenText} `;

  const index = getTitleSearchIndex(pokedex);
  const claimed = [];
  const hits = [];

  const overlapsClaimed = (start, end) =>
    claimed.some(([s, e]) => start < e && end > s);

  for (const entry of index) {
    let from = 0;
    while (from < padded.length) {
      const idx = padded.indexOf(entry.needle, from);
      if (idx === -1) break;
      const start = idx + 1;
      const end = start + entry.len;
      if (!overlapsClaimed(start, end)) {
        claimed.push([start, end]);
        hits.push({
          dexId: entry.dexId,
          canonicalName: entry.canonicalName,
          startIndex: start,
        });
      }
      from = end;
    }
  }

  if (hits.length === 0) return [];

  hits.sort((a, b) => a.startIndex - b.startIndex || a.dexId - b.dexId);

  const isSuperMega = /\bsuper\s+mega\b/i.test(normalizedRaw);
  const isMega =
    !isSuperMega &&
    /\bmega\b/i.test(normalizedRaw) &&
    !/\bmega\s+edition\b/i.test(normalizedRaw);
  const isPrimal = /\bprimal\b/i.test(normalizedRaw);
  const isShadow = /\bshadow\b/i.test(normalizedRaw) && !/\bshadow\s+rider\b/i.test(normalizedRaw);
  const isGigantamax = /\bgigantamax\b|\bg-?max\b/i.test(normalizedRaw);
  const isDynamax = /\bdynamax\b|\bd-?max\b/i.test(normalizedRaw);

  let regionalForm = null;
  if (/\balolan\b/i.test(normalizedRaw)) regionalForm = 'alola';
  else if (/\bgalarian\b/i.test(normalizedRaw)) regionalForm = 'galar';
  else if (/\bhisuian\b/i.test(normalizedRaw)) regionalForm = 'hisui';
  else if (/\bpaldean\b/i.test(normalizedRaw)) regionalForm = 'paldea';

  const parenMatch = normalizedRaw.match(/\(([^)]+)\)/);
  const titleFormLabel =
    parenMatch && parenMatch[1].trim().length <= 32 ? parenMatch[1].trim() : null;

  const variantTags = buildVariantTagsList({
    isSuperMega,
    isMega,
    isPrimal,
    isGigantamax,
    isDynamax,
    isShadow,
    regionalForm,
    formLabel: titleFormLabel,
    costumeLabel: null,
    isShiny: false,
  });

  const seenDex = new Set();
  const results = [];
  for (const hit of hits) {
    if (seenDex.has(hit.dexId)) continue;
    seenDex.add(hit.dexId);
    results.push({
      dexId: hit.dexId,
      canonicalName: hit.canonicalName,
      rawName: hit.canonicalName,
      variantTags: [...variantTags],
      regionalForm,
      costumeLabel: null,
      formLabel: titleFormLabel,
      isSuperMega,
      isMega,
      isPrimal,
      isShadow,
      isDynamax,
      isGigantamax,
    });
  }

  return results;
}

function buildMetaLookupSets(metaSnapshot, metaCache) {
  const snap = metaSnapshot || getActiveMetaSnapshot(metaCache);

  const glSet = new Set([
    ...(snap?.pvp?.gl?.top100?.all || []),
    ...(metaCache?.pvp?.great_league?.familyIds || []),
  ]);
  const ulSet = new Set([
    ...(snap?.pvp?.ul?.top100?.all || []),
    ...(metaCache?.pvp?.ultra_league?.familyIds || []),
  ]);
  const mlSet = new Set([
    ...(snap?.pvp?.ml?.top100?.all || []),
    ...(metaCache?.pvp?.master_league?.familyIds || []),
  ]);

  const byTypeIds = snap?.pve?.byType ? Object.values(snap.pve.byType).flat() : [];
  const pveSet = new Set([
    ...(snap?.pve?.top30Overall || []),
    ...(snap?.pve?.topShadow || []),
    ...(snap?.pve?.topMegaFamily || []),
    ...byTypeIds,
    ...(metaCache?.pve?.familyIds || []),
  ]);

  const maxAtkSet = new Set(snap?.maxBattles?.attackers || []);
  const maxTankSet = new Set(snap?.maxBattles?.tanks || []);
  const maxHealSet = new Set(snap?.maxBattles?.healers || []);

  return { glSet, ulSet, mlSet, pveSet, maxAtkSet, maxTankSet, maxHealSet };
}

function createEmptyMetaSummary() {
  return {
    hasPvpGl: false,
    hasPvpUl: false,
    hasPvpMl: false,
    hasPveTop: false,
    hasMaxMeta: false,
    highlightBadges: [],
  };
}

/**
 * Pure non-mutating live PvP/PvE/Max meta enrichment for a normalized event.
 */
export function enrichEventWithMeta(normalizedEvent, metaSnapshot = null, metaCache = null) {
  if (!isPlainObject(normalizedEvent)) return normalizedEvent;

  const { glSet, ulSet, mlSet, pveSet, maxAtkSet, maxTankSet, maxHealSet } = buildMetaLookupSets(
    metaSnapshot,
    metaCache
  );

  let hasPvpGl = false;
  let hasPvpUl = false;
  let hasPvpMl = false;
  let hasPveTop = false;
  let hasMaxMeta = false;
  const highlightSet = new Set();

  const featuredPokemon = (normalizedEvent.featuredPokemon || []).map((mon) => {
    const idsToCheck = [mon.dexId, ...(Array.isArray(mon.familyIds) ? mon.familyIds : [])].filter(
      (id) => Number.isInteger(id) && id > 0
    );
    const matchesAny = (set) => idsToCheck.some((id) => set.has(id));

    const badges = [];
    if (matchesAny(glSet)) {
      badges.push('GL Top 100');
      hasPvpGl = true;
      highlightSet.add('GL Top 100');
    }
    if (matchesAny(ulSet)) {
      badges.push('UL Top 100');
      hasPvpUl = true;
      highlightSet.add('UL Top 100');
    }
    if (matchesAny(mlSet)) {
      badges.push('ML Top 100');
      hasPvpMl = true;
      highlightSet.add('ML Top 100');
    }
    if (matchesAny(pveSet)) {
      badges.push('PvE Top');
      hasPveTop = true;
      highlightSet.add('PvE Top');
    }
    if (matchesAny(maxAtkSet)) {
      badges.push('Max Atk');
      hasMaxMeta = true;
      highlightSet.add('Max Atk');
    }
    if (matchesAny(maxTankSet)) {
      badges.push('Max Tank');
      hasMaxMeta = true;
      highlightSet.add('Max Tank');
    }
    if (matchesAny(maxHealSet)) {
      badges.push('Max Heal');
      hasMaxMeta = true;
      highlightSet.add('Max Heal');
    }

    return {
      ...mon,
      metaBadges: badges,
    };
  });

  const highlightBadges = CANONICAL_META_BADGE_ORDER.filter((b) => highlightSet.has(b));

  return {
    ...normalizedEvent,
    featuredPokemon,
    metaSummary: {
      hasPvpGl,
      hasPvpUl,
      hasPvpMl,
      hasPveTop,
      hasMaxMeta,
      highlightBadges,
    },
  };
}

function classifyBonusCategory(text) {
  if (/\b(rockets?|frustration|shadows?|balloons?|mysterious\s+components?)\b/i.test(text)) {
    return 'rocket';
  }
  if (/\b(max\s+particles?|power\s+spots?|dynamax|gigantamax|max\s+battles?)\b/i.test(text)) {
    return 'max';
  }
  if (/\b(trades?|trading|lucky\s+friends?|special\s+trades?)\b/i.test(text)) {
    return 'trade';
  }
  if (/\b(hatch(?:ing|es)?|eggs?|incubators?)\b/i.test(text)) {
    return 'hatch';
  }
  if (/\b(raids?|raid\s+pass(?:es)?|premier\s+balls?)\b/i.test(text)) {
    return 'raid';
  }
  if (/\b(shin(?:y|ies))\b/i.test(text)) {
    return 'shiny';
  }
  if (/\b(catch(?:ing|es)?|xp|stardust|cand(?:y|ies)|lures?|incense|spawns?)\b/i.test(text)) {
    return 'catch';
  }
  if (
    /\b(budd(?:y|ies)|pok[eé]stops?|gifts?|walk(?:ing)?|distance|routes?|snapshots?|photobombs?|showcases?)\b/i.test(
      text
    )
  ) {
    return 'exploration';
  }
  return 'general';
}

function classifyBonusTier(text, defaultTier = 'free') {
  if (/\b(ticket|deluxe|paid|go pass deluxe|add-on)\b/i.test(text)) {
    return 'paid';
  }
  return defaultTier;
}

function extractBonuses(extraData) {
  const bonuses = [];
  const seen = new Set();

  const pushBonus = (rawText, defaultTier = 'free') => {
    const text = stripHtmlSafe(rawText);
    if (!text) return;
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    bonuses.push({
      text,
      tier: classifyBonusTier(text, defaultTier),
      category: classifyBonusCategory(text),
    });
  };

  if (isPlainObject(extraData?.communityday) && Array.isArray(extraData.communityday.bonuses)) {
    for (const item of extraData.communityday.bonuses) {
      const rawText = isPlainObject(item) ? item.text : item;
      pushBonus(rawText, 'free');
    }
  }

  if (isPlainObject(extraData?.spotlight) && typeof extraData.spotlight.bonus === 'string') {
    pushBonus(extraData.spotlight.bonus, 'free');
  }

  if (Array.isArray(extraData?.bonuses)) {
    for (const item of extraData.bonuses) {
      const rawText = isPlainObject(item) ? item.text : item;
      const defaultTier = isPlainObject(item) && item.tier === 'paid' ? 'paid' : 'free';
      pushBonus(rawText, defaultTier);
    }
  }

  return bonuses;
}

function extractBonusDisclaimers(extraData) {
  const out = [];
  const seen = new Set();
  const list = Array.isArray(extraData?.communityday?.bonusDisclaimers)
    ? extraData.communityday.bonusDisclaimers
    : [];
  for (const item of list) {
    const text = stripHtmlSafe(item);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function extractPromoCodes(extraData) {
  if (!Array.isArray(extraData?.promocodes)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of extraData.promocodes) {
    const code = stripHtmlSafe(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

function deriveSpecialMoves(eventType, year, dexIds, familyIds, bonusDisclaimers) {
  if (eventType !== 'community-day' || (dexIds.length === 0 && familyIds.length === 0)) {
    return [];
  }

  const dexSet = new Set(dexIds);
  const familySet = new Set(familyIds);
  const windowDisclaimer =
    bonusDisclaimers.find((d) => /\b(evolve|hours|p\.m\.)\b/i.test(d)) ||
    'Evolve during event hours or up to 5 hours after';

  const matchingEntries = COMMUNITY_DAY_EVENTS.filter((cd) => {
    if (dexSet.has(cd.dexId)) return true;
    return cd.familyIds.some((fid) => familySet.has(fid));
  });

  if (matchingEntries.length === 0) return [];

  // Prefer same-year entries when available for each species, falling back to latest known entry
  const bestByDex = new Map();
  for (const cd of matchingEntries) {
    const existing = bestByDex.get(cd.dexId);
    if (!existing) {
      bestByDex.set(cd.dexId, cd);
      continue;
    }
    const existingMatchesYear = year !== null && existing.year === year;
    const currentMatchesYear = year !== null && cd.year === year;
    if (currentMatchesYear && !existingMatchesYear) {
      bestByDex.set(cd.dexId, cd);
    } else if (currentMatchesYear === existingMatchesYear && cd.year > existing.year) {
      bestByDex.set(cd.dexId, cd);
    }
  }

  const out = [];
  const seen = new Set();
  for (const cd of bestByDex.values()) {
    const moveName = cd.exclusiveMove || '';
    if (!moveName) continue;
    const key = `${cd.dexId}|${moveName.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      speciesName: cd.finalEvolution || cd.species,
      dexId: cd.dexId,
      moveName,
      windowNote: windowDisclaimer,
    });
  }

  return out;
}

const NUMBERED_NON_CITY_SUBTITLE_RE = /^(?:part|day|week|stage|phase|round)\s*\d+$/i;

function detectInPersonAndCity(eventType, name) {
  if (/\bglobal\b/i.test(name)) {
    return { isInPerson: false, inPersonCity: null };
  }

  if (/\broad\s+to\b|\bultra\s+unlock\b/i.test(name) && !MAJOR_CITY_EVENT_TYPES.has(eventType)) {
    return { isInPerson: false, inPersonCity: null };
  }

  const isMajorCityPattern =
    MAJOR_CITY_EVENT_TYPES.has(eventType) ||
    /\b(?:go\s+fest|go\s+tour|city\s+safari|safari\s+zone|wild\s+area)\b/i.test(name);

  if (!isMajorCityPattern) {
    return { isInPerson: false, inPersonCity: null };
  }

  const cleanVenue = (candidate) => {
    if (!candidate) return null;
    const trimmed = candidate
      .replace(/\b20\d{2}\b/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[-–—:,\s]+|[-–—:,\s]+$/g, '');
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (
      POKEMON_REGION_NAMES.has(lower) ||
      NON_CITY_EVENT_SUBTITLES.has(lower) ||
      NUMBERED_NON_CITY_SUBTITLE_RE.test(lower)
    ) {
      return null;
    }
    return trimmed;
  };

  let extractedCity = null;
  const dashMatch = name.match(/\s[-–—]\s+([^–—-]+)$/);
  if (dashMatch) {
    extractedCity = cleanVenue(dashMatch[1]);
  } else {
    const colonMatch = name.match(/:\s+([^:]+)$/);
    if (colonMatch) {
      extractedCity = cleanVenue(colonMatch[1]);
    }
  }

  const isInPerson =
    Boolean(extractedCity) || eventType === 'city-safari' || eventType === 'safari-zone';
  return { isInPerson, inPersonCity: extractedCity };
}

function flattenLowerStrings(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const raw = isPlainObject(item) ? item.name : item;
    const cleaned = stripHtmlSafe(raw).toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

function normalizeCompanionRaids(rawList) {
  if (!Array.isArray(rawList)) return [];
  const byKey = new Map();
  for (const entry of rawList) {
    if (!isPlainObject(entry)) continue;
    const name = stripHtmlSafe(entry.name);
    if (!name) continue;
    const tier = stripHtmlSafe(entry.tier) || 'Unknown';
    const key = `${tier.toLowerCase()}|${name.toLowerCase()}`;

    const canBeShiny = Boolean(entry.canBeShiny);
    const types = flattenLowerStrings(entry.types);
    const boostedWeather = flattenLowerStrings(entry.boostedWeather);
    const combatPower = {
      normal: {
        min: positiveIntOrNull(entry.combatPower?.normal?.min),
        max: positiveIntOrNull(entry.combatPower?.normal?.max),
      },
      boosted: {
        min: positiveIntOrNull(entry.combatPower?.boosted?.min),
        max: positiveIntOrNull(entry.combatPower?.boosted?.max),
      },
    };

    const existing = byKey.get(key);
    if (existing) {
      existing.canBeShiny = existing.canBeShiny || canBeShiny;
    } else {
      byKey.set(key, {
        name,
        tier,
        canBeShiny,
        types,
        boostedWeather,
        combatPower,
      });
    }
  }
  return [...byKey.values()];
}

function normalizeCompanionResearch(rawList) {
  if (!Array.isArray(rawList)) return [];
  const taskMap = new Map();
  for (const entry of rawList) {
    if (!isPlainObject(entry)) continue;
    const text = stripHtmlSafe(entry.text);
    if (!text) continue;
    const type = stripHtmlSafe(entry.type).toLowerCase() || 'event';
    const taskKey = `${type}|${text.toLowerCase()}`;

    let record = taskMap.get(taskKey);
    if (!record) {
      record = { text, type, rewardsByName: new Map() };
      taskMap.set(taskKey, record);
    }

    if (Array.isArray(entry.rewards)) {
      for (const rw of entry.rewards) {
        if (!isPlainObject(rw)) continue;
        const name = stripHtmlSafe(rw.name);
        if (!name) continue;
        const rKey = name.toLowerCase();
        const canBeShiny = Boolean(rw.canBeShiny);
        const min = positiveIntOrNull(rw.combatPower?.min);
        const max = positiveIntOrNull(rw.combatPower?.max);

        const existing = record.rewardsByName.get(rKey);
        if (existing) {
          existing.canBeShiny = existing.canBeShiny || canBeShiny;
          if (existing.combatPower.min === null && min !== null) existing.combatPower.min = min;
          if (existing.combatPower.max === null && max !== null) existing.combatPower.max = max;
        } else {
          record.rewardsByName.set(rKey, {
            name,
            canBeShiny,
            combatPower: { min, max },
          });
        }
      }
    }
  }

  return [...taskMap.values()].map(({ text, type, rewardsByName }) => ({
    text,
    type,
    rewards: [...rewardsByName.values()],
  }));
}

function normalizeCompanionEggs(rawList) {
  if (!Array.isArray(rawList)) return [];
  const byKey = new Map();
  for (const entry of rawList) {
    if (!isPlainObject(entry)) continue;
    const name = stripHtmlSafe(entry.name);
    const eggType = stripHtmlSafe(entry.eggType);
    if (!name || !eggType) continue;

    const isAdventureSync = Boolean(entry.isAdventureSync);
    const isRegional = Boolean(entry.isRegional);
    const isGiftExchange = Boolean(entry.isGiftExchange);
    const canBeShiny = Boolean(entry.canBeShiny);
    const rarity = Number.isInteger(entry.rarity) && entry.rarity >= 0 ? entry.rarity : 0;
    const combatPower = {
      min: positiveIntOrNull(entry.combatPower?.min),
      max: positiveIntOrNull(entry.combatPower?.max),
    };

    const key = `${eggType.toLowerCase()}|${isAdventureSync}|${isGiftExchange}|${isRegional}|${name.toLowerCase()}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.canBeShiny = existing.canBeShiny || canBeShiny;
    } else {
      byKey.set(key, {
        name,
        eggType,
        isAdventureSync,
        isRegional,
        isGiftExchange,
        canBeShiny,
        rarity,
        combatPower,
      });
    }
  }
  return [...byKey.values()];
}

function normalizeRocketSlot(rawSlot) {
  if (!Array.isArray(rawSlot)) return [];
  const out = [];
  for (const mon of rawSlot) {
    if (!isPlainObject(mon)) continue;
    const name = stripHtmlSafe(mon.name);
    if (!name) continue;
    out.push({
      name,
      types: flattenLowerStrings(mon.types),
      isEncounter: Boolean(mon.isEncounter),
      canBeShiny: Boolean(mon.canBeShiny),
    });
  }
  return out;
}

function normalizeCompanionRocketLineups(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const entry of rawList) {
    if (!isPlainObject(entry)) continue;
    const name = stripHtmlSafe(entry.name);
    if (!name) continue;
    out.push({
      name,
      title: stripHtmlSafe(entry.title),
      type: stripHtmlSafe(entry.type).toLowerCase(),
      firstPokemon: normalizeRocketSlot(entry.firstPokemon),
      secondPokemon: normalizeRocketSlot(entry.secondPokemon),
      thirdPokemon: normalizeRocketSlot(entry.thirdPokemon),
    });
  }
  return out;
}

function buildPokedexByIdMap(pokedex) {
  if (pokedex === bundledPokedex) return null;
  const map = new Map();
  for (const entry of Array.isArray(pokedex) ? pokedex : []) {
    if (entry && Number.isInteger(entry.id)) {
      map.set(entry.id, entry);
    }
  }
  return map;
}

function lookupPokedexEntry(dexId, customPokedexById) {
  if (customPokedexById) {
    return customPokedexById.get(dexId) || getPokedexEntryById(dexId);
  }
  return getPokedexEntryById(dexId);
}

function assembleFeaturedPokemon(rawEvent, eventType, eventName, pokedex, nameMap, customPokedexById) {
  const extra = isPlainObject(rawEvent.extraData) ? rawEvent.extraData : {};
  const byVariantKey = new Map();

  const addCandidate = (
    rawName,
    { canBeShiny = false, sourceBucket = 'title', preResolved = null, forceShadow = false } = {}
  ) => {
    const cleanRaw = stripHtmlSafe(rawName);
    if (!cleanRaw) return;
    const resolved = preResolved || resolveEventSpeciesName(cleanRaw, nameMap);
    if (!Number.isInteger(resolved?.dexId) || resolved.dexId <= 0) return;

    const dexId = resolved.dexId;
    const entry = lookupPokedexEntry(dexId, customPokedexById);
    const canonicalName = entry?.name || resolved.canonicalName || resolved.cleanedName || cleanRaw;
    const familyIds = Array.isArray(entry?.familyDexes) && entry.familyDexes.length > 0
      ? [...new Set(entry.familyDexes)].sort((a, b) => a - b)
      : [...getFamilyIdsByDexId(dexId)];
    const preEvoIds = familyIds.filter((id) => {
      const famEntry = lookupPokedexEntry(id, customPokedexById);
      if (famEntry && customPokedexById) {
        return famEntry.evolveCandy !== null && famEntry.evolveCandy !== undefined;
      }
      return canSpeciesEvolve(id);
    });

    const variantTags = [...(resolved.variantTags || [])];
    if (forceShadow && !variantTags.includes('Shadow')) {
      variantTags.unshift('Shadow');
    }

    const dedupKey = `${dexId}|${resolved.regionalForm || ''}|${(resolved.costumeLabel || '').toLowerCase()}`;
    const existing = byVariantKey.get(dedupKey);
    if (existing) {
      existing.canBeShiny = existing.canBeShiny || Boolean(canBeShiny);
      for (const tag of variantTags) {
        if (!existing.variantTags.includes(tag)) {
          existing.variantTags.push(tag);
        }
      }
      return;
    }

    byVariantKey.set(dedupKey, {
      dexId,
      name: cleanRaw,
      canonicalName,
      rawName: cleanRaw,
      spriteUrl: getPixelSpriteUrl(dexId),
      canBeShiny: Boolean(canBeShiny),
      variantTags,
      regionalForm: resolved.regionalForm || null,
      costumeLabel: resolved.costumeLabel || null,
      formLabel: resolved.formLabel || null,
      sourceBucket,
      types: Array.isArray(entry?.types) ? entry.types.map((t) => String(t).toLowerCase()) : [],
      pokemonClass: entry?.pokemonClass || 'standard',
      familyIds,
      preEvoIds,
      metaBadges: [],
    });
  };

  // 1. Community Day spawns + shinies
  if (isPlainObject(extra.communityday)) {
    const shinyNames = new Set(
      (Array.isArray(extra.communityday.shinies) ? extra.communityday.shinies : [])
        .map((s) => stripHtmlSafe(isPlainObject(s) ? s.name : s).toLowerCase())
        .filter(Boolean)
    );
    const shinyDexes = new Set();
    for (const sName of shinyNames) {
      const res = resolveEventSpeciesName(sName, nameMap);
      if (res.dexId) shinyDexes.add(res.dexId);
    }
    for (const sp of Array.isArray(extra.communityday.spawns) ? extra.communityday.spawns : []) {
      const rawName = isPlainObject(sp) ? sp.name : sp;
      const clean = stripHtmlSafe(rawName);
      if (!clean) continue;
      const res = resolveEventSpeciesName(clean, nameMap);
      const isShinyAvail =
        Boolean(sp?.canBeShiny) ||
        shinyNames.has(clean.toLowerCase()) ||
        (res.dexId !== null && shinyDexes.has(res.dexId));
      addCandidate(clean, {
        canBeShiny: isShinyAvail,
        sourceBucket: 'spawns',
        preResolved: res,
      });
    }
  }

  // 2. Spotlight Hour (list + primary name)
  if (isPlainObject(extra.spotlight)) {
    const sp = extra.spotlight;
    if (Array.isArray(sp.list)) {
      for (const item of sp.list) {
        if (!isPlainObject(item)) continue;
        addCandidate(item.name, {
          canBeShiny: Boolean(item.canBeShiny),
          sourceBucket: 'spotlight',
        });
      }
    }
    if (typeof sp.name === 'string' && sp.name.trim()) {
      addCandidate(sp.name, {
        canBeShiny: Boolean(sp.canBeShiny),
        sourceBucket: 'spotlight',
      });
    }
  }

  // 3. Raid Battles bosses + shinies (propagate Shadow from event title when omitted in boss name)
  if (isPlainObject(extra.raidbattles)) {
    const rb = extra.raidbattles;
    const isShadowRaidTitle =
      /\bshadow\b/i.test(eventName) && !/\bshadow\s+rider\b/i.test(eventName);
    const shinyNames = new Set(
      (Array.isArray(rb.shinies) ? rb.shinies : [])
        .map((s) => stripHtmlSafe(isPlainObject(s) ? s.name : s).toLowerCase())
        .filter(Boolean)
    );
    const shinyDexes = new Set();
    for (const sName of shinyNames) {
      const res = resolveEventSpeciesName(sName, nameMap);
      if (res.dexId) shinyDexes.add(res.dexId);
    }
    for (const boss of Array.isArray(rb.bosses) ? rb.bosses : []) {
      const rawName = isPlainObject(boss) ? boss.name : boss;
      const clean = stripHtmlSafe(rawName);
      if (!clean) continue;
      const res = resolveEventSpeciesName(clean, nameMap);
      const isShinyAvail =
        Boolean(boss?.canBeShiny) ||
        shinyNames.has(clean.toLowerCase()) ||
        (res.dexId !== null && shinyDexes.has(res.dexId));
      addCandidate(clean, {
        canBeShiny: isShinyAvail,
        sourceBucket: 'raids',
        preResolved: res,
        forceShadow: isShadowRaidTitle,
      });
    }
  }

  // 4. Research Breakthrough (list + name)
  if (isPlainObject(extra.breakthrough)) {
    const bt = extra.breakthrough;
    if (Array.isArray(bt.list)) {
      for (const item of bt.list) {
        if (!isPlainObject(item)) continue;
        addCandidate(item.name, {
          canBeShiny: Boolean(item.canBeShiny),
          sourceBucket: 'breakthrough',
        });
      }
    }
    if (typeof bt.name === 'string' && bt.name.trim()) {
      addCandidate(bt.name, {
        canBeShiny: Boolean(bt.canBeShiny),
        sourceBucket: 'breakthrough',
      });
    }
  }

  // 4b. Generic event Spawns section (enriched from LeekDuck #spawns or supplied via extraData.spawns)
  const genericSpawns = Array.isArray(extra.generic?.spawns)
    ? extra.generic.spawns
    : Array.isArray(extra.spawns)
      ? extra.spawns
      : [];
  for (const sp of genericSpawns) {
    const rawName = isPlainObject(sp) ? sp.name : sp;
    const clean = stripHtmlSafe(rawName);
    if (!clean) continue;
    const res = resolveEventSpeciesName(clean, nameMap);
    addCandidate(clean, {
      canBeShiny: Boolean(isPlainObject(sp) ? sp.canBeShiny : false),
      sourceBucket: 'spawns',
      preResolved: res,
    });
  }

  // 5. Fallback to title extraction when extraData had no structured species pools
  if (byVariantKey.size === 0 && !TITLE_EXTRACTION_SKIP_TYPES.has(eventType)) {
    let titleBucket = 'title';
    if (eventType === 'max-battles' || eventType === 'max-mondays') {
      titleBucket = 'max';
    } else if (
      eventType === 'raid-day' ||
      eventType === 'raid-hour' ||
      eventType === 'raid-battles'
    ) {
      titleBucket = 'raids';
    } else if (eventType === 'hatch-day' || /\bhatch\s+day\b/i.test(eventName)) {
      titleBucket = 'eggs';
    } else if (
      eventType === 'research-day' ||
      eventType === 'research' ||
      eventType === 'timed-research'
    ) {
      titleBucket = 'research';
    }

    const extracted = extractSpeciesFromTitle(eventName, pokedex);
    for (const hit of extracted) {
      addCandidate(hit.canonicalName, {
        canBeShiny: false,
        sourceBucket: titleBucket,
        preResolved: hit,
      });
    }
  }

  return [...byVariantKey.values()];
}

function matchRaidDetails(ev, companionRaids, nameMap) {
  const isRaidType =
    ev.eventType === 'raid-battles' ||
    ev.eventType === 'raid-day' ||
    ev.eventType === 'raid-hour';
  if (!isRaidType || companionRaids.length === 0 || ev.dexIds.length === 0) return [];

  const dexSet = new Set(ev.dexIds);
  const resolvedMatches = [];
  for (const raid of companionRaids) {
    const resolved = resolveEventSpeciesName(raid.name, nameMap);
    if (resolved.dexId !== null && dexSet.has(resolved.dexId)) {
      resolvedMatches.push({ raid, dexId: resolved.dexId });
    }
  }

  if (resolvedMatches.length === 0) return [];

  const isShadowText = (text) => /\bshadow\b/i.test(text) && !/\bshadow\s+rider\b/i.test(text);
  const isMegaText = (text) => /\bmega\b/i.test(text) && !/\bmega\s+edition\b/i.test(text);
  const isPrimalText = (text) => /\bprimal\b/i.test(text);

  const isPrimalRaidEntry = (r) => /\bprimal\b/i.test(r.tier) || isPrimalText(r.name);
  const isMegaRaidEntry = (r) => /\bmega\b/i.test(r.tier) || isMegaText(r.name);
  const isShadowRaidEntry = (r) => /\bshadow\b/i.test(r.tier) || isShadowText(r.name);

  const getRaidVariant = (r) => {
    if (isPrimalRaidEntry(r)) return 'primal';
    if (isMegaRaidEntry(r)) return 'mega';
    if (isShadowRaidEntry(r)) return 'shadow';
    return 'regular';
  };

  const titleVariants = new Set();
  if (isPrimalText(ev.name)) titleVariants.add('primal');
  if (isMegaText(ev.name)) titleVariants.add('mega');
  if (isShadowText(ev.name)) titleVariants.add('shadow');
  if (titleVariants.size === 0) titleVariants.add('regular');

  const allowedVariantsByDex = new Map();
  const featuredList = Array.isArray(ev.featuredPokemon) ? ev.featuredPokemon : [];
  for (const mon of featuredList) {
    if (!Number.isInteger(mon?.dexId) || mon.dexId <= 0) continue;
    const tags = Array.isArray(mon.variantTags)
      ? mon.variantTags.map((t) => String(t).trim().toLowerCase())
      : [];
    const monVariants = new Set();
    if (tags.includes('primal')) monVariants.add('primal');
    if (tags.includes('mega') || tags.includes('super mega')) monVariants.add('mega');
    if (tags.includes('shadow')) monVariants.add('shadow');

    const effective = monVariants.size > 0 ? monVariants : titleVariants;
    let setForDex = allowedVariantsByDex.get(mon.dexId);
    if (!setForDex) {
      setForDex = new Set();
      allowedVariantsByDex.set(mon.dexId, setForDex);
    }
    for (const variant of effective) {
      setForDex.add(variant);
    }
  }

  return resolvedMatches
    .filter(({ raid, dexId }) => {
      const allowed = allowedVariantsByDex.get(dexId) || titleVariants;
      return allowed.has(getRaidVariant(raid));
    })
    .map(({ raid }) => raid);
}

const BUNDLED_GENERIC_SPAWNS_BY_ID = (() => {
  const map = new Map();
  const rawEvents = Array.isArray(bundledLiveEventsSnapshot?.events)
    ? bundledLiveEventsSnapshot.events
    : [];
  for (const ev of rawEvents) {
    if (!isPlainObject(ev)) continue;
    const id = stripHtmlSafe(ev.eventID || ev.id);
    const spawns = Array.isArray(ev.extraData?.generic?.spawns) ? ev.extraData.generic.spawns : [];
    if (id && spawns.length > 0) {
      map.set(id, spawns);
    }
  }
  return map;
})();

/**
 * Normalizes a raw ScrapedDuck payload or snapshot object into a validated `UpcomingEventsCache`.
 */
export function normalizeUpcomingEventsPayload(
  rawPayload,
  {
    pokedex = bundledPokedex,
    metaSnapshot = null,
    metaCache = null,
    syncedAt = null,
    source = UPCOMING_EVENTS_SOURCE_LABEL,
    isLiveSynced = false,
  } = {}
) {
  const payloadObj = Array.isArray(rawPayload) ? { events: rawPayload } : rawPayload;
  if (!isPlainObject(payloadObj) || !Array.isArray(payloadObj.events)) {
    throw new Error('Upcoming events payload must include an events array.');
  }

  const nameMap = pokedex === bundledPokedex ? DEFAULT_NAME_TO_ID_MAP : buildNameToIdMap(pokedex);
  const customPokedexById = buildPokedexByIdMap(pokedex);

  const normalizedSyncedAt =
    sanitizeIsoTimestamp(syncedAt || payloadObj.syncedAt || payloadObj.generatedAt) ||
    new Date().toISOString();
  const syncDate = parseEventTimestamp(normalizedSyncedAt).date || new Date();

  const raids = normalizeCompanionRaids(payloadObj.raids);
  const research = normalizeCompanionResearch(payloadObj.research);
  const eggs = normalizeCompanionEggs(payloadObj.eggs);
  const rocketLineups = normalizeCompanionRocketLineups(payloadObj.rocketLineups);
  const eventResearchOnly = research.filter((r) => r.type === 'event');

  const seenEventIds = new Set();
  const eventsWithSortKey = [];

  for (const rawEvent of payloadObj.events) {
    if (!isPlainObject(rawEvent)) continue;
    const id = stripHtmlSafe(rawEvent.eventID || rawEvent.id);
    const name = stripHtmlSafe(rawEvent.name);
    if (!id || !name || seenEventIds.has(id)) continue;
    seenEventIds.add(id);

    const eventType = stripHtmlSafe(rawEvent.eventType).toLowerCase() || 'event';
    const heading = stripHtmlSafe(rawEvent.heading) || 'Event';
    const link = sanitizeEventLink(rawEvent.link);

    const startRaw = sanitizeIsoTimestamp(rawEvent.start ?? rawEvent.startRaw);
    const endRaw = sanitizeIsoTimestamp(rawEvent.end ?? rawEvent.endRaw);
    const startParsed = parseEventTimestamp(startRaw);
    const endParsed = parseEventTimestamp(endRaw);

    const startDateKey = startParsed.dateKey;
    const endDateKey = endParsed.dateKey;
    const isUtc = Boolean(startParsed.isUtc || endParsed.isUtc);

    let durationDays = null;
    if (startDateKey && endDateKey) {
      const [sy, sm, sd] = startDateKey.split('-').map(Number);
      const [ey, em, ed] = endDateKey.split('-').map(Number);
      durationDays = Math.max(
        0,
        Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / MS_PER_DAY)
      );
    }

    const year = startDateKey ? Number(startDateKey.slice(0, 4)) : null;
    const isSeasonLong =
      eventType === 'season' ||
      eventType === 'go-pass' ||
      (durationDays !== null && durationDays > 21);

    const rawExtraData = isPlainObject(rawEvent.extraData) ? rawEvent.extraData : {};
    const hasExplicitGenericSpawns =
      (Array.isArray(rawExtraData.generic?.spawns) && rawExtraData.generic.spawns.length > 0) ||
      (Array.isArray(rawExtraData.spawns) && rawExtraData.spawns.length > 0);
    const hasStructuredWildPool =
      (Array.isArray(rawExtraData.communityday?.spawns) &&
        rawExtraData.communityday.spawns.length > 0) ||
      (isPlainObject(rawExtraData.spotlight) &&
        (Boolean(rawExtraData.spotlight.name) ||
          (Array.isArray(rawExtraData.spotlight.list) && rawExtraData.spotlight.list.length > 0)));
    const bundledGenericSpawns =
      !hasExplicitGenericSpawns &&
      !hasStructuredWildPool &&
      Boolean(rawExtraData.generic?.hasSpawns) &&
      BUNDLED_GENERIC_SPAWNS_BY_ID.has(id)
        ? BUNDLED_GENERIC_SPAWNS_BY_ID.get(id)
        : null;
    const extraData = bundledGenericSpawns
      ? {
          ...rawExtraData,
          generic: {
            ...(isPlainObject(rawExtraData.generic) ? rawExtraData.generic : {}),
            hasSpawns: true,
            spawns: bundledGenericSpawns,
          },
        }
      : rawExtraData;
    const effectiveRawEvent = bundledGenericSpawns ? { ...rawEvent, extraData } : rawEvent;

    const bonuses = extractBonuses(extraData);
    const bonusDisclaimers = extractBonusDisclaimers(extraData);
    const promocodes = extractPromoCodes(extraData);

    const featuredPokemon = assembleFeaturedPokemon(
      effectiveRawEvent,
      eventType,
      name,
      pokedex,
      nameMap,
      customPokedexById
    );

    const dexIds = [...new Set(featuredPokemon.map((p) => p.dexId))].sort((a, b) => a - b);
    const familyIds = [...new Set(featuredPokemon.flatMap((p) => p.familyIds))].sort((a, b) => a - b);
    const preEvoIds = [...new Set(featuredPokemon.flatMap((p) => p.preEvoIds))].sort((a, b) => a - b);
    const featuredTypes = [...new Set(featuredPokemon.flatMap((p) => p.types))].sort();

    const specialMoves = deriveSpecialMoves(
      eventType,
      year,
      dexIds,
      familyIds,
      bonusDisclaimers
    );

    const { isInPerson, inPersonCity } = detectInPersonAndCity(eventType, name);
    const hasSpawns =
      Boolean(extraData?.generic?.hasSpawns) ||
      (Array.isArray(extraData?.generic?.spawns) && extraData.generic.spawns.length > 0) ||
      (Array.isArray(extraData?.spawns) && extraData.spawns.length > 0) ||
      featuredPokemon.some((p) => p.sourceBucket === 'spawns' || p.sourceBucket === 'spotlight');
    const hasFieldResearch =
      Boolean(extraData?.generic?.hasFieldResearchTasks) ||
      eventType === 'research-day' ||
      eventType === 'research';

    const bonusTextJoined = bonuses.map((b) => b.text).join(' ');
    const disclaimerTextJoined = bonusDisclaimers.join(' ');
    const hasBackgroundLikely =
      isInPerson ||
      BACKGROUND_LIKELY_TYPES.has(eventType) ||
      /\bbackground\b/i.test(`${name} ${bonusTextJoined} ${disclaimerTextJoined}`);

    const isActiveAtSync = Boolean(
      startParsed.date &&
        endParsed.date &&
        startParsed.date <= syncDate &&
        endParsed.date >= syncDate
    );

    const raidDetails = matchRaidDetails(
      { eventType, name, dexIds, featuredPokemon },
      raids,
      nameMap
    );

    const eventResearchTasks =
      isActiveAtSync && (hasFieldResearch || eventType === 'research-day' || eventType === 'research')
        ? eventResearchOnly
        : [];

    const matchedRocketLineups =
      isActiveAtSync &&
      (eventType === 'team-go-rocket' || /\bteam\s+go\s+rocket\b|\brocket\s+takeover\b/i.test(name))
        ? rocketLineups
        : [];

    const eggPool =
      isActiveAtSync && (eventType === 'hatch-day' || /\bhatch\s+day\b/i.test(name))
        ? eggs
        : [];

    let normalizedEvent = {
      id,
      name,
      eventType,
      heading,
      link,
      startRaw,
      endRaw,
      startDateKey,
      endDateKey,
      isUtc,
      isUtcSchedule: isUtc,
      durationDays,
      year,
      isSeasonLong,
      featuredPokemon,
      dexIds,
      familyIds,
      preEvoIds,
      featuredTypes,
      bonuses,
      bonusDisclaimers,
      specialMoves,
      promoCodes: promocodes,
      promocodes,
      raidDetails,
      eventResearchTasks,
      eggPool,
      rocketLineups: matchedRocketLineups,
      hasSpawns,
      hasFieldResearch,
      hasResearchTasks: hasFieldResearch,
      hasBackgroundLikely,
      isInPerson,
      inPersonCity,
      metaSummary: createEmptyMetaSummary(),
    };

    if (metaSnapshot || metaCache) {
      normalizedEvent = enrichEventWithMeta(normalizedEvent, metaSnapshot, metaCache);
    }

    eventsWithSortKey.push({
      event: normalizedEvent,
      startMs: startParsed.date ? startParsed.date.getTime() : Number.POSITIVE_INFINITY,
    });
  }

  eventsWithSortKey.sort(
    (a, b) => a.startMs - b.startMs || a.event.id.localeCompare(b.event.id)
  );

  const normalizedSource = stripHtmlSafe(payloadObj.source || source) || UPCOMING_EVENTS_SOURCE_LABEL;

  return {
    schemaVersion: UPCOMING_EVENTS_SCHEMA_VERSION,
    syncedAt: normalizedSyncedAt,
    source: normalizedSource,
    isLiveSynced: Boolean(isLiveSynced),
    events: eventsWithSortKey.map((item) => item.event),
    companionFeeds: {
      raids,
      research,
      eggs,
      rocketLineups,
      raidsCount: raids.length,
      researchCount: research.length,
      eggsCount: eggs.length,
      rocketCount: rocketLineups.length,
    },
  };
}

const OPTIONAL_EVENT_ARRAY_FIELDS = Object.freeze([
  'featuredTypes',
  'bonusDisclaimers',
  'specialMoves',
  'promoCodes',
  'promocodes',
  'raidDetails',
  'eventResearchTasks',
  'eggPool',
  'rocketLineups',
]);

const OPTIONAL_MON_ARRAY_FIELDS = Object.freeze([
  'variantTags',
  'types',
  'familyIds',
  'preEvoIds',
  'metaBadges',
]);

/**
 * Validates a normalized `UpcomingEventsCache` payload before hydrating or committing to localStorage.
 */
export function isValidUpcomingEventsCache(candidate) {
  if (!isPlainObject(candidate)) return false;
  if (candidate.schemaVersion !== UPCOMING_EVENTS_SCHEMA_VERSION) return false;
  if (typeof candidate.syncedAt !== 'string' || !sanitizeIsoTimestamp(candidate.syncedAt)) {
    return false;
  }
  if (typeof candidate.source !== 'string' || !candidate.source.trim()) return false;
  if (!Array.isArray(candidate.events)) return false;

  if (!isPlainObject(candidate.companionFeeds)) return false;
  const cf = candidate.companionFeeds;
  if (
    !Array.isArray(cf.raids) ||
    !Array.isArray(cf.research) ||
    !Array.isArray(cf.eggs) ||
    !Array.isArray(cf.rocketLineups)
  ) {
    return false;
  }

  for (const ev of candidate.events) {
    if (!isPlainObject(ev)) return false;
    if (typeof ev.id !== 'string' || !ev.id.trim() || hasHtmlTag(ev.id)) return false;
    if (typeof ev.name !== 'string' || !ev.name.trim() || hasHtmlTag(ev.name)) return false;
    if (
      ev.link !== undefined &&
      ev.link !== '' &&
      (typeof ev.link !== 'string' || sanitizeEventLink(ev.link) !== ev.link)
    ) {
      return false;
    }
    if (
      !Array.isArray(ev.featuredPokemon) ||
      !Array.isArray(ev.dexIds) ||
      !Array.isArray(ev.familyIds) ||
      !Array.isArray(ev.preEvoIds) ||
      !Array.isArray(ev.bonuses)
    ) {
      return false;
    }
    for (const field of OPTIONAL_EVENT_ARRAY_FIELDS) {
      if (ev[field] !== undefined && !Array.isArray(ev[field])) {
        return false;
      }
    }
    if (ev.metaSummary !== undefined) {
      if (!isPlainObject(ev.metaSummary)) return false;
      if (
        ev.metaSummary.highlightBadges !== undefined &&
        !Array.isArray(ev.metaSummary.highlightBadges)
      ) {
        return false;
      }
    }
    for (const mon of ev.featuredPokemon) {
      if (!isPlainObject(mon)) return false;
      if (
        mon.spriteUrl !== undefined &&
        mon.spriteUrl !== '' &&
        (typeof mon.spriteUrl !== 'string' || sanitizeEventLink(mon.spriteUrl) !== mon.spriteUrl)
      ) {
        return false;
      }
      for (const field of OPTIONAL_MON_ARRAY_FIELDS) {
        if (mon[field] !== undefined && !Array.isArray(mon[field])) {
          return false;
        }
      }
    }
  }

  return true;
}

export const BUNDLED_UPCOMING_EVENTS_CACHE = deepFreeze(
  normalizeUpcomingEventsPayload(bundledLiveEventsSnapshot, {
    isLiveSynced: false,
  })
);

/**
 * Safely hydrates stored upcoming events from either a JSON string (`deserialize`)
 * or a parsed object (`migrate`), falling back cleanly to `BUNDLED_UPCOMING_EVENTS_CACHE`.
 */
export function hydrateStoredUpcomingEvents(rawInput) {
  try {
    let parsed = rawInput;
    if (typeof rawInput === 'string') {
      parsed = JSON.parse(rawInput);
    }
    if (!isValidUpcomingEventsCache(parsed)) {
      return BUNDLED_UPCOMING_EVENTS_CACHE;
    }
    const bundledMs = Date.parse(BUNDLED_UPCOMING_EVENTS_CACHE.syncedAt);
    const storedMs = Date.parse(parsed.syncedAt);
    if (Number.isFinite(bundledMs) && Number.isFinite(storedMs) && bundledMs > storedMs) {
      return BUNDLED_UPCOMING_EVENTS_CACHE;
    }
    return parsed;
  } catch {
    return BUNDLED_UPCOMING_EVENTS_CACHE;
  }
}

export const upcomingEventsStore = createPersistentStore({
  key: UPCOMING_EVENTS_STORAGE_KEY,
  schemaVersion: UPCOMING_EVENTS_SCHEMA_VERSION,
  getDefaultValue: () => BUNDLED_UPCOMING_EVENTS_CACHE,
  deserialize: hydrateStoredUpcomingEvents,
  migrate: (rawData) => hydrateStoredUpcomingEvents(rawData),
});

export function commitSyncedUpcomingEvents(payload) {
  if (!isValidUpcomingEventsCache(payload)) {
    throw new Error('Invalid upcoming events cache payload.');
  }
  upcomingEventsStore.setState(payload);
  return payload;
}

export function resetUpcomingEventsToBundled() {
  return upcomingEventsStore.reset();
}

export function getActiveUpcomingEventsCache() {
  return upcomingEventsStore.getSnapshot();
}

export function buildRaidSimBossUrl(rawBossName, rawTier = '') {
  if (typeof rawBossName !== 'string' || !rawBossName.trim()) return null;
  const trimmedName = rawBossName.trim();
  const tierStr = String(rawTier || '').trim();

  if (tierStr) {
    if (/\b[1234]\s*-\s*star\b|\btier\s*[1234]\b/i.test(tierStr)) return null;
    if (!/\b(?:[56]\s*-\s*star|tier\s*[56]|mega|primal|elite|ultra\s*beast)\b/i.test(tierStr)) {
      return null;
    }
  }

  const isShadow =
    /^shadow\s+(?!rider\b)/i.test(trimmedName) || /\bshadow\b/i.test(tierStr);
  const isSuperMega =
    /\bsuper\s+mega\b/i.test(trimmedName) || /\bsuper\s+mega\b/i.test(tierStr);
  const isPrimal =
    /\bprimal\b/i.test(trimmedName) || /\bprimal\b/i.test(tierStr);

  const cleaned = trimmedName
    .replace(/\bin\s+.*$/i, ' ')
    .replace(/\braids?\b/gi, ' ')
    .replace(/\bforme?\b/gi, ' ')
    .replace(/^shadow\s+(?!rider\b)/i, ' ')
    .replace(/\bsuper\s+mega\b/gi, 'MEGA')
    .replace(/[()]/g, ' ')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

  if (!cleaned) return null;

  let bossParam = cleaned;
  if (isShadow) {
    bossParam = `SHADOW_T5:${cleaned}`;
  } else if (isSuperMega) {
    bossParam = `SUPER_MEGA:${cleaned.startsWith('MEGA_') ? cleaned : `MEGA_${cleaned}`}`;
  } else if (isPrimal) {
    bossParam = `PRIMAL:${cleaned.startsWith('PRIMAL_') ? cleaned : `PRIMAL_${cleaned}`}`;
  } else if (/\belite\b/i.test(tierStr)) {
    bossParam = `ELITE:${cleaned}`;
  } else if (/\b5\s*-\s*star\b|\bultra\s*beast\b/i.test(tierStr) && !cleaned.startsWith('MEGA_')) {
    bossParam = `T5:${cleaned}`;
  }

  return `/raid-sim/?boss=${encodeURIComponent(bossParam)}`;
}
