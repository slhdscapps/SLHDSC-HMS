import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Upload, Download, AlertTriangle } from 'lucide-react';
import { Distributor, Expense, Medicine, PharmacyPurchase } from '../../lib/types';
import {
  DistributorBillModal,
  DistributorPaymentModal,
  DistributorServiceModal,
  DistributorHistoryModal,
  DistributorBillPayload,
  DistributorPaymentPayload,
  DistributorServicePayload,
} from './DistributorCardPanel';
import { DistributorSummaryPanel } from './DistributorSummaryPanel';
import {
  Modal,
  Field,
  inputCls,
  btnPrimaryCls,
  btnSecondaryCls,
} from '../ui/Primitives';

interface Props {
  distributors: Distributor[];
  purchases: PharmacyPurchase[];
  expenses?: Expense[];
  medicines?: Medicine[];
  onSave: (d: Partial<Distributor>, id?: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onAddBill: (payload: DistributorBillPayload) => Promise<void>;
  onAddPayment: (payload: DistributorPaymentPayload) => Promise<void>;
  onAddService?: (payload: DistributorServicePayload) => Promise<void>;
  onImportDistributors?: (
    rows: Record<string, unknown>[],
    defaultType: 'Pharmacy' | 'Laboratory' | 'Both'
  ) => Promise<void>;
  onError?: (msg: string) => void;
  canCreate: boolean;
  canEdit: boolean;
  canPay?: boolean;
  canDelete?: boolean;
  canSeeFinance?: boolean;
}

const effectiveType = (d: Distributor): 'Pharmacy' | 'Laboratory' | 'Both' =>
  d.distributorType || 'Pharmacy';

export function DistributorsView({
  distributors,
  purchases,
  expenses = [],
  medicines = [],
  onSave,
  onDelete,
  onAddBill,
  onAddPayment,
  onAddService,
  onImportDistributors,
  onError,
  canCreate,
  canEdit,
  canPay,
  canDelete = false,
  canSeeFinance = true,
}: Props) {
  const [filterType, setFilterType] = useState<'All' | 'Pharmacy' | 'Laboratory' | 'Both'>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Distributor | null>(null);
  const [form, setForm] = useState<Partial<Distributor>>({
    status: 'Active',
    paymentTerms: 'Net 30',
    openingBalance: 0,
    distributorType: 'Pharmacy',
  });
  const [billDist, setBillDist] = useState<Distributor | null>(null);
  const [payDist, setPayDist] = useState<Distributor | null>(null);
  const [serviceDist, setServiceDist] = useState<Distributor | null>(null);
  const [historyState, setHistoryState] = useState<{ dist: Distributor; tab: 'items' | 'bills' | 'payments' | 'services' } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importDefaultType, setImportDefaultType] = useState<'Pharmacy' | 'Laboratory' | 'Both'>('Pharmacy');
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importDuplicates, setImportDuplicates] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const downloadDistributorTemplate = () => {
    const sample = [
      {
        'Name': 'Apex Pharma Distributors',
        'Contact Person': 'Rajesh Sharma',
        'Phone': '+91 98450 11223',
        'Email': 'orders@apexpharma.example',
        'Address': '12 MG Road, Bengaluru',
        'GST Number': '29ABCDE1234F1Z5',
        'Drug License': 'DL-KA-20B-1024',
      },
      {
        'Name': 'Metro Diagnostics Supplies',
        'Contact Person': 'Anita Nair',
        'Phone': '+91 98450 44556',
        'Email': 'sales@metrodiag.example',
        'Address': '45 Indiranagar, Bengaluru',
        'GST Number': '29FGHIJ5678K1Z2',
        'Drug License': 'LAB-KA-2026-08',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample, {
      header: [
        'Name',
        'Contact Person',
        'Phone',
        'Email',
        'Address',
        'GST Number',
        'Drug License',
      ],
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Distributors');
    XLSX.writeFile(wb, 'ShriLakshmi_Template_Distributors.xlsx');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportFileName(file.name);
    try {
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data, { cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      if (rows.length === 0) {
        setImportRows([]);
        setImportDuplicates(0);
        setImportError('No rows found in the selected file.');
        return;
      }
      setImportRows(rows);
      const existingNames = new Set(distributors.map((d) => d.companyName.trim().toLowerCase()));
      const existingGstins = new Set(
        distributors.map((d) => (d.gstin || '').trim().toUpperCase()).filter(Boolean)
      );
      const dupes = rows.filter((r) => {
        const name = String(
          r.companyName ?? r['Company Name'] ?? r['Distributor Name'] ?? r.Distributor ?? r['Supplier Name'] ?? r.Supplier ?? r['Vendor Name'] ?? r.Vendor ?? r.Name ?? ''
        ).trim().toLowerCase();
        const gst = String(r.gstin ?? r.GSTIN ?? r['GST No'] ?? r['GST Number'] ?? r.GST ?? '').trim().toUpperCase();
        return (name && existingNames.has(name)) || (gst && existingGstins.has(gst));
      }).length;
      setImportDuplicates(dupes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to parse spreadsheet file.';
      setImportRows([]);
      setImportError(msg);
      onError?.(msg);
    }
  };

  const handleConfirmImport = async () => {
    if (!onImportDistributors || importRows.length === 0) return;
    setImporting(true);
    setImportError(null);
    try {
      await onImportDistributors(importRows, importDefaultType);
      setImportRows([]);
      setImportFileName('');
      setImportDuplicates(0);
      setImportOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Distributor import failed.';
      setImportError(msg);
      onError?.(msg);
    } finally {
      setImporting(false);
    }
  };

  const filteredByType = useMemo(() => {
    if (filterType === 'All') return distributors;
    return distributors.filter((d) => effectiveType(d) === filterType);
  }, [distributors, filterType]);

  return (
    <div className="space-y-5">
      <DistributorSummaryPanel
        title="Distributor Summary"
        distributors={filteredByType}
        purchases={purchases}
        expenses={expenses}
        canCreate={canCreate}
        canEdit={canEdit}
        canPay={canPay ?? canEdit}
        canDelete={canDelete}
        canSeeFinance={canSeeFinance}
        showTypeFilter
        typeFilter={filterType}
        onTypeFilterChange={setFilterType}
        onAddDistributor={() => {
          setEditing(null);
          setForm({
            status: 'Active',
            paymentTerms: 'Net 30',
            openingBalance: 0,
            currentBalance: 0,
            distributorType:
              filterType === 'Laboratory' ? 'Laboratory' : filterType === 'Both' ? 'Both' : 'Pharmacy',
          });
          setModalOpen(true);
        }}
        onEditDistributor={(dist) => {
          const { id: _id, createdBy: _cb, createdAt: _ca, updatedAt: _ua, ...editable } = dist as Distributor & {
            createdBy?: unknown;
            createdAt?: unknown;
            updatedAt?: unknown;
          };
          setEditing(dist);
          setForm({ ...editable, distributorType: effectiveType(dist) });
          setModalOpen(true);
        }}
        onDeleteDistributor={
          onDelete
            ? async (dist) => {
                await onDelete(dist.id);
              }
            : undefined
        }
        onAddBill={(dist) => setBillDist(dist)}
        onAddPayment={(dist) => setPayDist(dist)}
        onAddService={onAddService ? (dist) => setServiceDist(dist) : undefined}
        onViewHistory={(dist, tab) => setHistoryState({ dist, tab })}
        onImportClick={
          onImportDistributors
            ? () => {
                setImportRows([]);
                setImportFileName('');
                setImportDuplicates(0);
                setImportError(null);
                setImportDefaultType(
                  filterType === 'Laboratory' ? 'Laboratory' : filterType === 'Both' ? 'Both' : 'Pharmacy'
                );
                setImportOpen(true);
              }
            : undefined
        }
        onError={onError}
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Distributor' : 'Add Distributor'} maxWidth="max-w-xl">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onSave(form, editing?.id);
            setModalOpen(false);
          }}
          className="space-y-3.5"
        >
          <div className="grid sm:grid-cols-2 gap-3.5">
            <Field label="Company Name" required><input required value={form.companyName || ''} onChange={(e) => setForm({ ...form, companyName: e.target.value })} className={inputCls} /></Field>
            <Field label="Distributor Type" required>
              <select
                value={form.distributorType || 'Pharmacy'}
                onChange={(e) => setForm({ ...form, distributorType: e.target.value as 'Pharmacy' | 'Laboratory' | 'Both' })}
                className={inputCls}
              >
                <option value="Pharmacy">Pharmacy (Medicines &amp; Consumables)</option>
                <option value="Laboratory">Laboratory (Reagents, Kits &amp; Diagnostics)</option>
                <option value="Both">Both Pharmacy &amp; Laboratory</option>
              </select>
            </Field>
            <Field label="Contact Person"><input value={form.contactPerson || ''} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className={inputCls} /></Field>
            <Field label="Phone" required><input required value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} /></Field>
            <Field label="Email"><input type="email" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} /></Field>
            <Field label="GSTIN"><input value={form.gstin || ''} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className={inputCls} /></Field>
            <Field label="Drug / Lab License No"><input value={form.drugLicenseNo || ''} onChange={(e) => setForm({ ...form, drugLicenseNo: e.target.value })} className={inputCls} /></Field>
            <Field label="Payment Terms"><input value={form.paymentTerms || 'Net 30'} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} className={inputCls} /></Field>
            <Field label="Opening Balance (INR)"><input type="number" value={form.openingBalance ?? 0} onChange={(e) => setForm({ ...form, openingBalance: Number(e.target.value) })} className={inputCls} /></Field>
            <Field label="Status">
              <select value={form.status || 'Active'} onChange={(e) => setForm({ ...form, status: e.target.value as 'Active' | 'Inactive' })} className={inputCls}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </Field>
            <Field label="Supplies / Notes" className="sm:col-span-2">
              <input value={form.supplyNotes || ''} onChange={(e) => setForm({ ...form, supplyNotes: e.target.value })} placeholder="e.g. HbA1c cartridges, diabetic strips, cardiac tablets..." className={inputCls} />
            </Field>
            <Field label="Address" className="sm:col-span-2"><input value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputCls} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" className={btnPrimaryCls}>Save Distributor</button>
          </div>
        </form>
      </Modal>

      <DistributorBillModal
        distributor={billDist}
        existingPurchasesCount={purchases.length}
        medicines={medicines}
        onClose={() => setBillDist(null)}
        onSubmit={onAddBill}
      />

      <DistributorPaymentModal
        distributor={payDist}
        purchases={purchases}
        expenses={expenses}
        onClose={() => setPayDist(null)}
        onSubmit={onAddPayment}
      />

      {onAddService && (
        <DistributorServiceModal
          distributor={serviceDist}
          expenses={expenses}
          onClose={() => setServiceDist(null)}
          onSubmit={onAddService}
        />
      )}

      <DistributorHistoryModal
        distributor={historyState?.dist || null}
        initialTab={historyState?.tab || 'items'}
        purchases={purchases}
        expenses={expenses}
        canCreate={canCreate}
        canEdit={canEdit}
        canPay={canPay ?? canEdit}
        onAddBill={(d) => setBillDist(d)}
        onAddPayment={(d) => setPayDist(d)}
        onAddService={onAddService ? (d) => setServiceDist(d) : undefined}
        onClose={() => setHistoryState(null)}
      />

      <Modal
        open={importOpen}
        onClose={() => !importing && setImportOpen(false)}
        title="Import Distributors (Excel / CSV)"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
            Upload an <code>.xlsx</code>, <code>.xls</code>, or <code>.csv</code> file with supplier details. Existing distributors with the same company name or GSTIN are automatically skipped.
          </p>

          <div className="grid sm:grid-cols-2 gap-3.5 items-end">
            <Field label="Default Type (when column is blank)">
              <select
                value={importDefaultType}
                onChange={(e) => setImportDefaultType(e.target.value as 'Pharmacy' | 'Laboratory' | 'Both')}
                className={inputCls}
                disabled={importing}
              >
                <option value="Pharmacy">Pharmacy</option>
                <option value="Laboratory">Laboratory</option>
                <option value="Both">Both Pharmacy &amp; Laboratory</option>
              </select>
            </Field>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <button
                type="button"
                onClick={downloadDistributorTemplate}
                className={btnSecondaryCls}
              >
                <Download className="w-4 h-4" /> Template
              </button>
              <label className={`${btnPrimaryCls} ${importing ? 'opacity-50 pointer-events-none' : ''}`}>
                <Upload className="w-4 h-4" /> Select File
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleImportFile}
                />
              </label>
            </div>
          </div>

          {importError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/45 text-xs text-red-700 dark:text-[#FCA5A5]">
              {importError}
            </div>
          )}

          {importRows.length > 0 && (
            <div className="space-y-3 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  {importFileName} · {importRows.length} row(s) parsed
                </span>
                {importDuplicates > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[#B45309] dark:text-[#FBBF24]">
                    <AlertTriangle className="w-3.5 h-3.5" /> {importDuplicates} duplicate(s) will be skipped
                  </span>
                )}
              </div>

              <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg max-h-56">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                      {Object.keys(importRows[0]).map((k) => (
                        <th key={k} className="py-2 px-3 font-medium whitespace-nowrap">{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 5).map((r, i) => (
                      <tr key={i} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                        {Object.keys(importRows[0]).map((k) => (
                          <td key={k} className="py-2 px-3 text-[#334155] dark:text-[#CBD5E1] whitespace-nowrap">
                            {String(r[k] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {importRows.length > 5 && (
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Showing first 5 of {importRows.length} rows.</p>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <button
              type="button"
              disabled={importing}
              onClick={() => setImportOpen(false)}
              className={btnSecondaryCls}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || importRows.length === 0}
              onClick={handleConfirmImport}
              className={btnPrimaryCls}
            >
              {importing ? 'Importing...' : `Confirm Import (${importRows.length} rows)`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
