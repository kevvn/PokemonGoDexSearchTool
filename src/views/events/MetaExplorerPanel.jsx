import React, { useMemo } from 'react';
import { useMetaExplorerController } from '../../controllers/events/useMetaExplorerController';
import { TYPES, compressIdRanges } from '../../models/searchEngine';
import { getPixelSpriteUrl } from '../../models/spriteUrls';
import { PogoSearchInput, PogoTypeIcon } from '../shared/PogoDesignSystem';
import PokemonSprite from '../shared/PokemonSprite';
import EventCopyChip from './EventCopyChip';

const LEAGUE_TABS = [
  { id: 'great_league', label: '🔵 Great (1500)' },
  { id: 'ultra_league', label: '🟡 Ultra (2500)' },
  { id: 'master_league', label: '🟣 Master' },
  { id: 'pve', label: '🔥 Raid Attacker' },
];

function MetaExplorerPanel({ pokemonList }) {
  const {
    panelRef,
    metaCache,
    metaSets,
    metaSyncState,
    handleSyncMeta,
    dismissSyncMessage,
    activeMetaLeagueTab,
    setActiveMetaLeagueTab,
    metaSearchFilter,
    setMetaSearchFilter,
    includeTaggedKeepers,
    setIncludeTaggedKeepers,
    pveTypeFilter,
    setPveTypeFilter,
  } = useMetaExplorerController({ pokemonList });

  const prefix = includeTaggedKeepers ? '' : '!#&';
  const isSyncing = metaSyncState.status === 'syncing';

  const filteredEntries = useMemo(() => {
    const rawEntries =
      activeMetaLeagueTab === 'pve'
        ? metaCache.pve.entries
        : metaCache.pvp[activeMetaLeagueTab]?.entries || [];

    const q = metaSearchFilter.trim().toLowerCase();
    return rawEntries.filter((item) => {
      if (activeMetaLeagueTab === 'pve' && pveTypeFilter !== 'all') {
        const roleLower = (item.type || item.role || '').toLowerCase();
        if (!roleLower.includes(pveTypeFilter)) return false;
      }
      if (!q) return true;
      const nameMatch = (item.speciesName || item.species || item.name || '').toLowerCase().includes(q);
      const moveMatch =
        (item.fastMove || '').toLowerCase().includes(q) ||
        (item.chargedMoves || []).some((m) => m.toLowerCase().includes(q));
      const typeMatch = (item.type || item.role || '').toLowerCase().includes(q);
      return nameMatch || moveMatch || typeMatch || String(item.dexId).includes(q);
    });
  }, [activeMetaLeagueTab, metaCache, metaSearchFilter, pveTypeFilter]);

  const top6Query = useMemo(() => {
    const topIds = new Set();
    let count = 0;
    for (const item of filteredEntries) {
      const base = item.dexId;
      if (!Number.isInteger(base)) continue;
      if (!topIds.has(base)) {
        topIds.add(base);
        count += 1;
      }
      if (count >= 6) break;
    }
    const range = compressIdRanges(Array.from(topIds));
    return range ? `${prefix}${range}` : '';
  }, [filteredEntries, prefix]);

  return (
    <div ref={panelRef} className="pt-3.5 space-y-3">
      <div className="pogo-summary-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm sm:text-base font-extrabold uppercase tracking-wider text-[#0c6c91]">
              PvPoke Top 100 &amp; DialgaDex Raiders
            </h3>
            <p className="text-xs text-[#285d72] font-medium">
              {metaSets.allProtectedMetaIds.length} protected meta/regional IDs •{' '}
              {metaSets.strictNonMetaIds.length} strict non-meta IDs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/raid-sim/"
              className="pogo-pill px-3.5 py-2 text-xs uppercase font-extrabold text-[#0b698e] ring-1 ring-[#0d7da8]/30 whitespace-nowrap"
            >
              ⚔️ Solo Raid Sim (181 Bosses)
            </a>
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleSyncMeta}
              className="pogo-pill-active px-4 py-2 text-xs uppercase disabled:opacity-50 cursor-pointer"
            >
              {isSyncing ? '⏳ Syncing...' : '🔄 Sync Live'}
            </button>
          </div>
        </div>

        {metaSyncState.message && (
          <div
            role={metaSyncState.status === 'error' ? 'alert' : 'status'}
            className={`p-2.5 rounded-2xl text-xs font-bold border flex items-center justify-between gap-2 ${
              metaSyncState.status === 'synced'
                ? 'bg-emerald-50 border-emerald-300 text-[#1d7a4d]'
                : metaSyncState.status === 'error'
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <span className="min-w-0 break-words">{metaSyncState.message}</span>
            <button
              type="button"
              onClick={dismissSyncMessage}
              aria-label="Dismiss meta sync notification"
              className="compact-inline-chip px-2.5 py-0.5 rounded-full bg-white text-[#123c4d] text-[11px] font-extrabold shrink-0 cursor-pointer border border-[#0d7da8]/20"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Meta league selector"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
          >
            {LEAGUE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={activeMetaLeagueTab === t.id}
                onClick={() => setActiveMetaLeagueTab(t.id)}
                className={`compact-inline-chip min-h-[34px] px-3 py-1 text-[11px] uppercase shrink-0 cursor-pointer ${
                  activeMetaLeagueTab === t.id ? 'pogo-pill-active' : 'pogo-pill'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={includeTaggedKeepers}
            onClick={() => setIncludeTaggedKeepers((v) => !v)}
            className={`compact-inline-chip min-h-[34px] px-3 py-1 text-[11px] font-extrabold cursor-pointer ${
              includeTaggedKeepers ? 'pogo-pill-active' : 'pogo-pill'
            }`}
          >
            {includeTaggedKeepers ? '✓ Including Tagged Keepers' : '!# Untagged Only'}
          </button>
        </div>

        {activeMetaLeagueTab === 'pve' && (
          <div className="space-y-2">
            <div
              role="group"
              aria-label="Filter raid attackers by type"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
            >
              <button
                type="button"
                aria-pressed={pveTypeFilter === 'all'}
                onClick={() => setPveTypeFilter('all')}
                className={`compact-inline-chip min-h-[32px] px-3 py-1 text-[11px] font-extrabold uppercase shrink-0 cursor-pointer ${
                  pveTypeFilter === 'all' ? 'pogo-pill-active' : 'pogo-pill'
                }`}
              >
                All Types
              </button>
              {TYPES.map((typeName) => {
                const active = pveTypeFilter === typeName;
                return (
                  <button
                    key={typeName}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPveTypeFilter(typeName)}
                    className={`compact-inline-chip inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-extrabold capitalize border-2 shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#0d7da8] text-white border-white shadow-sm'
                        : 'bg-white text-[#1b4d60] border-white hover:bg-[#e6f6fc]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full inline-flex items-center justify-center bg-type-${typeName}`}
                    >
                      <PogoTypeIcon type={typeName} className="w-2.5 h-2.5" />
                    </span>
                    <span>{typeName}</span>
                  </button>
                );
              })}
            </div>

            {top6Query && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="text-xs font-semibold text-[#285d72]">
                  Paste the top 6 filtered raiders straight into a PoGO raid lobby:
                </span>
                <EventCopyChip
                  label="📋 Copy Top 6 Counters"
                  text={top6Query}
                  ariaLabel="Copy top 6 filtered raid counters search string"
                  variant="emerald"
                />
              </div>
            )}
          </div>
        )}

        <PogoSearchInput
          value={metaSearchFilter}
          onChange={(e) => setMetaSearchFilter(e.target.value)}
          onClear={() => setMetaSearchFilter('')}
          placeholder="Search species, type, or move..."
          ariaLabel="Filter ranked meta Pokémon"
        />
      </div>

      {/* Empty Search State */}
      {filteredEntries.length === 0 ? (
        <div className="pogo-glass-card p-6 text-center space-y-2">
          <p className="font-display text-sm font-extrabold text-[#123c4d]">
            No ranked Pokémon match your filter
          </p>
          <div className="flex justify-center gap-2">
            {metaSearchFilter && (
              <button
                type="button"
                onClick={() => setMetaSearchFilter('')}
                className="pogo-pill-active px-4 py-1.5 text-xs uppercase cursor-pointer"
              >
                Clear Search
              </button>
            )}
            {pveTypeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setPveTypeFilter('all')}
                className="pogo-pill px-4 py-1.5 text-xs uppercase cursor-pointer"
              >
                All Types
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredEntries.map((item, idx) => {
            const displayName = item.speciesName || item.species || item.name || `#${item.dexId}`;
            const roleOrType = item.type || item.role || '';
            const famRange = compressIdRanges(item.familyIds || [item.dexId]);
            const quickString =
              activeMetaLeagueTab === 'great_league' || activeMetaLeagueTab === 'ultra_league'
                ? `${prefix}${famRange}&0-1attack&3-4defense&3-4hp`
                : activeMetaLeagueTab === 'pve'
                  ? `${prefix}${famRange}`
                  : `${prefix}${famRange}&3*,4*`;

            return (
              <div
                key={`${activeMetaLeagueTab}-${item.speciesId || displayName}-${item.rank || idx}`}
                className="pogo-glass-card p-2.5 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <PokemonSprite
                    src={getPixelSpriteUrl(item.dexId)}
                    alt={displayName}
                    width={40}
                    height={40}
                    className="w-10 h-10 object-contain pogo-dex-tile p-0.5 shrink-0"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-xs font-black text-[#0b698e]">
                        {item.rank ? `#${item.rank}` : item.tier}
                      </span>
                      <span className="font-display text-xs font-extrabold text-[#123c4d] truncate">
                        {displayName}
                      </span>
                      {item.tier && activeMetaLeagueTab === 'pve' && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-mono text-[11px] font-black border border-rose-200 leading-none">
                          {item.tier}
                        </span>
                      )}
                      {roleOrType && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#dff4fb] text-[#0b698e] text-[11px] font-extrabold leading-none">
                          {roleOrType}
                        </span>
                      )}
                      {item.isLegacyMove && (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-extrabold leading-none">
                          Elite TM
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-semibold text-[#285d72] truncate">
                      {item.fastMove}
                      {item.chargedMoves?.length > 0 ? ` + ${item.chargedMoves.join(' / ')}` : ''}
                    </div>
                    {activeMetaLeagueTab === 'pve' &&
                      (item.edps || item.partyPower || item.notes) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono font-bold text-[#1b4d60]">
                          {typeof item.edps === 'number' && <span>eDPS {item.edps}</span>}
                          {item.partyPower && (
                            <span className="text-[#5d3696]">PP: {item.partyPower}</span>
                          )}
                          {item.notes && (
                            <span className="font-sans font-semibold text-[#285d72] truncate">
                              • {item.notes}
                            </span>
                          )}
                        </div>
                      )}
                  </div>
                </div>

                <EventCopyChip
                  label="COPY"
                  text={quickString}
                  ariaLabel={`Copy search string for ${displayName}`}
                  variant="teal"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default React.memo(MetaExplorerPanel);
