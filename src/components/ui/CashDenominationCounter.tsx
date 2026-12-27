import React, { useMemo, useState } from 'react';
import { Banknote, RotateCcw } from 'lucide-react';
import { formatCurrency } from './Primitives';

const NOTE_DENOMS = [500, 200, 100, 50, 20, 10, 5] as const;

interface Props {
  expectedCash: number;
  onApplyCountedCash: (countedTotal: number, summaryText: string) => void;
  onChange?: (countedTotal: number, summaryText: string, hasCounts: boolean) => void;
}

export function CashDenominationCounter({ expectedCash, onApplyCountedCash, onChange }: Props) {
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [coinsAmt, setCoinsAmt] = useState<string>('');

  const { total, summaryText, hasCounts, variance } = useMemo(() => {
    let sum = 0;
    const parts: string[] = [];
    let any = false;

    for (const d of NOTE_DENOMS) {
      const n = Math.max(0, Math.floor(Number(counts[d]) || 0));
      if (n > 0) {
        any = true;
        sum += d * n;
        parts.push(`${d}x${n}`);
      }
    }
    const c = Math.max(0, Number(coinsAmt) || 0);
    if (c > 0) {
      any = true;
      sum += c;
      parts.push(`Coins:${c}`);
    }

    const totalNum = Number(sum.toFixed(2));
    const diff = Number((totalNum - expectedCash).toFixed(2));
    const varLabel =
      Math.abs(diff) < 0.01
        ? 'Exact'
        : diff > 0
          ? `Excess +₹${diff.toFixed(0)}`
          : `Short -₹${Math.abs(diff).toFixed(0)}`;
    const txt = any
      ? `Counted ₹${totalNum.toLocaleString('en-IN')} (${varLabel}) [${parts.join(', ')}]`
      : '';
    return { total: totalNum, summaryText: txt, hasCounts: any, variance: diff };
  }, [counts, coinsAmt, expectedCash]);

  const notifyChange = (nextCounts: Record<number, string>, nextCoins: string) => {
    let sum = 0;
    const parts: string[] = [];
    let any = false;
    for (const d of NOTE_DENOMS) {
      const n = Math.max(0, Math.floor(Number(nextCounts[d]) || 0));
      if (n > 0) {
        any = true;
        sum += d * n;
        parts.push(`${d}x${n}`);
      }
    }
    const c = Math.max(0, Number(nextCoins) || 0);
    if (c > 0) {
      any = true;
      sum += c;
      parts.push(`Coins:${c}`);
    }
    const totalNum = Number(sum.toFixed(2));
    const diff = Number((totalNum - expectedCash).toFixed(2));
    const varLabel =
      Math.abs(diff) < 0.01
        ? 'Exact'
        : diff > 0
          ? `Excess +₹${diff.toFixed(0)}`
          : `Short -₹${Math.abs(diff).toFixed(0)}`;
    const txt = any
      ? `Counted ₹${totalNum.toLocaleString('en-IN')} (${varLabel}) [${parts.join(', ')}]`
      : '';
    onChange?.(totalNum, txt, any);
  };

  const handleNoteChange = (denom: number, val: string) => {
    const next = { ...counts, [denom]: val };
    setCounts(next);
    notifyChange(next, coinsAmt);
  };

  const handleCoinsChange = (val: string) => {
    setCoinsAmt(val);
    notifyChange(counts, val);
  };

  const handleReset = () => {
    setCounts({});
    setCoinsAmt('');
    onChange?.(0, '', false);
  };

  return (
    <div className="rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A] p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
          <Banknote className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
          Physical Cash Count (Denominations)
        </div>
        <div className="flex items-center gap-2">
          {hasCounts && (
            <>
              <button
                type="button"
                onClick={() => onApplyCountedCash(total, summaryText)}
                className="px-2.5 py-1 rounded-md bg-[#0F766E] hover:bg-[#0D5F58] text-white text-[11px] font-medium cursor-pointer transition-colors"
              >
                Use Counted ({formatCurrency(total)})
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#CBD5E1] dark:border-[#334155] text-[11px] text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer"
                title="Clear cash count"
              >
                <RotateCcw className="w-3 h-3" /> Clear
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
        {NOTE_DENOMS.map((d) => {
          const n = Math.max(0, Math.floor(Number(counts[d]) || 0));
          return (
            <div key={d} className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg p-1.5">
              <label className="block text-[10px] font-mono font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1">
                ₹{d}
              </label>
              <input
                type="number"
                min={0}
                step={1}
                placeholder="0"
                value={counts[d] || ''}
                onChange={(e) => handleNoteChange(d, e.target.value)}
                className="w-full px-1.5 py-1 text-xs font-mono text-right rounded border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A] text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#0F766E]"
              />
              <div className="text-[10px] font-mono text-right text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums truncate">
                {n > 0 ? `₹${(d * n).toLocaleString('en-IN')}` : '—'}
              </div>
            </div>
          );
        })}
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg p-1.5">
          <label className="block text-[10px] font-mono font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1">
            Coins (₹)
          </label>
          <input
            type="number"
            min={0}
            step="1"
            placeholder="0"
            value={coinsAmt}
            onChange={(e) => handleCoinsChange(e.target.value)}
            className="w-full px-1.5 py-1 text-xs font-mono text-right rounded border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A] text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#0F766E]"
          />
          <div className="text-[10px] font-mono text-right text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums truncate">
            {Number(coinsAmt) > 0 ? `₹${Number(coinsAmt).toLocaleString('en-IN')}` : '—'}
          </div>
        </div>
      </div>

      {hasCounts && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E2E8F0] dark:border-[#1E293B] text-xs">
          <div className="text-[#475569] dark:text-[#CBD5E1]">
            Physical Counted:{' '}
            <span className="font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {formatCurrency(total)}
            </span>
          </div>
          <div
            className={`font-mono font-semibold tabular-nums ${
              Math.abs(variance) < 0.01
                ? 'text-[#047857] dark:text-[#34D399]'
                : variance > 0
                  ? 'text-[#0284C7] dark:text-[#38BDF8]'
                  : 'text-[#DC2626] dark:text-[#F87171]'
            }`}
          >
            {Math.abs(variance) < 0.01
              ? 'Exact Match (₹0 variance)'
              : variance > 0
                ? `Excess +${formatCurrency(variance)}`
                : `Cash Short -${formatCurrency(Math.abs(variance))}`}
          </div>
        </div>
      )}
    </div>
  );
}
