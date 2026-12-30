import React, { useMemo } from 'react';
import { validateSearchString } from '../../models/searchEngine';
import CopyActionButton from '../shared/CopyActionButton';
import { BuilderIcon, CheckIcon, CopyIcon } from '../shared/Icons';
import { TAG_COLOR_SWATCHES } from '../shared/tagColors';

function extractReferencedTags(step, resolvedTags) {
  if (!Array.isArray(resolvedTags) || resolvedTags.length === 0) return [];
  const haystack = `${step.action || ''} ${step.query || ''} ${(step.subQueries || [])
    .map((sq) => sq.query)
    .join(' ')}`.toLowerCase();

  const matches = [];
  const seen = new Set();
  for (const tag of resolvedTags) {
    if (!tag.enabled || !tag.name) continue;
    const lowerName = tag.name.trim().toLowerCase();
    if (!lowerName || seen.has(tag.id)) continue;
    if (haystack.includes(lowerName) || haystack.includes(`#${lowerName}`)) {
      seen.add(tag.id);
      matches.push(tag);
    }
  }
  return matches.slice(0, 6);
}

function ValidationBadge({ validation }) {
  const { valid, errors, warnings, charCount } = validation;
  const hasWarnings = warnings.length > 0;
  const charTone =
    charCount > 5000
      ? 'text-rose-800 border-rose-300 bg-rose-50'
      : charCount > 4000
        ? 'text-amber-900 border-amber-300 bg-amber-50'
        : 'text-[#0b698e] border-[#0d7da8]/25 bg-[#e6f6fc]';

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className={`px-2 py-0.5 rounded-full border font-mono font-bold ${charTone}`}>
        {charCount.toLocaleString()} chars
      </span>
      {!valid ? (
        <span
          className="px-2 py-0.5 rounded-full border border-rose-300 bg-rose-100 text-rose-800 font-extrabold"
          title={errors.map((e) => e.message).join(' | ')}
        >
          {errors.length} {errors.length === 1 ? 'Error' : 'Errors'}
        </span>
      ) : hasWarnings ? (
        <span
          className="px-2 py-0.5 rounded-full border border-amber-300 bg-amber-100 text-amber-900 font-extrabold"
          title={warnings.map((w) => w.message).join(' | ')}
        >
          {warnings.length} {warnings.length === 1 ? 'Warning' : 'Warnings'}
        </span>
      ) : (
        <span className="px-2 py-0.5 rounded-full border border-emerald-300 bg-emerald-50 text-[#1d7a4d] font-extrabold">
          Verified ✓
        </span>
      )}
    </div>
  );
}

export function QueryActionRow({
  copyKey,
  query,
  isTrash = false,
  onLoadQuery,
  onCopied,
  compact = false,
}) {
  const validation = useMemo(
    () => validateSearchString(query, { isTrashContext: isTrash }),
    [query, isTrash]
  );

  return (
    <div className="space-y-2">
      <div
        className={`rounded-2xl bg-[#073b50] border ${
          !validation.valid
            ? 'border-rose-400 ring-1 ring-rose-400/50'
            : isTrash
              ? 'border-amber-300/80'
              : 'border-[#0d7da8]/40'
        } ${compact ? 'p-2.5' : 'p-3'} shadow-inner`}
      >
        <code className="block font-mono text-xs sm:text-[13px] text-[#dff6fc] break-all leading-relaxed max-h-28 overflow-y-auto font-bold">
          {query || '—'}
        </code>
      </div>

      {(!validation.valid || validation.warnings.length > 0) && (
        <div className="space-y-1">
          {validation.errors.map((err, idx) => (
            <p
              key={`e-${idx}`}
              role="alert"
              className="text-xs text-rose-800 bg-rose-50 border border-rose-300 rounded-xl px-2.5 py-1.5 font-semibold"
            >
              {err.message}
            </p>
          ))}
          {validation.warnings.map((warn, idx) => (
            <p
              key={`w-${idx}`}
              className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-2.5 py-1.5 font-semibold"
            >
              {warn.message}
            </p>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <ValidationBadge validation={validation} />
        <div className="flex items-center gap-2.5">
          {/* Capture copy event bubbling to record "Last Copied" step anchor */}
          <span
            onClickCapture={() => {
              if (query && onCopied) onCopied();
            }}
            className="inline-flex"
          >
            <CopyActionButton
              text={query}
              ariaLabel={`Copy search string ${copyKey}`}
              className={`compact-inline-chip min-h-[40px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-extrabold transition-all border shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed ${
                isTrash
                  ? 'bg-amber-400 hover:bg-amber-500 text-[#123c4d] border-white'
                  : 'bg-[#0d7da8] hover:bg-[#0b698e] text-white border-white/85'
              }`}
              idleContent={
                <>
                  <CopyIcon />
                  <span>{isTrash ? 'Copy Purge' : 'Copy'}</span>
                </>
              }
              copiedContent={
                <>
                  <CheckIcon />
                  <span>Copied</span>
                </>
              }
            />
          </span>
          {typeof onLoadQuery === 'function' && (
            <button
              type="button"
              onClick={() => onLoadQuery(query)}
              disabled={!query}
              className="compact-inline-chip min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-extrabold bg-white hover:bg-[#e6f6fc] text-[#0b698e] border border-[#0d7da8]/30 shadow-2xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label={`Load search string ${copyKey} in Builder`}
            >
              <BuilderIcon />
              <span>Load in Builder</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TriageStepCard({
  step,
  resolvedTags,
  onLoadQuery,
  isDone = false,
  isLastCopied = false,
  onToggleDone,
  onStepCopied,
  compact = false,
}) {
  const referencedTags = useMemo(
    () => extractReferencedTags(step, resolvedTags),
    [step, resolvedTags]
  );

  return (
    <article
      className={`pogo-glass-card transition-colors ${
        isLastCopied
          ? 'ring-2 ring-[#0d7da8]'
          : step.isTrash
            ? 'ring-2 ring-amber-400/80'
            : ''
      } ${isDone ? 'bg-emerald-50/90' : ''} ${compact ? 'p-3.5' : 'p-4 sm:p-5'} space-y-3`}
    >
      {step.isTrash && (
        <div className="px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold inline-flex items-center gap-1.5">
          <span aria-hidden="true">🛡️</span>
          <span>Transfer-Safe Purge — Verify !# &amp; !favorite before transferring</span>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span
            className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-extrabold tracking-wide shadow-2xs ${
              step.isTrash ? 'bg-amber-400 text-[#123c4d]' : 'bg-[#0d7da8] text-white'
            }`}
          >
            {step.id}
          </span>
          <div className="min-w-0">
            <h4 className="font-display text-sm sm:text-base font-extrabold text-[#123c4d] leading-snug">
              {step.title}
            </h4>
            {step.action && (
              <p className="text-xs sm:text-[13px] text-[#285d72] mt-1 leading-relaxed font-medium">
                {step.action}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {isLastCopied && (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#0b698e] text-white">
              Last Copied
            </span>
          )}
          {typeof onToggleDone === 'function' && (
            <button
              type="button"
              onClick={() => onToggleDone(step.id)}
              aria-pressed={isDone}
              aria-label={`Mark step ${step.id} ${isDone ? 'not done' : 'done'}`}
              className={`compact-inline-chip min-h-[36px] px-3 py-1 rounded-full text-[11px] font-extrabold border cursor-pointer transition-colors ${
                isDone
                  ? 'bg-[#1d7a4d] text-white border-white'
                  : 'bg-white hover:bg-[#e6f6fc] text-[#1b4d60] border-[#0d7da8]/25'
              }`}
            >
              {isDone ? '✓ Done' : 'Mark Done'}
            </button>
          )}
        </div>
      </div>

      {referencedTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#285d72] mr-0.5">
            Tags:
          </span>
          {referencedTags.map((tag) => {
            const swatch = TAG_COLOR_SWATCHES[tag.color] || TAG_COLOR_SWATCHES.grey;
            return (
              <span
                key={tag.id}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border ${swatch.badge}`}
              >
                <span className={`w-2 h-2 rounded-full ${swatch.dot}`} aria-hidden="true" />
                <span>#{tag.name.trim().toLowerCase()}</span>
              </span>
            );
          })}
        </div>
      )}

      <QueryActionRow
        copyKey={step.id}
        query={step.query}
        isTrash={step.isTrash}
        onLoadQuery={onLoadQuery}
        onCopied={() => onStepCopied?.(step.id)}
        compact={compact}
      />

      {Array.isArray(step.subQueries) && step.subQueries.length > 0 && (
        <div className="pt-3 mt-2 border-t border-[#0d7da8]/15 space-y-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0c6c91]">
            Companion Queries
          </div>
          {step.subQueries.map((sub, index) => {
            const subIsTrash = sub.isTrash !== undefined ? sub.isTrash : step.isTrash;
            return (
              <div
                key={`${step.id}-sub-${index}`}
                className="rounded-2xl bg-[#eef9fd]/90 border border-white p-3 space-y-2 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-[#123c4d]">{sub.label}</div>
                  {subIsTrash && (
                    <span className="text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400 text-[#123c4d]">
                      Purge
                    </span>
                  )}
                </div>
                <QueryActionRow
                  copyKey={`${step.id}-sub-${index}`}
                  query={sub.query}
                  isTrash={subIsTrash}
                  onLoadQuery={onLoadQuery}
                  onCopied={() => onStepCopied?.(step.id)}
                  compact
                />
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

export default React.memo(TriageStepCard);
