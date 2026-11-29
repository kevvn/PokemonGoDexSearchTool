import fs from 'fs';
import path from 'path';
import process from 'node:process';
import { fileURLToPath } from 'url';
import { fetchWithRetry, writeJsonAtomically } from './fetch_data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SCRAPEDUCK_BASE_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data';

export const SCRAPEDUCK_ENDPOINTS = Object.freeze({
  events: `${SCRAPEDUCK_BASE_URL}/events.min.json`,
  raids: `${SCRAPEDUCK_BASE_URL}/raids.min.json`,
  research: `${SCRAPEDUCK_BASE_URL}/research.min.json`,
  eggs: `${SCRAPEDUCK_BASE_URL}/eggs.min.json`,
  rocketLineups: `${SCRAPEDUCK_BASE_URL}/rocketLineups.min.json`,
});

export const LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION = 1;
export const LIVE_EVENTS_SOURCE_LABEL = 'ScrapedDuck / LeekDuck.com';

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

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isAsciiLetter(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagNameChar(code) {
  return (
    isAsciiLetter(code) ||
    (code >= 48 && code <= 57) || // 0-9
    code === 45 || // -
    code === 58 // :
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

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  // Strict calendar date round-trip rejects impossible dates like 2026-02-30, 2026-02-29, 1900-02-29, 2026-04-31
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() + 1 !== month ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  // Strict timezone offset validation when ±HH:MM or ±HHMM is present (max ±14:00)
  if (match[8]) {
    const offsetHour = Number(match[9]);
    const offsetMin = Number(match[10]);
    if (
      offsetHour < 0 ||
      offsetHour > 14 ||
      offsetMin < 0 ||
      offsetMin > 59 ||
      (offsetHour === 14 && offsetMin > 0)
    ) {
      return null;
    }
  }

  return trimmed;
}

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
 * Guaranteed O(N) HTML tag/comment detector for snapshot validation.
 * Precomputes lastIndexOf('>') so pathological unclosed tags never backtrack.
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
 * Guaranteed linear O(N) HTML markup stripper:
 * - Consumes <!-- ... --> (or to EOF if unclosed) emitting ' '
 * - Consumes <script>/<style> blocks through </script\s*>/</style\s*> (or to EOF if unclosed) emitting ' '
 * - Strips opening/closing tags respecting quoted attribute values (e.g. title="1 > 0"), emitting ' ' for <br> and closing block tags
 * - When guardSplicing is true, emits ' ' instead of '' if preceding output ends with '<', '</', '<!', or '<!-' so stripping a tag cannot splice surrounding chars into a new tag or comment
 * - Preserves non-tag math comparisons (e.g. "CP < 1500 & IV > 90%", "0 < x < 5", "<= 12 chars")
 * - Memoizes failed quote-aware scans so even adversarial alternating quotes stay strictly O(N)
 */
function stripHtmlMarkupLinear(input, { guardSplicing = false } = {}) {
  const len = input.length;
  if (len === 0 || !input.includes('<')) return input;

  const lastGt = input.lastIndexOf('>');
  let lastSingleQuote = -2; // lazily computed
  let lastDoubleQuote = -2; // lazily computed
  let lowerInput = null;

  // Mathematically guaranteed O(N) across the entire loop:
  // pos starts <= lastGt, strictly advances, and never skips past lastGt,
  // so every character scanned is immediately consumed by i = closeGt + 1.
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

    // 1. HTML comment: <!-- ... --> (or unclosed to EOF)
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

    // 2. Tag candidate: < followed by optional '/' and ASCII letter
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

    // 3. <script> / <style> block handling (consume through closing tag or EOF)
    if (!isClosing && (tagName === 'script' || tagName === 'style')) {
      const boundaryCode = nameEnd < len ? input.charCodeAt(nameEnd) : -1;
      const isValidBlockBoundary =
        boundaryCode === -1 ||
        isHtmlWhitespace(boundaryCode) ||
        boundaryCode === 47 || // '/'
        boundaryCode === 62; // '>'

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

    // 4. General opening/closing HTML tag (requires closing '>')
    if (lt >= lastGt) {
      // No '>' anywhere after lt — preserve literal '<' in O(1)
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

/**
 * Final guaranteed O(N) safety fallback: inserts a single space after any '<' that still
 * initiates an HTML comment ('<!--') or tag ('<[a-zA-Z]' / '</[a-zA-Z]' before '>'),
 * without modifying math comparisons such as 'CP < 1500 & IV > 90%', '0 < x < 5', or '<= 12 chars'.
 * Mathematically guarantees hasHtmlTag(result) === false in one linear pass.
 */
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
 * (preventing double-unescaping of &amp;lt;script&amp;gt;), then runs bounded post-decode cleanup
 * (with splicing protection and an O(N) residual-tag neutralization fallback) so arbitrary nested
 * or entity-smuggled tags/comments never survive, while preserving legitimate math comparisons
 * like "CP < 1500 & IV > 90%".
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

function sanitizeNamedList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (!isPlainObject(item)) continue;
    const name = stripHtmlSafe(item.name);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name });
  }
  return out;
}

function sanitizeNamedShinyList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const byKey = new Map();
  for (const item of rawList) {
    if (!isPlainObject(item)) continue;
    const name = stripHtmlSafe(item.name);
    if (!name) continue;
    const key = name.toLowerCase();
    const canBeShiny = Boolean(item.canBeShiny);
    const existing = byKey.get(key);
    if (existing) {
      existing.canBeShiny = existing.canBeShiny || canBeShiny;
    } else {
      byKey.set(key, { name, canBeShiny });
    }
  }
  return [...byKey.values()];
}

function sanitizeSpecialResearchList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const stepEntry of rawList) {
    if (!isPlainObject(stepEntry)) continue;
    const name = stripHtmlSafe(stepEntry.name);
    const step = Number.isInteger(stepEntry.step) ? stepEntry.step : null;
    const tasks = [];
    if (Array.isArray(stepEntry.tasks)) {
      for (const task of stepEntry.tasks) {
        if (!isPlainObject(task)) continue;
        const text = stripHtmlSafe(task.text);
        if (!text) continue;
        const rewardText = isPlainObject(task.reward) ? stripHtmlSafe(task.reward.text) : '';
        tasks.push({ text, reward: { text: rewardText } });
      }
    }
    const rewards = [];
    if (Array.isArray(stepEntry.rewards)) {
      for (const reward of stepEntry.rewards) {
        if (!isPlainObject(reward)) continue;
        const text = stripHtmlSafe(reward.text);
        if (!text) continue;
        rewards.push({ text });
      }
    }
    if (name || tasks.length > 0 || rewards.length > 0) {
      out.push({ name, step, tasks, rewards });
    }
  }
  return out;
}

function hasClassToken(attrText, token) {
  if (!attrText) return false;
  const classRe = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
  const match = classRe.exec(attrText);
  if (!match) return false;
  const rawClasses = (match[1] ?? match[2] ?? match[3] ?? '').toLowerCase();
  return rawClasses.split(/\s+/).includes(token.toLowerCase());
}

function hasIdToken(attrText, targetId) {
  if (!attrText) return false;
  const idRe = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
  const match = idRe.exec(attrText);
  if (!match) return false;
  const value = (match[1] ?? match[2] ?? match[3] ?? '').trim().toLowerCase();
  return value === targetId.toLowerCase();
}

/**
 * Guaranteed linear O(N) extractor for Pokémon listed in a LeekDuck event page's
 * `<h2 id="spawns" class="event-section-header spawns">` section.
 * Captures all `<li class="pkmn-list-item">` entries across wild/rare/timed spawn lists
 * up to the next major `event-section-header` (e.g. Raids, Eggs, Research), returning
 * deduplicated `{ name, canBeShiny }` entries with zero HTML tags or image URLs.
 */
export function extractSpawnsFromEventHtml(html) {
  if (typeof html !== 'string' || html.length === 0) return [];
  const lower = html.toLowerCase();

  // 1. Locate `<h2 ... id="spawns" ...> ... </h2>`
  let searchPos = 0;
  let sectionStart = -1;
  while (searchPos < lower.length) {
    const h2Start = lower.indexOf('<h2', searchPos);
    if (h2Start === -1) break;
    const h2OpenEnd = lower.indexOf('>', h2Start + 3);
    if (h2OpenEnd === -1) break;
    const attrs = html.slice(h2Start + 3, h2OpenEnd);
    if (hasIdToken(attrs, 'spawns')) {
      const h2Close = lower.indexOf('</h2>', h2OpenEnd + 1);
      sectionStart = h2Close === -1 ? h2OpenEnd + 1 : h2Close + 5;
      break;
    }
    searchPos = h2OpenEnd + 1;
  }

  if (sectionStart === -1) return [];

  // 2. Locate end of #spawns section (next major `<h2 ... class="...event-section-header...">` or `</article>`)
  let sectionEnd = html.length;
  let scanPos = sectionStart;
  while (scanPos < lower.length) {
    const nextH2 = lower.indexOf('<h2', scanPos);
    if (nextH2 === -1) break;
    const nextH2End = lower.indexOf('>', nextH2 + 3);
    if (nextH2End === -1) break;
    const attrs = html.slice(nextH2 + 3, nextH2End);
    if (hasClassToken(attrs, 'event-section-header')) {
      sectionEnd = nextH2;
      break;
    }
    scanPos = nextH2End + 1;
  }

  const articleEnd = lower.indexOf('</article>', sectionStart);
  if (articleEnd !== -1 && articleEnd < sectionEnd) {
    sectionEnd = articleEnd;
  }

  const sectionHtml = html.slice(sectionStart, sectionEnd);
  const sectionLower = lower.slice(sectionStart, sectionEnd);

  // 3. Extract each `<li ... class="...pkmn-list-item...">...</li>` in O(N)
  const rawSpawns = [];
  let liPos = 0;
  while (liPos < sectionLower.length) {
    const liStart = sectionLower.indexOf('<li', liPos);
    if (liStart === -1) break;
    const liOpenEnd = sectionLower.indexOf('>', liStart + 3);
    if (liOpenEnd === -1) break;
    const liAttrs = sectionHtml.slice(liStart + 3, liOpenEnd);
    const liClose = sectionLower.indexOf('</li>', liOpenEnd + 1);
    const itemEnd = liClose === -1 ? sectionLower.length : liClose;
    liPos = liClose === -1 ? sectionLower.length : liClose + 5;

    if (!hasClassToken(liAttrs, 'pkmn-list-item')) continue;

    const itemHtml = sectionHtml.slice(liOpenEnd + 1, itemEnd);
    const itemLower = sectionLower.slice(liOpenEnd + 1, itemEnd);

    // Find `<div ... class="...pkmn-name...">...</div>`
    let divPos = 0;
    let rawName = '';
    while (divPos < itemLower.length) {
      const divStart = itemLower.indexOf('<div', divPos);
      if (divStart === -1) break;
      const divOpenEnd = itemLower.indexOf('>', divStart + 4);
      if (divOpenEnd === -1) break;
      const divAttrs = itemHtml.slice(divStart + 4, divOpenEnd);
      if (hasClassToken(divAttrs, 'pkmn-name')) {
        const divClose = itemLower.indexOf('</div>', divOpenEnd + 1);
        rawName = itemHtml.slice(divOpenEnd + 1, divClose === -1 ? itemHtml.length : divClose);
        break;
      }
      divPos = divOpenEnd + 1;
    }

    const name = stripHtmlSafe(rawName);
    if (!name) continue;

    const canBeShiny =
      itemLower.includes('pokemon-cutout-shiny') ||
      itemLower.includes('shiny-icon') ||
      itemLower.includes('can be shiny');

    rawSpawns.push({ name, canBeShiny });
  }

  return sanitizeNamedShinyList(rawSpawns);
}

function sanitizeExtraData(rawExtra) {
  if (!isPlainObject(rawExtra)) return {};
  const extra = {};

  if (isPlainObject(rawExtra.generic) || Array.isArray(rawExtra.spawns)) {
    const rawGenericSpawns = Array.isArray(rawExtra.generic?.spawns)
      ? rawExtra.generic.spawns
      : Array.isArray(rawExtra.spawns)
        ? rawExtra.spawns
        : [];
    const spawns = sanitizeNamedShinyList(rawGenericSpawns);
    extra.generic = {
      hasSpawns: Boolean(rawExtra.generic?.hasSpawns) || spawns.length > 0,
      hasFieldResearchTasks: Boolean(rawExtra.generic?.hasFieldResearchTasks),
      ...(spawns.length > 0 ? { spawns } : {}),
    };
  }

  if (isPlainObject(rawExtra.communityday)) {
    const cd = rawExtra.communityday;
    const bonuses = [];
    if (Array.isArray(cd.bonuses)) {
      for (const b of cd.bonuses) {
        const text = isPlainObject(b) ? stripHtmlSafe(b.text) : stripHtmlSafe(b);
        if (text) bonuses.push({ text });
      }
    }
    const bonusDisclaimers = [];
    if (Array.isArray(cd.bonusDisclaimers)) {
      for (const d of cd.bonusDisclaimers) {
        const text = stripHtmlSafe(d);
        if (text) bonusDisclaimers.push(text);
      }
    }
    extra.communityday = {
      spawns: sanitizeNamedList(cd.spawns),
      bonuses,
      bonusDisclaimers,
      shinies: sanitizeNamedList(cd.shinies),
      specialresearch: sanitizeSpecialResearchList(cd.specialresearch),
    };
  }

  if (isPlainObject(rawExtra.spotlight)) {
    const sp = rawExtra.spotlight;
    extra.spotlight = {
      name: stripHtmlSafe(sp.name),
      canBeShiny: Boolean(sp.canBeShiny),
      bonus: stripHtmlSafe(sp.bonus),
      list: sanitizeNamedShinyList(sp.list),
    };
  }

  if (isPlainObject(rawExtra.raidbattles)) {
    const rb = rawExtra.raidbattles;
    extra.raidbattles = {
      bosses: sanitizeNamedShinyList(rb.bosses),
      shinies: sanitizeNamedList(rb.shinies),
    };
  }

  if (isPlainObject(rawExtra.breakthrough)) {
    const bt = rawExtra.breakthrough;
    extra.breakthrough = {
      name: stripHtmlSafe(bt.name),
      canBeShiny: Boolean(bt.canBeShiny),
      list: sanitizeNamedShinyList(bt.list),
    };
  }

  if (Array.isArray(rawExtra.promocodes)) {
    const seenCodes = new Set();
    const promocodes = [];
    for (const rawCode of rawExtra.promocodes) {
      const code = stripHtmlSafe(rawCode);
      if (!code || seenCodes.has(code)) continue;
      seenCodes.add(code);
      promocodes.push(code);
    }
    if (promocodes.length > 0) {
      extra.promocodes = promocodes;
    }
  }

  return extra;
}

export function sanitizeEventRecord(rawEvent) {
  if (!isPlainObject(rawEvent)) return null;
  const eventID = stripHtmlSafe(rawEvent.eventID);
  const name = stripHtmlSafe(rawEvent.name);
  if (!eventID || !name) return null;

  const eventType = stripHtmlSafe(rawEvent.eventType).toLowerCase() || 'event';
  const heading = stripHtmlSafe(rawEvent.heading) || 'Event';
  const link = sanitizeEventLink(rawEvent.link);

  return {
    eventID,
    name,
    eventType,
    heading,
    link,
    start: sanitizeIsoTimestamp(rawEvent.start),
    end: sanitizeIsoTimestamp(rawEvent.end),
    extraData: sanitizeExtraData(rawEvent.extraData),
  };
}

function mergeRewardList(targetMap, rawRewards) {
  if (!Array.isArray(rawRewards)) return;
  for (const rw of rawRewards) {
    if (!isPlainObject(rw)) continue;
    const name = stripHtmlSafe(rw.name);
    if (!name) continue;
    const key = name.toLowerCase();
    const canBeShiny = Boolean(rw.canBeShiny);
    const min = positiveIntOrNull(rw.combatPower?.min);
    const max = positiveIntOrNull(rw.combatPower?.max);

    const existing = targetMap.get(key);
    if (existing) {
      existing.canBeShiny = existing.canBeShiny || canBeShiny;
      if (existing.combatPower.min === null && min !== null) {
        existing.combatPower.min = min;
      }
      if (existing.combatPower.max === null && max !== null) {
        existing.combatPower.max = max;
      }
    } else {
      targetMap.set(key, {
        name,
        canBeShiny,
        combatPower: { min, max },
      });
    }
  }
}

export function sanitizeResearchEntries(rawList) {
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
    mergeRewardList(record.rewardsByName, entry.rewards);
  }

  return [...taskMap.values()].map(({ text, type, rewardsByName }) => ({
    text,
    type,
    rewards: [...rewardsByName.values()],
  }));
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

export function sanitizeRaidEntries(rawList) {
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

export function sanitizeEggEntries(rawList) {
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

function sanitizeRocketSlot(rawSlot) {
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

export function sanitizeRocketLineups(rawList) {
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
      firstPokemon: sanitizeRocketSlot(entry.firstPokemon),
      secondPokemon: sanitizeRocketSlot(entry.secondPokemon),
      thirdPokemon: sanitizeRocketSlot(entry.thirdPokemon),
    });
  }

  return out;
}

export function buildLiveEventsSnapshot(rawFeeds, options = {}) {
  if (!rawFeeds || !Array.isArray(rawFeeds.events)) {
    throw new Error('ScrapedDuck events payload is not an array');
  }

  const {
    generatedAt = new Date().toISOString(),
    source = LIVE_EVENTS_SOURCE_LABEL,
  } = options;

  const seenEventIds = new Set();
  const events = [];
  for (const rawEvent of rawFeeds.events) {
    const sanitized = sanitizeEventRecord(rawEvent);
    if (!sanitized || seenEventIds.has(sanitized.eventID)) continue;
    seenEventIds.add(sanitized.eventID);
    events.push(sanitized);
  }

  return {
    schemaVersion: LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION,
    generatedAt,
    source,
    events,
    raids: sanitizeRaidEntries(rawFeeds.raids),
    research: sanitizeResearchEntries(rawFeeds.research),
    eggs: sanitizeEggEntries(rawFeeds.eggs),
    rocketLineups: sanitizeRocketLineups(rawFeeds.rocketLineups),
  };
}

function scanForImageLeaks(value, pathLabel, errors) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      scanForImageLeaks(value[i], `${pathLabel}[${i}]`, errors);
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (k.toLowerCase() === 'image') {
        errors.push(`Forbidden "image" field leaked at ${pathLabel}.${k}`);
      } else {
        scanForImageLeaks(v, `${pathLabel}.${k}`, errors);
      }
    }
    return;
  }
  if (typeof value === 'string' && /cdn\.leekduck\.com/i.test(value)) {
    errors.push(`Forbidden cdn.leekduck.com URL leaked at ${pathLabel}`);
  }
}

function scanForHtmlTags(value, pathLabel, errors) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      scanForHtmlTags(value[i], `${pathLabel}[${i}]`, errors);
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      scanForHtmlTags(v, `${pathLabel}.${k}`, errors);
    }
    return;
  }
  if (typeof value === 'string' && hasHtmlTag(value)) {
    errors.push(`Residual raw HTML tag found in ${pathLabel}: ${value.slice(0, 80)}`);
  }
}

export function validateLiveEventsSnapshot(snapshot) {
  const errors = [];

  if (!isPlainObject(snapshot)) {
    return { valid: false, errors: ['Snapshot must be a plain object'] };
  }

  if (snapshot.schemaVersion !== LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION) {
    errors.push(`Expected schemaVersion=${LIVE_EVENTS_SNAPSHOT_SCHEMA_VERSION}, got ${snapshot.schemaVersion}`);
  }

  if (
    typeof snapshot.generatedAt !== 'string' ||
    sanitizeIsoTimestamp(snapshot.generatedAt) !== snapshot.generatedAt
  ) {
    errors.push(`Invalid generatedAt ISO timestamp: ${snapshot.generatedAt}`);
  }

  if (
    typeof snapshot.source !== 'string' ||
    !/scrapedduck/i.test(snapshot.source) ||
    !/leekduck\.com/i.test(snapshot.source)
  ) {
    errors.push(`Invalid source attribution (must credit ScrapedDuck and LeekDuck.com): ${snapshot.source}`);
  }

  for (const field of ['events', 'raids', 'research', 'eggs', 'rocketLineups']) {
    if (!Array.isArray(snapshot[field])) {
      errors.push(`Missing or non-array "${field}" collection`);
    }
  }

  if (Array.isArray(snapshot.events)) {
    if (snapshot.events.length === 0) {
      errors.push('events array must be non-empty');
    }
    const seenIds = new Set();
    for (let i = 0; i < snapshot.events.length; i++) {
      const ev = snapshot.events[i];
      if (!isPlainObject(ev) || !ev.eventID || !ev.name) {
        errors.push(`Malformed event at events[${i}] (missing eventID or name)`);
        continue;
      }
      if (seenIds.has(ev.eventID)) {
        errors.push(`Duplicate eventID "${ev.eventID}" at events[${i}]`);
      }
      seenIds.add(ev.eventID);

      if (ev.start !== null && ev.start !== undefined) {
        if (typeof ev.start !== 'string' || sanitizeIsoTimestamp(ev.start) !== ev.start) {
          errors.push(`Invalid start timestamp at events[${i}].start: ${String(ev.start)}`);
        }
      }
      if (ev.end !== null && ev.end !== undefined) {
        if (typeof ev.end !== 'string' || sanitizeIsoTimestamp(ev.end) !== ev.end) {
          errors.push(`Invalid end timestamp at events[${i}].end: ${String(ev.end)}`);
        }
      }
      if (ev.link !== undefined && ev.link !== '' && sanitizeEventLink(ev.link) !== ev.link) {
        errors.push(`Invalid link at events[${i}].link: ${String(ev.link).slice(0, 80)}`);
      }
    }
    scanForHtmlTags(snapshot.events, 'events', errors);
  }

  if (Array.isArray(snapshot.raids)) {
    scanForHtmlTags(snapshot.raids, 'raids', errors);
  }

  if (Array.isArray(snapshot.research)) {
    for (let i = 0; i < snapshot.research.length; i++) {
      const task = snapshot.research[i];
      if (!isPlainObject(task) || !task.text) {
        errors.push(`Malformed research entry at research[${i}]`);
        continue;
      }
      if (Array.isArray(task.rewards)) {
        const seenRewards = new Set();
        for (let r = 0; r < task.rewards.length; r++) {
          const rw = task.rewards[r];
          const rewardName = rw?.name;
          if (!rewardName) {
            errors.push(`Malformed reward at research[${i}].rewards[${r}]`);
            continue;
          }
          const key = rewardName.toLowerCase();
          if (seenRewards.has(key)) {
            errors.push(`Duplicate reward "${rewardName}" in research[${i}] ("${task.text}")`);
          }
          seenRewards.add(key);
        }
      }
    }
    scanForHtmlTags(snapshot.research, 'research', errors);
  }

  if (Array.isArray(snapshot.eggs)) {
    scanForHtmlTags(snapshot.eggs, 'eggs', errors);
  }

  if (Array.isArray(snapshot.rocketLineups)) {
    scanForHtmlTags(snapshot.rocketLineups, 'rocketLineups', errors);
  }

  scanForImageLeaks(snapshot, 'snapshot', errors);

  return { valid: errors.length === 0, errors };
}

export async function fetchLiveEventsFeeds(options = {}) {
  const {
    fetchImpl = fetch,
    retries = 3,
    baseDelayMs = 500,
    timeoutMs = 15000,
    endpoints = SCRAPEDUCK_ENDPOINTS,
  } = options;

  const fetchJson = async (url) => {
    const response = await fetchWithRetry(url, {
      fetchImpl,
      retries,
      baseDelayMs,
      timeoutMs,
    });
    return response.json();
  };

  const warnings = [];
  const fetchOptionalFeed = async (label, url) => {
    try {
      const data = await fetchJson(url);
      if (!Array.isArray(data)) {
        warnings.push(`Companion feed "${label}" returned non-array JSON; degraded to []`);
        return [];
      }
      return data;
    } catch (err) {
      warnings.push(`Companion feed "${label}" failed (${err.message}); degraded to []`);
      return [];
    }
  };

  const [eventsData, raids, research, eggs, rocketLineups] = await Promise.all([
    fetchJson(endpoints.events),
    fetchOptionalFeed('raids', endpoints.raids),
    fetchOptionalFeed('research', endpoints.research),
    fetchOptionalFeed('eggs', endpoints.eggs),
    fetchOptionalFeed('rocketLineups', endpoints.rocketLineups),
  ]);

  if (!Array.isArray(eventsData)) {
    throw new Error('ScrapedDuck events.min.json response is not an array');
  }

  return {
    events: eventsData,
    raids,
    research,
    eggs,
    rocketLineups,
    warnings,
  };
}

function isAllowedLeekDuckEventUrl(rawLink) {
  const safe = sanitizeEventLink(rawLink);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'leekduck.com' && host !== 'www.leekduck.com') return null;
    return safe;
  } catch {
    return null;
  }
}

/**
 * Best-effort build-time enrichment: fetches LeekDuck event pages for events flagged with
 * `extraData.generic.hasSpawns === true` (excluding Spotlight Hours and Community Days that
 * already carry structured spawn arrays) and attaches sanitized `extraData.generic.spawns`.
 * Non-fatal: any individual page error degrades gracefully with a warning.
 */
export async function enrichEventsWithLeekDuckSpawns(rawEvents, options = {}) {
  if (!Array.isArray(rawEvents)) {
    return { events: [], enrichedCount: 0, warnings: [] };
  }

  const {
    fetchImpl = fetch,
    retries = 2,
    baseDelayMs = 300,
    timeoutMs = 15000,
    concurrency = 4,
  } = options;

  const warnings = [];
  let enrichedCount = 0;
  const output = [...rawEvents];

  const candidateIndices = [];
  for (let i = 0; i < output.length; i++) {
    const ev = output[i];
    if (!isPlainObject(ev)) continue;
    const extra = isPlainObject(ev.extraData) ? ev.extraData : null;
    if (!extra?.generic?.hasSpawns) continue;
    if (Array.isArray(extra.generic.spawns) && extra.generic.spawns.length > 0) continue;
    if (Array.isArray(extra.communityday?.spawns) && extra.communityday.spawns.length > 0) continue;
    if (String(ev.eventType || '').trim().toLowerCase() === 'pokemon-spotlight-hour') continue;
    const safeUrl = isAllowedLeekDuckEventUrl(ev.link);
    if (!safeUrl) continue;
    candidateIndices.push({ index: i, url: safeUrl, eventID: ev.eventID || `event-${i}` });
  }

  const batchSize = Math.max(1, Math.min(Number(concurrency) || 4, 8));
  for (let start = 0; start < candidateIndices.length; start += batchSize) {
    const batch = candidateIndices.slice(start, start + batchSize);
    await Promise.all(
      batch.map(async ({ index, url, eventID }) => {
        try {
          const response = await fetchWithRetry(url, {
            fetchImpl,
            retries,
            baseDelayMs,
            timeoutMs,
          });
          if (!response || typeof response.text !== 'function') {
            return;
          }
          const html = await response.text();
          const spawns = extractSpawnsFromEventHtml(html);
          if (spawns.length === 0) return;

          const orig = output[index];
          const origExtra = isPlainObject(orig.extraData) ? orig.extraData : {};
          const origGeneric = isPlainObject(origExtra.generic) ? origExtra.generic : {};
          output[index] = {
            ...orig,
            extraData: {
              ...origExtra,
              generic: {
                ...origGeneric,
                hasSpawns: true,
                spawns,
              },
            },
          };
          enrichedCount += 1;
        } catch (err) {
          warnings.push(`Spawn enrichment skipped for "${eventID}" (${err.message})`);
        }
      })
    );
  }

  return { events: output, enrichedCount, warnings };
}

export async function runFetchEvents(options = {}) {
  const {
    outputPath = path.join(__dirname, '../src/data/live_events_snapshot.json'),
    fetchImpl = fetch,
    retries = 3,
    baseDelayMs = 500,
    timeoutMs = 15000,
    endpoints = SCRAPEDUCK_ENDPOINTS,
    generatedAt = new Date().toISOString(),
    source = LIVE_EVENTS_SOURCE_LABEL,
    enrichSpawns = true,
  } = options;

  console.log(`Fetching ScrapedDuck live event feeds from ${SCRAPEDUCK_BASE_URL}...`);
  const feeds = await fetchLiveEventsFeeds({
    fetchImpl,
    retries,
    baseDelayMs,
    timeoutMs,
    endpoints,
  });

  for (const warning of feeds.warnings) {
    console.warn(`Warning: ${warning}`);
  }

  let events = feeds.events;
  let enrichedSpawnsCount = 0;
  if (enrichSpawns) {
    const enriched = await enrichEventsWithLeekDuckSpawns(events, {
      fetchImpl,
      retries: Math.min(retries, 2),
      baseDelayMs,
      timeoutMs,
    });
    events = enriched.events;
    enrichedSpawnsCount = enriched.enrichedCount;
    for (const warning of enriched.warnings) {
      console.warn(`Warning: ${warning}`);
    }
  }

  const snapshot = buildLiveEventsSnapshot({ ...feeds, events }, { generatedAt, source });
  writeJsonAtomically(outputPath, snapshot, validateLiveEventsSnapshot);

  const bytes = fs.statSync(outputPath).size;
  console.log(
    `Saved live events snapshot to ${outputPath} (${(bytes / 1024).toFixed(1)} KB; ` +
      `events=${snapshot.events.length}, enrichedSpawns=${enrichedSpawnsCount}, ` +
      `raids=${snapshot.raids.length}, research=${snapshot.research.length}, ` +
      `eggs=${snapshot.eggs.length}, rocketLineups=${snapshot.rocketLineups.length})`
  );

  return snapshot;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runFetchEvents().catch((err) => {
    console.error('Fatal error updating live_events_snapshot.json (existing file preserved):', err);
    process.exit(1);
  });
}
