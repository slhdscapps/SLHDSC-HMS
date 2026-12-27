import React, { useEffect, useMemo, useState } from 'react';
import {
  Truck,
  Pill,
  FlaskConical,
  Download,
  Wallet,
  Pencil,
  FilePlus2,
  ListChecks,
  Trash2,
  Search,
  Wrench,
  Printer,
} from 'lucide-react';
import {
  Distributor,
  Expense,
  Medicine,
  PharmacyPurchase,
} from '../../lib/types';
import { todayStr } from '../../lib/firebase';
import { downloadDistributorStatementPdf, printDistributorStatementPdf } from '../../lib/pdf';
import {
  Modal,
  Field,
  StatusText,
  inputCls,
  btnPrimaryCls,
  btnSecondaryCls,
  btnGhostCls,
  formatCurrency,
} from '../ui/Primitives';

export interface DistributorPaymentPayload {
  distributor: Distributor;
  amount: number;
  date: string;
  paymentMode: Expense['paymentMode'];
  referenceNo?: string;
  notes?: string;
  targetPurchaseId?: string;
}

export interface DistributorStockAddition {
  medicineId: string;
  addQty: number;
  createNewBatch?: boolean;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  unitPrice?: number;
  gstPercent?: number;
  mrp?: number;
  sellingPrice?: number;
  boxNumber?: string;
}

export interface DistributorBillPayload {
  distributor: Distributor;
  purchase: Omit<PharmacyPurchase, 'id' | 'createdBy'>;
  stockAdditions: DistributorStockAddition[];
  paidMode?: Expense['paymentMode'];
  referenceNo?: string;
}

export interface DistributorServicePayload {
  distributor: Distributor;
  amount: number;
  date: string;
  paymentMode?: Expense['paymentMode'];
  notes?: string;
}

const effectiveType = (d: Distributor): 'Pharmacy' | 'Laboratory' | 'Both' =>
  d.distributorType || 'Pharmacy';

export function getDistributorPurchases(dist: Distributor, purchases: PharmacyPurchase[]) {
  return purchases
    .filter((p) => p.supplierId === dist.id)
    .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''));
}

export function getDistributorPayments(dist: Distributor, expenses: Expense[]) {
  const code = (dist.distributorCode || '').toLowerCase();
  const name = (dist.companyName || '').toLowerCase();
  return expenses
    .filter((e) => {
      const cat = (e.category || '').toLowerCase();
      if (cat.includes('service')) return false;
      if (!cat.includes('reagent') && !cat.includes('supplier') && !cat.includes('distributor') && !cat.includes('medicine') && !cat.includes('pharmacy')) {
        return false;
      }
      const vendorMatch = e.vendor && e.vendor.toLowerCase() === name;
      const codeMatch = code && `${e.description || ''} ${e.notes || ''}`.toLowerCase().includes(code);
      return Boolean(vendorMatch || codeMatch);
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export function getDistributorServices(dist: Distributor, expenses: Expense[]) {
  const code = (dist.distributorCode || '').toLowerCase();
  const name = (dist.companyName || '').toLowerCase();
  return expenses
    .filter((e) => {
      const cat = (e.category || '').toLowerCase();
      if (!cat.includes('service')) return false;
      const vendorMatch = e.vendor && e.vendor.toLowerCase() === name;
      const codeMatch = code && `${e.description || ''} ${e.notes || ''}`.toLowerCase().includes(code);
      return Boolean(vendorMatch || codeMatch);
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export function computeAmountPaidTillNow(
  dist: Distributor,
  supPurchases: PharmacyPurchase[],
  supPayments: Expense[]
) {
  const paidOnBills = supPurchases.reduce((s, p) => s + (p.paidAmount || 0), 0);
  const paidViaVouchers = supPayments.reduce((s, e) => s + (e.amount || 0), 0);
  // Avoid double-counting when a bill payment also creates an expense voucher:
  // vouchers represent actual cash/UPI/bank payouts recorded; paidOnBills includes initial payments on bills.
  return Math.max(paidOnBills, paidViaVouchers);
}

interface CardProps {
  distributor: Distributor;
  purchases: PharmacyPurchase[];
  expenses?: Expense[];
  context?: 'all' | 'pharmacy' | 'lab';
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canSeeFinance?: boolean;
  onAddBill?: (d: Distributor) => void;
  onAddPayment?: (d: Distributor) => void;
  onViewHistory?: (d: Distributor, initialTab: 'items' | 'bills' | 'payments') => void;
  onEdit?: (d: Distributor) => void;
  onDelete?: (d: Distributor) => Promise<void> | void;
}

export function DistributorCard({
  distributor: d,
  purchases,
  expenses = [],
  context = 'all',
  canCreate = false,
  canEdit = false,
  canDelete,
  canSeeFinance = true,
  onAddBill,
  onAddPayment,
  onViewHistory,
  onEdit,
  onDelete,
}: CardProps) {
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const allowDelete = Boolean((canDelete ?? canEdit) && onDelete);
  const supPurchases = useMemo(() => getDistributorPurchases(d, purchases), [d, purchases]);
  const supPayments = useMemo(() => getDistributorPayments(d, expenses), [d, expenses]);
  const totalBilled = useMemo(
    () => supPurchases.reduce((s, p) => s + (p.totalAmount || 0), 0),
    [supPurchases]
  );
  const amountPaidTillNow = useMemo(
    () => computeAmountPaidTillNow(d, supPurchases, supPayments),
    [d, supPurchases, supPayments]
  );
  const totalItemsPurchased = useMemo(
    () => supPurchases.reduce((s, p) => s + (p.items?.length || 0), 0),
    [supPurchases]
  );

  const dType = effectiveType(d);
  const iconBoxCls =
    dType === 'Laboratory'
      ? 'bg-[#E0F2FE] dark:bg-[#0284C7]/25 text-[#0284C7] dark:text-[#38BDF8]'
      : dType === 'Both'
      ? 'bg-[#CCFBF1] dark:bg-[#0F766E]/25 text-[#0F766E] dark:text-[#2DD4BF]'
      : 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#059669] dark:text-[#34D399]';
  const typeTextCls =
    dType === 'Laboratory'
      ? 'text-[#0284C7] dark:text-[#38BDF8]'
      : dType === 'Both'
      ? 'text-[#0F766E] dark:text-[#2DD4BF]'
      : 'text-[#059669] dark:text-[#34D399]';
  const hoverBorder =
    dType === 'Laboratory'
      ? 'hover:border-[#7DD3FC] dark:hover:border-[#38BDF8]/70'
      : dType === 'Both'
      ? 'hover:border-[#5EEAD4] dark:hover:border-[#14B8A6]/70'
      : 'hover:border-[#6EE7B7] dark:hover:border-[#10B981]/70';

  const itemsLabel =
    context === 'lab' || dType === 'Laboratory'
      ? 'Reagents Purchased'
      : dType === 'Both'
      ? 'Reagents & Items'
      : 'Items Purchased';

  return (
    <div className={`bg-white dark:bg-[#111827] border border-[#DCE6EE] dark:border-[#1E293B] ${hoverBorder} rounded-2xl p-5 space-y-4 transition-colors`}>
      {/* Header row with Name + Balance Due + Amount Paid Till Now */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBoxCls}`}>
            {dType === 'Laboratory' ? (
              <FlaskConical className="w-5 h-5" />
            ) : dType === 'Both' ? (
              <Truck className="w-5 h-5" />
            ) : (
              <Pill className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{d.companyName}</h3>
              <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
              <StatusText status={d.status} />
            </div>
            <p className="text-xs text-[#5B6B7F] dark:text-[#94A3B8] mt-0.5 tabular-nums">
              <span className={`font-medium ${typeTextCls}`}>
                {dType === 'Both' ? 'Pharmacy & Lab' : dType}
              </span>
              <span className="mx-1.5 text-[#CBD5E1] dark:text-[#475569]">·</span>
              <span className="font-mono">{d.distributorCode}</span>
              <span className="mx-1.5 text-[#CBD5E1] dark:text-[#475569]">·</span>
              <span>{d.paymentTerms || 'Net 30'}</span>
            </p>
          </div>
        </div>

        {/* Financial summary: Balance Due beside Amount Paid Till Now */}
        <div className="flex items-stretch gap-2.5 shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-[#FEF2F2]/70 dark:bg-[#DC2626]/15 border border-[#FECACA]/70 dark:border-[#DC2626]/45 text-right min-w-[104px]">
            <div className="text-[10px] font-medium text-[#991B1B] dark:text-[#FCA5A5]">Balance Due</div>
            <div
              className={`text-sm font-mono font-semibold tabular-nums ${
                (d.currentBalance || 0) > 0 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#059669] dark:text-[#34D399]'
              }`}
            >
              {canSeeFinance ? formatCurrency(d.currentBalance || 0) : '—'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onViewHistory?.(d, 'payments')}
            className="px-3 py-1.5 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50 hover:border-[#34D399] dark:hover:border-[#34D399]/70 text-right min-w-[116px] transition-colors cursor-pointer"
            title="Click to view all payments done to this distributor"
          >
            <div className="text-[10px] font-medium text-[#065F46] dark:text-[#6EE7B7]">Paid Till Now</div>
            <div className="text-sm font-mono font-semibold tabular-nums text-[#047857] dark:text-[#34D399]">
              {canSeeFinance ? formatCurrency(amountPaidTillNow) : '—'}
            </div>
          </button>
        </div>
      </div>

      {/* Contact & summary metadata */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-[#475569] dark:text-[#CBD5E1] border-t border-[#F1F5F9] dark:border-[#1E293B] pt-3">
        <div><strong>Contact:</strong> {d.contactPerson || '-'}</div>
        <div><strong>Phone:</strong> <span className="font-mono tabular-nums">{d.phone}</span></div>
        <div><strong>GSTIN:</strong> <span className="font-mono">{d.gstin || '-'}</span></div>
        <div><strong>License / DL:</strong> <span className="font-mono">{d.drugLicenseNo || '-'}</span></div>
        <div>
          <strong>Bills:</strong>{' '}
          <span className="font-mono tabular-nums">
            {supPurchases.length} ({canSeeFinance ? formatCurrency(totalBilled) : '—'})
          </span>
        </div>
        <div>
          <strong>{itemsLabel}:</strong>{' '}
          <span className="font-mono tabular-nums">{totalItemsPurchased} line{totalItemsPurchased === 1 ? '' : 's'}</span>
        </div>
        {d.supplyNotes && (
          <div className="col-span-2 text-[#5B6B7F] dark:text-[#94A3B8]"><strong>Supplies:</strong> {d.supplyNotes}</div>
        )}
      </div>

      {/* Action buttons right on every distributor card */}
      <div className="flex items-center justify-between gap-2 border-t border-[#F1F5F9] dark:border-[#1E293B] pt-3 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {canCreate && onAddBill && (
            <button
              type="button"
              onClick={() => onAddBill(d)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0369A1] dark:text-[#38BDF8] bg-[#F0F9FF] dark:bg-[#0284C7]/15 hover:bg-[#E0F2FE] dark:hover:bg-[#0284C7]/35 border border-[#BAE6FD] dark:border-[#0284C7]/50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> Add Bill
            </button>
          )}
          {onViewHistory && (
            <button
              type="button"
              onClick={() => onViewHistory(d, 'items')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#4338CA] dark:text-[#A5B4FC] bg-[#EEF2FF] dark:bg-[#4F46E5]/15 hover:bg-[#E0E7FF] dark:hover:bg-[#4F46E5]/35 border border-[#C7D2FE] dark:border-[#4F46E5]/50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <ListChecks className="w-3.5 h-3.5" /> {itemsLabel}
            </button>
          )}
          {canEdit && onAddPayment && (
            <button
              type="button"
              onClick={() => onAddPayment(d)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#047857] dark:text-[#34D399] bg-[#ECFDF5] dark:bg-[#059669]/15 hover:bg-[#D1FAE5] dark:hover:bg-[#059669]/35 border border-[#A7F3D0] dark:border-[#059669]/50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Wallet className="w-3.5 h-3.5" /> Add Payment
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              downloadDistributorStatementPdf(
                d,
                supPurchases,
                supPayments,
                getDistributorServices(d, expenses)
              )
            }
            className={btnGhostCls}
          >
            <Download className="w-3.5 h-3.5" /> Statement
          </button>
          {canEdit && onEdit && (
            <button type="button" onClick={() => onEdit(d)} className={btnGhostCls}>
              <Pencil className="w-3.5 h-3.5" /> Edit
            </button>
          )}
          {allowDelete && (
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="px-2 py-1 text-xs font-medium text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1"
              title="Delete distributor"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          )}
        </div>
      </div>

      <Modal
        open={confirmDeleteOpen}
        onClose={() => !deleting && setConfirmDeleteOpen(false)}
        title="Delete Distributor"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
            Are you sure you want to delete <strong className="text-[#0F172A] dark:text-[#F1F5F9]">{d.companyName}</strong>{' '}
            <span className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">({d.distributorCode})</span>?
          </p>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
            This removes the supplier profile from your directory. Existing purchase bills and payment vouchers are preserved in your records.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDeleteOpen(false)}
              className={btnSecondaryCls}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                if (!onDelete) return;
                setDeleting(true);
                try {
                  await onDelete(d);
                  setConfirmDeleteOpen(false);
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
      </Modal>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* ADD BILL MODAL (Bill amount kept separate from medicine stock entry)       */
/* -------------------------------------------------------------------------- */

export function DistributorBillModal({
  distributor,
  existingPurchasesCount,
  onClose,
  onSubmit,
}: {
  distributor: Distributor | null;
  existingPurchasesCount: number;
  medicines?: Medicine[];
  onClose: () => void;
  onSubmit: (payload: DistributorBillPayload) => Promise<void>;
}) {
  const isLab = distributor?.distributorType === 'Laboratory';
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayStr());
  const [billAmount, setBillAmount] = useState<string>('');
  const [paidNow, setPaidNow] = useState<string>('0');
  const [paidMode, setPaidMode] = useState<Expense['paymentMode']>('DMK Account');
  const [referenceNo, setReferenceNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (distributor) {
      setInvoiceNo('');
      setInvoiceDate(todayStr());
      setBillAmount('');
      setPaidNow('0');
      setPaidMode('DMK Account');
      setReferenceNo('');
      setRemarks('');
    }
  }, [distributor?.id]);

  if (!distributor) return null;

  const billNum = Number(billAmount) || 0;
  const totalAmount = billNum > 0 ? Number(billNum.toFixed(2)) : 0;
  const paidNum = Math.min(totalAmount, Math.max(0, Number(paidNow) || 0));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalAmount <= 0) return;
    setSaving(true);
    try {
      const prefix = isLab ? 'LAB-PO' : 'PO';
      const poNumber = `${prefix}-${new Date().getFullYear()}-${String(existingPurchasesCount + 1).padStart(3, '0')}`;
      const status: PharmacyPurchase['paymentStatus'] =
        paidNum >= totalAmount && totalAmount > 0 ? 'Paid' : paidNum > 0 ? 'Partial' : 'Pending';

      await onSubmit({
        distributor,
        purchase: {
          poNumber,
          invoiceNo: invoiceNo.trim() || `INV-${Date.now().toString().slice(-5)}`,
          invoiceDate: invoiceDate || todayStr(),
          supplierId: distributor.id,
          supplierName: distributor.companyName,
          items: [],
          subtotal: totalAmount,
          discount: 0,
          gstAmount: 0,
          totalAmount,
          paidAmount: paidNum,
          paymentStatus: status,
          ...(remarks.trim() ? { remarks: remarks.trim().slice(0, 500) } : {}),
          status: 'Approved',
        },
        stockAdditions: [],
        paidMode,
        referenceNo: referenceNo.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Add Bill · ${distributor.companyName}`}
      subtitle="Record distributor bill amount separately from medicine stock entry"
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3.5">
          <Field label="Distributor Invoice / Bill No" required>
            <input
              required
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              placeholder="e.g. INV-2026-4412"
              className={inputCls}
            />
          </Field>
          <Field label="Bill Date" required>
            <input
              type="date"
              required
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>

        <div className="grid sm:grid-cols-2 gap-3.5">
          <Field label="Bill Amount (INR)" required>
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={billAmount}
              onChange={(e) => setBillAmount(e.target.value)}
              placeholder="0.00"
              className={`${inputCls} font-mono`}
            />
          </Field>
          <Field label="Paid Now (INR)">
            <input
              type="number"
              min={0}
              max={totalAmount > 0 ? totalAmount : undefined}
              step="0.01"
              value={paidNow}
              onChange={(e) => setPaidNow(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </Field>
        </div>

        <div className="grid sm:grid-cols-2 gap-3.5">
          <Field label="Payment Mode">
            <select
              value={paidMode}
              onChange={(e) => setPaidMode(e.target.value as Expense['paymentMode'])}
              className={inputCls}
            >
              <option value="Cash">Cash</option>
              <option value="PhonePe">PhonePe</option>
              <option value="DMK Account">DMK Account</option>
            </select>
          </Field>
          <Field label="Ref / UTR No">
            <input
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="Optional"
              className={`${inputCls} font-mono`}
            />
          </Field>
        </div>

        <Field label="Remarks">
          <input
            value={remarks}
            maxLength={500}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Optional notes, credit note adjustment, delivery remarks..."
            className={inputCls}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/50 text-xs font-mono tabular-nums">
          <span className="text-sm text-[#0F172A] dark:text-[#F1F5F9]">Bill Amount: <strong>{formatCurrency(totalAmount)}</strong></span>
          <span className="text-[#047857] dark:text-[#34D399]">Paid Now: <strong>{formatCurrency(paidNum)}</strong></span>
          <span className="text-[#B91C1C] dark:text-[#F87171]">Added to Due: <strong>{formatCurrency(Math.max(0, totalAmount - paidNum))}</strong></span>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btnSecondaryCls}>Cancel</button>
          <button type="submit" disabled={saving || totalAmount <= 0} className={btnPrimaryCls}>
            {saving ? 'Saving Bill...' : 'Save Bill & Update Ledger'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* ADD PAYMENT MODAL (Cash / UPI / Card / Bank + Auto Expense Voucher)        */
/* -------------------------------------------------------------------------- */

export function DistributorPaymentModal({
  distributor,
  purchases,
  expenses = [],
  onClose,
  onSubmit,
}: {
  distributor: Distributor | null;
  purchases: PharmacyPurchase[];
  expenses?: Expense[];
  onClose: () => void;
  onSubmit: (payload: DistributorPaymentPayload) => Promise<void>;
}) {
  const supPurchases = useMemo(
    () => (distributor ? getDistributorPurchases(distributor, purchases) : []),
    [distributor, purchases]
  );
  const supPayments = useMemo(
    () => (distributor ? getDistributorPayments(distributor, expenses) : []),
    [distributor, expenses]
  );
  const unpaidBills = supPurchases.filter((p) => (p.totalAmount || 0) - (p.paidAmount || 0) > 0);
  const paidTillNow = distributor ? computeAmountPaidTillNow(distributor, supPurchases, supPayments) : 0;

  const [amount, setAmount] = useState<string>(String(distributor?.currentBalance || 0));
  const [date, setDate] = useState(todayStr());
  const [paymentMode, setPaymentMode] = useState<Expense['paymentMode']>('DMK Account');
  const [referenceNo, setReferenceNo] = useState('');
  const [targetPurchaseId, setTargetPurchaseId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (distributor) {
      setAmount(String(distributor.currentBalance || 0));
      setDate(todayStr());
      setPaymentMode('DMK Account');
      setReferenceNo('');
      setTargetPurchaseId('');
      setNotes('');
    }
  }, [distributor?.id, distributor?.currentBalance]);

  if (!distributor) return null;

  return (
    <Modal
      open
      onClose={onClose}
      title={`Add Payment · ${distributor.companyName}`}
      subtitle={`Current Due: ${formatCurrency(distributor.currentBalance || 0)} · Paid Till Now: ${formatCurrency(paidTillNow)}`}
      maxWidth="max-w-md"
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const amt = Number(amount) || 0;
          if (amt <= 0) return;
          setSaving(true);
          try {
            await onSubmit({
              distributor,
              amount: amt,
              date: date || todayStr(),
              paymentMode,
              referenceNo: referenceNo.trim(),
              notes: notes.trim(),
              targetPurchaseId: targetPurchaseId || undefined,
            });
            onClose();
          } finally {
            setSaving(false);
          }
        }}
        className="space-y-3.5"
      >
        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="p-2.5 rounded-xl bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/45">
            <div className="text-[11px] text-[#991B1B] dark:text-[#FCA5A5]">Balance Due</div>
            <div className="text-base font-mono font-semibold text-[#B91C1C] dark:text-[#F87171] tabular-nums">
              {formatCurrency(distributor.currentBalance || 0)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50">
            <div className="text-[11px] text-[#065F46] dark:text-[#6EE7B7]">Paid Till Now</div>
            <div className="text-base font-mono font-semibold text-[#047857] dark:text-[#34D399] tabular-nums">
              {formatCurrency(paidTillNow)}
            </div>
          </div>
        </div>

        <Field label="Payment Amount (INR)" required>
          <input
            type="number"
            min={1}
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`${inputCls} font-mono`}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Payment Date" required>
            <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Payment Mode" required>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as Expense['paymentMode'])}
              className={inputCls}
            >
              <option value="Cash">Cash</option>
              <option value="PhonePe">PhonePe</option>
              <option value="DMK Account">DMK Account</option>
            </select>
          </Field>
        </div>

        {unpaidBills.length > 0 && (
          <Field label="Allocate Against Bill (Optional)">
            <select
              value={targetPurchaseId}
              onChange={(e) => setTargetPurchaseId(e.target.value)}
              className={inputCls}
            >
              <option value="">Auto-allocate to oldest unpaid bills</option>
              {unpaidBills.map((b) => {
                const due = Math.max(0, b.totalAmount - (b.paidAmount || 0));
                return (
                  <option key={b.id} value={b.id}>
                    {b.invoiceNo} ({b.invoiceDate}) — Due {formatCurrency(due)}
                  </option>
                );
              })}
            </select>
          </Field>
        )}

        <Field label="Reference / UTR / Cheque No">
          <input
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
            placeholder="e.g. UTR123456789"
            className={`${inputCls} font-mono`}
          />
        </Field>
        <Field label="Notes">
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Payment remarks..."
            className={inputCls}
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecondaryCls}>Cancel</button>
          <button type="submit" disabled={saving} className={btnPrimaryCls}>
            {saving ? 'Recording...' : 'Record Payment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* ADD SERVICE MODAL (Service Amount + Date)                                  */
/* -------------------------------------------------------------------------- */

export function DistributorServiceModal({
  distributor,
  expenses = [],
  onClose,
  onSubmit,
}: {
  distributor: Distributor | null;
  expenses?: Expense[];
  onClose: () => void;
  onSubmit: (payload: DistributorServicePayload) => Promise<void>;
}) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayStr());
  const [paymentMode, setPaymentMode] = useState<Expense['paymentMode']>('DMK Account');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const supServices = useMemo(
    () => (distributor ? getDistributorServices(distributor, expenses) : []),
    [distributor, expenses]
  );
  const totalService = useMemo(
    () => supServices.reduce((s, e) => s + (e.amount || 0), 0),
    [supServices]
  );

  useEffect(() => {
    if (distributor) {
      setAmount('');
      setDate(todayStr());
      setPaymentMode('DMK Account');
      setNotes('');
    }
  }, [distributor?.id]);

  if (!distributor) return null;

  return (
    <Modal
      open
      onClose={onClose}
      title={`Add Service · ${distributor.companyName}`}
      subtitle={`Total Service Till Date: ${formatCurrency(totalService)} (${supServices.length} entr${supServices.length === 1 ? 'y' : 'ies'})`}
      maxWidth="max-w-md"
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const amt = Number(amount) || 0;
          if (amt <= 0) return;
          setSaving(true);
          try {
            await onSubmit({
              distributor,
              amount: Number(amt.toFixed(2)),
              date: date || todayStr(),
              paymentMode,
              notes: notes.trim(),
            });
            onClose();
          } finally {
            setSaving(false);
          }
        }}
        className="space-y-3.5"
      >
        <div className="p-3 rounded-xl bg-[#EFF6FF] dark:bg-[#2563EB]/15 border border-[#BFDBFE] dark:border-[#2563EB]/50 text-center">
          <div className="text-[11px] text-[#1E40AF] dark:text-[#93C5FD]">Total Service Till Date</div>
          <div className="text-lg font-mono font-semibold text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums">
            {formatCurrency(totalService)}
          </div>
        </div>

        <Field label="Service Amount (INR)" required>
          <input
            type="number"
            min="0.01"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className={`${inputCls} font-mono`}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Service Date" required>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Payment Mode">
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as Expense['paymentMode'])}
              className={inputCls}
            >
              <option value="Cash">Cash</option>
              <option value="PhonePe">PhonePe</option>
              <option value="DMK Account">DMK Account</option>
            </select>
          </Field>
        </div>
        <Field label="Remarks / Service Details">
          <input
            value={notes}
            maxLength={500}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional (e.g. AMC, calibration, repair, delivery)..."
            className={inputCls}
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecondaryCls}>Cancel</button>
          <button type="submit" disabled={saving || (Number(amount) || 0) <= 0} className={btnPrimaryCls}>
            {saving ? 'Saving...' : 'Save Service'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* REAGENTS / ITEMS, BILLS, PAYMENTS & SERVICES HISTORY MODAL                 */
/* -------------------------------------------------------------------------- */

export function DistributorHistoryModal({
  distributor,
  initialTab = 'items',
  purchases,
  expenses = [],
  canCreate = false,
  canEdit = false,
  canPay,
  onAddBill,
  onAddPayment,
  onAddService,
  onClose,
}: {
  distributor: Distributor | null;
  initialTab?: 'items' | 'bills' | 'payments' | 'services';
  purchases: PharmacyPurchase[];
  expenses?: Expense[];
  canCreate?: boolean;
  canEdit?: boolean;
  canPay?: boolean;
  onAddBill?: (d: Distributor) => void;
  onAddPayment?: (d: Distributor) => void;
  onAddService?: (d: Distributor) => void;
  onClose: () => void;
}) {
  const [subTab, setSubTab] = useState<'items' | 'bills' | 'payments' | 'services'>(initialTab);
  const [search, setSearch] = useState('');

  useEffect(() => {
    setSubTab(initialTab);
    setSearch('');
  }, [distributor?.id, initialTab]);

  const supPurchases = useMemo(
    () => (distributor ? getDistributorPurchases(distributor, purchases) : []),
    [distributor, purchases]
  );
  const supPayments = useMemo(
    () => (distributor ? getDistributorPayments(distributor, expenses) : []),
    [distributor, expenses]
  );
  const supServices = useMemo(
    () => (distributor ? getDistributorServices(distributor, expenses) : []),
    [distributor, expenses]
  );

  const flatItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = supPurchases.flatMap((p) =>
      (p.items || []).map((it, idx) => ({
        key: `${p.id}-${idx}`,
        invoiceNo: p.invoiceNo,
        poNumber: p.poNumber,
        invoiceDate: p.invoiceDate,
        name: it.name,
        batchNo: it.batchNo || '-',
        expiryDate: it.expiryDate || '-',
        qty: it.qty,
        unitPrice: it.unitPrice,
        gstPercent: it.gstPercent ?? 0,
        amount: it.amount,
      }))
    );
    if (!q) return list;
    return list.filter((it) =>
      `${it.name} ${it.batchNo} ${it.invoiceNo} ${it.poNumber}`.toLowerCase().includes(q)
    );
  }, [supPurchases, search]);

  if (!distributor) return null;

  const totalBilled = supPurchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
  const paidTillNow = computeAmountPaidTillNow(distributor, supPurchases, supPayments);
  const totalService = supServices.reduce((s, e) => s + (e.amount || 0), 0);
  const isLab = distributor.distributorType === 'Laboratory';
  const itemsTabTitle = isLab ? 'Reagents Purchased' : distributor.distributorType === 'Both' ? 'Reagents & Items' : 'Items Purchased';

  return (
    <Modal
      open
      onClose={onClose}
      title={`${distributor.companyName} · Ledger & Purchases`}
      subtitle={`${distributor.distributorCode} · ${distributor.phone}`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0284C7]/15 border border-[#BAE6FD] dark:border-[#0284C7]/50">
            <div className="text-[11px] font-medium text-[#0369A1] dark:text-[#38BDF8]">Total Billed ({supPurchases.length} bills)</div>
            <div className="text-lg font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">{formatCurrency(totalBilled)}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50">
            <div className="text-[11px] font-medium text-[#065F46] dark:text-[#6EE7B7]">Amount Paid Till Now</div>
            <div className="text-lg font-mono font-semibold text-[#047857] dark:text-[#34D399] tabular-nums">{formatCurrency(paidTillNow)}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/45">
            <div className="text-[11px] font-medium text-[#991B1B] dark:text-[#FCA5A5]">Balance Due</div>
            <div className="text-lg font-mono font-semibold text-[#B91C1C] dark:text-[#F87171] tabular-nums">{formatCurrency(distributor.currentBalance || 0)}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#EFF6FF] dark:bg-[#2563EB]/15 border border-[#BFDBFE] dark:border-[#2563EB]/50">
            <div className="text-[11px] font-medium text-[#1E40AF] dark:text-[#93C5FD]">Total Service ({supServices.length})</div>
            <div className="text-lg font-mono font-semibold text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums">{formatCurrency(totalService)}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6EE] dark:border-[#1E293B]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {([
              ['items', `${itemsTabTitle} (${flatItems.length})`],
              ['bills', `Bills (${supPurchases.length})`],
              ['payments', `Payments Done (${supPayments.length})`],
              ['services', `Services (${supServices.length})`],
            ] as ['items' | 'bills' | 'payments' | 'services', string][]).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSubTab(k)}
                className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === k
                    ? 'border-[#0284C7] text-[#0369A1] dark:text-[#38BDF8]'
                    : 'border-transparent text-[#5B6B7F] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pb-1.5">
            {canCreate && onAddBill && (
              <button
                type="button"
                onClick={() => { onClose(); onAddBill(distributor); }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0369A1] dark:text-[#38BDF8] bg-[#F0F9FF] dark:bg-[#0284C7]/15 border border-[#BAE6FD] dark:border-[#0284C7]/50 rounded-lg cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" /> Add Bill
              </button>
            )}
            {(canPay ?? canEdit) && onAddPayment && (
              <button
                type="button"
                onClick={() => { onClose(); onAddPayment(distributor); }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#047857] dark:text-[#34D399] bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50 rounded-lg cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" /> Add Payment
              </button>
            )}
            {(canCreate || canEdit) && onAddService && (
              <button
                type="button"
                onClick={() => { onClose(); onAddService(distributor); }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] bg-[#EFF6FF] dark:bg-[#2563EB]/15 border border-[#BFDBFE] dark:border-[#2563EB]/50 rounded-lg cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" /> Add Service
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                printDistributorStatementPdf(
                  distributor,
                  supPurchases,
                  supPayments,
                  supServices
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] bg-white dark:bg-[#111827] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] rounded-lg cursor-pointer"
              title="Print all ledger activities date-wise"
            >
              <Printer className="w-3.5 h-3.5" /> Print Ledger
            </button>
          </div>
        </div>

        {subTab === 'items' && (
          <div className="space-y-3">
            <div className="relative max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search reagent, item, batch, or invoice..."
                className={`${inputCls} pl-8 py-1.5 text-xs`}
              />
            </div>
            <div className="border border-[#DCE6EE] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0F172A] sticky top-0">
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2 px-3 font-medium">Date · Bill No</th>
                      <th className="py-2 px-3 font-medium">{isLab ? 'Reagent / Kit Name' : 'Item Name'}</th>
                      <th className="py-2 px-3 font-medium">Batch / Expiry</th>
                      <th className="py-2 px-3 font-medium text-right">Qty</th>
                      <th className="py-2 px-3 font-medium text-right">Rate</th>
                      <th className="py-2 px-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flatItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#64748B] dark:text-[#94A3B8]">
                          No purchased reagents or items recorded yet. Click <strong>Add Bill</strong> to add one.
                        </td>
                      </tr>
                    ) : (
                      flatItems.map((it) => (
                        <tr key={it.key} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                            <div>{it.invoiceDate}</div>
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{it.invoiceNo}</div>
                          </td>
                          <td className="py-2.5 px-3 font-medium text-[#0F172A] dark:text-[#F1F5F9]">{it.name}</td>
                          <td className="py-2.5 px-3 font-mono text-[#5B6B7F] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
                            {it.batchNo} · {it.expiryDate}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-right tabular-nums">{it.qty}</td>
                          <td className="py-2.5 px-3 font-mono text-right tabular-nums">{formatCurrency(it.unitPrice)}</td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-right tabular-nums">{formatCurrency(it.amount)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {subTab === 'bills' && (
          <div className="border border-[#DCE6EE] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-[#0F172A] sticky top-0">
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2 px-3 font-medium">Date</th>
                    <th className="py-2 px-3 font-medium">PO / Invoice</th>
                    <th className="py-2 px-3 font-medium">Items</th>
                    <th className="py-2 px-3 font-medium text-right">Total</th>
                    <th className="py-2 px-3 font-medium text-right">Paid</th>
                    <th className="py-2 px-3 font-medium text-right">Due</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {supPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[#64748B] dark:text-[#94A3B8]">
                        No bills added yet for this distributor.
                      </td>
                    </tr>
                  ) : (
                    supPurchases.map((p) => {
                      const due = Math.max(0, (p.totalAmount || 0) - (p.paidAmount || 0));
                      return (
                        <tr key={p.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">{p.invoiceDate}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                            <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{p.invoiceNo}</div>
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{p.poNumber}</div>
                          </td>
                          <td className="py-2.5 px-3 text-[#475569] dark:text-[#CBD5E1]">
                            {(p.items || []).length > 0 ? (
                              <div>{(p.items || []).map((i) => `${i.name} ×${i.qty}`).join(', ')}</div>
                            ) : (
                              <div className="italic text-[#94A3B8]">Bill entry</div>
                            )}
                            {p.remarks && (
                              <div className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] mt-0.5">Note: {p.remarks}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-right tabular-nums">{formatCurrency(p.totalAmount)}</td>
                          <td className="py-2.5 px-3 font-mono text-right tabular-nums text-[#047857] dark:text-[#34D399]">{formatCurrency(p.paidAmount || 0)}</td>
                          <td className="py-2.5 px-3 font-mono text-right tabular-nums text-[#B91C1C] dark:text-[#F87171]">{formatCurrency(due)}</td>
                          <td className="py-2.5 px-3"><StatusText status={p.paymentStatus} /></td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {subTab === 'payments' && (
          <div className="border border-[#DCE6EE] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-[#0F172A] sticky top-0">
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2 px-3 font-medium">Date</th>
                    <th className="py-2 px-3 font-medium">Voucher</th>
                    <th className="py-2 px-3 font-medium">Mode</th>
                    <th className="py-2 px-3 font-medium">Ref No</th>
                    <th className="py-2 px-3 font-medium">Notes / Description</th>
                    <th className="py-2 px-3 font-medium text-right">Amount Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {supPayments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[#64748B] dark:text-[#94A3B8]">
                        No separate payment vouchers recorded yet. Click <strong>Add Payment</strong> to record a payment.
                      </td>
                    </tr>
                  ) : (
                    supPayments.map((e) => (
                      <tr key={e.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">{e.date}</td>
                        <td className="py-2.5 px-3 font-mono text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">{e.voucherNo}</td>
                        <td className="py-2.5 px-3 text-[#475569] dark:text-[#CBD5E1]">{e.paymentMode}</td>
                        <td className="py-2.5 px-3 font-mono text-[#64748B] dark:text-[#94A3B8]">{e.referenceNo || '-'}</td>
                        <td className="py-2.5 px-3 text-[#475569] dark:text-[#CBD5E1]">{e.description}{e.notes ? ` · ${e.notes}` : ''}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-right text-[#047857] dark:text-[#34D399] tabular-nums">{formatCurrency(e.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {subTab === 'services' && (
          <div className="border border-[#DCE6EE] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-[#0F172A] sticky top-0">
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2 px-3 font-medium">Service Date</th>
                    <th className="py-2 px-3 font-medium">Voucher</th>
                    <th className="py-2 px-3 font-medium">Mode</th>
                    <th className="py-2 px-3 font-medium">Remarks / Details</th>
                    <th className="py-2 px-3 font-medium text-right">Service Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {supServices.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[#64748B] dark:text-[#94A3B8]">
                        No service entries recorded yet. Click <strong>Add Service</strong> to add one.
                      </td>
                    </tr>
                  ) : (
                    supServices.map((e) => (
                      <tr key={e.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">{e.date}</td>
                        <td className="py-2.5 px-3 font-mono text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">{e.voucherNo}</td>
                        <td className="py-2.5 px-3 text-[#475569] dark:text-[#CBD5E1]">{e.paymentMode}</td>
                        <td className="py-2.5 px-3 text-[#475569] dark:text-[#CBD5E1]">{e.notes || e.description}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-right text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums">{formatCurrency(e.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
