import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  Stethoscope,
  BedDouble,
  FlaskConical,
  Pill,
  Wallet,
  Download,
  Lock,
  TrendingUp,
  TrendingDown,
  Banknote,
  Smartphone,
  CreditCard,
  CalendarRange,
  FileSpreadsheet,
  Printer,
  Search,
  Truck,
  Building2,
  ArrowDownToLine,
  Send,
} from 'lucide-react';
import {
  Admission,
  Appointment,
  Distributor,
  Doctor,
  Expense,
  HospitalCounterClosing,
  Invoice,
  LabOrder,
  Medicine,
  Patient,
  PharmacyCounterClosing,
  PharmacyPurchase,
  PharmacySale,
  isAdminExpense,
  isPharmacyOrDistributorExpense,
} from '../../lib/types';
import {
  DistributorPaymentModal,
  DistributorPaymentPayload,
  computeAmountPaidTillNow,
  getDistributorPayments,
  getDistributorPurchases,
  getDistributorServices,
} from './DistributorCardPanel';
import { todayStr } from '../../lib/firebase';
import {
  downloadDailyCloseReportPdf,
  downloadPnlReportPdf,
  printCounterClosingsPdf,
  printDailyCloseReportPdf,
  printDistributorSummaryPdf,
  printPnlReportPdf,
} from '../../lib/pdf';
import { CashDenominationCounter } from '../ui/CashDenominationCounter';
import {
  DueCollectionFields,
  DueCollectionState,
  DueSplitResolvedEntry,
  createInitialDueCollectionState,
  resolveDueCollection,
} from '../ui/DueCollectionFields';
import { Field, Modal, SectionHeader, btnPrimaryCls, btnSecondaryCls, btnGhostCls, inputCls, formatCurrency } from '../ui/Primitives';
import { useTheme } from '../../lib/theme';

interface Props {
  patients: Patient[];
  doctors: Doctor[];
  appointments: Appointment[];
  admissions: Admission[];
  invoices: Invoice[];
  expenses: Expense[];
  pharmacySales: PharmacySale[];
  pharmacyPurchases?: PharmacyPurchase[];
  distributors?: Distributor[];
  hospitalCounterClosings?: HospitalCounterClosing[];
  pharmacyCounterClosings?: PharmacyCounterClosing[];
  medicines: Medicine[];
  labOrders: LabOrder[];
  canSeeFinance: boolean;
  isAdmin?: boolean;
  accessMode?: 'admin' | 'pharmacy' | 'staff';
  canPayDistributors?: boolean;
  canCollectDues?: boolean;
  staffName?: string;
  onAddDistributorPayment?: (payload: DistributorPaymentPayload) => Promise<void>;
  onRecordPayment?: (inv: Invoice, amount: number, mode: string, splitEntries?: DueSplitResolvedEntry[]) => Promise<void>;
  onCollectSaleDue?: (sale: PharmacySale, amount: number, mode: string, splitEntries?: DueSplitResolvedEntry[]) => Promise<void>;
  onCloseHospitalCounter?: (closing: Omit<HospitalCounterClosing, 'id' | 'createdBy'>) => Promise<void>;
  onClosePharmacyCounter?: (closing: Omit<PharmacyCounterClosing, 'id' | 'createdBy'>) => Promise<void>;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

type ReportTab = 'overview' | 'pnl' | 'distributors' | 'patient_dues' | 'closings';
type RangeMode = 'open_shift' | 'day' | 'week' | 'month' | 'all';
type PnlPreset = 'day' | 'week' | 'month' | 'last_month' | 'all' | 'custom';
type HeadKey =
  | 'op'
  | 'ip'
  | 'lab'
  | 'pharmacy'
  | 'expenses'
  | 'hospital_expenses'
  | 'pharmacy_expenses'
  | 'distributor_payments'
  | 'change_in';

interface HeadStats {
  key: HeadKey;
  title: string;
  subtitle: string;
  count: number;
  totalSale: number;
  cash: number;
  upi: number;
  cardBank: number;
  due: number;
  refund: number;
  dueReceived: number;
  dueReceivedCash: number;
  dueReceivedUpi: number;
  dueReceivedCardBank: number;
  refundCash: number;
  refundUpi: number;
  refundCardBank: number;
}

const COLORS = ['#0F766E', '#0F172A', '#64748B', '#D97706', '#2563EB', '#DC2626'];

const IP_CATEGORIES = new Set([
  'Admission & Bed Charges',
  'Nursing Charges',
  'Operation Theatre Charges',
]);

function makeEmptyHead(key: HeadKey, title: string, subtitle: string): HeadStats {
  return {
    key,
    title,
    subtitle,
    count: 0,
    totalSale: 0,
    cash: 0,
    upi: 0,
    cardBank: 0,
    due: 0,
    refund: 0,
    dueReceived: 0,
    dueReceivedCash: 0,
    dueReceivedUpi: 0,
    dueReceivedCardBank: 0,
    refundCash: 0,
    refundUpi: 0,
    refundCardBank: 0,
  };
}

function addModeBucket(
  target: { cash: number; upi: number; cardBank: number },
  mode: string | undefined,
  amount: number
) {
  if (!amount) return;
  const m = (mode || 'Cash').toLowerCase();
  if (m === 'credit' || m === 'due') return;
  if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) target.upi += amount;
  else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank' || m === 'neft' || m === 'rtgs') target.cardBank += amount;
  else target.cash += amount;
}

function shiftDateDays(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
}

function getLastMonthRange(refDate: string): { start: string; end: string } {
  const dt = new Date(`${refDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return { start: refDate, end: refDate };
  const firstOfPrev = new Date(dt.getFullYear(), dt.getMonth() - 1, 1);
  const lastOfPrev = new Date(dt.getFullYear(), dt.getMonth(), 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { start: fmt(firstOfPrev), end: fmt(lastOfPrev) };
}

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    }
  }
  return 0;
}

function getRecordTimeMs(
  rec: unknown,
  prefer: 'saleTimeMs' | 'createdAt' | 'updatedAt' = 'createdAt'
): number {
  if (!rec || typeof rec !== 'object') return 0;
  const r = rec as Record<string, unknown>;
  if (prefer === 'saleTimeMs') {
    const st = toMillis(r.saleTimeMs);
    if (st > 0) return st;
  }
  if (prefer === 'updatedAt') {
    const ut = toMillis(r.updatedAt);
    if (ut > 0) return ut;
  }
  const ct = toMillis(r.createdAt);
  if (ct > 0) return ct;
  return toMillis(r.updatedAt);
}

function isSinceClose(
  txTimeMs: number,
  txDateStr: string | undefined,
  cutoffMs: number,
  cutoffDateStr: string
): boolean {
  if (cutoffMs <= 0) return true;
  if (txTimeMs > 0) return txTimeMs > cutoffMs;
  if (!txDateStr) return false;
  if (!cutoffDateStr) return true;
  return txDateStr > cutoffDateStr;
}

export function ReportsView({
  patients,
  doctors,
  appointments,
  admissions,
  invoices,
  expenses,
  pharmacySales,
  pharmacyPurchases = [],
  distributors = [],
  hospitalCounterClosings = [],
  pharmacyCounterClosings = [],
  medicines,
  labOrders,
  canSeeFinance,
  isAdmin = true,
  accessMode,
  canPayDistributors = false,
  canCollectDues = false,
  staffName = 'Staff',
  onAddDistributorPayment,
  onRecordPayment,
  onCollectSaleDue,
  onCloseHospitalCounter,
  onClosePharmacyCounter,
  onNotify,
  onError,
}: Props) {
  const { isDark } = useTheme();
  const resolvedMode: 'admin' | 'pharmacy' | 'staff' = accessMode ?? (isAdmin ? 'admin' : 'staff');
  const isStaffDayCloseOnly = resolvedMode === 'staff';
  const isPharmacyMode = resolvedMode === 'pharmacy';
  const [reportTab, setReportTab] = useState<ReportTab>('overview');
  const [rangeMode, setRangeMode] = useState<RangeMode>(isStaffDayCloseOnly || isPharmacyMode ? 'open_shift' : 'day');
  const [selectedDate, setSelectedDate] = useState(todayStr());
  const [distSearch, setDistSearch] = useState('');
  const [distTypeFilter, setDistTypeFilter] = useState<'All' | 'Pharmacy' | 'Laboratory' | 'Both'>('All');
  const [distDueFilter, setDistDueFilter] = useState<'all' | 'due' | 'cleared'>('all');
  const [payingDist, setPayingDist] = useState<Distributor | null>(null);
  const [distPickerOpen, setDistPickerOpen] = useState(false);
  const [distPickerSearch, setDistPickerSearch] = useState('');

  // In Staff portal, allow recording payments only to non-pharmacy distributors (Laboratory / Both)
  const pickerDistributors = useMemo(
    () =>
      isStaffDayCloseOnly
        ? distributors.filter((d) => (d.distributorType || 'Pharmacy') !== 'Pharmacy')
        : distributors,
    [distributors, isStaffDayCloseOnly]
  );

  // Unified Patient Dues state
  const [dueSearch, setDueSearch] = useState('');
  const [dueDeptFilter, setDueDeptFilter] = useState<'all' | 'hospital' | 'pharmacy'>(isPharmacyMode ? 'pharmacy' : 'all');
  const [collectTarget, setCollectTarget] = useState<
    | { kind: 'invoice'; invoice: Invoice; invoiceNo: string; patientName: string; category: string; balanceDue: number }
    | { kind: 'sale'; sale: PharmacySale; invoiceNo: string; patientName: string; category: string; balanceDue: number }
    | null
  >(null);
  const [collectState, setCollectState] = useState<DueCollectionState>(() => createInitialDueCollectionState(0));
  const [collectingSaving, setCollectingSaving] = useState(false);

  // Direct Counter Closing modals inside Day Close
  const [hospCloseOpen, setHospCloseOpen] = useState(false);
  const [hospClosing, setHospClosing] = useState(false);
  const [hospDenomSummary, setHospDenomSummary] = useState('');
  const [hospCloseForm, setHospCloseForm] = useState({
    closedBy: staffName || 'Counter Staff',
    collectedBy: staffName || 'Management',
    collectedCash: '0',
    remarks: '',
  });

  const [phmCloseOpen, setPhmCloseOpen] = useState(false);
  const [phmClosing, setPhmClosing] = useState(false);
  const [phmDenomSummary, setPhmDenomSummary] = useState('');
  const [phmCloseForm, setPhmCloseForm] = useState({
    closedBy: staffName || 'Pharmacy Desk',
    collectedBy: staffName || 'Management',
    oldDueCashIn: '0',
    expensesOut: '0',
    expensesChangeIn: '0',
    returnsOut: '0',
    collectedCash: '0',
    remarks: '',
  });

  // Counter Closings History state
  const today = todayStr();
  const [closingCounterFilter, setClosingCounterFilter] = useState<'all' | 'Hospital' | 'Pharmacy'>(isPharmacyMode ? 'Pharmacy' : 'all');
  const [closingDateMode, setClosingDateMode] = useState<'all' | 'today' | 'week' | 'month' | 'custom'>('month');
  const [closingFrom, setClosingFrom] = useState(`${today.slice(0, 7)}-01`);
  const [closingTo, setClosingTo] = useState(today);

  // P&L Date Range state
  const [pnlPreset, setPnlPreset] = useState<PnlPreset>('month');
  const [pnlFromDate, setPnlFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [pnlToDate, setPnlToDate] = useState(today);

  const effectiveTab: ReportTab = isStaffDayCloseOnly
    ? 'overview'
    : isPharmacyMode && reportTab === 'pnl'
      ? 'overview'
      : reportTab;
  const effectiveRangeMode: RangeMode = isStaffDayCloseOnly ? 'open_shift' : rangeMode;

  const lastHospClose = useMemo(
    () => [...hospitalCounterClosings].sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0))[0] || null,
    [hospitalCounterClosings]
  );
  const lastPhmClose = useMemo(
    () => [...pharmacyCounterClosings].sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0))[0] || null,
    [pharmacyCounterClosings]
  );

  const rangeBounds = useMemo(() => {
    if (effectiveRangeMode === 'open_shift') {
      return {
        start: '',
        end: '',
        label: 'To Be Closed (Since Previous Close)',
      };
    }
    const start =
      effectiveRangeMode === 'day'
        ? selectedDate
        : effectiveRangeMode === 'week'
          ? shiftDateDays(selectedDate, -6)
          : effectiveRangeMode === 'month'
            ? `${selectedDate.slice(0, 7)}-01`
            : '';
    const end = effectiveRangeMode === 'month' ? `${selectedDate.slice(0, 7)}-31` : selectedDate;
    const label =
      effectiveRangeMode === 'day'
        ? selectedDate
        : effectiveRangeMode === 'week'
          ? `${start} to ${end}`
          : effectiveRangeMode === 'month'
            ? selectedDate.slice(0, 7)
            : 'All Time';
    return { start, end, label };
  }, [effectiveRangeMode, selectedDate]);

  const inRange = (d?: string) => {
    if (!d) return false;
    if (effectiveRangeMode === 'all' || effectiveRangeMode === 'open_shift') return true;
    return d >= rangeBounds.start && d <= rangeBounds.end;
  };

  const dailyClose = useMemo(() => {
    const lastHospCloseMs = lastHospClose?.closedAtMs || 0;
    const lastHospCloseDate = lastHospClose?.date || '';
    const lastPhmCloseMs = lastPhmClose?.closedAtMs || 0;
    const lastPhmCloseDate = lastPhmClose?.date || '';

    const inHospitalScope = (txTimeMs: number, txDateStr?: string) =>
      effectiveRangeMode === 'open_shift'
        ? isSinceClose(txTimeMs, txDateStr, lastHospCloseMs, lastHospCloseDate)
        : inRange(txDateStr);

    const inPharmacyScope = (txTimeMs: number, txDateStr?: string) =>
      effectiveRangeMode === 'open_shift'
        ? isSinceClose(txTimeMs, txDateStr, lastPhmCloseMs, lastPhmCloseDate)
        : inRange(txDateStr);

    const heads: Record<'op' | 'ip' | 'lab' | 'pharmacy' | 'expenses', HeadStats> = {
      op: makeEmptyHead('op', 'OP Bill', 'Consultation, Reg & Procedures'),
      ip: makeEmptyHead('ip', 'IP Bill', 'Admissions, Bed & OT Charges'),
      lab: makeEmptyHead('lab', 'Lab Bill', 'Shri Lakshmi Diagnostics'),
      pharmacy: makeEmptyHead('pharmacy', 'Pharmacy Bill', 'Shri Lakshmi Pharmacy'),
      expenses: makeEmptyHead('expenses', 'Expenses', 'Vouchers & Petty Cash'),
    };

    const headForInvoice = (inv: Invoice): 'op' | 'ip' | 'lab' | 'pharmacy' => {
      if (IP_CATEGORIES.has(inv.category)) return 'ip';
      if (inv.category === 'Laboratory Charges') return 'lab';
      if (inv.category === 'Pharmacy Charges') return 'pharmacy';
      return 'op';
    };

    // Track already-invoiced lab & OP entries to avoid double-counting
    const invoicedLabOrderNos = new Set<string>();
    const invoicedLabSignatures = new Set<string>();
    const invoicedOpKeys = new Set<string>();
    for (const inv of invoices) {
      if (inv.paymentStatus === 'Cancelled') continue;
      if (inv.category === 'Laboratory Charges') {
        const refs = (inv.notes || '').match(/LO-\d{4}-\d+/g);
        if (refs && refs.length > 0) {
          refs.forEach((r) => invoicedLabOrderNos.add(r));
        } else {
          invoicedLabSignatures.add(`${inv.patientId}|${inv.date}|${Math.round(inv.totalAmount)}`);
        }
      }

      const key = headForInvoice(inv);
      if (key === 'op') {
        invoicedOpKeys.add(`${inv.patientId}|${inv.date}`);
      }
      const h = heads[key];
      const isLinkedPharmacy =
        inv.category === 'Pharmacy Charges' && (inv.notes || '').startsWith('Linked from Pharmacy Bill');
      const inScope = key === 'pharmacy' ? inPharmacyScope : inHospitalScope;
      const invCreatedMs = getRecordTimeMs(inv, 'createdAt');
      const invUpdatedMs = getRecordTimeMs(inv, 'updatedAt');

      // Initial sale & due — skip linked pharmacy bills because pharmacySales owns the sale total
      if (!isLinkedPharmacy && inScope(invCreatedMs, inv.date)) {
        h.count += 1;
        h.totalSale += inv.totalAmount;
        if (inv.paymentStatus !== 'Refunded') {
          h.due += Math.max(0, inv.balanceDue);
        }

        if (inv.paymentHistory && inv.paymentHistory.length > 0) {
          for (const entry of inv.paymentHistory) {
            if (entry.type === 'Initial' && inScope(entry.timestampMs || invCreatedMs, entry.date)) {
              const bucket = { cash: 0, upi: 0, cardBank: 0 };
              addModeBucket(bucket, entry.mode, entry.amount);
              h.cash += bucket.cash;
              h.upi += bucket.upi;
              h.cardBank += bucket.cardBank;
            }
          }
        } else if (inv.paymentStatus === 'Refunded') {
          const bucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(bucket, inv.paymentMode, inv.paidAmount);
          h.refund += inv.paidAmount;
          h.refundCash += bucket.cash;
          h.refundUpi += bucket.upi;
          h.refundCardBank += bucket.cardBank;
        } else if (inv.splitPayments && inv.splitPayments.length > 0) {
          for (const sp of inv.splitPayments) {
            const bucket = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(bucket, sp.mode, Number(sp.amount) || 0);
            h.cash += bucket.cash;
            h.upi += bucket.upi;
            h.cardBank += bucket.cardBank;
          }
        } else {
          const bucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(bucket, inv.paymentMode, inv.paidAmount);
          h.cash += bucket.cash;
          h.upi += bucket.upi;
          h.cardBank += bucket.cardBank;
        }
      }

      // Subsequent due collections and refunds count at transaction time
      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (entry.type === 'Initial') continue;
          const entryMs = entry.timestampMs || (invUpdatedMs > invCreatedMs ? invUpdatedMs : invCreatedMs);
          if (!inScope(entryMs, entry.date)) continue;
          const bucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(bucket, entry.mode, entry.amount);
          if (entry.type === 'Due Received') {
            h.dueReceived += entry.amount;
            h.dueReceivedCash += bucket.cash;
            h.dueReceivedUpi += bucket.upi;
            h.dueReceivedCardBank += bucket.cardBank;
          } else if (entry.type === 'Refund') {
            h.refund += entry.amount;
            h.refundCash += bucket.cash;
            h.refundUpi += bucket.upi;
            h.refundCardBank += bucket.cardBank;
          }
        }
      }
    }

    // Include unbilled lab orders from Shri Lakshmi Diagnostics using exact paymentMode
    for (const order of labOrders) {
      const orderMs = getRecordTimeMs(order, 'createdAt');
      if (!inHospitalScope(orderMs, order.orderedDate)) continue;
      if (order.orderNo && invoicedLabOrderNos.has(order.orderNo)) continue;
      const sig = `${order.patientId}|${order.orderedDate}|${Math.round(order.price)}`;
      if (invoicedLabSignatures.has(sig)) continue;

      const h = heads.lab;
      if (order.reportStatus === 'Cancelled') {
        if (order.paymentStatus === 'Paid') {
          const refBucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(refBucket, order.paymentMode || 'Cash', Number(order.price) || 0);
          h.refund += Number(order.price) || 0;
          h.refundCash += refBucket.cash;
          h.refundUpi += refBucket.upi;
          h.refundCardBank += refBucket.cardBank;
        }
        continue;
      }
      h.count += 1;
      h.totalSale += order.price;
      if (order.paymentStatus === 'Paid') {
        addModeBucket(h, order.paymentMode || 'Cash', Number(order.price) || 0);
      } else {
        h.due += order.price;
      }
    }

    // Direct paid appointments without a separate OP invoice
    for (const appt of appointments) {
      if (appt.status === 'Cancelled' || appt.status === 'No Show') continue;
      const paid = Number(appt.paidAmount) || 0;
      if (paid <= 0) continue;
      if (invoicedOpKeys.has(`${appt.patientId}|${appt.date}`)) continue;
      const createdMs = getRecordTimeMs(appt, 'createdAt');
      const updatedMs = getRecordTimeMs(appt, 'updatedAt');
      const apptTxMs =
        createdMs > lastHospCloseMs
          ? createdMs
          : appt.date >= lastHospCloseDate && !appt.followUpCallCompletedAt
            ? updatedMs
            : createdMs;
      if (!inHospitalScope(apptTxMs, appt.date)) continue;
      const h = heads.op;
      h.count += 1;
      h.totalSale += paid;
      if (appt.splitPayments && appt.splitPayments.length > 0) {
        for (const sp of appt.splitPayments) {
          const bucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(bucket, sp.mode, Number(sp.amount) || 0);
          h.cash += bucket.cash;
          h.upi += bucket.upi;
          h.cardBank += bucket.cardBank;
        }
      } else {
        const bucket = { cash: 0, upi: 0, cardBank: 0 };
        addModeBucket(bucket, appt.paymentMode || 'Cash', paid);
        h.cash += bucket.cash;
        h.upi += bucket.upi;
        h.cardBank += bucket.cardBank;
      }
    }

    // Pharmacy POS sales (Shri Lakshmi Pharmacy)
    for (const sale of pharmacySales) {
      const saleMs = getRecordTimeMs(sale, 'saleTimeMs');
      if (!inPharmacyScope(saleMs, sale.saleDate) || sale.status === 'Cancelled') continue;
      const h = heads.pharmacy;
      h.count += 1;
      h.totalSale += sale.totalAmount;

      if (sale.status === 'Returned' || sale.paymentStatus === 'Refunded') {
        const refAmt = sale.paidAmount ?? sale.totalAmount;
        h.refund += refAmt;
        if (sale.splitPayments && sale.splitPayments.length > 0) {
          for (const sp of sale.splitPayments) {
            if (sp.mode === 'Credit') continue;
            const bucket = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(bucket, sp.mode, sp.amount);
            h.refundCash += bucket.cash;
            h.refundUpi += bucket.upi;
            h.refundCardBank += bucket.cardBank;
          }
        } else {
          const bucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(bucket, sale.paymentMode, refAmt);
          h.refundCash += bucket.cash;
          h.refundUpi += bucket.upi;
          h.refundCardBank += bucket.cardBank;
        }
        continue;
      }

      if (sale.splitPayments && sale.splitPayments.length > 0) {
        for (const sp of sale.splitPayments) {
          if (sp.mode === 'Credit') {
            h.due += sp.amount;
          } else {
            const bucket = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(bucket, sp.mode, sp.amount);
            h.cash += bucket.cash;
            h.upi += bucket.upi;
            h.cardBank += bucket.cardBank;
          }
        }
      } else {
        const paid = sale.paidAmount ?? (sale.paymentMode === 'Credit' ? 0 : sale.totalAmount);
        const dueAmt = Math.max(0, sale.totalAmount - paid);
        if (paid > 0) {
          const bucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(bucket, sale.paymentMode, paid);
          h.cash += bucket.cash;
          h.upi += bucket.upi;
          h.cardBank += bucket.cardBank;
        }
        h.due += dueAmt;
      }
    }

    // Expenses separated into Hospital Counter vs Pharmacy & Distributor Counter (Admin-only expenses excluded)
    const hospitalExpenseHead = makeEmptyHead('hospital_expenses', 'Hospital Expenses', 'OP, Lab & Hospital vouchers');
    const hospitalChangeInHead = makeEmptyHead('change_in', 'Hospital Change In', 'Cash float / change added');
    const pharmacyExpenseOutHead = makeEmptyHead('pharmacy_expenses', 'Pharmacy Expenses Out', 'Counter petty cash & expenses');
    const pharmacyDistHead = makeEmptyHead('distributor_payments', 'Distributor Payments', 'Supplier payments from counter');
    const pharmacyChangeInHead = makeEmptyHead('change_in', 'Pharmacy Change In', 'Cash float / change added');

    let hospitalExpCash = 0;
    let hospitalExpDigital = 0;
    let hospitalExpTotal = 0;
    let pharmacyExpOutCash = 0;
    let pharmacyExpOutDigital = 0;
    let pharmacyChangeInCash = 0;
    let pharmacyChangeInDigital = 0;
    let pharmacyDistCash = 0;
    let pharmacyDistDigital = 0;
    let hospitalChangeInCash = 0;
    let hospitalChangeInDigital = 0;

    for (const exp of expenses) {
      if (isAdminExpense(exp)) continue;
      const isPhm = isPharmacyOrDistributorExpense(exp);
      const expMs = getRecordTimeMs(exp, 'createdAt');
      if (isPhm ? !inPharmacyScope(expMs, exp.date) : !inHospitalScope(expMs, exp.date)) continue;

      const h = heads.expenses;
      const amt = Number(exp.amount) || 0;
      const isChangeIn =
        exp.entryType === 'change_in' ||
        (exp.category || '').toLowerCase().includes('change in');
      const bucket = { cash: 0, upi: 0, cardBank: 0 };
      addModeBucket(bucket, exp.paymentMode, amt);

      if (isChangeIn) {
        if (isPhm) {
          pharmacyChangeInCash += bucket.cash;
          pharmacyChangeInDigital += bucket.upi + bucket.cardBank;
          pharmacyChangeInHead.count += 1;
          pharmacyChangeInHead.totalSale += amt;
          pharmacyChangeInHead.cash += bucket.cash;
          pharmacyChangeInHead.upi += bucket.upi;
          pharmacyChangeInHead.cardBank += bucket.cardBank;
        } else {
          hospitalChangeInCash += bucket.cash;
          hospitalChangeInDigital += bucket.upi + bucket.cardBank;
          hospitalChangeInHead.count += 1;
          hospitalChangeInHead.totalSale += amt;
          hospitalChangeInHead.cash += bucket.cash;
          hospitalChangeInHead.upi += bucket.upi;
          hospitalChangeInHead.cardBank += bucket.cardBank;
        }
        continue;
      }

      h.count += 1;
      h.totalSale += amt;
      h.cash += bucket.cash;
      h.upi += bucket.upi;
      h.cardBank += bucket.cardBank;

      if (isPhm) {
        const isPhmExpOut =
          exp.entryType === 'expense_out' ||
          (exp.category || '').toLowerCase() === 'pharmacy expenses out';
        if (isPhmExpOut) {
          pharmacyExpOutCash += bucket.cash;
          pharmacyExpOutDigital += bucket.upi + bucket.cardBank;
          pharmacyExpenseOutHead.count += 1;
          pharmacyExpenseOutHead.totalSale += amt;
          pharmacyExpenseOutHead.cash += bucket.cash;
          pharmacyExpenseOutHead.upi += bucket.upi;
          pharmacyExpenseOutHead.cardBank += bucket.cardBank;
        } else {
          pharmacyDistCash += bucket.cash;
          pharmacyDistDigital += bucket.upi + bucket.cardBank;
          pharmacyDistHead.count += 1;
          pharmacyDistHead.totalSale += amt;
          pharmacyDistHead.cash += bucket.cash;
          pharmacyDistHead.upi += bucket.upi;
          pharmacyDistHead.cardBank += bucket.cardBank;
        }
      } else {
        hospitalExpTotal += amt;
        hospitalExpCash += bucket.cash;
        hospitalExpDigital += bucket.upi + bucket.cardBank;
        hospitalExpenseHead.count += 1;
        hospitalExpenseHead.totalSale += amt;
        hospitalExpenseHead.cash += bucket.cash;
        hospitalExpenseHead.upi += bucket.upi;
        hospitalExpenseHead.cardBank += bucket.cardBank;
      }
    }

    const reduceRevenueTotals = (arr: HeadStats[]) =>
      arr.reduce(
        (acc, h) => ({
          count: acc.count + h.count,
          totalSale: acc.totalSale + h.totalSale,
          cash: acc.cash + h.cash,
          upi: acc.upi + h.upi,
          cardBank: acc.cardBank + h.cardBank,
          due: acc.due + h.due,
          refund: acc.refund + h.refund,
          dueReceived: acc.dueReceived + h.dueReceived,
          dueReceivedCash: acc.dueReceivedCash + h.dueReceivedCash,
          dueReceivedUpi: acc.dueReceivedUpi + h.dueReceivedUpi,
          dueReceivedCardBank: acc.dueReceivedCardBank + h.dueReceivedCardBank,
          refundCash: acc.refundCash + h.refundCash,
          refundUpi: acc.refundUpi + h.refundUpi,
          refundCardBank: acc.refundCardBank + h.refundCardBank,
        }),
        {
          count: 0,
          totalSale: 0,
          cash: 0,
          upi: 0,
          cardBank: 0,
          due: 0,
          refund: 0,
          dueReceived: 0,
          dueReceivedCash: 0,
          dueReceivedUpi: 0,
          dueReceivedCardBank: 0,
          refundCash: 0,
          refundUpi: 0,
          refundCardBank: 0,
        }
      );

    const hospHeads = [heads.op, heads.ip, heads.lab];
    const hospitalTotals = reduceRevenueTotals(hospHeads);
    const pharmacyTotals = reduceRevenueTotals([heads.pharmacy]);
    const salesHeads = [heads.op, heads.ip, heads.lab, heads.pharmacy];
    const totals = reduceRevenueTotals(salesHeads);

    const hospCash =
      hospHeads.reduce((s, h) => s + h.cash + h.dueReceivedCash - h.refundCash, 0) +
      hospitalChangeInCash -
      hospitalExpCash;
    const hospDigital =
      hospHeads.reduce(
        (s, h) => s + h.upi + h.cardBank + h.dueReceivedUpi + h.dueReceivedCardBank - h.refundUpi - h.refundCardBank,
        0
      ) +
      hospitalChangeInDigital -
      hospitalExpDigital;
    const phmCash =
      heads.pharmacy.cash +
      heads.pharmacy.dueReceivedCash -
      heads.pharmacy.refundCash +
      pharmacyChangeInCash -
      pharmacyExpOutCash -
      pharmacyDistCash;
    const phmDigital =
      heads.pharmacy.upi +
      heads.pharmacy.cardBank +
      heads.pharmacy.dueReceivedUpi +
      heads.pharmacy.dueReceivedCardBank -
      heads.pharmacy.refundUpi -
      heads.pharmacy.refundCardBank +
      pharmacyChangeInDigital -
      pharmacyExpOutDigital -
      pharmacyDistDigital;

    const netCashInHand =
      totals.cash +
      totals.dueReceivedCash +
      hospitalChangeInCash +
      pharmacyChangeInCash -
      totals.refundCash -
      heads.expenses.cash;
    const netDigitalInBank =
      totals.upi +
      totals.cardBank +
      totals.dueReceivedUpi +
      totals.dueReceivedCardBank +
      hospitalChangeInDigital +
      pharmacyChangeInDigital -
      totals.refundUpi -
      totals.refundCardBank -
      heads.expenses.upi -
      heads.expenses.cardBank;
    const grossCollected = totals.cash + totals.upi + totals.cardBank + totals.dueReceived;
    const netDayClosing =
      grossCollected +
      hospitalChangeInCash +
      pharmacyChangeInCash +
      hospitalChangeInDigital +
      pharmacyChangeInDigital -
      totals.refund -
      heads.expenses.totalSale;

    return {
      list: [heads.op, heads.ip, heads.lab, heads.pharmacy, heads.expenses],
      salesHeads,
      expensesHead: heads.expenses,
      totals,
      hospitalHeads: hospHeads,
      hospitalExpenseHead,
      hospitalChangeInHead,
      hospitalBreakdownList: [
        heads.op,
        heads.ip,
        heads.lab,
        ...(hospitalChangeInHead.count > 0 ? [hospitalChangeInHead] : []),
        hospitalExpenseHead,
      ],
      hospitalTotals,
      pharmacyHeads: [heads.pharmacy],
      pharmacyExpenseOutHead,
      pharmacyDistHead,
      pharmacyChangeInHead,
      pharmacyBreakdownList: [
        heads.pharmacy,
        pharmacyChangeInHead,
        pharmacyExpenseOutHead,
        pharmacyDistHead,
      ],
      pharmacyTotals,
      grossCollected,
      netCashInHand,
      netDigitalInBank,
      netDayClosing,
      hospitalCounter: {
        cashNet: hospCash,
        digitalNet: hospDigital,
        netClosing: hospCash + hospDigital,
        expTotal: hospitalExpTotal,
        changeInTotal: hospitalChangeInCash + hospitalChangeInDigital,
      },
      pharmacyCounter: {
        cashNet: phmCash,
        digitalNet: phmDigital,
        netClosing: phmCash + phmDigital,
        expOutTotal: pharmacyExpOutCash + pharmacyExpOutDigital,
        changeInTotal: pharmacyChangeInCash + pharmacyChangeInDigital,
        distPaidTotal: pharmacyDistCash + pharmacyDistDigital,
      },
    };
  }, [invoices, labOrders, appointments, pharmacySales, expenses, effectiveRangeMode, rangeBounds, lastHospClose, lastPhmClose]);

  const pharmacyShiftDayDetails = useMemo(() => {
    const cutoffMs = lastPhmClose?.closedAtMs || 0;
    const cutoffDate = lastPhmClose?.date || '';
    type DayAgg = {
      date: string;
      billCount: number;
      salesTotal: number;
      cashIn: number;
      upiIn: number;
      dueIn: number;
      expOutCash: number;
      distOutCash: number;
      changeInCash: number;
      netCash: number;
    };
    const byDate = new Map<string, DayAgg>();
    const ensure = (d: string): DayAgg => {
      const key = d || 'Unknown';
      let row = byDate.get(key);
      if (!row) {
        row = { date: key, billCount: 0, salesTotal: 0, cashIn: 0, upiIn: 0, dueIn: 0, expOutCash: 0, distOutCash: 0, changeInCash: 0, netCash: 0 };
        byDate.set(key, row);
      }
      return row;
    };

    for (const s of pharmacySales) {
      if (s.status === 'Cancelled') continue;
      const ms = getRecordTimeMs(s, 'saleTimeMs');
      if (!isSinceClose(ms, s.saleDate, cutoffMs, cutoffDate)) continue;
      const row = ensure(s.saleDate);
      if (s.status === 'Returned' || s.paymentStatus === 'Refunded') {
        const refAmt = s.paidAmount ?? s.totalAmount;
        if (s.splitPayments && s.splitPayments.length > 0) {
          for (const sp of s.splitPayments) {
            if (sp.mode === 'Credit') continue;
            const b = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(b, sp.mode, sp.amount);
            row.cashIn -= b.cash;
            row.upiIn -= b.upi + b.cardBank;
          }
        } else {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, s.paymentMode, refAmt);
          row.cashIn -= b.cash;
          row.upiIn -= b.upi + b.cardBank;
        }
        row.salesTotal -= refAmt;
        continue;
      }
      row.billCount += 1;
      row.salesTotal += s.totalAmount || 0;
      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) {
          if (sp.mode === 'Credit') row.dueIn += sp.amount || 0;
          else {
            const b = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(b, sp.mode, sp.amount || 0);
            row.cashIn += b.cash;
            row.upiIn += b.upi + b.cardBank;
          }
        }
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        row.dueIn += Math.max(0, (s.totalAmount || 0) - paid);
        if (paid > 0) {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, s.paymentMode, paid);
          row.cashIn += b.cash;
          row.upiIn += b.upi + b.cardBank;
        }
      }
    }

    for (const inv of invoices) {
      if (inv.category !== 'Pharmacy Charges' || inv.paymentStatus === 'Cancelled') continue;
      const isLinked = (inv.notes || '').startsWith('Linked from Pharmacy Bill');
      const createdMs = getRecordTimeMs(inv, 'createdAt');
      const updatedMs = getRecordTimeMs(inv, 'updatedAt');
      if (!isLinked && inv.paymentStatus !== 'Refunded' && isSinceClose(createdMs, inv.date, cutoffMs, cutoffDate)) {
        const row = ensure(inv.date);
        row.billCount += 1;
        row.salesTotal += inv.totalAmount || 0;
        row.dueIn += Math.max(0, inv.balanceDue || 0);
        if (inv.paymentHistory && inv.paymentHistory.length > 0) {
          for (const entry of inv.paymentHistory) {
            if (entry.type === 'Initial' && isSinceClose(entry.timestampMs || createdMs, entry.date, cutoffMs, cutoffDate)) {
              const b = { cash: 0, upi: 0, cardBank: 0 };
              addModeBucket(b, entry.mode, entry.amount);
              row.cashIn += b.cash;
              row.upiIn += b.upi + b.cardBank;
            }
          }
        } else {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, inv.paymentMode, inv.paidAmount || 0);
          row.cashIn += b.cash;
          row.upiIn += b.upi + b.cardBank;
        }
      }
      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (entry.type === 'Initial') continue;
          const entryMs = entry.timestampMs || (updatedMs > createdMs ? updatedMs : createdMs);
          if (!isSinceClose(entryMs, entry.date, cutoffMs, cutoffDate)) continue;
          const row = ensure(entry.date || inv.date);
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, entry.mode, entry.amount);
          if (entry.type === 'Due Received') {
            row.cashIn += b.cash;
            row.upiIn += b.upi + b.cardBank;
          } else if (entry.type === 'Refund') {
            row.cashIn -= b.cash;
            row.upiIn -= b.upi + b.cardBank;
          }
        }
      }
    }

    for (const exp of expenses) {
      if (isAdminExpense(exp) || !isPharmacyOrDistributorExpense(exp)) continue;
      const ms = getRecordTimeMs(exp, 'createdAt');
      if (!isSinceClose(ms, exp.date, cutoffMs, cutoffDate)) continue;
      const row = ensure(exp.date);
      const amt = Number(exp.amount) || 0;
      const b = { cash: 0, upi: 0, cardBank: 0 };
      addModeBucket(b, exp.paymentMode, amt);
      const isChangeIn =
        exp.entryType === 'change_in' ||
        (exp.category || '').toLowerCase().includes('change in');
      if (isChangeIn) {
        row.changeInCash += b.cash;
      } else {
        const isPhmExpOut =
          exp.entryType === 'expense_out' ||
          (exp.category || '').toLowerCase() === 'pharmacy expenses out';
        if (isPhmExpOut) row.expOutCash += b.cash;
        else row.distOutCash += b.cash;
      }
    }

    return Array.from(byDate.values())
      .map((r) => ({
        ...r,
        netCash: Number((r.cashIn + r.changeInCash - r.expOutCash - r.distOutCash).toFixed(2)),
      }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [pharmacySales, invoices, expenses, lastPhmClose]);

  const allTimePharmacySalesTotal = useMemo(
    () =>
      pharmacySales
        .filter((s) => s.status === 'Completed')
        .reduce((s, x) => s + (x.totalAmount || 0), 0),
    [pharmacySales]
  );

  // Open-shift Hospital Counter calculation for direct closing from Day Close (independent of date filter)
  const hospShiftForClose = useMemo(() => {
    const r2 = (n: number) => Number(n.toFixed(2));
    const cutoffMs = lastHospClose?.closedAtMs || 0;
    const cutoffDate = lastHospClose?.date || '';
    const openingFloat = r2(lastHospClose?.remainingFloat ?? 0);

    const emptyBucket = () => ({ cash: 0, digital: 0 });
    const shiftOp = emptyBucket();
    const shiftLab = emptyBucket();
    const shiftProc = emptyBucket();
    const shiftExp = emptyBucket();
    const shiftChg = emptyBucket();

    const todayOp = emptyBucket();
    const todayLab = emptyBucket();
    const todayProc = emptyBucket();
    const todayExp = emptyBucket();
    const todayChg = emptyBucket();

    const addTo = (b: { cash: number; digital: number }, mode: string | undefined, amt: number, sign: 1 | -1 = 1) => {
      if (!amt) return;
      const m = (mode || 'Cash').toLowerCase();
      if (m === 'credit' || m === 'due') return;
      if (m === 'cash') b.cash += sign * amt;
      else b.digital += sign * amt;
    };

    const invoicedLabOrderNoShift = new Set<string>();
    const invoicedLabSigShift = new Set<string>();
    const invoicedOpKeyShift = new Set<string>();
    const invoicedLabOrderNoToday = new Set<string>();
    const invoicedLabSigToday = new Set<string>();
    const invoicedOpKeyToday = new Set<string>();

    for (const inv of invoices) {
      if (inv.paymentStatus === 'Cancelled' || inv.category === 'Pharmacy Charges') continue;
      const sec = IP_CATEGORIES.has(inv.category) ? 'proc' : inv.category === 'Laboratory Charges' ? 'lab' : 'op';
      const shiftTarget = sec === 'op' ? shiftOp : sec === 'lab' ? shiftLab : shiftProc;
      const todayTarget = sec === 'op' ? todayOp : sec === 'lab' ? todayLab : todayProc;
      const createdMs = getRecordTimeMs(inv, 'createdAt');
      const updatedMs = getRecordTimeMs(inv, 'updatedAt');

      if (sec === 'lab') {
        const refs = (inv.notes || '').match(/LO-\d{4}-\d+/g);
        if (isSinceClose(createdMs, inv.date, cutoffMs, cutoffDate)) {
          if (refs && refs.length > 0) refs.forEach((r) => invoicedLabOrderNoShift.add(r));
          else invoicedLabSigShift.add(`${inv.patientId}|${inv.date}|${Math.round(inv.totalAmount)}`);
        }
        if (inv.date === today) {
          if (refs && refs.length > 0) refs.forEach((r) => invoicedLabOrderNoToday.add(r));
          else invoicedLabSigToday.add(`${inv.patientId}|${inv.date}|${Math.round(inv.totalAmount)}`);
        }
      } else if (sec === 'op') {
        if (isSinceClose(createdMs, inv.date, cutoffMs, cutoffDate)) {
          invoicedOpKeyShift.add(`${inv.patientId}|${inv.date}`);
        }
        if (inv.date === today) {
          invoicedOpKeyToday.add(`${inv.patientId}|${inv.date}`);
        }
      }

      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          const entryMs = entry.timestampMs || (entry.type === 'Initial' ? createdMs : updatedMs > createdMs ? updatedMs : createdMs);
          const sign: 1 | -1 = entry.type === 'Refund' ? -1 : 1;
          if (isSinceClose(entryMs, entry.date, cutoffMs, cutoffDate)) {
            addTo(shiftTarget, entry.mode, Number(entry.amount) || 0, sign);
          }
          if (entry.date === today) {
            addTo(todayTarget, entry.mode, Number(entry.amount) || 0, sign);
          }
        }
      } else {
        const applyInv = (target: { cash: number; digital: number }) => {
          if (inv.paymentStatus === 'Refunded') {
            addTo(target, inv.paymentMode, Number(inv.paidAmount) || 0, -1);
          } else if (inv.splitPayments && inv.splitPayments.length > 0) {
            for (const sp of inv.splitPayments) addTo(target, sp.mode, Number(sp.amount) || 0, 1);
          } else {
            addTo(target, inv.paymentMode, Number(inv.paidAmount) || 0, 1);
          }
        };
        if (isSinceClose(createdMs, inv.date, cutoffMs, cutoffDate)) applyInv(shiftTarget);
        if (inv.date === today) applyInv(todayTarget);
      }
    }

    for (const order of labOrders) {
      if (order.reportStatus === 'Cancelled') continue;
      const orderMs = getRecordTimeMs(order, 'createdAt');
      const sig = `${order.patientId}|${order.orderedDate}|${Math.round(order.price)}`;
      if (order.paymentStatus === 'Paid') {
        const coveredShift = (order.orderNo && invoicedLabOrderNoShift.has(order.orderNo)) || invoicedLabSigShift.has(sig);
        const coveredToday = (order.orderNo && invoicedLabOrderNoToday.has(order.orderNo)) || invoicedLabSigToday.has(sig);
        if (isSinceClose(orderMs, order.orderedDate, cutoffMs, cutoffDate) && !coveredShift) {
          addTo(shiftLab, order.paymentMode || 'Cash', Number(order.price) || 0, 1);
        }
        if (order.orderedDate === today && !coveredToday) {
          addTo(todayLab, order.paymentMode || 'Cash', Number(order.price) || 0, 1);
        }
      }
    }

    for (const appt of appointments) {
      if (appt.status === 'Cancelled' || appt.status === 'No Show') continue;
      const paid = Number(appt.paidAmount) || 0;
      if (paid <= 0) continue;
      const createdMs = getRecordTimeMs(appt, 'createdAt');
      const updatedMs = getRecordTimeMs(appt, 'updatedAt');
      const apptTxMs =
        createdMs > cutoffMs
          ? createdMs
          : appt.date >= cutoffDate && !appt.followUpCallCompletedAt
            ? updatedMs
            : createdMs;

      const addApptTo = (target: { cash: number; digital: number }) => {
        if (appt.splitPayments && appt.splitPayments.length > 0) {
          for (const sp of appt.splitPayments) addTo(target, sp.mode, Number(sp.amount) || 0, 1);
        } else {
          addTo(target, appt.paymentMode || 'Cash', paid, 1);
        }
      };
      if (isSinceClose(apptTxMs, appt.date, cutoffMs, cutoffDate) && !invoicedOpKeyShift.has(`${appt.patientId}|${appt.date}`)) {
        addApptTo(shiftOp);
      }
      if (appt.date === today && !invoicedOpKeyToday.has(`${appt.patientId}|${appt.date}`)) {
        addApptTo(todayOp);
      }
    }

    for (const e of expenses) {
      if (isAdminExpense(e) || isPharmacyOrDistributorExpense(e)) continue;
      const expMs = getRecordTimeMs(e, 'createdAt');
      const amt = Number(e.amount) || 0;
      const isChangeIn = e.entryType === 'change_in' || (e.category || '').toLowerCase().includes('change in');
      if (isSinceClose(expMs, e.date, cutoffMs, cutoffDate)) {
        addTo(isChangeIn ? shiftChg : shiftExp, e.paymentMode, amt, 1);
      }
      if (e.date === today) {
        addTo(isChangeIn ? todayChg : todayExp, e.paymentMode, amt, 1);
      }
    }

    const opCashIn = r2(shiftOp.cash);
    const opDigitalIn = r2(shiftOp.digital);
    const labCashIn = r2(shiftLab.cash);
    const labDigitalIn = r2(shiftLab.digital);
    const procBedCashIn = r2(shiftProc.cash);
    const procBedDigitalIn = r2(shiftProc.digital);
    const expensesCashOut = r2(shiftExp.cash);
    const expensesDigitalOut = r2(shiftExp.digital);
    const changeInCashIn = r2(shiftChg.cash);
    const changeInDigitalIn = r2(shiftChg.digital);

    const expectedCash = r2(openingFloat + opCashIn + labCashIn + procBedCashIn + changeInCashIn - expensesCashOut);
    const digitalTotal = r2(opDigitalIn + labDigitalIn + procBedDigitalIn + changeInDigitalIn - expensesDigitalOut);

    return {
      openingFloat,
      opCashIn,
      opDigitalIn,
      labCashIn,
      labDigitalIn,
      procBedCashIn,
      procBedDigitalIn,
      expensesCashOut,
      expensesDigitalOut,
      changeInCashIn,
      changeInDigitalIn,
      cumOpCashToday: r2(todayOp.cash),
      cumOpDigitalToday: r2(todayOp.digital),
      cumLabCashToday: r2(todayLab.cash),
      cumLabDigitalToday: r2(todayLab.digital),
      cumProcBedCashToday: r2(todayProc.cash),
      cumProcBedDigitalToday: r2(todayProc.digital),
      cumHospitalExpCashToday: r2(todayExp.cash),
      cumHospitalExpDigitalToday: r2(todayExp.digital),
      cumHospitalChangeInCashToday: r2(todayChg.cash),
      cumHospitalChangeInDigitalToday: r2(todayChg.digital),
      expectedCash,
      digitalTotal,
    };
  }, [invoices, labOrders, appointments, expenses, lastHospClose, today]);

  // Open-shift Pharmacy Counter calculation for direct closing from Day Close
  const phmShiftForClose = useMemo(() => {
    const r2 = (n: number) => Number(n.toFixed(2));
    const cutoffMs = lastPhmClose?.closedAtMs || 0;
    const cutoffDate = lastPhmClose?.date || '';
    const openingFloat = r2(lastPhmClose?.remainingFloat ?? 0);

    let cashSales = 0;
    let phonePeSales = 0;
    let returnsCash = 0;
    let returnsUpi = 0;
    let expOutCash = 0;
    let expOutUpi = 0;
    let changeInCash = 0;
    let changeInUpi = 0;
    let distCashOut = 0;
    let distUpiOut = 0;

    let cumCashSalesToday = 0;
    let cumPhonePeSalesToday = 0;
    let cumExpOutToday = 0;
    let cumChangeInToday = 0;
    let cumDistCashOutToday = 0;
    let cumDistUpiOutToday = 0;

    const bucketType = (mode: string | undefined): 'cash' | 'upi' | 'card' | 'credit' => {
      const m = (mode || 'Cash').toLowerCase();
      if (m === 'credit' || m === 'due') return 'credit';
      if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) return 'upi';
      if (m === 'card' || m === 'bank transfer' || m === 'bank' || m === 'neft' || m === 'rtgs') return 'card';
      return 'cash';
    };

    for (const s of pharmacySales) {
      if (s.status === 'Cancelled') continue;
      const ms = getRecordTimeMs(s, 'saleTimeMs');
      const inShift = isSinceClose(ms, s.saleDate, cutoffMs, cutoffDate);
      const isToday = s.saleDate === today;
      if (!inShift && !isToday) continue;

      if (s.status === 'Returned' || s.paymentStatus === 'Refunded') {
        const refAmt = s.paidAmount ?? s.totalAmount;
        const applyRet = (mode: string | undefined, amt: number) => {
          const t = bucketType(mode);
          if (t === 'cash') {
            if (inShift) returnsCash += amt;
            if (isToday) cumCashSalesToday -= amt;
          } else if (t === 'upi') {
            if (inShift) returnsUpi += amt;
            if (isToday) cumPhonePeSalesToday -= amt;
          }
        };
        if (s.splitPayments && s.splitPayments.length > 0) {
          for (const sp of s.splitPayments) applyRet(sp.mode, Number(sp.amount) || 0);
        } else {
          applyRet(s.paymentMode, refAmt);
        }
        continue;
      }

      const applySale = (mode: string | undefined, amt: number) => {
        const t = bucketType(mode);
        if (t === 'cash') {
          if (inShift) cashSales += amt;
          if (isToday) cumCashSalesToday += amt;
        } else if (t === 'upi') {
          if (inShift) phonePeSales += amt;
          if (isToday) cumPhonePeSalesToday += amt;
        }
      };

      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) applySale(sp.mode, Number(sp.amount) || 0);
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        if (paid > 0) applySale(s.paymentMode, paid);
      }
    }

    for (const inv of invoices) {
      if (inv.category !== 'Pharmacy Charges' || inv.paymentStatus === 'Cancelled') continue;
      const isLinked = (inv.notes || '').startsWith('Linked from Pharmacy Bill');
      const createdMs = getRecordTimeMs(inv, 'createdAt');
      const updatedMs = getRecordTimeMs(inv, 'updatedAt');

      if (!isLinked && !(inv.paymentHistory && inv.paymentHistory.length > 0)) {
        const inShift = isSinceClose(createdMs, inv.date, cutoffMs, cutoffDate);
        const isToday = inv.date === today;
        const t = bucketType(inv.paymentMode);
        const amt = inv.paidAmount || 0;
        if (inv.paymentStatus === 'Refunded') {
          if (t === 'cash') {
            if (inShift) returnsCash += amt;
            if (isToday) cumCashSalesToday -= amt;
          } else if (t === 'upi') {
            if (inShift) returnsUpi += amt;
            if (isToday) cumPhonePeSalesToday -= amt;
          }
        } else if (amt > 0) {
          if (t === 'cash') {
            if (inShift) cashSales += amt;
            if (isToday) cumCashSalesToday += amt;
          } else if (t === 'upi') {
            if (inShift) phonePeSales += amt;
            if (isToday) cumPhonePeSalesToday += amt;
          }
        }
      }

      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (entry.type === 'Initial' && isLinked) continue;
          const entryMs = entry.timestampMs || (entry.type === 'Initial' ? createdMs : updatedMs > createdMs ? updatedMs : createdMs);
          const inShift = isSinceClose(entryMs, entry.date, cutoffMs, cutoffDate);
          const isToday = entry.date === today;
          const t = bucketType(entry.mode);
          const amt = Number(entry.amount) || 0;
          if (amt <= 0) continue;
          if (entry.type === 'Refund') {
            if (t === 'cash') {
              if (inShift) returnsCash += amt;
              if (isToday) cumCashSalesToday -= amt;
            } else if (t === 'upi') {
              if (inShift) returnsUpi += amt;
              if (isToday) cumPhonePeSalesToday -= amt;
            }
          } else {
            if (t === 'cash') {
              if (inShift) cashSales += amt;
              if (isToday) cumCashSalesToday += amt;
            } else if (t === 'upi') {
              if (inShift) phonePeSales += amt;
              if (isToday) cumPhonePeSalesToday += amt;
            }
          }
        }
      }
    }

    for (const exp of expenses) {
      if (isAdminExpense(exp) || !isPharmacyOrDistributorExpense(exp)) continue;
      const ms = getRecordTimeMs(exp, 'createdAt');
      const inShift = isSinceClose(ms, exp.date, cutoffMs, cutoffDate);
      const isToday = exp.date === today;
      const amt = Math.max(0, Number(exp.amount) || 0);
      if (amt <= 0) continue;
      const t = bucketType(exp.paymentMode);
      const isChangeIn = exp.entryType === 'change_in' || (exp.category || '').toLowerCase().includes('change in');
      const isExpOut = exp.entryType === 'expense_out' || (exp.category || '').toLowerCase() === 'pharmacy expenses out';

      if (isChangeIn) {
        if (t === 'cash') {
          if (inShift) changeInCash += amt;
          if (isToday) cumChangeInToday += amt;
        } else if (t === 'upi') {
          if (inShift) changeInUpi += amt;
        }
      } else if (isExpOut) {
        if (t === 'cash') {
          if (inShift) expOutCash += amt;
          if (isToday) cumExpOutToday += amt;
        } else if (t === 'upi') {
          if (inShift) expOutUpi += amt;
        }
      } else {
        if (t === 'cash') {
          if (inShift) distCashOut += amt;
          if (isToday) cumDistCashOutToday += amt;
        } else if (t === 'upi') {
          if (inShift) distUpiOut += amt;
          if (isToday) cumDistUpiOutToday += amt;
        }
      }
    }

    let adjCashDelta = 0;
    let adjPhonePeDelta = 0;
    try {
      const raw = localStorage.getItem('slhdsc_counter_adj_open') || localStorage.getItem(`slhdsc_counter_adj_${today}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { cashDelta?: number; phonePeDelta?: number };
        adjCashDelta = Number(parsed.cashDelta) || 0;
        adjPhonePeDelta = Number(parsed.phonePeDelta) || 0;
      }
    } catch {
      // Ignore storage failure
    }

    const netCashSalesIn = r2(cashSales - returnsCash);
    const netPhonePeSalesIn = r2(phonePeSales - returnsUpi);
    const distDigitalOut = r2(expOutUpi + distUpiOut - changeInUpi);
    const baseExpectedCash = r2(openingFloat + netCashSalesIn + changeInCash - expOutCash - distCashOut + adjCashDelta);
    const phonePeTotal = r2(netPhonePeSalesIn - distDigitalOut + adjPhonePeDelta);

    return {
      openingFloat,
      cashSalesIn: netCashSalesIn,
      phonePeSalesIn: netPhonePeSalesIn,
      expOutCash: r2(expOutCash),
      changeInCash: r2(changeInCash),
      distCashOut: r2(distCashOut),
      distDigitalOut,
      returnsCash: r2(returnsCash),
      cumCashSalesToday: r2(cumCashSalesToday),
      cumPhonePeSalesToday: r2(cumPhonePeSalesToday),
      cumExpOutToday: r2(cumExpOutToday),
      cumChangeInToday: r2(cumChangeInToday),
      cumDistCashOutToday: r2(cumDistCashOutToday),
      cumDistUpiOutToday: r2(cumDistUpiOutToday),
      adjCashDelta: r2(adjCashDelta),
      baseExpectedCash,
      phonePeTotal,
    };
  }, [pharmacySales, invoices, expenses, lastPhmClose, today]);

  const formatCloseTs = () =>
    new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

  const openHospitalCloseModal = () => {
    setHospDenomSummary('');
    setHospCloseForm({
      closedBy: staffName || 'Counter Staff',
      collectedBy: staffName || 'Management',
      collectedCash: String(Math.max(0, hospShiftForClose.expectedCash)),
      remarks: '',
    });
    setHospCloseOpen(true);
  };

  const hospCollectedNum = Math.max(0, Number(hospCloseForm.collectedCash) || 0);
  const hospRemainingFloat = Number((hospShiftForClose.expectedCash - hospCollectedNum).toFixed(2));

  const handleConfirmHospitalClose = async (mode: 'save' | 'print' | 'whatsapp') => {
    if (!onCloseHospitalCounter || hospClosing) return;
    const todayCount = hospitalCounterClosings.filter((c) => c.date === today).length + 1;
    const closingNo = `HCLS-${today.replace(/-/g, '')}-${String(todayCount).padStart(2, '0')}`;
    const closedAtStr = formatCloseTs();
    const closedBy = (hospCloseForm.closedBy || staffName).trim().slice(0, 120) || staffName;
    const collectedBy = (hospCloseForm.collectedBy || staffName).trim().slice(0, 120) || staffName;
    const combinedRemarks = [hospDenomSummary, hospCloseForm.remarks.trim()].filter(Boolean).join(' · ').slice(0, 400);

    const payload: Omit<HospitalCounterClosing, 'id' | 'createdBy'> = {
      closingNo,
      date: today,
      closedAtStr,
      closedAtMs: Date.now(),
      closedBy,
      collectedBy,
      openingFloat: hospShiftForClose.openingFloat,
      opCashIn: hospShiftForClose.opCashIn,
      opDigitalIn: hospShiftForClose.opDigitalIn,
      labCashIn: hospShiftForClose.labCashIn,
      labDigitalIn: hospShiftForClose.labDigitalIn,
      procBedCashIn: hospShiftForClose.procBedCashIn,
      procBedDigitalIn: hospShiftForClose.procBedDigitalIn,
      expensesCashOut: hospShiftForClose.expensesCashOut,
      expensesDigitalOut: hospShiftForClose.expensesDigitalOut,
      changeInCashIn: hospShiftForClose.changeInCashIn,
      changeInDigitalIn: hospShiftForClose.changeInDigitalIn,
      cumOpCashToday: hospShiftForClose.cumOpCashToday,
      cumOpDigitalToday: hospShiftForClose.cumOpDigitalToday,
      cumLabCashToday: hospShiftForClose.cumLabCashToday,
      cumLabDigitalToday: hospShiftForClose.cumLabDigitalToday,
      cumProcBedCashToday: hospShiftForClose.cumProcBedCashToday,
      cumProcBedDigitalToday: hospShiftForClose.cumProcBedDigitalToday,
      cumHospitalExpCashToday: hospShiftForClose.cumHospitalExpCashToday,
      cumHospitalExpDigitalToday: hospShiftForClose.cumHospitalExpDigitalToday,
      cumHospitalChangeInCashToday: hospShiftForClose.cumHospitalChangeInCashToday,
      cumHospitalChangeInDigitalToday: hospShiftForClose.cumHospitalChangeInDigitalToday,
      expectedCash: hospShiftForClose.expectedCash,
      collectedCash: hospCollectedNum,
      remainingFloat: hospRemainingFloat,
      digitalTotal: hospShiftForClose.digitalTotal,
      ...(combinedRemarks ? { remarks: combinedRemarks } : {}),
    };

    setHospClosing(true);
    try {
      await onCloseHospitalCounter(payload);
      if (mode === 'print') {
        printCounterClosingsPdf(
          [
            {
              counter: 'Hospital',
              closingNo,
              date: today,
              closedAtStr,
              closedBy,
              collectedBy,
              openingFloat: hospShiftForClose.openingFloat,
              expectedCash: hospShiftForClose.expectedCash,
              collectedCash: hospCollectedNum,
              remainingFloat: hospRemainingFloat,
              digitalTotal: hospShiftForClose.digitalTotal,
              remarks: combinedRemarks,
            },
          ],
          `Hospital Counter Closing · ${closingNo}`
        );
      } else if (mode === 'whatsapp') {
        const msg = [
          '🏥 *HOSPITAL COUNTER CLOSED & CASH COLLECTED* (OP · IP · Lab)',
          `🧾 Closing No: ${closingNo}`,
          `📅 Date & Time: ${closedAtStr}`,
          `🧑‍⚕️ Closed By: ${closedBy}`,
          `🤝 Collected By: ${collectedBy}`,
          `💵 Opening Float: ${formatCurrency(hospShiftForClose.openingFloat)}`,
          `🩺 OP Collection: Cash ${formatCurrency(hospShiftForClose.opCashIn)} · Online ${formatCurrency(hospShiftForClose.opDigitalIn)}`,
          `🧪 Lab Collection: Cash ${formatCurrency(hospShiftForClose.labCashIn)} · Online ${formatCurrency(hospShiftForClose.labDigitalIn)}`,
          `🛏️ IP / Proc Collection: Cash ${formatCurrency(hospShiftForClose.procBedCashIn)} · Online ${formatCurrency(hospShiftForClose.procBedDigitalIn)}`,
          `💸 Hospital Expenses: Cash ${formatCurrency(hospShiftForClose.expensesCashOut)} · Online ${formatCurrency(hospShiftForClose.expensesDigitalOut)}`,
          `🏦 Expected Cash In Counter: ${formatCurrency(hospShiftForClose.expectedCash)}`,
          `📱 Net Online (UPI/Card/Bank): ${formatCurrency(hospShiftForClose.digitalTotal)}`,
          `✅ *Cash Collected: ${formatCurrency(hospCollectedNum)}*`,
          `💵 *Remaining Float In Counter: ${formatCurrency(hospRemainingFloat)}*`,
          ...(combinedRemarks ? [`📝 Details: ${combinedRemarks}`] : []),
        ].join('\n');
        navigator.clipboard?.writeText(msg).catch(() => {});
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      }
      onNotify?.(`Hospital counter closed (${closingNo}) · Collected ${formatCurrency(hospCollectedNum)}.`);
      setHospCloseOpen(false);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to close hospital counter.');
    } finally {
      setHospClosing(false);
    }
  };

  const openPharmacyCloseModal = () => {
    setPhmDenomSummary('');
    setPhmCloseForm({
      closedBy: staffName || 'Pharmacy Desk',
      collectedBy: staffName || 'Management',
      oldDueCashIn: '0',
      expensesOut: '0',
      expensesChangeIn: '0',
      returnsOut: '0',
      collectedCash: String(Math.max(0, phmShiftForClose.baseExpectedCash)),
      remarks: '',
    });
    setPhmCloseOpen(true);
  };

  const phmExpectedCash = useMemo(() => {
    const extraDue = Math.max(0, Number(phmCloseForm.oldDueCashIn) || 0);
    const extraExp = Math.max(0, Number(phmCloseForm.expensesOut) || 0);
    const extraChg = Math.max(0, Number(phmCloseForm.expensesChangeIn) || 0);
    const extraRet = Math.abs(Number(phmCloseForm.returnsOut) || 0);
    return Number((phmShiftForClose.baseExpectedCash + extraDue - extraExp + extraChg - extraRet).toFixed(2));
  }, [phmShiftForClose.baseExpectedCash, phmCloseForm.oldDueCashIn, phmCloseForm.expensesOut, phmCloseForm.expensesChangeIn, phmCloseForm.returnsOut]);

  const phmCollectedNum = Math.max(0, Number(phmCloseForm.collectedCash) || 0);
  const phmRemainingFloat = Number((phmExpectedCash - phmCollectedNum).toFixed(2));

  const handleConfirmPharmacyClose = async (mode: 'save' | 'print' | 'whatsapp') => {
    if (!onClosePharmacyCounter || phmClosing) return;
    const todayCount = pharmacyCounterClosings.filter((c) => c.date === today).length + 1;
    const closingNo = `CLS-${today.replace(/-/g, '')}-${String(todayCount).padStart(2, '0')}`;
    const closedAtStr = formatCloseTs();
    const closedBy = (phmCloseForm.closedBy || staffName).trim().slice(0, 120) || staffName;
    const collectedBy = (phmCloseForm.collectedBy || staffName).trim().slice(0, 120) || staffName;
    const totalExpensesOut = Number((phmShiftForClose.expOutCash + Math.max(0, Number(phmCloseForm.expensesOut) || 0)).toFixed(2));
    const totalChangeIn = Number((phmShiftForClose.changeInCash + Math.max(0, Number(phmCloseForm.expensesChangeIn) || 0)).toFixed(2));
    const totalReturnsOut = Number((phmShiftForClose.returnsCash + Math.abs(Number(phmCloseForm.returnsOut) || 0)).toFixed(2));
    const combinedRemarks = [phmDenomSummary, phmCloseForm.remarks.trim()].filter(Boolean).join(' · ').slice(0, 400);

    const payload: Omit<PharmacyCounterClosing, 'id' | 'createdBy'> = {
      closingNo,
      date: today,
      closedAtStr,
      closedAtMs: Date.now(),
      closedBy,
      collectedBy,
      openingFloat: phmShiftForClose.openingFloat,
      cashSalesIn: phmShiftForClose.cashSalesIn,
      phonePeSalesIn: phmShiftForClose.phonePeSalesIn,
      cumCashSalesToday: phmShiftForClose.cumCashSalesToday,
      cumPhonePeSalesToday: phmShiftForClose.cumPhonePeSalesToday,
      cumExpOutToday: phmShiftForClose.cumExpOutToday,
      cumChangeInToday: phmShiftForClose.cumChangeInToday,
      cumDistCashOutToday: phmShiftForClose.cumDistCashOutToday,
      cumDistUpiOutToday: phmShiftForClose.cumDistUpiOutToday,
      oldDueCashIn: Math.max(0, Number(phmCloseForm.oldDueCashIn) || 0),
      expensesOut: totalExpensesOut,
      expensesChangeIn: totalChangeIn,
      distCashOut: phmShiftForClose.distCashOut,
      distDigitalOut: phmShiftForClose.distDigitalOut,
      returnsOut: totalReturnsOut,
      expectedCash: phmExpectedCash,
      collectedCash: phmCollectedNum,
      remainingFloat: phmRemainingFloat,
      phonePeTotal: phmShiftForClose.phonePeTotal,
      ...(combinedRemarks ? { remarks: combinedRemarks } : {}),
    };

    setPhmClosing(true);
    try {
      await onClosePharmacyCounter(payload);
      try {
        localStorage.removeItem('slhdsc_counter_adj_open');
        localStorage.removeItem(`slhdsc_counter_adj_${today}`);
        localStorage.removeItem(`pharmacy_pending_slhdsc_${today}`);
        localStorage.removeItem(`pharmacy_pending_exp_slhdsc_${today}`);
      } catch {
        // Ignore storage errors
      }
      if (mode === 'print') {
        printCounterClosingsPdf(
          [
            {
              counter: 'Pharmacy',
              closingNo,
              date: today,
              closedAtStr,
              closedBy,
              collectedBy,
              openingFloat: phmShiftForClose.openingFloat,
              expectedCash: phmExpectedCash,
              collectedCash: phmCollectedNum,
              remainingFloat: phmRemainingFloat,
              digitalTotal: phmShiftForClose.phonePeTotal,
              remarks: combinedRemarks,
            },
          ],
          `Pharmacy Counter Closing · ${closingNo}`
        );
      } else if (mode === 'whatsapp') {
        const msg = [
          '💊 *PHARMACY COUNTER CLOSED & CASH COLLECTED* (Shri Lakshmi Pharmacy)',
          `🧾 Closing No: ${closingNo}`,
          `📅 Date & Time: ${closedAtStr}`,
          `🧑‍⚕️ Closed By: ${closedBy}`,
          `🤝 Cash Collected By: ${collectedBy}`,
          `💵 Opening Float: ${formatCurrency(phmShiftForClose.openingFloat)}`,
          `💰 Cash Sales & Due In (Shift Net): ${formatCurrency(phmShiftForClose.cashSalesIn)}`,
          `💸 Expenses Out (Shift): -${formatCurrency(totalExpensesOut)}`,
          `🔁 Change In (Shift): +${formatCurrency(totalChangeIn)}`,
          `🚚 Distributor Cash Paid (Shift): -${formatCurrency(phmShiftForClose.distCashOut)}`,
          `📱 PhonePe / UPI (Shift Net): ${formatCurrency(phmShiftForClose.phonePeTotal)}`,
          `🏦 Expected Cash In Counter: ${formatCurrency(phmExpectedCash)}`,
          `✅ *Cash Collected: ${formatCurrency(phmCollectedNum)}*`,
          `💵 *Remaining Float In Counter: ${formatCurrency(phmRemainingFloat)}*`,
          ...(combinedRemarks ? [`📝 Details: ${combinedRemarks}`] : []),
        ].join('\n');
        navigator.clipboard?.writeText(msg).catch(() => {});
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      }
      onNotify?.(`Pharmacy counter closed (${closingNo}) · Collected ${formatCurrency(phmCollectedNum)}.`);
      setPhmCloseOpen(false);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to close pharmacy counter.');
    } finally {
      setPhmClosing(false);
    }
  };

  const exportDailyCloseExcel = () => {
    const mapHeadRow = (h: HeadStats) => {
      const nonRev =
        h.key === 'expenses' ||
        h.key === 'hospital_expenses' ||
        h.key === 'pharmacy_expenses' ||
        h.key === 'distributor_payments' ||
        h.key === 'change_in';
      return {
        Department: h.title,
        Count: h.count,
        'Total Sale / Amt': h.totalSale,
        Cash: h.cash,
        PhonePe: h.upi,
        'DMK Account': h.cardBank,
        Due: nonRev ? 0 : h.due,
        'Refund / Returns': nonRev ? 0 : h.refund,
        'Due Received': nonRev ? 0 : h.dueReceived,
      };
    };

    const blankRow = () => ({
      Department: '',
      Count: '' as unknown as number,
      'Total Sale / Amt': '' as unknown as number,
      Cash: '' as unknown as number,
      PhonePe: '' as unknown as number,
      'DMK Account': '' as unknown as number,
      Due: '' as unknown as number,
      'Refund / Returns': '' as unknown as number,
      'Due Received': '' as unknown as number,
    });

    const hospitalRows = [
      ...dailyClose.hospitalBreakdownList.map(mapHeadRow),
      {
        Department: 'HOSPITAL SALES SUBTOTAL (OP + IP + Lab)',
        Count: dailyClose.hospitalTotals.count,
        'Total Sale / Amt': dailyClose.hospitalTotals.totalSale,
        Cash: dailyClose.hospitalTotals.cash,
        PhonePe: dailyClose.hospitalTotals.upi,
        'DMK Account': dailyClose.hospitalTotals.cardBank,
        Due: dailyClose.hospitalTotals.due,
        'Refund / Returns': dailyClose.hospitalTotals.refund,
        'Due Received': dailyClose.hospitalTotals.dueReceived,
      },
      {
        Department: 'HOSPITAL NET CASH IN HAND',
        Count: 0,
        'Total Sale / Amt': dailyClose.hospitalCounter.cashNet,
        Cash: dailyClose.hospitalCounter.cashNet,
        PhonePe: 0,
        'DMK Account': 0,
        Due: 0,
        'Refund / Returns': 0,
        'Due Received': 0,
      },
      {
        Department: 'HOSPITAL NET PHONEPE & DMK',
        Count: 0,
        'Total Sale / Amt': dailyClose.hospitalCounter.digitalNet,
        Cash: 0,
        PhonePe: dailyClose.hospitalCounter.digitalNet,
        'DMK Account': 0,
        Due: 0,
        'Refund / Returns': 0,
        'Due Received': 0,
      },
      {
        Department: 'HOSPITAL NET CLOSING',
        Count: 0,
        'Total Sale / Amt': dailyClose.hospitalCounter.netClosing,
        Cash: 0,
        PhonePe: 0,
        'DMK Account': 0,
        Due: 0,
        'Refund / Returns': 0,
        'Due Received': 0,
      },
    ];

    const pharmacyRows = [
      ...dailyClose.pharmacyBreakdownList.map(mapHeadRow),
      {
        Department: 'PHARMACY SALES SUBTOTAL',
        Count: dailyClose.pharmacyTotals.count,
        'Total Sale / Amt': dailyClose.pharmacyTotals.totalSale,
        Cash: dailyClose.pharmacyTotals.cash,
        PhonePe: dailyClose.pharmacyTotals.upi,
        'DMK Account': dailyClose.pharmacyTotals.cardBank,
        Due: dailyClose.pharmacyTotals.due,
        'Refund / Returns': dailyClose.pharmacyTotals.refund,
        'Due Received': dailyClose.pharmacyTotals.dueReceived,
      },
      {
        Department: 'PHARMACY NET CASH IN COUNTER',
        Count: 0,
        'Total Sale / Amt': dailyClose.pharmacyCounter.cashNet,
        Cash: dailyClose.pharmacyCounter.cashNet,
        PhonePe: 0,
        'DMK Account': 0,
        Due: 0,
        'Refund / Returns': 0,
        'Due Received': 0,
      },
      {
        Department: 'PHARMACY NET PHONEPE & DMK',
        Count: 0,
        'Total Sale / Amt': dailyClose.pharmacyCounter.digitalNet,
        Cash: 0,
        PhonePe: dailyClose.pharmacyCounter.digitalNet,
        'DMK Account': 0,
        Due: 0,
        'Refund / Returns': 0,
        'Due Received': 0,
      },
      {
        Department: 'PHARMACY NET CLOSING',
        Count: 0,
        'Total Sale / Amt': dailyClose.pharmacyCounter.netClosing,
        Cash: 0,
        PhonePe: 0,
        'DMK Account': 0,
        Due: 0,
        'Refund / Returns': 0,
        'Due Received': 0,
      },
    ];

    const wb = XLSX.utils.book_new();
    if (!isPharmacyMode) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hospitalRows), 'Hospital (OP-IP-Lab)');
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pharmacyRows), 'Pharmacy Counter');

    if (!isPharmacyMode) {
      const combinedRows = [
        ...hospitalRows,
        blankRow(),
        ...pharmacyRows,
        blankRow(),
        {
          Department: 'COMBINED SALES (OP+IP+Lab+Pharmacy)',
          Count: dailyClose.totals.count,
          'Total Sale / Amt': dailyClose.totals.totalSale,
          Cash: dailyClose.totals.cash,
          PhonePe: dailyClose.totals.upi,
          'DMK Account': dailyClose.totals.cardBank,
          Due: dailyClose.totals.due,
          'Refund / Returns': dailyClose.totals.refund,
          'Due Received': dailyClose.totals.dueReceived,
        },
        {
          Department: 'COMBINED NET CASH IN HAND',
          Count: 0,
          'Total Sale / Amt': dailyClose.netCashInHand,
          Cash: dailyClose.netCashInHand,
          PhonePe: 0,
          'DMK Account': 0,
          Due: 0,
          'Refund / Returns': 0,
          'Due Received': 0,
        },
        {
          Department: 'COMBINED NET PHONEPE & DMK',
          Count: 0,
          'Total Sale / Amt': dailyClose.netDigitalInBank,
          Cash: 0,
          PhonePe: dailyClose.netDigitalInBank,
          'DMK Account': 0,
          Due: 0,
          'Refund / Returns': 0,
          'Due Received': 0,
        },
        {
          Department: 'COMBINED NET DAY CLOSING',
          Count: 0,
          'Total Sale / Amt': dailyClose.netDayClosing,
          Cash: 0,
          PhonePe: 0,
          'DMK Account': 0,
          Due: 0,
          'Refund / Returns': 0,
          'Due Received': 0,
        },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(combinedRows), 'Combined Summary');
    }

    const prefix = isPharmacyMode ? 'ShriLakshmi_PharmacyClose' : 'ShriLakshmi_DailyClose';
    XLSX.writeFile(wb, `${prefix}_${rangeBounds.label.replace(/\s+/g, '_')}.xlsx`);
  };

  const applyPnlPreset = (preset: Exclude<PnlPreset, 'custom'>) => {
    const cur = todayStr();
    setPnlPreset(preset);
    if (preset === 'day') {
      setPnlFromDate(cur);
      setPnlToDate(cur);
    } else if (preset === 'week') {
      setPnlFromDate(shiftDateDays(cur, -6));
      setPnlToDate(cur);
    } else if (preset === 'month') {
      setPnlFromDate(`${cur.slice(0, 7)}-01`);
      setPnlToDate(cur);
    } else if (preset === 'last_month') {
      const lm = getLastMonthRange(cur);
      setPnlFromDate(lm.start);
      setPnlToDate(lm.end);
    }
  };

  const pnlRangeLabel = useMemo(() => {
    if (pnlPreset === 'all') return 'All Time';
    const start = pnlFromDate <= pnlToDate ? pnlFromDate : pnlToDate;
    const end = pnlFromDate <= pnlToDate ? pnlToDate : pnlFromDate;
    return start === end ? start : `${start} to ${end}`;
  }, [pnlPreset, pnlFromDate, pnlToDate]);

  const pnlReport = useMemo(() => {
    const start = pnlFromDate <= pnlToDate ? pnlFromDate : pnlToDate;
    const end = pnlFromDate <= pnlToDate ? pnlToDate : pnlFromDate;
    const inPnlRange = (d?: string) => {
      if (!d) return false;
      if (pnlPreset === 'all') return true;
      return d >= start && d <= end;
    };

    const heads: Record<'op' | 'ip' | 'lab' | 'pharmacy', HeadStats> = {
      op: makeEmptyHead('op', 'OP Consultations & Reg', 'Consultations, registration & OP visits'),
      ip: makeEmptyHead('ip', 'IP / Procedures / Bed', 'Admissions, bed, nursing, procedures & OT'),
      lab: makeEmptyHead('lab', 'Laboratory Diagnostics', 'Shri Lakshmi Diagnostics'),
      pharmacy: makeEmptyHead('pharmacy', 'Pharmacy Sales', 'Shri Lakshmi Pharmacy POS & Pharmacy bills'),
    };

    const headForInvoice = (inv: Invoice): 'op' | 'ip' | 'lab' | 'pharmacy' => {
      if (IP_CATEGORIES.has(inv.category)) return 'ip';
      if (inv.category === 'Laboratory Charges') return 'lab';
      if (inv.category === 'Pharmacy Charges') return 'pharmacy';
      return 'op';
    };

    const invoicedLabOrderNos = new Set<string>();
    const invoicedLabSignatures = new Set<string>();
    const invoicedOpKeys = new Set<string>();
    let discountsGiven = 0;

    for (const inv of invoices) {
      if (inv.paymentStatus === 'Cancelled') continue;
      const key = headForInvoice(inv);
      if (key === 'lab') {
        const refs = (inv.notes || '').match(/LO-\d{4}-\d+/g);
        if (refs && refs.length > 0) {
          refs.forEach((r) => invoicedLabOrderNos.add(r));
        } else {
          invoicedLabSignatures.add(`${inv.patientId}|${inv.date}|${Math.round(inv.totalAmount)}`);
        }
      } else if (key === 'op') {
        invoicedOpKeys.add(`${inv.patientId}|${inv.date}`);
      }

      const h = heads[key];
      const isLinkedPharmacy =
        inv.category === 'Pharmacy Charges' && (inv.notes || '').startsWith('Linked from Pharmacy Bill');

      if (!isLinkedPharmacy && inPnlRange(inv.date)) {
        h.count += 1;
        h.totalSale += inv.totalAmount;
        discountsGiven += Number(inv.discount) || 0;
        if (inv.paymentStatus !== 'Refunded') {
          h.due += Math.max(0, inv.balanceDue);
        }

        if (inv.paymentHistory && inv.paymentHistory.length > 0) {
          for (const entry of inv.paymentHistory) {
            if (entry.type === 'Initial' && inPnlRange(entry.date)) {
              const b = { cash: 0, upi: 0, cardBank: 0 };
              addModeBucket(b, entry.mode, Number(entry.amount) || 0);
              h.cash += b.cash;
              h.upi += b.upi;
              h.cardBank += b.cardBank;
            }
          }
        } else if (inv.paymentStatus === 'Refunded') {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, inv.paymentMode, Number(inv.paidAmount) || 0);
          h.refund += Number(inv.paidAmount) || 0;
          h.refundCash += b.cash;
          h.refundUpi += b.upi;
          h.refundCardBank += b.cardBank;
        } else if (inv.splitPayments && inv.splitPayments.length > 0) {
          for (const sp of inv.splitPayments) {
            const b = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(b, sp.mode, Number(sp.amount) || 0);
            h.cash += b.cash;
            h.upi += b.upi;
            h.cardBank += b.cardBank;
          }
        } else {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, inv.paymentMode, Number(inv.paidAmount) || 0);
          h.cash += b.cash;
          h.upi += b.upi;
          h.cardBank += b.cardBank;
        }
      }

      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (!inPnlRange(entry.date)) continue;
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, entry.mode, Number(entry.amount) || 0);
          if (entry.type === 'Due Received') {
            h.dueReceived += Number(entry.amount) || 0;
            h.dueReceivedCash += b.cash;
            h.dueReceivedUpi += b.upi;
            h.dueReceivedCardBank += b.cardBank;
          } else if (entry.type === 'Refund') {
            h.refund += Number(entry.amount) || 0;
            h.refundCash += b.cash;
            h.refundUpi += b.upi;
            h.refundCardBank += b.cardBank;
          }
        }
      }
    }

    // Un-invoiced Lab orders in range — honor exact order.paymentMode
    for (const order of labOrders) {
      if (!inPnlRange(order.orderedDate)) continue;
      if (order.orderNo && invoicedLabOrderNos.has(order.orderNo)) continue;
      const sig = `${order.patientId}|${order.orderedDate}|${Math.round(order.price)}`;
      if (invoicedLabSignatures.has(sig)) continue;
      const h = heads.lab;
      if (order.reportStatus === 'Cancelled') {
        if (order.paymentStatus === 'Paid') {
          const refBucket = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(refBucket, order.paymentMode || 'Cash', Number(order.price) || 0);
          h.refund += Number(order.price) || 0;
          h.refundCash += refBucket.cash;
          h.refundUpi += refBucket.upi;
          h.refundCardBank += refBucket.cardBank;
        }
        continue;
      }
      h.count += 1;
      h.totalSale += order.price;
      if (order.paymentStatus === 'Paid') {
        addModeBucket(h, order.paymentMode || 'Cash', Number(order.price) || 0);
      } else {
        h.due += order.price;
      }
    }

    // Direct paid appointments in range without OP invoice
    for (const appt of appointments) {
      if (!inPnlRange(appt.date) || appt.status === 'Cancelled' || appt.status === 'No Show') continue;
      const paid = Number(appt.paidAmount) || 0;
      if (paid <= 0) continue;
      if (invoicedOpKeys.has(`${appt.patientId}|${appt.date}`)) continue;
      const h = heads.op;
      h.count += 1;
      h.totalSale += paid;
      discountsGiven += (Number(appt.opDiscount) || 0) + (Number(appt.labDiscount) || 0) + (Number(appt.procBedDiscount) || 0);
      if (appt.splitPayments && appt.splitPayments.length > 0) {
        for (const sp of appt.splitPayments) {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, sp.mode, Number(sp.amount) || 0);
          h.cash += b.cash;
          h.upi += b.upi;
          h.cardBank += b.cardBank;
        }
      } else {
        const b = { cash: 0, upi: 0, cardBank: 0 };
        addModeBucket(b, appt.paymentMode || 'Cash', paid);
        h.cash += b.cash;
        h.upi += b.upi;
        h.cardBank += b.cardBank;
      }
    }

    // Pharmacy POS Sales in range
    for (const sale of pharmacySales) {
      if (!inPnlRange(sale.saleDate) || sale.status === 'Cancelled') continue;
      const h = heads.pharmacy;
      h.count += 1;
      h.totalSale += sale.totalAmount;
      discountsGiven += Number(sale.discount) || 0;

      if (sale.status === 'Returned' || sale.paymentStatus === 'Refunded') {
        const refAmt = sale.paidAmount ?? sale.totalAmount;
        h.refund += refAmt;
        if (sale.splitPayments && sale.splitPayments.length > 0) {
          for (const sp of sale.splitPayments) {
            if (sp.mode === 'Credit') continue;
            const b = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(b, sp.mode, sp.amount);
            h.refundCash += b.cash;
            h.refundUpi += b.upi;
            h.refundCardBank += b.cardBank;
          }
        } else {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, sale.paymentMode, refAmt);
          h.refundCash += b.cash;
          h.refundUpi += b.upi;
          h.refundCardBank += b.cardBank;
        }
        continue;
      }

      if (sale.splitPayments && sale.splitPayments.length > 0) {
        for (const sp of sale.splitPayments) {
          if (sp.mode === 'Credit') {
            h.due += sp.amount;
          } else {
            const b = { cash: 0, upi: 0, cardBank: 0 };
            addModeBucket(b, sp.mode, sp.amount);
            h.cash += b.cash;
            h.upi += b.upi;
            h.cardBank += b.cardBank;
          }
        }
      } else {
        const paid = sale.paidAmount ?? (sale.paymentMode === 'Credit' ? 0 : sale.totalAmount);
        const dueAmt = Math.max(0, sale.totalAmount - paid);
        if (paid > 0) {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          addModeBucket(b, sale.paymentMode, paid);
          h.cash += b.cash;
          h.upi += b.upi;
          h.cardBank += b.cardBank;
        }
        h.due += dueAmt;
      }
    }

    // Expenses & Distributor Outflows in range
    const expenseCategoryMap = new Map<
      string,
      { label: string; group: 'Hospital Expense' | 'Pharmacy Expense Out' | 'Distributor Payment'; count: number; cash: number; upi: number; cardBank: number; total: number }
    >();
    const expensesInRange: Expense[] = [];

    let hospExpCash = 0;
    let hospExpUpi = 0;
    let hospExpCardBank = 0;
    let phmExpCash = 0;
    let phmExpUpi = 0;
    let phmExpCardBank = 0;
    let distExpCash = 0;
    let distExpUpi = 0;
    let distExpCardBank = 0;
    let changeInCash = 0;
    let changeInUpi = 0;

    for (const exp of expenses) {
      if (!inPnlRange(exp.date)) continue;
      expensesInRange.push(exp);
      const amt = Math.max(0, Number(exp.amount) || 0);
      const b = { cash: 0, upi: 0, cardBank: 0 };
      addModeBucket(b, exp.paymentMode, amt);

      const isChangeIn =
        exp.entryType === 'change_in' ||
        (exp.category || '').toLowerCase().includes('change in');
      if (isChangeIn) {
        changeInCash += b.cash;
        changeInUpi += b.upi + b.cardBank;
        continue;
      }

      let group: 'Hospital Expense' | 'Pharmacy Expense Out' | 'Distributor Payment' = 'Hospital Expense';
      if (isPharmacyOrDistributorExpense(exp)) {
        const isPhmOut =
          exp.entryType === 'expense_out' ||
          (exp.category || '').toLowerCase() === 'pharmacy expenses out';
        if (isPhmOut) {
          group = 'Pharmacy Expense Out';
          phmExpCash += b.cash;
          phmExpUpi += b.upi;
          phmExpCardBank += b.cardBank;
        } else {
          group = 'Distributor Payment';
          distExpCash += b.cash;
          distExpUpi += b.upi;
          distExpCardBank += b.cardBank;
        }
      } else {
        hospExpCash += b.cash;
        hospExpUpi += b.upi;
        hospExpCardBank += b.cardBank;
      }

      const catKey = `${group}::${exp.category || 'Miscellaneous'}`;
      const existing = expenseCategoryMap.get(catKey) || {
        label: exp.category || 'Miscellaneous',
        group,
        count: 0,
        cash: 0,
        upi: 0,
        cardBank: 0,
        total: 0,
      };
      existing.count += 1;
      existing.cash += b.cash;
      existing.upi += b.upi;
      existing.cardBank += b.cardBank;
      existing.total += amt;
      expenseCategoryMap.set(catKey, existing);
    }

    const headList = [heads.op, heads.ip, heads.lab, heads.pharmacy];

    // Gross received before refunds (Initial + Due Recovered)
    const grossCashReceived = headList.reduce((s, h) => s + h.cash + h.dueReceivedCash, 0);
    const grossPhonePeReceived = headList.reduce((s, h) => s + h.upi + h.dueReceivedUpi, 0);
    const grossCardBankReceived = headList.reduce((s, h) => s + h.cardBank + h.dueReceivedCardBank, 0);

    const refundsCash = headList.reduce((s, h) => s + h.refundCash, 0);
    const refundsPhonePe = headList.reduce((s, h) => s + h.refundUpi, 0);
    const refundsCardBank = headList.reduce((s, h) => s + h.refundCardBank, 0);
    const totalRefunds = refundsCash + refundsPhonePe + refundsCardBank;

    // Net receipts by mode (after customer refunds/returns)
    const netCashReceived = grossCashReceived - refundsCash;
    const netPhonePeReceived = grossPhonePeReceived - refundsPhonePe;
    const netCardBankReceived = grossCardBankReceived - refundsCardBank;

    const totalCashSpent = hospExpCash + phmExpCash + distExpCash;
    const totalPhonePeSpent = hospExpUpi + phmExpUpi + distExpUpi;
    const totalCardBankSpent = hospExpCardBank + phmExpCardBank + distExpCardBank;

    const totalBusinessIn = netCashReceived + netPhonePeReceived + netCardBankReceived;
    const totalExpensesOut = totalCashSpent + totalPhonePeSpent + totalCardBankSpent;
    const netProfitLoss = totalBusinessIn - totalExpensesOut;

    const totalGrossBilled = headList.reduce((s, h) => s + h.totalSale, 0);
    const totalBillCount = headList.reduce((s, h) => s + h.count, 0);
    const totalDueCreated = headList.reduce((s, h) => s + h.due, 0);
    const totalDueRecovered = headList.reduce((s, h) => s + h.dueReceived, 0);

    const netCashPosition = netCashReceived + changeInCash - totalCashSpent;
    const netPhonePePosition = netPhonePeReceived + changeInUpi - totalPhonePeSpent;
    const netCardBankPosition = netCardBankReceived - totalCardBankSpent;

    const purchasesInRange = pharmacyPurchases.filter((p) => inPnlRange(p.invoiceDate));
    const purchaseBillsTotal = purchasesInRange.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
    const purchaseBillsPaid = purchasesInRange.reduce((s, p) => s + (Number(p.paidAmount) || 0), 0);

    const appointmentsInRange = appointments.filter(
      (a) => inPnlRange(a.date) && a.status !== 'Cancelled'
    ).length;

    const expenseCategories = Array.from(expenseCategoryMap.values()).sort((a, b) => b.total - a.total);
    expensesInRange.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.voucherNo || '').localeCompare(a.voucherNo || ''));

    return {
      headList,
      grossCashReceived,
      grossPhonePeReceived,
      grossCardBankReceived,
      refundsCash,
      refundsPhonePe,
      refundsCardBank,
      totalRefunds,
      netCashReceived,
      netPhonePeReceived,
      netCardBankReceived,
      totalCashSpent,
      totalPhonePeSpent,
      totalCardBankSpent,
      hospExpCash,
      hospExpUpi,
      hospExpCardBank,
      phmExpCash,
      phmExpUpi,
      phmExpCardBank,
      distExpCash,
      distExpUpi,
      distExpCardBank,
      changeInCash,
      changeInUpi,
      totalBusinessIn,
      totalExpensesOut,
      netProfitLoss,
      netCashPosition,
      netPhonePePosition,
      netCardBankPosition,
      totalGrossBilled,
      totalBillCount,
      totalDueCreated,
      totalDueRecovered,
      discountsGiven,
      purchaseBillsCount: purchasesInRange.length,
      purchaseBillsTotal,
      purchaseBillsPaid,
      appointmentsInRange,
      expenseCategories,
      expensesInRange,
    };
  }, [invoices, labOrders, appointments, pharmacySales, pharmacyPurchases, expenses, pnlPreset, pnlFromDate, pnlToDate]);

  const exportPnlExcel = () => {
    const rows: Record<string, string | number>[] = [
      { Section: 'SUMMARY', Item: 'Date Range', Cash: '', PhonePe: '', 'DMK Account': '', Total: pnlRangeLabel },
      { Section: 'BUSINESS IN', Item: 'Total Cash Received (Net of Refunds)', Cash: pnlReport.netCashReceived, PhonePe: 0, 'DMK Account': 0, Total: pnlReport.netCashReceived },
      { Section: 'BUSINESS IN', Item: 'Total PhonePe Received (Net of Refunds)', Cash: 0, PhonePe: pnlReport.netPhonePeReceived, 'DMK Account': 0, Total: pnlReport.netPhonePeReceived },
      { Section: 'BUSINESS IN', Item: 'Total DMK Account Received (Net of Refunds)', Cash: 0, PhonePe: 0, 'DMK Account': pnlReport.netCardBankReceived, Total: pnlReport.netCardBankReceived },
      { Section: 'BUSINESS IN', Item: 'TOTAL BUSINESS IN (Collections Net of Refunds)', Cash: pnlReport.netCashReceived, PhonePe: pnlReport.netPhonePeReceived, 'DMK Account': pnlReport.netCardBankReceived, Total: pnlReport.totalBusinessIn },
      { Section: 'EXPENSES OUT', Item: 'Hospital Operational Expenses', Cash: pnlReport.hospExpCash, PhonePe: pnlReport.hospExpUpi, 'DMK Account': pnlReport.hospExpCardBank, Total: pnlReport.hospExpCash + pnlReport.hospExpUpi + pnlReport.hospExpCardBank },
      { Section: 'EXPENSES OUT', Item: 'Pharmacy Expenses Out', Cash: pnlReport.phmExpCash, PhonePe: pnlReport.phmExpUpi, 'DMK Account': pnlReport.phmExpCardBank, Total: pnlReport.phmExpCash + pnlReport.phmExpUpi + pnlReport.phmExpCardBank },
      { Section: 'EXPENSES OUT', Item: 'Distributor & Supplier Payments', Cash: pnlReport.distExpCash, PhonePe: pnlReport.distExpUpi, 'DMK Account': pnlReport.distExpCardBank, Total: pnlReport.distExpCash + pnlReport.distExpUpi + pnlReport.distExpCardBank },
      { Section: 'EXPENSES OUT', Item: 'TOTAL EXPENSES OUT', Cash: pnlReport.totalCashSpent, PhonePe: pnlReport.totalPhonePeSpent, 'DMK Account': pnlReport.totalCardBankSpent, Total: pnlReport.totalExpensesOut },
      { Section: 'NET P&L', Item: 'NET PROFIT / SURPLUS (Business In - Expenses Out)', Cash: pnlReport.netCashPosition, PhonePe: pnlReport.netPhonePePosition, 'DMK Account': pnlReport.netCardBankPosition, Total: pnlReport.netProfitLoss },
      { Section: 'DEPARTMENT', Item: '--- Department-wise Revenue ---', Cash: '', PhonePe: '', 'DMK Account': '', Total: '' },
      ...pnlReport.headList.map((h) => ({
        Section: 'DEPARTMENT',
        Item: `${h.title} (${h.count} bills, Billed: ${h.totalSale}, Due: ${h.due})`,
        Cash: Number((h.cash + h.dueReceivedCash - h.refundCash).toFixed(2)),
        PhonePe: Number((h.upi + h.dueReceivedUpi - h.refundUpi).toFixed(2)),
        'DMK Account': Number((h.cardBank + h.dueReceivedCardBank - h.refundCardBank).toFixed(2)),
        Total: Number((h.cash + h.upi + h.cardBank + h.dueReceived - h.refund).toFixed(2)),
      })),
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'P&L Statement');
    XLSX.writeFile(wb, `ShriLakshmi_PnL_${pnlRangeLabel.replace(/\s+/g, '_')}.xlsx`);
  };

  const doctorRevData = useMemo(() => {
    return doctors.map((d) => {
      const apts = appointments.filter((a) => a.doctorId === d.id && a.status !== 'Cancelled');
      return {
        name: d.name.replace('Dr. ', ''),
        appointments: apts.length,
        revenue: apts.reduce((s, a) => s + a.fee, 0),
      };
    });
  }, [doctors, appointments]);

  const paymentModeData = useMemo(() => {
    const map: Record<string, number> = {};
    invoices.filter((i) => i.paymentStatus !== 'Cancelled' && i.paymentStatus !== 'Refunded').forEach((i) => {
      if ((i.notes || '').startsWith('Linked from Pharmacy Bill')) return;
      if (i.splitPayments && i.splitPayments.length > 0) {
        i.splitPayments.forEach((sp) => {
          if (sp.mode !== 'Credit') map[sp.mode] = (map[sp.mode] || 0) + sp.amount;
        });
      } else if (i.paidAmount > 0) {
        const m = i.paymentMode || 'Cash';
        map[m] = (map[m] || 0) + i.paidAmount;
      }
    });
    pharmacySales.filter((s) => s.status === 'Completed').forEach((s) => {
      if (s.splitPayments && s.splitPayments.length > 0) {
        s.splitPayments.forEach((sp) => {
          if (sp.mode !== 'Credit') map[sp.mode] = (map[sp.mode] || 0) + sp.amount;
        });
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        if (paid > 0) map[s.paymentMode] = (map[s.paymentMode] || 0) + paid;
      }
    });
    return Object.entries(map).map(([name, value]) => ({ name, value: Math.round(value) }));
  }, [invoices, pharmacySales]);

  const labStatusData = useMemo(() => {
    const map: Record<string, number> = {};
    labOrders.forEach((l) => {
      map[l.reportStatus] = (map[l.reportStatus] || 0) + 1;
    });
    return Object.entries(map).map(([name, count]) => ({ name, count }));
  }, [labOrders]);

  const invTotal = invoices.filter((i) => i.paymentStatus !== 'Cancelled').reduce((s, i) => s + i.totalAmount, 0);
  const phmTotal = pharmacySales.filter((s) => s.status === 'Completed').reduce((s, x) => s + x.totalAmount, 0);
  const stockValue = medicines.reduce((s, m) => s + (m.purchasePrice ?? m.sellingPrice * 0.65) * m.stockQty, 0);
  const totalDue = invoices.filter((i) => !['Cancelled', 'Refunded'].includes(i.paymentStatus)).reduce((s, i) => s + Math.max(0, i.balanceDue), 0);

  const buildDailyClosePayload = () => {
    const hospLastLabel =
      effectiveRangeMode === 'open_shift'
        ? `Last closed: ${lastHospClose ? lastHospClose.closedAtStr || lastHospClose.date : 'No previous close'}`
        : undefined;
    const phmLastLabel =
      effectiveRangeMode === 'open_shift'
        ? `Last closed: ${lastPhmClose ? lastPhmClose.closedAtStr || lastPhmClose.date : 'No previous close'}`
        : undefined;

    return {
      periodLabel: rangeBounds.label,
      scope: (isPharmacyMode ? 'pharmacy_only' : isStaffDayCloseOnly ? 'hospital_only' : 'all') as 'all' | 'pharmacy_only' | 'hospital_only',
      list: isStaffDayCloseOnly ? dailyClose.hospitalBreakdownList : dailyClose.list,
      totals: isStaffDayCloseOnly ? dailyClose.hospitalTotals : dailyClose.totals,
      grossCollected: isStaffDayCloseOnly ? dailyClose.hospitalTotals.cash + dailyClose.hospitalTotals.upi + dailyClose.hospitalTotals.cardBank : dailyClose.grossCollected,
      netCashInHand: isStaffDayCloseOnly ? dailyClose.hospitalCounter.cashNet : dailyClose.netCashInHand,
      netDigitalInBank: isStaffDayCloseOnly ? dailyClose.hospitalCounter.digitalNet : dailyClose.netDigitalInBank,
      netDayClosing: isStaffDayCloseOnly ? dailyClose.hospitalCounter.netClosing : dailyClose.netDayClosing,
      hospitalCounter: dailyClose.hospitalCounter,
      pharmacyCounter: isStaffDayCloseOnly
        ? { cashNet: 0, digitalNet: 0, expOutTotal: 0, changeInTotal: 0, distPaidTotal: 0 }
        : dailyClose.pharmacyCounter,
      hospitalSection: {
        title: 'Hospital Counter (OP, IP & Lab)',
        lastClosedLabel: hospLastLabel,
        rows: dailyClose.hospitalBreakdownList,
        totals: dailyClose.hospitalTotals,
        totalsLabel: 'Hospital Sales Subtotal (OP + IP + Lab)',
        cashNet: dailyClose.hospitalCounter.cashNet,
        digitalNet: dailyClose.hospitalCounter.digitalNet,
        netClosing: dailyClose.hospitalCounter.netClosing,
        noteLine: `Hospital Expenses: INR ${dailyClose.hospitalCounter.expTotal.toFixed(2)}${dailyClose.hospitalCounter.changeInTotal > 0 ? ` · Change In: +INR ${dailyClose.hospitalCounter.changeInTotal.toFixed(2)}` : ''}`,
      },
      ...(isStaffDayCloseOnly
        ? {}
        : {
            pharmacySection: {
              title: 'Pharmacy Counter (POS, Expenses Out & Distributors)',
              lastClosedLabel: phmLastLabel,
              rows: dailyClose.pharmacyBreakdownList,
              totals: dailyClose.pharmacyTotals,
              totalsLabel: 'Pharmacy Sales Subtotal',
              cashNet: dailyClose.pharmacyCounter.cashNet,
              digitalNet: dailyClose.pharmacyCounter.digitalNet,
              netClosing: dailyClose.pharmacyCounter.netClosing,
              noteLine: `Change In: +INR ${dailyClose.pharmacyCounter.changeInTotal.toFixed(2)} · Exp Out: INR ${dailyClose.pharmacyCounter.expOutTotal.toFixed(2)} · Distributor Payments: INR ${dailyClose.pharmacyCounter.distPaidTotal.toFixed(2)}`,
            },
          }),
      ...(isStaffDayCloseOnly
        ? {}
        : {
            kpis: {
              totalPatients: patients.length,
              appointmentsCount: appointments.length,
              activeAdmissions: admissions.filter((a) => a.status === 'Admitted').length,
              stockValue,
              totalPendingDues: totalDue,
            },
          }),
    };
  };

  const handlePrintDailyClose = () => {
    printDailyCloseReportPdf(buildDailyClosePayload());
  };

  const handleDownloadDailyClosePdf = () => {
    downloadDailyCloseReportPdf(buildDailyClosePayload());
  };

  const buildPnlPayload = () => ({
    periodLabel: pnlRangeLabel,
    ...pnlReport,
  });

  const handlePrintPnl = () => {
    printPnlReportPdf(buildPnlPayload());
  };

  const handleDownloadPnlPdf = () => {
    downloadPnlReportPdf(buildPnlPayload());
  };

  // All Distributors Dues (Pharmacy + Laboratory + Both) — matches DistributorSummaryPanel math identically
  const distributorReport = useMemo(() => {
    const rows = distributors
      .map((d) => {
        const supPurchases = getDistributorPurchases(d, pharmacyPurchases);
        const supPayments = getDistributorPayments(d, expenses);
        const supServices = getDistributorServices(d, expenses);
        const totalBilled = supPurchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
        const totalPaid = computeAmountPaidTillNow(d, supPurchases, supPayments);
        const totalDue = Math.max(
          0,
          Number(d.currentBalance ?? totalBilled + (d.openingBalance || 0) - totalPaid)
        );
        const totalService = supServices.reduce((s, e) => s + (e.amount || 0), 0);
        const distType = (d.distributorType || 'Pharmacy') as 'Pharmacy' | 'Laboratory' | 'Both';
        return {
          distributor: d,
          distType,
          totalBilled: Number(totalBilled.toFixed(2)),
          openingBalance: Number((d.openingBalance || 0).toFixed(2)),
          totalPaid: Number(totalPaid.toFixed(2)),
          totalDue: Number(totalDue.toFixed(2)),
          totalService: Number(totalService.toFixed(2)),
          billsCount: supPurchases.length,
          paymentsCount: supPayments.length,
          servicesCount: supServices.length,
        };
      })
      .sort((a, b) => b.totalDue - a.totalDue || a.distributor.companyName.localeCompare(b.distributor.companyName));

    let totalBilled = 0;
    let totalPaid = 0;
    let totalDue = 0;
    let totalService = 0;
    let billsCount = 0;
    let paymentsCount = 0;
    let servicesCount = 0;
    let pharmacyDue = 0;
    let labDue = 0;
    let bothDue = 0;
    let withDueCount = 0;

    for (const r of rows) {
      totalBilled += r.totalBilled;
      totalPaid += r.totalPaid;
      totalDue += r.totalDue;
      totalService += r.totalService;
      billsCount += r.billsCount;
      paymentsCount += r.paymentsCount;
      servicesCount += r.servicesCount;
      if (r.totalDue > 0) withDueCount += 1;
      if (r.distType === 'Laboratory') labDue += r.totalDue;
      else if (r.distType === 'Both') bothDue += r.totalDue;
      else pharmacyDue += r.totalDue;
    }

    return {
      rows,
      totalBilled: Number(totalBilled.toFixed(2)),
      totalPaid: Number(totalPaid.toFixed(2)),
      totalDue: Number(totalDue.toFixed(2)),
      totalService: Number(totalService.toFixed(2)),
      billsCount,
      paymentsCount,
      servicesCount,
      pharmacyDue: Number(pharmacyDue.toFixed(2)),
      labDue: Number(labDue.toFixed(2)),
      bothDue: Number(bothDue.toFixed(2)),
      withDueCount,
    };
  }, [distributors, pharmacyPurchases, expenses]);

  const filteredDistRows = useMemo(() => {
    const q = distSearch.trim().toLowerCase();
    return distributorReport.rows.filter((r) => {
      if (distTypeFilter !== 'All' && r.distType !== distTypeFilter) return false;
      if (distDueFilter === 'due' && r.totalDue <= 0) return false;
      if (distDueFilter === 'cleared' && r.totalDue > 0) return false;
      if (q) {
        const d = r.distributor;
        const hay = `${d.companyName} ${d.distributorCode || ''} ${d.contactPerson || ''} ${d.phone || ''} ${d.gstin || ''} ${r.distType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [distributorReport.rows, distSearch, distTypeFilter, distDueFilter]);

  const filteredDistTotals = useMemo(() => {
    return filteredDistRows.reduce(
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
  }, [filteredDistRows]);

  const handlePrintDistributorDues = () => {
    printDistributorSummaryPdf(
      filteredDistRows.map((r) => ({
        name: `${r.distributor.companyName} (${r.distType})`,
        totalBilled: r.totalBilled,
        totalPaid: r.totalPaid,
        totalDue: r.totalDue,
        totalService: r.totalService,
      })),
      filteredDistTotals,
      distTypeFilter === 'All'
        ? 'All Distributors Dues Summary (Pharmacy & Lab)'
        : `${distTypeFilter} Distributors Dues Summary`
    );
  };

  const exportDistributorDuesExcel = () => {
    const exportRows = filteredDistRows.map((r, idx) => ({
      '#': idx + 1,
      'Distributor Name': r.distributor.companyName,
      Type: r.distType,
      Phone: r.distributor.phone || '',
      'Opening Balance': r.openingBalance,
      'Total Bills Till Date': r.totalBilled,
      'Paid Till Date': r.totalPaid,
      'Total Due': r.totalDue,
      'Service Charges': r.totalService,
      'Bills Count': r.billsCount,
      'Payments Count': r.paymentsCount,
      Status: r.totalDue > 0 ? 'Due' : 'Cleared',
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Distributor Dues');
    XLSX.writeFile(wb, `All_Distributor_Dues_${todayStr()}.xlsx`);
  };

  // Unified Patient Dues (Hospital + Pharmacy unpaid/partial invoices + unlinked credit POS sales)
  const allPatientDues = useMemo(() => {
    const linkedInvoiceSales = new Set<string>();
    const items: Array<
      | {
          kind: 'invoice';
          id: string;
          date: string;
          invoiceNo: string;
          patientId: string;
          patientName: string;
          phone: string;
          patientCode: string;
          category: string;
          isPharmacy: boolean;
          totalAmount: number;
          paidAmount: number;
          balanceDue: number;
          paymentStatus: string;
          invoice: Invoice;
        }
      | {
          kind: 'sale';
          id: string;
          date: string;
          invoiceNo: string;
          patientId: string;
          patientName: string;
          phone: string;
          patientCode: string;
          category: string;
          isPharmacy: true;
          totalAmount: number;
          paidAmount: number;
          balanceDue: number;
          paymentStatus: string;
          sale: PharmacySale;
        }
    > = [];

    for (const inv of invoices) {
      if (inv.category === 'Pharmacy Charges' && (inv.notes || '').startsWith('Linked from Pharmacy Bill')) {
        const ref = (inv.notes || '').replace('Linked from Pharmacy Bill', '').trim();
        if (ref) linkedInvoiceSales.add(ref);
      }
      if (inv.paymentStatus === 'Cancelled' || inv.paymentStatus === 'Refunded') continue;
      const due = Math.max(0, Number(inv.balanceDue) || 0);
      if (due <= 0.01) continue;
      const pat = patients.find((p) => p.id === inv.patientId);
      items.push({
        kind: 'invoice',
        id: inv.id,
        date: inv.date,
        invoiceNo: inv.invoiceNo,
        patientId: inv.patientId,
        patientName: inv.patientName,
        phone: pat?.phone || '',
        patientCode: pat?.patientCode || '',
        category: inv.category,
        isPharmacy: inv.category === 'Pharmacy Charges',
        totalAmount: inv.totalAmount,
        paidAmount: inv.paidAmount,
        balanceDue: due,
        paymentStatus: inv.paymentStatus,
        invoice: inv,
      });
    }

    for (const sale of pharmacySales) {
      if (sale.status !== 'Completed') continue;
      if (linkedInvoiceSales.has(sale.invoiceNo)) continue;
      const paid = sale.paidAmount ?? (sale.paymentMode === 'Credit' ? 0 : sale.totalAmount);
      const due = Math.max(0, Number((sale.totalAmount - paid).toFixed(2)));
      if (due <= 0.01) continue;
      const pat = sale.patientId ? patients.find((p) => p.id === sale.patientId) : undefined;
      items.push({
        kind: 'sale',
        id: `sale-${sale.id}`,
        date: sale.saleDate,
        invoiceNo: sale.invoiceNo,
        patientId: sale.patientId || '',
        patientName: sale.patientName,
        phone: pat?.phone || '',
        patientCode: pat?.patientCode || '',
        category: 'Pharmacy POS',
        isPharmacy: true,
        totalAmount: sale.totalAmount,
        paidAmount: paid,
        balanceDue: due,
        paymentStatus: sale.paymentStatus,
        sale,
      });
    }

    return items.sort((a, b) => b.balanceDue - a.balanceDue || (b.date || '').localeCompare(a.date || ''));
  }, [invoices, pharmacySales, patients]);

  const patientDueRows = useMemo(() => {
    const q = dueSearch.trim().toLowerCase();
    return allPatientDues.filter((row) => {
      if (dueDeptFilter === 'hospital' && row.isPharmacy) return false;
      if (dueDeptFilter === 'pharmacy' && !row.isPharmacy) return false;
      if (q) {
        const hay = `${row.invoiceNo} ${row.patientName} ${row.category} ${row.phone} ${row.patientCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allPatientDues, dueSearch, dueDeptFilter]);

  const patientDuesSummary = useMemo(() => {
    let total = 0;
    let hospital = 0;
    let pharmacy = 0;
    for (const row of allPatientDues) {
      total += row.balanceDue;
      if (row.isPharmacy) pharmacy += row.balanceDue;
      else hospital += row.balanceDue;
    }
    return {
      total: Number(total.toFixed(2)),
      hospital: Number(hospital.toFixed(2)),
      pharmacy: Number(pharmacy.toFixed(2)),
      count: allPatientDues.length,
    };
  }, [allPatientDues]);

  const exportPatientDuesExcel = () => {
    const rows = patientDueRows.map((row, idx) => ({
      '#': idx + 1,
      Date: row.date,
      'Invoice No': row.invoiceNo,
      Department: row.isPharmacy ? 'Pharmacy' : 'Hospital',
      Category: row.category,
      Patient: row.patientName,
      Phone: row.phone,
      'Bill Total': row.totalAmount,
      Paid: row.paidAmount,
      'Balance Due': row.balanceDue,
      Status: row.paymentStatus,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Patient Dues');
    XLSX.writeFile(wb, `Patient_Dues_${todayStr()}.xlsx`);
  };

  const handleOpenCollectDue = (row: (typeof allPatientDues)[number]) => {
    if (row.kind === 'invoice') {
      setCollectTarget({
        kind: 'invoice',
        invoice: row.invoice,
        invoiceNo: row.invoiceNo,
        patientName: row.patientName,
        category: row.category,
        balanceDue: row.balanceDue,
      });
    } else {
      setCollectTarget({
        kind: 'sale',
        sale: row.sale,
        invoiceNo: row.invoiceNo,
        patientName: row.patientName,
        category: row.category,
        balanceDue: row.balanceDue,
      });
    }
    setCollectState(createInitialDueCollectionState(row.balanceDue, 'Cash'));
  };

  const handleConfirmCollectDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget || collectingSaving) return;
    const resolvedDue = resolveDueCollection(collectTarget.balanceDue, collectState);
    if (resolvedDue.collected <= 0) {
      onError?.('Enter a collection amount greater than 0.');
      return;
    }
    if (resolvedDue.isOver) {
      onError?.(`Amount cannot exceed the pending due of ${formatCurrency(collectTarget.balanceDue)}.`);
      return;
    }
    const amt = Number(Math.min(collectTarget.balanceDue, resolvedDue.collected).toFixed(2));
    setCollectingSaving(true);
    try {
      if (collectTarget.kind === 'invoice') {
        if (!onRecordPayment) return;
        await onRecordPayment(collectTarget.invoice, amt, resolvedDue.modeLabel, resolvedDue.splitEntries);
      } else {
        if (!onCollectSaleDue) return;
        await onCollectSaleDue(collectTarget.sale, amt, resolvedDue.modeLabel, resolvedDue.splitEntries);
      }
      setCollectTarget(null);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to record due payment.');
    } finally {
      setCollectingSaving(false);
    }
  };

  // Combined Counter Closings History (Hospital + Pharmacy)
  const closingPeriodBounds = useMemo(() => {
    if (closingDateMode === 'today') return { start: today, end: today, label: today };
    if (closingDateMode === 'week') {
      const start = shiftDateDays(today, -6);
      return { start, end: today, label: `${start} to ${today}` };
    }
    if (closingDateMode === 'month') {
      const start = `${today.slice(0, 7)}-01`;
      return { start, end: today, label: `${start} to ${today}` };
    }
    if (closingDateMode === 'custom') {
      const s = closingFrom <= closingTo ? closingFrom : closingTo;
      const e = closingFrom <= closingTo ? closingTo : closingFrom;
      return { start: s, end: e, label: s === e ? s : `${s} to ${e}` };
    }
    return { start: '', end: '', label: 'All Dates' };
  }, [closingDateMode, today, closingFrom, closingTo]);

  const combinedClosings = useMemo(() => {
    const unified = [
      ...hospitalCounterClosings.map((c) => ({
        id: `h-${c.id}`,
        counter: 'Hospital' as const,
        closingNo: c.closingNo,
        date: c.date,
        closedAtStr: c.closedAtStr,
        closedAtMs: c.closedAtMs || 0,
        closedBy: c.closedBy,
        collectedBy: c.collectedBy,
        openingFloat: Number(c.openingFloat) || 0,
        expectedCash: Number(c.expectedCash) || 0,
        collectedCash: Number(c.collectedCash) || 0,
        remainingFloat: Number(c.remainingFloat) || 0,
        digitalTotal: Number(c.digitalTotal) || 0,
        remarks: c.remarks,
      })),
      ...pharmacyCounterClosings.map((c) => ({
        id: `p-${c.id}`,
        counter: 'Pharmacy' as const,
        closingNo: c.closingNo,
        date: c.date,
        closedAtStr: c.closedAtStr,
        closedAtMs: c.closedAtMs || 0,
        closedBy: c.closedBy,
        collectedBy: c.collectedBy,
        openingFloat: Number(c.openingFloat) || 0,
        expectedCash: Number(c.expectedCash) || 0,
        collectedCash: Number(c.collectedCash) || 0,
        remainingFloat: Number(c.remainingFloat) || 0,
        digitalTotal: Number(c.phonePeTotal) || 0,
        remarks: c.remarks,
      })),
    ];

    return unified
      .filter((r) => {
        if (closingCounterFilter !== 'all' && r.counter !== closingCounterFilter) return false;
        if (closingPeriodBounds.start && closingPeriodBounds.end) {
          if (r.date < closingPeriodBounds.start || r.date > closingPeriodBounds.end) return false;
        }
        return true;
      })
      .sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0) || (b.date || '').localeCompare(a.date || ''));
  }, [hospitalCounterClosings, pharmacyCounterClosings, closingCounterFilter, closingPeriodBounds]);

  const closingsSummary = useMemo(() => {
    let totalCollected = 0;
    let hospitalCollected = 0;
    let pharmacyCollected = 0;
    let totalDigital = 0;
    for (const r of combinedClosings) {
      totalCollected += r.collectedCash;
      totalDigital += r.digitalTotal;
      if (r.counter === 'Hospital') hospitalCollected += r.collectedCash;
      else pharmacyCollected += r.collectedCash;
    }
    return {
      totalCollected: Number(totalCollected.toFixed(2)),
      hospitalCollected: Number(hospitalCollected.toFixed(2)),
      pharmacyCollected: Number(pharmacyCollected.toFixed(2)),
      totalDigital: Number(totalDigital.toFixed(2)),
    };
  }, [combinedClosings]);

  const handlePrintClosings = () => {
    printCounterClosingsPdf(combinedClosings, closingPeriodBounds.label);
  };

  const exportClosingsExcel = () => {
    const rows = combinedClosings.map((r) => ({
      Counter: r.counter,
      'Closing No': r.closingNo,
      Date: r.date,
      'Date & Time': r.closedAtStr,
      'Closed By': r.closedBy,
      'Collected By': r.collectedBy,
      'Opening Float': r.openingFloat,
      'Expected Cash': r.expectedCash,
      'Cash Collected': r.collectedCash,
      'Remaining Float': r.remainingFloat,
      'Online / UPI': r.digitalTotal,
      Remarks: r.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Counter Closings');
    XLSX.writeFile(wb, `Counter_Closings_${todayStr()}.xlsx`);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={
          isStaffDayCloseOnly
            ? 'Day Close'
            : isPharmacyMode
              ? 'Pharmacy Counter Close & Dues'
              : 'Reports & Analytics'
        }
        subtitle={
          isStaffDayCloseOnly
            ? 'Open shift collections, counter expenses & non-pharmacy distributor payments from previous counter close until next close'
            : isPharmacyMode
              ? 'Close-to-close pharmacy shift with day details, counter closings, and all-time sales & dues'
              : 'Daily close dashboard, P&L, distributor dues & payments, patient dues collection, and printable counter closings'
        }
        actions={
          isStaffDayCloseOnly ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={handlePrintDailyClose} className={btnSecondaryCls}>
                <Printer className="w-4 h-4" /> Print Day Close
              </button>
              <button type="button" onClick={handleDownloadDailyClosePdf} className={btnSecondaryCls}>
                <Download className="w-4 h-4" /> PDF
              </button>
              <button type="button" onClick={exportDailyCloseExcel} className={btnSecondaryCls}>
                <FileSpreadsheet className="w-4 h-4" /> Excel
              </button>
            </div>
          ) : canSeeFinance ? (
            effectiveTab === 'pnl' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={handlePrintPnl} className={btnPrimaryCls}>
                  <Printer className="w-4 h-4" /> Print P&amp;L Report
                </button>
                <button type="button" onClick={handleDownloadPnlPdf} className={btnSecondaryCls}>
                  <Download className="w-4 h-4" /> PDF
                </button>
                <button type="button" onClick={exportPnlExcel} className={btnSecondaryCls}>
                  <FileSpreadsheet className="w-4 h-4" /> Excel
                </button>
              </div>
            ) : effectiveTab === 'distributors' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={handlePrintDistributorDues} className={btnPrimaryCls}>
                  <Printer className="w-4 h-4" /> Print Dues Report
                </button>
                <button type="button" onClick={exportDistributorDuesExcel} className={btnSecondaryCls}>
                  <FileSpreadsheet className="w-4 h-4" /> Excel
                </button>
              </div>
            ) : effectiveTab === 'closings' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={handlePrintClosings} className={btnPrimaryCls}>
                  <Printer className="w-4 h-4" /> Print Closings
                </button>
                <button type="button" onClick={exportClosingsExcel} className={btnSecondaryCls}>
                  <FileSpreadsheet className="w-4 h-4" /> Excel
                </button>
              </div>
            ) : effectiveTab === 'patient_dues' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={exportPatientDuesExcel} className={btnSecondaryCls}>
                  <FileSpreadsheet className="w-4 h-4" /> Export Excel
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {canPayDistributors && onAddDistributorPayment && distributors.length > 0 && isPharmacyMode && (
                  <button
                    type="button"
                    onClick={() => {
                      if (distributors.length === 1) setPayingDist(distributors[0]);
                      else {
                        setDistPickerSearch('');
                        setDistPickerOpen(true);
                      }
                    }}
                    className={btnSecondaryCls}
                  >
                    <Wallet className="w-4 h-4" /> Pay Distributor
                  </button>
                )}
                <button type="button" onClick={handlePrintDailyClose} className={btnPrimaryCls}>
                  <Printer className="w-4 h-4" /> Print Report
                </button>
                <button type="button" onClick={handleDownloadDailyClosePdf} className={btnSecondaryCls}>
                  <Download className="w-4 h-4" /> PDF
                </button>
                <button type="button" onClick={exportDailyCloseExcel} className={btnSecondaryCls}>
                  <FileSpreadsheet className="w-4 h-4" /> Excel
                </button>
              </div>
            )
          ) : undefined
        }
      />

      {/* Reports & Analytics Navigation Tabs */}
      {!isStaffDayCloseOnly && (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#DCE6EE] dark:border-[#1E293B]">
          {(
            [
              ['overview', isPharmacyMode ? 'Counter Close & Shift' : 'Daily Close & Analytics'],
              ...(!isPharmacyMode ? ([['pnl', 'P&L (Profit & Loss)']] as [ReportTab, string][]) : []),
              ['closings', `Counter Closings (${hospitalCounterClosings.length + pharmacyCounterClosings.length})`],
              ['distributors', `Distributor Dues (${distributorReport.withDueCount})`],
              ['patient_dues', `${isPharmacyMode ? 'Customer & Patient Dues' : 'Patient Dues'} (${patientDuesSummary.count})`],
            ] as [ReportTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setReportTab(key)}
              className={`px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                effectiveTab === key
                  ? 'border-[#0F766E] text-[#0F766E] dark:text-[#2DD4BF]'
                  : 'border-transparent text-[#5B6B7F] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {effectiveTab === 'distributors' && (
        canSeeFinance ? (
          <section className="space-y-5">
            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white dark:bg-[#111827] border border-[#FECACA] dark:border-[#DC2626]/45 rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Total Distributor Dues</div>
                <div className="text-2xl font-mono font-bold text-[#DC2626] dark:text-[#F87171] tabular-nums mt-1">
                  {formatCurrency(distributorReport.totalDue)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                  {distributorReport.withDueCount} of {distributorReport.rows.length} distributor(s) pending
                </div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Pharmacy Distributors Due</div>
                <div className="text-2xl font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums mt-1">
                  {formatCurrency(distributorReport.pharmacyDue + distributorReport.bothDue)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                  {distributorReport.bothDue > 0 ? `Includes ${formatCurrency(distributorReport.bothDue)} Both` : 'Pharmacy suppliers'}
                </div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Lab Distributors Due</div>
                <div className="text-2xl font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums mt-1">
                  {formatCurrency(distributorReport.labDue)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Laboratory suppliers
                </div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Paid Till Date (All)</div>
                <div className="text-2xl font-mono font-semibold text-[#059669] dark:text-[#34D399] tabular-nums mt-1">
                  {formatCurrency(distributorReport.totalPaid)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Against {formatCurrency(distributorReport.totalBilled)} billed ({distributorReport.billsCount} bills)
                </div>
              </div>
            </div>

            {/* Filters & Table */}
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#DC2626] dark:text-[#F87171] flex items-center justify-center shrink-0">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">All Distributors Dues (Pharmacy &amp; Laboratory)</h3>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Showing {filteredDistRows.length} distributor(s) · Filtered Due:{' '}
                      <span className="font-mono font-semibold text-[#DC2626] dark:text-[#F87171]">
                        {formatCurrency(filteredDistTotals.totalDue)}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={distSearch}
                      onChange={(e) => setDistSearch(e.target.value)}
                      placeholder="Search distributor..."
                      className={`${inputCls} pl-8 py-1.5 text-xs w-44`}
                    />
                  </div>
                  <div className="inline-flex items-center border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden text-xs">
                    {(['All', 'Pharmacy', 'Laboratory', 'Both'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setDistTypeFilter(t)}
                        className={`px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                          distTypeFilter === t
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex items-center border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden text-xs">
                    {([
                      ['all', 'All'],
                      ['due', 'With Due'],
                      ['cleared', 'Cleared'],
                    ] as const).map(([key, lbl]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDistDueFilter(key)}
                        className={`px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                          distDueFilter === key
                            ? 'bg-[#0F172A] dark:bg-[#2DD4BF] text-white dark:text-[#0F172A]'
                            : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mobile Card Layout */}
              <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                {filteredDistRows.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No distributors match the selected filters.
                  </div>
                ) : (
                  filteredDistRows.map((r) => {
                    const d = r.distributor;
                    return (
                      <div key={d.id} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{d.companyName}</div>
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              {r.distType}{d.phone ? ` · ${d.phone}` : ''}
                            </div>
                          </div>
                          <div className={`font-mono text-sm font-bold tabular-nums shrink-0 ${r.totalDue > 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#059669] dark:text-[#34D399]'}`}>
                            {formatCurrency(r.totalDue)}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          <span className="font-mono">
                            Billed {formatCurrency(r.totalBilled)} · Paid {formatCurrency(r.totalPaid)}
                          </span>
                          {r.totalDue > 0 && canPayDistributors && onAddDistributorPayment && (
                            <button
                              type="button"
                              onClick={() => setPayingDist(d)}
                              className="px-3 py-1 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold cursor-pointer"
                            >
                              Pay
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Distributor</th>
                      <th className="py-2.5 px-3 font-medium">Type</th>
                      <th className="py-2.5 px-3 font-medium">Phone</th>
                      <th className="py-2.5 px-3 font-medium text-right">Bills</th>
                      <th className="py-2.5 px-3 font-medium text-right">Opening Bal.</th>
                      <th className="py-2.5 px-3 font-medium text-right">Total Billed</th>
                      <th className="py-2.5 px-3 font-medium text-right">Paid Till Date</th>
                      <th className="py-2.5 px-3 font-medium text-right">Due Balance</th>
                      <th className="py-2.5 px-5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDistRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                          No distributors match the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredDistRows.map((r) => {
                        const d = r.distributor;
                        const typeBadge =
                          r.distType === 'Laboratory'
                            ? 'bg-[#EFF6FF] dark:bg-[#2563EB]/15 text-[#1D4ED8] dark:text-[#60A5FA]'
                            : r.distType === 'Both'
                              ? 'bg-[#F5F3FF] dark:bg-[#7C3AED]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                              : 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]';
                        return (
                          <tr
                            key={d.id}
                            className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]"
                          >
                            <td className="py-2.5 px-5">
                              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{d.companyName}</div>
                              {(d.contactPerson || d.distributorCode) && (
                                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                  {[d.distributorCode, d.contactPerson].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${typeBadge}`}>
                                {r.distType}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-xs font-mono text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                              {d.phone || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-xs font-mono text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                              {r.billsCount}
                            </td>
                            <td className="py-2.5 px-3 text-xs font-mono text-right tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                              {formatCurrency(r.openingBalance)}
                            </td>
                            <td className="py-2.5 px-3 text-xs font-mono text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                              {formatCurrency(r.totalBilled)}
                            </td>
                            <td className="py-2.5 px-3 text-xs font-mono text-right tabular-nums text-[#059669] dark:text-[#34D399]">
                              {formatCurrency(r.totalPaid)}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-xs font-mono text-right tabular-nums font-bold ${
                                r.totalDue > 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#059669] dark:text-[#34D399]'
                              }`}
                            >
                              {formatCurrency(r.totalDue)}
                            </td>
                            <td className="py-2.5 px-5 text-right whitespace-nowrap">
                              {r.totalDue > 0 && canPayDistributors && onAddDistributorPayment ? (
                                <button
                                  type="button"
                                  onClick={() => setPayingDist(d)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  <Wallet className="w-3 h-3" />
                                  Pay
                                </button>
                              ) : (
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                    r.totalDue > 0
                                      ? 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#B91C1C] dark:text-[#F87171]'
                                      : 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]'
                                  }`}
                                >
                                  {r.totalDue > 0 ? 'Due' : 'Cleared'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {filteredDistRows.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B] font-semibold">
                        <td className="py-3 px-5 text-xs text-[#0F172A] dark:text-[#F1F5F9]" colSpan={3}>
                          Total ({filteredDistRows.length} distributor{filteredDistRows.length === 1 ? '' : 's'})
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-right tabular-nums">{filteredDistTotals.billsCount}</td>
                        <td className="py-3 px-3 text-xs font-mono text-right tabular-nums">
                          {formatCurrency(filteredDistRows.reduce((s, r) => s + r.openingBalance, 0))}
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-right tabular-nums">
                          {formatCurrency(filteredDistTotals.totalBilled)}
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-right tabular-nums text-[#059669] dark:text-[#34D399]">
                          {formatCurrency(filteredDistTotals.totalPaid)}
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">
                          {formatCurrency(filteredDistTotals.totalDue)}
                        </td>
                        <td className="py-3 px-5" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </section>
        ) : (
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-6 flex items-center gap-3 text-sm text-[#64748B] dark:text-[#94A3B8]">
            <Lock className="w-4 h-4 text-[#94A3B8]" />
            Distributor dues and balances are restricted for your role. Contact Hospital Admin for access.
          </div>
        )
      )}

      {effectiveTab === 'pnl' && (
        canSeeFinance ? (
          <section className="space-y-5">
            {/* Specific Date Range Bar */}
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center">
                  <CalendarRange className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Profit &amp; Loss Statement (P&amp;L)</h3>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Period: <span className="font-mono font-medium text-[#0F172A] dark:text-[#F1F5F9]">{pnlRangeLabel}</span> · Cash &amp; PhonePe receipts, expenses, and net surplus
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden text-xs">
                  {(
                    [
                      ['day', 'Today'],
                      ['week', '7 Days'],
                      ['month', 'This Month'],
                      ['last_month', 'Last Month'],
                      ['all', 'All Time'],
                    ] as [Exclude<PnlPreset, 'custom'>, string][]
                  ).map(([p, label]) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => applyPnlPreset(p)}
                      className={`px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                        pnlPreset === p
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {pnlPreset !== 'all' && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-[#64748B] dark:text-[#94A3B8]">From</span>
                    <input
                      type="date"
                      value={pnlFromDate}
                      onChange={(e) => {
                        setPnlPreset('custom');
                        setPnlFromDate(e.target.value);
                      }}
                      className="px-2.5 py-1.5 border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9] bg-white dark:bg-[#111827] focus:outline-none focus:border-[#0F766E]"
                    />
                    <span className="text-[#64748B] dark:text-[#94A3B8]">To</span>
                    <input
                      type="date"
                      value={pnlToDate}
                      onChange={(e) => {
                        setPnlPreset('custom');
                        setPnlToDate(e.target.value);
                      }}
                      className="px-2.5 py-1.5 border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9] bg-white dark:bg-[#111827] focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={handlePrintPnl}
                  className={`${btnSecondaryCls} py-1.5 text-xs`}
                  title="Print P&L report for selected period"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Report
                </button>
              </div>
            </div>

            {/* 4 Key Cash & PhonePe Receipt / Expense Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50 rounded-xl p-4">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#047857] dark:text-[#34D399]">Total Cash Received</span>
                  <div className="w-7 h-7 rounded-lg bg-[#059669] text-white flex items-center justify-center">
                    <Banknote className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-xl font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                  {formatCurrency(pnlReport.netCashReceived)}
                </div>
                <div className="text-[11px] text-[#047857] dark:text-[#34D399] mt-1">
                  Gross: {formatCurrency(pnlReport.grossCashReceived)}
                  {pnlReport.refundsCash > 0 ? ` · Refunds: -${formatCurrency(pnlReport.refundsCash)}` : ''}
                  {pnlReport.changeInCash > 0 ? ` · Change In: +${formatCurrency(pnlReport.changeInCash)}` : ''}
                </div>
              </div>

              <div className="bg-[#F5F3FF] dark:bg-[#7C3AED]/15 border border-[#DDD6FE] dark:border-[#7C3AED]/50 rounded-xl p-4">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#6D28D9] dark:text-[#C4B5FD]">Total PhonePe / UPI Received</span>
                  <div className="w-7 h-7 rounded-lg bg-[#6D28D9] text-white flex items-center justify-center">
                    <Smartphone className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-xl font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                  {formatCurrency(pnlReport.netPhonePeReceived)}
                </div>
                <div className="text-[11px] text-[#6D28D9] dark:text-[#C4B5FD] mt-1">
                  Gross: {formatCurrency(pnlReport.grossPhonePeReceived)}
                  {pnlReport.refundsPhonePe > 0 ? ` · Refunds: -${formatCurrency(pnlReport.refundsPhonePe)}` : ''}
                  {pnlReport.netCardBankReceived > 0 ? ` · Card/Bank: ${formatCurrency(pnlReport.netCardBankReceived)}` : ''}
                </div>
              </div>

              <div className="bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/45 rounded-xl p-4">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">Total Cash Spent (Expenses)</span>
                  <div className="w-7 h-7 rounded-lg bg-[#DC2626] text-white flex items-center justify-center">
                    <Wallet className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-xl font-mono font-bold text-[#B91C1C] dark:text-[#F87171] tabular-nums">
                  {formatCurrency(pnlReport.totalCashSpent)}
                </div>
                <div className="text-[11px] text-[#991B1B] dark:text-[#FCA5A5] mt-1">
                  Hosp: {formatCurrency(pnlReport.hospExpCash)} · Phm: {formatCurrency(pnlReport.phmExpCash)} · Dist: {formatCurrency(pnlReport.distExpCash)}
                </div>
              </div>

              <div className="bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FDE68A] dark:border-[#D97706]/50 rounded-xl p-4">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">Total PhonePe / UPI Spent</span>
                  <div className="w-7 h-7 rounded-lg bg-[#D97706] text-white flex items-center justify-center">
                    <CreditCard className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-xl font-mono font-bold text-[#B45309] dark:text-[#FBBF24] tabular-nums">
                  {formatCurrency(pnlReport.totalPhonePeSpent)}
                </div>
                <div className="text-[11px] text-[#92400E] dark:text-[#FDE68A] mt-1">
                  Hosp: {formatCurrency(pnlReport.hospExpUpi)} · Phm: {formatCurrency(pnlReport.phmExpUpi)} · Dist: {formatCurrency(pnlReport.distExpUpi)}
                  {pnlReport.totalCardBankSpent > 0 ? ` · Bank/Card: ${formatCurrency(pnlReport.totalCardBankSpent)}` : ''}
                </div>
              </div>
            </div>

            {/* Grand Bottom-Line P&L Summary Banner */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white dark:bg-[#111827] border-2 border-[#99F6E4] dark:border-[#0F766E]/50 rounded-xl p-5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#0F766E] dark:text-[#2DD4BF]">Total Business In</div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    Cash + PhonePe/UPI + Card/Bank received (net of refunds)
                  </div>
                  <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1] mt-1">
                    Gross Billed: <strong className="font-mono">{formatCurrency(pnlReport.totalGrossBilled)}</strong> ({pnlReport.totalBillCount} bills)
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-mono font-bold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums">
                    {formatCurrency(pnlReport.totalBusinessIn)}
                  </div>
                  <TrendingUp className="w-4 h-4 text-[#059669] dark:text-[#34D399] ml-auto mt-1" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border-2 border-[#FECACA] dark:border-[#DC2626]/45 rounded-xl p-5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#B91C1C] dark:text-[#F87171]">Total Expenses Out</div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    Hospital expenses + Pharmacy expenses + Distributor payments
                  </div>
                  <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1] mt-1">
                    Card/Bank Out: <strong className="font-mono">{formatCurrency(pnlReport.totalCardBankSpent)}</strong> ({pnlReport.expensesInRange.length} entries)
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-mono font-bold text-[#DC2626] dark:text-[#F87171] tabular-nums">
                    {formatCurrency(pnlReport.totalExpensesOut)}
                  </div>
                  <TrendingDown className="w-4 h-4 text-[#DC2626] dark:text-[#F87171] ml-auto mt-1" />
                </div>
              </div>

              <div
                className={`rounded-xl p-5 border-2 flex items-center justify-between gap-3 ${
                  pnlReport.netProfitLoss >= 0
                    ? 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 border-[#0F766E]'
                    : 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 border-[#DC2626]'
                }`}
              >
                <div>
                  <div
                    className={`text-xs font-semibold uppercase tracking-wide ${
                      pnlReport.netProfitLoss >= 0 ? 'text-[#0F766E] dark:text-[#2DD4BF]' : 'text-[#B91C1C] dark:text-[#F87171]'
                    }`}
                  >
                    Net Profit / Surplus (P&amp;L)
                  </div>
                  <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1] mt-0.5">Total Business In − Total Expenses Out</div>
                  <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1] mt-1">
                    Net Cash: <strong className="font-mono">{formatCurrency(pnlReport.netCashPosition)}</strong> · Net PhonePe:{' '}
                    <strong className="font-mono">{formatCurrency(pnlReport.netPhonePePosition)}</strong>
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`text-2xl font-mono font-bold tabular-nums ${
                      pnlReport.netProfitLoss >= 0 ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#F87171]'
                    }`}
                  >
                    {formatCurrency(pnlReport.netProfitLoss)}
                  </div>
                  <div className="text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] mt-1">
                    {pnlReport.totalBusinessIn > 0
                      ? `${((pnlReport.netProfitLoss / pnlReport.totalBusinessIn) * 100).toFixed(1)}% margin`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Cash vs PhonePe vs DMK Account Flow Matrix */}
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Payment Mode Reconciliation (Cash vs PhonePe vs DMK Account)</h4>
                  {(pnlReport.changeInCash + pnlReport.changeInUpi > 0) && (
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      Net Channel Balance includes +{formatCurrency(pnlReport.changeInCash + pnlReport.changeInUpi)} Change In float (excluded from Net Profit / Loss revenue).
                    </p>
                  )}
                </div>
                <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">{pnlRangeLabel}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Payment Channel</th>
                      <th className="py-2.5 px-4 font-medium text-right">Gross Received (+)</th>
                      <th className="py-2.5 px-4 font-medium text-right">Refunds (-)</th>
                      <th className="py-2.5 px-4 font-medium text-right">Business In (Net)</th>
                      <th className="py-2.5 px-4 font-medium text-right">Change In (+)</th>
                      <th className="py-2.5 px-4 font-medium text-right">Expenses &amp; Dist Out (-)</th>
                      <th className="py-2.5 px-5 font-medium text-right">Net Channel Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-[#F1F5F9] dark:border-[#1E293B] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                      <td className="py-3 px-5 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Cash</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">{formatCurrency(pnlReport.grossCashReceived)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">{formatCurrency(pnlReport.refundsCash)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#047857] dark:text-[#34D399]">{formatCurrency(pnlReport.netCashReceived)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">{formatCurrency(pnlReport.changeInCash)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#B91C1C] dark:text-[#F87171]">{formatCurrency(pnlReport.totalCashSpent)}</td>
                      <td className={`py-3 px-5 font-mono text-xs text-right tabular-nums font-bold ${pnlReport.netCashPosition < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                        {formatCurrency(pnlReport.netCashPosition)}
                      </td>
                    </tr>
                    <tr className="border-b border-[#F1F5F9] dark:border-[#1E293B] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                      <td className="py-3 px-5 text-xs font-semibold text-[#6D28D9] dark:text-[#C4B5FD]">PhonePe</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">{formatCurrency(pnlReport.grossPhonePeReceived)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">{formatCurrency(pnlReport.refundsPhonePe)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#047857] dark:text-[#34D399]">{formatCurrency(pnlReport.netPhonePeReceived)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">{formatCurrency(pnlReport.changeInUpi)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#B91C1C] dark:text-[#F87171]">{formatCurrency(pnlReport.totalPhonePeSpent)}</td>
                      <td className={`py-3 px-5 font-mono text-xs text-right tabular-nums font-bold ${pnlReport.netPhonePePosition < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#6D28D9] dark:text-[#C4B5FD]'}`}>
                        {formatCurrency(pnlReport.netPhonePePosition)}
                      </td>
                    </tr>
                    <tr className="border-b border-[#F1F5F9] dark:border-[#1E293B] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                      <td className="py-3 px-5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">DMK Account</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">{formatCurrency(pnlReport.grossCardBankReceived)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">{formatCurrency(pnlReport.refundsCardBank)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#047857] dark:text-[#34D399]">{formatCurrency(pnlReport.netCardBankReceived)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#94A3B8]">₹0</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#B91C1C] dark:text-[#F87171]">{formatCurrency(pnlReport.totalCardBankSpent)}</td>
                      <td className={`py-3 px-5 font-mono text-xs text-right tabular-nums font-bold ${pnlReport.netCardBankPosition < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                        {formatCurrency(pnlReport.netCardBankPosition)}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B] font-semibold">
                      <td className="py-3 px-5 text-xs text-[#0F172A] dark:text-[#F1F5F9]">Total All Channels</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">
                        {formatCurrency(pnlReport.grossCashReceived + pnlReport.grossPhonePeReceived + pnlReport.grossCardBankReceived)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">
                        {formatCurrency(pnlReport.totalRefunds)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">
                        {formatCurrency(pnlReport.totalBusinessIn)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">
                        {formatCurrency(pnlReport.changeInCash + pnlReport.changeInUpi)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">
                        {formatCurrency(pnlReport.totalExpensesOut)}
                      </td>
                      <td className={`py-3 px-5 font-mono text-xs text-right tabular-nums font-bold ${pnlReport.netProfitLoss < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#047857] dark:text-[#34D399]'}`}>
                        {formatCurrency(pnlReport.netProfitLoss + pnlReport.changeInCash + pnlReport.changeInUpi)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Additional Useful Info for Date Range */}
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3.5">
              <Metric label="Total Bills / Visits" value={`${pnlReport.totalBillCount} / ${pnlReport.appointmentsInRange} OP`} />
              <Metric label="Avg Bill Value" value={pnlReport.totalBillCount > 0 ? formatCurrency(pnlReport.totalGrossBilled / pnlReport.totalBillCount) : '₹0'} />
              <Metric label="Discounts Given" value={formatCurrency(pnlReport.discountsGiven)} />
              <Metric label="Credit Dues Created" value={formatCurrency(pnlReport.totalDueCreated)} />
              <Metric label="Old Dues Recovered" value={formatCurrency(pnlReport.totalDueRecovered)} />
              <Metric label="Purchase Bills (Phm)" value={`${formatCurrency(pnlReport.purchaseBillsTotal)} (${pnlReport.purchaseBillsCount})`} />
            </div>

            {/* Side-by-side Revenue Heads & Expense Categories */}
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Income / Business In Breakdown</h4>
                  <span className="text-xs font-mono font-semibold text-[#047857] dark:text-[#34D399]">{formatCurrency(pnlReport.totalBusinessIn)}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                        <th className="py-2.5 px-4 font-medium">Department</th>
                        <th className="py-2.5 px-3 font-medium text-right">Bills</th>
                        <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                        <th className="py-2.5 px-3 font-medium text-right">PhonePe</th>
                        <th className="py-2.5 px-3 font-medium text-right">Bank/Card</th>
                        <th className="py-2.5 px-4 font-medium text-right">Net In</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pnlReport.headList.map((h) => {
                        const cashNet = h.cash + h.dueReceivedCash - h.refundCash;
                        const upiNet = h.upi + h.dueReceivedUpi - h.refundUpi;
                        const bankNet = h.cardBank + h.dueReceivedCardBank - h.refundCardBank;
                        const netIn = cashNet + upiNet + bankNet;
                        return (
                          <tr key={h.key} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                            <td className="py-2.5 px-4">
                              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{h.title}</div>
                              <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                Billed: {formatCurrency(h.totalSale)}{h.due > 0 ? ` · Due: ${formatCurrency(h.due)}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">{h.count}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(cashNet)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#6D28D9] dark:text-[#C4B5FD]">{formatCurrency(upiNet)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#475569] dark:text-[#CBD5E1]">{formatCurrency(bankNet)}</td>
                            <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#047857] dark:text-[#34D399]">
                              {formatCurrency(netIn)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Expenses Out by Category</h4>
                  <span className="text-xs font-mono font-semibold text-[#DC2626] dark:text-[#F87171]">{formatCurrency(pnlReport.totalExpensesOut)}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                        <th className="py-2.5 px-4 font-medium">Category</th>
                        <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                        <th className="py-2.5 px-3 font-medium text-right">PhonePe</th>
                        <th className="py-2.5 px-3 font-medium text-right">Bank/Card</th>
                        <th className="py-2.5 px-4 font-medium text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pnlReport.expenseCategories.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                            No expenses recorded for {pnlRangeLabel}.
                          </td>
                        </tr>
                      ) : (
                        pnlReport.expenseCategories.map((c, idx) => (
                          <tr key={`${c.group}-${c.label}-${idx}`} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                            <td className="py-2.5 px-4">
                              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{c.label}</div>
                              <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{c.group} · {c.count} entry</div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(c.cash)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#6D28D9] dark:text-[#C4B5FD]">{formatCurrency(c.upi)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#475569] dark:text-[#CBD5E1]">{formatCurrency(c.cardBank)}</td>
                            <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#DC2626] dark:text-[#F87171]">
                              {formatCurrency(c.total)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Expense Transactions Detail List for Selected Date Range */}
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between">
                <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  Expense &amp; Distributor Ledger Entries ({pnlReport.expensesInRange.length})
                </h4>
                <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">{pnlRangeLabel}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Date</th>
                      <th className="py-2.5 px-4 font-medium">Voucher</th>
                      <th className="py-2.5 px-4 font-medium">Counter</th>
                      <th className="py-2.5 px-4 font-medium">Category &amp; Description</th>
                      <th className="py-2.5 px-4 font-medium">Staff / Paid By</th>
                      <th className="py-2.5 px-4 font-medium">Mode</th>
                      <th className="py-2.5 px-5 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pnlReport.expensesInRange.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-7 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                          No expense entries in {pnlRangeLabel}.
                        </td>
                      </tr>
                    ) : (
                      pnlReport.expensesInRange.slice(0, 50).map((ex) => {
                        const isChangeIn =
                          ex.entryType === 'change_in' ||
                          (ex.category || '').toLowerCase().includes('change in');
                        const isPhm = isPharmacyOrDistributorExpense(ex);
                        return (
                          <tr key={ex.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                            <td className="py-2.5 px-5 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{ex.date}</td>
                            <td className="py-2.5 px-4 font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9]">{ex.voucherNo}</td>
                            <td className="py-2.5 px-4 text-xs">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                  isChangeIn
                                    ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]'
                                    : isPhm
                                      ? 'bg-[#FFFBEB] dark:bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]'
                                      : 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF]'
                                }`}
                              >
                                {isChangeIn ? (isPhm ? 'Phm Change In' : 'Hosp Change In') : isPhm ? 'Pharmacy / Dist' : 'Hospital'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                              <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{ex.category}</span>
                              <span className="text-[#64748B] dark:text-[#94A3B8]"> · {ex.description}</span>
                            </td>
                            <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{ex.paidBy || '-'}</td>
                            <td className="py-2.5 px-4 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                              {ex.paymentMode === 'UPI' ? 'PhonePe' : ex.paymentMode === 'Card' || ex.paymentMode === 'Bank Transfer' ? 'DMK Account' : ex.paymentMode}
                            </td>
                            <td
                              className={`py-2.5 px-5 font-mono text-xs text-right tabular-nums font-semibold ${
                                isChangeIn ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#F87171]'
                              }`}
                            >
                              {isChangeIn ? '+' : '-'}{formatCurrency(ex.amount)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        ) : (
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-6 flex items-center gap-3 text-sm text-[#64748B] dark:text-[#94A3B8]">
            <Lock className="w-4 h-4 text-[#94A3B8]" />
            Profit &amp; Loss (P&amp;L) figures are restricted for your role. Contact Hospital Admin for access.
          </div>
        )
      )}

      {effectiveTab === 'overview' && (
      <>
      {/* Daily Close Dashboard */}
      {isStaffDayCloseOnly || canSeeFinance ? (
        <section className="space-y-5">
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                {isPharmacyMode
                  ? effectiveRangeMode === 'open_shift'
                    ? 'Pharmacy Counter Close — To Be Closed (Since Previous Close)'
                    : 'Pharmacy Counter Close Summary'
                  : isStaffDayCloseOnly
                    ? 'Hospital Day Close — To Be Closed (OP, IP & Lab)'
                    : effectiveRangeMode === 'open_shift'
                      ? 'Day Close — To Be Closed (Hospital OP/IP/Lab & Pharmacy Separate)'
                      : 'Daily Close Collection Summary (Hospital & Pharmacy Separate)'}
              </h3>
              {effectiveRangeMode === 'open_shift' ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  {!isPharmacyMode && (
                    <>
                      Hospital last closed:{' '}
                      <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">
                        {lastHospClose ? (lastHospClose.closedAtStr || lastHospClose.date) : 'No previous close'}
                      </span>
                    </>
                  )}
                  {!isPharmacyMode && !isStaffDayCloseOnly && ' · '}
                  {!isStaffDayCloseOnly && (
                    <>
                      Pharmacy last closed:{' '}
                      <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">
                        {lastPhmClose ? (lastPhmClose.closedAtStr || lastPhmClose.date) : 'No previous close'}
                      </span>
                    </>
                  )}
                </p>
              ) : (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {isPharmacyMode
                    ? <>Showing Pharmacy Counter for <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">{rangeBounds.label}</span></>
                    : isStaffDayCloseOnly
                      ? <>Showing Hospital Counter (OP, IP &amp; Lab) for <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">{rangeBounds.label}</span></>
                      : <>Showing <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">{rangeBounds.label}</span> separated into Hospital (OP, IP, Lab) and Pharmacy sections</>}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!isStaffDayCloseOnly && (
                <>
                  <div className="inline-flex items-center border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden text-xs">
                    {(
                      [
                        ['open_shift', 'To Be Closed'],
                        ['day', 'Day'],
                        ['week', '7 Days'],
                        ['month', 'Month'],
                        ['all', 'All Time'],
                      ] as [RangeMode, string][]
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        onClick={() => setRangeMode(m)}
                        className={`px-3 py-1.5 font-medium cursor-pointer transition-colors ${
                          effectiveRangeMode === m
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {effectiveRangeMode !== 'all' && effectiveRangeMode !== 'open_shift' && (
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="px-2.5 py-1.5 border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9] bg-white dark:bg-[#111827] focus:outline-none focus:border-[#0F766E]"
                    />
                  )}
                </>
              )}
              <button
                type="button"
                onClick={handlePrintDailyClose}
                className={`${btnSecondaryCls} py-1.5 text-xs`}
                title="Print Daily Close report for selected period"
              >
                <Printer className="w-3.5 h-3.5" /> Print Report
              </button>
            </div>
          </div>

          {/* SECTION 1: HOSPITAL COUNTER (OP, IP, LAB & HOSPITAL EXPENSES) */}
          {!isPharmacyMode && (
            <div className="bg-white dark:bg-[#111827] border border-[#99F6E4] dark:border-[#0F766E]/50 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#F0FDFA] dark:bg-[#0F766E]/20 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                      Hospital Counter — OP, IP, Lab &amp; Hospital Expenses
                    </h4>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {effectiveRangeMode === 'open_shift'
                        ? `Last closed: ${lastHospClose ? (lastHospClose.closedAtStr || lastHospClose.date) : 'No previous close'}`
                        : `Period: ${rangeBounds.label}`}
                      {dailyClose.hospitalCounter.changeInTotal > 0 && (
                        <> · Change In: +{formatCurrency(dailyClose.hospitalCounter.changeInTotal)}</>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-right">
                  {effectiveRangeMode === 'open_shift' && hospShiftForClose.openingFloat > 0 && (
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">Opening Float</div>
                      <div className="text-sm font-mono font-semibold tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                        {formatCurrency(hospShiftForClose.openingFloat)}
                      </div>
                    </div>
                  )}
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                      {effectiveRangeMode === 'open_shift' ? 'Expected Drawer Cash' : 'Hosp Cash Net'}
                    </div>
                    <div className={`text-sm font-mono font-bold tabular-nums ${(effectiveRangeMode === 'open_shift' ? hospShiftForClose.expectedCash : dailyClose.hospitalCounter.cashNet) < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                      {formatCurrency(effectiveRangeMode === 'open_shift' ? hospShiftForClose.expectedCash : dailyClose.hospitalCounter.cashNet)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">Hosp UPI / Bank</div>
                    <div className={`text-sm font-mono font-bold tabular-nums ${dailyClose.hospitalCounter.digitalNet < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                      {formatCurrency(dailyClose.hospitalCounter.digitalNet)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-[#0F766E] dark:text-[#2DD4BF]">Hospital Net Close</div>
                    <div className={`text-base font-mono font-bold tabular-nums ${dailyClose.hospitalCounter.netClosing < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F766E] dark:text-[#2DD4BF]'}`}>
                      {formatCurrency(dailyClose.hospitalCounter.netClosing)}
                    </div>
                  </div>
                  {onCloseHospitalCounter && (
                    <button
                      type="button"
                      onClick={openHospitalCloseModal}
                      className={`${btnPrimaryCls} py-2 text-xs`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Close Counter &amp; Count Cash
                    </button>
                  )}
                </div>
              </div>

              {/* Hospital 4 Department Tiles (OP, IP, Lab, Hospital Expenses) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {dailyClose.hospitalHeads.map((h) => (
                  <DepartmentTile key={h.key} head={h} />
                ))}
                <DepartmentTile head={dailyClose.hospitalExpenseHead} />
              </div>

              {/* Hospital Breakdown Table */}
              <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F0FDFA]/60 dark:bg-[#0F766E]/10 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF]">Hospital Breakdown (OP · IP · Lab · Expenses)</span>
                  <span className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">{rangeBounds.label}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8] bg-[#F8FAFC] dark:bg-[#0F172A]">
                        <th className="py-2.5 px-4 font-medium">Head</th>
                        <th className="py-2.5 px-3 font-medium text-right">Count</th>
                        <th className="py-2.5 px-3 font-medium text-right">Total Sale / Amt</th>
                        <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                        <th className="py-2.5 px-3 font-medium text-right">PhonePe</th>
                        <th className="py-2.5 px-3 font-medium text-right">DMK Account</th>
                        <th className="py-2.5 px-3 font-medium text-right">Due</th>
                        <th className="py-2.5 px-3 font-medium text-right">Refund / Return</th>
                        <th className="py-2.5 px-4 font-medium text-right">Due Received</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dailyClose.hospitalBreakdownList.map((h) => {
                        const isOutflow = h.key === 'hospital_expenses' || h.key === 'expenses';
                        const isChgIn = h.key === 'change_in';
                        const nonRev = isOutflow || isChgIn;
                        return (
                          <tr key={h.key} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                            <td className="py-2.5 px-4">
                              <div className={`text-xs font-semibold ${isOutflow ? 'text-[#DC2626] dark:text-[#F87171]' : isChgIn ? 'text-[#0F766E] dark:text-[#2DD4BF]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>{h.title}</div>
                              <div className="text-[11px] text-[#94A3B8]">{h.subtitle}</div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">{h.count}</td>
                            <td className={`py-2.5 px-3 font-mono text-xs text-right tabular-nums font-semibold ${isOutflow ? 'text-[#DC2626] dark:text-[#F87171]' : isChgIn ? 'text-[#0F766E] dark:text-[#2DD4BF]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                              {formatCurrency(h.totalSale)}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(h.cash)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(h.upi)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#475569] dark:text-[#CBD5E1]">{formatCurrency(h.cardBank)}</td>
                            <td className={`py-2.5 px-3 font-mono text-xs text-right tabular-nums ${!nonRev && h.due > 0 ? 'text-[#D97706] dark:text-[#FBBF24]' : 'text-[#94A3B8]'}`}>
                              {nonRev ? '—' : formatCurrency(h.due)}
                            </td>
                            <td className={`py-2.5 px-3 font-mono text-xs text-right tabular-nums ${!nonRev && h.refund > 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#94A3B8]'}`}>
                              {nonRev ? '—' : formatCurrency(h.refund)}
                            </td>
                            <td className={`py-2.5 px-4 font-mono text-xs text-right tabular-nums ${!nonRev && h.dueReceived > 0 ? 'text-[#0F766E] dark:text-[#2DD4BF] font-medium' : 'text-[#94A3B8]'}`}>
                              {nonRev ? '—' : formatCurrency(h.dueReceived)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B] font-semibold">
                        <td className="py-2.5 px-4 text-xs text-[#0F172A] dark:text-[#F1F5F9]">Hospital Sales Subtotal (OP + IP + Lab)</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{dailyClose.hospitalTotals.count}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.hospitalTotals.totalSale)}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.hospitalTotals.cash)}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.hospitalTotals.upi)}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.hospitalTotals.cardBank)}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#D97706] dark:text-[#FBBF24]">{formatCurrency(dailyClose.hospitalTotals.due)}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">{formatCurrency(dailyClose.hospitalTotals.refund)}</td>
                        <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">{formatCurrency(dailyClose.hospitalTotals.dueReceived)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2: PHARMACY COUNTER (hidden in Staff portal) */}
          {!isStaffDayCloseOnly && (
          <div className="bg-white dark:bg-[#111827] border border-[#A7F3D0] dark:border-[#059669]/50 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-[#1E293B]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#ECFDF5] dark:bg-[#059669]/20 text-[#047857] dark:text-[#34D399] flex items-center justify-center shrink-0">
                  <Pill className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[#047857] dark:text-[#34D399]">
                    Pharmacy Counter — Sales, Change In, Expenses Out &amp; Distributor Payments
                  </h4>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    {effectiveRangeMode === 'open_shift'
                      ? `Last closed: ${lastPhmClose ? (lastPhmClose.closedAtStr || lastPhmClose.date) : 'No previous close'}`
                      : `Period: ${rangeBounds.label}`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-right">
                {effectiveRangeMode === 'open_shift' && phmShiftForClose.openingFloat > 0 && (
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">Opening Float</div>
                    <div className="text-sm font-mono font-semibold tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                      {formatCurrency(phmShiftForClose.openingFloat)}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                    {effectiveRangeMode === 'open_shift' ? 'Expected Drawer Cash' : 'Phm Cash Net'}
                  </div>
                  <div className={`text-sm font-mono font-bold tabular-nums ${(effectiveRangeMode === 'open_shift' ? phmShiftForClose.baseExpectedCash : dailyClose.pharmacyCounter.cashNet) < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                    {formatCurrency(effectiveRangeMode === 'open_shift' ? phmShiftForClose.baseExpectedCash : dailyClose.pharmacyCounter.cashNet)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">Phm UPI / Bank</div>
                  <div className={`text-sm font-mono font-bold tabular-nums ${dailyClose.pharmacyCounter.digitalNet < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                    {formatCurrency(dailyClose.pharmacyCounter.digitalNet)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[#047857] dark:text-[#34D399]">Pharmacy Net Close</div>
                  <div className={`text-base font-mono font-bold tabular-nums ${dailyClose.pharmacyCounter.netClosing < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#047857] dark:text-[#34D399]'}`}>
                    {formatCurrency(dailyClose.pharmacyCounter.netClosing)}
                  </div>
                </div>
                {onClosePharmacyCounter && (isAdmin || isPharmacyMode) && (
                  <button
                    type="button"
                    onClick={openPharmacyCloseModal}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-[#047857] hover:bg-[#065F46] cursor-pointer transition-colors"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Close Counter &amp; Count Cash
                  </button>
                )}
              </div>
            </div>

            {/* Pharmacy 4 Tiles: Pharmacy Bill, Change In, Expenses Out, Distributor Payments */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {dailyClose.pharmacyBreakdownList.map((h) => (
                <DepartmentTile key={`${h.key}_${h.title}`} head={h} />
              ))}
            </div>

            {isPharmacyMode && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">All-Time Pharmacy Sales</div>
                  <div className="text-xl font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums mt-1">
                    {formatCurrency(allTimePharmacySalesTotal)}
                  </div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {pharmacySales.filter((s) => s.status === 'Completed').length} completed bill(s)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReportTab('patient_dues')}
                  className="text-left bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] hover:border-[#0F766E] rounded-xl p-4 cursor-pointer transition-colors"
                >
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">All-Time Pharmacy Customer Dues</div>
                  <div className="text-xl font-mono font-bold text-[#D97706] dark:text-[#FBBF24] tabular-nums mt-1">
                    {formatCurrency(patientDuesSummary.pharmacy)}
                  </div>
                  <div className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] mt-0.5">Click to view &amp; collect dues →</div>
                </button>
                <button
                  type="button"
                  onClick={() => setReportTab('distributors')}
                  className="text-left bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] hover:border-[#DC2626] rounded-xl p-4 cursor-pointer transition-colors"
                >
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">All-Time Distributor Dues</div>
                  <div className="text-xl font-mono font-bold text-[#DC2626] dark:text-[#F87171] tabular-nums mt-1">
                    {formatCurrency(distributorReport.totalDue)}
                  </div>
                  <div className="text-[11px] text-[#DC2626] dark:text-[#F87171] mt-0.5">Click to view &amp; pay distributors →</div>
                </button>
              </div>
            )}

            {/* Pharmacy Breakdown Table */}
            <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#ECFDF5]/60 dark:bg-[#059669]/10 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#047857] dark:text-[#34D399]">Pharmacy Counter Breakdown</span>
                <span className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">{rangeBounds.label}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8] bg-[#F8FAFC] dark:bg-[#0F172A]">
                      <th className="py-2.5 px-4 font-medium">Head</th>
                      <th className="py-2.5 px-3 font-medium text-right">Count</th>
                      <th className="py-2.5 px-3 font-medium text-right">Total Sale / Amt</th>
                      <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                      <th className="py-2.5 px-3 font-medium text-right">PhonePe</th>
                      <th className="py-2.5 px-3 font-medium text-right">DMK Account</th>
                      <th className="py-2.5 px-3 font-medium text-right">Due</th>
                      <th className="py-2.5 px-3 font-medium text-right">Refund / Return</th>
                      <th className="py-2.5 px-4 font-medium text-right">Due Received</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyClose.pharmacyBreakdownList.map((h) => {
                      const isOutflow =
                        h.key === 'pharmacy_expenses' ||
                        h.key === 'distributor_payments' ||
                        h.key === 'expenses';
                      const isChgIn = h.key === 'change_in';
                      const nonRev = isOutflow || isChgIn;
                      return (
                        <tr key={`${h.key}_${h.title}`} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                          <td className="py-2.5 px-4">
                            <div className={`text-xs font-semibold ${isOutflow ? 'text-[#DC2626] dark:text-[#F87171]' : isChgIn ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>{h.title}</div>
                            <div className="text-[11px] text-[#94A3B8]">{h.subtitle}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">{h.count}</td>
                          <td className={`py-2.5 px-3 font-mono text-xs text-right tabular-nums font-semibold ${isOutflow ? 'text-[#DC2626] dark:text-[#F87171]' : isChgIn ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                            {formatCurrency(h.totalSale)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(h.cash)}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(h.upi)}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#475569] dark:text-[#CBD5E1]">{formatCurrency(h.cardBank)}</td>
                          <td className={`py-2.5 px-3 font-mono text-xs text-right tabular-nums ${!nonRev && h.due > 0 ? 'text-[#D97706] dark:text-[#FBBF24]' : 'text-[#94A3B8]'}`}>
                            {nonRev ? '—' : formatCurrency(h.due)}
                          </td>
                          <td className={`py-2.5 px-3 font-mono text-xs text-right tabular-nums ${!nonRev && h.refund > 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#94A3B8]'}`}>
                            {nonRev ? '—' : formatCurrency(h.refund)}
                          </td>
                          <td className={`py-2.5 px-4 font-mono text-xs text-right tabular-nums ${!nonRev && h.dueReceived > 0 ? 'text-[#047857] dark:text-[#34D399] font-medium' : 'text-[#94A3B8]'}`}>
                            {nonRev ? '—' : formatCurrency(h.dueReceived)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B] font-semibold">
                      <td className="py-2.5 px-4 text-xs text-[#0F172A] dark:text-[#F1F5F9]">Pharmacy Sales Subtotal</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{dailyClose.pharmacyTotals.count}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.pharmacyTotals.totalSale)}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.pharmacyTotals.cash)}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.pharmacyTotals.upi)}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(dailyClose.pharmacyTotals.cardBank)}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#D97706] dark:text-[#FBBF24]">{formatCurrency(dailyClose.pharmacyTotals.due)}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">{formatCurrency(dailyClose.pharmacyTotals.refund)}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums text-[#047857] dark:text-[#34D399]">{formatCurrency(dailyClose.pharmacyTotals.dueReceived)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {isPharmacyMode && effectiveRangeMode === 'open_shift' && (
              <div className="bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#A7F3D0] dark:border-[#059669]/45 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      Pharmacy Shift Day-by-Day Details (Close to Close · Irrespective of Dates)
                    </h4>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {lastPhmClose
                        ? `Since previous close ${lastPhmClose.closingNo} (${lastPhmClose.closedAtStr || lastPhmClose.date})`
                        : 'All unclosed Pharmacy transactions since start'}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-[#047857] dark:text-[#34D399]">
                    {pharmacyShiftDayDetails.length} active day(s)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                        <th className="py-2.5 px-4 font-medium">Date</th>
                        <th className="py-2.5 px-3 font-medium text-right">Bills</th>
                        <th className="py-2.5 px-3 font-medium text-right">Sales</th>
                        <th className="py-2.5 px-3 font-medium text-right">Cash In</th>
                        <th className="py-2.5 px-3 font-medium text-right">UPI / Online</th>
                        <th className="py-2.5 px-3 font-medium text-right">Due</th>
                        <th className="py-2.5 px-3 font-medium text-right">Change In</th>
                        <th className="py-2.5 px-3 font-medium text-right">Exp / Dist Cash</th>
                        <th className="py-2.5 px-4 font-medium text-right">Day Cash Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pharmacyShiftDayDetails.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                            No unclosed pharmacy transactions since previous counter close.
                          </td>
                        </tr>
                      ) : (
                        pharmacyShiftDayDetails.map((d) => (
                          <tr key={d.date} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-white dark:hover:bg-[#1E293B]">
                            <td className="py-2.5 px-4 font-mono text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{d.date}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">{d.billCount}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(d.salesTotal)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#047857] dark:text-[#34D399]">{formatCurrency(d.cashIn)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#6D28D9] dark:text-[#C4B5FD]">{formatCurrency(d.upiIn)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#D97706] dark:text-[#FBBF24]">{formatCurrency(d.dueIn)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">{formatCurrency(d.changeInCash)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">
                              {formatCurrency(d.expOutCash + d.distOutCash)}
                            </td>
                            <td className={`py-2.5 px-4 font-mono text-xs text-right tabular-nums font-bold ${d.netCash < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#047857] dark:text-[#34D399]'}`}>
                              {formatCurrency(d.netCash)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Combined Overall Summary Strip (only when viewing both Hospital & Pharmacy) */}
          {!isPharmacyMode && !isStaffDayCloseOnly && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Combined Cash In Hand</div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5">Hospital Cash Net + Pharmacy Cash Net</div>
                </div>
                <div className={`text-lg font-mono font-semibold tabular-nums ${dailyClose.netCashInHand < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                  {formatCurrency(dailyClose.netCashInHand)}
                </div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Combined PhonePe / DMK</div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5">Hospital Online Net + Pharmacy Online Net</div>
                </div>
                <div className={`text-lg font-mono font-semibold tabular-nums ${dailyClose.netDigitalInBank < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                  {formatCurrency(dailyClose.netDigitalInBank)}
                </div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Combined Net Day Closing</div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5">Hospital Net + Pharmacy Net</div>
                </div>
                <div className={`text-lg font-mono font-semibold tabular-nums ${dailyClose.netDayClosing < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F766E] dark:text-[#2DD4BF]'}`}>
                  {formatCurrency(dailyClose.netDayClosing)}
                </div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-6 flex items-center gap-3 text-sm text-[#64748B] dark:text-[#94A3B8]">
          <Lock className="w-4 h-4 text-[#94A3B8]" />
          Financial daily close figures are restricted for your role. Contact Hospital Admin for access.
        </div>
      )}

      {/* Overall KPI Row & Analytics Charts — Admin only (hidden for Staff Day Close) */}
      {!isStaffDayCloseOnly && (
        <>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Metric label="Total Patients" value={String(patients.filter((p) => p.status !== 'Merged').length)} />
        <Metric label="Active IPD Admissions" value={String(admissions.filter((a) => a.status === 'Admitted').length)} />
        <Metric label="Cumulative Revenue" value={canSeeFinance ? formatCurrency(invTotal + phmTotal) : 'Restricted'} />
        <Metric label="Stock Value / Patient Dues" value={canSeeFinance ? `${formatCurrency(stockValue)} / ${formatCurrency(totalDue)}` : 'Restricted'} />
        <button
          type="button"
          onClick={() => setReportTab('distributors')}
          className="bg-white dark:bg-[#111827] border border-[#FECACA] dark:border-[#DC2626]/45 hover:border-[#DC2626] dark:hover:border-[#F87171] rounded-xl p-5 text-left transition-colors cursor-pointer"
        >
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-2 flex items-center justify-between gap-2">
            <span>All Distributor Dues</span>
            <Truck className="w-3.5 h-3.5 text-[#DC2626] dark:text-[#F87171] shrink-0" />
          </div>
          <div className="text-lg font-mono font-semibold text-[#DC2626] dark:text-[#F87171] tabular-nums">
            {canSeeFinance ? formatCurrency(distributorReport.totalDue) : 'Restricted'}
          </div>
          {canSeeFinance && (
            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
              Phm {formatCurrency(distributorReport.pharmacyDue + distributorReport.bothDue)} · Lab {formatCurrency(distributorReport.labDue)}
            </div>
          )}
        </button>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1">Doctor-wise Consultations & Fees</h3>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-4">Appointments volume and fee totals</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={doctorRevData}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                    color: isDark ? '#F1F5F9' : '#0F172A',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey={canSeeFinance ? 'revenue' : 'appointments'} fill={isDark ? '#2DD4BF' : '#0F766E'} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1">Payment Mode Distribution</h3>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-4">Hospital billing and pharmacy POS collections</p>
          <div className="h-64">
            {canSeeFinance && paymentModeData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={paymentModeData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={88} paddingAngle={2}>
                    {paymentModeData.map((_, i) => {
                      const c = COLORS[i % COLORS.length];
                      return <Cell key={i} fill={isDark && c === '#0F172A' ? '#38BDF8' : c} />;
                    })}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                      color: isDark ? '#F1F5F9' : '#0F172A',
                      fontSize: 12,
                    }}
                    formatter={(val: unknown) => formatCurrency(Number(val))}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                {canSeeFinance ? 'No collections recorded yet.' : 'Restricted for your role.'}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 lg:col-span-2">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1">Laboratory Report Pipeline</h3>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-4">Distribution across verification workflow stages</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={labStatusData}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                    color: isDark ? '#F1F5F9' : '#0F172A',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill={isDark ? '#38BDF8' : '#0F172A'} radius={[4, 4, 0, 0]} barSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
        </>
      )}
      </>
      )}

      {effectiveTab === 'closings' && (
        canSeeFinance ? (
          <section className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white dark:bg-[#111827] border border-[#A7F3D0] dark:border-[#059669]/45 rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Total Cash Collected</div>
                <div className="text-2xl font-mono font-bold text-[#047857] dark:text-[#34D399] tabular-nums mt-1">
                  {formatCurrency(closingsSummary.totalCollected)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                  {combinedClosings.length} closing(s) in {closingPeriodBounds.label}
                </div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Hospital Counter Collected</div>
                <div className="text-2xl font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums mt-1">
                  {formatCurrency(closingsSummary.hospitalCollected)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">OP · Lab · Proc/Bed</div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Pharmacy Counter Collected</div>
                <div className="text-2xl font-mono font-semibold text-[#059669] dark:text-[#34D399] tabular-nums mt-1">
                  {formatCurrency(closingsSummary.pharmacyCollected)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Pharmacy POS &amp; Counter</div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Online / UPI Recorded</div>
                <div className="text-2xl font-mono font-semibold text-[#6D28D9] dark:text-[#C4B5FD] tabular-nums mt-1">
                  {formatCurrency(closingsSummary.totalDigital)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">At time of closing</div>
              </div>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Counter Closings History (Hospital &amp; Pharmacy)</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="inline-flex border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden">
                    {(['all', 'Hospital', 'Pharmacy'] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setClosingCounterFilter(c)}
                        className={`px-2.5 py-1.5 font-medium cursor-pointer ${
                          closingCounterFilter === c
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1]'
                        }`}
                      >
                        {c === 'all' ? 'All' : c}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden">
                    {([
                      ['today', 'Today'],
                      ['week', '7 Days'],
                      ['month', 'Month'],
                      ['all', 'All'],
                      ['custom', 'Range'],
                    ] as const).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setClosingDateMode(k)}
                        className={`px-2.5 py-1.5 font-medium cursor-pointer ${
                          closingDateMode === k
                            ? 'bg-[#0F172A] dark:bg-[#2DD4BF] text-white dark:text-[#0F172A]'
                            : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {closingDateMode === 'custom' && (
                    <div className="flex items-center gap-1">
                      <input type="date" value={closingFrom} onChange={(e) => setClosingFrom(e.target.value)} className={`${inputCls} py-1 text-xs w-auto`} />
                      <span className="text-[#94A3B8]">to</span>
                      <input type="date" value={closingTo} onChange={(e) => setClosingTo(e.target.value)} className={`${inputCls} py-1 text-xs w-auto`} />
                    </div>
                  )}
                </div>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                {combinedClosings.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No counter closings recorded for {closingPeriodBounds.label}.
                  </div>
                ) : (
                  combinedClosings.map((r) => (
                    <div key={r.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${r.counter === 'Pharmacy' ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]' : 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF]'}`}>
                              {r.counter}
                            </span>
                            <span className="font-mono text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{r.closingNo}</span>
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">{r.closedAtStr || r.date}</div>
                          <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1]">{r.closedBy} → {r.collectedBy}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-[#64748B]">Collected</div>
                          <div className="font-mono text-sm font-bold text-[#047857] dark:text-[#34D399]">{formatCurrency(r.collectedCash)}</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                        <span>Float: {formatCurrency(r.openingFloat)} · Rem: {formatCurrency(r.remainingFloat)}</span>
                        <span className="text-[#6D28D9] dark:text-[#C4B5FD]">UPI: {formatCurrency(r.digitalTotal)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Counter</th>
                      <th className="py-2.5 px-3 font-medium">Closing No</th>
                      <th className="py-2.5 px-3 font-medium">Date &amp; Time</th>
                      <th className="py-2.5 px-3 font-medium">Closed → Collected By</th>
                      <th className="py-2.5 px-3 font-medium text-right">Float</th>
                      <th className="py-2.5 px-3 font-medium text-right">Expected Cash</th>
                      <th className="py-2.5 px-3 font-medium text-right">Collected Cash</th>
                      <th className="py-2.5 px-3 font-medium text-right">Rem. Float</th>
                      <th className="py-2.5 px-5 font-medium text-right">Online / UPI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {combinedClosings.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                          No counter closings recorded for {closingPeriodBounds.label}.
                        </td>
                      </tr>
                    ) : (
                      combinedClosings.map((r) => (
                        <tr key={r.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                          <td className="py-2.5 px-5">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${r.counter === 'Pharmacy' ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]' : 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF]'}`}>
                              {r.counter}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">{r.closingNo}</td>
                          <td className="py-2.5 px-3 text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{r.closedAtStr || r.date}</td>
                          <td className="py-2.5 px-3 text-xs text-[#0F172A] dark:text-[#F1F5F9]">{r.closedBy} → {r.collectedBy}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">{formatCurrency(r.openingFloat)}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(r.expectedCash)}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums font-bold text-[#047857] dark:text-[#34D399]">{formatCurrency(r.collectedCash)}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">{formatCurrency(r.remainingFloat)}</td>
                          <td className="py-2.5 px-5 font-mono text-xs text-right tabular-nums text-[#6D28D9] dark:text-[#C4B5FD]">{formatCurrency(r.digitalTotal)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        ) : (
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-6 flex items-center gap-3 text-sm text-[#64748B] dark:text-[#94A3B8]">
            <Lock className="w-4 h-4 text-[#94A3B8]" />
            Counter closing history is restricted for your role. Contact Hospital Admin for access.
          </div>
        )
      )}

      {effectiveTab === 'patient_dues' && (
        canSeeFinance ? (
          <section className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white dark:bg-[#111827] border border-[#FECACA] dark:border-[#DC2626]/45 rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Total Patient Dues</div>
                <div className="text-2xl font-mono font-bold text-[#DC2626] dark:text-[#F87171] tabular-nums mt-1">
                  {formatCurrency(patientDuesSummary.total)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">{patientDuesSummary.count} unpaid bill(s)</div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Hospital Dues</div>
                <div className="text-2xl font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums mt-1">
                  {formatCurrency(patientDuesSummary.hospital)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">OP · IP · Lab · Proc/Bed</div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Pharmacy Dues</div>
                <div className="text-2xl font-mono font-semibold text-[#059669] dark:text-[#34D399] tabular-nums mt-1">
                  {formatCurrency(patientDuesSummary.pharmacy)}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Linked Pharmacy bills</div>
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
                <div className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium">Pending Bills Shown</div>
                <div className="text-2xl font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums mt-1">
                  {patientDueRows.length}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">Filtered results</div>
              </div>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Unified Patient Dues Collection</h3>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Collect partial or full payments for Hospital and Pharmacy credit bills</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={dueSearch}
                      onChange={(e) => setDueSearch(e.target.value)}
                      placeholder="Search patient or invoice..."
                      className={`${inputCls} pl-8 py-1.5 text-xs w-48`}
                    />
                  </div>
                  <div className="inline-flex border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden text-xs">
                    {([
                      ['all', 'All'],
                      ['hospital', 'Hospital'],
                      ['pharmacy', 'Pharmacy'],
                    ] as const).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setDueDeptFilter(k)}
                        className={`px-2.5 py-1.5 font-medium cursor-pointer ${
                          dueDeptFilter === k
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                {patientDueRows.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No pending patient dues found.
                  </div>
                ) : (
                  patientDueRows.map((row) => {
                    const canCollectRow =
                      canCollectDues &&
                      (row.kind === 'invoice' ? Boolean(onRecordPayment) : Boolean(onCollectSaleDue));
                    return (
                      <div key={row.id} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{row.patientName}</div>
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              {row.invoiceNo} · {row.isPharmacy ? 'Pharmacy' : row.category} · {row.date}
                              {row.phone ? ` · ${row.phone}` : ''}
                            </div>
                          </div>
                          <div className="font-mono text-sm font-bold text-[#DC2626] dark:text-[#F87171] shrink-0">
                            {formatCurrency(row.balanceDue)}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                            Total {formatCurrency(row.totalAmount)} · Paid {formatCurrency(row.paidAmount)}
                          </span>
                          {canCollectRow && (
                            <button
                              type="button"
                              onClick={() => handleOpenCollectDue(row)}
                              className="px-3 py-1 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold cursor-pointer"
                            >
                              Collect
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Date</th>
                      <th className="py-2.5 px-3 font-medium">Invoice</th>
                      <th className="py-2.5 px-3 font-medium">Patient &amp; Phone</th>
                      <th className="py-2.5 px-3 font-medium">Department</th>
                      <th className="py-2.5 px-3 font-medium text-right">Bill Total</th>
                      <th className="py-2.5 px-3 font-medium text-right">Paid</th>
                      <th className="py-2.5 px-3 font-medium text-right">Balance Due</th>
                      <th className="py-2.5 px-5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patientDueRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                          No pending patient dues found.
                        </td>
                      </tr>
                    ) : (
                      patientDueRows.map((row) => {
                        const canCollectRow =
                          canCollectDues &&
                          (row.kind === 'invoice' ? Boolean(onRecordPayment) : Boolean(onCollectSaleDue));
                        return (
                          <tr key={row.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                            <td className="py-2.5 px-5 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{row.date}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">{row.invoiceNo}</td>
                            <td className="py-2.5 px-3">
                              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{row.patientName}</div>
                              <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">{row.phone || '—'}</div>
                            </td>
                            <td className="py-2.5 px-3 text-xs">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${row.isPharmacy ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]' : 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF]'}`}>
                                {row.isPharmacy ? 'Pharmacy' : row.category}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums">{formatCurrency(row.totalAmount)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums text-[#059669] dark:text-[#34D399]">{formatCurrency(row.paidAmount)}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-right tabular-nums font-bold text-[#DC2626] dark:text-[#F87171]">{formatCurrency(row.balanceDue)}</td>
                            <td className="py-2.5 px-5 text-right whitespace-nowrap">
                              {canCollectRow ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenCollectDue(row)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  <Banknote className="w-3 h-3" />
                                  Collect
                                </button>
                              ) : (
                                <span className="text-[11px] text-[#94A3B8]">Pending</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        ) : (
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-6 flex items-center gap-3 text-sm text-[#64748B] dark:text-[#94A3B8]">
            <Lock className="w-4 h-4 text-[#94A3B8]" />
            Patient dues collection is restricted for your role. Contact Hospital Admin for access.
          </div>
        )
      )}

      {/* Select Distributor Modal (for Staff Day Close & Pharmacy Header Payment) */}
      <Modal
        open={distPickerOpen}
        onClose={() => setDistPickerOpen(false)}
        title="Record Distributor Payment"
        subtitle={isStaffDayCloseOnly ? 'Non-pharmacy distributors only (Pharmacy distributor payments are restricted)' : undefined}
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={distPickerSearch}
              onChange={(e) => setDistPickerSearch(e.target.value)}
              placeholder={isStaffDayCloseOnly ? 'Search lab / non-pharmacy distributor...' : 'Search pharmacy or lab distributor...'}
              className={`${inputCls} pl-8 py-1.5 text-xs w-full`}
              autoFocus
            />
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg">
            {(() => {
              const matched = [...pickerDistributors]
                .filter((d) => {
                  const q = distPickerSearch.trim().toLowerCase();
                  if (!q) return true;
                  return `${d.companyName} ${d.distributorType || ''} ${d.phone || ''}`.toLowerCase().includes(q);
                })
                .sort((a, b) => (b.currentBalance || 0) - (a.currentBalance || 0) || a.companyName.localeCompare(b.companyName));
              if (matched.length === 0) {
                return (
                  <div className="px-3.5 py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {isStaffDayCloseOnly
                      ? 'No non-pharmacy distributors match your search.'
                      : 'No distributors match your search.'}
                  </div>
                );
              }
              return matched.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setDistPickerOpen(false);
                    setPayingDist(d);
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{d.companyName}</div>
                    <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {d.distributorType || 'Pharmacy'}{d.phone ? ` · ${d.phone}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`font-mono text-xs font-semibold ${(d.currentBalance || 0) > 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#059669] dark:text-[#34D399]'}`}>
                      {(d.currentBalance || 0) > 0 ? `Due ${formatCurrency(d.currentBalance || 0)}` : 'Cleared'}
                    </div>
                    <div className="text-[10px] text-[#0F766E] dark:text-[#2DD4BF] font-medium">Pay →</div>
                  </div>
                </button>
              ));
            })()}
          </div>
        </div>
      </Modal>

      {/* Direct Distributor Payment Modal inside Reports & Analytics */}
      {payingDist && onAddDistributorPayment && (
        <DistributorPaymentModal
          distributor={payingDist}
          purchases={pharmacyPurchases}
          expenses={expenses}
          onClose={() => setPayingDist(null)}
          onSubmit={async (payload) => {
            await onAddDistributorPayment(payload);
            setPayingDist(null);
          }}
        />
      )}

      {/* Unified Patient Due Collection Modal */}
      <Modal
        open={Boolean(collectTarget)}
        onClose={() => !collectingSaving && setCollectTarget(null)}
        title={collectTarget ? `Collect Due · ${collectTarget.invoiceNo}` : 'Collect Due'}
        maxWidth="max-w-lg"
      >
        {collectTarget && (() => {
          const resolvedDue = resolveDueCollection(collectTarget.balanceDue, collectState);
          return (
            <form onSubmit={handleConfirmCollectDue} className="space-y-4">
              <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Patient</span>
                  <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{collectTarget.patientName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Department</span>
                  <span className="text-[#0F172A] dark:text-[#F1F5F9]">{collectTarget.category}</span>
                </div>
                <div className="flex justify-between font-mono">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Balance Due</span>
                  <span className="font-bold text-[#DC2626] dark:text-[#F87171]">{formatCurrency(collectTarget.balanceDue)}</span>
                </div>
              </div>
              <DueCollectionFields
                totalDue={collectTarget.balanceDue}
                state={collectState}
                onChange={setCollectState}
              />
              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <button
                  type="button"
                  disabled={collectingSaving}
                  onClick={() => setCollectTarget(null)}
                  className={btnSecondaryCls}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={collectingSaving || resolvedDue.collected <= 0 || resolvedDue.isOver}
                  className={btnPrimaryCls}
                >
                  {collectingSaving ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Direct Hospital Counter Closing Modal inside Day Close */}
      <Modal
        open={hospCloseOpen}
        onClose={() => { if (!hospClosing) setHospCloseOpen(false); }}
        title="Close Hospital Counter & Count Cash"
        subtitle={
          lastHospClose
            ? `Open shift since ${lastHospClose.closingNo} (${lastHospClose.closedAtStr || lastHospClose.date})`
            : 'Verify OP, IP, Lab & Hospital Expense shift balances and count physical cash'
        }
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2 px-3 font-medium">Head</th>
                  <th className="py-2 px-3 font-medium text-right">Cash</th>
                  <th className="py-2 px-3 font-medium text-right">Online / Bank</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B] font-mono tabular-nums">
                <tr>
                  <td className="py-1.5 px-3 font-sans text-[#475569] dark:text-[#CBD5E1]">Opening Float</td>
                  <td className="py-1.5 px-3 text-right">{formatCurrency(hospShiftForClose.openingFloat)}</td>
                  <td className="py-1.5 px-3 text-right text-[#94A3B8]">—</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-sans text-[#0F766E] dark:text-[#2DD4BF] font-medium">OP Collection</td>
                  <td className="py-1.5 px-3 text-right">{formatCurrency(hospShiftForClose.opCashIn)}</td>
                  <td className="py-1.5 px-3 text-right">{formatCurrency(hospShiftForClose.opDigitalIn)}</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-sans text-[#0F766E] dark:text-[#2DD4BF] font-medium">Lab Collection</td>
                  <td className="py-1.5 px-3 text-right">{formatCurrency(hospShiftForClose.labCashIn)}</td>
                  <td className="py-1.5 px-3 text-right">{formatCurrency(hospShiftForClose.labDigitalIn)}</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-sans text-[#0F766E] dark:text-[#2DD4BF] font-medium">IP / Proc Collection</td>
                  <td className="py-1.5 px-3 text-right">{formatCurrency(hospShiftForClose.procBedCashIn)}</td>
                  <td className="py-1.5 px-3 text-right">{formatCurrency(hospShiftForClose.procBedDigitalIn)}</td>
                </tr>
                {(hospShiftForClose.changeInCashIn > 0 || hospShiftForClose.changeInDigitalIn > 0) && (
                  <tr>
                    <td className="py-1.5 px-3 font-sans text-[#047857] dark:text-[#34D399]">Change In Added</td>
                    <td className="py-1.5 px-3 text-right">+{formatCurrency(hospShiftForClose.changeInCashIn)}</td>
                    <td className="py-1.5 px-3 text-right">+{formatCurrency(hospShiftForClose.changeInDigitalIn)}</td>
                  </tr>
                )}
                <tr>
                  <td className="py-1.5 px-3 font-sans text-[#DC2626] dark:text-[#F87171]">Hospital Expenses Out</td>
                  <td className="py-1.5 px-3 text-right text-[#DC2626] dark:text-[#F87171]">-{formatCurrency(hospShiftForClose.expensesCashOut)}</td>
                  <td className="py-1.5 px-3 text-right text-[#DC2626] dark:text-[#F87171]">-{formatCurrency(hospShiftForClose.expensesDigitalOut)}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-[#ECFDF5] dark:bg-[#059669]/15 border-t border-[#A7F3D0] dark:border-[#059669]/50 font-mono font-semibold">
                  <td className="py-2 px-3 font-sans text-[#047857] dark:text-[#34D399]">Expected Counter Balance</td>
                  <td className="py-2 px-3 text-right text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(hospShiftForClose.expectedCash)}</td>
                  <td className="py-2 px-3 text-right text-[#4338CA] dark:text-[#A5B4FC]">{formatCurrency(hospShiftForClose.digitalTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <CashDenominationCounter
            expectedCash={hospShiftForClose.expectedCash}
            onApplyCountedCash={(countedTotal, summaryText) => {
              setHospDenomSummary(summaryText);
              setHospCloseForm((prev) => ({
                ...prev,
                collectedCash: String(Math.max(0, countedTotal)),
              }));
            }}
            onChange={(_total, summaryText, hasCounts) => {
              setHospDenomSummary(hasCounts ? summaryText : '');
            }}
          />

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Closed By (Counter Staff)">
              <input
                value={hospCloseForm.closedBy}
                maxLength={120}
                onChange={(e) => setHospCloseForm((prev) => ({ ...prev, closedBy: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Cash Collected By">
              <input
                value={hospCloseForm.collectedBy}
                maxLength={120}
                onChange={(e) => setHospCloseForm((prev) => ({ ...prev, collectedBy: e.target.value }))}
                placeholder="Manager / Doctor / Owner name"
                className={inputCls}
              />
            </Field>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/45 space-y-2.5">
            <Field label="Cash Collected (Handover Amount ₹)">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={hospCloseForm.collectedCash}
                  onChange={(e) => setHospCloseForm((prev) => ({ ...prev, collectedCash: e.target.value }))}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() =>
                    setHospCloseForm((prev) => ({
                      ...prev,
                      collectedCash: String(Math.max(0, hospShiftForClose.expectedCash)),
                    }))
                  }
                  className="px-2.5 py-2 text-xs font-medium rounded-lg border border-[#99F6E4] dark:border-[#0F766E]/45 bg-white dark:bg-[#111827] text-[#0F766E] dark:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                >
                  Collect Full
                </button>
              </div>
            </Field>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-[#99F6E4] dark:border-[#0F766E]/45">
              <span className="text-[#0F766E] dark:text-[#2DD4BF] font-medium">Remaining Float Left In Counter:</span>
              <span className={`font-mono font-semibold ${hospRemainingFloat < 0 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                {formatCurrency(hospRemainingFloat)}
              </span>
            </div>
          </div>

          <Field label="Remarks (Optional)">
            <input
              value={hospCloseForm.remarks}
              maxLength={250}
              onChange={(e) => setHospCloseForm((prev) => ({ ...prev, remarks: e.target.value }))}
              placeholder="Shift handover note..."
              className={inputCls}
            />
          </Field>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" disabled={hospClosing} onClick={() => setHospCloseOpen(false)} className={btnGhostCls}>
              Cancel
            </button>
            <button type="button" disabled={hospClosing} onClick={() => handleConfirmHospitalClose('save')} className={btnPrimaryCls}>
              <Lock className="w-3.5 h-3.5" />
              {hospClosing ? 'Closing...' : 'Save & Close Counter'}
            </button>
            <button type="button" disabled={hospClosing} onClick={() => handleConfirmHospitalClose('print')} className={btnSecondaryCls}>
              <Printer className="w-3.5 h-3.5" />
              Close &amp; Print
            </button>
            <button type="button" disabled={hospClosing} onClick={() => handleConfirmHospitalClose('whatsapp')} className={btnSecondaryCls}>
              <Send className="w-3.5 h-3.5" />
              Close &amp; WhatsApp
            </button>
          </div>
        </div>
      </Modal>

      {/* Direct Pharmacy Counter Closing Modal inside Day Close */}
      <Modal
        open={phmCloseOpen}
        onClose={() => { if (!phmClosing) setPhmCloseOpen(false); }}
        title="Close Pharmacy Counter & Count Cash"
        subtitle={
          lastPhmClose
            ? `Open shift since ${lastPhmClose.closingNo} (${lastPhmClose.closedAtStr || lastPhmClose.date})`
            : 'Verify Pharmacy shift cash, PhonePe, expenses, and count physical denominations'
        }
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-3 text-xs">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Opening Float</div>
              <div className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">{formatCurrency(phmShiftForClose.openingFloat)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Cash Sales &amp; Due In</div>
              <div className="font-mono font-semibold text-[#047857] dark:text-[#34D399] mt-0.5">{formatCurrency(phmShiftForClose.cashSalesIn)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">PhonePe Net (Shift)</div>
              <div className="font-mono font-semibold text-[#6D28D9] dark:text-[#C4B5FD] mt-0.5">{formatCurrency(phmShiftForClose.phonePeTotal)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Expenses Out (Cash)</div>
              <div className="font-mono font-semibold text-[#B91C1C] dark:text-[#F87171] mt-0.5">-{formatCurrency(phmShiftForClose.expOutCash)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Change In (Cash)</div>
              <div className="font-mono font-semibold text-[#047857] dark:text-[#34D399] mt-0.5">+{formatCurrency(phmShiftForClose.changeInCash)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Dist Cash Paid</div>
              <div className="font-mono font-semibold text-[#B45309] dark:text-[#FBBF24] mt-0.5">-{formatCurrency(phmShiftForClose.distCashOut)}</div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Closed By (Counter Staff)">
              <input
                value={phmCloseForm.closedBy}
                maxLength={120}
                onChange={(e) => setPhmCloseForm((prev) => ({ ...prev, closedBy: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Cash Collected By">
              <input
                value={phmCloseForm.collectedBy}
                maxLength={120}
                onChange={(e) => setPhmCloseForm((prev) => ({ ...prev, collectedBy: e.target.value }))}
                placeholder="Manager / Doctor / Owner name"
                className={inputCls}
              />
            </Field>
            <Field label="Additional Old Due Cash In (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={phmCloseForm.oldDueCashIn}
                onChange={(e) => setPhmCloseForm((prev) => ({ ...prev, oldDueCashIn: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Additional Expenses Out (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={phmCloseForm.expensesOut}
                onChange={(e) => setPhmCloseForm((prev) => ({ ...prev, expensesOut: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>

          <CashDenominationCounter
            expectedCash={phmExpectedCash}
            onApplyCountedCash={(countedTotal, summaryText) => {
              setPhmDenomSummary(summaryText);
              setPhmCloseForm((prev) => ({
                ...prev,
                collectedCash: String(Math.max(0, countedTotal)),
              }));
            }}
            onChange={(_total, summaryText, hasCounts) => {
              setPhmDenomSummary(hasCounts ? summaryText : '');
            }}
          />

          <div className="p-3.5 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#047857] dark:text-[#34D399]">Expected Cash In Counter:</span>
              <span className="text-base font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(phmExpectedCash)}</span>
            </div>
            <Field label="Cash Collected (Handover Amount ₹)">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={phmCloseForm.collectedCash}
                  onChange={(e) => setPhmCloseForm((prev) => ({ ...prev, collectedCash: e.target.value }))}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setPhmCloseForm((prev) => ({ ...prev, collectedCash: String(Math.max(0, phmExpectedCash)) }))}
                  className="px-2.5 py-2 text-xs font-medium rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-white dark:bg-[#111827] text-[#047857] dark:text-[#34D399] whitespace-nowrap cursor-pointer"
                >
                  Collect Full
                </button>
              </div>
            </Field>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-[#A7F3D0] dark:border-[#059669]/50">
              <span className="text-[#047857] dark:text-[#34D399] font-medium">Remaining Float Left In Counter:</span>
              <span className={`font-mono font-semibold ${phmRemainingFloat < 0 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                {formatCurrency(phmRemainingFloat)}
              </span>
            </div>
          </div>

          <Field label="Remarks (Optional)">
            <input
              value={phmCloseForm.remarks}
              maxLength={250}
              onChange={(e) => setPhmCloseForm((prev) => ({ ...prev, remarks: e.target.value }))}
              placeholder="Shift handover note..."
              className={inputCls}
            />
          </Field>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" disabled={phmClosing} onClick={() => setPhmCloseOpen(false)} className={btnGhostCls}>
              Cancel
            </button>
            <button type="button" disabled={phmClosing} onClick={() => handleConfirmPharmacyClose('save')} className={btnPrimaryCls}>
              <Lock className="w-3.5 h-3.5" />
              {phmClosing ? 'Closing...' : 'Save & Close Counter'}
            </button>
            <button type="button" disabled={phmClosing} onClick={() => handleConfirmPharmacyClose('print')} className={btnSecondaryCls}>
              <Printer className="w-3.5 h-3.5" />
              Close &amp; Print
            </button>
            <button type="button" disabled={phmClosing} onClick={() => handleConfirmPharmacyClose('whatsapp')} className={btnSecondaryCls}>
              <Send className="w-3.5 h-3.5" />
              Close &amp; WhatsApp
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function DepartmentTile({ head }: { head: HeadStats }) {
  const isOutflow =
    head.key === 'expenses' ||
    head.key === 'hospital_expenses' ||
    head.key === 'pharmacy_expenses' ||
    head.key === 'distributor_payments';
  const isChangeIn = head.key === 'change_in';
  const isNonRevenue = isOutflow || isChangeIn;
  const Icon =
    head.key === 'op'
      ? Stethoscope
      : head.key === 'ip'
        ? BedDouble
        : head.key === 'lab'
          ? FlaskConical
          : head.key === 'pharmacy'
            ? Pill
            : head.key === 'distributor_payments'
              ? Truck
              : head.key === 'change_in'
                ? ArrowDownToLine
                : Wallet;

  return (
    <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 flex flex-col">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{head.title}</div>
          <div className="text-[11px] text-[#94A3B8] truncate">
            {head.count} {isOutflow ? 'voucher(s)' : isChangeIn ? 'entry(s)' : 'bill(s)'}
          </div>
        </div>
        <div
          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            isOutflow
              ? 'bg-red-50 dark:bg-[#DC2626]/15 text-[#DC2626] dark:text-[#F87171]'
              : isChangeIn
                ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]'
                : 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF]'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
        </div>
      </div>

      <div className="mb-3">
        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
          {head.key === 'distributor_payments'
            ? 'Total Paid'
            : isOutflow
              ? 'Total Expenses'
              : isChangeIn
                ? 'Change / Cash In'
                : 'Total Sale'}
        </div>
        <div
          className={`text-xl font-mono font-semibold tabular-nums tracking-tight ${
            isOutflow
              ? 'text-[#DC2626] dark:text-[#F87171]'
              : isChangeIn
                ? 'text-[#047857] dark:text-[#34D399]'
                : 'text-[#0F172A] dark:text-[#F1F5F9]'
          }`}
        >
          {formatCurrency(head.totalSale)}
        </div>
      </div>

      <div className="border-t border-[#F1F5F9] dark:border-[#1E293B] pt-2.5 space-y-1.5 text-xs flex-1">
        <TileRow label="Cash" value={formatCurrency(head.cash)} />
        <TileRow label="PhonePe" value={formatCurrency(head.upi)} />
        <TileRow label="DMK Account" value={formatCurrency(head.cardBank)} muted={head.cardBank === 0} />
        <TileRow
          label="Due"
          value={isNonRevenue ? '—' : formatCurrency(head.due)}
          tone={!isNonRevenue && head.due > 0 ? 'warn' : 'muted'}
        />
        <TileRow
          label="Refund / Returns"
          value={isNonRevenue ? '—' : formatCurrency(head.refund)}
          tone={!isNonRevenue && head.refund > 0 ? 'danger' : 'muted'}
        />
        <TileRow
          label="Due Received"
          value={isNonRevenue ? '—' : formatCurrency(head.dueReceived)}
          tone={!isNonRevenue && head.dueReceived > 0 ? 'accent' : 'muted'}
        />
      </div>
    </div>
  );
}

function TileRow({
  label,
  value,
  tone = 'default',
  muted,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'muted' | 'warn' | 'danger' | 'accent';
  muted?: boolean;
}) {
  const color =
    muted || tone === 'muted'
      ? 'text-[#64748B] dark:text-[#94A3B8]'
      : tone === 'warn'
        ? 'text-[#D97706] dark:text-[#FBBF24] font-medium'
        : tone === 'danger'
          ? 'text-[#DC2626] dark:text-[#F87171] font-medium'
          : tone === 'accent'
            ? 'text-[#0F766E] dark:text-[#2DD4BF] font-medium'
            : 'text-[#0F172A] dark:text-[#F1F5F9]';
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[#64748B] dark:text-[#94A3B8] truncate">{label}</span>
      <span className={`font-mono tabular-nums shrink-0 ${color}`}>{value}</span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
      <div className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-2">{label}</div>
      <div className="text-lg font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">{value}</div>
    </div>
  );
}
