import React from 'react';
import {
  UPCOMING_CATEGORY_FILTERS,
  useUpcomingEventsController,
} from '../../controllers/events/useUpcomingEventsController';
import { TAG_PRESET_OPTIONS } from '../../models/events/eventTagGenerator';
import { buildRaidSimBossUrl } from '../../models/events/upcomingEventsModel';
import { PogoSearchInput } from '../shared/PogoDesignSystem';
import UpcomingEventCard from './UpcomingEventCard';

function formatSyncedTimestamp(isoString) {
  if (!isoString || typeof isoString !== 'string') return 'Offline Snapshot';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return 'Offline Snapshot';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return isoString.slice(0, 10);
  }
}

function formatCompanionCp(cp) {
  if (!cp || typeof cp !== 'object') return null;
  const hasMin = typeof cp.min === 'number' && Number.isFinite(cp.min) && cp.min > 0;
  const hasMax = typeof cp.max === 'number' && Number.isFinite(cp.max) && cp.max > 0;
  if (!hasMin && !hasMax) return null;
  if (hasMin && hasMax) {
    return cp.min === cp.max ? `CP ${cp.max}` : `CP ${cp.min}–${cp.max}`;
  }
  return `CP ${hasMax ? cp.max : cp.min}`;
}

function formatCompanionWeather(weatherList) {
  if (!Array.isArray(weatherList) || weatherList.length === 0) return '';
  return weatherList
    .filter((w) => typeof w === 'string' && w.trim().length > 0)
    .map((w) => w.trim().replace(/\b\w/g, (ch) => ch.toUpperCase()))
    .join(', ');
}

function UpcomingEventsPanel({
  pokemonList,
  tagMap,
  untaggedOnly,
  referenceDate,
  bufferMode,
  onLoadSearchString,
  onSelectSpeciesInGrid,
}) {
  const {
    panelRef,
    syncState,
    isLiveSynced,
    syncedAt,
    sourceLabel,
    windowStart,
    windowEnd,
    companionFeeds,
    totalWindowCounts,
    activeNow,
    upcoming14d,
    seasonLong,
    unscheduled,
    tagsByEventId,
    searchStringsByEventId,
    categoryFilter,
    setCategoryFilter,
    searchQuery,
    setSearchQuery,
    tagPreset,
    setTagPreset,
    showSeasonLong,
    setShowSeasonLong,
    handleSyncLive,
    handleDismissSyncMessage,
    handleResetToBundled,
    resetFilters,
  } = useUpcomingEventsController({
    pokemonList,
    tagMap,
    untaggedOnly,
    referenceDate,
    bufferMode,
  });

  const isSyncing = syncState.status === 'syncing';
  const hasActiveFilters = categoryFilter !== 'all' || searchQuery.trim().length > 0;
  const scheduledVisibleEvents = activeNow.length + upcoming14d.length + seasonLong.length;
  const isSeasonAutoExpanded =
    hasActiveFilters && activeNow.length === 0 && upcoming14d.length === 0;
  const isSeasonExpanded = showSeasonLong || isSeasonAutoExpanded;

  const raidsList = Array.isArray(companionFeeds?.raids)
    ? companionFeeds.raids.filter((item) => item && typeof item === 'object')
    : [];
  const researchList = Array.isArray(companionFeeds?.research)
    ? companionFeeds.research.filter((item) => item && typeof item === 'object')
    : [];
  const eggsList = Array.isArray(companionFeeds?.eggs)
    ? companionFeeds.eggs.filter((item) => item && typeof item === 'object')
    : [];
  const rocketList = Array.isArray(companionFeeds?.rocketLineups)
    ? companionFeeds.rocketLineups.filter((item) => item && typeof item === 'object')
    : [];

  return (
    <div ref={panelRef} className="pt-3.5 space-y-4 mwg-card-container mwg-touch-scope">
      {/* Top Control Bar */}
      <section className="pogo-summary-card p-3.5 space-y-3" aria-label="Upcoming events controls">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm sm:text-base font-extrabold uppercase tracking-wider text-[#0c6c91]">
                Upcoming Events &amp; Tag Hub
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[#dff4fb] text-[#0b698e] border border-[#0d7da8]/25 text-[10px] font-mono font-bold">
                {windowStart} → {windowEnd}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#285d72]">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                  isLiveSynced
                    ? 'bg-emerald-50 text-[#1d7a4d] border-emerald-300'
                    : 'bg-white/80 text-[#0b698e] border-[#bfeaf6]'
                }`}
              >
                {isLiveSynced ? '● Live Synced' : '📦 Bundled Snapshot'} •{' '}
                {formatSyncedTimestamp(syncedAt)}
              </span>
              <span>
                {totalWindowCounts.activeNow} live • {totalWindowCounts.upcoming14d} next 14d
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleSyncLive}
              className="pogo-pill-active px-4 py-2 text-xs uppercase font-extrabold disabled:opacity-50 cursor-pointer"
            >
              {isSyncing ? '⏳ Syncing...' : '🔄 Sync Live'}
            </button>
            {isLiveSynced && (
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleResetToBundled}
                className="compact-inline-chip pogo-pill min-h-[34px] px-3 py-1 text-[11px] font-bold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                Reset to Bundled
              </button>
            )}
          </div>
        </div>

        {syncState.message && (
          <div
            role={syncState.status === 'error' ? 'alert' : 'status'}
            className={`p-2.5 rounded-2xl text-[11px] font-bold border flex items-center justify-between gap-2 ${
              syncState.status === 'synced'
                ? 'bg-emerald-50 border-emerald-300 text-[#1d7a4d]'
                : syncState.status === 'error'
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <span className="min-w-0 break-words">{syncState.message}</span>
            <button
              type="button"
              onClick={handleDismissSyncMessage}
              aria-label="Dismiss sync notification"
              className="compact-inline-chip min-h-[26px] px-2 py-0.5 rounded-full bg-white/85 text-[#123c4d] text-[10px] font-extrabold shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Tag Style Preset Selector */}
        <div className="space-y-1">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#285d72]">
            Event Tag Preset
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {TAG_PRESET_OPTIONS.map((opt) => {
              const isSelected = tagPreset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setTagPreset(opt.id)}
                  className={`compact-inline-chip min-h-[32px] px-3 py-1 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                    isSelected ? 'pogo-pill-active' : 'pogo-pill'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] opacity-85">({opt.example})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Category Filters */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
          role="group"
          aria-label="Filter events by category"
        >
          {UPCOMING_CATEGORY_FILTERS.map((cat) => {
            const isSelected = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setCategoryFilter(cat.id)}
                className={`compact-inline-chip min-h-[32px] px-3 py-1 text-[11px] font-bold shrink-0 cursor-pointer inline-flex items-center gap-1 ${
                  isSelected ? 'pogo-pill-active' : 'pogo-pill'
                }`}
              >
                <span aria-hidden="true">{cat.icon}</span>
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <PogoSearchInput
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery('')}
          placeholder="Search events, featured Pokémon, moves, bonuses..."
          ariaLabel="Search upcoming events"
        />

        {hasActiveFilters && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] font-semibold text-[#285d72]">
            <span>
              Filtered results: {scheduledVisibleEvents + unscheduled.length} event
              {scheduledVisibleEvents + unscheduled.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="compact-inline-chip pogo-pill-active min-h-[30px] px-3 py-0.5 text-[11px] uppercase font-extrabold cursor-pointer shrink-0"
            >
              Reset Filters
            </button>
          </div>
        )}
      </section>

      {/* Section 1: Live Now */}
      {activeNow.length > 0 && (
        <section className="space-y-2.5" aria-label="Live Now events">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#1d7a4d] text-white text-[10px] font-extrabold uppercase tracking-wider">
                LIVE NOW
              </span>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#123c4d]">
                Live Now ({activeNow.length})
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-[#285d72]">Ending soonest first</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {activeNow.map((ev) => (
              <UpcomingEventCard
                key={ev.id}
                event={ev}
                tagSuggestions={tagsByEventId[ev.id]}
                searchRecipes={searchStringsByEventId[ev.id]}
                activeTagPreset={tagPreset}
                onSelectTagPreset={setTagPreset}
                onLoadSearchString={onLoadSearchString}
                onSelectSpeciesInGrid={onSelectSpeciesInGrid}
              />
            ))}
          </div>
        </section>
      )}

      {/* Section 2: Next 14 Days */}
      {upcoming14d.length > 0 && (
        <section className="space-y-2.5" aria-label="Next 14 Days events">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#0d7da8] text-white text-[10px] font-extrabold uppercase tracking-wider">
                UPCOMING
              </span>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#123c4d]">
                Next 14 Days ({upcoming14d.length})
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-[#285d72]">Starting soonest first</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {upcoming14d.map((ev) => (
              <UpcomingEventCard
                key={ev.id}
                event={ev}
                tagSuggestions={tagsByEventId[ev.id]}
                searchRecipes={searchStringsByEventId[ev.id]}
                activeTagPreset={tagPreset}
                onSelectTagPreset={setTagPreset}
                onLoadSearchString={onLoadSearchString}
                onSelectSpeciesInGrid={onSelectSpeciesInGrid}
              />
            ))}
          </div>
        </section>
      )}

      {/* Section 3: Season-Long & GO Pass (Collapsible; auto-expands when filters match only season-long) */}
      {seasonLong.length > 0 && (
        <section className="space-y-2.5" aria-label="Season-Long and GO Pass events">
          <div className="pogo-summary-card p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="font-display text-sm font-extrabold text-[#123c4d]">
                Season-Long &amp; GO Pass ({seasonLong.length})
              </h3>
              <p className="text-[11px] text-[#285d72] font-medium">
                Multi-week seasonal rotations kept compact so weekly highlights stay front and
                center.
              </p>
            </div>
            <button
              type="button"
              aria-expanded={isSeasonExpanded}
              disabled={isSeasonAutoExpanded && !showSeasonLong}
              onClick={() => setShowSeasonLong((prev) => !prev)}
              className="compact-inline-chip pogo-pill min-h-[34px] px-3.5 py-1 text-[11px] font-extrabold cursor-pointer disabled:opacity-80 disabled:cursor-default"
            >
              {isSeasonExpanded
                ? isSeasonAutoExpanded && !showSeasonLong
                  ? `Showing Filtered (${seasonLong.length})`
                  : 'Hide Season-Long'
                : `Show Season-Long (${seasonLong.length})`}
            </button>
          </div>

          {isSeasonExpanded && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {seasonLong.map((ev) => (
                <UpcomingEventCard
                  key={ev.id}
                  event={ev}
                  tagSuggestions={tagsByEventId[ev.id]}
                  searchRecipes={searchStringsByEventId[ev.id]}
                  activeTagPreset={tagPreset}
                  onSelectTagPreset={setTagPreset}
                  onLoadSearchString={onLoadSearchString}
                  onSelectSpeciesInGrid={onSelectSpeciesInGrid}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section 4: Schedule TBA */}
      {unscheduled.length > 0 && (
        <section className="space-y-2.5" aria-label="Schedule TBA events">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold uppercase tracking-wider">
                Schedule TBA
              </span>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#123c4d]">
                Schedule TBA ({unscheduled.length})
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-[#285d72]">
              Official start/end times pending
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {unscheduled.map((ev) => (
              <UpcomingEventCard
                key={ev.id}
                event={ev}
                tagSuggestions={tagsByEventId[ev.id]}
                searchRecipes={searchStringsByEventId[ev.id]}
                activeTagPreset={tagPreset}
                onSelectTagPreset={setTagPreset}
                onLoadSearchString={onLoadSearchString}
                onSelectSpeciesInGrid={onSelectSpeciesInGrid}
              />
            ))}
          </div>
        </section>
      )}

      {/* Empty State for Scheduled 14-Day Window */}
      {scheduledVisibleEvents === 0 && (
        <section className="pogo-glass-card p-6 text-center space-y-2.5">
          <p className="font-display text-base font-extrabold text-[#123c4d]">
            No active or upcoming events in this 14-day window
          </p>
          <p className="text-xs text-[#285d72] font-medium max-w-md mx-auto">
            {hasActiveFilters
              ? 'No scheduled events matched your active category filter or search text. Clear filters to view all scheduled events.'
              : `No events are scheduled between ${windowStart} and ${windowEnd}. Try syncing live data or adjusting the reference date in Age Options.${
                  unscheduled.length > 0
                    ? ` (${unscheduled.length} Schedule TBA event${unscheduled.length === 1 ? '' : 's'} with pending dates shown above.)`
                    : ''
                }`}
          </p>
          {hasActiveFilters && (
            <div>
              <button
                type="button"
                onClick={resetFilters}
                className="pogo-pill-active px-4 py-2 text-xs uppercase font-extrabold cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          )}
        </section>
      )}

      {/* Active Rotation Companion Drawer */}
      <section
        className="pogo-summary-card p-3.5 sm:p-4 mwg-accordion"
        aria-label="Active rotation companion feeds"
      >
        <details>
          <summary className="cursor-pointer font-display text-xs sm:text-sm font-extrabold text-[#0c6c91] flex flex-wrap items-center gap-2">
            <span>🧭 Active Rotation Companion Feeds</span>
            <span className="text-[11px] font-semibold text-[#285d72]">
              ⚔️ Raids ({companionFeeds?.raidsCount ?? raidsList.length}) • 🔬 Research (
              {companionFeeds?.researchCount ?? researchList.length}) • 🥚 Eggs (
              {companionFeeds?.eggsCount ?? eggsList.length}) • 🚀 Rocket (
              {companionFeeds?.rocketCount ?? rocketList.length})
            </span>
          </summary>

          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Current Raids */}
            <div className="pogo-glass-card p-3 space-y-2">
              <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#0c6c91]">
                ⚔️ Current Raids ({raidsList.length})
              </h4>
              {raidsList.length === 0 ? (
                <p className="text-[11px] text-[#285d72]">No active raids cached.</p>
              ) : (
                <ul className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {raidsList.map((raid, idx) => {
                    const normalCp = formatCompanionCp(raid.combatPower?.normal);
                    const boostedCp = formatCompanionCp(raid.combatPower?.boosted);
                    const weatherLabel = formatCompanionWeather(raid.boostedWeather);
                    const boostedPart = boostedCp
                      ? `⚡ ${boostedCp}${weatherLabel ? ` (${weatherLabel})` : ''}`
                      : weatherLabel
                        ? `⚡ ${weatherLabel}`
                        : null;
                    return (
                      <li
                        key={`comp-raid-${raid.tier}-${raid.name}-${idx}`}
                        className="text-[11px] flex flex-wrap items-center justify-between gap-1 border-b border-white/60 pb-1 last:border-b-0"
                      >
                        <span className="font-bold text-[#123c4d]">
                          {raid.name}
                          {raid.canBeShiny ? ' ✨' : ''}{' '}
                          <span className="text-[10px] font-medium text-[#285d72]">
                            ({raid.tier})
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-bold text-[#1b4d60]">
                          <span>{[normalCp, boostedPart].filter(Boolean).join(' • ')}</span>
                          {(() => {
                            const simUrl = buildRaidSimBossUrl(raid.name, raid.tier);
                            return simUrl ? (
                              <a
                                href={simUrl}
                                className="compact-inline-chip font-sans px-2 py-0.5 rounded-full bg-[#0b698e] text-white text-[11px] font-extrabold whitespace-nowrap"
                              >
                                ⚔️ Sim
                              </a>
                            ) : null;
                          })()}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Active Event Research */}
            <div className="pogo-glass-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#0c6c91]">
                  🔬 Active Event Research ({researchList.length})
                </h4>
                {researchList.length > 15 && (
                  <span className="text-[10px] font-semibold text-[#285d72]">
                    Showing 15 of {researchList.length}
                  </span>
                )}
              </div>
              {researchList.length === 0 ? (
                <p className="text-[11px] text-[#285d72]">No field research cached.</p>
              ) : (
                <ul className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {researchList.slice(0, 15).map((task, idx) => (
                    <li
                      key={`comp-res-${task.type}-${idx}`}
                      className="text-[11px] border-b border-white/60 pb-1 last:border-b-0"
                    >
                      <p className="font-bold text-[#123c4d]">
                        <span className="uppercase text-[11px] px-1.5 py-0.5 rounded bg-[#dff4fb] text-[#0b698e] mr-1">
                          {task.type || 'event'}
                        </span>
                        {task.text}
                      </p>
                      <p className="text-[10px] text-[#285d72]">
                        {(Array.isArray(task.rewards) ? task.rewards : [])
                          .filter((r) => r && typeof r === 'object')
                          .map((r) => `${r.name}${r.canBeShiny ? ' ✨' : ''}`)
                          .join(', ')}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Current Egg Pools */}
            <div className="pogo-glass-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#0c6c91]">
                  🥚 Current Egg Pools ({eggsList.length})
                </h4>
                {eggsList.length > 20 && (
                  <span className="text-[10px] font-semibold text-[#285d72]">
                    Showing 20 of {eggsList.length}
                  </span>
                )}
              </div>
              {eggsList.length === 0 ? (
                <p className="text-[11px] text-[#285d72]">No egg pools cached.</p>
              ) : (
                <ul className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {eggsList.slice(0, 20).map((egg, idx) => {
                    const cp = formatCompanionCp(egg.combatPower);
                    return (
                      <li
                        key={`comp-egg-${egg.eggType}-${egg.name}-${idx}`}
                        className="text-[11px] flex flex-wrap items-center justify-between gap-1 border-b border-white/60 pb-1 last:border-b-0"
                      >
                        <span className="font-bold text-[#123c4d]">
                          {egg.eggType ? `[${egg.eggType}] ` : ''}
                          {egg.name}
                          {egg.canBeShiny ? ' ✨' : ''}
                        </span>
                        <span className="text-[10px] font-semibold text-[#285d72]">
                          {[
                            egg.isAdventureSync ? 'Adventure Sync' : null,
                            egg.isGiftExchange ? 'Gift' : null,
                            egg.isRegional ? 'Regional' : null,
                            cp,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Team GO Rocket Lineups */}
            <div className="pogo-glass-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#0c6c91]">
                  🚀 Team GO Rocket Lineups ({rocketList.length})
                </h4>
                {rocketList.length > 15 && (
                  <span className="text-[10px] font-semibold text-[#285d72]">
                    Showing 15 of {rocketList.length}
                  </span>
                )}
              </div>
              {rocketList.length === 0 ? (
                <p className="text-[11px] text-[#285d72]">No Rocket lineups cached.</p>
              ) : (
                <ul className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {rocketList.slice(0, 15).map((lineup, idx) => {
                    const roleLabel = lineup.type || lineup.title || 'Rocket';
                    const encounters = [
                      ...(Array.isArray(lineup.firstPokemon) ? lineup.firstPokemon : []),
                      ...(Array.isArray(lineup.secondPokemon) ? lineup.secondPokemon : []),
                      ...(Array.isArray(lineup.thirdPokemon) ? lineup.thirdPokemon : []),
                    ].filter((p) => p && typeof p === 'object' && p.isEncounter);
                    return (
                      <li
                        key={`comp-rocket-${lineup.name}-${idx}`}
                        className="text-[11px] flex flex-wrap items-center justify-between gap-1 border-b border-white/60 pb-1 last:border-b-0"
                      >
                        <span className="font-bold text-[#123c4d]">
                          {lineup.name}{' '}
                          <span className="text-[10px] font-medium text-[#285d72]">
                            ({roleLabel})
                          </span>
                        </span>
                        {encounters.length > 0 && (
                          <span className="text-[10px] font-semibold text-[#1b4d60]">
                            {encounters
                              .map((p) => `${p.name}${p.canBeShiny ? ' ✨' : ''}`)
                              .join(', ')}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </details>
      </section>

      {/* Mandatory Persistent Attribution Footer */}
      <footer className="pogo-summary-card px-3.5 py-2.5 text-[11px] text-[#285d72] font-medium flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0">
          Event schedules &amp; rotation data powered by{' '}
          <a
            href="https://github.com/bigfoott/ScrapedDuck"
            target="_blank"
            rel="noopener noreferrer"
            className="font-extrabold text-[#0b698e] underline decoration-[#0d7da8]/50 hover:text-[#073b50]"
          >
            ScrapedDuck
          </a>{' '}
          sourced from{' '}
          <a
            href="https://leekduck.com"
            target="_blank"
            rel="noopener noreferrer"
            className="font-extrabold text-[#0b698e] underline decoration-[#0d7da8]/50 hover:text-[#073b50]"
          >
            LeekDuck.com
          </a>
          .
        </p>
        <span className="text-[10px] font-bold text-[#1b4d60] shrink-0">
          Source: {sourceLabel} • Offline-First PWA
        </span>
      </footer>
    </div>
  );
}

export default React.memo(UpcomingEventsPanel);
