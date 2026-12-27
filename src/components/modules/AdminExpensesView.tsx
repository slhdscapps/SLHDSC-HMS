import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ShieldCheck,
  Plus,
  Search,
  Trash2,
  Printer,
  FileSpreadsheet,
  WalletCards,
  CalendarRange,
  Building2,
  Users,
  FlaskConical,
  Receipt,
  FileText,
  AlertTriangle,
} from 'lucide-react';
import { Expense } from '../../lib/types';
import { todayStr } from '../../lib/firebase';
import { printAdminExpensesPdf } from '../../lib/pdf';
import { Modal, Field, inputCls, btnPrimaryCls, btnSecondaryCls } from '../ui/Primitives';

interface Props {
  expenses: Expense[];
  staffName: string;
  isAdmin: boolean;
  onCreateExpense: (exp: Omit<Expense, 'id' | 'createdBy'>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

const ADMIN_CATEGORIES = [
  'Staff Salary',
  'OS - Outsourced Lab Bill',
  'Rent & Lease',
  'Electricity & Utilities',
  'Hospital Maintenance & Repairs',
  'Medical Consumables & Equipment',
  'Administrative & Office Supplies',
  'Taxes, Legal & Compliance',
  'Marketing & Professional Fees',
  'Miscellaneous Admin Expense',
];

export function AdminExpensesView({
  expenses,
  staffName,
  isAdmin,
  onCreateExpense,
  onDeleteExpense,
  onNotify,
  onError,
}: Props) {
  const [searchQuery, setSearchQuery] = useState('');
  const [dateMode, setDateMode] = useState<'all' | 'today' | 'month' | 'custom'>('month');
  const [dateFrom, setDateFrom] = useState<string>(() => `${todayStr().slice(0, 7)}-01`);
  const [dateTo, setDateTo] = useState<string>(todayStr());
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form state
  const [formCategory, setFormCategory] = useState<string>('Staff Salary');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formVendor, setFormVendor] = useState<string>('');
  const [formAmount, setFormAmount] = useState<string>('');
  const [formPaymentMode, setFormPaymentMode] = useState<Expense['paymentMode']>('Bank Transfer');
  const [formRefNo, setFormRefNo] = useState<string>('');
  const [formDate, setFormDate] = useState<string>(todayStr());
  const [formNotes, setFormNotes] = useState<string>('');

  const formatRs = (n: number) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const adminExpenses = useMemo(() => {
    return expenses
      .filter((ex) => {
        const isAdm =
          ex.entryType === 'admin_expense' ||
          ex.counterType === 'admin' ||
          (ex.category && ADMIN_CATEGORIES.some((c) => c.toLowerCase() === ex.category.toLowerCase()));
        return isAdm;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.voucherNo || '').localeCompare(a.voucherNo || ''));
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today = todayStr();
    const curMonth = today.slice(0, 7);

    return adminExpenses.filter((ex) => {
      const d = ex.date || '';
      if (dateMode === 'today' && d !== today) return false;
      if (dateMode === 'month' && !d.startsWith(curMonth)) return false;
      if (dateMode === 'custom') {
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
      }
      if (categoryFilter !== 'all' && (ex.category || '').toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }
      if (q) {
        const matchesDesc = (ex.description || '').toLowerCase().includes(q);
        const matchesVendor = (ex.vendor || '').toLowerCase().includes(q);
        const matchesVoucher = (ex.voucherNo || '').toLowerCase().includes(q);
        const matchesCategory = (ex.category || '').toLowerCase().includes(q);
        if (!matchesDesc && !matchesVendor && !matchesVoucher && !matchesCategory) return false;
      }
      return true;
    });
  }, [adminExpenses, searchQuery, dateMode, dateFrom, dateTo, categoryFilter]);

  const periodLabel = useMemo(() => {
    if (dateMode === 'today') return `Today (${todayStr()})`;
    if (dateMode === 'month') return `Month (${todayStr().slice(0, 7)})`;
    if (dateMode === 'custom') return `${dateFrom || 'Start'} to ${dateTo || 'End'}`;
    return 'All Dates';
  }, [dateMode, dateFrom, dateTo]);

  const kpis = useMemo(() => {
    let total = 0;
    let salaries = 0;
    let labBills = 0;
    let utilities = 0;

    filteredExpenses.forEach((ex) => {
      const amt = Number(ex.amount) || 0;
      total += amt;
      const cat = (ex.category || '').toLowerCase();
      if (cat.includes('salary')) salaries += amt;
      else if (cat.includes('lab') || cat.includes('outsourced')) labBills += amt;
      else if (cat.includes('utility') || cat.includes('electricity') || cat.includes('rent')) utilities += amt;
    });

    return { total, salaries, labBills, utilities };
  }, [filteredExpenses]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onError?.('Only administrators can add admin expenses.');
      return;
    }
    const amt = Number(formAmount);
    if (!formDescription.trim()) {
      onError?.('Please enter a description for this expense.');
      return;
    }
    if (Number.isNaN(amt) || amt <= 0) {
      onError?.('Please enter a valid expense amount greater than 0.');
      return;
    }

    setSaving(true);
    try {
      const voucherNo = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
      await onCreateExpense({
        voucherNo,
        date: formDate || todayStr(),
        category: formCategory,
        description: formDescription.trim(),
        vendor: formVendor.trim() || undefined,
        amount: Number(amt.toFixed(2)),
        paymentMode: formPaymentMode,
        referenceNo: formRefNo.trim() || undefined,
        paidBy: staffName,
        notes: formNotes.trim() || undefined,
        counterType: 'admin',
        entryType: 'admin_expense',
      });
      onNotify?.(`Admin expense ${voucherNo} (${formatRs(amt)}) recorded successfully.`);
      setIsAddModalOpen(false);
      setFormDescription('');
      setFormVendor('');
      setFormAmount('');
      setFormRefNo('');
      setFormNotes('');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to record admin expense.');
    } finally {
      setSaving(false);
    }
  };

  const exportExcel = () => {
    try {
      const rows = filteredExpenses.map((ex) => ({
        Date: ex.date,
        Voucher: ex.voucherNo,
        Category: ex.category,
        Description: ex.description,
        Vendor: ex.vendor || '',
        'Amount (INR)': ex.amount,
        'Payment Mode': ex.paymentMode,
        'Ref No': ex.referenceNo || '',
        Staff: ex.paidBy || '',
        Notes: ex.notes || '',
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Admin Expenses');
      XLSX.writeFile(wb, `ShriLakshmi_Admin_Expenses_${todayStr()}.xlsx`);
      onNotify?.('Admin expenses exported to Excel successfully.');
    } catch {
      onError?.('Failed to export Excel report.');
    }
  };

  if (!isAdmin) {
    return (
      <div className="p-8 max-w-xl mx-auto text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto shadow-sm">
          <ShieldCheck className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">Restricted Admin Area</h2>
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
          Admin Expenses (Staff Salaries, Outsourced Lab Bills, Rent, Utilities, etc.) are strictly restricted to Hospital Administrators and Super Admins.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#BE123C] to-[#E11D48] text-white flex items-center justify-center shadow-sm shrink-0">
            <WalletCards className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9] tracking-tight">
              Admin Expenses &amp; Salaries
            </h1>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Restricted management of staff payroll, outsourced lab bills (OS), utilities, and institutional expenditures
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#059669]" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => printAdminExpensesPdf(filteredExpenses, 'Admin Expenses & Salaries', periodLabel)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#0F766E]" />
            Print Report
          </button>
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className={`${btnPrimaryCls} bg-[#BE123C] hover:bg-[#9F1239] dark:bg-[#E11D48] dark:hover:bg-[#BE123C] text-xs`}
          >
            <Plus className="w-4 h-4" />
            + Record Admin Expense
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>Total Admin Outflow</span>
            <Receipt className="w-4 h-4 text-[#BE123C]" />
          </div>
          <div className="text-xl font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-2">
            {formatRs(kpis.total)}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            {filteredExpenses.length} entries in {periodLabel}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>Staff Salaries</span>
            <Users className="w-4 h-4 text-[#7C3AED]" />
          </div>
          <div className="text-xl font-mono font-bold text-[#7C3AED] dark:text-[#A78BFA] mt-2">
            {formatRs(kpis.salaries)}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Payroll &amp; staff compensation</div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>OS Lab Bills</span>
            <FlaskConical className="w-4 h-4 text-[#0284C7]" />
          </div>
          <div className="text-xl font-mono font-bold text-[#0284C7] dark:text-[#38BDF8] mt-2">
            {formatRs(kpis.labBills)}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Outsourced lab testing charges</div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>Utilities &amp; Rent</span>
            <Building2 className="w-4 h-4 text-[#059669]" />
          </div>
          <div className="text-xl font-mono font-bold text-[#059669] dark:text-[#34D399] mt-2">
            {formatRs(kpis.utilities)}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Rent, electricity, maintenance</div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by description, vendor, category, voucher..."
              className={`${inputCls} pl-9`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] overflow-hidden bg-[#F8FAFC] dark:bg-[#0F172A] text-xs">
              {(
                [
                  ['month', 'This Month'],
                  ['today', 'Today'],
                  ['all', 'All Time'],
                  ['custom', 'Range'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDateMode(mode)}
                  className={`px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                    dateMode === mode
                      ? 'bg-[#BE123C] text-white'
                      : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={`${inputCls} py-1.5 text-xs w-48`}
            >
              <option value="all">All Categories</option>
              {ADMIN_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {dateMode === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F1F5F9] dark:border-[#1E293B] text-xs">
            <span className="text-[#64748B] dark:text-[#94A3B8]">From:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827]"
            />
            <span className="text-[#64748B] dark:text-[#94A3B8]">To:</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827]"
            />
          </div>
        )}
      </div>

      {/* Expenses Table & Mobile Cards */}
      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Admin Expense Records ({filteredExpenses.length})
          </h3>
          <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">{periodLabel}</span>
        </div>

        {/* Mobile card view */}
        <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
          {filteredExpenses.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
              No admin expenses found matching your criteria.
            </div>
          ) : (
            filteredExpenses.map((ex) => (
              <div key={ex.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FFE4E6] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FDA4AF]">
                      {ex.category}
                    </span>
                    <div className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9] mt-1">{ex.description}</div>
                    {ex.vendor && <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Vendor: {ex.vendor}</div>}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-bold text-[#BE123C] dark:text-[#FDA4AF]">
                      -{formatRs(ex.amount)}
                    </div>
                    <div className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">{ex.date}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8] pt-1 border-t border-[#F1F5F9] dark:border-[#1E293B]">
                  <span>
                    Voucher <strong className="font-mono">{ex.voucherNo}</strong> · {ex.paymentMode} · {ex.paidBy || 'Admin'}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      if (window.confirm(`Delete admin expense voucher ${ex.voucherNo}?`)) {
                        await onDeleteExpense(ex.id);
                        onNotify?.(`Expense ${ex.voucherNo} deleted.`);
                      }
                    }}
                    className="p-1 text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-red-400 rounded-lg cursor-pointer"
                    title="Delete record"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop table view */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                <th className="py-3 px-5 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Voucher</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium">Description &amp; Vendor</th>
                <th className="py-3 px-4 font-medium">Mode</th>
                <th className="py-3 px-4 font-medium">Staff</th>
                <th className="py-3 px-4 font-medium text-right">Amount</th>
                <th className="py-3 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No admin expenses found matching your criteria. Click &quot;Record Admin Expense&quot; to add salaries or outsourced bills.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((ex) => (
                  <tr
                    key={ex.id}
                    className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50 transition-colors"
                  >
                    <td className="py-3 px-5 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                      {ex.date}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {ex.voucherNo}
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FFE4E6] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FDA4AF]">
                        {ex.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{ex.description}</div>
                      {ex.vendor && <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Vendor: {ex.vendor}</div>}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{ex.paymentMode}</td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{ex.paidBy || 'Admin'}</td>
                    <td className="py-3 px-4 font-mono text-xs text-right font-bold text-[#BE123C] dark:text-[#FDA4AF] tabular-nums">
                      -{formatRs(ex.amount)}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          if (window.confirm(`Delete admin expense voucher ${ex.voucherNo} (${formatRs(ex.amount)})?`)) {
                            await onDeleteExpense(ex.id);
                            onNotify?.(`Admin expense ${ex.voucherNo} deleted.`);
                          }
                        }}
                        className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer transition-colors"
                        title="Delete expense record"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Admin Expense Modal */}
      <Modal open={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} title="Record Admin Expense (Salary / OS Lab / Utilities)">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Expense Category">
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className={inputCls}
              >
                {ADMIN_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Date">
              <input
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className={inputCls}
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Description / Purpose *">
              <input
                type="text"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="e.g. January 2027 Staff Salaries / Dr LalPath Labs OS bill"
                className={inputCls}
                required
              />
            </Field>

            <Field label="Vendor / Payee (Optional)">
              <input
                type="text"
                value={formVendor}
                onChange={(e) => setFormVendor(e.target.value)}
                placeholder="e.g. Hospital Staff Payroll / Outsourced Laboratory"
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Amount (₹) *">
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
                placeholder="0.00"
                className={inputCls}
                required
              />
            </Field>

            <Field label="Payment Mode">
              <select
                value={formPaymentMode}
                onChange={(e) => setFormPaymentMode(e.target.value as Expense['paymentMode'])}
                className={inputCls}
              >
                <option value="Bank Transfer">Bank Transfer (NEFT/RTGS)</option>
                <option value="UPI">UPI / PhonePe</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
              </select>
            </Field>

            <Field label="Reference / Cheque No">
              <input
                type="text"
                value={formRefNo}
                onChange={(e) => setFormRefNo(e.target.value)}
                placeholder="TXN/UTR/Cheque#"
                className={inputCls}
              />
            </Field>
          </div>

          <Field label="Notes / Remarks">
            <textarea
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Additional confidential notes..."
              rows={2}
              className={inputCls}
            />
          </Field>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <button
              type="button"
              onClick={() => setIsAddModalOpen(false)}
              className={btnSecondaryCls}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`${btnPrimaryCls} bg-[#BE123C] hover:bg-[#9F1239] dark:bg-[#E11D48] dark:hover:bg-[#BE123C]`}
            >
              {saving ? 'Saving...' : 'Save Admin Expense'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
