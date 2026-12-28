import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
} from 'recharts';
import {
  SlidersHorizontal,
  ArrowUpRight,
  Database,
  AlertTriangle,
  Users,
  Calendar,
  BedDouble,
  IndianRupee,
  Pill,
  FlaskConical,
  Wallet,
  Truck,
  Banknote,
  Search,
  Clock,
  ShoppingCart,
  Stethoscope,
  ClipboardList,
  FileText,
  Plus,
  Cloud,
} from 'lucide-react';
import {
  Admission,
  AppNotification,
  Appointment,
  DashboardWidgetId,
  Distributor,
  Doctor,
  Expense,
  HmsModule,
  Invoice,
  LabOrder,
  Medicine,
  Patient,
  PharmacyCounterClosing,
  PharmacyPurchase,
  PharmacySale,
  StaffMember,
  isAdminExpense,
  isPharmacyOrDistributorExpense,
} from '../../lib/types';
import { DistributorPaymentModal, DistributorPaymentPayload } from './DistributorCardPanel';
import { todayStr } from '../../lib/firebase';
import {
  Modal,
  StatusText,
  SectionHeader,
  btnPrimaryCls,
  btnSecondaryCls,
  formatCurrency,
  inputCls,
} from '../ui/Primitives';
import { useTheme } from '../../lib/theme';

interface Props {
  patients: Patient[];
  doctors: Doctor[];
  staffList: StaffMember[];
  appointments: Appointment[];
  admissions: Admission[];
  invoices: Invoice[];
  pharmacySales: PharmacySale[];
  pharmacyPurchases: PharmacyPurchase[];
  medicines: Medicine[];
  distributors: Distributor[];
  labOrders: LabOrder[];
  expenses?: Expense[];
  pharmacyCounterClosings?: PharmacyCounterClosing[];
  notifications: AppNotification[];
  widgets: Record<DashboardWidgetId, boolean>;
  onToggleWidget: (id: DashboardWidgetId) => void;
  onNavigate: (module: string) => void;
  onOpenPatient: (id: string) => void;
  onAddDistributorPayment?: (payload: DistributorPaymentPayload) => Promise<void>;
  showSeedCta: boolean;
  seeding: boolean;
  seedStatus: string;
  onSeedData: () => void;
  canSeeFinance: boolean;
  isAdmin?: boolean;
  accessMode?: 'admin' | 'pharmacy' | 'staff';
  onSaveToDrive?: () => void;
  savingDriveBackup?: boolean;
}

function dashToMillis(val: unknown): number {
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

function dashGetTimeMs(rec: unknown, prefer: 'saleTimeMs' | 'createdAt' | 'updatedAt' = 'createdAt'): number {
  if (!rec || typeof rec !== 'object') return 0;
  const r = rec as Record<string, unknown>;
  if (prefer === 'saleTimeMs') {
    const st = dashToMillis(r.saleTimeMs);
    if (st > 0) return st;
  }
  if (prefer === 'updatedAt') {
    const ut = dashToMillis(r.updatedAt);
    if (ut > 0) return ut;
  }
  const ct = dashToMillis(r.createdAt);
  if (ct > 0) return ct;
  return dashToMillis(r.updatedAt);
}

function dashIsSinceClose(txTimeMs: number, txDateStr: string | undefined, cutoffMs: number, cutoffDateStr: string): boolean {
  if (cutoffMs <= 0) return true;
  if (txTimeMs > 0) return txTimeMs > cutoffMs;
  if (!txDateStr) return false;
  if (!cutoffDateStr) return true;
  return txDateStr > cutoffDateStr;
}

function dashAddBucket(target: { cash: number; upi: number; cardBank: number }, mode: string | undefined, amount: number) {
  if (!amount) return;
  const m = (mode || 'Cash').toLowerCase();
  if (m === 'credit' || m === 'due') return;
  if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) target.upi += amount;
  else if (m === 'card' || m === 'bank transfer' || m === 'bank' || m === 'neft' || m === 'rtgs') target.cardBank += amount;
  else target.cash += amount;
}

const WIDGET_LABELS: { id: DashboardWidgetId; label: string }[] = [
  { id: 'kpis', label: 'Key Hospital Metrics' },
  { id: 'revenue_chart', label: 'Revenue & Volume Charts' },
  { id: 'pharmacy_summary', label: 'Pharmacy Summary' },
  { id: 'lab_summary', label: 'Laboratory Summary' },
  { id: 'alerts', label: 'Operational Alerts' },
  { id: 'recent_patients', label: 'Recent Registrations' },
  { id: 'recent_transactions', label: 'Recent Transactions' },
];

export function DashboardView({
  patients,
  doctors,
  staffList,
  appointments,
  admissions,
  invoices,
  pharmacySales,
  pharmacyPurchases,
  medicines,
  distributors,
  labOrders,
  expenses = [],
  pharmacyCounterClosings = [],
  notifications,
  widgets,
  onToggleWidget,
  onNavigate,
  onOpenPatient,
  onAddDistributorPayment,
  showSeedCta,
  seeding,
  seedStatus,
  onSeedData,
  canSeeFinance,
  isAdmin = true,
  accessMode,
  onSaveToDrive,
  savingDriveBackup = false,
}: Props) {
  const { isDark } = useTheme();
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [distPickerOpen, setDistPickerOpen] = useState(false);
  const [distPickerSearch, setDistPickerSearch] = useState('');
  const [payingDist, setPayingDist] = useState<Distributor | null>(null);
  const resolvedMode: 'admin' | 'pharmacy' | 'staff' = accessMode ?? (isAdmin ? 'admin' : 'staff');
  const today = todayStr();
  const staffAllowedModules = useMemo(
    () =>
      resolvedMode === 'pharmacy'
        ? new Set(['dashboard', 'pharmacy', 'distributors', 'reports'])
        : new Set([
            'dashboard',
            'patients',
            'appointments',
            'doctors',
            'opd',
            'ipd',
            'prescriptions',
            'laboratory',
            'reports',
          ]),
    [resolvedMode]
  );
  const staffFilteredNotifications = useMemo(
    () =>
      resolvedMode === 'admin'
        ? notifications
        : notifications.filter((n) => !n.targetModule || staffAllowedModules.has(n.targetModule)),
    [resolvedMode, notifications, staffAllowedModules]
  );

  const metrics = useMemo(() => {
    const todayApts = appointments.filter((a) => a.date === today);
    const todayOpd = todayApts.filter((a) => a.visitType !== 'Online');
    const currentIpd = admissions.filter((a) => a.status === 'Admitted');

    const todayInvRev = invoices
      .filter((i) => i.date === today && i.paymentStatus !== 'Cancelled')
      .reduce((s, i) => s + (i.paidAmount || 0), 0);
    const pendingPayments = invoices
      .filter((i) => i.paymentStatus !== 'Cancelled' && i.paymentStatus !== 'Refunded')
      .reduce((s, i) => s + Math.max(0, i.balanceDue || 0), 0);

    const phmSalesTotal = pharmacySales
      .filter((s) => s.status === 'Completed')
      .reduce((s, x) => s + (x.totalAmount || 0), 0);
    let todayPhmCash = 0;
    let todayPhmPhonePe = 0;
    let todayPhmDues = 0;
    for (const s of pharmacySales) {
      if (s.status !== 'Completed') continue;
      let saleCash = 0;
      let saleUpi = 0;
      let saleDue = 0;
      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) {
          const amt = Number(sp.amount) || 0;
          if (amt <= 0) continue;
          const m = (sp.mode || '').toLowerCase();
          if (m === 'credit' || m === 'due') saleDue += amt;
          else if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) saleUpi += amt;
          else if (m === 'cash' || (!m.includes('card') && !m.includes('bank'))) saleCash += amt;
        }
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        saleDue = Math.max(0, s.totalAmount - paid);
        if (paid > 0) {
          const m = (s.paymentMode || 'Cash').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) saleUpi += paid;
          else if (m !== 'credit' && !m.includes('card') && !m.includes('bank')) saleCash += paid;
        }
      }
      const linkedInv = invoices.find(
        (inv) =>
          inv.category === 'Pharmacy Charges' &&
          inv.paymentStatus !== 'Cancelled' &&
          inv.paymentStatus !== 'Refunded' &&
          (inv.notes || '').includes(s.invoiceNo)
      );
      const currentDue = linkedInv ? Math.max(0, linkedInv.balanceDue || 0) : saleDue;
      if (s.saleDate === today) {
        todayPhmCash += saleCash;
        todayPhmPhonePe += saleUpi;
        todayPhmDues += currentDue;
      }
    }
    const phmPurchasesTotal = pharmacyPurchases
      .filter((p) => p.status !== 'Returned')
      .reduce((s, x) => s + (x.totalAmount || 0), 0);
    const phmProfit = pharmacySales
      .filter((s) => s.status === 'Completed')
      .reduce((sum, sale) => {
        const cogs = (sale.items || []).reduce((cs, it) => {
          const med = medicines.find((m) => m.id === it.medicineId || m.name === it.name);
          return cs + (med?.purchasePrice ?? it.unitPrice * 0.65) * it.qty;
        }, 0);
        return sum + ((sale.subtotal ?? sale.totalAmount) - (sale.discount ?? 0) - cogs);
      }, 0);

    const lowStock = medicines.filter((m) => m.stockQty <= m.minStock);
    const now = new Date();
    const expired = medicines.filter((m) => new Date(m.expiryDate) < now);
    const nearExpiry = medicines.filter((m) => {
      const diff = (new Date(m.expiryDate).getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
      return diff >= 0 && diff <= 30;
    });

    const supplierPending = pharmacyPurchases
      .filter((p) => p.paymentStatus !== 'Paid')
      .reduce((s, p) => s + Math.max(0, p.totalAmount - (p.paidAmount || 0)), 0);
    const distOutstanding = distributors.reduce((s, d) => s + (d.currentBalance || 0), 0);

    const pendingLab = labOrders.filter(
      (l) => !['Released', 'Approved', 'Cancelled'].includes(l.reportStatus)
    );
    const completedLab = labOrders.filter((l) =>
      ['Verified', 'Approved', 'Released'].includes(l.reportStatus)
    );

    return {
      totalPatients: patients.filter((p) => p.status !== 'Merged').length,
      todayApts: todayApts.length,
      totalDoctors: doctors.length,
      totalStaff: staffList.length,
      todayOpd: todayOpd.length,
      currentIpd: currentIpd.length,
      todayInvRev,
      pendingPayments,
      phmSalesTotal,
      todayPhmCash,
      todayPhmPhonePe,
      todayPhmDues,
      phmPurchasesTotal,
      phmProfit,
      totalLab: labOrders.length,
      pendingLab: pendingLab.length,
      completedLab: completedLab.length,
      lowStock,
      expired,
      nearExpiry,
      supplierPending,
      distOutstanding,
    };
  }, [
    patients,
    doctors,
    staffList,
    appointments,
    admissions,
    invoices,
    pharmacySales,
    pharmacyPurchases,
    medicines,
    distributors,
    labOrders,
    today,
  ]);

  const revenueChartData = useMemo(() => {
    const byCat: Record<string, number> = {};
    invoices.forEach((inv) => {
      if (inv.paymentStatus === 'Cancelled') return;
      byCat[inv.category] = (byCat[inv.category] || 0) + (inv.totalAmount || 0);
    });
    if (metrics.phmSalesTotal > 0) {
      byCat['Pharmacy POS'] = (byCat['Pharmacy POS'] || 0) + metrics.phmSalesTotal;
    }
    return Object.entries(byCat).map(([name, value]) => ({
      name: name.replace('Charges', '').replace('Fees', '').trim(),
      value: Math.round(value),
    }));
  }, [invoices, metrics.phmSalesTotal]);

  const aptStatusData = useMemo(() => {
    const counts: Record<string, number> = {};
    appointments.forEach((a) => {
      counts[a.status] = (counts[a.status] || 0) + 1;
    });
    return Object.entries(counts).map(([status, count]) => ({ status, count }));
  }, [appointments]);

  const recentPatients = useMemo(() => patients.slice(0, 6), [patients]);
  const recentTx = useMemo(() => {
    const invRows = invoices.map((i) => ({
      id: i.id,
      ref: i.invoiceNo,
      patient: i.patientName,
      category: i.category,
      amount: i.totalAmount,
      status: i.paymentStatus,
      date: i.date,
    }));
    const saleRows = pharmacySales.map((s) => ({
      id: s.id,
      ref: s.invoiceNo,
      patient: s.patientName,
      category: 'Pharmacy POS',
      amount: s.totalAmount,
      status: s.paymentStatus,
      date: s.saleDate,
    }));
    return [...invRows, ...saleRows].slice(0, 7);
  }, [invoices, pharmacySales]);

  const latestPhmClosing = useMemo(
    () => [...pharmacyCounterClosings].sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0))[0] || null,
    [pharmacyCounterClosings]
  );

  const pharmacyOpenShift = useMemo(() => {
    const cutoffMs = latestPhmClosing?.closedAtMs || 0;
    const cutoffDate = latestPhmClosing?.date || '';
    let cashIn = 0;
    let upiIn = 0;
    let expOutCash = 0;
    let expOutUpi = 0;
    let distCash = 0;
    let distUpi = 0;
    let changeInCash = 0;
    let changeInUpi = 0;
    let billCount = 0;
    const activeDates = new Set<string>();

    for (const s of pharmacySales) {
      if (s.status === 'Cancelled') continue;
      const ms = dashGetTimeMs(s, 'saleTimeMs');
      if (!dashIsSinceClose(ms, s.saleDate, cutoffMs, cutoffDate)) continue;
      if (s.saleDate) activeDates.add(s.saleDate);
      if (s.status === 'Returned' || s.paymentStatus === 'Refunded') {
        const refAmt = s.paidAmount ?? s.totalAmount;
        if (s.splitPayments && s.splitPayments.length > 0) {
          for (const sp of s.splitPayments) {
            if (sp.mode === 'Credit') continue;
            const b = { cash: 0, upi: 0, cardBank: 0 };
            dashAddBucket(b, sp.mode, sp.amount);
            cashIn -= b.cash;
            upiIn -= b.upi + b.cardBank;
          }
        } else {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          dashAddBucket(b, s.paymentMode, refAmt);
          cashIn -= b.cash;
          upiIn -= b.upi + b.cardBank;
        }
        continue;
      }
      billCount += 1;
      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) {
          if (sp.mode === 'Credit') continue;
          const b = { cash: 0, upi: 0, cardBank: 0 };
          dashAddBucket(b, sp.mode, sp.amount || 0);
          cashIn += b.cash;
          upiIn += b.upi + b.cardBank;
        }
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        if (paid > 0) {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          dashAddBucket(b, s.paymentMode, paid);
          cashIn += b.cash;
          upiIn += b.upi + b.cardBank;
        }
      }
    }

    for (const inv of invoices) {
      if (inv.category !== 'Pharmacy Charges' || inv.paymentStatus === 'Cancelled') continue;
      const isLinked = (inv.notes || '').startsWith('Linked from Pharmacy Bill');
      const createdMs = dashGetTimeMs(inv, 'createdAt');
      const updatedMs = dashGetTimeMs(inv, 'updatedAt');
      if (!isLinked && inv.paymentStatus !== 'Refunded' && dashIsSinceClose(createdMs, inv.date, cutoffMs, cutoffDate)) {
        if (inv.date) activeDates.add(inv.date);
        billCount += 1;
        if (inv.paymentHistory && inv.paymentHistory.length > 0) {
          for (const entry of inv.paymentHistory) {
            if (entry.type === 'Initial' && dashIsSinceClose(entry.timestampMs || createdMs, entry.date, cutoffMs, cutoffDate)) {
              const b = { cash: 0, upi: 0, cardBank: 0 };
              dashAddBucket(b, entry.mode, entry.amount);
              cashIn += b.cash;
              upiIn += b.upi + b.cardBank;
            }
          }
        } else {
          const b = { cash: 0, upi: 0, cardBank: 0 };
          dashAddBucket(b, inv.paymentMode, inv.paidAmount || 0);
          cashIn += b.cash;
          upiIn += b.upi + b.cardBank;
        }
      }
      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (entry.type === 'Initial') continue;
          const entryMs = entry.timestampMs || (updatedMs > createdMs ? updatedMs : createdMs);
          if (!dashIsSinceClose(entryMs, entry.date, cutoffMs, cutoffDate)) continue;
          if (entry.date) activeDates.add(entry.date);
          const b = { cash: 0, upi: 0, cardBank: 0 };
          dashAddBucket(b, entry.mode, entry.amount);
          if (entry.type === 'Due Received') {
            cashIn += b.cash;
            upiIn += b.upi + b.cardBank;
          } else if (entry.type === 'Refund') {
            cashIn -= b.cash;
            upiIn -= b.upi + b.cardBank;
          }
        }
      }
    }

    for (const exp of expenses) {
      if (isAdminExpense(exp) || !isPharmacyOrDistributorExpense(exp)) continue;
      const ms = dashGetTimeMs(exp, 'createdAt');
      if (!dashIsSinceClose(ms, exp.date, cutoffMs, cutoffDate)) continue;
      if (exp.date) activeDates.add(exp.date);
      const amt = Number(exp.amount) || 0;
      const b = { cash: 0, upi: 0, cardBank: 0 };
      dashAddBucket(b, exp.paymentMode, amt);
      const isChangeIn =
        exp.entryType === 'change_in' ||
        (exp.category || '').toLowerCase().includes('change in');
      if (isChangeIn) {
        changeInCash += b.cash;
        changeInUpi += b.upi + b.cardBank;
      } else {
        const isPhmExpOut =
          exp.entryType === 'expense_out' ||
          (exp.category || '').toLowerCase() === 'pharmacy expenses out';
        if (isPhmExpOut) {
          expOutCash += b.cash;
          expOutUpi += b.upi + b.cardBank;
        } else {
          distCash += b.cash;
          distUpi += b.upi + b.cardBank;
        }
      }
    }

    return {
      cashInCounter: Number((cashIn + changeInCash - expOutCash - distCash).toFixed(2)),
      phonePeNet: Number((upiIn + changeInUpi - expOutUpi - distUpi).toFixed(2)),
      expOutTotal: Number((expOutCash + expOutUpi).toFixed(2)),
      distPaidTotal: Number((distCash + distUpi).toFixed(2)),
      changeInTotal: Number((changeInCash + changeInUpi).toFixed(2)),
      billCount,
      activeDays: activeDates.size,
      sinceLabel: latestPhmClosing ? latestPhmClosing.closedAtStr || latestPhmClosing.date : 'Since start',
    };
  }, [pharmacySales, invoices, expenses, latestPhmClosing]);

  const allTimePhmCustomerDues = useMemo(() => {
    const linked = new Set<string>();
    let total = 0;
    let count = 0;
    for (const inv of invoices) {
      if (inv.category !== 'Pharmacy Charges') continue;
      if ((inv.notes || '').startsWith('Linked from Pharmacy Bill')) {
        const ref = (inv.notes || '').replace('Linked from Pharmacy Bill', '').trim();
        if (ref) linked.add(ref);
      }
      if (inv.paymentStatus === 'Cancelled' || inv.paymentStatus === 'Refunded') continue;
      const due = Math.max(0, Number(inv.balanceDue) || 0);
      if (due > 0.01) {
        total += due;
        count += 1;
      }
    }
    for (const s of pharmacySales) {
      if (s.status !== 'Completed') continue;
      if (linked.has(s.invoiceNo)) continue;
      const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
      const due = Math.max(0, Number((s.totalAmount - paid).toFixed(2)));
      if (due > 0.01) {
        total += due;
        count += 1;
      }
    }
    return { total: Number(total.toFixed(2)), count };
  }, [invoices, pharmacySales]);

  const openDistPaymentPicker = () => {
    if (distributors.length === 1) {
      setPayingDist(distributors[0]);
      return;
    }
    setDistPickerSearch('');
    setDistPickerOpen(true);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={
          resolvedMode === 'admin'
            ? 'Admin Dashboard'
            : resolvedMode === 'pharmacy'
              ? 'Pharmacy Dashboard'
              : 'Staff Dashboard'
        }
        subtitle={
          resolvedMode === 'admin'
            ? `Hospital operational overview for ${new Date().toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}`
            : resolvedMode === 'pharmacy'
              ? `POS billing, expenses, distributor payments, stock & close-to-close counter overview for ${new Date().toLocaleDateString('en-IN', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}`
              : `Patients, Appointments, Doctors, OPD Queue, IPD & Wards, Prescriptions, Lab & Day Close overview for ${new Date().toLocaleDateString('en-IN', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {resolvedMode === 'pharmacy' && (
              <button
                type="button"
                onClick={() => onNavigate('pharmacy_pos_fullscreen')}
                className={btnPrimaryCls}
              >
                <Plus className="w-4 h-4" />
                Add Sale
              </button>
            )}
            {(resolvedMode === 'admin' ? canSeeFinance : true) && (
              <button
                onClick={() => onNavigate('reports')}
                className={btnSecondaryCls}
              >
                <IndianRupee className="w-4 h-4" />
                {resolvedMode === 'admin' ? 'Daily Close' : resolvedMode === 'pharmacy' ? 'Counter Close & Dues' : 'Day Close'}
              </button>
            )}
            {(resolvedMode === 'staff' || resolvedMode === 'pharmacy') && onSaveToDrive && (
              <button
                type="button"
                disabled={savingDriveBackup}
                onClick={onSaveToDrive}
                className={btnSecondaryCls}
                title="Automatically save a complete backup (.zip) to Google Drive"
              >
                <Cloud className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                {savingDriveBackup ? 'Saving to Drive...' : 'Save to Drive'}
              </button>
            )}
            {resolvedMode === 'admin' && (
              <div className="relative">
                <button
                  onClick={() => setCustomizeOpen((v) => !v)}
                  className={btnSecondaryCls}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  Customize Widgets
                </button>
                {customizeOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl shadow-lg p-3 z-30">
                    <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] px-2 pb-2 border-b border-[#E2E8F0] dark:border-[#1E293B] mb-1.5">
                      Visible Dashboard Widgets
                    </p>
                    {WIDGET_LABELS.map((w) => (
                      <label
                        key={w.id}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] cursor-pointer text-xs text-[#334155] dark:text-[#CBD5E1]"
                      >
                        <input
                          type="checkbox"
                          checked={widgets[w.id]}
                          onChange={() => onToggleWidget(w.id)}
                          className="rounded border-[#CBD5E1] dark:border-[#334155] text-[#0F766E] dark:text-[#2DD4BF] focus:ring-[#0F766E]"
                        />
                        {w.label}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        }
      />

      {showSeedCta && (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Initialize Hospital Sample Records
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 leading-relaxed">
                {seeding
                  ? seedStatus || 'Loading records...'
                  : 'Populate linked sample doctors, patients, OPD/IPD beds, pharmacy stock, lab panels, distributors, and invoices to explore every interconnected workflow.'}
              </p>
            </div>
          </div>
          <button
            onClick={onSeedData}
            disabled={seeding}
            className={btnPrimaryCls}
          >
            {seeding ? 'Loading Data...' : 'Load Sample Hospital Data'}
          </button>
        </div>
      )}

      {resolvedMode === 'pharmacy' ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            {
              key: 'pharmacy',
              label: 'Pharmacy POS & Stock',
              desc: 'Billing, all old bills & add stock',
              onClick: () => onNavigate('pharmacy'),
              icon: Pill,
              cls: 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 hover:border-[#34D399] text-[#047857] dark:text-[#34D399]',
              iconCls: 'bg-[#059669] text-white',
            },
            {
              key: 'distributors',
              label: 'Distributors',
              desc: 'Invoices & supplier ledger',
              onClick: () => onNavigate('distributors'),
              icon: Truck,
              cls: 'bg-[#F0F9FF] dark:bg-[#0284C7]/15 border-[#BAE6FD] dark:border-[#0284C7]/50 hover:border-[#38BDF8] text-[#0369A1] dark:text-[#38BDF8]',
              iconCls: 'bg-[#0284C7] text-white',
            },
            {
              key: 'add_sale',
              label: 'Add Sale',
              desc: 'New POS bill in full screen',
              onClick: () => onNavigate('pharmacy_pos_fullscreen'),
              icon: Plus,
              cls: 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 hover:border-[#34D399] text-[#047857] dark:text-[#34D399]',
              iconCls: 'bg-[#059669] text-white',
            },
            {
              key: 'reports',
              label: 'Counter Close & Dues',
              desc: 'Close-to-close shift & all dues',
              onClick: () => onNavigate('reports'),
              icon: IndianRupee,
              cls: 'bg-[#FFFBEB] dark:bg-[#D97706]/15 border-[#FDE68A] dark:border-[#D97706]/50 hover:border-[#FBBF24] text-[#B45309] dark:text-[#FBBF24]',
              iconCls: 'bg-[#D97706] text-white',
            },
          ].map((q) => {
            const QIcon = q.icon;
            return (
              <button
                key={q.key}
                type="button"
                onClick={q.onClick}
                className={`flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${q.cls}`}
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${q.iconCls}`}>
                  <QIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{q.label}</div>
                  <div className="text-[11px] opacity-80 truncate">{q.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      ) : resolvedMode === 'staff' ? (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
          {[
            { label: 'Patients', desc: 'Register & patient profiles', onClick: () => onNavigate('patients'), key: 'patients', icon: Users, cls: 'bg-[#F0F9FF] dark:bg-[#0284C7]/15 border-[#BAE6FD] dark:border-[#0284C7]/50 hover:border-[#38BDF8] text-[#0369A1] dark:text-[#38BDF8]', iconCls: 'bg-[#0284C7] text-white' },
            { label: 'Book Appointment', desc: 'OPD & walk-in token', onClick: () => onNavigate('appointments'), key: 'appointments', icon: Calendar, cls: 'bg-[#EEF2FF] dark:bg-[#4F46E5]/15 border-[#C7D2FE] dark:border-[#4F46E5]/50 hover:border-[#818CF8] text-[#4338CA] dark:text-[#A5B4FC]', iconCls: 'bg-[#4F46E5] text-white' },
            { label: 'OPD Queue', desc: 'Consultations & queue', onClick: () => onNavigate('opd'), key: 'opd', icon: ClipboardList, cls: 'bg-[#EFF6FF] dark:bg-[#2563EB]/15 border-[#BFDBFE] dark:border-[#2563EB]/50 hover:border-[#60A5FA] text-[#1D4ED8] dark:text-[#93C5FD]', iconCls: 'bg-[#2563EB] text-white' },
            { label: 'IPD & Wards', desc: 'Beds, admissions & MAR', onClick: () => onNavigate('ipd'), key: 'ipd', icon: BedDouble, cls: 'bg-[#F5F3FF] dark:bg-[#7C3AED]/15 border-[#DDD6FE] dark:border-[#7C3AED]/50 hover:border-[#A78BFA] text-[#6D28D9] dark:text-[#C4B5FD]', iconCls: 'bg-[#7C3AED] text-white' },
            { label: 'Prescriptions', desc: 'Write & print Rx', onClick: () => onNavigate('prescriptions'), key: 'prescriptions', icon: FileText, cls: 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 border-[#99F6E4] dark:border-[#0F766E]/50 hover:border-[#2DD4BF] text-[#0F766E] dark:text-[#5EEAD4]', iconCls: 'bg-[#0F766E] text-white' },
            { label: 'Doctors', desc: 'Specialists & timings', onClick: () => onNavigate('doctors'), key: 'doctors', icon: Stethoscope, cls: 'bg-[#ECFEFF] dark:bg-[#0891B2]/15 border-[#A5F3FC] dark:border-[#0891B2]/50 hover:border-[#22D3EE] text-[#0E7490] dark:text-[#67E8F9]', iconCls: 'bg-[#0891B2] text-white' },
            { label: 'Laboratory', desc: 'Orders, reports & lab vendors', onClick: () => onNavigate('laboratory'), key: 'laboratory', icon: FlaskConical, cls: 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 hover:border-[#34D399] text-[#047857] dark:text-[#34D399]', iconCls: 'bg-[#059669] text-white' },
            { label: 'Day Close', desc: 'To be closed (since last close)', onClick: () => onNavigate('reports'), key: 'reports', icon: IndianRupee, cls: 'bg-[#FFFBEB] dark:bg-[#D97706]/15 border-[#FDE68A] dark:border-[#D97706]/50 hover:border-[#FBBF24] text-[#B45309] dark:text-[#FBBF24]', iconCls: 'bg-[#D97706] text-white' },
          ].map((q) => {
            const QIcon = q.icon;
            return (
              <button
                key={q.key}
                type="button"
                onClick={q.onClick}
                className={`flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${q.cls}`}
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${q.iconCls}`}>
                  <QIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{q.label}</div>
                  <div className="text-[11px] opacity-80 truncate">{q.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
          {[
            { label: 'Book Appointment', desc: 'OPD & walk-in token', onClick: () => onNavigate('appointments'), key: 'appointments', icon: Calendar, cls: 'bg-[#F0F9FF] dark:bg-[#0284C7]/15 border-[#BAE6FD] dark:border-[#0284C7]/50 hover:border-[#38BDF8] dark:hover:border-[#38BDF8]/70 text-[#0369A1] dark:text-[#38BDF8]', iconCls: 'bg-[#0284C7] text-white' },
            { label: 'Pharmacy POS', desc: 'Fast bill & suppliers', onClick: () => onNavigate('pharmacy'), key: 'pharmacy', icon: Pill, cls: 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 hover:border-[#34D399] dark:hover:border-[#34D399]/70 text-[#047857] dark:text-[#34D399]', iconCls: 'bg-[#059669] text-white' },
            { label: 'Laboratory', desc: 'Tests, reports & lab vendors', onClick: () => onNavigate('laboratory'), key: 'laboratory', icon: FlaskConical, cls: 'bg-[#EEF2FF] dark:bg-[#4F46E5]/15 border-[#C7D2FE] dark:border-[#4F46E5]/50 hover:border-[#818CF8] dark:hover:border-[#818CF8]/70 text-[#4338CA] dark:text-[#A5B4FC]', iconCls: 'bg-[#4F46E5] text-white' },
            { label: 'Daily Close', desc: 'Collections & expenses', onClick: () => onNavigate('reports'), key: 'reports', icon: IndianRupee, cls: 'bg-[#FFFBEB] dark:bg-[#D97706]/15 border-[#FDE68A] dark:border-[#D97706]/50 hover:border-[#FBBF24] dark:hover:border-[#FBBF24]/70 text-[#B45309] dark:text-[#FBBF24]', iconCls: 'bg-[#D97706] text-white' },
          ].map((q) => {
            const QIcon = q.icon;
            return (
              <button
                key={q.key}
                type="button"
                onClick={q.onClick}
                className={`flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${q.cls}`}
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${q.iconCls}`}>
                  <QIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{q.label}</div>
                  <div className="text-[11px] opacity-80 truncate">{q.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {resolvedMode === 'pharmacy' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Cash in Counter (Open Shift)"
              value={formatCurrency(pharmacyOpenShift.cashInCounter)}
              sub={`PhonePe Net: ${formatCurrency(pharmacyOpenShift.phonePeNet)} · ${pharmacyOpenShift.billCount} bills`}
              icon={<Banknote className="w-4 h-4" />}
              tone="emerald"
              onClick={() => onNavigate('pharmacy')}
            />
            <KpiCard
              label="All-Time Pharmacy Sales"
              value={formatCurrency(metrics.phmSalesTotal)}
              sub={`${pharmacySales.filter((s) => s.status === 'Completed').length} completed bills (all time)`}
              icon={<ShoppingCart className="w-4 h-4" />}
              tone="teal"
              onClick={() => onNavigate('pharmacy')}
            />
            <KpiCard
              label="Customer Dues (All Time)"
              value={formatCurrency(allTimePhmCustomerDues.total)}
              sub={`${allTimePhmCustomerDues.count} pending pharmacy bill(s)`}
              icon={<Clock className="w-4 h-4" />}
              tone="amber"
              onClick={() => onNavigate('reports')}
            />
            <KpiCard
              label="Distributor Dues (All Time)"
              value={formatCurrency(metrics.distOutstanding)}
              sub={`${distributors.filter((d) => (d.currentBalance || 0) > 0).length} distributor(s) pending`}
              icon={<Truck className="w-4 h-4" />}
              tone="indigo"
              onClick={() => onNavigate('distributors')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
                  <Pill className="w-4 h-4 text-[#059669] dark:text-[#34D399]" />
                  <h3 className="text-sm font-semibold">Open Shift &amp; Stock Summary</h3>
                </div>
                <button onClick={() => onNavigate('pharmacy')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  Open POS
                </button>
              </div>
              <dl className="space-y-2.5 text-sm">
                <RowStat label="Shift Since" value={pharmacyOpenShift.sinceLabel} />
                <RowStat label="Cash in Counter (Shift)" value={formatCurrency(pharmacyOpenShift.cashInCounter)} accent />
                <RowStat label="PhonePe / UPI (Shift Net)" value={formatCurrency(pharmacyOpenShift.phonePeNet)} accent />
                <RowStat label="Expenses Out (Shift)" value={formatCurrency(pharmacyOpenShift.expOutTotal)} danger={pharmacyOpenShift.expOutTotal > 0} />
                <RowStat label="Distributor Paid (Shift)" value={formatCurrency(pharmacyOpenShift.distPaidTotal)} />
                <RowStat label="Active Shift Days" value={String(pharmacyOpenShift.activeDays)} />
                <RowStat label="Low / Near-Exp / Expired" value={`${metrics.lowStock.length} / ${metrics.nearExpiry.length} / ${metrics.expired.length}`} danger={metrics.lowStock.length + metrics.expired.length > 0} />
              </dl>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Recent Pharmacy Bills</h3>
                <button onClick={() => onNavigate('pharmacy')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  All bills
                </button>
              </div>
              <div className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B] max-h-72 overflow-y-auto">
                {pharmacySales.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No pharmacy bills yet.</p>
                ) : (
                  pharmacySales.slice(0, 7).map((s) => (
                    <div key={s.id} className="px-5 py-2.5 flex items-center justify-between gap-2 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{s.patientName}</div>
                        <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                          {s.invoiceNo} · {s.saleDate} · {s.paymentMode}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(s.totalAmount)}</div>
                        <StatusText status={s.paymentStatus} />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
                  <h3 className="text-sm font-semibold">Counter Closings &amp; Alerts</h3>
                </div>
                <button onClick={() => onNavigate('reports')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  All closings
                </button>
              </div>
              <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                {pharmacyCounterClosings.slice(0, 3).map((c) => (
                  <div key={c.id} className="pb-2.5 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{c.closingNo}</span>
                      <span className="font-mono font-semibold text-[#047857] dark:text-[#34D399]">{formatCurrency(c.collectedCash)}</span>
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      {c.closedAtStr || c.date} · {c.closedBy} → {c.collectedBy}
                    </div>
                  </div>
                ))}
                {staffFilteredNotifications.length === 0 && pharmacyCounterClosings.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">All pharmacy stock and counter alerts are clear.</p>
                ) : (
                  staffFilteredNotifications.slice(0, 4).map((n) => (
                    <button
                      key={n.id}
                      onClick={() => n.targetModule && staffAllowedModules.has(n.targetModule) && onNavigate(n.targetModule)}
                      className="w-full text-left pb-2.5 border-b border-[#E2E8F0] dark:border-[#1E293B] last:border-b-0 last:pb-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] rounded px-1 -mx-1 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{n.title}</span>
                        <StatusText status={n.severity} />
                      </div>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 line-clamp-2">{n.message}</p>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      ) : resolvedMode === 'staff' ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Total Patients"
              value={metrics.totalPatients}
              sub={`${metrics.todayOpd} OPD today · Open patient list`}
              icon={<Users className="w-4 h-4" />}
              tone="sky"
              onClick={() => onNavigate('patients')}
            />
            <KpiCard
              label="Today's Appointments"
              value={metrics.todayApts}
              sub={`${metrics.todayOpd} OPD today · ${metrics.totalDoctors} doctors`}
              icon={<Calendar className="w-4 h-4" />}
              tone="indigo"
              onClick={() => onNavigate('appointments')}
            />
            <KpiCard
              label="IPD Admitted"
              value={metrics.currentIpd}
              sub="Manage wards, beds & MAR"
              icon={<BedDouble className="w-4 h-4" />}
              tone="teal"
              onClick={() => onNavigate('ipd')}
            />
            <KpiCard
              label="Pending Lab / Day Close"
              value={metrics.pendingLab}
              sub={`${metrics.completedLab} released · Click for Day Close`}
              icon={<FlaskConical className="w-4 h-4" />}
              tone="amber"
              onClick={() => onNavigate('reports')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Appointment Queue</h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Distribution by current status</p>
              </div>
              <div className="h-64">
                {aptStatusData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={aptStatusData} layout="vertical" margin={{ top: 0, right: 16, left: 10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis dataKey="status" type="category" width={92} tick={{ fontSize: 11, fill: isDark ? '#CBD5E1' : '#475569' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 8,
                          border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                          backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                          color: isDark ? '#F1F5F9' : '#0F172A',
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="count" fill={isDark ? '#38BDF8' : '#0284C7'} radius={[0, 6, 6, 0]} barSize={18} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No appointments recorded yet.
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
                  <FlaskConical className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <h3 className="text-sm font-semibold">Laboratory Summary</h3>
                </div>
                <button onClick={() => onNavigate('laboratory')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  Open Lab
                </button>
              </div>
              <dl className="space-y-2.5 text-sm">
                <RowStat label="Total Lab Orders" value={String(metrics.totalLab)} />
                <RowStat label="Pending Reports" value={String(metrics.pendingLab)} />
                <RowStat label="Completed / Released" value={String(metrics.completedLab)} accent />
                <RowStat label="Critical Results" value={String(labOrders.filter((l) => l.hasCritical).length)} danger={labOrders.some((l) => l.hasCritical)} />
                <RowStat label="Pending Collection" value={String(labOrders.filter((l) => l.sampleStatus === 'Pending Collection').length)} />
                <RowStat label="Registered Doctors" value={String(metrics.totalDoctors)} />
              </dl>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
                  <h3 className="text-sm font-semibold">Notifications & Alerts</h3>
                </div>
                <span className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                  {staffFilteredNotifications.filter((n) => !n.read).length} unread
                </span>
              </div>
              <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                {staffFilteredNotifications.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">All appointment and laboratory alerts are clear.</p>
                ) : (
                  staffFilteredNotifications.slice(0, 6).map((n) => (
                    <button
                      key={n.id}
                      onClick={() => n.targetModule && staffAllowedModules.has(n.targetModule) && onNavigate(n.targetModule)}
                      className="w-full text-left pb-3 border-b border-[#E2E8F0] dark:border-[#1E293B] last:border-b-0 last:pb-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] rounded px-1 -mx-1 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{n.title}</span>
                        <StatusText status={n.severity} />
                      </div>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 line-clamp-2">{n.message}</p>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
      {widgets.kpis && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Total Patients"
            value={metrics.totalPatients}
            sub={`${metrics.todayOpd} OPD today · ${metrics.currentIpd} IPD admitted`}
            icon={<Users className="w-4 h-4" />}
            tone="sky"
            onClick={() => onNavigate('patients')}
          />
          <KpiCard
            label="Today's Appointments"
            value={metrics.todayApts}
            sub={`${metrics.totalDoctors} doctors · ${metrics.totalStaff} staff`}
            icon={<Calendar className="w-4 h-4" />}
            tone="indigo"
            onClick={() => onNavigate('appointments')}
          />
          {canSeeFinance ? (
            <KpiCard
              label="Today's Revenue"
              value={formatCurrency(metrics.todayInvRev + metrics.phmSalesTotal)}
              sub={`Pending dues: ${formatCurrency(metrics.pendingPayments)}`}
              icon={<IndianRupee className="w-4 h-4" />}
              tone="emerald"
              onClick={() => onNavigate('billing')}
            />
          ) : (
            <KpiCard
              label="Current IPD Patients"
              value={metrics.currentIpd}
              sub="Active inpatient beds"
              icon={<BedDouble className="w-4 h-4" />}
              tone="emerald"
              onClick={() => onNavigate('ipd')}
            />
          )}
          <KpiCard
            label="Stock & Lab Alerts"
            value={metrics.lowStock.length + metrics.expired.length + metrics.pendingLab}
            sub={`${metrics.lowStock.length} low stock · ${metrics.expired.length} expired · ${metrics.pendingLab} lab`}
            icon={<AlertTriangle className="w-4 h-4" />}
            tone="amber"
            onClick={() => onNavigate('pharmacy')}
          />
        </div>
      )}

      {widgets.revenue_chart && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {canSeeFinance ? 'Revenue by Department' : 'Department Activity'}
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {canSeeFinance ? 'Billing invoices and pharmacy POS combined' : 'Operational snapshot'}
                </p>
              </div>
              <button
                onClick={() => onNavigate('reports')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
              >
                Full reports
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-64">
              {canSeeFinance && revenueChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revenueChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0F766E" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#0F766E" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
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
                      formatter={(val: unknown) => [formatCurrency(Number(val)), 'Revenue']}
                    />
                    <Area type="monotone" dataKey="value" stroke={isDark ? '#2DD4BF' : '#0F766E'} strokeWidth={2} fill="url(#revGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {canSeeFinance ? 'Add invoices or pharmacy sales to populate revenue trends.' : 'Financial charts are restricted to authorized roles.'}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Appointment Queue</h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Distribution by current status</p>
            </div>
            <div className="h-64">
              {aptStatusData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={aptStatusData} layout="vertical" margin={{ top: 0, right: 16, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis dataKey="status" type="category" width={92} tick={{ fontSize: 11, fill: isDark ? '#CBD5E1' : '#475569' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 8,
                        border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                        backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                        color: isDark ? '#F1F5F9' : '#0F172A',
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="count" fill={isDark ? '#38BDF8' : '#0284C7'} radius={[0, 6, 6, 0]} barSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                  No appointments recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {(widgets.pharmacy_summary || widgets.lab_summary || widgets.alerts) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {widgets.pharmacy_summary && (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
                  <Pill className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <h3 className="text-sm font-semibold">Pharmacy Summary</h3>
                </div>
                <button onClick={() => onNavigate('pharmacy')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  Open POS
                </button>
              </div>
              <dl className="space-y-2.5 text-sm">
                <RowStat label="Today Cash Sale" value={canSeeFinance ? formatCurrency(metrics.todayPhmCash) : 'Restricted'} accent />
                <RowStat label="Today PhonePe / UPI" value={canSeeFinance ? formatCurrency(metrics.todayPhmPhonePe) : 'Restricted'} accent />
                <RowStat label="Today Pharmacy Dues" value={canSeeFinance ? formatCurrency(metrics.todayPhmDues) : 'Restricted'} danger={metrics.todayPhmDues > 0} />
                <RowStat label="Total Pharmacy Sales" value={canSeeFinance ? formatCurrency(metrics.phmSalesTotal) : 'Restricted'} />
                <RowStat label="Purchases" value={canSeeFinance ? formatCurrency(metrics.phmPurchasesTotal) : 'Restricted'} />
                <RowStat label="Supplier / Distributor Due" value={canSeeFinance ? formatCurrency(metrics.supplierPending + metrics.distOutstanding) : 'Restricted'} />
                <RowStat label="Low / Near-Expiry / Expired" value={`${metrics.lowStock.length} / ${metrics.nearExpiry.length} / ${metrics.expired.length}`} />
              </dl>
            </div>
          )}

          {widgets.lab_summary && (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
                  <FlaskConical className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <h3 className="text-sm font-semibold">Laboratory Summary</h3>
                </div>
                <button onClick={() => onNavigate('laboratory')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  Open Lab
                </button>
              </div>
              <dl className="space-y-2.5 text-sm">
                <RowStat label="Total Lab Orders" value={String(metrics.totalLab)} />
                <RowStat label="Pending Reports" value={String(metrics.pendingLab)} />
                <RowStat label="Completed / Released" value={String(metrics.completedLab)} accent />
                <RowStat label="Critical Results" value={String(labOrders.filter((l) => l.hasCritical).length)} danger={labOrders.some((l) => l.hasCritical)} />
                <RowStat label="Pending Collection" value={String(labOrders.filter((l) => l.sampleStatus === 'Pending Collection').length)} />
                <RowStat label="Registered Doctors" value={String(metrics.totalDoctors)} />
              </dl>
            </div>
          )}

          {widgets.alerts && (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
                  <h3 className="text-sm font-semibold">Notifications & Alerts</h3>
                </div>
                <span className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                  {notifications.filter((n) => !n.read).length} unread
                </span>
              </div>
              <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                {notifications.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">All stock, expiry, and laboratory alerts are clear.</p>
                ) : (
                  notifications.slice(0, 6).map((n) => (
                    <button
                      key={n.id}
                      onClick={() => n.targetModule && onNavigate(n.targetModule)}
                      className="w-full text-left pb-3 border-b border-[#E2E8F0] dark:border-[#1E293B] last:border-b-0 last:pb-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] rounded px-1 -mx-1 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{n.title}</span>
                        <StatusText status={n.severity} />
                      </div>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 line-clamp-2">{n.message}</p>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {(widgets.recent_patients || widgets.recent_transactions) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {widgets.recent_patients && (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Recent Patient Registrations</h3>
                <button onClick={() => onNavigate('patients')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  View all
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Patient</th>
                      <th className="py-2.5 px-4 font-medium">ID</th>
                      <th className="py-2.5 px-4 font-medium">Blood</th>
                      <th className="py-2.5 px-5 font-medium text-right">Registered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentPatients.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                          No patients registered yet.
                        </td>
                      </tr>
                    ) : (
                      recentPatients.map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => onOpenPatient(p.id)}
                          className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-5">
                            <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{p.fullName}</div>
                            <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                              {p.age ?? '-'}y · {p.gender} · {p.phone}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums">{p.patientCode}</td>
                          <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{p.bloodGroup || '-'}</td>
                          <td className="py-2.5 px-5 text-right font-mono text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                            {p.registrationDate || '-'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {widgets.recent_transactions && (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Recent Transactions</h3>
                <button onClick={() => onNavigate('billing')} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                  Open billing
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Reference</th>
                      <th className="py-2.5 px-4 font-medium">Category</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-5 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!canSeeFinance ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                          Financial transactions are restricted for your role.
                        </td>
                      </tr>
                    ) : recentTx.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                          No transactions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      recentTx.map((t) => (
                        <tr key={`${t.ref}-${t.id}`} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors">
                          <td className="py-2.5 px-5">
                            <div className="font-mono text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">{t.ref}</div>
                            <div className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate max-w-[160px]">{t.patient}</div>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{t.category}</td>
                          <td className="py-2.5 px-4"><StatusText status={t.status} /></td>
                          <td className="py-2.5 px-5 text-right font-mono text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                            {formatCurrency(t.amount)}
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
        </>
      )}

      <Modal
        open={distPickerOpen}
        onClose={() => setDistPickerOpen(false)}
        title="Pay Distributor"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={distPickerSearch}
              onChange={(e) => setDistPickerSearch(e.target.value)}
              placeholder="Search pharmacy or lab distributor..."
              className={`${inputCls} pl-8 py-1.5 text-xs w-full`}
              autoFocus
            />
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg">
            {[...distributors]
              .filter((d) => {
                const q = distPickerSearch.trim().toLowerCase();
                if (!q) return true;
                return `${d.companyName} ${d.distributorType || ''} ${d.phone || ''}`.toLowerCase().includes(q);
              })
              .sort((a, b) => (b.currentBalance || 0) - (a.currentBalance || 0) || a.companyName.localeCompare(b.companyName))
              .map((d) => (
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
              ))}
          </div>
        </div>
      </Modal>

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
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon,
  tone = 'teal',
  onClick,
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ReactNode;
  tone?: 'teal' | 'sky' | 'indigo' | 'emerald' | 'amber';
  onClick: () => void;
}) {
  const toneMap = {
    teal: { hover: 'hover:border-[#5EEAD4] dark:hover:border-[#14B8A6]/70', box: 'bg-[#CCFBF1] dark:bg-[#0F766E]/25 text-[#0F766E] dark:text-[#2DD4BF]', val: 'text-[#0F172A] dark:text-[#F1F5F9]' },
    sky: { hover: 'hover:border-[#7DD3FC] dark:hover:border-[#38BDF8]/70', box: 'bg-[#E0F2FE] dark:bg-[#0284C7]/25 text-[#0284C7] dark:text-[#38BDF8]', val: 'text-[#0F172A] dark:text-[#F1F5F9]' },
    indigo: { hover: 'hover:border-[#A5B4FC] dark:hover:border-[#6366F1]/70', box: 'bg-[#E0E7FF] dark:bg-[#4F46E5]/25 text-[#4F46E5] dark:text-[#818CF8]', val: 'text-[#0F172A] dark:text-[#F1F5F9]' },
    emerald: { hover: 'hover:border-[#6EE7B7] dark:hover:border-[#10B981]/70', box: 'bg-[#D1FAE5] dark:bg-[#059669]/25 text-[#059669] dark:text-[#34D399]', val: 'text-[#065F46] dark:text-[#6EE7B7]' },
    amber: { hover: 'hover:border-[#FCD34D] dark:hover:border-[#FBBF24]/70', box: 'bg-[#FEF3C7] dark:bg-[#D97706]/25 text-[#D97706] dark:text-[#FBBF24]', val: 'text-[#92400E] dark:text-[#FDE68A]' },
  }[tone];
  return (
    <button
      onClick={onClick}
      className={`text-left bg-white dark:bg-[#111827] border border-[#DCE6EE] dark:border-[#1E293B] rounded-2xl p-5 transition-all cursor-pointer group ${toneMap.hover}`}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-xs font-medium text-[#5B6B7F] dark:text-[#94A3B8]">{label}</span>
        <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${toneMap.box}`}>{icon}</span>
      </div>
      <div className={`text-2xl font-semibold font-mono tabular-nums tracking-tight ${toneMap.val}`}>
        {value}
      </div>
      <p className="text-xs text-[#5B6B7F] dark:text-[#94A3B8] mt-1.5 truncate">{sub}</p>
    </button>
  );
}

function RowStat({
  label,
  value,
  accent,
  danger,
}: {
  label: string;
  value: string;
  accent?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 pb-2 last:pb-0">
      <dt className="text-xs text-[#64748B] dark:text-[#94A3B8]">{label}</dt>
      <dd
        className={`font-mono text-xs font-semibold tabular-nums ${
          danger ? 'text-[#DC2626] dark:text-[#F87171]' : accent ? 'text-[#0F766E] dark:text-[#2DD4BF]' : 'text-[#0F172A] dark:text-[#F1F5F9]'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
