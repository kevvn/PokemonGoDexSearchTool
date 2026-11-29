/**
 * Pure Community Event Tag & ≤12-Char Pokémon Nickname Generator.
 *
 * Implements the 22-row / 17+ event-type naming taxonomy across 3 presets:
 * - `community` (Community Short: `CDay 26`, `GoFest 26`, `GoFest NYC`)
 * - `compact` (Compact Safe: `CDay-26`, `GoFest-26`, `GoFest-NYC26` — 0 lint warnings)
 * - `namespace` (PokéSearch EV-: `EV-CD26`, `EV-GF26G`, `EV-GF26NYC` — 0 lint warnings, 0 prefix overlap)
 *
 * Strictly acyclic model layer: imports ONLY `tagDefinitions.js` and `tagLinter.js`.
 */
import {
  ALL_TAG_DEFINITIONS,
  TAG_DEFINITION_BY_ID,
  TAG_COLOR_LABELS,
} from '../tags/tagDefinitions';
import {
  SHORTCUT_KEYWORDS,
  FORBIDDEN_TAG_CHAR_REGEX,
  mergeTagMap,
  lintTagName,
  getTagHash,
} from '../tags/tagLinter';

export const TAG_PRESET_STYLES = Object.freeze(['community', 'compact', 'namespace']);

export const TAG_PRESET_OPTIONS = Object.freeze([
  {
    id: 'community',
    label: 'Community Short',
    shortLabel: 'Community',
    description: 'Human-readable spaced tags widely used by trainers (e.g. CDay 26, GoFest 26).',
    example: 'CDay 26 / GoFest 26',
  },
  {
    id: 'compact',
    label: 'Compact Safe',
    shortLabel: 'Compact',
    description: 'Hyphenated mobile-fast tags with 0 lint warnings (e.g. CDay-26, GoFest-26).',
    example: 'CDay-26 / GoFest-26',
  },
  {
    id: 'namespace',
    label: 'PokéSearch EV-',
    shortLabel: 'EV- Prefix',
    description: 'Namespace-scoped EV- tags with 0 warnings and zero cross-event prefix overlap.',
    example: 'EV-CD26 / EV-GF26G',
  },
]);

export const MAX_POGO_NICKNAME_LENGTH = 12;
export const POGO_MAX_TAG_BUDGET = 100;

const FORBIDDEN_TAG_CHAR_GLOBAL_RE = new RegExp(FORBIDDEN_TAG_CHAR_REGEX.source, 'g');

const GENERIC_STOP_WORDS = new Set([
  'the',
  'of',
  'and',
  'in',
  'at',
  'to',
  'for',
  'with',
  'a',
  'an',
  'on',
  'from',
  'by',
  'pokemon',
  'go',
  'event',
  'events',
  'x',
  'vs',
]);

const RESERVED_EV_ACRONYMS = new Set([
  'CD',
  'CDC',
  'DECCD',
  'GF',
  'GT',
  'WA',
  'SAF',
  'RD',
  'SMEGA',
  'RH',
  'RB',
  'SPOT',
  'GMAX',
  'MAX',
  'MAXM',
  'RES',
  'HATCH',
  'TGR',
  'GBW',
  'SHOW',
  'SZN',
  'PASS',
]);

// Curated city-code table (longest/multi-word phrases matched first; Fukuoka -> FKO, NEVER FUK)
const CURATED_CITY_CODES = Object.freeze([
  // Americas
  { pattern: /\bnew\s+york(?:\s+city)?\b|\bnyc\b/i, code: 'NYC' },
  { pattern: /\blos\s+angeles\b/i, code: 'LA' },
  { pattern: /\bjersey\s+city\b/i, code: 'JCY' },
  { pattern: /\blas\s+vegas\b/i, code: 'LV' },
  { pattern: /\bmexico\s+city\b/i, code: 'MEX' },
  { pattern: /\bsao\s+paulo\b/i, code: 'SAO' },
  { pattern: /\bbuenos\s+aires\b/i, code: 'BUE' },
  { pattern: /\bchicago\b/i, code: 'CHI' },
  { pattern: /\bseattle\b/i, code: 'SEA' },
  { pattern: /\bmonterrey\b/i, code: 'MTY' },
  { pattern: /\bsantiago\b/i, code: 'SCL' },
  { pattern: /\bbogota\b/i, code: 'BOG' },
  { pattern: /\bmontreal\b/i, code: 'MTL' },
  { pattern: /\bvancouver\b/i, code: 'YVR' },
  { pattern: /\btoronto\b/i, code: 'TOR' },
  // Europe
  { pattern: /\blondon\b/i, code: 'LON' },
  { pattern: /\bparis\b/i, code: 'PAR' },
  { pattern: /\bmadrid\b/i, code: 'MAD' },
  { pattern: /\bcopenhagen\b/i, code: 'CPH' },
  { pattern: /\bberlin\b/i, code: 'BER' },
  { pattern: /\bdortmund\b/i, code: 'DTM' },
  { pattern: /\bbarcelona\b/i, code: 'BCN' },
  { pattern: /\bmilan\b/i, code: 'MIL' },
  { pattern: /\bamsterdam\b/i, code: 'AMS' },
  // Asia-Pacific
  { pattern: /\bnew\s+taipei\b|\btaipei\b/i, code: 'TPE' },
  { pattern: /\bhong\s+kong\b/i, code: 'HKG' },
  { pattern: /\bkaohsiung\b/i, code: 'KHH' },
  { pattern: /\btainan\b/i, code: 'TNN' },
  { pattern: /\btokyo\b/i, code: 'TYO' },
  { pattern: /\bosaka\b/i, code: 'OSA' },
  { pattern: /\bsendai\b/i, code: 'SDJ' },
  { pattern: /\bfukuoka\b/i, code: 'FKO' },
  { pattern: /\bnagasaki\b/i, code: 'NGS' },
  { pattern: /\bsapporo\b/i, code: 'SPK' },
  { pattern: /\byokohama\b/i, code: 'YOK' },
  { pattern: /\byokosuka\b/i, code: 'YSK' },
  { pattern: /\bseoul\b/i, code: 'SEL' },
  { pattern: /\bincheon\b/i, code: 'ICN' },
  { pattern: /\bgoyang\b/i, code: 'GOY' },
  { pattern: /\bsingapore\b/i, code: 'SGP' },
  { pattern: /\bjakarta\b/i, code: 'JKT' },
  { pattern: /\bbangkok\b/i, code: 'BKK' },
  { pattern: /\bsydney\b/i, code: 'SYD' },
  { pattern: /\bmelbourne\b/i, code: 'MEL' },
  { pattern: /\bmumbai\b/i, code: 'BOM' },
]);

const POKEMON_REGIONS_AND_GLOBAL = new Set([
  'global',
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
  'finale',
  'max finale',
  'global finale',
  'ultra unlock',
  'encore',
]);

const BLOCKED_CITY_CODES = new Set([
  'ICE',
  'BUG',
  'CP',
  'HP',
  'XL',
  'XS',
  'XXL',
  'XXS',
  'GBL',
  'FUK',
  'ASS',
  'SEX',
  'WTF',
  'MF',
]);

const NICKNAME_COSTUME_PREFIXES = Object.freeze([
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
  'Detective',
  'New Year',
  'Explorer',
  'Costumed',
  'Holiday',
  'Festive',
  'Visor',
  'Scarf',
]);

function foldAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function capitalize(word) {
  if (!word) return '';
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function safeColorKey(colorKey) {
  return Object.prototype.hasOwnProperty.call(TAG_COLOR_LABELS, colorKey) ? colorKey : 'blue';
}

function stripLoneSurrogates(str) {
  const s = String(str || '');
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < s.length) {
        const next = s.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          out += s[i] + s[i + 1];
          i += 1;
          continue;
        }
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    out += s[i];
  }
  return out;
}

function safeTruncateUtf16(str, maxLen = MAX_POGO_NICKNAME_LENGTH) {
  const cleanStr = stripLoneSurrogates(str);
  let out = '';
  for (const ch of Array.from(cleanStr)) {
    if (out.length + ch.length > maxLen) break;
    out += ch;
  }
  return out.trimEnd();
}

function validateIsoDateParts(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  );
}

/**
 * Deterministic 4-step event year resolver.
 * Never returns null, undefined, or NaN; never hardcodes year lists.
 */
export function resolveEventYear(normalizedEvent, referenceDate = null) {
  const ev = normalizedEvent && typeof normalizedEvent === 'object' ? normalizedEvent : {};

  if (Number.isInteger(ev.year) && ev.year >= 2000 && ev.year <= 2099) {
    return ev.year;
  }

  const scanFields = [ev.startDateKey, ev.startRaw, ev.id, ev.eventID, ev.name];
  for (const field of scanFields) {
    if (typeof field !== 'string') continue;
    const match = field.match(/(20\d{2})/);
    if (match) {
      const parsedYear = Number(match[1]);
      if (parsedYear >= 2000 && parsedYear <= 2099) {
        return parsedYear;
      }
    }
  }

  if (typeof referenceDate === 'string') {
    const m = referenceDate.trim().match(/^(20\d{2})-(\d{2})-(\d{2})/);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (validateIsoDateParts(y, mo, d)) {
        return y;
      }
    }
  } else if (referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())) {
    return referenceDate.getFullYear();
  }

  return new Date().getFullYear();
}

const NUMBERED_NON_CITY_SUBTITLE_RE = /^(?:part|day|week|stage|phase|round)\s*\d+$/i;

function isNonCitySegment(rawSegment) {
  const folded = foldAscii(rawSegment)
    .replace(/\b20\d{2}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[-–—:,\s]+|[-–—:,\s]+$/g, '');
  if (!folded) return true;
  const lower = folded.toLowerCase();
  if (POKEMON_REGIONS_AND_GLOBAL.has(lower) || NUMBERED_NON_CITY_SUBTITLE_RE.test(lower)) {
    return true;
  }
  const lettersOnly = folded
    .replace(/[^a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return !lettersOnly || POKEMON_REGIONS_AND_GLOBAL.has(lettersOnly);
}

function deriveFallbackCityCode(rawVenue) {
  const rawStr = String(rawVenue || '').trim();
  if (!rawStr) return null;

  const segments = rawStr.split(/\s+[-–—]\s+/);
  if (segments.every((seg) => isNonCitySegment(seg))) {
    return null;
  }

  const cleaned = foldAscii(rawVenue)
    .replace(/\b20\d{2}\b/g, ' ')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  if (POKEMON_REGIONS_AND_GLOBAL.has(lower)) return null;

  const words = cleaned
    .split(' ')
    .filter((w) => w.length > 0 && !POKEMON_REGIONS_AND_GLOBAL.has(w.toLowerCase()));
  if (words.length === 0) return null;

  let code;
  if (words.length >= 2) {
    code = words
      .slice(0, 3)
      .map((w) => w.charAt(0).toUpperCase())
      .join('');
  } else {
    code = words[0].slice(0, 3).toUpperCase();
  }

  if (BLOCKED_CITY_CODES.has(code)) {
    const letters = cleaned.replace(/\s+/g, '').toUpperCase();
    const consonants = letters.replace(/[AEIOU]/g, '');
    const alt = (letters.charAt(0) + consonants.slice(1)).slice(0, 3);
    if (alt.length >= 2 && !BLOCKED_CITY_CODES.has(alt)) {
      return alt;
    }
    return null;
  }

  return code.length >= 2 ? code : null;
}

const MAJOR_CITY_EVENT_TYPES = new Set([
  'pokemon-go-fest',
  'pokemon-go-tour',
  'city-safari',
  'safari-zone',
  'go-wild-area',
]);

const LEAD_UP_OR_UNLOCK_RE = /\broad\s+to\b|\bultra\s+unlock\b/i;

function isLeadUpOrUnlockEvent(ev) {
  const et = String(ev?.eventType || '').trim().toLowerCase();
  if (MAJOR_CITY_EVENT_TYPES.has(et)) return false;
  const text = `${String(ev?.name || '')} ${String(ev?.heading || '')}`;
  return LEAD_UP_OR_UNLOCK_RE.test(text);
}

function isMajorCityEvent(ev) {
  const et = String(ev?.eventType || '').trim().toLowerCase();
  if (MAJOR_CITY_EVENT_TYPES.has(et)) return true;
  const text = `${String(ev?.name || '')} ${String(ev?.heading || '')}`;
  if (LEAD_UP_OR_UNLOCK_RE.test(text)) return false;
  return /\b(?:go\s+fest|go\s+tour|city\s+safari|safari\s+zone|wild\s+area)\b/i.test(text);
}

/**
 * Extracts a canonical 2–3 letter uppercase city code for in-person events.
 */
export function extractCityCode(normalizedEvent) {
  const ev = normalizedEvent && typeof normalizedEvent === 'object' ? normalizedEvent : {};
  const name = String(ev.name || '');
  const inPersonCity = typeof ev.inPersonCity === 'string' ? ev.inPersonCity.trim() : '';

  if (isLeadUpOrUnlockEvent(ev)) {
    return null;
  }

  if (!ev.isInPerson && !inPersonCity && /\bglobal\b/i.test(name)) {
    return null;
  }

  if (!ev.isInPerson && !inPersonCity && !isMajorCityEvent(ev)) {
    return null;
  }

  const idSpaced = String(ev.id || ev.eventID || '').replace(/[-_]+/g, ' ');
  const searchPool = [inPersonCity, name, idSpaced].map(foldAscii).filter(Boolean);

  for (const text of searchPool) {
    for (const entry of CURATED_CITY_CODES) {
      if (entry.pattern.test(text)) {
        return entry.code;
      }
    }
  }

  if (inPersonCity) {
    return deriveFallbackCityCode(inPersonCity);
  }

  if (ev.isInPerson) {
    const dashMatch = name.match(/\s[-–—]\s+([^–—-]+)$/);
    if (dashMatch) {
      return deriveFallbackCityCode(dashMatch[1]);
    }
    const colonMatch = name.match(/:\s+([^:]+)$/);
    if (colonMatch) {
      return deriveFallbackCityCode(colonMatch[1]);
    }
  }

  return null;
}

function isLintAcceptable(lint, style) {
  if (!lint.valid || lint.errors.length > 0) return false;
  if (style === 'community') {
    return lint.warnings.every((w) => w.code === 'INTERNAL_WHITESPACE');
  }
  return lint.warnings.length === 0;
}

function preSanitizeTagCandidate(raw, style, fallbackSeed) {
  const sep = style === 'community' ? ' ' : '-';
  let clean = String(raw || '')
    .replace(FORBIDDEN_TAG_CHAR_GLOBAL_RE, ' ')
    .replace(/[()[\]"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading non-ASCII / emoji and leading hyphens
  clean = clean.replace(/^[^\x20-\x7E]+/, '').replace(/^-+/, '').trim();

  if (style === 'community') {
    clean = clean.replace(/\s{2,}/g, ' ').trim();
  } else {
    clean = clean
      .replace(/\s+/g, sep)
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  if (!clean) {
    clean = String(fallbackSeed || 'Evt').replace(/[^a-zA-Z0-9-]/g, '') || 'Evt';
  }
  return clean;
}

/**
 * Guarantees every generated tag passes `lintTagName` with 0 errors (and 0 warnings
 * for `compact` and `namespace`, or at most `INTERNAL_WHITESPACE` for `community`).
 */
export function ensureLintSafeTag(
  candidate,
  { style = 'compact', existingEnabledNames = [], fallbackSeed = 'Evt' } = {}
) {
  const safeStyle = TAG_PRESET_STYLES.includes(style) ? style : 'compact';
  const clean = preSanitizeTagCandidate(candidate, safeStyle, fallbackSeed);
  const directLint = lintTagName(clean, existingEnabledNames);
  if (isLintAcceptable(directLint, safeStyle)) {
    return { tag: clean, lint: directLint };
  }

  const sep = safeStyle === 'community' ? ' ' : '-';
  let firstZeroError =
    directLint.valid && directLint.errors.length === 0
      ? { tag: clean, lint: directLint }
      : null;

  const tryCandidate = (attempt) => {
    const lint = lintTagName(attempt, existingEnabledNames);
    if (isLintAcceptable(lint, safeStyle)) {
      return { tag: attempt, lint };
    }
    if (!firstZeroError && lint.valid && lint.errors.length === 0) {
      firstZeroError = { tag: attempt, lint };
    }
    return null;
  };

  const disambigPrefixes = [
    'Ev',
    'Go',
    'Pk',
    'Pg',
    'Alt',
    'Kz',
    'Qz',
    'Vz',
    'Wz',
    'Yz',
    'Zz',
    'Jz',
    'Mz',
    'Nz',
    'Rz',
  ];

  for (const prefix of disambigPrefixes) {
    const hit = tryCandidate(`${prefix}${sep}${clean}`);
    if (hit) return hit;
  }

  const letterPool = ['Q', 'Z', 'K', 'V', 'W', 'J', 'X'];
  for (const letter of letterPool) {
    for (let n = 2; n <= 99; n += 1) {
      const hit = tryCandidate(`${letter}${n}${sep}${clean}`);
      if (hit) return hit;
    }
  }

  const safeSeed = preSanitizeTagCandidate(fallbackSeed, safeStyle, 'Evt');
  for (let n = 2; n <= 999; n += 1) {
    const hit = tryCandidate(`Tag${n}${sep}${safeSeed}`);
    if (hit) return hit;
  }

  if (firstZeroError) {
    return firstZeroError;
  }

  for (let n = 1000; n <= 9999; n += 1) {
    const attempt = `Tag${n}${sep}${safeSeed}`;
    const lint = lintTagName(attempt, existingEnabledNames);
    if (lint.valid && lint.errors.length === 0) {
      return { tag: attempt, lint };
    }
  }

  const finalTag = `Tag0${sep}${safeSeed}`;
  return { tag: finalTag, lint: lintTagName(finalTag, existingEnabledNames) };
}

function compactGenericWord(word) {
  const capped = capitalize(word);
  if (capped.length <= 4) return capped;
  const restConsonants = capped.slice(1).replace(/[aeiou]/gi, '');
  if (restConsonants.length >= 2) {
    return (capped.charAt(0) + restConsonants).slice(0, 3);
  }
  return capped.slice(0, 3);
}

function buildGenericStemAndAcronym(name) {
  const cleaned = foldAscii(name)
    .replace(/['’]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim();

  const rawTokens = cleaned
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !/^\d+$/.test(tok) && !/^20\d{2}$/.test(tok));

  const filtered = rawTokens.filter((tok) => !GENERIC_STOP_WORDS.has(tok.toLowerCase()));
  const words = filtered.length > 0 ? filtered : rawTokens;

  if (words.length === 0) {
    return { stem: 'Evt', acronym: 'Evt' };
  }

  let stem;
  let acronym;
  if (words.length === 1) {
    stem = capitalize(words[0]).slice(0, 7);
    acronym = capitalize(words[0]).slice(0, 3);
  } else {
    const w1 = capitalize(words[0]).slice(0, 4);
    const w2 = compactGenericWord(words[1]);
    stem = `${w1}${w2}`;
    const acronymCount = words.length === 2 ? 2 : 3;
    acronym = words
      .slice(0, acronymCount)
      .map((w) => w.charAt(0).toUpperCase())
      .join('');
  }

  if (SHORTCUT_KEYWORDS.some((kw) => stem.toLowerCase().startsWith(kw))) {
    stem = `Ev${stem.slice(0, 5)}`;
  }

  if (RESERVED_EV_ACRONYMS.has(acronym.toUpperCase())) {
    const extraChar = words[0].length > 1 ? words[0].charAt(1).toLowerCase() : 'x';
    acronym = `${acronym.charAt(0)}${extraChar}${acronym.slice(1)}`;
  }

  return { stem, acronym };
}

function eventHasVariantTag(ev, target) {
  const needle = target.toLowerCase();
  return (Array.isArray(ev.featuredPokemon) ? ev.featuredPokemon : []).some((mon) =>
    (Array.isArray(mon?.variantTags) ? mon.variantTags : []).some(
      (vt) => String(vt).toLowerCase() === needle
    )
  );
}

function classifyEventSpec(ev, yy, cityCode) {
  const et = String(ev.eventType || '').trim().toLowerCase();
  const name = String(ev.name || '');
  const heading = String(ev.heading || '');
  const id = String(ev.id || ev.eventID || '');
  const nameAndHeading = `${name} ${heading}`;
  const nameAndId = `${name} ${id}`;

  // Rows 2, 3, 1: Community Day (Classic, December Recap, Regular)
  if (et === 'community-day' || /community\s+day/i.test(heading)) {
    if (/\bclassic\b/i.test(name) || /classic/i.test(id)) {
      return {
        kind: 'community-day-classic',
        community: `CDC ${yy}`,
        compact: `CDC-${yy}`,
        namespace: `EV-CDC${yy}`,
        nickPrefix: `CDC${yy}`,
        subBase: `CDC${yy}`,
        color: 'orange',
        budgetAction: 'create',
        reason: 'Community Day Classic flagship tag for legacy move evolutions and shinies.',
      };
    }
    if (/\bdecember\b/i.test(name) || /december/i.test(id)) {
      return {
        kind: 'community-day-december',
        community: `DecCD ${yy}`,
        compact: `DecCD-${yy}`,
        namespace: `EV-DecCD${yy}`,
        nickPrefix: `DCD${yy}`,
        subBase: `DecCD${yy}`,
        color: 'orange',
        budgetAction: 'create',
        reason: 'December Community Day recap tag spanning all returning annual featured families.',
      };
    }
    return {
      kind: 'community-day',
      community: `CDay ${yy}`,
      compact: `CDay-${yy}`,
      namespace: `EV-CD${yy}`,
      nickPrefix: `CD${yy}`,
      subBase: `CD${yy}`,
      color: 'orange',
      budgetAction: 'create',
      reason: 'Community Day short tag matching widely adopted trainer conventions (CDay / CD).',
      altCommunityAlias: `CD ${yy}`,
    };
  }

  const isLeadUpOrUnlock = LEAD_UP_OR_UNLOCK_RE.test(nameAndHeading);

  // Rows 5 & 4: Pokémon GO Fest (In-Person vs Global)
  if (et === 'pokemon-go-fest' || (!isLeadUpOrUnlock && /go\s*fest/i.test(nameAndHeading))) {
    if (cityCode) {
      const nsCitySep = cityCode.startsWith('G') ? '-' : '';
      return {
        kind: 'go-fest-inperson',
        community: `GoFest ${cityCode}`,
        compact: `GoFest-${cityCode}${yy}`,
        namespace: `EV-GF${yy}${nsCitySep}${cityCode}`,
        nickPrefix: cityCode.length <= 3 ? `GF${cityCode}` : `GF${yy}`,
        subBase: `GF${yy}${nsCitySep}${cityCode}`,
        color: 'purple',
        budgetAction: 'create',
        reason: `In-person GO Fest venue tag scoped to ${cityCode} for city backgrounds and trade value.`,
      };
    }
    return {
      kind: 'go-fest-global',
      community: `GoFest ${yy}`,
      compact: `GoFest-${yy}`,
      namespace: `EV-GF${yy}G`,
      nickPrefix: `GF${yy}`,
      subBase: `GF${yy}`,
      color: 'blue',
      budgetAction: 'create',
      reason: 'Global GO Fest annual flagship tag separated cleanly from in-person venue codes.',
    };
  }

  // Rows 6b & 6a: Pokémon GO Tour (In-Person vs Global)
  if (et === 'pokemon-go-tour' || (!isLeadUpOrUnlock && /go\s*tour/i.test(nameAndHeading))) {
    if (cityCode) {
      const nsCitySep = cityCode.startsWith('G') ? '-' : '';
      return {
        kind: 'go-tour-inperson',
        community: `Tour ${cityCode}`,
        compact: `Tour-${cityCode}${yy}`,
        namespace: `EV-GT${yy}${nsCitySep}${cityCode}`,
        nickPrefix: cityCode.length <= 3 ? `GT${cityCode}` : `GT${yy}`,
        subBase: `GT${yy}${nsCitySep}${cityCode}`,
        color: 'purple',
        budgetAction: 'create',
        reason: `In-person GO Tour venue tag scoped to ${cityCode} for live-event keepsakes.`,
      };
    }
    return {
      kind: 'go-tour-global',
      community: `GoTour ${yy}`,
      compact: `GoTour-${yy}`,
      namespace: `EV-GT${yy}G`,
      nickPrefix: `GT${yy}`,
      subBase: `GT${yy}`,
      color: 'blue',
      budgetAction: 'create',
      reason: 'Global GO Tour flagship tag with zero prefix overlap against city-specific tours.',
    };
  }

  // Row 7: GO Wild Area
  if (et === 'go-wild-area' || (!isLeadUpOrUnlock && /\bwild\s+area\b/i.test(nameAndHeading))) {
    return {
      kind: 'go-wild-area',
      community: `WildArea ${yy}`,
      compact: `WildArea-${yy}`,
      namespace: `EV-WA${yy}`,
      nickPrefix: `WA${yy}`,
      subBase: `WA${yy}`,
      color: ev.isInPerson || cityCode ? 'purple' : 'blue',
      budgetAction: 'create',
      reason: 'GO Wild Area flagship tag for Mighty Pokémon, Safari Ball catches, and special backgrounds.',
      citySubTag: cityCode ? `WA-${cityCode}${yy}` : null,
    };
  }

  // Row 8: City Safari / Safari Zone
  if (
    et === 'city-safari' ||
    et === 'safari-zone' ||
    (!isLeadUpOrUnlock && /\b(city\s+safari|safari\s+zone)\b/i.test(nameAndHeading))
  ) {
    return {
      kind: 'safari',
      community: `Safari ${yy}`,
      compact: `Safari-${yy}`,
      namespace: `EV-Saf${yy}`,
      nickPrefix: `SF${yy}`,
      subBase: `Saf${yy}`,
      color: 'purple',
      budgetAction: 'create',
      reason: 'City Safari / Safari Zone tag for city-stamped costumes, Unowns, and location cards.',
      citySubTag: cityCode ? `Saf-${cityCode}${yy}` : null,
    };
  }

  // Rows 10 & 9: Raid Day (Super Mega vs Standard)
  if (et === 'raid-day' || /\braid\s+day\b/i.test(nameAndHeading)) {
    if (/\bsuper\s+mega\b/i.test(nameAndId) || eventHasVariantTag(ev, 'Super Mega')) {
      return {
        kind: 'raid-day-super-mega',
        community: `SMega ${yy}`,
        compact: `SMega-${yy}`,
        namespace: `EV-SMega${yy}`,
        nickPrefix: `SM${yy}`,
        subBase: `SM${yy}`,
        color: 'red',
        budgetAction: 'reuse',
        reason: 'Super Mega Raid Day tag using safe SMega prefix (avoids PoGO mega shortcut collision).',
      };
    }
    return {
      kind: 'raid-day',
      community: `RaidDay ${yy}`,
      compact: `RaidDay-${yy}`,
      namespace: `EV-RD${yy}`,
      nickPrefix: `RD${yy}`,
      subBase: `RD${yy}`,
      color: 'red',
      budgetAction: 'reuse',
      reason: 'Raid Day tag avoiding native "raid" search keyword collision.',
    };
  }

  // Row 11: Raid Hour
  if (et === 'raid-hour' || /\braid\s+hour\b/i.test(nameAndHeading)) {
    return {
      kind: 'raid-hour',
      community: `RaidHr ${yy}`,
      compact: `RaidHr-${yy}`,
      namespace: `EV-RH${yy}`,
      nickPrefix: `RH${yy}`,
      subBase: `RH${yy}`,
      color: 'red',
      budgetAction: 'reuse',
      reason: 'Weekly Raid Hour tag avoiding native "raid" keyword collision.',
    };
  }

  // Row 12: Raid Battles
  if (et === 'raid-battles' || /\braid\s+battles?\b/i.test(heading)) {
    return {
      kind: 'raid-battles',
      community: `RB ${yy}`,
      compact: `RB-${yy}`,
      namespace: `EV-RB${yy}`,
      nickPrefix: `RB${yy}`,
      subBase: `RB${yy}`,
      color: 'red',
      budgetAction: 'reuse',
      reason: 'Raid rotation tag (RB avoids colliding with the native "raid" search keyword).',
    };
  }

  // Row 13: Spotlight Hour
  if (
    et === 'pokemon-spotlight-hour' ||
    et === 'spotlight-hour' ||
    /\bspotlight\s+hour\b/i.test(nameAndHeading)
  ) {
    return {
      kind: 'spotlight-hour',
      community: `SpotHr ${yy}`,
      compact: `SpotHr-${yy}`,
      namespace: `EV-Spot${yy}`,
      nickPrefix: `SH${yy}`,
      subBase: `Spot${yy}`,
      color: 'yellow',
      budgetAction: 'reuse',
      reason: 'Spotlight Hour tag; permanent OP-* / TR-* queues are recommended to save tag slots.',
    };
  }

  // Row 15: Max Mondays (MUST precede max-battles!)
  if (
    et === 'max-mondays' ||
    et === 'max-monday' ||
    /\bmax\s+monday/i.test(nameAndHeading)
  ) {
    return {
      kind: 'max-mondays',
      community: `MaxMon ${yy}`,
      compact: `MaxMon-${yy}`,
      namespace: `EV-MaxM${yy}`,
      nickPrefix: `MM${yy}`,
      subBase: `MaxM${yy}`,
      color: 'pink',
      budgetAction: 'reuse',
      reason: 'Max Monday tag avoiding dynamax/maxmove keyword collisions.',
    };
  }

  // Rows 14a & 14b: Max Battles (Gigantamax vs Dynamax/Other)
  if (
    et === 'max-battles' ||
    et === 'max-battle-day' ||
    et === 'max-battle-weekend' ||
    /\bmax\s+battle/i.test(nameAndHeading)
  ) {
    if (/\b(gigantamax|g-?max)\b/i.test(nameAndId) || eventHasVariantTag(ev, 'Gigantamax')) {
      return {
        kind: 'max-battles-gmax',
        community: `GMax ${yy}`,
        compact: `GMax-${yy}`,
        namespace: `EV-GMax${yy}`,
        nickPrefix: `GM${yy}`,
        subBase: `GMax${yy}`,
        color: 'pink',
        budgetAction: 'reuse',
        reason: 'Gigantamax Max Battle tag (GMax avoids the native "gigantamax" search keyword).',
      };
    }
    return {
      kind: 'max-battles',
      community: `MaxBat ${yy}`,
      compact: `MaxBat-${yy}`,
      namespace: `EV-Max${yy}`,
      nickPrefix: `MB${yy}`,
      subBase: `Max${yy}`,
      color: 'pink',
      budgetAction: 'reuse',
      reason: 'Max Battle tag avoiding native "dynamax" / "maxmove" collisions.',
    };
  }

  // Row 17: Hatch Day (also catches eventType: 'event' named "Hatch Day")
  if (et === 'hatch-day' || /\bhatch\s+day\b/i.test(nameAndHeading)) {
    return {
      kind: 'hatch-day',
      community: `HatchDay ${yy}`,
      compact: `HatchDay-${yy}`,
      namespace: `EV-Hatch${yy}`,
      nickPrefix: `HD${yy}`,
      subBase: `Hatch${yy}`,
      color: 'yellow',
      budgetAction: 'reuse',
      reason: 'Hatch Day tag avoiding native "hatched" keyword collision.',
    };
  }

  // Row 18: Team GO Rocket
  if (
    et === 'team-go-rocket' ||
    et === 'rocket-takeover' ||
    et === 'giovanni-special-research' ||
    /\b(team\s+go\s+rocket|rocket\s+takeover)\b/i.test(nameAndHeading)
  ) {
    return {
      kind: 'team-go-rocket',
      community: `TGR ${yy}`,
      compact: `TGR-${yy}`,
      namespace: `EV-TGR${yy}`,
      nickPrefix: `TR${yy}`,
      subBase: `TGR${yy}`,
      color: 'red',
      budgetAction: 'reuse',
      reason: 'Team GO Rocket tag (TGR avoids native "rocket" and "shadow" keyword collisions).',
    };
  }

  // Row 19: GO Battle League
  if (
    et === 'go-battle-league' ||
    et === 'go-battle-weekend' ||
    et === 'go-battle-day' ||
    /\bgo\s+battle\s+(league|weekend|day)\b/i.test(nameAndHeading)
  ) {
    return {
      kind: 'go-battle-league',
      community: `GBW ${yy}`,
      compact: `GBW-${yy}`,
      namespace: `EV-GBW${yy}`,
      nickPrefix: `GB${yy}`,
      subBase: `GBW${yy}`,
      color: 'blue',
      budgetAction: 'reuse',
      reason: 'GO Battle League tag (GBW avoids native "gbl" search keyword collision).',
    };
  }

  // Row 20: PokéStop Showcase
  if (
    et === 'pokestop-showcase' ||
    et === 'showcase' ||
    /\bshowcase\b/i.test(nameAndHeading)
  ) {
    return {
      kind: 'pokestop-showcase',
      community: `Show ${yy}`,
      compact: `Show-${yy}`,
      namespace: `EV-Show${yy}`,
      nickPrefix: `SW${yy}`,
      subBase: `Show${yy}`,
      color: 'blue',
      budgetAction: 'reuse',
      reason: 'PokéStop Showcase tag (Show avoids colliding with the native "xxl" size keyword).',
    };
  }

  // Row 16: Research Day / Timed / Special / Breakthrough
  if (
    [
      'research-day',
      'research',
      'timed-research',
      'research-breakthrough',
      'special-research',
      'masterwork-research',
    ].includes(et) ||
    /\bresearch\s+(day|breakthrough)\b/i.test(nameAndHeading)
  ) {
    return {
      kind: 'research',
      community: `ResDay ${yy}`,
      compact: `ResDay-${yy}`,
      namespace: `EV-Res${yy}`,
      nickPrefix: `RS${yy}`,
      subBase: `Res${yy}`,
      color: 'yellow',
      budgetAction: 'reuse',
      reason: 'Research event tag avoiding native "research" search keyword collision.',
    };
  }

  // Row 21a: Season
  if (et === 'season') {
    return {
      kind: 'season',
      community: `Season ${yy}`,
      compact: `Season-${yy}`,
      namespace: `EV-Szn${yy}`,
      nickPrefix: `SZ${yy}`,
      subBase: `Szn${yy}`,
      color: 'blue',
      budgetAction: 'reuse',
      reason: 'Season-wide tag for seasonal encounters and rotating bonuses.',
    };
  }

  // Row 21b: GO Pass / Choose Your Path
  if (
    et === 'go-pass' ||
    et === 'choose-your-path' ||
    /\bgo\s+pass\b/i.test(nameAndHeading)
  ) {
    return {
      kind: 'go-pass',
      community: `GoPass ${yy}`,
      compact: `GoPass-${yy}`,
      namespace: `EV-Pass${yy}`,
      nickPrefix: `GP${yy}`,
      subBase: `Pass${yy}`,
      color: 'blue',
      budgetAction: 'reuse',
      reason: 'GO Pass reward tag for pass encounters and deluxe milestone rewards.',
    };
  }

  // Row 22: Generic event / fallback
  const { stem, acronym } = buildGenericStemAndAcronym(name);
  const nickBase = acronym.slice(0, 2).toUpperCase() || 'EV';
  return {
    kind: 'generic',
    community: `${stem} ${yy}`,
    compact: `${stem}-${yy}`,
    namespace: `EV-${acronym}${yy}`,
    nickPrefix: `${nickBase}${yy}`,
    subBase: `${acronym}${yy}`,
    color: 'yellow',
    budgetAction: 'reuse',
    reason: 'Concise event tag auto-derived from the event title and verified against PoGO keywords.',
  };
}

function cleanSpeciesForNickname(rawSpeciesName) {
  let text = stripLoneSurrogates(rawSpeciesName)
    .replace(/\bnidoran\s*\(\s*female\s*\)/gi, 'Nidoran♀')
    .replace(/\bnidoran\s*\(\s*male\s*\)/gi, 'Nidoran♂')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+(?:wearing|in\s+an?|with)\s+.+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Loop-strip stacked battle/variant prefixes
  const stripLeadingPatterns = [
    /^super\s+mega\s+/i,
    /^mega\s+/i,
    /^primal\s+/i,
    /^(?:shadow|ice)\s+rider\s+/i,
    /^(?:origin|altered|incarnate|therian)\s+forme\s+/i,
    /^(?:crowned\s+sword|crowned\s+shield|dusk\s+mane|dawn\s+wings|unbound|apex)\s+/i,
    /^shadow\s+/i,
    /^gigantamax\s+/i,
    /^g-?max\s+/i,
    /^dynamax\s+/i,
    /^d-?max\s+/i,
    /^shiny\s+/i,
    /^costumed\s+/i,
  ];

  let changed = true;
  while (changed) {
    changed = false;
    for (const re of stripLeadingPatterns) {
      const next = text.replace(re, '').trim();
      if (next !== text && next.length > 0) {
        text = next;
        changed = true;
      }
    }
    for (const costume of NICKNAME_COSTUME_PREFIXES) {
      const escaped = costume.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`^${escaped}\\s+`, 'i');
      const next = text.replace(re, '').trim();
      if (next !== text && next.length > 0) {
        text = next;
        changed = true;
      }
    }
  }

  // Compact regional prefix
  text = text
    .replace(/^alolan\s+/i, 'A-')
    .replace(/^galarian\s+/i, 'G-')
    .replace(/^hisuian\s+/i, 'H-')
    .replace(/^paldean\s+/i, 'P-')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

/**
 * Produces a clean, trimmed, surrogate-safe ≤12-character Pokémon GO nickname.
 */
export function buildPokemonNickname(prefix, speciesName) {
  const cleanPrefix = safeTruncateUtf16(String(prefix || 'EV').trim().replace(/\s+/g, ''), 6) || 'EV';
  const cleaned = cleanSpeciesForNickname(speciesName);
  if (!cleaned) {
    return safeTruncateUtf16(cleanPrefix, MAX_POGO_NICKNAME_LENGTH);
  }

  const avail = MAX_POGO_NICKNAME_LENGTH - cleanPrefix.length - 1;
  if (avail <= 0) {
    return safeTruncateUtf16(cleanPrefix, MAX_POGO_NICKNAME_LENGTH);
  }

  if (cleaned.length <= avail) {
    return safeTruncateUtf16(`${cleanPrefix} ${cleaned}`, MAX_POGO_NICKNAME_LENGTH);
  }

  // Detect protected 1-char trailing markers (♀, ♂, Porygon2 -> '2', Porygon-Z -> 'Z')
  let suffix = '';
  let core = cleaned;
  if (/[♀♂]$/.test(cleaned)) {
    suffix = cleaned.slice(-1);
    core = cleaned.slice(0, -1).trim();
  } else if (/2$/.test(cleaned) && !/\s2$/.test(cleaned)) {
    suffix = '2';
    core = cleaned.slice(0, -1).trim();
  } else if (/-z$/i.test(cleaned)) {
    suffix = 'Z';
    core = cleaned.slice(0, -2).trim();
  }

  let shortSpecies = '';
  const words = core.split(/[\s:]+/).filter(Boolean);

  if (words.length >= 2) {
    const compacted = core.replace(/[\s.:]+/g, '');
    if (compacted.length + suffix.length <= avail) {
      shortSpecies = `${compacted}${suffix}`;
    } else {
      const budget = Math.max(1, avail - suffix.length);
      const w1Len = Math.min(3, Math.max(1, Math.floor(budget / 2)));
      const w2Len = Math.max(0, budget - w1Len);
      const part1 = safeTruncateUtf16(words[0].replace(/[^\p{L}\p{N}-]/gu, ''), w1Len);
      const restJoined = words
        .slice(1)
        .join('')
        .replace(/[^\p{L}\p{N}-]/gu, '');
      const part2 = safeTruncateUtf16(restJoined, w2Len);
      shortSpecies = `${part1}${part2}${suffix}`;
    }
  } else {
    const budget = Math.max(1, avail - suffix.length);
    const trimmedCore = safeTruncateUtf16(core, budget).replace(/[-.\s']+$/, '');
    shortSpecies = `${trimmedCore}${suffix}`;
  }

  return safeTruncateUtf16(`${cleanPrefix} ${shortSpecies}`.trim(), MAX_POGO_NICKNAME_LENGTH);
}

function buildFeaturedNicknames(featuredPokemon, nickPrefix) {
  const list = Array.isArray(featuredPokemon) ? featuredPokemon : [];
  const seenKey = new Set();
  const deduped = [];

  for (const mon of list) {
    if (!mon || typeof mon.name !== 'string' || !mon.name.trim()) continue;
    const key =
      Number.isInteger(mon.dexId) && mon.dexId > 0
        ? `dex:${mon.dexId}:${mon.regionalForm || ''}`
        : `name:${mon.name.trim().toLowerCase()}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    deduped.push(mon);
    if (deduped.length >= 6) break;
  }

  const usedLower = new Set();
  const results = [];

  for (const mon of deduped) {
    let nickname = buildPokemonNickname(nickPrefix, mon.name);
    let lower = nickname.toLowerCase();

    if (usedLower.has(lower)) {
      let counter = 2;
      while (counter <= 9) {
        const suffix = String(counter);
        const base =
          nickname.length + suffix.length <= MAX_POGO_NICKNAME_LENGTH
            ? nickname
            : safeTruncateUtf16(nickname, MAX_POGO_NICKNAME_LENGTH - suffix.length);
        const candidate = safeTruncateUtf16(`${base}${suffix}`, MAX_POGO_NICKNAME_LENGTH);
        if (!usedLower.has(candidate.toLowerCase())) {
          nickname = candidate;
          lower = nickname.toLowerCase();
          break;
        }
        counter += 1;
      }
    }

    usedLower.add(lower);
    results.push({
      speciesName: mon.name,
      dexId: Number.isInteger(mon.dexId) ? mon.dexId : null,
      nickname,
      length: nickname.length,
    });
  }

  return results;
}

function buildShortSpeciesToken(rawName) {
  const cleaned = foldAscii(cleanSpeciesForNickname(rawName))
    .replace(/^[AGHP]-/, '')
    .replace(/[^a-zA-Z0-9]/g, '');
  if (!cleaned) return '';
  return capitalize(cleaned).slice(0, 6);
}

function buildSubTags(ev, spec, preset, primaryTag, existingEnabledNames) {
  const color = safeColorKey(spec.color);
  const subTags = [];
  const seenLower = new Set([primaryTag.toLowerCase()]);

  const pushSubTag = (rawCandidate, style, label) => {
    if (subTags.length >= 4) return;
    const { tag, lint } = ensureLintSafeTag(rawCandidate, {
      style,
      existingEnabledNames,
      fallbackSeed: spec.subBase || 'Evt',
    });
    const lower = tag.toLowerCase();
    if (seenLower.has(lower)) return;
    seenLower.add(lower);
    subTags.push({
      tag,
      hashQuery: `#${lower}`,
      label,
      lint,
      color,
    });
  };

  if (spec.altCommunityAlias) {
    pushSubTag(spec.altCommunityAlias, 'community', 'Ultra-short community alias');
  }

  if (spec.citySubTag) {
    pushSubTag(spec.citySubTag, 'compact', 'Venue-scoped city tag');
  }

  const base = spec.subBase || 'Evt';
  if (spec.kind.startsWith('community-day')) {
    pushSubTag(`${base}-Evo`, 'compact', 'Evolution prep queue');
    pushSubTag(`${base}-Trade`, 'compact', 'Mirror & special trades');
  } else if (
    spec.kind.startsWith('go-fest') ||
    spec.kind.startsWith('go-tour') ||
    spec.kind === 'go-wild-area' ||
    spec.kind === 'safari'
  ) {
    pushSubTag(`${base}-Trade`, 'compact', 'Event trade showcase');
    pushSubTag(`${base}-BG`, 'compact', 'Event background keepsakes');
  } else if (spec.kind.startsWith('raid')) {
    pushSubTag(`${base}-Keep`, 'compact', 'High-IV & shiny keepers');
    pushSubTag(`${base}-Xfer`, 'compact', '2× transfer candy queue');
  } else if (spec.kind.startsWith('max')) {
    pushSubTag(`${base}-Build`, 'compact', 'Max Battle build queue');
    pushSubTag(`${base}-Trade`, 'compact', 'Lucky & mirror trades');
  } else if (spec.kind === 'team-go-rocket') {
    pushSubTag(`${base}-TM`, 'compact', 'Remove Frustration queue');
    pushSubTag(`${base}-Keep`, 'compact', 'High-IV shadow keepers');
  } else if (spec.kind === 'go-battle-league') {
    pushSubTag(`${base}-Team`, 'compact', 'Active cup battle roster');
    pushSubTag(`${base}-Keep`, 'compact', 'PvP IV candidates');
  } else if (spec.kind === 'pokestop-showcase') {
    pushSubTag(`${base}-XXL`, 'compact', 'XXL showcase contenders');
    pushSubTag(`${base}-Keep`, 'compact', 'Showcase winners');
  } else {
    pushSubTag(`${base}-Keep`, 'compact', 'Event keepers');
    pushSubTag(`${base}-Trade`, 'compact', 'Event trade queue');
  }

  const leadMon = Array.isArray(ev.featuredPokemon) ? ev.featuredPokemon[0] : null;
  if (leadMon?.name && subTags.length < 4) {
    const monToken = buildShortSpeciesToken(leadMon.name);
    if (monToken) {
      const prefix = preset === 'namespace' ? `EV-${base}` : base;
      pushSubTag(`${prefix}-${monToken}`, 'compact', `Featured ${leadMon.canonicalName || leadMon.name}`);
    }
  }

  return subTags;
}

function buildRecommendedTaxonomyTags(ev, spec, cityCode, mergedTagMap) {
  const recommended = [];
  const addedIds = new Set();

  const addIfEnabled = (tagId, reason) => {
    if (addedIds.has(tagId)) return;
    const def = TAG_DEFINITION_BY_ID[tagId];
    const entry = mergedTagMap[tagId];
    if (!def || !entry || !entry.enabled) return;
    const tagName = (entry.name || def.defaultName || '').trim();
    const hashQuery = getTagHash(tagId, mergedTagMap);
    if (!tagName || !hashQuery) return;

    addedIds.add(tagId);
    recommended.push({
      tagId,
      tagName,
      hashQuery,
      color: def.color,
      reason,
    });
  };

  const et = String(ev.eventType || '').trim().toLowerCase();
  const name = String(ev.name || '');
  const id = String(ev.id || ev.eventID || '');
  const bonusLines = (Array.isArray(ev.bonuses) ? ev.bonuses : [])
    .map((b) => (typeof b === 'string' ? b : b?.text || ''))
    .filter(Boolean);
  const bonusText = bonusLines.join(' ');
  const combinedText = `${name} ${bonusText}`;
  const featured = Array.isArray(ev.featuredPokemon) ? ev.featuredPokemon : [];

  const hasTransferCandyBonus = bonusLines.some((line) =>
    /\btransfer(?:ring)?\b.*\bcandy\b|\bcandy\b.*\btransfer(?:ring)?\b|\b2[x×]\s*transfer\b/i.test(
      line
    )
  );
  const hasEvolveXpBonus = bonusLines.some((line) =>
    /\b(?:evolv(?:e|ing)|evolution)\b.*\bxp\b|\bxp\b.*\b(?:evolv(?:e|ing)|evolution)\b|\b2[x×]\s*evolv/i.test(
      line
    )
  );

  // 1. In-person event & Location BG
  if (ev.isInPerson || Boolean(cityCode)) {
    addIfEnabled('ev_inperson', 'Tag in-person event catches, costumes, and Unowns.');
    addIfEnabled('ev_locbg', 'Preserve scarce city Location Background catches.');
  }

  // 2. Global event & Shiny BG
  const isGlobalFlagship =
    spec.kind === 'go-fest-global' ||
    spec.kind === 'go-tour-global' ||
    spec.kind === 'go-wild-area' ||
    spec.kind === 'community-day-december';
  if (ev.hasBackgroundLikely || isGlobalFlagship) {
    addIfEnabled('ev_global', 'Track global event and Special Background catches.');
    addIfEnabled('ev_shbg', 'Lock Shiny + Background centerpiece grails.');
  }

  // 3. Community Day / Exclusive Move
  if (et === 'community-day' || (Array.isArray(ev.specialMoves) && ev.specialMoves.length > 0)) {
    addIfEnabled('op_evocd', 'Queue pre-evolutions for exclusive event moves.');
  }

  // 4. 2× Transfer Candy / Raid-Max surplus
  if (
    hasTransferCandyBonus ||
    ['raid-day', 'raid-hour', 'raid-battles', 'max-battles', 'max-mondays'].includes(et)
  ) {
    addIfEnabled('op_2xxfer', 'Hold expendable bosses and rare spawns for 2× Transfer Candy.');
  }

  // 5. 2× Evolve XP
  if (hasEvolveXpBonus) {
    addIfEnabled('op_evoxp', 'Batch cheap 12-candy and trade evolutions during 2× Evolve XP.');
  }

  // 6. Rocket / Frustration / Shadow Raid
  if (
    et === 'team-go-rocket' ||
    /\b(rockets?|frustration|shadow\s+raids?)\b/i.test(combinedText) ||
    (Array.isArray(ev.rocketLineups) && ev.rocketLineups.length > 0)
  ) {
    addIfEnabled('op_tmfrust', 'TM Frustration off priority Shadow builds.');
  }

  // 7. Showcase / XXL
  if (et === 'pokestop-showcase' || /\b(showcases?|xxl)\b/i.test(combinedText)) {
    addIfEnabled('op_xxl', 'Hold XXL featured species for PokéStop Showcases.');
  }

  // 8. Mega / Super Mega / Primal
  const hasMegaSignal =
    (/\b(mega|primal)\b/i.test(`${name} ${id}`) &&
      !/\b(meganium|yanmega|mega\s+edition)\b/i.test(`${name} ${id}`)) ||
    featured.some((p) =>
      (Array.isArray(p?.variantTags) ? p.variantTags : []).some((vt) =>
        /\b(mega|primal)\b/i.test(String(vt))
      )
    );
  if (hasMegaSignal) {
    addIfEnabled('pve_megawip', 'Track high-IV Mega/Primal candidates awaiting energy.');
    addIfEnabled('op_mega', 'Rotate active Megas for free cooldown & catch candy boosts.');
  }

  // 9. PvP GL / UL / ML Top 100
  if (ev.metaSummary?.hasPvpGl || (et === 'go-battle-league' && /great\s+league/i.test(name))) {
    addIfEnabled('pvp_gl', 'Featured family ranks in the Great League Top 100.');
  }
  if (ev.metaSummary?.hasPvpUl || (et === 'go-battle-league' && /ultra\s+league/i.test(name))) {
    addIfEnabled('pvp_ul', 'Featured family ranks in the Ultra League Top 100.');
  }
  if (ev.metaSummary?.hasPvpMl || (et === 'go-battle-league' && /master\s+league/i.test(name))) {
    addIfEnabled('pvp_ml', 'Featured family ranks in the Master League Top 100.');
  }

  // 10. PvE Raid Attackers
  if (
    ev.metaSummary?.hasPveTop ||
    ['raid-day', 'raid-hour', 'raid-battles'].includes(et)
  ) {
    addIfEnabled('pve_raid', 'Tag top PvE raid attackers from this event.');
  }

  // 11. Max Battles / D-Max / G-Max
  if (
    ['max-battles', 'max-mondays'].includes(et) ||
    ev.metaSummary?.hasMaxMeta ||
    /\b(dynamax|gigantamax|max\s+battles?|max\s+mondays?|max\s+particles?|power\s+spots?)\b/i.test(
      combinedText
    )
  ) {
    addIfEnabled('max_atk', 'Tag built Dynamax/Gigantamax damage dealers.');
    addIfEnabled('max_tank', 'Tag 0.5s Fast Move Max Battle tanks/chargers.');
    addIfEnabled('max_heal', 'Tag Max Spirit healers for Max Battle lobbies.');
    addIfEnabled('max_wip', 'Queue unbuilt Max Battle candidates for Particle upgrades.');
  }

  // 12. Special / Lucky / Mirror Trades
  if (
    /\b(special\s+trades?|lucky|trades?|trading|mirror)\b/i.test(bonusText) ||
    et === 'community-day' ||
    ['go-fest-global', 'go-fest-inperson', 'go-tour-global', 'go-tour-inperson', 'go-wild-area', 'safari'].includes(
      spec.kind
    )
  ) {
    addIfEnabled('tr_spec', 'Set aside spare shinies, legendaries, and event exclusives for Special Trades.');
    addIfEnabled('tr_mirror', 'Queue featured catches for mirror trades & XL candy rerolls.');
  }

  // 13. Shiny / Costume / Trophy collector
  const hasTrophySignal =
    featured.some(
      (p) =>
        Boolean(p?.canBeShiny) ||
        Boolean(p?.costumeLabel) ||
        (Array.isArray(p?.variantTags) ? p.variantTags : []).some((vt) =>
          /costume/i.test(String(vt))
        )
    ) ||
    ['pokemon-spotlight-hour', 'hatch-day', 'research-day', 'research', 'timed-research', 'event'].includes(
      et
    ) ||
    recommended.length === 0;
  if (hasTrophySignal) {
    addIfEnabled('keep_trophy', 'Keep rare costumes, nundos, and non-combat shiny trophies.');
  }

  return recommended;
}

function buildBudgetAdvice(budgetAction, enabledCoreCount) {
  const remainingSlots = Math.max(0, POGO_MAX_TAG_BUDGET - enabledCoreCount);
  if (budgetAction === 'create') {
    return {
      action: 'create',
      headline: 'Create a dedicated event tag',
      detail: `Major flagships and Community Days justify a dedicated tag (${remainingSlots} of ${POGO_MAX_TAG_BUDGET} Pokémon GO tag slots free after ${enabledCoreCount} PokéSearch tags). Archive catches into permanent EV-* tags later if you approach the 100-tag cap.`,
    };
  }
  return {
    action: 'reuse',
    headline: 'Reuse permanent PokéSearch tags',
    detail: `Pokémon GO caps accounts at ${POGO_MAX_TAG_BUDGET} tags (${remainingSlots} free after ${enabledCoreCount} PokéSearch tags). For recurring weekly hours and rotations, reuse permanent EV-* / OP-* / PVE-* / MAX-* / TR-* tags or ≤12-char nicknames instead of spending a tag slot.`,
  };
}

/**
 * Generates deterministic, linter-verified event tags across all 3 presets,
 * ≤12-char Pokémon nicknames, actionable sub-tags, verified taxonomy recommendations,
 * and 100-tag budget guidance.
 */
export function generateEventTagSuggestions(
  normalizedEvent,
  { preset = 'community', tagMap = null, referenceDate = null } = {}
) {
  const ev = normalizedEvent && typeof normalizedEvent === 'object' ? normalizedEvent : {};
  const activePreset = TAG_PRESET_STYLES.includes(preset) ? preset : 'community';

  const mergedTagMap = mergeTagMap(tagMap);
  const existingEnabledNames = ALL_TAG_DEFINITIONS.filter((def) => mergedTagMap[def.id]?.enabled)
    .map((def) => (mergedTagMap[def.id]?.name || '').trim())
    .filter(Boolean);

  const year = resolveEventYear(ev, referenceDate);
  const yy = String(year % 100).padStart(2, '0');
  const cityCode = extractCityCode(ev);
  const spec = classifyEventSpec(ev, yy, cityCode);
  const color = safeColorKey(spec.color);

  const communitySafe = ensureLintSafeTag(spec.community, {
    style: 'community',
    existingEnabledNames,
    fallbackSeed: `Evt ${yy}`,
  });
  const compactSafe = ensureLintSafeTag(spec.compact, {
    style: 'compact',
    existingEnabledNames,
    fallbackSeed: `Evt-${yy}`,
  });
  const namespaceSafe = ensureLintSafeTag(spec.namespace, {
    style: 'namespace',
    existingEnabledNames,
    fallbackSeed: `EV-Evt${yy}`,
  });

  const presets = {
    community: {
      tag: communitySafe.tag,
      hashQuery: `#${communitySafe.tag.toLowerCase()}`,
      lint: communitySafe.lint,
      color,
    },
    compact: {
      tag: compactSafe.tag,
      hashQuery: `#${compactSafe.tag.toLowerCase()}`,
      lint: compactSafe.lint,
      color,
    },
    namespace: {
      tag: namespaceSafe.tag,
      hashQuery: `#${namespaceSafe.tag.toLowerCase()}`,
      lint: namespaceSafe.lint,
      color,
    },
  };

  const chosen = presets[activePreset];
  const primary = {
    tag: chosen.tag,
    hashQuery: chosen.hashQuery,
    lint: chosen.lint,
    color: chosen.color,
    style: activePreset,
    reason: spec.reason,
  };

  const pokemonNicknames = buildFeaturedNicknames(ev.featuredPokemon, spec.nickPrefix);
  const subTags = buildSubTags(ev, spec, activePreset, primary.tag, existingEnabledNames);
  const recommendedTaxonomyTags = buildRecommendedTaxonomyTags(ev, spec, cityCode, mergedTagMap);
  const budgetAdvice = buildBudgetAdvice(spec.budgetAction, existingEnabledNames.length);

  return {
    primary,
    presets,
    pokemonNicknames,
    subTags,
    recommendedTaxonomyTags,
    budgetAdvice,
  };
}
