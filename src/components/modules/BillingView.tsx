import React, { useMemo, useState } from 'react';
import {
  Receipt,
  Plus,
  Download,
  Printer,
  CreditCard,
  Wallet,
  Trash2,
  RotateCcw,
  Search,
  X,
  Lock,
  Send,
} from 'lucide-react';
import {
  Appointment,
  EXPENSE_CATEGORIES,
  Expense,
  HospitalCounterClosing,
  Invoice,
  LabOrder,
  Patient,
  isAdminExpense,
  isPharmacyOrDistributorExpense,
} from '../../lib/types';
import { todayStr } from '../../lib/firebase';
import { downloadInvoicePdf, printInvoicePdf } from '../../lib/pdf';
import { CashDenominationCounter } from '../ui/CashDenominationCounter';
import {
  Modal,
  Field,
  StatusText,
  SectionHeader,
  EmptyState,
  inputCls,
  btnPrimaryCls,
  btnSecondaryCls,
  btnGhostCls,
  formatCurrency,
} from '../ui/Primitives';
import { PatientSearchPicker } from '../ui/PatientSearchPicker';
import {
  DiscountInput,
  DiscountMode,
  computeDiscountAmount,
} from '../ui/DiscountInput';
import {
  INITIAL_PAYMENT_STATE,
  PaymentEntryState,
  PaymentModeFields,
  resolvePaymentSummary,
} from '../ui/PaymentModeFields';
import {
  DueCollectionFields,
  DueCollectionState,
  DueSplitResolvedEntry,
  createInitialDueCollectionState,
  resolveDueCollection,
} from '../ui/DueCollectionFields';

interface Props {
  invoices: Invoice[];
  expenses: Expense[];
  patients: Patient[];
  appointments?: Appointment[];
  labOrders?: LabOrder[];
  hospitalCounterClosings?: HospitalCounterClosing[];
  staffName: string;
  onCreateInvoice: (inv: Omit<Invoice, 'id' | 'createdBy'>) => Promise<void>;
  onRecordPayment: (inv: Invoice, amount: number, mode: string, splitEntries?: DueSplitResolvedEntry[]) => Promise<void>;
  onRefundInvoice: (inv: Invoice, amount: number, mode: string, reason: string) => Promise<void>;
  onCancelInvoice: (inv: Invoice) => Promise<void>;
  onCreateExpense: (exp: Omit<Expense, 'id' | 'createdBy'>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onCloseCounter?: (closing: Omit<HospitalCounterClosing, 'id' | 'createdBy'>) => Promise<void>;
  onError?: (message: string) => void;
  onOpenPatient: (id: string) => void;
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canDeleteExpense: boolean;
}

const CATEGORIES = [
  'Registration Fees',
  'Consultation Fees',
  'Laboratory Charges',
  'Admission & Bed Charges',
  'Nursing Charges',
  'Procedure Charges',
  'Operation Theatre Charges',
  'Other Services',
];

const isPharmacyInvoice = (inv: Invoice) => (inv.category || '').toLowerCase().includes('pharmacy');

const EXPENSE_MODES: Expense['paymentMode'][] = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

type HospitalSection = 'OP' | 'Lab' | 'Proc/Bed';

function classifyHospitalSection(category?: string): HospitalSection {
  const c = (category || '').toLowerCase();
  if (c === 'laboratory charges' || c.includes('lab')) return 'Lab';
  if (c === 'consultation fees' || c === 'registration fees' || c.includes('consult')) return 'OP';
  return 'Proc/Bed';
}

function addBucket(
  target: { cash: number; digital: number },
  mode: string | undefined,
  amount: number,
  sign: 1 | -1 = 1
) {
  if (!amount) return;
  const m = (mode || 'Cash').toLowerCase();
  if (m === 'credit' || m === 'due') return;
  if (m === 'cash') target.cash += amount * sign;
  else target.digital += amount * sign;
}

const formatTimestamp = (d = new Date()) =>
  d
    .toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
    .replace(/\b(AM|PM)\b/g, (m) => m.toLowerCase());

export function BillingView({
  invoices,
  expenses,
  patients,
  appointments = [],
  labOrders = [],
  hospitalCounterClosings = [],
  staffName,
  onCreateInvoice,
  onRecordPayment,
  onRefundInvoice,
  onCancelInvoice,
  onCreateExpense,
  onDeleteExpense,
  onCloseCounter,
  onError,
  onOpenPatient,
  canCreate,
  canEdit,
  canApprove,
  canDeleteExpense,
}: Props) {
  const [tab, setTab] = useState<'invoices' | 'expenses' | 'closings'>('invoices');

  // Invoice modals state
  const [modalOpen, setModalOpen] = useState(false);
  const [payInv, setPayInv] = useState<Invoice | null>(null);
  const [payState, setPayState] = useState<DueCollectionState>(() => createInitialDueCollectionState(0));

  const [refundInv, setRefundInv] = useState<Invoice | null>(null);
  const [refundAmt, setRefundAmt] = useState(0);
  const [refundMode, setRefundMode] = useState('Cash');
  const [refundReason, setRefundReason] = useState('');

  const [patientId, setPatientId] = useState('');
  const [category, setCategory] = useState(CATEGORIES[1]);
  const [itemDesc, setItemDesc] = useState('');
  const [itemAmt, setItemAmt] = useState(0);
  const [discountMode, setDiscountMode] = useState<DiscountMode>('amount');
  const [discountValue, setDiscountValue] = useState(0);
  const [gstPct, setGstPct] = useState(0);
  const [paymentState, setPaymentState] = useState<PaymentEntryState>(INITIAL_PAYMENT_STATE);

  // Expense modals & filters state
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expDate, setExpDate] = useState(todayStr());
  const [expCategory, setExpCategory] = useState<string>(EXPENSE_CATEGORIES[1]);
  const [expDesc, setExpDesc] = useState('');
  const [expVendor, setExpVendor] = useState('');
  const [expAmount, setExpAmount] = useState(0);
  const [expMode, setExpMode] = useState<Expense['paymentMode']>('Cash');
  const [expRef, setExpRef] = useState('');
  const [expNotes, setExpNotes] = useState('');

  const [expFilterDate, setExpFilterDate] = useState('');
  const [expFilterCategory, setExpFilterCategory] = useState('All');
  const [expQuery, setExpQuery] = useState('');
  const [invQuery, setInvQuery] = useState('');

  // Close Counter modal state
  const [closeCounterOpen, setCloseCounterOpen] = useState(false);
  const [closingCounter, setClosingCounter] = useState(false);
  const [closeDenomSummary, setCloseDenomSummary] = useState('');
  const [closeForm, setCloseForm] = useState({
    closedBy: '',
    collectedBy: '',
    collectedCash: '0',
    remarks: '',
  });

  // Strictly exclude Pharmacy Billing & Pharmacy/Distributor Expenses
  const hospitalInvoices = useMemo(
    () => invoices.filter((inv) => !isPharmacyInvoice(inv)),
    [invoices]
  );

  const hospitalExpenses = useMemo(
    () => expenses.filter((exp) => !isAdminExpense(exp) && !isPharmacyOrDistributorExpense(exp)),
    [expenses]
  );

  const sortedClosings = useMemo(
    () => [...hospitalCounterClosings].sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0)),
    [hospitalCounterClosings]
  );

  const latestClosing = sortedClosings[0] || null;
  const latestTodayClosing = useMemo(
    () => sortedClosings.find((c) => c.date === todayStr()) || null,
    [sortedClosings]
  );

  // Separate OP, Lab, Proc/Bed and Hospital Expenses calculations
  const liveCounter = useMemo(() => {
    const today = todayStr();
    const op = { cash: 0, digital: 0 };
    const lab = { cash: 0, digital: 0 };
    const procBed = { cash: 0, digital: 0 };
    const exp = { cash: 0, digital: 0 };
    const changeIn = { cash: 0, digital: 0 };

    const invoicedLabOrderNos = new Set<string>();
    const invoicedLabSignatures = new Set<string>();
    const invoicedOpKeys = new Set<string>();

    for (const inv of hospitalInvoices) {
      if (inv.paymentStatus === 'Cancelled') continue;
      const sec = classifyHospitalSection(inv.category);
      if (sec === 'Lab') {
        const refs = (inv.notes || '').match(/LO-\d{4}-\d+/g);
        if (refs && refs.length > 0) {
          refs.forEach((r) => invoicedLabOrderNos.add(r));
        } else {
          invoicedLabSignatures.add(`${inv.patientId}|${inv.date}|${Math.round(inv.totalAmount)}`);
        }
      } else if (sec === 'OP') {
        invoicedOpKeys.add(`${inv.patientId}|${inv.date}`);
      }

      const target = sec === 'OP' ? op : sec === 'Lab' ? lab : procBed;
      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (entry.date !== today) continue;
          const sign: 1 | -1 = entry.type === 'Refund' ? -1 : 1;
          addBucket(target, entry.mode, Number(entry.amount) || 0, sign);
        }
      } else if (inv.date === today) {
        if (inv.paymentStatus === 'Refunded') {
          addBucket(target, inv.paymentMode, Number(inv.paidAmount) || 0, -1);
        } else if (inv.splitPayments && inv.splitPayments.length > 0) {
          for (const sp of inv.splitPayments) {
            addBucket(target, sp.mode, Number(sp.amount) || 0, 1);
          }
        } else {
          addBucket(target, inv.paymentMode, Number(inv.paidAmount) || 0, 1);
        }
      }
    }

    // Un-invoiced paid Lab orders today — use exact order.paymentMode (not hardcoded Cash)
    for (const order of labOrders) {
      if (order.orderedDate !== today || order.reportStatus === 'Cancelled' || order.paymentStatus !== 'Paid') {
        continue;
      }
      if (order.orderNo && invoicedLabOrderNos.has(order.orderNo)) continue;
      const sig = `${order.patientId}|${order.orderedDate}|${Math.round(order.price)}`;
      if (invoicedLabSignatures.has(sig)) continue;
      addBucket(lab, order.paymentMode || 'Cash', Number(order.price) || 0, 1);
    }

    // Direct payments saved on Appointment Consolidated Bill today
    for (const appt of appointments) {
      if (appt.date !== today || appt.status === 'Cancelled' || appt.status === 'No Show') continue;
      const paid = Number(appt.paidAmount) || 0;
      if (paid <= 0) continue;

      const aptBucket = { cash: 0, digital: 0 };
      if (appt.splitPayments && appt.splitPayments.length > 0) {
        for (const sp of appt.splitPayments) {
          addBucket(aptBucket, sp.mode, Number(sp.amount) || 0, 1);
        }
      } else {
        addBucket(aptBucket, appt.paymentMode || 'Cash', paid, 1);
      }
      const totalCollected = aptBucket.cash + aptBucket.digital;
      if (totalCollected <= 0) continue;

      const opCap = !invoicedOpKeys.has(`${appt.patientId}|${appt.date}`)
        ? Math.max(0, (Number(appt.fee) || 0) - (Number(appt.opDiscount) || 0))
        : 0;
      const unpaidLabCap = labOrders
        .filter(
          (o) =>
            o.patientId === appt.patientId &&
            o.reportStatus !== 'Cancelled' &&
            o.paymentStatus !== 'Paid' &&
            (o.appointmentId === appt.id || o.orderedDate === appt.date)
        )
        .reduce((s, o) => s + (Number(o.price) || 0), 0);
      const labCap = Math.max(0, unpaidLabCap - (Number(appt.labDiscount) || 0));

      let opShare = Math.min(totalCollected, opCap);
      let labShare = Math.min(Math.max(0, totalCollected - opShare), labCap);
      let procShare = Math.max(0, totalCollected - opShare - labShare);
      if (opCap === 0 && labCap === 0) {
        if ((appt.procBedDiscount || 0) > 0) {
          procShare = totalCollected;
        } else {
          opShare = totalCollected;
        }
      }

      const cashRatio = aptBucket.cash / totalCollected;
      const assignShare = (share: number, target: { cash: number; digital: number }) => {
        if (share <= 0) return;
        const c = share * cashRatio;
        target.cash += c;
        target.digital += share - c;
      };
      assignShare(opShare, op);
      assignShare(labShare, lab);
      assignShare(procShare, procBed);
    }

    // Hospital expenses & change-in today (Pharmacy & Distributor payments already excluded)
    for (const e of hospitalExpenses) {
      if (e.date !== today) continue;
      const amt = Number(e.amount) || 0;
      const isChangeIn =
        e.entryType === 'change_in' ||
        (e.category || '').toLowerCase().includes('change in');
      if (isChangeIn) {
        addBucket(changeIn, e.paymentMode, amt, 1);
      } else {
        addBucket(exp, e.paymentMode, amt, 1);
      }
    }

    const r2 = (n: number) => Number(n.toFixed(2));
    const cumOpCashToday = r2(op.cash);
    const cumOpDigitalToday = r2(op.digital);
    const cumLabCashToday = r2(lab.cash);
    const cumLabDigitalToday = r2(lab.digital);
    const cumProcBedCashToday = r2(procBed.cash);
    const cumProcBedDigitalToday = r2(procBed.digital);
    const cumHospitalExpCashToday = r2(exp.cash);
    const cumHospitalExpDigitalToday = r2(exp.digital);
    const cumHospitalChangeInCashToday = r2(changeIn.cash);
    const cumHospitalChangeInDigitalToday = r2(changeIn.digital);

    const openingFloat = r2(
      latestTodayClosing
        ? latestTodayClosing.remainingFloat
        : latestClosing
          ? latestClosing.remainingFloat
          : 0
    );

    const opCashIn = Math.max(0, r2(cumOpCashToday - (latestTodayClosing?.cumOpCashToday ?? 0)));
    const opDigitalIn = Math.max(0, r2(cumOpDigitalToday - (latestTodayClosing?.cumOpDigitalToday ?? 0)));
    const labCashIn = Math.max(0, r2(cumLabCashToday - (latestTodayClosing?.cumLabCashToday ?? 0)));
    const labDigitalIn = Math.max(0, r2(cumLabDigitalToday - (latestTodayClosing?.cumLabDigitalToday ?? 0)));
    const procBedCashIn = Math.max(0, r2(cumProcBedCashToday - (latestTodayClosing?.cumProcBedCashToday ?? 0)));
    const procBedDigitalIn = Math.max(0, r2(cumProcBedDigitalToday - (latestTodayClosing?.cumProcBedDigitalToday ?? 0)));
    const expensesCashOut = Math.max(0, r2(cumHospitalExpCashToday - (latestTodayClosing?.cumHospitalExpCashToday ?? 0)));
    const expensesDigitalOut = Math.max(0, r2(cumHospitalExpDigitalToday - (latestTodayClosing?.cumHospitalExpDigitalToday ?? 0)));
    const changeInCashIn = Math.max(0, r2(cumHospitalChangeInCashToday - (latestTodayClosing?.cumHospitalChangeInCashToday ?? 0)));
    const changeInDigitalIn = Math.max(0, r2(cumHospitalChangeInDigitalToday - (latestTodayClosing?.cumHospitalChangeInDigitalToday ?? 0)));

    const grossCashIn = r2(opCashIn + labCashIn + procBedCashIn);
    const grossDigitalIn = r2(opDigitalIn + labDigitalIn + procBedDigitalIn);
    const cashInCounter = r2(openingFloat + grossCashIn + changeInCashIn - expensesCashOut);
    const digitalTotal = r2(grossDigitalIn + changeInDigitalIn - expensesDigitalOut);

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
      cumOpCashToday,
      cumOpDigitalToday,
      cumLabCashToday,
      cumLabDigitalToday,
      cumProcBedCashToday,
      cumProcBedDigitalToday,
      cumHospitalExpCashToday,
      cumHospitalExpDigitalToday,
      cumHospitalChangeInCashToday,
      cumHospitalChangeInDigitalToday,
      grossCashIn,
      grossDigitalIn,
      cashInCounter,
      digitalTotal,
    };
  }, [hospitalInvoices, labOrders, appointments, hospitalExpenses, latestTodayClosing, latestClosing]);

  const filteredInvoices = useMemo(() => {
    const q = invQuery.trim().toLowerCase();
    if (!q) return hospitalInvoices;
    const digits = q.replace(/\D/g, '');
    return hospitalInvoices.filter((inv) => {
      const pat = patients.find((p) => p.id === inv.patientId);
      const hay = `${inv.invoiceNo} ${inv.patientName} ${inv.category} ${inv.date} ${inv.paymentStatus} ${pat?.patientCode || ''} ${pat?.uhid || ''} ${pat?.phone || ''} ${pat?.altPhone || ''} ${pat?.whatsapp || ''}`.toLowerCase();
      if (hay.includes(q)) return true;
      if (digits.length >= 2 && [pat?.phone, pat?.altPhone, pat?.whatsapp].some((ph) => (ph || '').replace(/\D/g, '').includes(digits))) return true;
      return false;
    });
  }, [hospitalInvoices, invQuery, patients]);

  const summary = useMemo(() => {
    const today = todayStr();
    const valid = hospitalInvoices.filter((i) => i.paymentStatus !== 'Cancelled');
    const totalBilled = valid.reduce((s, i) => s + i.totalAmount, 0);
    const totalCollected = valid.filter((i) => i.paymentStatus !== 'Refunded').reduce((s, i) => s + i.paidAmount, 0);

    let todayCollection = 0;
    for (const inv of valid) {
      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (entry.date === today) {
            todayCollection += entry.type === 'Refund' ? -entry.amount : entry.amount;
          }
        }
      } else if (inv.date === today && inv.paymentStatus !== 'Refunded') {
        todayCollection += inv.paidAmount;
      }
    }

    const totalDue = valid.filter((i) => i.paymentStatus !== 'Refunded').reduce((s, i) => s + Math.max(0, i.balanceDue), 0);
    return { totalBilled, totalCollected, todayCollection, totalDue };
  }, [hospitalInvoices]);

  const expenseSummary = useMemo(() => {
    const today = todayStr();
    const total = hospitalExpenses.reduce((s, e) => s + e.amount, 0);
    const todayTotal = hospitalExpenses.filter((e) => e.date === today).reduce((s, e) => s + e.amount, 0);
    const cashOut = hospitalExpenses.filter((e) => e.paymentMode === 'Cash').reduce((s, e) => s + e.amount, 0);
    const digitalOut = hospitalExpenses.filter((e) => e.paymentMode !== 'Cash').reduce((s, e) => s + e.amount, 0);
    return { total, todayTotal, cashOut, digitalOut };
  }, [hospitalExpenses]);

  const filteredExpenses = useMemo(() => {
    const q = expQuery.trim().toLowerCase();
    return [...hospitalExpenses]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.voucherNo || '').localeCompare(a.voucherNo || ''))
      .filter((e) => {
        if (expFilterDate && e.date !== expFilterDate) return false;
        if (expFilterCategory !== 'All' && e.category !== expFilterCategory) return false;
        if (q) {
          const hay = `${e.voucherNo} ${e.description} ${e.vendor || ''} ${e.category} ${e.referenceNo || ''} ${e.paidBy || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [hospitalExpenses, expFilterDate, expFilterCategory, expQuery]);

  const openExpenseModal = () => {
    setExpDate(todayStr());
    setExpCategory(EXPENSE_CATEGORIES[1]);
    setExpDesc('');
    setExpVendor('');
    setExpAmount(0);
    setExpMode('Cash');
    setExpRef('');
    setExpNotes('');
    setExpModalOpen(true);
  };

  const openCloseCounterModal = () => {
    setCloseDenomSummary('');
    setCloseForm({
      closedBy: staffName || 'Billing Desk',
      collectedBy: staffName || 'Management',
      collectedCash: String(Math.max(0, liveCounter.cashInCounter)),
      remarks: '',
    });
    setCloseCounterOpen(true);
  };

  const closeCollectedNum = Math.max(0, Number(closeForm.collectedCash) || 0);
  const closeRemainingFloat = Number((liveCounter.cashInCounter - closeCollectedNum).toFixed(2));

  const handleConfirmCloseCounter = async (sendWhatsApp: boolean) => {
    if (!onCloseCounter || closingCounter) return;
    const today = todayStr();
    const todayCount = hospitalCounterClosings.filter((c) => c.date === today).length + 1;
    const closingNo = `HCLS-${today.replace(/-/g, '')}-${String(todayCount).padStart(2, '0')}`;
    const closedAtStr = formatTimestamp();
    const closedBy = (closeForm.closedBy || staffName).trim().slice(0, 120) || staffName;
    const collectedBy = (closeForm.collectedBy || staffName).trim().slice(0, 120) || staffName;
    const combinedRemarks = [closeDenomSummary, closeForm.remarks.trim()].filter(Boolean).join(' · ').slice(0, 400);

    const payload: Omit<HospitalCounterClosing, 'id' | 'createdBy'> = {
      closingNo,
      date: today,
      closedAtStr,
      closedAtMs: Date.now(),
      closedBy,
      collectedBy,
      openingFloat: liveCounter.openingFloat,
      opCashIn: liveCounter.opCashIn,
      opDigitalIn: liveCounter.opDigitalIn,
      labCashIn: liveCounter.labCashIn,
      labDigitalIn: liveCounter.labDigitalIn,
      procBedCashIn: liveCounter.procBedCashIn,
      procBedDigitalIn: liveCounter.procBedDigitalIn,
      expensesCashOut: liveCounter.expensesCashOut,
      expensesDigitalOut: liveCounter.expensesDigitalOut,
      changeInCashIn: liveCounter.changeInCashIn,
      changeInDigitalIn: liveCounter.changeInDigitalIn,
      cumOpCashToday: liveCounter.cumOpCashToday,
      cumOpDigitalToday: liveCounter.cumOpDigitalToday,
      cumLabCashToday: liveCounter.cumLabCashToday,
      cumLabDigitalToday: liveCounter.cumLabDigitalToday,
      cumProcBedCashToday: liveCounter.cumProcBedCashToday,
      cumProcBedDigitalToday: liveCounter.cumProcBedDigitalToday,
      cumHospitalExpCashToday: liveCounter.cumHospitalExpCashToday,
      cumHospitalExpDigitalToday: liveCounter.cumHospitalExpDigitalToday,
      cumHospitalChangeInCashToday: liveCounter.cumHospitalChangeInCashToday,
      cumHospitalChangeInDigitalToday: liveCounter.cumHospitalChangeInDigitalToday,
      expectedCash: liveCounter.cashInCounter,
      collectedCash: closeCollectedNum,
      remainingFloat: closeRemainingFloat,
      digitalTotal: liveCounter.digitalTotal,
      ...(combinedRemarks ? { remarks: combinedRemarks } : {}),
    };

    setClosingCounter(true);
    try {
      await onCloseCounter(payload);
      if (sendWhatsApp) {
        const msg = [
          '🏥 *HOSPITAL COUNTER CLOSED & CASH COLLECTED* (OP · Lab · Proc/Bed)',
          `🧾 Closing No: ${closingNo}`,
          `📅 Date & Time: ${closedAtStr}`,
          `🧑‍⚕️ Closed By: ${closedBy}`,
          `🤝 Collected By: ${collectedBy}`,
          `💵 Opening Float: ${formatCurrency(liveCounter.openingFloat)}`,
          `🩺 OP Collection: Cash ${formatCurrency(liveCounter.opCashIn)} · Online ${formatCurrency(liveCounter.opDigitalIn)}`,
          `🧪 Lab Collection: Cash ${formatCurrency(liveCounter.labCashIn)} · Online ${formatCurrency(liveCounter.labDigitalIn)}`,
          `🛏️ Proc/Bed Collection: Cash ${formatCurrency(liveCounter.procBedCashIn)} · Online ${formatCurrency(liveCounter.procBedDigitalIn)}`,
          `💸 Hospital Expenses: Cash ${formatCurrency(liveCounter.expensesCashOut)} · Online ${formatCurrency(liveCounter.expensesDigitalOut)}`,
          ...(liveCounter.changeInCashIn > 0 || liveCounter.changeInDigitalIn > 0
            ? [`🔁 Change In Added: Cash +${formatCurrency(liveCounter.changeInCashIn)} · Online +${formatCurrency(liveCounter.changeInDigitalIn)}`]
            : []),
          `🏦 Expected Cash In Counter: ${formatCurrency(liveCounter.cashInCounter)}`,
          `📱 Net Online (UPI/Card/Bank): ${formatCurrency(liveCounter.digitalTotal)}`,
          `✅ *Cash Collected: ${formatCurrency(closeCollectedNum)}*`,
          `💵 *Remaining Float In Counter: ${formatCurrency(closeRemainingFloat)}*`,
          ...(closeForm.remarks.trim() ? [`📝 Remarks: ${closeForm.remarks.trim()}`] : []),
        ].join('\n');
        navigator.clipboard?.writeText(msg).catch(() => {});
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      }
      setCloseCounterOpen(false);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to close hospital counter.');
    } finally {
      setClosingCounter(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Hospital Billing & Counter Close"
        subtitle="OP, Lab & Proc/Bed invoicing, hospital expenses, and counter cash collection (Pharmacy billing excluded)"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onCloseCounter && (canCreate || canEdit) && (
              <button
                type="button"
                onClick={openCloseCounterModal}
                className={btnSecondaryCls}
                title="Collect cash and close OP / Lab / Proc-Bed counter"
              >
                <Lock className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                Close &amp; Collect Counter
                <span className="font-mono text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                  ({formatCurrency(liveCounter.cashInCounter)})
                </span>
              </button>
            )}
            {canCreate && (
              <>
                <button
                  onClick={openExpenseModal}
                  className={tab === 'expenses' ? btnPrimaryCls : btnSecondaryCls}
                >
                  <Wallet className="w-4 h-4" /> Record Expense
                </button>
                <button
                  onClick={() => {
                    setPatientId('');
                    setItemDesc('');
                    setItemAmt(0);
                    setDiscountMode('amount');
                    setDiscountValue(0);
                    setGstPct(0);
                    setPaymentState(INITIAL_PAYMENT_STATE);
                    setModalOpen(true);
                  }}
                  className={tab === 'invoices' ? btnPrimaryCls : btnSecondaryCls}
                >
                  <Plus className="w-4 h-4" /> Create Invoice
                </button>
              </>
            )}
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex items-center gap-6 border-b border-[#E2E8F0] dark:border-[#1E293B] overflow-x-auto">
        <button
          onClick={() => setTab('invoices')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'invoices'
              ? 'border-[#0F766E] text-[#0F766E] dark:text-[#2DD4BF]'
              : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
          }`}
        >
          OP / Lab / Proc-Bed Invoices{' '}
          <span className="ml-1 font-mono text-xs text-[#94A3B8] tabular-nums">{hospitalInvoices.length}</span>
        </button>
        <button
          onClick={() => setTab('expenses')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'expenses'
              ? 'border-[#0F766E] text-[#0F766E] dark:text-[#2DD4BF]'
              : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
          }`}
        >
          Hospital Expenses{' '}
          <span className="ml-1 font-mono text-xs text-[#94A3B8] tabular-nums">{hospitalExpenses.length}</span>
        </button>
        <button
          onClick={() => setTab('closings')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'closings'
              ? 'border-[#0F766E] text-[#0F766E] dark:text-[#2DD4BF]'
              : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
          }`}
        >
          Counter Closings{' '}
          <span className="ml-1 font-mono text-xs text-[#94A3B8] tabular-nums">{hospitalCounterClosings.length}</span>
        </button>
      </div>

      {/* Live Counter Strip for OP, Lab, Proc/Bed & Hospital Expenses (Current Shift) */}
      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Hospital Shift Counter (OP · Lab · Proc/Bed − Hospital Expenses)
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              Separate from Pharmacy sales &amp; Distributor payments · Opening Float:{' '}
              <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(liveCounter.openingFloat)}</span>
            </div>
          </div>
          {onCloseCounter && (canCreate || canEdit) && (
            <button
              type="button"
              onClick={openCloseCounterModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0F766E] hover:bg-[#0D5F58] text-white cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Close &amp; Collect Counter
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] p-3">
            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-medium">OP Counter (Shift)</div>
            <div className="text-base font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5 tabular-nums">
              {formatCurrency(liveCounter.opCashIn + liveCounter.opDigitalIn)}
            </div>
            <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] mt-1">
              Cash {formatCurrency(liveCounter.opCashIn)} · Online {formatCurrency(liveCounter.opDigitalIn)}
            </div>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] p-3">
            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-medium">Lab Counter (Shift)</div>
            <div className="text-base font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5 tabular-nums">
              {formatCurrency(liveCounter.labCashIn + liveCounter.labDigitalIn)}
            </div>
            <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] mt-1">
              Cash {formatCurrency(liveCounter.labCashIn)} · Online {formatCurrency(liveCounter.labDigitalIn)}
            </div>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] p-3">
            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-medium">Proc / Bed Counter (Shift)</div>
            <div className="text-base font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5 tabular-nums">
              {formatCurrency(liveCounter.procBedCashIn + liveCounter.procBedDigitalIn)}
            </div>
            <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] mt-1">
              Cash {formatCurrency(liveCounter.procBedCashIn)} · Online {formatCurrency(liveCounter.procBedDigitalIn)}
            </div>
          </div>
          <div className="rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-[#ECFDF5] dark:bg-[#059669]/15 p-3">
            <div className="text-[11px] text-[#047857] dark:text-[#34D399] font-semibold">Net Cash In Counter</div>
            <div className={`text-base font-mono font-bold mt-0.5 tabular-nums ${liveCounter.cashInCounter < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#047857] dark:text-[#34D399]'}`}>
              {formatCurrency(liveCounter.cashInCounter)}
            </div>
            <div className="text-[11px] font-mono text-[#065F46] dark:text-[#6EE7B7] mt-1">
              {liveCounter.changeInCashIn > 0 ? `Chg In: +${formatCurrency(liveCounter.changeInCashIn)} · ` : ''}
              Exp Cash: -{formatCurrency(liveCounter.expensesCashOut)} · Net Online: {formatCurrency(liveCounter.digitalTotal)}
            </div>
          </div>
        </div>
      </div>

      {tab === 'invoices' ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <SummaryCard label="Total Billed (OP/Lab/Proc)" value={formatCurrency(summary.totalBilled)} />
            <SummaryCard label="Total Collected" value={formatCurrency(summary.totalCollected)} accent />
            <SummaryCard label="Today's Net Collection" value={formatCurrency(summary.todayCollection)} />
            <SummaryCard label="Outstanding Dues" value={formatCurrency(summary.totalDue)} danger={summary.totalDue > 0} />
          </div>

          {hospitalInvoices.length === 0 ? (
            <EmptyState icon={<Receipt className="w-5 h-5" />} title="No hospital invoices created" description="Generate invoices for consultations, labs, admissions, and procedures." />
          ) : (
            <div className="space-y-3">
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={invQuery}
                  onChange={(e) => setInvQuery(e.target.value)}
                  placeholder="Search invoice by patient name, phone, ID, or invoice no..."
                  className={`${inputCls} pl-9 pr-8`}
                />
                {invQuery && (
                  <button
                    type="button"
                    onClick={() => setInvQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#475569] dark:hover:text-[#E2E8F0] cursor-pointer"
                    aria-label="Clear invoice search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                        <th className="py-2.5 px-5 font-medium">Invoice / Date</th>
                        <th className="py-2.5 px-4 font-medium">Patient</th>
                        <th className="py-2.5 px-4 font-medium">Category</th>
                        <th className="py-2.5 px-4 font-medium text-right">Total</th>
                        <th className="py-2.5 px-4 font-medium text-right">Paid</th>
                        <th className="py-2.5 px-4 font-medium text-right">Balance</th>
                        <th className="py-2.5 px-4 font-medium">Status</th>
                        <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredInvoices.length === 0 ? (
                        <tr><td colSpan={8} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No invoices match &ldquo;{invQuery}&rdquo;.</td></tr>
                      ) : filteredInvoices.map((inv) => {
                      const paymentCount = inv.paymentHistory?.filter((p) => p.type !== 'Refund').length || 0;
                      return (
                        <tr key={inv.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                          <td className="py-3 px-5 font-mono text-xs tabular-nums">
                            <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{inv.invoiceNo}</div>
                            <div className="text-[#94A3B8]">{inv.date}</div>
                          </td>
                          <td className="py-3 px-4">
                            <button onClick={() => onOpenPatient(inv.patientId)} className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer">
                              {inv.patientName}
                            </button>
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{inv.paymentMode || 'Cash'} · {inv.cashierName || 'Desk'}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{inv.category}</td>
                          <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">{formatCurrency(inv.totalAmount)}</td>
                          <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-[#15803D] dark:text-[#4ADE80]">{formatCurrency(inv.paidAmount)}</td>
                          <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-medium">{formatCurrency(inv.balanceDue)}</td>
                          <td className="py-3 px-4">
                            <StatusText status={inv.paymentStatus} />
                            {paymentCount > 1 && (
                              <div className="text-[10px] text-[#94A3B8] font-mono tabular-nums mt-0.5">{paymentCount} receipts</div>
                            )}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <div className="inline-flex items-center gap-1">
                              {canEdit && inv.balanceDue > 0.01 && !['Cancelled', 'Refunded'].includes(inv.paymentStatus) && (
                                <button onClick={() => { setPayInv(inv); setPayState(createInitialDueCollectionState(inv.balanceDue, 'Cash')); }} className={btnGhostCls}>
                                  <CreditCard className="w-3.5 h-3.5" /> Pay
                                </button>
                              )}
                              <button type="button" onClick={() => printInvoicePdf(inv)} className={btnGhostCls} title="Print Bill">
                                <Printer className="w-3.5 h-3.5" /> Print
                              </button>
                              <button type="button" onClick={() => downloadInvoicePdf(inv)} className={btnGhostCls} title="Download PDF">
                                <Download className="w-3.5 h-3.5" /> PDF
                              </button>
                              {canApprove && inv.paidAmount > 0 && !['Cancelled', 'Refunded'].includes(inv.paymentStatus) && (
                                <button
                                  onClick={() => {
                                    setRefundInv(inv);
                                    setRefundAmt(inv.paidAmount);
                                    setRefundMode(inv.paymentMode && EXPENSE_MODES.includes(inv.paymentMode as Expense['paymentMode']) ? inv.paymentMode : 'Cash');
                                    setRefundReason('');
                                  }}
                                  className="px-2 py-1 text-xs text-[#D97706] dark:text-[#FBBF24] hover:bg-amber-50 dark:hover:bg-[#D97706]/25 rounded cursor-pointer inline-flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3 h-3" /> Refund
                                </button>
                              )}
                              {canApprove && !['Cancelled', 'Refunded'].includes(inv.paymentStatus) && (
                                <button onClick={() => onCancelInvoice(inv)} className="px-2 py-1 text-xs text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded cursor-pointer">
                                  Cancel
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            </div>
          )}
        </>
      ) : tab === 'expenses' ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <SummaryCard label="Total Hospital Expenses" value={formatCurrency(expenseSummary.total)} danger={expenseSummary.total > 0} />
            <SummaryCard label="Today's Hospital Expenses" value={formatCurrency(expenseSummary.todayTotal)} />
            <SummaryCard label="Cash Outflow" value={formatCurrency(expenseSummary.cashOut)} />
            <SummaryCard label="PhonePe / DMK Outflow" value={formatCurrency(expenseSummary.digitalOut)} />
          </div>

          {/* Filters */}
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-3 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={expQuery}
                onChange={(e) => setExpQuery(e.target.value)}
                placeholder="Search voucher, description, vendor, ref..."
                className={`${inputCls} pl-8 py-1.5`}
              />
            </div>
            <select
              value={expFilterCategory}
              onChange={(e) => setExpFilterCategory(e.target.value)}
              className={`${inputCls} w-auto py-1.5`}
            >
              <option value="All">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={expFilterDate}
                onChange={(e) => setExpFilterDate(e.target.value)}
                className={`${inputCls} w-auto py-1.5 font-mono text-xs`}
              />
              {expFilterDate && (
                <button
                  onClick={() => setExpFilterDate('')}
                  className="p-1.5 text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer"
                  title="Clear date filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredExpenses.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              title={hospitalExpenses.length === 0 ? 'No hospital expenses recorded yet' : 'No matching hospital expenses'}
              description="Track hospital utility bills, lab reagents, salaries, generator diesel, and petty cash vouchers (Pharmacy expenses & distributor payments are tracked inside Pharmacy)."
            />
          ) : (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-5 font-medium">Voucher / Date</th>
                      <th className="py-2.5 px-4 font-medium">Category</th>
                      <th className="py-2.5 px-4 font-medium">Description / Vendor</th>
                      <th className="py-2.5 px-4 font-medium">Mode / Ref</th>
                      <th className="py-2.5 px-4 font-medium">Recorded By</th>
                      <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                      {canDeleteExpense && <th className="py-2.5 px-5 font-medium text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExpenses.map((exp) => (
                      <tr key={exp.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                        <td className="py-3 px-5 font-mono text-xs tabular-nums">
                          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{exp.voucherNo}</div>
                          <div className="text-[#94A3B8]">{exp.date}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{exp.category}</td>
                        <td className="py-3 px-4">
                          <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{exp.description}</div>
                          {(exp.vendor || exp.notes) && (
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              {[exp.vendor, exp.notes].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                          <div>{exp.paymentMode}</div>
                          {exp.referenceNo && <div className="text-[11px] font-mono text-[#94A3B8]">{exp.referenceNo}</div>}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#64748B] dark:text-[#94A3B8]">{exp.paidBy || 'Accounts'}</td>
                        <td className="py-3 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#DC2626] dark:text-[#F87171]">
                          {formatCurrency(exp.amount)}
                        </td>
                        {canDeleteExpense && (
                          <td className="py-3 px-5 text-right">
                            <button
                              onClick={() => onDeleteExpense(exp.id)}
                              className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded cursor-pointer"
                              title="Delete expense voucher"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-5 py-3 bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span className="font-mono tabular-nums">{filteredExpenses.length} voucher(s)</span>
                <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                  Filtered Total: {formatCurrency(filteredExpenses.reduce((s, e) => s + e.amount, 0))}
                </span>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Hospital Counter Closings (OP · Lab · Proc/Bed &amp; Expenses)</h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Immutable cash handover records separate from Pharmacy counter closings</p>
            </div>
            {onCloseCounter && (canCreate || canEdit) && (
              <button type="button" onClick={openCloseCounterModal} className={btnPrimaryCls}>
                <Lock className="w-4 h-4" /> Close &amp; Collect Now
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2.5 px-5 font-medium">Closing No</th>
                  <th className="py-2.5 px-4 font-medium">Date &amp; Time</th>
                  <th className="py-2.5 px-4 font-medium">Closed / Collected By</th>
                  <th className="py-2.5 px-4 font-medium text-right">OP (Cash/Onl)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Lab (Cash/Onl)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Proc/Bed (Cash/Onl)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Exp Cash</th>
                  <th className="py-2.5 px-4 font-medium text-right">Collected Cash</th>
                  <th className="py-2.5 px-5 font-medium text-right">Float Left</th>
                </tr>
              </thead>
              <tbody>
                {sortedClosings.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                      No hospital counter closings recorded yet.
                    </td>
                  </tr>
                ) : (
                  sortedClosings.map((c) => (
                    <tr key={c.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                      <td className="py-2.5 px-5 font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9]">{c.closingNo}</td>
                      <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{c.closedAtStr}</td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{c.closedBy}</div>
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">→ {c.collectedBy}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums">
                        {formatCurrency(c.opCashIn)} / {formatCurrency(c.opDigitalIn)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums">
                        {formatCurrency(c.labCashIn)} / {formatCurrency(c.labDigitalIn)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums">
                        {formatCurrency(c.procBedCashIn)} / {formatCurrency(c.procBedDigitalIn)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums text-[#DC2626] dark:text-[#F87171]">
                        -{formatCurrency(c.expensesCashOut)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#15803D] dark:text-[#4ADE80]">
                        {formatCurrency(c.collectedCash)}
                      </td>
                      <td className="py-2.5 px-5 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                        {formatCurrency(c.remainingFloat)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Invoice Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Hospital Invoice" maxWidth="max-w-lg">
        {(() => {
          const sub = Number(itemAmt) || 0;
          const discountAmt = computeDiscountAmount(sub, discountMode, discountValue);
          const taxable = Math.max(0, sub - discountAmt);
          const gst = Number((taxable * ((Number(gstPct) || 0) / 100)).toFixed(2));
          const total = Math.round(taxable + gst);
          const resolved = resolvePaymentSummary(total, paymentState);

          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const p = patients.find((x) => x.id === patientId);
                if (!p) return;
                const date = todayStr();
                await onCreateInvoice({
                  invoiceNo: `INV-${new Date().getFullYear()}-${String(invoices.length + 1).padStart(3, '0')}`,
                  patientId: p.id,
                  patientName: p.fullName,
                  category,
                  items: [{ name: itemDesc || category, qty: 1, unitPrice: sub, gstPercent: gstPct, amount: sub }],
                  subtotal: sub,
                  discount: discountAmt,
                  ...(discountAmt > 0 ? { discountType: discountMode, discountValue } : {}),
                  gstAmount: gst,
                  depositApplied: 0,
                  totalAmount: total,
                  paidAmount: resolved.paidNow,
                  balanceDue: resolved.dueAfter,
                  paymentMode: resolved.paymentModeLabel,
                  ...(resolved.splitPayments.length > 0 ? { splitPayments: resolved.splitPayments } : {}),
                  paymentStatus: resolved.paymentStatus,
                  paymentHistory: resolved.buildHistory(date, staffName, 'Initial'),
                  cashierName: staffName,
                  date,
                });
                setModalOpen(false);
              }}
              className="space-y-3.5"
            >
              <Field label="Patient (Search by Name, Phone, or ID)" required>
                <PatientSearchPicker
                  patients={patients}
                  value={patientId}
                  onChange={setPatientId}
                  autoFocus
                />
              </Field>
              <Field label="Billing Category">
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Description" required>
                <input required value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} placeholder="Service or procedure details" className={inputCls} />
              </Field>
              <div className="grid grid-cols-3 gap-3 items-start">
                <Field label="Amount (INR)" required>
                  <input type="number" min={0} step="any" required value={itemAmt} onChange={(e) => setItemAmt(Number(e.target.value))} className={`${inputCls} font-mono`} />
                </Field>
                <DiscountInput
                  label="Discount"
                  subtotal={sub}
                  mode={discountMode}
                  value={discountValue}
                  onModeChange={setDiscountMode}
                  onValueChange={setDiscountValue}
                />
                <Field label="GST %">
                  <input type="number" min={0} max={28} step="any" value={gstPct} onChange={(e) => setGstPct(Number(e.target.value))} className={`${inputCls} font-mono`} />
                </Field>
              </div>
              <div className="rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                <span className="text-[#64748B] dark:text-[#94A3B8]">
                  Sub: {formatCurrency(sub)}
                  {discountAmt > 0 ? ` · Disc: -${formatCurrency(discountAmt)}` : ''}
                  {gst > 0 ? ` · GST: ${formatCurrency(gst)}` : ''}
                </span>
                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Net Payable: {formatCurrency(total)}</span>
              </div>
              <PaymentModeFields
                totalDue={total}
                state={paymentState}
                onChange={setPaymentState}
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>Cancel</button>
                <button type="submit" disabled={!patientId} className={btnPrimaryCls}>Generate Invoice</button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Collect Due Payment Modal */}
      <Modal open={Boolean(payInv)} onClose={() => setPayInv(null)} title={`Collect Payment · ${payInv?.invoiceNo || ''}`} maxWidth="max-w-lg">
        {payInv && (() => {
          const resolvedDue = resolveDueCollection(payInv.balanceDue || 0, payState);
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span>Invoice Date: <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">{payInv.date}</span></span>
                <span>
                  Balance Due:{' '}
                  <span className="font-mono font-semibold text-[#DC2626] dark:text-[#F87171]">{formatCurrency(payInv.balanceDue || 0)}</span>
                </span>
              </div>
              <DueCollectionFields
                totalDue={payInv.balanceDue || 0}
                state={payState}
                onChange={setPayState}
              />
              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <button onClick={() => setPayInv(null)} className={btnSecondaryCls}>Cancel</button>
                <button
                  onClick={async () => {
                    if (resolvedDue.collected > 0 && !resolvedDue.isOver) {
                      const safeAmt = Number(Math.min(payInv.balanceDue, resolvedDue.collected).toFixed(2));
                      await onRecordPayment(payInv, safeAmt, resolvedDue.modeLabel, resolvedDue.splitEntries);
                      setPayInv(null);
                    }
                  }}
                  disabled={resolvedDue.collected <= 0 || resolvedDue.isOver}
                  className={btnPrimaryCls}
                >
                  Record Receipt
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Refund Invoice Modal */}
      <Modal open={Boolean(refundInv)} onClose={() => setRefundInv(null)} title={`Refund Invoice · ${refundInv?.invoiceNo || ''}`} maxWidth="max-w-sm">
        <div className="space-y-4">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Paid amount on <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">{refundInv?.invoiceNo}</span>:{' '}
            <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(refundInv?.paidAmount || 0)}</span>
          </div>
          <Field label="Refund Amount (INR)">
            <input type="number" min={1} max={refundInv?.paidAmount || 0} value={refundAmt} onChange={(e) => setRefundAmt(Number(e.target.value))} className={inputCls} />
          </Field>
          <Field label="Refund Mode">
            <select value={refundMode} onChange={(e) => setRefundMode(e.target.value)} className={inputCls}>
              {EXPENSE_MODES.map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Reason (optional)">
            <input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="Duplicate charge, cancelled test, etc." className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2">
            <button onClick={() => setRefundInv(null)} className={btnSecondaryCls}>Cancel</button>
            <button
              onClick={async () => {
                if (refundInv && refundAmt > 0) await onRefundInvoice(refundInv, refundAmt, refundMode, refundReason);
                setRefundInv(null);
              }}
              className="px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-medium cursor-pointer"
            >
              Confirm Refund
            </button>
          </div>
        </div>
      </Modal>

      {/* Record Hospital Expense Modal */}
      <Modal open={expModalOpen} onClose={() => setExpModalOpen(false)} title="Record Hospital Expense" maxWidth="max-w-lg">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (expAmount <= 0 || !expDesc.trim()) return;
            await onCreateExpense({
              voucherNo: `EXP-${new Date().getFullYear()}-${String(expenses.length + 1).padStart(3, '0')}`,
              date: expDate || todayStr(),
              category: expCategory,
              description: expDesc.trim(),
              ...(expVendor.trim() ? { vendor: expVendor.trim() } : {}),
              amount: Number(expAmount),
              paymentMode: expMode,
              ...(expRef.trim() ? { referenceNo: expRef.trim() } : {}),
              paidBy: staffName,
              ...(expNotes.trim() ? { notes: expNotes.trim() } : {}),
              counterType: 'hospital',
              entryType: 'hospital_expense',
            });
            setExpModalOpen(false);
            setTab('expenses');
          }}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Expense Date" required>
              <input type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} className={`${inputCls} font-mono text-xs`} />
            </Field>
            <Field label="Category" required>
              <select value={expCategory} onChange={(e) => setExpCategory(e.target.value)} className={inputCls}>
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Description" required>
            <input required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="e.g. Monthly electricity bill, HbA1c reagent kit, generator diesel" className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vendor / Payee">
              <input value={expVendor} onChange={(e) => setExpVendor(e.target.value)} placeholder="Optional payee name" className={inputCls} />
            </Field>
            <Field label="Amount (INR)" required>
              <input type="number" min={1} step="0.01" required value={expAmount || ''} onChange={(e) => setExpAmount(Number(e.target.value))} placeholder="0" className={`${inputCls} font-mono`} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment Mode" required>
              <select value={expMode} onChange={(e) => setExpMode(e.target.value as Expense['paymentMode'])} className={inputCls}>
                {EXPENSE_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Bill / UTR / Ref No">
              <input value={expRef} onChange={(e) => setExpRef(e.target.value)} placeholder="Optional ref number" className={`${inputCls} font-mono text-xs`} />
            </Field>
          </div>
          <Field label="Notes">
            <input value={expNotes} onChange={(e) => setExpNotes(e.target.value)} placeholder="Optional remark" className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setExpModalOpen(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" className={btnPrimaryCls}>Save Hospital Expense</button>
          </div>
        </form>
      </Modal>

      {/* Close Hospital Counter & Collect Cash Modal */}
      <Modal
        open={closeCounterOpen}
        onClose={() => {
          if (!closingCounter) setCloseCounterOpen(false);
        }}
        title="Close & Collect Hospital Counter"
        subtitle="Combined shift close for OP, Lab, Proc/Bed & Hospital Expenses (Pharmacy excluded)"
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden text-xs">
            <table className="w-full">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-[#64748B] dark:text-[#94A3B8] text-left">
                  <th className="py-2 px-3 font-medium">Counter Head (Shift)</th>
                  <th className="py-2 px-3 font-medium text-right">Cash</th>
                  <th className="py-2 px-3 font-medium text-right">PhonePe / DMK</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B] font-mono tabular-nums">
                <tr>
                  <td className="py-2 px-3 font-sans text-[#475569] dark:text-[#CBD5E1]">Opening Float (Carried Forward)</td>
                  <td className="py-2 px-3 text-right">{formatCurrency(liveCounter.openingFloat)}</td>
                  <td className="py-2 px-3 text-right text-[#94A3B8]">—</td>
                </tr>
                <tr>
                  <td className="py-2 px-3 font-sans font-medium text-[#0F172A] dark:text-[#F1F5F9]">OP (Consultations &amp; Reg.)</td>
                  <td className="py-2 px-3 text-right text-[#047857] dark:text-[#34D399]">+{formatCurrency(liveCounter.opCashIn)}</td>
                  <td className="py-2 px-3 text-right text-[#4338CA] dark:text-[#A5B4FC]">+{formatCurrency(liveCounter.opDigitalIn)}</td>
                </tr>
                <tr>
                  <td className="py-2 px-3 font-sans font-medium text-[#0F172A] dark:text-[#F1F5F9]">Lab (Diagnostics)</td>
                  <td className="py-2 px-3 text-right text-[#047857] dark:text-[#34D399]">+{formatCurrency(liveCounter.labCashIn)}</td>
                  <td className="py-2 px-3 text-right text-[#4338CA] dark:text-[#A5B4FC]">+{formatCurrency(liveCounter.labDigitalIn)}</td>
                </tr>
                <tr>
                  <td className="py-2 px-3 font-sans font-medium text-[#0F172A] dark:text-[#F1F5F9]">Proc / Bed (IP &amp; Procedures)</td>
                  <td className="py-2 px-3 text-right text-[#047857] dark:text-[#34D399]">+{formatCurrency(liveCounter.procBedCashIn)}</td>
                  <td className="py-2 px-3 text-right text-[#4338CA] dark:text-[#A5B4FC]">+{formatCurrency(liveCounter.procBedDigitalIn)}</td>
                </tr>
                {(liveCounter.changeInCashIn > 0 || liveCounter.changeInDigitalIn > 0) && (
                  <tr>
                    <td className="py-2 px-3 font-sans font-medium text-[#047857] dark:text-[#34D399]">Change In Added (Lab / OPD / Hosp)</td>
                    <td className="py-2 px-3 text-right text-[#047857] dark:text-[#34D399]">+{formatCurrency(liveCounter.changeInCashIn)}</td>
                    <td className="py-2 px-3 text-right text-[#047857] dark:text-[#34D399]">+{formatCurrency(liveCounter.changeInDigitalIn)}</td>
                  </tr>
                )}
                <tr>
                  <td className="py-2 px-3 font-sans font-medium text-[#DC2626] dark:text-[#F87171]">Hospital Expenses Out</td>
                  <td className="py-2 px-3 text-right text-[#DC2626] dark:text-[#F87171]">-{formatCurrency(liveCounter.expensesCashOut)}</td>
                  <td className="py-2 px-3 text-right text-[#DC2626] dark:text-[#F87171]">-{formatCurrency(liveCounter.expensesDigitalOut)}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-[#ECFDF5] dark:bg-[#059669]/15 border-t border-[#A7F3D0] dark:border-[#059669]/50 font-mono font-semibold">
                  <td className="py-2.5 px-3 font-sans text-[#047857] dark:text-[#34D399]">Net Counter Balance</td>
                  <td className="py-2.5 px-3 text-right text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(liveCounter.cashInCounter)}</td>
                  <td className="py-2.5 px-3 text-right text-[#4338CA] dark:text-[#A5B4FC]">{formatCurrency(liveCounter.digitalTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Closed By (Counter Staff)">
              <input
                value={closeForm.closedBy}
                maxLength={120}
                onChange={(e) => setCloseForm((prev) => ({ ...prev, closedBy: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Cash Collected By">
              <input
                value={closeForm.collectedBy}
                maxLength={120}
                onChange={(e) => setCloseForm((prev) => ({ ...prev, collectedBy: e.target.value }))}
                placeholder="Manager / Doctor / Owner name"
                className={inputCls}
              />
            </Field>
          </div>

          <CashDenominationCounter
            expectedCash={liveCounter.cashInCounter}
            onApplyCountedCash={(countedTotal, summaryText) => {
              setCloseDenomSummary(summaryText);
              setCloseForm((prev) => ({
                ...prev,
                collectedCash: String(Math.max(0, countedTotal)),
              }));
            }}
            onChange={(_total, summaryText, hasCounts) => {
              setCloseDenomSummary(hasCounts ? summaryText : '');
            }}
          />

          <div className="p-3.5 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#047857] dark:text-[#34D399]">Expected Cash In Counter:</span>
              <span className="text-base font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {formatCurrency(liveCounter.cashInCounter)}
              </span>
            </div>
            <Field label="Cash Collected (Handover Amount ₹)">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={closeForm.collectedCash}
                  onChange={(e) => setCloseForm((prev) => ({ ...prev, collectedCash: e.target.value }))}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() =>
                    setCloseForm((prev) => ({
                      ...prev,
                      collectedCash: String(Math.max(0, liveCounter.cashInCounter)),
                    }))
                  }
                  className="px-2.5 py-2 text-xs font-medium rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-white dark:bg-[#111827] text-[#047857] dark:text-[#34D399] hover:bg-[#D1FAE5] dark:hover:bg-[#059669]/35 whitespace-nowrap cursor-pointer"
                >
                  Collect Full
                </button>
              </div>
            </Field>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-[#A7F3D0] dark:border-[#059669]/50">
              <span className="text-[#047857] dark:text-[#34D399] font-medium">Remaining Float Left In Counter:</span>
              <span className={`font-mono font-semibold ${closeRemainingFloat < 0 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                {formatCurrency(closeRemainingFloat)}
              </span>
            </div>
          </div>

          <Field label="Remarks (Optional)">
            <input
              value={closeForm.remarks}
              maxLength={400}
              onChange={(e) => setCloseForm((prev) => ({ ...prev, remarks: e.target.value }))}
              placeholder="Shift handover note..."
              className={inputCls}
            />
          </Field>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={closingCounter}
              onClick={() => setCloseCounterOpen(false)}
              className={btnGhostCls}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={closingCounter}
              onClick={() => handleConfirmCloseCounter(false)}
              className={btnPrimaryCls}
            >
              <Lock className="w-3.5 h-3.5" />
              {closingCounter ? 'Closing...' : 'Save & Close Counter'}
            </button>
            <button
              type="button"
              disabled={closingCounter}
              onClick={() => handleConfirmCloseCounter(true)}
              className={btnSecondaryCls}
            >
              <Send className="w-3.5 h-3.5" />
              Close &amp; Send WhatsApp
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function SummaryCard({ label, value, accent, danger }: { label: string; value: string; accent?: boolean; danger?: boolean }) {
  return (
    <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
      <div className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-2">{label}</div>
      <div className={`text-xl font-mono font-semibold tabular-nums ${danger ? 'text-[#DC2626] dark:text-[#F87171]' : accent ? 'text-[#0F766E] dark:text-[#2DD4BF]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
        {value}
      </div>
    </div>
  );
}
