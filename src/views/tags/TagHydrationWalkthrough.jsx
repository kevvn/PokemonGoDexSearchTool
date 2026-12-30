import React from 'react';
import { useArmedConfirm } from '../../controllers/useArmedConfirm';
import { CORE_TAGS } from '../../models/tagModel';
import CopyActionButton from '../shared/CopyActionButton';
import { BuilderIcon, CheckIcon, ChevronIcon, CopyIcon, ResetIcon } from '../shared/Icons';

function TagHydrationWalkthrough({
  colorSwatches,
  walkthroughOpen,
  onToggleWalkthrough,
  hydrationStagesGrouped,
  enabledHydrationSteps,
  completedHydrationCount,
  hydrationPct,
  checkedTags,
  eventYearScope = 'ALL',
  availableEventYears = [],
  onSelectEventYear,
  onToggleCheckedTag,
  onResetProgress,
  onLoadQuery,
}) {
  const [confirmReset, handleResetChecklistClick] = useArmedConfirm(onResetProgress);

  return (
    <section
      aria-label={`Quick-Hydrate Your Box (${CORE_TAGS.length}-Tag Walkthrough)`}
      className="pogo-summary-card overflow-hidden border border-[#0d7da8]/25"
    >
      <button
        type="button"
        onClick={onToggleWalkthrough}
        aria-expanded={walkthroughOpen}
        className="w-full px-4 py-3.5 sm:px-5 bg-gradient-to-r from-[#dff5fc]/95 via-[#e8f8fd]/90 to-[#e3f7ee]/85 hover:from-[#d4f0fa] hover:to-[#d8f3e6] transition-colors flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-sm sm:text-base font-extrabold text-[#0b698e] uppercase tracking-wide">
              Quick-Hydrate Your Box ({CORE_TAGS.length}-Tag Walkthrough)
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-white/95 text-[#1d7a4d] border border-[#1d7a4d]/35 shadow-2xs">
              {completedHydrationCount} / {enabledHydrationSteps.length} Done ({hydrationPct}%)
            </span>
          </div>
          <p className="text-xs text-[#285d72] font-medium">
            Run Stages 1 → 6 top-to-bottom: each{' '}
            <code className="font-mono font-bold text-[#0b698e]">!#</code> query automatically
            skips Pokémon you already tagged in earlier stages.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-block w-24 h-2 rounded-full bg-white/90 border border-[#0d7da8]/20 overflow-hidden">
            <span
              className="block h-full bg-[#1d7a4d] transition-all duration-300 motion-reduce:transition-none"
              style={{ width: `${hydrationPct}%` }}
            />
          </span>
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase bg-white/95 text-[#0b698e] border border-[#0d7da8]/30 shadow-2xs">
            <span>{walkthroughOpen ? 'Hide' : 'Open'}</span>
            <ChevronIcon open={walkthroughOpen} className="w-3.5 h-3.5" />
          </span>
        </div>
      </button>

      {walkthroughOpen && (
        <div className="p-4 sm:p-5 space-y-4 bg-white/55 border-t border-white/85">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#285d72]">
            <p className="font-medium">
              Check the <strong className="text-[#1d7a4d]">✓ Select All</strong> vs{' '}
              <strong className="text-amber-900">👁 Sort by # &amp; Pick</strong> badge before
              applying each tag in Pokémon GO.
            </p>
            {completedHydrationCount > 0 && (
              <button
                type="button"
                onClick={handleResetChecklistClick}
                className={`compact-inline-chip min-h-[36px] inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-extrabold border cursor-pointer ${
                  confirmReset
                    ? 'bg-rose-600 text-white border-white shadow-sm'
                    : 'text-[#0b698e] bg-white hover:bg-[#e6f6fc] border-[#0d7da8]/30'
                }`}
              >
                <ResetIcon className="w-3 h-3" />
                <span>{confirmReset ? 'Confirm Reset?' : 'Reset Checklist'}</span>
              </button>
            )}
          </div>

          <div className="space-y-3.5">
            {hydrationStagesGrouped.map((stage) => {
              const stageEnabled = stage.steps.filter((s) => s.enabled);
              const stageDone = stageEnabled.filter((s) => Boolean(checkedTags[s.tagId])).length;

              return (
                <div
                  key={stage.id}
                  className="pogo-glass-card overflow-hidden border border-[#0d7da8]/20"
                >
                  <div className="px-3.5 py-2.5 bg-[#dff5fc]/75 border-b border-white/85 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-xs sm:text-sm font-extrabold text-[#0b698e] uppercase tracking-wide">
                        {stage.title}
                      </h3>
                      <p className="text-[11px] text-[#285d72] font-medium">{stage.subtitle}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {stage.id === 'stage_1_events' && typeof onSelectEventYear === 'function' && (
                        <div
                          className="flex items-center gap-1"
                          role="group"
                          aria-label="Filter Stage 1 event queries by year"
                        >
                          {['ALL', ...availableEventYears].map((yr) => {
                            const yrVal = String(yr);
                            const active = eventYearScope === yrVal;
                            return (
                              <button
                                key={yrVal}
                                type="button"
                                onClick={() => onSelectEventYear(yrVal)}
                                className={`compact-inline-chip min-h-[30px] px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase cursor-pointer border transition-colors ${
                                  active
                                    ? 'bg-[#7c52b5] text-white border-white shadow-2xs'
                                    : 'bg-white text-[#5d3696] border-purple-300 hover:bg-purple-50'
                                }`}
                              >
                                {yrVal === 'ALL' ? 'All Years' : yrVal}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-white/95 text-[#1b4d60] border border-white shadow-2xs shrink-0">
                        {stageDone}/{stageEnabled.length}
                      </span>
                    </div>
                  </div>

                  <ol className="divide-y divide-[#0d7da8]/15">
                    {stage.steps.map((step) => {
                      const swatch = colorSwatches[step.color] || colorSwatches.grey;
                      const isChecked = Boolean(checkedTags[step.tagId]);

                      return (
                        <li
                          key={step.tagId}
                          className={`px-3.5 py-3 flex flex-col gap-2.5 transition-colors ${
                            !step.enabled
                              ? 'bg-[#e6f6fc]/50'
                              : isChecked
                                ? 'bg-emerald-50/85'
                                : 'hover:bg-white/60'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex items-center gap-2.5 min-w-0 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!step.enabled}
                                onChange={() => onToggleCheckedTag(step.tagId)}
                                aria-label={`Mark ${step.tagName} hydrated`}
                                className="h-5 w-5 rounded border-[#0d7da8]/40 text-[#1d7a4d] focus:ring-[#0d7da8] cursor-pointer disabled:cursor-not-allowed"
                              />
                              <span className="font-mono text-xs font-extrabold text-[#0b698e] w-6 shrink-0">
                                {String(step.stepNumber).padStart(2, '0')}.
                              </span>
                              <span
                                className={`text-xs sm:text-sm font-extrabold truncate ${
                                  isChecked ? 'line-through text-[#1d7a4d]' : 'text-[#123c4d]'
                                }`}
                              >
                                {step.tagName}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${swatch.badge}`}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${swatch.dot}`}
                                  aria-hidden="true"
                                />
                                <span>{swatch.label}</span>
                              </span>
                              {step.optional && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold uppercase bg-white text-[#285d72] border border-[#0d7da8]/20">
                                  {step.enabled ? 'Optional' : 'Off'}
                                </span>
                              )}
                            </label>

                            <CopyActionButton
                              text={step.tagName}
                              syncToDock={false}
                              ariaLabel={`Copy bare tag name ${step.tagName}`}
                              title="Copy bare tag name (no #) for PoGO tag creation"
                              className="compact-inline-chip min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-white hover:bg-[#e6f6fc] text-[#0b698e] border border-[#0d7da8]/30 cursor-pointer"
                              idleContent={
                                <>
                                  <CopyIcon className="w-3 h-3" />
                                  <span>Copy Name</span>
                                </>
                              }
                              copiedContent={
                                <>
                                  <CheckIcon className="w-3 h-3" />
                                  <span>Copied</span>
                                </>
                              }
                            />
                          </div>

                          <div className="pl-2 sm:pl-9 space-y-2">
                            {step.queries.map((q) => {
                              const isSelectAll = q.actionMode === 'select-all';
                              const showLabel = step.queries.length > 1;
                              return (
                                <div key={q.id} className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold border ${
                                        isSelectAll
                                          ? 'bg-emerald-100 text-[#1d7a4d] border-emerald-300'
                                          : 'bg-amber-100 text-amber-900 border-amber-300'
                                      }`}
                                    >
                                      {isSelectAll ? '✓ Select All' : '👁 Sort by # & Pick'}
                                    </span>
                                    <CopyActionButton
                                      text={q.query}
                                      ariaLabel={`Copy walkthrough query ${q.label} for ${step.tagName}`}
                                      title={q.query}
                                      className={`compact-inline-chip min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold border shadow-2xs transition-colors ${
                                        q.isSecondary
                                          ? 'bg-white hover:bg-[#e6f6fc] text-[#0b698e] border-[#0d7da8]/35'
                                          : 'bg-[#0d7da8] hover:bg-[#0b698e] text-white border-white/85'
                                      }`}
                                      idleContent={
                                        <>
                                          <CopyIcon />
                                          <span>{showLabel ? `Copy ${q.label}` : 'Copy'}</span>
                                        </>
                                      }
                                      copiedContent={
                                        <>
                                          <CheckIcon />
                                          <span>Copied</span>
                                        </>
                                      }
                                    />

                                    {typeof onLoadQuery === 'function' && (
                                      <button
                                        type="button"
                                        onClick={() => onLoadQuery(q.query)}
                                        className="compact-inline-chip min-h-[36px] inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-extrabold bg-white hover:bg-[#e6f6fc] text-[#0b698e] border border-[#0d7da8]/30 cursor-pointer"
                                        aria-label={`Load walkthrough query ${q.label} for ${step.tagName} in Builder`}
                                        title="Load in Pokédex Builder"
                                      >
                                        <BuilderIcon />
                                        <span>Builder</span>
                                      </button>
                                    )}
                                  </div>
                                  {q.note && (
                                    <p className="text-[11px] text-[#285d72] font-medium pl-1">
                                      Tip: {q.note}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

export default React.memo(TagHydrationWalkthrough);
