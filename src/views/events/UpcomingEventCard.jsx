import React, { useState } from 'react';
import {
  buildRaidSimBossUrl,
  parseEventTimestamp,
  sanitizeEventLink,
} from '../../models/events/upcomingEventsModel';
import { TAG_PRESET_OPTIONS } from '../../models/events/eventTagGenerator';
import CopyActionButton from '../shared/CopyActionButton';
import { CheckIcon, CopyIcon } from '../shared/Icons';
import PokemonSprite from '../shared/PokemonSprite';
import SearchRecipeCard from '../shared/SearchRecipeCard';
import { TAG_COLOR_SWATCHES } from '../shared/tagColors';

const EMPTY_IDS = Object.freeze([]);

const BONUS_CATEGORY_META = Object.freeze(
  Object.assign(Object.create(null), {
    catch: { icon: '🎯', label: 'Catch', tone: 'bg-sky-50 border-sky-200 text-[#123c4d]' },
    hatch: { icon: '🥚', label: 'Hatch', tone: 'bg-emerald-50 border-emerald-200 text-[#123c4d]' },
    trade: { icon: '🤝', label: 'Trade', tone: 'bg-teal-50 border-teal-200 text-[#123c4d]' },
    raid: { icon: '⚔️', label: 'Raid', tone: 'bg-rose-50 border-rose-200 text-[#123c4d]' },
    max: { icon: '💥', label: 'Max', tone: 'bg-pink-50 border-pink-200 text-[#123c4d]' },
    rocket: { icon: '🚀', label: 'Rocket', tone: 'bg-slate-100 border-slate-300 text-[#123c4d]' },
    exploration: { icon: '🧭', label: 'Explore', tone: 'bg-cyan-50 border-cyan-200 text-[#123c4d]' },
    shiny: { icon: '✨', label: 'Shiny', tone: 'bg-amber-50 border-amber-200 text-[#123c4d]' },
    general: { icon: '🎁', label: 'Bonus', tone: 'bg-white/80 border-white text-[#123c4d]' },
  })
);

const SOURCE_BUCKET_LABELS = Object.freeze(
  Object.assign(Object.create(null), {
    spawns: 'Wild',
    raids: 'Raid',
    max: 'Max',
    research: 'Research',
    eggs: 'Egg',
    spotlight: 'Spotlight',
    breakthrough: 'Breakthrough',
    title: 'Featured',
  })
);

const VALID_RECIPE_ACCENTS = new Set(['teal', 'amber', 'purple', 'indigo', 'emerald', 'rose']);

function getTagColorSwatch(colorKey) {
  return typeof colorKey === 'string' && Object.hasOwn(TAG_COLOR_SWATCHES, colorKey)
    ? TAG_COLOR_SWATCHES[colorKey]
    : TAG_COLOR_SWATCHES.grey;
}

function formatSingleDate(parsed, includeDate = true, includeTime = true) {
  if (!parsed || !parsed.date || Number.isNaN(parsed.date.getTime())) {
    return parsed?.dateKey || null;
  }
  try {
    const opts = includeDate
      ? includeTime
        ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
        : { month: 'short', day: 'numeric' }
      : { hour: 'numeric', minute: '2-digit' };
    return new Intl.DateTimeFormat('en-US', opts).format(parsed.date);
  } catch {
    return parsed.dateKey || null;
  }
}

function formatEventSchedule(event) {
  const startInput = event.startRaw || event.startDateKey || null;
  const endInput = event.endRaw || event.endDateKey || null;
  if (!startInput && !endInput) {
    return {
      rangeLabel: 'Schedule TBA',
      tzNote: 'Dates pending official announcement',
    };
  }
  const start = parseEventTimestamp(startInput);
  const end = parseEventTimestamp(endInput);

  const isInverted = Boolean(start.date && end.date && end.date < start.date);
  if ((!start.date && !end.date) || (event.status === 'unscheduled' && isInverted)) {
    return {
      rangeLabel: 'Schedule TBA',
      tzNote: 'Dates pending official announcement',
    };
  }

  const startHasTime = typeof startInput === 'string' && /[T\s]\d{2}:\d{2}/.test(startInput);
  const endHasTime = typeof endInput === 'string' && /[T\s]\d{2}:\d{2}/.test(endInput);

  let rangeLabel = 'Schedule TBA';
  if (start.date && end.date) {
    const sameDay = Boolean(start.dateKey && end.dateKey && start.dateKey === end.dateKey);
    const startText = formatSingleDate(start, true, startHasTime);
    const endText = formatSingleDate(end, !sameDay, endHasTime);
    if (sameDay && !startHasTime && !endHasTime) {
      rangeLabel = startText || 'Schedule TBA';
    } else if (startText && endText) {
      rangeLabel = sameDay ? `${startText} – ${endText}` : `${startText} → ${endText}`;
    } else {
      rangeLabel = startText || endText || 'Schedule TBA';
    }
  } else if (start.date) {
    rangeLabel = `Starts ${formatSingleDate(start, true, startHasTime) || start.dateKey}`;
  } else if (end.date) {
    rangeLabel = `Ends ${formatSingleDate(end, true, endHasTime) || end.dateKey}`;
  }

  const tzNote = event.isUtcSchedule
    ? 'Global UTC schedule (shown in local time)'
    : 'Local event time';

  return { rangeLabel, tzNote };
}

function formatCpRange(cp) {
  if (!cp || typeof cp !== 'object') return null;
  const hasMin = typeof cp.min === 'number' && Number.isFinite(cp.min) && cp.min > 0;
  const hasMax = typeof cp.max === 'number' && Number.isFinite(cp.max) && cp.max > 0;
  if (!hasMin && !hasMax) return null;
  if (hasMin && hasMax) {
    return cp.min === cp.max ? `CP ${cp.max}` : `CP ${cp.min}–${cp.max}`;
  }
  return `CP ${hasMax ? cp.max : cp.min}`;
}

function formatWeatherList(weatherList) {
  if (!Array.isArray(weatherList) || weatherList.length === 0) return '';
  return weatherList
    .filter((w) => typeof w === 'string' && w.trim().length > 0)
    .map((w) => w.trim().replace(/\b\w/g, (ch) => ch.toUpperCase()))
    .join(', ');
}

function stripLeadingHashes(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/^[\s#]+/, '').trim();
}

function UpcomingEventCard({
  event,
  tagSuggestions,
  searchRecipes,
  activeTagPreset = 'community',
  onSelectTagPreset,
  onLoadSearchString,
  onSelectSpeciesInGrid,
}) {
  const [showAllFeatured, setShowAllFeatured] = useState(false);

  if (!event) return null;

  const schedule = formatEventSchedule(event);
  const safeLink = sanitizeEventLink(event.link);
  const bonuses = Array.isArray(event.bonuses)
    ? event.bonuses.filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof item.text === 'string' &&
          item.text.trim().length > 0
      )
    : [];
  const freeBonuses = bonuses.filter((b) => b.tier !== 'paid');
  const paidBonuses = bonuses.filter((b) => b.tier === 'paid');
  const bonusDisclaimers = Array.isArray(event.bonusDisclaimers)
    ? event.bonusDisclaimers
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
    : [];
  const promoCodes = Array.isArray(event.promoCodes)
    ? event.promoCodes
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
    : [];
  const featuredPokemon = Array.isArray(event.featuredPokemon)
    ? event.featuredPokemon.filter((item) => item && typeof item === 'object')
    : [];
  const dexIds = Array.isArray(event.dexIds) ? event.dexIds : EMPTY_IDS;
  const specialMoves = Array.isArray(event.specialMoves)
    ? event.specialMoves.filter((item) => item && typeof item === 'object')
    : [];
  const raidDetails = Array.isArray(event.raidDetails)
    ? event.raidDetails.filter((item) => item && typeof item === 'object')
    : [];
  const eventResearchTasks = Array.isArray(event.eventResearchTasks)
    ? event.eventResearchTasks.filter((item) => item && typeof item === 'object')
    : [];
  const eggPool = Array.isArray(event.eggPool)
    ? event.eggPool.filter((item) => item && typeof item === 'object')
    : [];
  const rocketLineups = Array.isArray(event.rocketLineups)
    ? event.rocketLineups.filter((item) => item && typeof item === 'object')
    : [];
  const highlightBadges = Array.isArray(event.metaSummary?.highlightBadges)
    ? event.metaSummary.highlightBadges
        .filter((b) => typeof b === 'string' && b.trim().length > 0)
        .map((b) => b.trim())
    : [];

  const primary = tagSuggestions?.primary || null;
  const cleanPrimaryTag = stripLeadingHashes(primary?.tag);
  const cleanPrimaryHashBody = stripLeadingHashes(primary?.hashQuery || primary?.tag);
  const safePrimaryHashQuery = cleanPrimaryHashBody ? `#${cleanPrimaryHashBody}` : '';
  const presets = tagSuggestions?.presets || null;
  const subTags = Array.isArray(tagSuggestions?.subTags)
    ? tagSuggestions.subTags.filter((item) => item && typeof item === 'object')
    : [];
  const pokemonNicknames = Array.isArray(tagSuggestions?.pokemonNicknames)
    ? tagSuggestions.pokemonNicknames.filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof item.nickname === 'string' &&
          item.nickname.trim().length > 0
      )
    : [];
  const recommendedTaxonomyTags = Array.isArray(tagSuggestions?.recommendedTaxonomyTags)
    ? tagSuggestions.recommendedTaxonomyTags.filter((item) => item && typeof item === 'object')
    : [];
  const budgetAdvice = tagSuggestions?.budgetAdvice || null;

  const lintWarnings = Array.isArray(primary?.lint?.warnings)
    ? primary.lint.warnings.filter((w) => w && typeof w === 'object')
    : [];
  const hasWhitespaceWarning = lintWarnings.some((w) => w?.code === 'INTERNAL_WHITESPACE');
  const primarySwatch = getTagColorSwatch(primary?.color);

  const validRecipes = Array.isArray(searchRecipes)
    ? searchRecipes.filter((r) => r && typeof r.query === 'string' && r.query.trim().length > 0)
    : [];

  const statusBadgeClass =
    event.status === 'active'
      ? 'bg-[#1d7a4d] text-white'
      : event.status === 'upcoming'
        ? 'bg-[#0d7da8] text-white'
        : 'bg-amber-100 text-amber-900 border border-amber-300';

  const statusBadgeLabel =
    event.status === 'active'
      ? `LIVE NOW • ${event.countdownLabel || 'Active'}`
      : event.status === 'upcoming'
        ? event.countdownLabel || 'Upcoming'
        : 'Schedule TBA';

  const hasCompanionCallouts =
    raidDetails.length > 0 ||
    eventResearchTasks.length > 0 ||
    eggPool.length > 0 ||
    rocketLineups.length > 0;

  return (
    <article className="pogo-glass-card p-3.5 sm:p-4 space-y-3.5 flex flex-col">
      {/* 1. Infographic Hero Header */}
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="px-2.5 py-0.5 rounded-full bg-[#dff4fb] text-[#0b698e] border border-[#0d7da8]/25 text-[10px] font-extrabold uppercase tracking-wider">
              {event.heading || event.eventType || 'Event'}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${statusBadgeClass}`}
            >
              {statusBadgeLabel}
            </span>
            {event.isInPerson && event.inPersonCity && (
              <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-900 border border-purple-300 text-[10px] font-bold">
                📍 {event.inPersonCity}
              </span>
            )}
            {paidBonuses.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                🎟️ Ticket Bonuses
              </span>
            )}
          </div>

          {safeLink && (
            <a
              href={safeLink}
              target="_blank"
              rel="noopener noreferrer"
              className="compact-inline-chip pogo-pill min-h-[30px] px-2.5 py-0.5 text-[11px] font-bold text-[#0b698e] inline-flex items-center gap-1 shrink-0"
            >
              <span>LeekDuck Guide</span>
              <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>

        <h3 className="font-display text-base sm:text-lg font-extrabold text-[#123c4d] leading-snug min-w-0 break-words">
          {event.name}
        </h3>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold text-[#1b4d60]">
          <span>🗓️ {schedule.rangeLabel}</span>
          <span className="text-[#285d72] font-medium">• {schedule.tzNote}</span>
        </div>

        {highlightBadges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {highlightBadges.map((badge, idx) => (
              <span
                key={`${badge}-${idx}`}
                className="px-2 py-0.5 rounded-full bg-indigo-100/90 text-indigo-900 border border-indigo-300 text-[10px] font-extrabold"
              >
                ⚔️ {badge}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* 2. Bonuses, Disclaimers & Promo Codes */}
      {(freeBonuses.length > 0 ||
        paidBonuses.length > 0 ||
        bonusDisclaimers.length > 0 ||
        promoCodes.length > 0) && (
        <section
          className="space-y-2 pt-2 border-t border-white/75 mwg-accordion"
          aria-label="Event bonuses"
        >
          {freeBonuses.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c6c91]">
                Free Event Bonuses
              </p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {freeBonuses.map((bonus, idx) => {
                  const cat =
                    typeof bonus.category === 'string' &&
                    Object.hasOwn(BONUS_CATEGORY_META, bonus.category)
                      ? BONUS_CATEGORY_META[bonus.category]
                      : BONUS_CATEGORY_META.general;
                  return (
                    <li
                      key={`${event.id}-free-${idx}`}
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-start gap-1.5 min-w-0 break-words ${cat.tone}`}
                    >
                      <span aria-hidden="true" className="shrink-0">
                        {cat.icon}
                      </span>
                      <span className="min-w-0 break-words">{bonus.text}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {paidBonuses.length > 0 && (
            <div className="space-y-1.5 p-2.5 rounded-2xl bg-amber-50/90 border border-amber-300/80">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900">
                🎟️ Ticketed / Paid Bonuses
              </p>
              <ul className="space-y-1">
                {paidBonuses.map((bonus, idx) => (
                  <li
                    key={`${event.id}-paid-${idx}`}
                    className="text-[11px] font-semibold text-amber-950 flex items-start gap-1.5 min-w-0 break-words"
                  >
                    <span aria-hidden="true" className="shrink-0">
                      •
                    </span>
                    <span className="min-w-0 break-words">{bonus.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {promoCodes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c6c91]">
                Promo Codes:
              </span>
              {promoCodes.map((code, idx) => (
                <span
                  key={`${code}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-950 border border-purple-300 font-mono text-[11px] font-bold"
                >
                  <span>{code}</span>
                  <CopyActionButton
                    text={code}
                    syncToDock={false}
                    ariaLabel={`Copy promo code ${code}`}
                    title={`Copy promo code ${code}`}
                    className="compact-inline-chip min-h-[26px] px-1.5 py-0.5 rounded-full bg-white/90 hover:bg-white text-purple-900 border border-purple-300 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1"
                    idleContent={<CopyIcon className="w-3 h-3" />}
                    copiedContent={<CheckIcon className="w-3 h-3 text-[#1d7a4d]" />}
                  />
                </span>
              ))}
            </div>
          )}

          {bonusDisclaimers.length > 0 && (
            <details className="rounded-xl bg-white/65 border border-white px-2.5 py-1.5">
              <summary className="text-[11px] font-bold text-[#285d72] cursor-pointer">
                Bonus Disclaimers &amp; Fine Print ({bonusDisclaimers.length})
              </summary>
              <ul className="mt-1.5 space-y-1 text-[11px] text-[#285d72] leading-snug">
                {bonusDisclaimers.map((note, idx) => (
                  <li key={`${event.id}-disc-${idx}`} className="min-w-0 break-words">
                    {note}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {/* 3. Featured Pokémon & Encounter Pools */}
      {featuredPokemon.length > 0 && (
        <section className="space-y-2 pt-2 border-t border-white/75" aria-label="Featured Pokémon">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c6c91]">
              Featured Pokémon ({featuredPokemon.length})
            </p>
            {dexIds.length > 0 && onSelectSpeciesInGrid && (
              <button
                type="button"
                onClick={() => onSelectSpeciesInGrid(dexIds)}
                className="compact-inline-chip pogo-pill min-h-[30px] px-2.5 py-0.5 text-[11px] font-bold text-[#0b698e] cursor-pointer"
              >
                🔍 View in Pokédex Grid ({dexIds.length})
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(showAllFeatured ? featuredPokemon : featuredPokemon.slice(0, 6)).map((mon, idx) => {
              const bucketLabel =
                typeof mon.sourceBucket === 'string' &&
                Object.hasOwn(SOURCE_BUCKET_LABELS, mon.sourceBucket)
                  ? SOURCE_BUCKET_LABELS[mon.sourceBucket]
                  : 'Featured';
              const variantTags = Array.isArray(mon.variantTags)
                ? mon.variantTags
                    .filter((v) => typeof v === 'string' && v.trim().length > 0)
                    .map((v) => v.trim())
                : [];
              const metaBadges = Array.isArray(mon.metaBadges)
                ? mon.metaBadges
                    .filter((b) => typeof b === 'string' && b.trim().length > 0)
                    .map((b) => b.trim())
                : [];

              return (
                <div
                  key={`${event.id}-mon-${mon.dexId ?? 'x'}-${bucketLabel}-${idx}`}
                  className="pogo-dex-tile p-2 flex items-center gap-2.5 min-w-0"
                >
                  <PokemonSprite
                    src={sanitizeEventLink(mon.spriteUrl)}
                    alt={mon.name}
                    width={44}
                    height={44}
                    className="w-11 h-11 object-contain shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-xs font-extrabold text-[#123c4d] truncate">
                        {mon.name}
                      </span>
                      {mon.canBeShiny && (
                        <span
                          role="img"
                          title="Shiny available"
                          aria-label="Shiny available"
                          className="text-[11px] shrink-0"
                        >
                          ✨
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="px-1.5 py-0.5 rounded-full bg-[#dff4fb] text-[#0b698e] text-[11px] font-extrabold uppercase leading-none">
                        {bucketLabel}
                      </span>
                      {variantTags.map((vTag, vIdx) => (
                        <span
                          key={`${vTag}-${vIdx}`}
                          className="px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-900 text-[11px] font-bold leading-none"
                        >
                          {vTag}
                        </span>
                      ))}
                      {metaBadges.map((mBadge, mIdx) => (
                        <span
                          key={`${mBadge}-${mIdx}`}
                          className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-[#1d7a4d] border border-emerald-300 text-[11px] font-extrabold leading-none"
                        >
                          {mBadge}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {featuredPokemon.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllFeatured((prev) => !prev)}
              aria-expanded={showAllFeatured}
              className="w-full pogo-pill py-1.5 text-xs font-extrabold text-[#0b698e] cursor-pointer"
            >
              {showAllFeatured
                ? 'Show fewer featured Pokémon'
                : `Show all ${featuredPokemon.length} featured Pokémon`}
            </button>
          )}
        </section>
      )}

      {/* 3b. Inline Raid Hundo CP & Solo Raid Sim Deep-Link */}
      {raidDetails.length > 0 && (
        <section
          className="p-2.5 rounded-2xl bg-[#dff6fc]/80 border border-[#0d7da8]/25 space-y-2"
          aria-label="Raid hundo CP and simulator links"
        >
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0b698e]">
            ⚔️ Raid 100% Hundo CP &amp; Solo Simulator
          </p>
          <div className="space-y-1.5">
            {raidDetails.slice(0, 4).map((raid, idx) => {
              const normalHundo =
                typeof raid.combatPower?.normal?.max === 'number' && raid.combatPower.normal.max > 0
                  ? raid.combatPower.normal.max
                  : null;
              const boostedHundo =
                typeof raid.combatPower?.boosted?.max === 'number' && raid.combatPower.boosted.max > 0
                  ? raid.combatPower.boosted.max
                  : null;
              const simUrl = buildRaidSimBossUrl(raid.name, raid.tier);
              return (
                <div
                  key={`${event.id}-hundo-${idx}`}
                  className="bg-white/90 border border-white rounded-xl px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#123c4d] truncate">
                      {raid.name}
                      {raid.canBeShiny ? ' ✨' : ''}
                    </div>
                    <div className="font-mono text-[11px] font-bold text-[#285d72]">
                      {normalHundo ? `Hundo ${normalHundo}` : 'CP TBA'}
                      {boostedHundo ? ` • ⚡ ${boostedHundo}` : ''}
                    </div>
                  </div>
                  {simUrl && (
                    <a
                      href={simUrl}
                      className="pogo-pill-active px-3 py-1 text-[11px] font-extrabold whitespace-nowrap shrink-0"
                    >
                      ⚔️ Solo Raid Sim
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Exclusive Moves & Evolution Windows Callout */}
      {specialMoves.length > 0 && (
        <section
          className="p-2.5 rounded-2xl bg-indigo-50/90 border border-indigo-300/80 space-y-1.5"
          aria-label="Exclusive moves"
        >
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-900">
            ⚡ Exclusive Moves &amp; Evolution Window
          </p>
          <ul className="space-y-1">
            {specialMoves.map((move, idx) => (
              <li key={`${event.id}-move-${idx}`} className="text-[11px] text-indigo-950">
                <span className="font-extrabold">{move.speciesName}</span> →{' '}
                <span className="font-mono font-bold bg-white/80 px-1.5 py-0.5 rounded border border-indigo-200">
                  {move.moveName}
                </span>
                {move.windowNote && (
                  <span className="block text-[10px] text-indigo-800 mt-0.5">
                    {move.windowNote}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 5. Companion Context Callouts */}
      {hasCompanionCallouts && (
        <section
          className="space-y-1.5 pt-2 border-t border-white/75 mwg-accordion"
          aria-label="Event details"
        >
          {raidDetails.length > 0 && (
            <details className="rounded-xl bg-white/70 border border-white px-2.5 py-1.5">
              <summary className="text-[11px] font-extrabold text-[#0b698e] cursor-pointer">
                ⚔️ Raid Boss CP &amp; Weather Boosts ({raidDetails.length})
              </summary>
              <div className="mt-2 space-y-1.5">
                {raidDetails.map((raid, idx) => {
                  const normalCp = formatCpRange(raid.combatPower?.normal);
                  const boostedCp = formatCpRange(raid.combatPower?.boosted);
                  const weatherLabel = formatWeatherList(raid.boostedWeather);
                  return (
                    <div
                      key={`${event.id}-raid-${idx}`}
                      className="p-2 rounded-xl bg-white/90 border border-[#bfeaf6] text-[11px] flex flex-wrap items-center justify-between gap-1.5"
                    >
                      <div className="min-w-0">
                        <span className="font-extrabold text-[#123c4d]">
                          {raid.name} {raid.canBeShiny ? '✨' : ''}
                        </span>
                        <span className="ml-1.5 text-[10px] font-bold text-[#285d72]">
                          {raid.tier}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono font-bold text-[#1b4d60]">
                        {normalCp && <span>Normal: {normalCp}</span>}
                        {boostedCp && (
                          <span className="text-[#0b698e]">
                            Boosted: {boostedCp}
                            {weatherLabel ? ` (${weatherLabel})` : ''}
                          </span>
                        )}
                        {!boostedCp && weatherLabel && (
                          <span className="text-[#0b698e]">Boost: {weatherLabel}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          {eventResearchTasks.length > 0 && (
            <details className="rounded-xl bg-white/70 border border-white px-2.5 py-1.5">
              <summary className="text-[11px] font-extrabold text-[#0b698e] cursor-pointer">
                🔬 Event Field Research Tasks ({eventResearchTasks.length})
              </summary>
              <ul className="mt-2 space-y-1.5">
                {eventResearchTasks.map((task, idx) => {
                  const safeRewards = Array.isArray(task.rewards)
                    ? task.rewards.filter((rew) => rew && typeof rew === 'object')
                    : [];
                  return (
                    <li
                      key={`${event.id}-res-${idx}`}
                      className="p-2 rounded-xl bg-white/90 border border-[#bfeaf6] text-[11px] space-y-1"
                    >
                      <p className="font-bold text-[#123c4d]">{task.text}</p>
                      <div className="flex flex-wrap gap-1">
                        {safeRewards.map((rew, rIdx) => {
                          const cp = formatCpRange(rew.combatPower);
                          return (
                            <span
                              key={`${rew.name}-${rIdx}`}
                              className="px-2 py-0.5 rounded-full bg-[#e6f6fc] text-[#123c4d] text-[10px] font-semibold"
                            >
                              {rew.name}
                              {rew.canBeShiny ? ' ✨' : ''}
                              {cp ? ` (${cp})` : ''}
                            </span>
                          );
                        })}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}

          {eggPool.length > 0 && (
            <details className="rounded-xl bg-white/70 border border-white px-2.5 py-1.5">
              <summary className="text-[11px] font-extrabold text-[#0b698e] cursor-pointer">
                🥚 Event Egg Pool ({eggPool.length})
              </summary>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {eggPool.map((egg, idx) => {
                  const cp = formatCpRange(egg.combatPower);
                  return (
                    <span
                      key={`${event.id}-egg-${idx}`}
                      className="px-2 py-0.5 rounded-full bg-white/90 border border-[#bfeaf6] text-[10px] font-semibold text-[#123c4d]"
                    >
                      {egg.eggType ? `[${egg.eggType}] ` : ''}
                      {egg.name}
                      {egg.canBeShiny ? ' ✨' : ''}
                      {cp ? ` • ${cp}` : ''}
                    </span>
                  );
                })}
              </div>
            </details>
          )}

          {rocketLineups.length > 0 && (
            <details className="rounded-xl bg-white/70 border border-white px-2.5 py-1.5">
              <summary className="text-[11px] font-extrabold text-[#0b698e] cursor-pointer">
                🚀 Team GO Rocket Lineups ({rocketLineups.length})
              </summary>
              {rocketLineups.length > 8 && (
                <p className="mt-1.5 text-[10px] font-semibold text-[#285d72]">
                  Showing 8 of {rocketLineups.length}
                </p>
              )}
              <ul className="mt-2 space-y-1.5">
                {rocketLineups.slice(0, 8).map((lineup, idx) => {
                  const roleLabel = lineup.type || lineup.title || 'Rocket';
                  const encounters = [
                    ...(Array.isArray(lineup.firstPokemon) ? lineup.firstPokemon : []),
                    ...(Array.isArray(lineup.secondPokemon) ? lineup.secondPokemon : []),
                    ...(Array.isArray(lineup.thirdPokemon) ? lineup.thirdPokemon : []),
                  ].filter((p) => p && typeof p === 'object' && p.isEncounter);
                  return (
                    <li
                      key={`${event.id}-rocket-${idx}`}
                      className="p-2 rounded-xl bg-white/90 border border-[#bfeaf6] text-[11px] flex flex-wrap items-center justify-between gap-1"
                    >
                      <span className="font-extrabold text-[#123c4d]">
                        {lineup.name}{' '}
                        <span className="font-semibold text-[#285d72]">({roleLabel})</span>
                      </span>
                      {encounters.length > 0 && (
                        <span className="text-[10px] font-semibold text-[#1b4d60]">
                          Encounters:{' '}
                          {encounters.map((p) => `${p.name}${p.canBeShiny ? ' ✨' : ''}`).join(', ')}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </section>
      )}

      {/* 6. Community Event Tags & <=12-Char Pokémon Nicknames */}
      {primary && cleanPrimaryTag && (
        <section
          className="space-y-2.5 pt-2.5 border-t border-white/75"
          aria-label="Event tag and nickname suggestions"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c6c91]">
              🏷️ Suggested Event Tag &amp; Nicknames
            </p>
            {budgetAdvice && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                  budgetAdvice.action === 'create'
                    ? 'bg-emerald-100/90 text-[#1d7a4d] border-emerald-300'
                    : 'bg-sky-100 text-[#0b698e] border-sky-300'
                }`}
              >
                {budgetAdvice.action === 'create' ? '＋ Create Dedicated Tag' : '♻️ Reuse Permanent Tag'}
              </span>
            )}
          </div>

          {/* Primary Tag Row */}
          <div className="p-2.5 rounded-2xl bg-white/80 border border-white space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-extrabold border ${primarySwatch.badge}`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${primarySwatch.dot}`}
                    aria-hidden="true"
                  />
                  <span>{cleanPrimaryTag}</span>
                </span>

                {lintWarnings.length === 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#1d7a4d] border border-emerald-300 text-[10px] font-extrabold">
                    ✓ 0 lint warnings
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-300 text-[10px] font-bold">
                    {hasWhitespaceWarning ? 'ℹ️ Spaced tag note' : 'ℹ️ Tag lint note'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <CopyActionButton
                  text={cleanPrimaryTag}
                  syncToDock={false}
                  ariaLabel={`Copy event tag ${cleanPrimaryTag}`}
                  title={`Copy raw tag "${cleanPrimaryTag}" without overwriting Search Dock`}
                  className="compact-inline-chip pogo-pill-active min-h-[30px] px-2.5 py-1 text-[10px] uppercase font-extrabold cursor-pointer inline-flex items-center gap-1"
                  idleContent={
                    <>
                      <CopyIcon className="w-3 h-3" />
                      <span>Copy Tag</span>
                    </>
                  }
                  copiedContent={
                    <>
                      <CheckIcon className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  }
                />
                {safePrimaryHashQuery && (
                  <CopyActionButton
                    text={safePrimaryHashQuery}
                    syncToDock={true}
                    ariaLabel={`Copy tag search ${safePrimaryHashQuery}`}
                    title={`Copy & load ${safePrimaryHashQuery} to Search Dock`}
                    className="compact-inline-chip pogo-pill min-h-[30px] px-2.5 py-1 text-[10px] font-mono font-bold cursor-pointer inline-flex items-center gap-1"
                    idleContent={<span>{safePrimaryHashQuery}</span>}
                    copiedContent={<span>✓ Copied</span>}
                  />
                )}
              </div>
            </div>

            {primary.reason && (
              <p className="text-[11px] text-[#285d72] font-medium leading-snug">
                {primary.reason}
              </p>
            )}

            {lintWarnings.length > 0 && (
              <p className="px-2.5 py-1.5 rounded-xl bg-amber-50/90 border border-amber-300/80 text-[11px] font-medium text-amber-950 leading-snug">
                {hasWhitespaceWarning ? (
                  <>
                    {safePrimaryHashQuery && (
                      <>
                        Works with <span className="font-mono font-bold">{safePrimaryHashQuery}</span>{' '}
                        —{' '}
                      </>
                    )}
                    switch to <span className="font-bold">Compact Safe</span> for 0 lint warnings.{' '}
                  </>
                ) : null}
                {lintWarnings[0]?.message}
              </p>
            )}

            {/* 3-Preset Quick Comparison */}
            {presets && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {TAG_PRESET_OPTIONS.map((opt) => {
                  const candidate =
                    presets && typeof presets === 'object' && Object.hasOwn(presets, opt.id)
                      ? presets[opt.id]
                      : null;
                  const candidateTag = stripLeadingHashes(candidate?.tag);
                  if (!candidate || typeof candidate !== 'object' || !candidateTag) return null;
                  const isActive = activeTagPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => onSelectTagPreset?.(opt.id)}
                      className={`compact-inline-chip min-h-[28px] px-2.5 py-0.5 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                        isActive ? 'pogo-pill-active' : 'pogo-pill'
                      }`}
                    >
                      <span>{opt.shortLabel}:</span>
                      <span className="font-mono">{candidateTag}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Action & Species Sub-Tags */}
          {subTags.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#285d72]">
                Quick Sub-Tags
              </p>
              <div className="flex flex-wrap gap-1.5">
                {subTags.map((st, idx) => {
                  const cleanSubTag = stripLeadingHashes(st.tag);
                  if (!cleanSubTag) return null;
                  const swatch = getTagColorSwatch(st.color);
                  return (
                    <span
                      key={`${cleanSubTag}-${idx}`}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${swatch.badge}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${swatch.dot}`} aria-hidden="true" />
                      <span className="font-mono font-bold">{cleanSubTag}</span>
                      <span className="text-[10px] opacity-80">{st.label}</span>
                      <CopyActionButton
                        text={cleanSubTag}
                        syncToDock={false}
                        ariaLabel={`Copy sub-tag ${cleanSubTag}`}
                        title={`Copy sub-tag ${cleanSubTag}`}
                        className="compact-inline-chip min-h-[24px] px-1.5 py-0.5 rounded-full bg-white/85 hover:bg-white text-[#123c4d] cursor-pointer inline-flex items-center"
                        idleContent={<CopyIcon className="w-3 h-3" />}
                        copiedContent={<CheckIcon className="w-3 h-3 text-[#1d7a4d]" />}
                      />
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* <=12-Char Pokémon Nicknames */}
          {pokemonNicknames.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#285d72]">
                Pokémon Nicknames (≤12 Chars)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {pokemonNicknames.map((nick, idx) => {
                  const cleanNick = nick.nickname.trim();
                  const nickLength =
                    typeof nick.length === 'number' &&
                    Number.isFinite(nick.length) &&
                    nick.length > 0
                      ? nick.length
                      : cleanNick.length;
                  const speciesLabel =
                    typeof nick.speciesName === 'string' && nick.speciesName.trim().length > 0
                      ? nick.speciesName.trim()
                      : 'Pokémon';
                  return (
                    <span
                      key={`${nick.dexId ?? speciesLabel}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/90 border border-[#bfeaf6] text-[11px] text-[#123c4d]"
                    >
                      <span className="font-sans font-semibold text-[#1b4d60]">{speciesLabel}:</span>
                      <span className="font-mono font-bold">{cleanNick}</span>
                      <span className="text-[11px] font-semibold text-[#285d72]">
                        {nickLength}/12
                      </span>
                      <CopyActionButton
                        text={cleanNick}
                        syncToDock={false}
                        ariaLabel={`Copy nickname ${cleanNick} for ${speciesLabel}`}
                        title={`Copy nickname "${cleanNick}"`}
                        className="compact-inline-chip min-h-[24px] px-1.5 py-0.5 rounded-full bg-[#e6f6fc] hover:bg-[#d0eef9] text-[#0b698e] cursor-pointer inline-flex items-center"
                        idleContent={<CopyIcon className="w-3 h-3" />}
                        copiedContent={<CheckIcon className="w-3 h-3 text-[#1d7a4d]" />}
                      />
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recommended PokéSearch Taxonomy Tags */}
          {recommendedTaxonomyTags.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#285d72]">
                Recommended PokéSearch Taxonomy Tags
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recommendedTaxonomyTags.map((rec, idx) => {
                  const cleanTagName = stripLeadingHashes(rec.tagName);
                  if (!cleanTagName) return null;
                  const swatch = getTagColorSwatch(rec.color);
                  return (
                    <span
                      key={`${rec.tagId || cleanTagName}-${idx}`}
                      title={rec.reason}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] ${swatch.badge}`}
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${swatch.dot}`} aria-hidden="true" />
                      <span className="font-mono font-bold">{cleanTagName}</span>
                      <span className="text-[11px]">• {rec.reason}</span>
                      <CopyActionButton
                        text={cleanTagName}
                        syncToDock={false}
                        ariaLabel={`Copy taxonomy tag ${cleanTagName}`}
                        title={`Copy taxonomy tag ${cleanTagName}`}
                        className="compact-inline-chip min-h-[24px] px-1.5 py-0.5 rounded-full bg-white/85 hover:bg-white text-[#123c4d] cursor-pointer inline-flex items-center"
                        idleContent={<CopyIcon className="w-3 h-3" />}
                        copiedContent={<CheckIcon className="w-3 h-3 text-[#1d7a4d]" />}
                      />
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* 100-Tag Budget Guidance */}
          {budgetAdvice && (
            <p className="text-[11px] text-[#285d72] bg-white/60 rounded-xl px-2.5 py-1.5 border border-white/80 leading-snug">
              <span className="font-extrabold text-[#123c4d]">{budgetAdvice.headline}:</span>{' '}
              {budgetAdvice.detail}
            </p>
          )}
        </section>
      )}

      {/* 7. Event Search Strings */}
      {validRecipes.length > 0 && (
        <section
          className="space-y-2 pt-2.5 border-t border-white/75"
          aria-label="Event search strings"
        >
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c6c91]">
            🔍 Event Search Strings ({validRecipes.length})
          </p>
          <div className="space-y-2">
            {validRecipes.map((recipe, idx) => {
              const bareTagSuggestion = recipe.tagSuggestion
                ? stripLeadingHashes(recipe.tagSuggestion) || undefined
                : undefined;
              const isSelectAll = recipe.actionMode === 'select-all';
              const safeAccent =
                typeof recipe.accent === 'string' && VALID_RECIPE_ACCENTS.has(recipe.accent)
                  ? recipe.accent
                  : recipe.isTrash
                    ? 'rose'
                    : 'teal';

              return (
                <SearchRecipeCard
                  key={`${event.id}-${recipe.id ?? idx}-${idx}`}
                  badge={recipe.badge}
                  title={recipe.title}
                  tagSuggestion={bareTagSuggestion}
                  subtitle={recipe.subtitle}
                  searchString={recipe.query}
                  speciesIds={
                    Array.isArray(recipe.speciesIds) ? recipe.speciesIds : EMPTY_IDS
                  }
                  accent={safeAccent}
                  onLoadToBar={onLoadSearchString}
                  onSelectSpeciesInGrid={onSelectSpeciesInGrid}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                        isSelectAll
                          ? 'bg-emerald-100/90 text-[#1d7a4d] border-emerald-300'
                          : 'bg-amber-100/90 text-amber-900 border-amber-300'
                      }`}
                    >
                      {isSelectAll ? '✓ Select All' : '👁 Sort by # & Pick'}
                    </span>
                    {recipe.isTrash && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 text-[10px] font-extrabold">
                        🛡️ Transfer-Safe Cleanup
                      </span>
                    )}
                  </div>
                </SearchRecipeCard>
              );
            })}
          </div>
        </section>
      )}
    </article>
  );
}

export default React.memo(UpcomingEventCard);
