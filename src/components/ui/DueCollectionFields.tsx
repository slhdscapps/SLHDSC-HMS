import React from 'react';
import { formatCurrency, inputCls } from './Primitives';

export type DueSingleMode = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer';
export type DueModeChoice = DueSingleMode | 'Split';

export interface DueSplitEntry {
  mode: DueSingleMode;
  amount: string;
}

export interface DueSplitResolvedEntry {
  mode: DueSingleMode;
  amount: number;
}

export interface DueCollectionState {
  mode: DueModeChoice;
  amount: string;
  split: {
    cash: string;
    upi: string;
    card: string;
    bank: string;
  };
}

export const EMPTY_DUE_SPLIT = { cash: '', upi: '', card: '', bank: '' };

export function createInitialDueCollectionState(due: number, mode: DueModeChoice = 'Cash'): DueCollectionState {
  const cleanDue = Math.max(0, Number(due) || 0);
  return {
    mode,
    amount: cleanDue > 0 ? String(Number(cleanDue.toFixed(2))) : '',
    split: { ...EMPTY_DUE_SPLIT },
  };
}

export interface ResolvedDueCollection {
  collected: number;
  remaining: number;
  isPartial: boolean;
  isOver: boolean;
  modeLabel: string;
  splitEntries: DueSplitResolvedEntry[];
}

export function resolveDueCollection(totalDue: number, state: DueCollectionState): ResolvedDueCollection {
  const target = Math.max(0, Number((Number(totalDue) || 0).toFixed(2)));
  const posNum = (v: string) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  if (state.mode === 'Split') {
    const entries: DueSplitResolvedEntry[] = [];
    const cash = posNum(state.split.cash);
    const upi = posNum(state.split.upi);
    const card = posNum(state.split.card);
    const bank = posNum(state.split.bank);
    if (cash > 0) entries.push({ mode: 'Cash', amount: Number(cash.toFixed(2)) });
    if (upi > 0) entries.push({ mode: 'UPI', amount: Number(upi.toFixed(2)) });
    if (card > 0) entries.push({ mode: 'Card', amount: Number(card.toFixed(2)) });
    if (bank > 0) entries.push({ mode: 'Bank Transfer', amount: Number(bank.toFixed(2)) });

    const sum = Number(entries.reduce((s, e) => s + e.amount, 0).toFixed(2));
    const isOver = sum > target + 0.01;
    const rawRem = Math.max(0, Number((target - sum).toFixed(2)));
    const remaining = rawRem <= 0.01 ? 0 : rawRem;
    const modeLabel = entries.length === 1 ? entries[0].mode : 'Split';
    return {
      collected: sum,
      remaining,
      isPartial: sum > 0 && remaining > 0.01,
      isOver,
      modeLabel,
      splitEntries: entries,
    };
  }

  const raw = posNum(state.amount);
  const sum = Number(raw.toFixed(2));
  const isOver = sum > target + 0.01;
  const rawRem = Math.max(0, Number((target - sum).toFixed(2)));
  const remaining = rawRem <= 0.01 ? 0 : rawRem;
  return {
    collected: sum,
    remaining,
    isPartial: sum > 0 && remaining > 0.01,
    isOver,
    modeLabel: state.mode,
    splitEntries: sum > 0 ? [{ mode: state.mode, amount: Math.min(target, sum) }] : [],
  };
}

const DUE_MODES: Array<{ value: DueModeChoice; label: string }> = [
  { value: 'Cash', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'Card', label: 'Card' },
  { value: 'Bank Transfer', label: 'Bank' },
  { value: 'Split', label: 'Split' },
];

export function DueCollectionFields({
  totalDue,
  state,
  onChange,
  compact = false,
}: {
  totalDue: number;
  state: DueCollectionState;
  onChange: (next: DueCollectionState) => void;
  compact?: boolean;
}) {
  const target = Math.max(0, Number((Number(totalDue) || 0).toFixed(2)));
  const resolved = resolveDueCollection(target, state);

  const handleSelectMode = (nextMode: DueModeChoice) => {
    if (nextMode === state.mode) return;
    if (nextMode === 'Split') {
      const carryAmt = Number(state.amount) || 0;
      const clamped = carryAmt > 0 && carryAmt <= target ? carryAmt : 0;
      const prefill = { ...EMPTY_DUE_SPLIT };
      if (clamped > 0 && clamped < target) {
        if (state.mode === 'UPI') prefill.upi = String(clamped);
        else if (state.mode === 'Card') prefill.card = String(clamped);
        else if (state.mode === 'Bank Transfer') prefill.bank = String(clamped);
        else prefill.cash = String(clamped);
      }
      onChange({ ...state, mode: 'Split', split: prefill });
      return;
    }
    const carryFromSplit = state.mode === 'Split' ? resolved.collected : Number(state.amount) || 0;
    const nextAmt = carryFromSplit > 0 && carryFromSplit <= target ? String(carryFromSplit) : String(target);
    onChange({ mode: nextMode, amount: nextAmt, split: { ...EMPTY_DUE_SPLIT } });
  };

  const handleFullClick = () => {
    if (state.mode === 'Split') {
      const remaining = Math.max(0, Number((target - resolved.collected).toFixed(2)));
      if (remaining > 0) {
        const curCash = Number(state.split.cash) || 0;
        onChange({
          ...state,
          split: {
            ...state.split,
            cash: String(Number((curCash + remaining).toFixed(2))),
          },
        });
      }
      return;
    }
    onChange({ ...state, amount: String(target) });
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">Payment Mode</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleFullClick}
            className={`px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
              resolved.collected > 0 && resolved.remaining === 0 && !resolved.isOver
                ? 'bg-[#15803D] border-[#15803D] text-white'
                : 'bg-white dark:bg-[#1E293B] border-[#CBD5E1] dark:border-[#334155] text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/20'
            }`}
          >
            Full ({formatCurrency(target)})
          </button>
          <button
            type="button"
            onClick={() => {
              if (state.mode === 'Split') {
                onChange({ ...state, split: { ...EMPTY_DUE_SPLIT } });
              } else {
                onChange({ ...state, amount: '' });
              }
            }}
            className={`px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
              resolved.isPartial || resolved.collected === 0
                ? 'bg-[#B45309] border-[#B45309] text-white'
                : 'bg-white dark:bg-[#1E293B] border-[#CBD5E1] dark:border-[#334155] text-[#B45309] dark:text-[#FBBF24] hover:bg-[#FFFBEB] dark:hover:bg-[#D97706]/20'
            }`}
          >
            Partial Due
          </button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1">
        {DUE_MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            onClick={() => handleSelectMode(m.value)}
            className={`px-2 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
              state.mode === m.value
                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                : 'bg-white dark:bg-[#1E293B] border-[#E2E8F0] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1] hover:border-[#94A3B8] dark:hover:border-[#64748B]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {state.mode === 'Split' ? (
        <div className="rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] p-3 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#334155] dark:text-[#E2E8F0]">Split Payment Breakdown</span>
            <span className="font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
              Due: {formatCurrency(target)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                ['cash', 'Cash'],
                ['upi', 'UPI'],
                ['card', 'Card'],
                ['bank', 'Bank'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block">
                <span className="block text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">{label} (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0"
                  value={state.split[key]}
                  onChange={(e) =>
                    onChange({
                      ...state,
                      split: { ...state.split, [key]: e.target.value },
                    })
                  }
                  className={`${inputCls} py-1.5 text-xs font-mono`}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E2E8F0] dark:border-[#1E293B] text-[11px] font-mono tabular-nums">
            <span className={resolved.isOver ? 'text-[#B91C1C] dark:text-[#F87171] font-semibold' : 'text-[#15803D] dark:text-[#4ADE80] font-semibold'}>
              Collecting: {formatCurrency(resolved.collected)}
            </span>
            <span
              className={
                resolved.isOver
                  ? 'text-[#B91C1C] dark:text-[#F87171] font-semibold'
                  : resolved.remaining > 0
                    ? 'text-[#B45309] dark:text-[#FBBF24] font-semibold'
                    : 'text-[#0F766E] dark:text-[#2DD4BF] font-semibold'
              }
            >
              {resolved.isOver
                ? `Exceeds due by ${formatCurrency(resolved.collected - target)}`
                : resolved.remaining > 0
                  ? `Remaining Partial Due: ${formatCurrency(resolved.remaining)}`
                  : 'Settled in Full (₹0 left)'}
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
          <label className="block">
            <span className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1.5">
              Amount to Collect (INR)
              {resolved.isPartial && (
                <span className="ml-1.5 text-[10px] font-semibold text-[#B45309] dark:text-[#FBBF24]">· Partial</span>
              )}
            </span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={target}
              placeholder="Enter amount to collect"
              value={state.amount}
              onChange={(e) => onChange({ ...state, amount: e.target.value })}
              className={`${inputCls} font-mono`}
            />
          </label>
          <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-[#64748B] dark:text-[#94A3B8]">
              {resolved.isOver
                ? 'Exceeds Due'
                : resolved.remaining > 0
                  ? 'Remaining Due'
                  : 'Status'}
            </span>
            <span
              className={
                resolved.isOver
                  ? 'font-semibold text-[#B91C1C] dark:text-[#F87171]'
                  : resolved.remaining > 0
                    ? 'font-semibold text-[#B45309] dark:text-[#FBBF24]'
                    : 'font-semibold text-[#15803D] dark:text-[#4ADE80]'
              }
            >
              {resolved.isOver
                ? formatCurrency(resolved.collected - target)
                : resolved.remaining > 0
                  ? formatCurrency(resolved.remaining)
                  : 'Paid'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
