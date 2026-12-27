import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Search,
  Upload,
  FileSpreadsheet,
  Printer,
  Trash2,
  Pencil,
} from 'lucide-react';
import { Distributor, Expense, PharmacyPurchase } from '../../lib/types';
import {
  computeAmountPaidTillNow,
  getDistributorPayments,
  getDistributorPurchases,
  getDistributorServices,
} from './DistributorCardPanel';
import { printDistributorStatementPdf, printDistributorSummaryPdf } from '../../lib/pdf';
import { Modal, Field, inputCls, btnPrimaryCls, btnSecondaryCls } from '../ui/Primitives';

type DueFilter = 'all' | 'due' | 'zero';
type SortOrder = 'default' | 'name' | 'due_desc' | 'bills_desc' | 'paid_desc' | 'service_desc';

interface DistributorSummaryPanelProps {
  title?: string;
  distributors: Distributor[];
  purchases: PharmacyPurchase[];
  expenses?: Expense[];
  canCreate?: boolean;
  canEdit?: boolean;
  canPay?: boolean;
  canDelete?: boolean;
  canSeeFinance?: boolean;
  showTypeFilter?: boolean;
  typeFilter?: 'All' | 'Pharmacy' | 'Laboratory' | 'Both';
  onTypeFilterChange?: (t: 'All' | 'Pharmacy' | 'Laboratory' | 'Both') => void;
  onAddDistributor?: () => void;
  onEditDistributor?: (d: Distributor) => void;
  onDeleteDistributor?: (d: Distributor) => Promise<void> | void;
  onAddBill?: (d: Distributor) => void;
  onAddPayment?: (d: Distributor) => void;
  onAddService?: (d: Distributor) => void;
  onViewHistory?: (d: Distributor, tab: 'items' | 'bills' | 'payments' | 'services') => void;
  onImportClick?: () => void;
  onError?: (msg: string) => void;
}

const fmtInr2 = (n: number) =>
  `₹${Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function DistributorSummaryPanel({
  title = 'Distributor Summary',
  distributors,
  purchases,
  expenses = [],
  canCreate = false,
  canEdit = false,
  canPay,
  canDelete,
  canSeeFinance = true,
  showTypeFilter = false,
  typeFilter = 'All',
  onTypeFilterChange,
  onAddDistributor,
  onEditDistributor,
  onDeleteDistributor,
  onAddBill,
  onAddPayment,
  onAddService,
  onViewHistory,
  onImportClick,
  onError,
}: DistributorSummaryPanelProps) {
  const [search, setSearch] = useState('');
  const [dueFilter, setDueFilter] = useState<DueFilter>('all');
  const [sortBy, setSortBy] = useState<SortOrder>('default');
  const [deleteTarget, setDeleteTarget] = useState<Distributor | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [quickPickMode, setQuickPickMode] = useState<'bill' | 'payment' | null>(null);
  const [quickPickDistId, setQuickPickDistId] = useState('');

  const allowPay = canPay ?? canEdit;
  const allowDelete = Boolean((canDelete ?? canEdit) && onDeleteDistributor);

  const enriched = useMemo(() => {
    return distributors.map((d) => {
      const supPurchases = getDistributorPurchases(d, purchases);
      const supPayments = getDistributorPayments(d, expenses);
      const supServices = getDistributorServices(d, expenses);
      const totalBilled = supPurchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
      const totalPaid = computeAmountPaidTillNow(d, supPurchases, supPayments);
      const totalDue = Math.max(0, Number(d.currentBalance ?? totalBilled + (d.openingBalance || 0) - totalPaid));
      const totalService = supServices.reduce((s, e) => s + (e.amount || 0), 0);
      return {
        distributor: d,
        supPurchases,
        supPayments,
        supServices,
        totalBilled,
        totalPaid,
        totalDue,
        totalService,
        billsCount: supPurchases.length,
        paymentsCount: supPayments.length,
        servicesCount: supServices.length,
      };
    });
  }, [distributors, purchases, expenses]);

  const totals = useMemo(() => {
    return enriched.reduce(
      (acc, r) => ({
        totalBilled: acc.totalBilled + r.totalBilled,
        totalPaid: acc.totalPaid + r.totalPaid,
        totalDue: acc.totalDue + r.totalDue,
        totalService: acc.totalService + r.totalService,
        billsCount: acc.billsCount + r.billsCount,
        paymentsCount: acc.paymentsCount + r.paymentsCount,
        servicesCount: acc.servicesCount + r.servicesCount,
      }),
      { totalBilled: 0, totalPaid: 0, totalDue: 0, totalService: 0, billsCount: 0, paymentsCount: 0, servicesCount: 0 }
    );
  }, [enriched]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enriched.filter((r) => {
      const d = r.distributor;
      if (dueFilter === 'due' && r.totalDue <= 0) return false;
      if (dueFilter === 'zero' && r.totalDue > 0) return false;
      if (q) {
        const hay = `${d.companyName} ${d.distributorCode} ${d.contactPerson || ''} ${d.phone || ''} ${d.gstin || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.distributor.companyName.localeCompare(b.distributor.companyName));
    }
    if (sortBy === 'due_desc') {
      return [...list].sort((a, b) => b.totalDue - a.totalDue);
    }
    if (sortBy === 'bills_desc') {
      return [...list].sort((a, b) => b.totalBilled - a.totalBilled);
    }
    if (sortBy === 'paid_desc') {
      return [...list].sort((a, b) => b.totalPaid - a.totalPaid);
    }
    if (sortBy === 'service_desc') {
      return [...list].sort((a, b) => b.totalService - a.totalService);
    }
    return list;
  }, [enriched, search, dueFilter, sortBy]);

  const handleExportAllExcel = () => {
    const exportRows = rows.map((r, idx) => ({
      '#': idx + 1,
      'Distributor Name': r.distributor.companyName,
      'Total Bills Till Date': Number(r.totalBilled.toFixed(2)),
      'Paid Till Date': Number(r.totalPaid.toFixed(2)),
      'Total Due': Number(r.totalDue.toFixed(2)),
      'Total Service': Number(r.totalService.toFixed(2)),
      'Bills Count': r.billsCount,
      'Payments Count': r.paymentsCount,
      'Services Count': r.servicesCount,
      Phone: r.distributor.phone || '',
      GSTIN: r.distributor.gstin || '',
      'License / DL': r.distributor.drugLicenseNo || '',
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Distributor Summary');
    XLSX.writeFile(wb, `Distributor_Summary_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const openQuickPick = (mode: 'bill' | 'payment') => {
    if (distributors.length === 0) return;
    if (distributors.length === 1) {
      if (mode === 'bill') onAddBill?.(distributors[0]);
      else onAddPayment?.(distributors[0]);
      return;
    }
    setQuickPickDistId(distributors[0].id);
    setQuickPickMode(mode);
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] tracking-tight">{title}</h2>
        <div className="flex items-center gap-2">
          {onAddBill && distributors.length > 0 && (
            <button
              type="button"
              onClick={() => openQuickPick('bill')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Add Bill
            </button>
          )}
          {allowPay && onAddPayment && distributors.length > 0 && (
            <button
              type="button"
              onClick={() => openQuickPick('payment')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] bg-white dark:bg-[#111827] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Record Payment
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Total Bills Till Date</div>
          <div className="text-2xl font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums mt-1.5">
            {canSeeFinance ? fmtInr2(totals.totalBilled) : '—'}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            {totals.billsCount} dated bill{totals.billsCount === 1 ? '' : 's'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Paid Till Date</div>
          <div className="text-2xl font-mono font-semibold text-[#059669] dark:text-[#34D399] tabular-nums mt-1.5">
            {canSeeFinance ? fmtInr2(totals.totalPaid) : '—'}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            {totals.paymentsCount} dated payment{totals.paymentsCount === 1 ? '' : 's'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Total Due</div>
          <div className="text-2xl font-mono font-semibold text-[#DC2626] dark:text-[#F87171] tabular-nums mt-1.5">
            {canSeeFinance ? fmtInr2(totals.totalDue) : '—'}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Outstanding across distributors</div>
        </div>
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Distributors</div>
          <div className="text-2xl font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums mt-1.5">
            {distributors.length}
          </div>
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Suppliers in ledger</div>
        </div>
      </div>

      {/* Search, Filter & Actions Card */}
      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search distributor name..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreate && onImportClick && (
              <button
                type="button"
                onClick={onImportClick}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] bg-white dark:bg-[#111827] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" /> Import Excel
              </button>
            )}
            <button
              type="button"
              onClick={handleExportAllExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#047857] dark:text-[#34D399] bg-white dark:bg-[#111827] hover:bg-[#ECFDF5] dark:hover:bg-[#059669]/25 border border-[#86EFAC] dark:border-[#16A34A]/50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
            </button>
            <button
              type="button"
              onClick={() =>
                printDistributorSummaryPdf(
                  rows.map((r) => ({
                    name: r.distributor.companyName,
                    totalBilled: r.totalBilled,
                    totalPaid: r.totalPaid,
                    totalDue: r.totalDue,
                    totalService: r.totalService,
                  })),
                  totals,
                  title
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] bg-white dark:bg-[#111827] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            {canCreate && onAddDistributor && (
              <button
                type="button"
                onClick={onAddDistributor}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Add Distributor
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg border border-[#E2E8F0] dark:border-[#1E293B]">
            {([
              ['all', 'All Distributors'],
              ['due', 'With Due Balance'],
              ['zero', 'Zero Due'],
            ] as [DueFilter, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDueFilter(key)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  dueFilter === key
                    ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {showTypeFilter && onTypeFilterChange && (
              <div className="flex items-center gap-1.5">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Type</span>
                <select
                  value={typeFilter}
                  onChange={(e) =>
                    onTypeFilterChange(e.target.value as 'All' | 'Pharmacy' | 'Laboratory' | 'Both')
                  }
                  className="px-2.5 py-1.5 border border-[#CBD5E1] dark:border-[#334155] rounded-lg bg-white dark:bg-[#111827] text-xs text-[#0F172A] dark:text-[#F1F5F9]"
                >
                  <option value="All">All Types</option>
                  <option value="Pharmacy">Pharmacy</option>
                  <option value="Laboratory">Laboratory</option>
                  <option value="Both">Both</option>
                </select>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <span className="text-[#64748B] dark:text-[#94A3B8]">Sort by</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOrder)}
                className="px-2.5 py-1.5 border border-[#CBD5E1] dark:border-[#334155] rounded-lg bg-white dark:bg-[#111827] text-xs text-[#0F172A] dark:text-[#F1F5F9]"
              >
                <option value="default">Default Order</option>
                <option value="name">Name (A–Z)</option>
                <option value="due_desc">Highest Due</option>
                <option value="bills_desc">Highest Bills</option>
                <option value="paid_desc">Highest Paid</option>
                <option value="service_desc">Highest Service</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Spreadsheet-Style Summary Table */}
      <div className="bg-white dark:bg-[#111827] border border-[#CBD5E1] dark:border-[#334155] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#F1F5F9] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8] text-[11px] font-semibold">
                <th className="w-9 py-1 border border-[#CBD5E1] dark:border-[#334155] text-center font-normal"></th>
                <th className="py-1 px-3 border border-[#CBD5E1] dark:border-[#334155] text-center">A</th>
                <th className="py-1 px-3 border border-[#CBD5E1] dark:border-[#334155] text-center">B</th>
                <th className="py-1 px-3 border border-[#CBD5E1] dark:border-[#334155] text-center">C</th>
                <th className="py-1 px-3 border border-[#CBD5E1] dark:border-[#334155] text-center">D</th>
                <th className="py-1 px-3 border border-[#CBD5E1] dark:border-[#334155] text-center">E</th>
                <th className="py-1 px-3 border border-[#CBD5E1] dark:border-[#334155] text-center">F</th>
              </tr>
              <tr className="text-[11px] font-bold tracking-wide uppercase">
                <th className="py-2 border border-[#CBD5E1] dark:border-[#334155] bg-[#F1F5F9] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8] text-center font-normal">
                  1
                </th>
                <th className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] bg-[#FDE047] dark:bg-[#CA8A04]/35 text-[#0F172A] dark:text-[#F1F5F9] text-left">
                  DISTRIBUTOR NAME
                </th>
                <th className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] bg-[#FDE047] dark:bg-[#CA8A04]/35 text-[#0F172A] dark:text-[#F1F5F9] text-right whitespace-nowrap">
                  TOTAL BILLS TILL DATE
                </th>
                <th className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] bg-[#86EFAC] dark:bg-[#16A34A]/35 text-[#0F172A] dark:text-[#F1F5F9] text-right whitespace-nowrap">
                  PAID TILL DATE
                </th>
                <th className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] bg-[#EF4444] text-white text-right whitespace-nowrap">
                  TOTAL DUE
                </th>
                <th className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] bg-[#BFDBFE] dark:bg-[#2563EB]/35 text-[#1E3A8A] dark:text-[#93C5FD] text-right whitespace-nowrap">
                  TOTAL SERVICE
                </th>
                <th className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A] text-[#334155] dark:text-[#CBD5E1] text-center whitespace-nowrap">
                  ACTIONS
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-[#64748B] dark:text-[#94A3B8] border border-[#CBD5E1] dark:border-[#334155]">
                    No matching distributors found.
                  </td>
                </tr>
              ) : (
                rows.map((r, idx) => {
                  const d = r.distributor;
                  return (
                    <tr key={d.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors">
                      <td className="py-2 border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A] text-[#64748B] dark:text-[#94A3B8] text-center font-mono text-[11px]">
                        {idx + 2}
                      </td>
                      <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-left font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                        {onViewHistory ? (
                          <button
                            type="button"
                            onClick={() => onViewHistory(d, 'bills')}
                            className="text-left hover:text-[#0F766E] dark:hover:text-[#5EEAD4] hover:underline cursor-pointer font-semibold uppercase"
                            title="View bills, items, and payment history"
                          >
                            {d.companyName}
                          </button>
                        ) : (
                          <span className="font-semibold uppercase">{d.companyName}</span>
                        )}
                      </td>
                      <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
                        {canSeeFinance ? fmtInr2(r.totalBilled) : '—'}
                      </td>
                      <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
                        {canSeeFinance ? fmtInr2(r.totalPaid) : '—'}
                      </td>
                      <td
                        className={`py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                          r.totalDue > 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#059669] dark:text-[#34D399]'
                        }`}
                      >
                        {canSeeFinance ? fmtInr2(r.totalDue) : '—'}
                      </td>
                      <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA] whitespace-nowrap">
                        {canSeeFinance ? (
                          onViewHistory && r.servicesCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => onViewHistory(d, 'services')}
                              className="hover:underline cursor-pointer"
                              title="View service entries"
                            >
                              {fmtInr2(r.totalService)}
                            </button>
                          ) : (
                            fmtInr2(r.totalService)
                          )
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 border border-[#CBD5E1] dark:border-[#334155] text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {onAddBill && (
                            <button
                              type="button"
                              onClick={() => onAddBill(d)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF] bg-[#F0FDFA] dark:bg-[#0F766E]/20 hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/35 rounded border border-[#99F6E4] dark:border-[#0F766E]/50 cursor-pointer"
                              title="Add bill for this distributor"
                            >
                              + Add Bill
                            </button>
                          )}
                          {onAddBill && allowPay && onAddPayment && (
                            <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
                          )}
                          {allowPay && onAddPayment && (
                            <button
                              type="button"
                              onClick={() => onAddPayment(d)}
                              className="text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:text-[#115E59] dark:hover:text-[#5EEAD4] cursor-pointer"
                            >
                              Pay
                            </button>
                          )}
                          {(canCreate || canEdit) && onAddService && (
                            <>
                              {onAddBill || (allowPay && onAddPayment) ? (
                                <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => onAddService(d)}
                                className="text-[11px] font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:text-[#1E40AF] dark:hover:text-[#BFDBFE] cursor-pointer"
                                title="Add service amount and date"
                              >
                                Service
                              </button>
                            </>
                          )}
                          <span className="text-[#E2E8F0] dark:text-[#475569] mx-0.5">|</span>
                          <button
                            type="button"
                            onClick={() =>
                              printDistributorStatementPdf(
                                d,
                                r.supPurchases,
                                r.supPayments,
                                r.supServices
                              )
                            }
                            className="p-1 text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] rounded cursor-pointer"
                            title="Print all ledger activities (date-wise)"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && onEditDistributor && (
                            <button
                              type="button"
                              onClick={() => onEditDistributor(d)}
                              className="p-1 text-[#64748B] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] rounded cursor-pointer"
                              title="Edit distributor details"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {allowDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(d)}
                              className="p-1 text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded cursor-pointer"
                              title="Delete distributor"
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
              {rows.length > 0 && (
                <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] font-semibold">
                  <td className="py-2 border border-[#CBD5E1] dark:border-[#334155] text-center text-[#64748B] dark:text-[#94A3B8] font-mono text-[11px]">
                    {rows.length + 2}
                  </td>
                  <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] uppercase">
                    TOTAL ({rows.length} distributor{rows.length === 1 ? '' : 's'})
                  </td>
                  <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
                    {canSeeFinance ? fmtInr2(rows.reduce((s, r) => s + r.totalBilled, 0)) : '—'}
                  </td>
                  <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums text-[#059669] dark:text-[#34D399] whitespace-nowrap">
                    {canSeeFinance ? fmtInr2(rows.reduce((s, r) => s + r.totalPaid, 0)) : '—'}
                  </td>
                  <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums text-[#DC2626] dark:text-[#F87171] whitespace-nowrap">
                    {canSeeFinance ? fmtInr2(rows.reduce((s, r) => s + r.totalDue, 0)) : '—'}
                  </td>
                  <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155] text-right font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA] whitespace-nowrap">
                    {canSeeFinance ? fmtInr2(rows.reduce((s, r) => s + r.totalService, 0)) : '—'}
                  </td>
                  <td className="py-2 px-3 border border-[#CBD5E1] dark:border-[#334155]"></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Distributor Picker for Header "+ New Bill" / "+ Record Payment" */}
      <Modal
        open={Boolean(quickPickMode)}
        onClose={() => setQuickPickMode(null)}
        title={quickPickMode === 'bill' ? 'Select Distributor for New Bill' : 'Select Distributor for Payment'}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <Field label="Distributor" required>
            <select
              value={quickPickDistId}
              onChange={(e) => setQuickPickDistId(e.target.value)}
              className={inputCls}
            >
              {distributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.companyName}
                  {canSeeFinance ? ` (Due: ${fmtInr2(d.currentBalance || 0)})` : ''}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setQuickPickMode(null)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const chosen = distributors.find((d) => d.id === quickPickDistId);
                const mode = quickPickMode;
                setQuickPickMode(null);
                if (!chosen) return;
                if (mode === 'bill') onAddBill?.(chosen);
                else onAddPayment?.(chosen);
              }}
              className={btnPrimaryCls}
            >
              Continue
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete Distributor"
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
              Are you sure you want to delete <strong className="text-[#0F172A] dark:text-[#F1F5F9]">{deleteTarget.companyName}</strong>?
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              This removes the supplier profile from your ledger. Existing purchase bills and payment vouchers are preserved.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className={btnSecondaryCls}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  if (!onDeleteDistributor) return;
                  setDeleting(true);
                  try {
                    await onDeleteDistributor(deleteTarget);
                    setDeleteTarget(null);
                  } catch (err) {
                    onError?.(err instanceof Error ? err.message : 'Failed to delete distributor.');
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-lg cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleting ? 'Deleting...' : 'Delete Distributor'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
