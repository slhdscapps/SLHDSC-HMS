import React from 'react';
import { PaymentEntry, SplitPayment } from '../../lib/types';
import { formatCurrency, inputCls } from './Primitives';

export type PaymentModeChoice = 'Cash' | 'PhonePe' | 'DMK Account' | 'Split' | 'Due';
export type PaymentStatusChoice = 'Paid' | 'Partial' | 'Due';

export interface SplitDraft {
  cash: string;
  phonepe: string;
  dmk: string;
}

export interface PaymentEntryState {
  mode: PaymentModeChoice;
  statusChoice?: PaymentStatusChoice;
  received: string;
  split: SplitDraft;
}

export const EMPTY_SPLIT: SplitDraft = { cash: '', phonepe: '', dmk: '' };

export const INITIAL_PAYMENT_STATE: PaymentEntryState = {
  mode: 'Cash',
  statusChoice: undefined,
  received: '',
  split: EMPTY_SPLIT,
};

export function normalizeBasePaymentMode(raw?: string): 'Cash' | 'PhonePe' | 'DMK Account' {
  const m = (raw || '').toLowerCase();
  if (m === 'phonepe' || m === 'upi' || m.includes('gpay') || m.includes('paytm')) return 'PhonePe';
  if (m.includes('dmk') || m === 'bank transfer' || m === 'bank' || m === 'card' || m === 'neft' || m === 'rtgs') {
    return 'DMK Account';
  }
  return 'Cash';
}

export interface ResolvedPayment {
  paidNow: number;
  dueAfter: number;
  paymentModeLabel: string;
  splitPayments: SplitPayment[];
  paymentStatus: 'Paid' | 'Partial' | 'Pending';
  displayStatus: PaymentStatusChoice;
  buildHistory: (date: string, staffName: string, type?: PaymentEntry['type']) => PaymentEntry[];
}

export function resolvePaymentSummary(totalDue: number, state: PaymentEntryState): ResolvedPayment {
  const target = Math.max(0, Number(totalDue) || 0);
  const n = (v: string) => {
    const parsed = Number(v);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  if (state.mode === 'Due') {
    return {
      paidNow: 0,
      dueAfter: target,
      paymentModeLabel: 'Due',
      splitPayments: target > 0 ? [{ mode: 'Credit', amount: target }] : [],
      paymentStatus: target === 0 ? 'Paid' : 'Pending',
      displayStatus: target === 0 ? 'Paid' : 'Due',
      buildHistory: () => [],
    };
  }

  if (state.mode === 'Split') {
    const entries: SplitPayment[] = [];
    const cashAmt = n(state.split.cash);
    const phonepeAmt = n(state.split.phonepe);
    const dmkAmt = n(state.split.dmk);
    if (cashAmt > 0) entries.push({ mode: 'Cash', amount: cashAmt });
    if (phonepeAmt > 0) entries.push({ mode: 'PhonePe', amount: phonepeAmt });
    if (dmkAmt > 0) entries.push({ mode: 'DMK Account', amount: dmkAmt });

    const paidSum = Number(entries.reduce((s, e) => s + e.amount, 0).toFixed(2));
    const dueAfter = Number(Math.max(0, target - paidSum).toFixed(2));
    const fullSplits: SplitPayment[] =
      dueAfter > 0 ? [...entries, { mode: 'Credit', amount: dueAfter }] : entries;
    const paymentStatus: 'Paid' | 'Partial' | 'Pending' =
      target === 0 || paidSum >= target ? 'Paid' : paidSum > 0 ? 'Partial' : 'Pending';

    return {
      paidNow: paidSum,
      dueAfter,
      paymentModeLabel: entries.length === 1 ? entries[0].mode : 'Split',
      splitPayments: fullSplits,
      paymentStatus,
      displayStatus: paymentStatus === 'Paid' ? 'Paid' : paymentStatus === 'Partial' ? 'Partial' : 'Due',
      buildHistory: (date, staffName, type = 'Initial') =>
        entries.map((sp) => ({
          date,
          amount: sp.amount,
          mode: sp.mode,
          type,
          by: staffName,
        })),
    };
  }

  const parsedReceived = state.received === '' ? 0 : n(state.received);
  const paidNow = Number(Math.min(target, parsedReceived).toFixed(2));
  const dueAfter = Number(Math.max(0, target - paidNow).toFixed(2));
  const paymentStatus: 'Paid' | 'Partial' | 'Pending' =
    target === 0 || paidNow >= target ? 'Paid' : paidNow > 0 ? 'Partial' : 'Pending';

  return {
    paidNow,
    dueAfter,
    paymentModeLabel: state.mode,
    splitPayments: [],
    paymentStatus,
    displayStatus: paymentStatus === 'Paid' ? 'Paid' : paymentStatus === 'Partial' ? 'Partial' : 'Due',
    buildHistory: (date, staffName, type = 'Initial') =>
      paidNow > 0
        ? [{ date, amount: paidNow, mode: state.mode, type, by: staffName }]
        : [],
  };
}

interface PaymentModeFieldsProps {
  totalDue: number;
  state: PaymentEntryState;
  onChange: (next: PaymentEntryState) => void;
  amountLabel?: string;
}

const MODES: PaymentModeChoice[] = ['Cash', 'PhonePe', 'DMK Account', 'Split', 'Due'];
const STATUS_OPTIONS: PaymentStatusChoice[] = ['Paid', 'Partial', 'Due'];

export function PaymentModeFields({
  totalDue,
  state,
  onChange,
  amountLabel = 'Amount Received (INR)',
}: PaymentModeFieldsProps) {
  const resolved = resolvePaymentSummary(totalDue, state);
  const activeStatus: PaymentStatusChoice =
    state.mode === 'Due'
      ? 'Due'
      : resolved.paidNow >= totalDue && totalDue > 0
        ? 'Paid'
        : state.statusChoice === 'Partial' || (resolved.paidNow > 0 && resolved.dueAfter > 0)
          ? 'Partial'
          : totalDue === 0
            ? 'Paid'
            : state.statusChoice || 'Due';

  const handleStatusClick = (choice: PaymentStatusChoice) => {
    if (choice === 'Due') {
      onChange({ mode: 'Due', statusChoice: 'Due', received: '0', split: EMPTY_SPLIT });
      return;
    }
    if (choice === 'Paid') {
      if (state.mode === 'Split') {
        const remaining = Math.max(0, Number((totalDue - resolved.paidNow).toFixed(2)));
        if (remaining > 0) {
          const curCash = Number(state.split.cash) || 0;
          onChange({
            ...state,
            statusChoice: 'Paid',
            split: { ...state.split, cash: String(Number((curCash + remaining).toFixed(2))) },
          });
        } else {
          onChange({ ...state, statusChoice: 'Paid' });
        }
        return;
      }
      const nextMode: PaymentModeChoice = state.mode === 'Due' ? 'Cash' : state.mode;
      onChange({
        ...state,
        mode: nextMode,
        statusChoice: 'Paid',
        received: String(totalDue),
      });
      return;
    }
    // Partial
    if (state.mode === 'Split') {
      onChange({ ...state, statusChoice: 'Partial' });
      return;
    }
    const nextMode: PaymentModeChoice = state.mode === 'Due' ? 'Cash' : state.mode;
    const curNum = Number(state.received) || 0;
    const keepCurrent = curNum > 0 && curNum < totalDue;
    onChange({
      ...state,
      mode: nextMode,
      statusChoice: 'Partial',
      received: keepCurrent ? state.received : '',
    });
  };

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
        <div>
          <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1.5">Payment Status</div>
          <div className="grid grid-cols-3 gap-1">
            {STATUS_OPTIONS.map((st) => {
              const selected = activeStatus === st;
              const activeCls =
                st === 'Paid'
                  ? 'bg-[#15803D] border-[#15803D] text-white'
                  : st === 'Partial'
                    ? 'bg-[#B45309] border-[#B45309] text-white'
                    : 'bg-[#B91C1C] border-[#B91C1C] text-white';
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => handleStatusClick(st)}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer transition-colors ${
                    selected ? activeCls : 'bg-white dark:bg-[#1E293B] border-[#E2E8F0] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1] hover:border-[#94A3B8] dark:hover:border-[#64748B]'
                  }`}
                >
                  {st === 'Partial' ? 'Partial Due' : st}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1.5">Payment Mode</div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  if (m === 'Due') {
                    onChange({ ...state, mode: 'Due', statusChoice: 'Due', received: '0', split: EMPTY_SPLIT });
                  } else {
                    onChange({
                      ...state,
                      mode: m,
                      statusChoice: state.mode === 'Due' ? undefined : state.statusChoice,
                      received: state.mode === 'Due' && state.received === '0' ? '' : state.received,
                    });
                  }
                }}
                className={`px-1.5 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
                  state.mode === m
                    ? m === 'Due'
                      ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                      : 'bg-[#0F766E] border-[#0F766E] text-white'
                    : 'bg-white dark:bg-[#1E293B] border-[#E2E8F0] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1] hover:border-[#94A3B8] dark:hover:border-[#64748B]'
                }`}
              >
                {m === 'DMK Account' ? 'DMK' : m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {state.mode === 'Split' ? (
        <div className="rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#334155] dark:text-[#E2E8F0]">Split Payment Breakdown</span>
            <span className="font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
              Payable: {formatCurrency(totalDue)}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                ['cash', 'Cash'],
                ['phonepe', 'PhonePe'],
                ['dmk', 'DMK Account'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block">
                <span className="block text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">{label} (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  placeholder="0"
                  value={state.split[key]}
                  onChange={(e) =>
                    onChange({
                      ...state,
                      statusChoice: undefined,
                      split: { ...state.split, [key]: e.target.value },
                    })
                  }
                  className={`${inputCls} py-1.5 text-xs font-mono`}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono tabular-nums border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <span className="text-[#15803D] dark:text-[#4ADE80]">Received: {formatCurrency(resolved.paidNow)}</span>
            <span className={resolved.dueAfter > 0 ? 'text-[#B91C1C] dark:text-[#F87171] font-semibold' : 'text-[#0F766E] dark:text-[#2DD4BF] font-semibold'}>
              {resolved.paymentStatus === 'Partial' ? 'Partial Due' : 'Due'}: {formatCurrency(resolved.dueAfter)}
            </span>
          </div>
        </div>
      ) : state.mode === 'Due' ? (
        <div className="rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/40 px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="text-[#991B1B] dark:text-[#FCA5A5] font-medium">Marked as Due (No payment received now)</span>
          <span className="text-[#B91C1C] dark:text-[#F87171] font-semibold">Due: {formatCurrency(totalDue)}</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
          <label className="block">
            <span className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1.5">
              {amountLabel}
              {activeStatus === 'Partial' && (
                <span className="ml-1.5 text-[10px] font-semibold text-[#B45309] dark:text-[#FBBF24]">· Partial Payment</span>
              )}
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={totalDue}
                step="any"
                placeholder={activeStatus === 'Partial' ? 'Enter partial amount' : '0'}
                value={state.received}
                onChange={(e) => {
                  const val = e.target.value;
                  const num = Number(val) || 0;
                  const inferred: PaymentStatusChoice | undefined =
                    val === ''
                      ? state.statusChoice
                      : num >= totalDue && totalDue > 0
                        ? 'Paid'
                        : num > 0
                          ? 'Partial'
                          : 'Due';
                  onChange({ ...state, received: val, statusChoice: inferred });
                }}
                className={`${inputCls} font-mono`}
              />
              <button
                type="button"
                onClick={() => onChange({ ...state, received: String(totalDue), statusChoice: 'Paid' })}
                className="px-2.5 py-2 text-[11px] font-medium border border-[#CBD5E1] dark:border-[#334155] rounded-lg text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/20 cursor-pointer shrink-0"
                title="Mark Full Paid"
              >
                Full
              </button>
            </div>
          </label>
          <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-[#64748B] dark:text-[#94A3B8]">
              {resolved.paymentStatus === 'Paid'
                ? 'Status: Paid'
                : resolved.paymentStatus === 'Partial'
                  ? 'Partial Due'
                  : 'Balance Due'}
            </span>
            <span className={resolved.dueAfter > 0 ? 'font-semibold text-[#B91C1C] dark:text-[#F87171]' : 'font-semibold text-[#15803D] dark:text-[#4ADE80]'}>
              {formatCurrency(resolved.dueAfter)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
