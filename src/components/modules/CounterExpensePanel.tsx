import React, { useMemo, useState } from 'react';
import { CalendarRange, Plus, Printer, Send, Trash2 } from 'lucide-react';
import { Expense, isAdminExpense, isPharmacyOrDistributorExpense } from '../../lib/types';
import { todayStr } from '../../lib/firebase';
import { printCounterExpensesPdf } from '../../lib/pdf';
import { Field, inputCls, formatCurrency } from '../ui/Primitives';

interface Props {
  title: string;
  subtitle: string;
  voucherPrefix: 'LAB' | 'OPD';
  categoryLabel: string;
  expenses: Expense[];
  staffName: string;
  canCreate: boolean;
  canDelete: boolean;
  canSeeFinance?: boolean;
  onCreateExpense?: (exp: Omit<Expense, 'id' | 'createdBy'>) => Promise<void>;
  onDeleteExpense?: (id: string) => Promise<void>;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

type DateFilterMode = 'all' | 'today' | 'month' | 'custom';

const isChangeInEntry = (exp: Expense) =>
  exp.entryType === 'change_in' || (exp.category || '').toLowerCase().includes('change in');

function nextSeqVoucher(expenses: Expense[], prefix: string): string {
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  let maxSeq = 0;
  for (const ex of expenses) {
    const m = (ex.voucherNo || '').trim().match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}-${String(maxSeq + 1).padStart(4, '0')}`;
}

export function CounterExpensePanel({
  title,
  subtitle,
  voucherPrefix,
  categoryLabel,
  expenses,
  staffName,
  canCreate,
  canDelete,
  canSeeFinance = true,
  onCreateExpense,
  onDeleteExpense,
  onNotify,
  onError,
}: Props) {
  const today = todayStr();
  const [entryType, setEntryType] = useState<'expense_out' | 'change_in'>('expense_out');
  const [entryStaff, setEntryStaff] = useState(staffName);
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'PhonePe' | 'DMK Account'>('Cash');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<'counter' | 'all_hospital'>('counter');
  const [dateMode, setDateMode] = useState<DateFilterMode>('all');
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);

  const hospitalExpenses = useMemo(
    () =>
      expenses
        .filter((e) => !isAdminExpense(e) && !isPharmacyOrDistributorExpense(e))
        .sort(
          (a, b) =>
            (b.date || '').localeCompare(a.date || '') ||
            (b.voucherNo || '').localeCompare(a.voucherNo || '')
        ),
    [expenses]
  );

  const counterExpenses = useMemo(
    () =>
      hospitalExpenses.filter((e) => {
        const v = (e.voucherNo || '').toUpperCase();
        const c = (e.category || '').toLowerCase();
        return v.startsWith(`${voucherPrefix}-`) || c.startsWith(categoryLabel.toLowerCase());
      }),
    [hospitalExpenses, voucherPrefix, categoryLabel]
  );

  const scopedEntries = scopeFilter === 'counter' ? counterExpenses : hospitalExpenses;

  const periodBounds = useMemo(() => {
    if (dateMode === 'today') return { start: today, end: today, label: today };
    if (dateMode === 'month') {
      const start = `${today.slice(0, 7)}-01`;
      return { start, end: today, label: `${start} to ${today}` };
    }
    if (dateMode === 'custom') {
      const s = fromDate <= toDate ? fromDate : toDate;
      const e = fromDate <= toDate ? toDate : fromDate;
      return { start: s, end: e, label: s === e ? s : `${s} to ${e}` };
    }
    return { start: '', end: '', label: 'All Dates' };
  }, [dateMode, today, fromDate, toDate]);

  const visibleEntries = useMemo(() => {
    if (!periodBounds.start || !periodBounds.end) return scopedEntries;
    return scopedEntries.filter((e) => e.date >= periodBounds.start && e.date <= periodBounds.end);
  }, [scopedEntries, periodBounds]);

  const summary = useMemo(() => {
    let expOutCash = 0;
    let expOutUpi = 0;
    let changeInCash = 0;
    let changeInUpi = 0;

    for (const ex of visibleEntries) {
      const amt = Math.max(0, Number(ex.amount) || 0);
      const isCash = (ex.paymentMode || 'Cash').toLowerCase() === 'cash';
      if (isChangeInEntry(ex)) {
        if (isCash) changeInCash += amt;
        else changeInUpi += amt;
      } else {
        if (isCash) expOutCash += amt;
        else expOutUpi += amt;
      }
    }

    return {
      expOutCash: Number(expOutCash.toFixed(2)),
      expOutUpi: Number(expOutUpi.toFixed(2)),
      changeInCash: Number(changeInCash.toFixed(2)),
      changeInUpi: Number(changeInUpi.toFixed(2)),
    };
  }, [visibleEntries]);

  const buildWaHref = (ex: Expense) => {
    const isChg = isChangeInEntry(ex);
    const modeLabel = ex.paymentMode === 'UPI' ? 'PhonePe / UPI' : ex.paymentMode;
    const lines = [
      `🏥 *${categoryLabel.toUpperCase()} ${isChg ? 'CHANGE IN' : 'EXPENSE OUT'}*`,
      `🧾 Voucher: ${ex.voucherNo}`,
      `📅 Date: ${ex.date}`,
      `🧑‍⚕️ Staff: ${ex.paidBy || staffName}`,
      `${isChg ? '🔁 Change In' : '💸 Expenses Out'}: ${isChg ? '+' : '-'}${formatCurrency(ex.amount)} (${modeLabel})`,
      `📝 Details: ${ex.description}`,
    ].join('\n');
    return `https://wa.me/?text=${encodeURIComponent(lines)}`;
  };

  const handlePrint = () => {
    printCounterExpensesPdf(
      visibleEntries,
      `${categoryLabel} Counter Expenses & Change In`,
      periodBounds.label
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateExpense || saving) return;
    const amt = Math.max(0, Number(amount) || 0);
    if (amt <= 0) {
      onError?.('Please enter an amount greater than 0.');
      return;
    }
    const chosenStaff = (entryStaff || staffName).trim().slice(0, 120) || staffName;
    const prefix = entryType === 'change_in' ? `${voucherPrefix}-CHG` : `${voucherPrefix}-EXP`;
    const voucherNo = nextSeqVoucher(expenses, prefix);
    const entryDate = date || todayStr();
    const category =
      entryType === 'change_in' ? `${categoryLabel} Change In` : `${categoryLabel} Expenses Out`;
    const defaultDesc =
      entryType === 'change_in'
        ? `${categoryLabel} Change In added by ${chosenStaff}`
        : `${categoryLabel} Expenses Out recorded by ${chosenStaff}`;
    const desc = (description.trim() || defaultDesc).slice(0, 400);

    setSaving(true);
    try {
      await onCreateExpense({
        voucherNo,
        date: entryDate,
        category,
        description: desc,
        amount: Number(amt.toFixed(2)),
        paymentMode,
        paidBy: chosenStaff,
        counterType: 'hospital',
        entryType,
      });
      setAmount('');
      setDescription('');
      onNotify?.(`${entryType === 'change_in' ? 'Change In' : 'Expense Out'} ${voucherNo} recorded.`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{title}</h3>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {canSeeFinance && (
            <>
              <span className="px-2.5 py-1 rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#B91C1C] dark:text-[#F87171] font-mono font-medium">
                Exp Out: -{formatCurrency(summary.expOutCash + summary.expOutUpi)}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399] font-mono font-medium">
                Change In: +{formatCurrency(summary.changeInCash + summary.changeInUpi)}
              </span>
            </>
          )}
          <div className="inline-flex rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] p-0.5 bg-[#F8FAFC] dark:bg-[#0F172A]">
            <button
              type="button"
              onClick={() => setScopeFilter('counter')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                scopeFilter === 'counter'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              {categoryLabel} ({counterExpenses.length})
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('all_hospital')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                scopeFilter === 'all_hospital'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              All Hospital ({hospitalExpenses.length})
            </button>
          </div>
        </div>
      </div>

      {onCreateExpense && canCreate && (
        <form
          onSubmit={handleSubmit}
          className="p-4 bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <Field label="Entry Type">
              <select
                value={entryType}
                onChange={(e) => {
                  const next = e.target.value as 'expense_out' | 'change_in';
                  setEntryType(next);
                  if (next === 'change_in') setPaymentMode('Cash');
                }}
                className={inputCls}
              >
                <option value="expense_out">Expenses Out (-)</option>
                <option value="change_in">Change In (+)</option>
              </select>
            </Field>
            <Field label="Staff Name">
              <input
                value={entryStaff}
                maxLength={120}
                onChange={(e) => setEntryStaff(e.target.value)}
                placeholder={staffName}
                className={inputCls}
              />
            </Field>
            <Field label="Mode">
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as 'Cash' | 'PhonePe' | 'DMK Account')}
                className={inputCls}
              >
                <option value="Cash">Cash</option>
                <option value="PhonePe">PhonePe</option>
                <option value="DMK Account">DMK Account</option>
              </select>
            </Field>
            <Field label="Amount (₹)">
              <input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className={inputCls}
              />
            </Field>
            <Field label="Date">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputCls}
              />
            </Field>
            <button
              type="submit"
              disabled={saving}
              className="h-[38px] px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : entryType === 'change_in' ? 'Add Change In' : 'Add Expense Out'}
            </button>
          </div>
          <Field label="Description / Purpose">
            <input
              value={description}
              maxLength={350}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                entryType === 'change_in'
                  ? 'e.g. Loose change added to counter drawer, returned balance'
                  : 'e.g. Consumables, courier charges, petty cash, staff tea'
              }
              className={inputCls}
            />
          </Field>
        </form>
      )}

      {/* Date-Range Filter & Print Bar */}
      <div className="px-4 sm:px-5 py-2.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#111827]">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <CalendarRange className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8] shrink-0" />
          <div className="inline-flex items-center border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden">
            {([
              ['all', 'All'],
              ['today', 'Today'],
              ['month', 'This Month'],
              ['custom', 'Range'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDateMode(key)}
                className={`px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                  dateMode === key
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {dateMode === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className={`${inputCls} py-1 text-xs w-auto`}
              />
              <span className="text-[#94A3B8]">to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className={`${inputCls} py-1 text-xs w-auto`}
              />
            </div>
          )}
          <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {visibleEntries.length} entr{visibleEntries.length === 1 ? 'y' : 'ies'}
          </span>
        </div>
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#0F172A] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          Print Report
        </button>
      </div>

      {/* Mobile Card Layout */}
      <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
        {visibleEntries.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
            No expense or change-in entries for {periodBounds.label}.
          </div>
        ) : (
          visibleEntries.slice(0, 60).map((ex) => {
            const isChg = isChangeInEntry(ex);
            return (
              <div key={ex.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          isChg
                            ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]'
                            : 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#B91C1C] dark:text-[#F87171]'
                        }`}
                      >
                        {isChg ? 'Change In (+)' : 'Expense Out (-)'}
                      </span>
                      <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {ex.voucherNo}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] mt-1">
                      {ex.description}
                    </div>
                  </div>
                  <div
                    className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                      isChg ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#B91C1C] dark:text-[#F87171]'
                    }`}
                  >
                    {canSeeFinance ? `${isChg ? '+' : '-'}${formatCurrency(ex.amount)}` : '-'}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  <span>
                    {ex.date} · {ex.paidBy || '-'} · {ex.paymentMode === 'UPI' ? 'PhonePe' : ex.paymentMode}
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <a
                      href={buildWaHref(ex)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-[#0284C7]/50"
                    >
                      <Send className="w-3 h-3" />
                      Share
                    </a>
                    {canDelete && onDeleteExpense && (
                      <button
                        type="button"
                        onClick={() => onDeleteExpense(ex.id)}
                        className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] rounded-lg cursor-pointer"
                        title="Delete entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
              <th className="py-2.5 px-5 font-medium">Date</th>
              <th className="py-2.5 px-4 font-medium">Voucher</th>
              <th className="py-2.5 px-4 font-medium">Type</th>
              <th className="py-2.5 px-4 font-medium">Staff</th>
              <th className="py-2.5 px-4 font-medium">Description / Category</th>
              <th className="py-2.5 px-4 font-medium">Mode</th>
              <th className="py-2.5 px-4 font-medium text-right">Amount</th>
              <th className="py-2.5 px-5 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {visibleEntries.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                  No expense or change-in entries for {periodBounds.label}.
                </td>
              </tr>
            ) : (
              visibleEntries.slice(0, 60).map((ex) => {
                const isChg = isChangeInEntry(ex);
                return (
                  <tr
                    key={ex.id}
                    className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]"
                  >
                    <td className="py-2.5 px-5 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                      {ex.date}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
                      {ex.voucherNo}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          isChg
                            ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]'
                            : 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#B91C1C] dark:text-[#F87171]'
                        }`}
                      >
                        {isChg ? 'Change In (+)' : 'Expense Out (-)'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
                      {ex.paidBy || '-'}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{ex.description}</div>
                      <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {ex.category}
                        {ex.vendor ? ` · ${ex.vendor}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                      {ex.paymentMode === 'UPI' ? 'PhonePe / UPI' : ex.paymentMode}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono text-xs text-right tabular-nums font-semibold whitespace-nowrap ${
                        isChg ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#B91C1C] dark:text-[#F87171]'
                      }`}
                    >
                      {canSeeFinance ? `${isChg ? '+' : '-'}${formatCurrency(ex.amount)}` : '-'}
                    </td>
                    <td className="py-2.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <a
                          href={buildWaHref(ex)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#0369A1] dark:text-[#38BDF8] hover:bg-[#F0F9FF] dark:hover:bg-[#0284C7]/25 border border-[#BAE6FD] dark:border-[#0284C7]/50"
                          title="Share entry on WhatsApp (optional)"
                        >
                          <Send className="w-3 h-3" />
                          Share
                        </a>
                        {canDelete && onDeleteExpense && (
                          <button
                            type="button"
                            onClick={() => onDeleteExpense(ex.id)}
                            className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] rounded-lg hover:bg-[#FEF2F2] dark:hover:bg-[#DC2626]/25 cursor-pointer"
                            title="Delete entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
