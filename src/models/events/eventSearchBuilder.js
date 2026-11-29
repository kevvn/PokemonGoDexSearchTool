/**
 * Pure Context-Aware, Transfer-Safe Upcoming Event Search String Builder.
 *
 * Enforces every Pokémon GO search-string safety invariant (`AGENTS.md §5`):
 * - Every emitted query passes `validateSearchString(q, { isTrashContext })` with
 *   `valid: true`, `errors: []`, `warnings: []`, `0 < q.length < 4000`.
 * - Wild-spawn-only `safe-cleanup` routes strictly through `buildSafeTrashQuery(...)`
 *   with `rareSpecies: false` ONLY for verified standard wild-spawn families; boss/egg/research
 *   events omit `isTrash: true` and emit non-destructive `boss-2x-xfer-prep` (`isTrash: false`).
 * - `exclusive-move-evolve` omits `!@special` (protects Shadow Frustration & Purified Return).
 * - `mega-type-boost` omits `!mega...` (never hides non-Mega species).
 * - `event-tag-lookup` never emits `+#tag`.
 * - Empty species sets cleanly omit species-scoped queries (zero `1-9` fallbacks).
 * - `tagSuggestion` is ALWAYS a bare display name (never `#`-prefixed) for `SearchRecipeCard`.
 */
import {
  TYPES,
  PVP_IV_EXCLUDE_CLAUSE,
  NUNDO_EXCLUDE_CLAUSE,
  compressIds,
  joinClauses,
  joinOr,
  validateSearchString,
} from '../searchEngine';
import { buildSafeTrashQuery } from '../triageFunnelModel';
import {
  getFamilyIdsByDexId,
  canSpeciesEvolve,
  getPokedexEntryById,
} from '../familyModel';
import {
  mergeTagMap,
  lintTagName,
} from '../tags/tagLinter';
import {
  calculateAgeSearchString,
  getTodayPlainDateString,
  isValidIsoDateString,
} from './eventAgeUtils';
import {
  CANDY_12_FODDER_IDS,
  GLOBAL_REGIONAL_ROTOM_UNOWN_IDS,
  TRADE_ELIGIBILITY_GUARDS,
} from '../../data/speciesConstants';

export const EVENT_SEARCH_CATEGORIES = Object.freeze([
  'featured',
  'grails',
  'iv',
  'evolve',
  'mega',
  'bonus',
  'tag',
  'cleanup',
]);

const VALID_TYPE_SET = new Set(TYPES);
const REGIONAL_ROTOM_UNOWN_SET = new Set(GLOBAL_REGIONAL_ROTOM_UNOWN_IDS);

const BOSS_ONLY_EVENT_TYPES = new Set([
  'raid-battles',
  'raid-day',
  'raid-hour',
  'max-battles',
  'max-mondays',
  'team-go-rocket',
  'hatch-day',
  'research-day',
  'research',
  'timed-research',
  'research-breakthrough',
]);

const BOSS_VARIANT_TAG_SET = new Set([
  'shadow',
  'dynamax',
  'gigantamax',
  'mega',
  'super mega',
  'super-mega',
  'primal',
]);

const VALID_ACCENTS = new Set(['teal', 'amber', 'purple', 'indigo', 'emerald', 'rose']);

const TRANSFER_CANDY_RE =
  /\btransfer(?:ring)?\b.*\bcandy\b|\bcandy\b.*\btransfer(?:ring)?\b|\b2[x×]\s*transfer\b/i;
const EVOLVE_XP_RE =
  /\b(?:evolv(?:e|ing)|evolution)\b.*\bxp\b|\bxp\b.*\b(?:evolv(?:e|ing)|evolution)\b|\b2[x×]\s*evolv/i;
const ROCKET_RE = /\b(frustration|team go rocket|rocket takeover)\b/i;
const SHOWCASE_RE = /\b(pok[eé]stop\s+showcases?|showcases?|xxl)\b/i;
const TRADE_BONUS_RE =
  /\b(special\s+trades?|lucky\s+trades?|lucky\s+friends?|mirror\s+trades?|trades?\s+made|trading)\b/i;

const MS_PER_DAY = 86400000;

function computePreviewAgeToken(ev) {
  if (isValidIsoDateString(ev.startDateKey) && isValidIsoDateString(ev.endDateKey)) {
    if (ev.startDateKey === ev.endDateKey) return 'age0';
    const [sy, sm, sd] = ev.startDateKey.split('-').map(Number);
    const [ey, em, ed] = ev.endDateKey.split('-').map(Number);
    const spanDays = Math.round(
      (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / MS_PER_DAY
    );
    if (spanDays <= 0) return 'age0';
    return `age0-${Math.min(spanDays, 14)}`;
  }
  if (Number.isFinite(ev.durationDays)) {
    const clamped = Math.min(Math.floor(ev.durationDays), 14);
    return clamped <= 0 ? 'age0' : `age0-${clamped}`;
  }
  return 'age0';
}

/**
 * Resolves lifecycle status and event-window `age` scoping without leaking `age0`
 * onto box-wide pre-event prep queries.
 */
export function resolveEventAgeContext(
  normalizedEvent,
  { referenceDate = null, bufferMode = 'evening-safe' } = {}
) {
  const ev = normalizedEvent && typeof normalizedEvent === 'object' ? normalizedEvent : {};
  const effectiveRef = isValidIsoDateString(referenceDate)
    ? referenceDate
    : getTodayPlainDateString();

  let status =
    ev.status === 'active' || ev.status === 'upcoming' || ev.status === 'unscheduled'
      ? ev.status
      : null;

  if (!status) {
    if (!isValidIsoDateString(ev.startDateKey) || !isValidIsoDateString(ev.endDateKey)) {
      status = 'unscheduled';
    } else if (effectiveRef < ev.startDateKey) {
      status = 'upcoming';
    } else {
      status = 'active';
    }
  }

  if (status === 'unscheduled') {
    return {
      status: 'unscheduled',
      ageScope: '',
      isPreview: false,
      subtitlePrefix: '',
    };
  }

  if (status === 'active' && isValidIsoDateString(ev.startDateKey)) {
    const endKey = isValidIsoDateString(ev.endDateKey) ? ev.endDateKey : ev.startDateKey;
    const calc = calculateAgeSearchString(ev.startDateKey, endKey, effectiveRef, { bufferMode });
    if (!calc.isUpcoming) {
      return {
        status: 'active',
        ageScope: calc.ageToken,
        isPreview: false,
        subtitlePrefix: '',
      };
    }
  }

  return {
    status: 'upcoming',
    ageScope: computePreviewAgeToken(ev),
    isPreview: true,
    subtitlePrefix: 'During/after event — ',
  };
}

/**
 * Extracts deduplicated, sorted lowercase valid PoGO types for Mega boost matching.
 */
export function extractEventFeaturedTypes(normalizedEvent) {
  if (!normalizedEvent || typeof normalizedEvent !== 'object') return [];

  const collected = new Set();
  const addTypes = (list) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      const token = String(raw || '').trim().toLowerCase();
      if (VALID_TYPE_SET.has(token)) {
        collected.add(token);
      }
    }
  };

  addTypes(normalizedEvent.featuredTypes);

  if (collected.size === 0 && Array.isArray(normalizedEvent.featuredPokemon)) {
    for (const mon of normalizedEvent.featuredPokemon) {
      addTypes(mon?.types);
    }
  }

  if (collected.size === 0) {
    const fallbackIds = [
      ...(Array.isArray(normalizedEvent.dexIds) ? normalizedEvent.dexIds : []),
      ...(Array.isArray(normalizedEvent.familyIds) ? normalizedEvent.familyIds : []),
    ];
    for (const id of fallbackIds) {
      const entry = getPokedexEntryById(id);
      addTypes(entry?.types);
    }
  }

  return [...collected].sort();
}

/**
 * Extracts verified wild-spawn standard species family IDs eligible for `safe-cleanup`.
 * Excludes boss-only events, eggs/research/raids/max/breakthrough buckets,
 * legendary/mythical/ultrabeast classes, boss variant tags, and non-global-CD regionals.
 */
export function extractStandardWildFamilyIds(normalizedEvent) {
  if (!normalizedEvent || typeof normalizedEvent !== 'object') return [];

  const eventType = String(normalizedEvent.eventType || '').trim().toLowerCase();
  if (BOSS_ONLY_EVENT_TYPES.has(eventType)) return [];
  if (/\bhatch\s+day\b/i.test(String(normalizedEvent.name || ''))) return [];

  const isGlobalCommunityDay = eventType === 'community-day' && !normalizedEvent.isInPerson;
  const allowTitleBucket =
    eventType === 'community-day' || eventType === 'pokemon-spotlight-hour';

  const idSet = new Set();

  for (const mon of Array.isArray(normalizedEvent.featuredPokemon)
    ? normalizedEvent.featuredPokemon
    : []) {
    if (!mon || typeof mon !== 'object') continue;

    const bucket = String(mon.sourceBucket || '').toLowerCase();
    const isWildBucket =
      bucket === 'spawns' ||
      bucket === 'spotlight' ||
      (bucket === 'title' && allowTitleBucket);
    if (!isWildBucket) continue;

    const pokemonClass =
      mon.pokemonClass || getPokedexEntryById(mon.dexId)?.pokemonClass || 'standard';
    if (pokemonClass !== 'standard') continue;

    const hasBossVariant = (Array.isArray(mon.variantTags) ? mon.variantTags : []).some((tag) =>
      BOSS_VARIANT_TAG_SET.has(String(tag || '').trim().toLowerCase())
    );
    if (hasBossVariant) continue;

    const famIds =
      Array.isArray(mon.familyIds) && mon.familyIds.length > 0
        ? mon.familyIds
        : getFamilyIdsByDexId(mon.dexId);

    for (const rawId of famIds) {
      const id = Number(rawId);
      if (!Number.isInteger(id) || id <= 0) continue;
      if (REGIONAL_ROTOM_UNOWN_SET.has(id) && !isGlobalCommunityDay) continue;
      idSet.add(id);
    }
  }

  return [...idSet].sort((a, b) => a - b);
}

function extractAllFamilyIds(normalizedEvent) {
  const idSet = new Set();
  const addId = (rawId) => {
    const id = Number(rawId);
    if (Number.isInteger(id) && id > 0) idSet.add(id);
  };

  if (Array.isArray(normalizedEvent.familyIds)) {
    for (const id of normalizedEvent.familyIds) addId(id);
  }
  if (Array.isArray(normalizedEvent.featuredPokemon)) {
    for (const mon of normalizedEvent.featuredPokemon) {
      if (Array.isArray(mon?.familyIds) && mon.familyIds.length > 0) {
        for (const id of mon.familyIds) addId(id);
      } else if (Number.isInteger(mon?.dexId) && mon.dexId > 0) {
        for (const id of getFamilyIdsByDexId(mon.dexId)) addId(id);
      }
    }
  }
  if (idSet.size === 0 && Array.isArray(normalizedEvent.dexIds)) {
    for (const dexId of normalizedEvent.dexIds) {
      for (const id of getFamilyIdsByDexId(dexId)) addId(id);
    }
  }

  return [...idSet].sort((a, b) => a - b);
}

function extractEvolvablePreEvoIds(normalizedEvent, familyIds) {
  const preEvoSet = new Set();

  if (Array.isArray(normalizedEvent.preEvoIds)) {
    for (const rawId of normalizedEvent.preEvoIds) {
      const id = Number(rawId);
      if (Number.isInteger(id) && id > 0 && canSpeciesEvolve(id)) {
        preEvoSet.add(id);
      }
    }
  }

  if (preEvoSet.size === 0) {
    for (const id of familyIds) {
      if (canSpeciesEvolve(id)) preEvoSet.add(id);
    }
  }

  if (Array.isArray(normalizedEvent.specialMoves)) {
    for (const sm of normalizedEvent.specialMoves) {
      if (!Number.isInteger(sm?.dexId) || sm.dexId <= 0) continue;
      for (const fid of getFamilyIdsByDexId(sm.dexId)) {
        if (canSpeciesEvolve(fid)) preEvoSet.add(fid);
      }
    }
  }

  return [...preEvoSet].sort((a, b) => a - b);
}

function hasControlChar(str) {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function sanitizePrimaryTagInput(primaryTag) {
  const raw =
    typeof primaryTag === 'string'
      ? primaryTag
      : primaryTag && typeof primaryTag === 'object' && typeof primaryTag.tag === 'string'
        ? primaryTag.tag
        : '';

  if (hasControlChar(raw)) return null;

  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes('+')) return null;

  // Strip at most a single leading '#' (rejects '##' / multi-hash injection via lintTagName)
  const cleanTag = (trimmed.startsWith('#') ? trimmed.slice(1) : trimmed).trim();
  if (!cleanTag) return null;
  if (/[()"]/.test(cleanTag)) return null;

  const lint = lintTagName(cleanTag);
  if (!lint.valid || lint.errors.length > 0) return null;

  return cleanTag;
}

function getEnabledBareTagName(tagId, mergedTagMap, fallback = undefined) {
  const entry = mergedTagMap[tagId];
  if (entry?.enabled && typeof entry.name === 'string') {
    const sanitized = sanitizePrimaryTagInput(entry.name);
    if (sanitized) return sanitized;
  }
  return fallback;
}

function pushValidatedRecipe(recipes, candidate) {
  const query = typeof candidate?.query === 'string' ? candidate.query.trim() : '';
  if (!query || query.length >= 4000) return;

  const isTrash = Boolean(candidate.isTrash);
  const validation = validateSearchString(query, { isTrashContext: isTrash });
  if (!validation.valid || validation.errors.length > 0 || validation.warnings.length > 0) {
    return;
  }

  const cleanTagSuggestion =
    typeof candidate.tagSuggestion === 'string' && candidate.tagSuggestion.trim()
      ? candidate.tagSuggestion.trim().replace(/^#+/, '')
      : undefined;

  const accent = VALID_ACCENTS.has(candidate.accent) ? candidate.accent : 'teal';

  recipes.push({
    id: candidate.id,
    category: candidate.category,
    title: candidate.title,
    subtitle: candidate.subtitle,
    badge: candidate.badge,
    accent,
    ...(cleanTagSuggestion ? { tagSuggestion: cleanTagSuggestion } : {}),
    query,
    actionMode: candidate.actionMode === 'select-all' ? 'select-all' : 'review',
    isTrash,
    speciesIds: Array.isArray(candidate.speciesIds) ? candidate.speciesIds : [],
    validation,
  });
}

/**
 * Builds validated, context-aware, transfer-safe Pokémon GO search strings for an upcoming event.
 */
export function buildUpcomingEventSearchStrings(
  normalizedEvent,
  {
    tagMap = null,
    primaryTag = null,
    untaggedOnly = false,
    referenceDate = null,
    bufferMode = 'evening-safe',
  } = {}
) {
  if (!normalizedEvent || typeof normalizedEvent !== 'object') return [];

  const mergedTagMap = mergeTagMap(tagMap);
  const ageContext = resolveEventAgeContext(normalizedEvent, { referenceDate, bufferMode });
  const { ageScope, subtitlePrefix } = ageContext;
  const untaggedToken = untaggedOnly ? '!#' : '';

  const eventType = String(normalizedEvent.eventType || '').trim().toLowerCase();
  const eventName = String(normalizedEvent.name || '');

  const familyIds = extractAllFamilyIds(normalizedEvent);
  const familyRanges = familyIds.length > 0 ? compressIds(familyIds) : '';
  const standardFeaturedFamilyIds = extractStandardWildFamilyIds(normalizedEvent);
  const preEvoIds = extractEvolvablePreEvoIds(normalizedEvent, familyIds);
  const featuredTypes = extractEventFeaturedTypes(normalizedEvent);

  const bonusEntries = Array.isArray(normalizedEvent.bonuses) ? normalizedEvent.bonuses : [];
  const bonusTexts = bonusEntries
    .map((b) => (typeof b === 'string' ? b : b?.text || ''))
    .filter(Boolean);
  const hasTransferCandyBonus = bonusTexts.some((line) => TRANSFER_CANDY_RE.test(line));
  const hasEvolveXpBonus = bonusTexts.some((line) => EVOLVE_XP_RE.test(line));
  const hasRocketBonusText =
    bonusTexts.some((line) => ROCKET_RE.test(line)) || ROCKET_RE.test(eventName);
  const hasShowcaseBonusText =
    bonusTexts.some((line) => SHOWCASE_RE.test(line)) || SHOWCASE_RE.test(eventName);
  const hasTradeBonusText = bonusTexts.some((line) => TRADE_BONUS_RE.test(line));
  const hasRocketCategory = bonusEntries.some(
    (b) => typeof b === 'object' && b?.category === 'rocket'
  );
  const hasTradeCategory = bonusEntries.some(
    (b) => typeof b === 'object' && b?.category === 'trade'
  );

  const recipes = [];

  // 1. Featured Species & Families
  if (familyIds.length > 0) {
    pushValidatedRecipe(recipes, {
      id: 'featured-species',
      category: 'featured',
      title: 'All Event Featured Catches',
      subtitle: `${subtitlePrefix}Review every featured species and evolutionary family from this event.`,
      badge: 'Sort by # & Pick',
      accent: 'teal',
      query: joinClauses(ageScope, untaggedToken, familyRanges),
      actionMode: 'review',
      isTrash: false,
      speciesIds: familyIds,
    });
  }

  // 2. Shiny, Background & 4★ Grails
  if (familyIds.length > 0 || ageContext.status === 'active') {
    pushValidatedRecipe(recipes, {
      id: 'shiny-bg-grails',
      category: 'grails',
      title: 'Shinies, Backgrounds & 4★ Grails',
      subtitle: `${subtitlePrefix}Lock and favorite every Shiny, Location/Special Background, and Hundo before mass transfers.`,
      badge: 'Select All • Lock Grails',
      accent: 'amber',
      tagSuggestion: getEnabledBareTagName('ev_shbg', mergedTagMap),
      query: joinClauses(ageScope, untaggedToken, familyRanges, 'shiny,background,4*'),
      actionMode: 'select-all',
      isTrash: false,
      speciesIds: familyIds,
    });
  }

  // 3. 3★ / 4★ High-IV Keepers
  if (familyIds.length > 0) {
    pushValidatedRecipe(recipes, {
      id: 'hundo-high-iv',
      category: 'iv',
      title: '3★ & 4★ High-IV Keepers',
      subtitle: `${subtitlePrefix}Check high-IV raiders, Master League contenders, and Mega candidates.`,
      badge: 'Sort by # & Pick',
      accent: 'indigo',
      query: joinClauses(ageScope, untaggedToken, familyRanges, '3*,4*'),
      actionMode: 'review',
      isTrash: false,
      speciesIds: familyIds,
    });
  }

  // 4. PvP IV Check (GL / UL low-Atk spreads)
  const hasPvpSignal =
    Boolean(normalizedEvent.metaSummary?.hasPvpGl) ||
    Boolean(normalizedEvent.metaSummary?.hasPvpUl) ||
    standardFeaturedFamilyIds.length > 0;
  if (familyIds.length > 0 && hasPvpSignal) {
    pushValidatedRecipe(recipes, {
      id: 'pvp-iv-check',
      category: 'iv',
      title: 'PvP IV Candidates (Low Atk, ≤2500 CP)',
      subtitle: `${subtitlePrefix}Screen 0–5 Atk / high Def & HP spreads for Great & Ultra League.`,
      badge: 'Sort by # & Pick • PvP',
      accent: 'indigo',
      tagSuggestion: getEnabledBareTagName('pvp_wip', mergedTagMap),
      query: joinClauses(
        ageScope,
        untaggedToken,
        familyRanges,
        '0-1attack',
        '3-4defense',
        '3-4hp',
        'cp-2500'
      ),
      actionMode: 'review',
      isTrash: false,
      speciesIds: familyIds,
    });
  }

  // 5. Exclusive-Move Evolution Prep (box-wide, NO !@special, NO age)
  const hasSpecialMoves =
    Array.isArray(normalizedEvent.specialMoves) && normalizedEvent.specialMoves.length > 0;
  if (preEvoIds.length > 0 && (eventType === 'community-day' || hasSpecialMoves)) {
    pushValidatedRecipe(recipes, {
      id: 'exclusive-move-evolve',
      category: 'evolve',
      title: 'Exclusive-Move Evolution Prep',
      subtitle:
        'Box-wide pre-evolutions ready to evolve for the event move (intentionally omits !@special so Shadow Frustration & Purified Return pre-evos remain visible).',
      badge: 'Pre-Event Prep',
      accent: 'emerald',
      tagSuggestion: getEnabledBareTagName('op_evocd', mergedTagMap, 'OP-EvoCD'),
      query: joinClauses(compressIds(preEvoIds), 'evolve'),
      actionMode: 'review',
      isTrash: false,
      speciesIds: preEvoIds,
    });
  }

  // 6. Mega Type-Boost (box-wide, positive mega1-3, NO !mega..., NO age)
  if (featuredTypes.length > 0) {
    pushValidatedRecipe(recipes, {
      id: 'mega-type-boost',
      category: 'mega',
      title: 'Mega Evolution Candy & XL Boost',
      subtitle: `Activate a matching Mega (${featuredTypes.join(', ')}) for bonus Catch Candy, XP, and XL Candy chance.`,
      badge: 'Pre-Event Prep • Mega',
      accent: 'purple',
      query: joinClauses('mega1-3', joinOr(...featuredTypes)),
      actionMode: 'review',
      isTrash: false,
      speciesIds: [],
    });
  }

  // 7. Bonus: 2× Transfer Candy (omit if op_2xxfer disabled or invalid)
  const op2xEnabledBare = getEnabledBareTagName('op_2xxfer', mergedTagMap);
  const op2xHash = op2xEnabledBare ? `#${op2xEnabledBare.toLowerCase()}` : null;
  if (hasTransferCandyBonus && op2xHash) {
    pushValidatedRecipe(recipes, {
      id: 'bonus-2x-xfer',
      category: 'bonus',
      title: '2× Transfer Candy Queue',
      subtitle: 'Clear your saved 2× Transfer Candy queue while transfer bonuses are active.',
      badge: 'Bonus Helper',
      accent: 'amber',
      tagSuggestion: op2xEnabledBare,
      query: joinClauses(op2xHash, '!favorite'),
      actionMode: 'review',
      isTrash: false,
      speciesIds: [],
    });
  }

  // 8. Bonus: 2× Evolve XP
  if (hasEvolveXpBonus) {
    pushValidatedRecipe(recipes, {
      id: 'bonus-2x-evolve',
      category: 'bonus',
      title: '2× Evolution XP Batch',
      subtitle: 'Surface free trade-evolutions and 12-candy fodder ready to evolve on a Lucky Egg.',
      badge: 'Bonus Helper',
      accent: 'emerald',
      tagSuggestion: getEnabledBareTagName('op_evoxp', mergedTagMap),
      query: joinClauses('evolve', joinOr('tradeevolve', compressIds(CANDY_12_FODDER_IDS))),
      actionMode: 'review',
      isTrash: false,
      speciesIds: [...CANDY_12_FODDER_IDS],
    });
  }

  // 9. Bonus: Team GO Rocket / Frustration TM
  if (eventType === 'team-go-rocket' || hasRocketCategory || hasRocketBonusText) {
    pushValidatedRecipe(recipes, {
      id: 'bonus-rocket-tm',
      category: 'bonus',
      title: 'TM Frustration Off Shadows',
      subtitle: 'Find every Shadow Pokémon still carrying Frustration during the Rocket takeover window.',
      badge: 'Bonus Helper • Rocket',
      accent: 'purple',
      tagSuggestion: getEnabledBareTagName('op_tmfrust', mergedTagMap),
      query: 'shadow&@frustration',
      actionMode: 'review',
      isTrash: false,
      speciesIds: [],
    });
  }

  // 10. Bonus: PokéStop Showcase / XXL
  if (eventType === 'pokestop-showcase' || hasShowcaseBonusText) {
    pushValidatedRecipe(recipes, {
      id: 'bonus-showcase-xxl',
      category: 'bonus',
      title: 'XXL Showcase Contenders',
      subtitle: 'Check your largest XXL featured Pokémon to enter PokéStop Showcases.',
      badge: 'Bonus Helper • XXL',
      accent: 'amber',
      tagSuggestion: getEnabledBareTagName('op_xxl', mergedTagMap),
      query: joinClauses(familyRanges, 'xxl'),
      actionMode: 'review',
      isTrash: false,
      speciesIds: familyIds,
    });
  }

  // 11. Bonus: Special / Lucky / Mirror Trades (omit if all 3 trade tags disabled or invalid)
  const tradeTagIds = ['tr_spec', 'tr_mirror', 'tr_dist'];
  const enabledTradeBares = tradeTagIds
    .map((id) => getEnabledBareTagName(id, mergedTagMap))
    .filter(Boolean);
  const enabledTradeHashes = enabledTradeBares.map((name) => `#${name.toLowerCase()}`);
  if ((hasTradeCategory || hasTradeBonusText) && enabledTradeHashes.length > 0) {
    pushValidatedRecipe(recipes, {
      id: 'bonus-trades',
      category: 'bonus',
      title: 'Event Trade Queue (Tradeable Only)',
      subtitle:
        'Surface your active trade queues while excluding already-traded, Shadow, and fused Pokémon.',
      badge: 'Bonus Helper • Trades',
      accent: 'emerald',
      tagSuggestion: enabledTradeBares[0],
      query: joinClauses(joinOr(...enabledTradeHashes), ...TRADE_ELIGIBILITY_GUARDS),
      actionMode: 'review',
      isTrash: false,
      speciesIds: [],
    });
  }

  // 12. Event Tag Lookup (#tag, never +#tag)
  const cleanPrimaryTag = sanitizePrimaryTagInput(primaryTag);
  if (cleanPrimaryTag) {
    pushValidatedRecipe(recipes, {
      id: 'event-tag-lookup',
      category: 'tag',
      title: `Search #${cleanPrimaryTag} Tag`,
      subtitle: 'Filter all Pokémon tagged for this event across your entire storage.',
      badge: 'Event Tag',
      accent: 'purple',
      tagSuggestion: cleanPrimaryTag,
      query: `#${cleanPrimaryTag.toLowerCase()}`,
      actionMode: 'review',
      isTrash: false,
      speciesIds: [],
    });
  }

  // 13. Wild-Spawn Standard Cleanup (`safe-cleanup`, isTrash: true)
  if (standardFeaturedFamilyIds.length > 0) {
    const cleanupQuery = buildSafeTrashQuery({
      ageScope,
      starScope: '0*,1*,2*',
      includeIvShields: true,
      excludeTraded: true,
      extraExclusions: [compressIds(standardFeaturedFamilyIds)],
      safetyShields: {
        untagged: true,
        rareSpecies: false,
      },
    });
    pushValidatedRecipe(recipes, {
      id: 'safe-cleanup',
      category: 'cleanup',
      title: 'Safe Wild-Spawn Mass Transfer',
      subtitle: `${subtitlePrefix}Transfer expendable untagged 0★–2★ featured wild catches while locking Tagged/Mega keepers, Traded souvenirs, Shinies, Backgrounds, 3★/4★, PvP IVs, Nundos, Shadows, Max, Costumes, XXL/XXS, @special, and double-moved builds.`,
      badge: 'Select All • Safe Cleanup',
      accent: 'rose',
      query: cleanupQuery,
      actionMode: 'select-all',
      isTrash: true,
      speciesIds: standardFeaturedFamilyIds,
    });
  } else if (familyIds.length > 0) {
    // 14. Boss-Only / Egg / Research 2× Transfer Queue Prep (non-destructive, isTrash: false)
    const featuredList = Array.isArray(normalizedEvent.featuredPokemon)
      ? normalizedEvent.featuredPokemon
      : [];

    const isShadowEvent =
      eventType === 'team-go-rocket' ||
      (/\bshadow\b/i.test(eventName) && !/\bshadow\s+rider\b/i.test(eventName)) ||
      featuredList.some(
        (mon) =>
          Array.isArray(mon?.variantTags) &&
          mon.variantTags.some((t) => String(t || '').trim().toLowerCase() === 'shadow')
      );

    const isMaxEvent =
      eventType === 'max-battles' ||
      eventType === 'max-mondays' ||
      featuredList.some(
        (mon) =>
          String(mon?.sourceBucket || '').toLowerCase() === 'max' ||
          (Array.isArray(mon?.variantTags) &&
            mon.variantTags.some((t) => {
              const lower = String(t || '').trim().toLowerCase();
              return lower === 'dynamax' || lower === 'gigantamax';
            }))
      );

    const isGigantamaxEvent =
      /\b(?:gigantamax|g-?max)\b/i.test(eventName) ||
      featuredList.some(
        (mon) =>
          Array.isArray(mon?.variantTags) &&
          mon.variantTags.some((t) => String(t || '').trim().toLowerCase() === 'gigantamax')
      );

    const isHatchEvent =
      eventType === 'hatch-day' ||
      /\bhatch\s+day\b/i.test(eventName) ||
      featuredList.some((mon) => String(mon?.sourceBucket || '').toLowerCase() === 'eggs');

    const featuredClasses = new Set();
    if (featuredList.length > 0) {
      for (const mon of featuredList) {
        const cls = mon?.pokemonClass || getPokedexEntryById(mon?.dexId)?.pokemonClass || 'standard';
        featuredClasses.add(cls);
      }
    } else {
      for (const id of Array.isArray(normalizedEvent.dexIds) ? normalizedEvent.dexIds : []) {
        const cls = getPokedexEntryById(id)?.pokemonClass || 'standard';
        featuredClasses.add(cls);
      }
    }

    const op2xBare = getEnabledBareTagName('op_2xxfer', mergedTagMap, 'OP-2xXfer');
    const bossPrepQuery = joinClauses(
      ageScope,
      '!#',
      familyRanges,
      '0*,1*,2*',
      '!favorite',
      '!shiny',
      '!background',
      '!costume',
      '!lucky',
      '!traded',
      '@3mov',
      isShadowEvent ? '!@special,@frustration' : '!@special',
      '!adventureeffect',
      '!fusion',
      '!buddy1-',
      '!candyxl',
      '!xxl',
      '!xxs',
      '!distance100-',
      !isMaxEvent ? '!maxmove1-' : !isGigantamaxEvent ? '!gigantamax' : '',
      !isShadowEvent ? '!shadow' : '',
      !isHatchEvent ? '!eggsonly' : '',
      !featuredClasses.has('legendary') ? '!legendary' : '',
      !featuredClasses.has('mythical') ? '!mythical' : '',
      !featuredClasses.has('ultrabeast') ? '!ultrabeast' : '',
      PVP_IV_EXCLUDE_CLAUSE,
      NUNDO_EXCLUDE_CLAUSE
    );
    pushValidatedRecipe(recipes, {
      id: 'boss-2x-xfer-prep',
      category: 'cleanup',
      title: '2× Transfer Candy Queue Prep (Boss / Special Pool)',
      subtitle: `${subtitlePrefix}Manually review expendable untagged 0★–2★ bosses/hatches/research encounters and tag for 2× Transfer Candy (mass transfer intentionally omitted).`,
      badge: 'Sort by # & Pick • 2× Xfer Queue',
      accent: 'amber',
      tagSuggestion: op2xBare,
      query: bossPrepQuery,
      actionMode: 'review',
      isTrash: false,
      speciesIds: familyIds,
    });
  }

  return recipes;
}
