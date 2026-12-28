import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Download,
  Upload,
  FileSpreadsheet,
  AlertTriangle,
  RotateCcw,
  Printer,
  ClipboardCheck,
  Wallet,
  Pencil,
  Banknote,
  Smartphone,
  Clock,
  IndianRupee,
  CheckCircle2,
  CopyPlus,
  Users,
  Send,
  Copy,
  FileDown,
  Lock,
  CalendarRange,
  Truck,
  FileText,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import {
  Distributor,
  Expense,
  Invoice,
  LineItem,
  Medicine,
  Patient,
  PharmacyClosedRxState,
  PharmacyCounterClosing,
  PharmacyPurchase,
  PharmacySale,
  Prescription,
  SplitPayment,
  StockLog,
  isPharmacyOrDistributorExpense,
} from '../../lib/types';
import {
  DiscountInput,
  DiscountMode,
  computeDiscountAmount,
} from '../ui/DiscountInput';
import {
  DueCollectionFields,
  DueCollectionState,
  DueSplitResolvedEntry,
  createInitialDueCollectionState,
  resolveDueCollection,
} from '../ui/DueCollectionFields';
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
import { todayStr } from '../../lib/firebase';
import { readSetting, saveSetting } from '../../lib/dataService';
import {
  createPharmacySalePdfFile,
  downloadPharmacySalePdf,
  downloadPharmacySalesHistoryPdf,
  downloadPharmacyThermalPdf,
  printPharmacySalePdf,
  printPharmacySalesHistoryPdf,
  printCounterExpensesPdf,
  printLowStockReorderPdf,
} from '../../lib/pdf';
import { CashDenominationCounter } from '../ui/CashDenominationCounter';
import {
  Modal,
  ConfirmDialog,
  Field,
  StatusText,
  SectionHeader,
  inputCls,
  btnPrimaryCls,
  btnSecondaryCls,
  btnGhostCls,
  formatCurrency,
} from '../ui/Primitives';
import { PatientSearchPicker } from '../ui/PatientSearchPicker';
import {
  MedicineSearchPicker,
  cleanMedicineField,
  formatMedicineName,
  getMedicineCombination,
  matchMedicineQuery,
} from '../ui/MedicineSearchPicker';

type Tab = 'overview' | 'expenses' | 'pos' | 'inventory' | 'purchases' | 'distributors' | 'alerts' | 'sales' | 'audit' | 'staff';

export interface NewBatchPurchaseOptions {
  createNewBatch: boolean;
  batchNo: string;
  expiryDate: string;
  mfgDate?: string;
  purchasePrice: number;
  mrp?: number;
  sellingPrice?: number;
  boxNumber?: string;
  gstPercent?: number;
}

export interface SaleReturnPayload {
  isFullReturn: boolean;
  reason: string;
  refundAmount: number;
  updatedSalePatch: Partial<PharmacySale>;
  stockRestores: {
    medicineId: string;
    name: string;
    batchNo?: string;
    prevQty: number;
    newQty: number;
    newLooseQty?: number;
    returnUnitsLabel: string;
  }[];
}

interface Props {
  medicines: Medicine[];
  sales: PharmacySale[];
  purchases: PharmacyPurchase[];
  distributors: Distributor[];
  expenses?: Expense[];
  invoices?: Invoice[];
  patients: Patient[];
  prescriptions?: Prescription[];
  stockLogs: StockLog[];
  counterClosings?: PharmacyCounterClosing[];
  staffName: string;
  onSaveMedicine: (m: Partial<Medicine>, id?: string) => Promise<void>;
  onCreateSale: (
    sale: Omit<PharmacySale, 'id' | 'createdBy'>,
    stockUpdates: { id: string; newQty: number; newLooseQty?: number }[]
  ) => Promise<void>;
  onReturnSale: (sale: PharmacySale, payload: SaleReturnPayload) => Promise<void>;
  onCreatePurchase: (
    p: Omit<PharmacyPurchase, 'id' | 'createdBy'>,
    medId: string,
    addQty: number,
    newBatch?: NewBatchPurchaseOptions
  ) => Promise<void>;
  onAdjustStock: (med: Medicine, newQty: number, actionType: StockLog['actionType'], reason: string) => Promise<void>;
  onCloseCounter?: (closing: Omit<PharmacyCounterClosing, 'id' | 'createdBy'>) => Promise<void>;
  onCreateExpense?: (exp: Omit<Expense, 'id' | 'createdBy'>) => Promise<void>;
  onDeleteExpense?: (id: string) => Promise<void>;
  onSaveDistributor?: (d: Partial<Distributor>, id?: string) => Promise<void>;
  onAddDistributorBill?: (payload: DistributorBillPayload) => Promise<void>;
  onAddDistributorPayment?: (payload: DistributorPaymentPayload) => Promise<void>;
  onAddDistributorService?: (payload: DistributorServicePayload) => Promise<void>;
  onImportMedicines?: (rows: Record<string, unknown>[]) => Promise<void>;
  onDeleteMedicine?: (id: string) => Promise<void>;
  onRecordInvoicePayment?: (inv: Invoice, amount: number, mode: string, splitEntries?: DueSplitResolvedEntry[]) => Promise<void>;
  onCollectSaleDue?: (sale: PharmacySale, amount: number, mode: string, splitEntries?: DueSplitResolvedEntry[]) => Promise<void>;
  onNotify?: (message: string) => void;
  onError?: (message: string) => void;
  canCreate: boolean;
  canEdit: boolean;
  canDelete?: boolean;
  canExport?: boolean;
  canSeeFinance: boolean;
  initialTab?: Tab;
  initialFullScreen?: boolean;
  onTabChange?: (tab: Tab) => void;
  closedPendingRx?: PharmacyClosedRxState;
  onUpdateClosedPendingRx?: (next: PharmacyClosedRxState) => Promise<void>;
}

export function PharmacyView({
  medicines,
  sales,
  purchases,
  distributors,
  expenses = [],
  invoices = [],
  patients,
  prescriptions = [],
  closedPendingRx = { closedIds: [], clearedBeforeMs: 0 },
  onUpdateClosedPendingRx,
  stockLogs,
  counterClosings = [],
  staffName,
  onSaveMedicine,
  onCreateSale,
  onReturnSale,
  onCreatePurchase,
  onAdjustStock,
  onCloseCounter,
  onCreateExpense,
  onDeleteExpense,
  onSaveDistributor,
  onAddDistributorBill,
  onAddDistributorPayment,
  onAddDistributorService,
  onImportMedicines,
  onDeleteMedicine,
  onRecordInvoicePayment,
  onCollectSaleDue,
  onNotify,
  onError,
  canCreate,
  canEdit,
  canDelete = false,
  canExport = false,
  canSeeFinance,
  initialTab,
  initialFullScreen,
  onTabChange,
}: Props) {
  const [tab, setTabState] = useState<Tab>(initialTab || 'overview');
  const [posFullScreen, setPosFullScreen] = useState(Boolean(initialFullScreen));

  const setTab = (nextTab: Tab) => {
    setTabState(nextTab);
    onTabChange?.(nextTab);
  };

  useEffect(() => {
    if (initialTab) {
      setTabState(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialFullScreen !== undefined) {
      setPosFullScreen(initialFullScreen);
    }
  }, [initialFullScreen]);
  const [search, setSearch] = useState('');
  const [salesQuery, setSalesQuery] = useState('');
  const [salesPeriodMode, setSalesPeriodMode] = useState<'all' | 'day' | 'range' | 'month'>('all');
  const [salesDay, setSalesDay] = useState<string>(todayStr());
  const [salesFrom, setSalesFrom] = useState<string>(() => `${todayStr().slice(0, 7)}-01`);
  const [salesTo, setSalesTo] = useState<string>(todayStr());
  const [salesMonth, setSalesMonth] = useState<string>(() => todayStr().slice(0, 7));

  const salesPeriodLabel = useMemo(() => {
    if (salesPeriodMode === 'day') return salesDay ? `Date: ${salesDay}` : 'Specific Day';
    if (salesPeriodMode === 'range') {
      if (salesFrom && salesTo) return `Period: ${salesFrom} to ${salesTo}`;
      if (salesFrom) return `From: ${salesFrom}`;
      if (salesTo) return `Up to: ${salesTo}`;
      return 'Date Range';
    }
    if (salesPeriodMode === 'month') {
      if (salesMonth) {
        const [y, m] = salesMonth.split('-');
        const dt = new Date(Number(y), Number(m) - 1, 1);
        const label = Number.isNaN(dt.getTime())
          ? salesMonth
          : dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
        return `Month: ${label} (${salesMonth})`;
      }
      return 'Specific Month';
    }
    return 'All Dates';
  }, [salesPeriodMode, salesDay, salesFrom, salesTo, salesMonth]);

  const filteredSales = useMemo(() => {
    const q = salesQuery.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return sales
      .filter((s) => {
        const d = s.saleDate || '';
        if (salesPeriodMode === 'day' && salesDay && d !== salesDay) return false;
        if (salesPeriodMode === 'range') {
          if (salesFrom && d < salesFrom) return false;
          if (salesTo && d > salesTo) return false;
        }
        if (salesPeriodMode === 'month' && salesMonth && !d.startsWith(salesMonth)) return false;

        if (!q) return true;
        const pat = patients.find((p) => p.id === s.patientId);
        const hay = `${s.invoiceNo} ${s.patientName} ${s.saleDate} ${s.paymentMode} ${s.billingStaff || ''} ${pat?.patientCode || ''} ${pat?.uhid || ''} ${pat?.phone || ''} ${pat?.altPhone || ''} ${pat?.whatsapp || ''}`.toLowerCase();
        if (hay.includes(q)) return true;
        if (digits.length >= 2 && [pat?.phone, pat?.altPhone, pat?.whatsapp].some((ph) => (ph || '').replace(/\D/g, '').includes(digits))) return true;
        return false;
      })
      .sort((a, b) => (b.saleDate || '').localeCompare(a.saleDate || '') || (b.invoiceNo || '').localeCompare(a.invoiceNo || ''));
  }, [sales, salesQuery, salesPeriodMode, salesDay, salesFrom, salesTo, salesMonth, patients]);

  const filteredSalesSummary = useMemo(() => {
    let completed = 0;
    let returned = 0;
    let total = 0;
    let cash = 0;
    let upi = 0;
    let due = 0;
    for (const s of filteredSales) {
      if (s.status === 'Returned') {
        returned += 1;
        continue;
      }
      if (s.status === 'Cancelled') continue;
      completed += 1;
      total += Number(s.totalAmount || 0);
      const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount || 0);
      due += Math.max(0, (s.totalAmount || 0) - paid);
      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) {
          const amt = Number(sp.amount) || 0;
          if (amt <= 0) continue;
          const m = (sp.mode || '').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) upi += amt;
          else if (m !== 'credit' && m !== 'due' && m !== 'card' && m !== 'bank transfer' && m !== 'bank') cash += amt;
        }
      } else if (paid > 0) {
        const m = (s.paymentMode || 'Cash').toLowerCase();
        if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) upi += paid;
        else if (m !== 'credit' && m !== 'card' && m !== 'bank transfer' && m !== 'bank') cash += paid;
      }
    }
    return {
      completed,
      returned,
      total: Number(total.toFixed(2)),
      cash: Number(cash.toFixed(2)),
      upi: Number(upi.toFixed(2)),
      due: Number(due.toFixed(2)),
    };
  }, [filteredSales]);

  const pharmacyDistributors = useMemo(
    () => distributors.filter((d) => (d.distributorType || 'Pharmacy') !== 'Laboratory'),
    [distributors]
  );

  // Distributor modal inside Pharmacy
  const [distModal, setDistModal] = useState(false);
  const [editingDist, setEditingDist] = useState<Distributor | null>(null);
  const [distForm, setDistForm] = useState<Partial<Distributor>>({
    status: 'Active',
    paymentTerms: 'Net 30',
    openingBalance: 0,
    distributorType: 'Pharmacy',
  });
  const [billDist, setBillDist] = useState<Distributor | null>(null);
  const [payDist, setPayDist] = useState<Distributor | null>(null);
  const [serviceDist, setServiceDist] = useState<Distributor | null>(null);
  const [historyState, setHistoryState] = useState<{ dist: Distributor; tab: 'items' | 'bills' | 'payments' | 'services' } | null>(null);

  // POS cart
  const [cart, setCart] = useState<
    (LineItem & { maxQty: number; expired: boolean; packPrice: number; saleUnit: 'Pack' | 'Loose'; packSize: number })[]
  >([]);
  const [posPatientId, setPosPatientId] = useState('');
  const [posWalkIn, setPosWalkIn] = useState('Walk-in Customer');
  const [posDiscountMode, setPosDiscountMode] = useState<DiscountMode>('amount');
  const [posDiscountValue, setPosDiscountValue] = useState(0);
  const [posMode, setPosMode] = useState<PharmacySale['paymentMode']>('Cash');
  const [posPaid, setPosPaid] = useState<string>('');
  const [splitCash, setSplitCash] = useState<string>('');
  const [splitUpi, setSplitUpi] = useState<string>('');
  const [splitCard, setSplitCard] = useState<string>('');
  const [splitCredit, setSplitCredit] = useState<string>('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [posError, setPosError] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<PharmacySale | null>(null);
  const [savingSale, setSavingSale] = useState(false);
  const [loadedRxId, setLoadedRxId] = useState<string | null>(null);
  const [rxQueueOpen, setRxQueueOpen] = useState(true);
  const [rxQueueSearch, setRxQueueSearch] = useState('');
  const [localClosedRxState, setLocalClosedRxState] = useState<PharmacyClosedRxState>(closedPendingRx);
  useEffect(() => {
    setLocalClosedRxState(closedPendingRx);
  }, [closedPendingRx]);
  const [clearPendingRxConfirmOpen, setClearPendingRxConfirmOpen] = useState(false);
  const [clearingPendingRx, setClearingPendingRx] = useState(false);
  const [closingSingleRxId, setClosingSingleRxId] = useState<string | null>(null);
  const [rxLoadNotice, setRxLoadNotice] = useState<{
    rxNumber: string;
    loaded: number;
    missing: string[];
    clamped: string[];
  } | null>(null);
  const posPatientBoxRef = useRef<HTMLDivElement | null>(null);
  const posBarcodeInputRef = useRef<HTMLInputElement | null>(null);
  const [phmExpDateMode, setPhmExpDateMode] = useState<'all' | 'today' | 'month' | 'custom'>('all');
  const [phmExpFrom, setPhmExpFrom] = useState<string>(() => `${todayStr().slice(0, 7)}-01`);
  const [phmExpTo, setPhmExpTo] = useState<string>(todayStr());
  const [showAllPhmExp, setShowAllPhmExp] = useState(false);
  const [shiftDayDetailsOpen, setShiftDayDetailsOpen] = useState(true);
  const [expDistPickerOpen, setExpDistPickerOpen] = useState(false);
  const [expDistPickId, setExpDistPickId] = useState('');
  const [customerDuesModalOpen, setCustomerDuesModalOpen] = useState(false);
  const [customerDueSearch, setCustomerDueSearch] = useState('');
  const [collectingDueTarget, setCollectingDueTarget] = useState<
    | { kind: 'invoice'; invoice: Invoice; refNo: string; patientName: string; date: string; total: number; paid: number; due: number }
    | { kind: 'sale'; sale: PharmacySale; refNo: string; patientName: string; date: string; total: number; paid: number; due: number }
    | null
  >(null);
  const [duePayState, setDuePayState] = useState<DueCollectionState>(() => createInitialDueCollectionState(0));
  const [savingDuePay, setSavingDuePay] = useState(false);
  const [pendingSlhdscInvoice, setPendingSlhdscInvoice] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`pharmacy_pending_slhdsc_${todayStr()}`) || null;
    } catch {
      return null;
    }
  });

  const activeLastSale = useMemo(() => {
    if (lastSale) return lastSale;
    if (!pendingSlhdscInvoice) return null;
    return sales.find((s) => s.invoiceNo === pendingSlhdscInvoice) || null;
  }, [lastSale, pendingSlhdscInvoice, sales]);

  const isNewSaleLockedBySlhdsc = Boolean(pendingSlhdscInvoice);

  // Pharmacy Counter Staff Names (saved in settings/pharmacy-counter-staff)
  const [counterStaffNames, setCounterStaffNames] = useState<string[]>([]);
  const [newCounterStaffName, setNewCounterStaffName] = useState('');
  const [savingCounterStaff, setSavingCounterStaff] = useState(false);
  const [selectedBillingStaff, setSelectedBillingStaff] = useState<string>(staffName || '');

  useEffect(() => {
    let active = true;
    readSetting('pharmacy-counter-staff').then((res) => {
      if (!active || !res) return;
      const raw = Array.isArray(res.names) ? res.names : [];
      const cleaned = raw
        .map((n) => (typeof n === 'string' ? n.trim().slice(0, 80) : ''))
        .filter(Boolean)
        .slice(0, 50);
      setCounterStaffNames(cleaned);
      setSelectedBillingStaff((prev) =>
        cleaned.length > 0 ? (cleaned.includes(prev) ? prev : cleaned[0]) : prev || staffName
      );
    });
    return () => {
      active = false;
    };
  }, [staffName]);

  const persistCounterStaff = async (nextNames: string[]) => {
    setSavingCounterStaff(true);
    try {
      await saveSetting('pharmacy-counter-staff', { names: nextNames });
      setCounterStaffNames(nextNames);
      setSelectedBillingStaff((prev) =>
        nextNames.length > 0 ? (nextNames.includes(prev) ? prev : nextNames[0]) : staffName
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to save staff names.');
      throw err;
    } finally {
      setSavingCounterStaff(false);
    }
  };

  const handleAddCounterStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCounterStaffName.trim().slice(0, 80);
    if (!trimmed || savingCounterStaff) return;
    if (counterStaffNames.some((n) => n.toLowerCase() === trimmed.toLowerCase())) {
      onError?.(`"${trimmed}" is already added.`);
      return;
    }
    if (counterStaffNames.length >= 50) {
      onError?.('Maximum 50 staff names allowed.');
      return;
    }
    await persistCounterStaff([...counterStaffNames, trimmed]);
    setNewCounterStaffName('');
    onNotify?.(`Added staff "${trimmed}".`);
  };

  const handleDeleteCounterStaff = async (nameToRemove: string) => {
    if (savingCounterStaff) return;
    await persistCounterStaff(counterStaffNames.filter((n) => n !== nameToRemove));
    onNotify?.(`Removed staff "${nameToRemove}".`);
  };

  // SLHDSC WhatsApp Daily Counter Modal State
  const [slhdscModalOpen, setSlhdscModalOpen] = useState(false);
  const [slhdscForm, setSlhdscForm] = useState({
    dateTime: '',
    staff: '',
    cashBefore: '0',
    phonePeBefore: '0',
    patientName: 'Walk-in',
    saleAmount: '0',
    paymentMode: 'Cash',
    paymentStatus: 'Full Received',
    saleCashIn: 0,
    salePhonePeIn: 0,
    oldDueReceived: '0',
    oldDueMode: 'Cash' as 'Cash' | 'PhonePe',
    expensesOut: '0',
    expensesChangeIn: '0',
    returnAmount: '0',
    returnMode: 'Cash' as 'Cash' | 'PhonePe',
    isUnsavedCart: false,
  });

  // Counter Close & Collect Cash Modal State
  const [counterAdjTick, setCounterAdjTick] = useState(0);
  const [closeCounterOpen, setCloseCounterOpen] = useState(false);
  const [closingCounter, setClosingCounter] = useState(false);
  const [closeDenomSummary, setCloseDenomSummary] = useState('');
  const [closeForm, setCloseForm] = useState({
    closedBy: '',
    collectedBy: '',
    oldDueCashIn: '0',
    expensesOut: '0',
    expensesChangeIn: '0',
    returnsOut: '0',
    collectedCash: '0',
    remarks: '',
  });

  // Reorder & Near-Expiry Alerts State
  const [reorderFilter, setReorderFilter] = useState<'all' | 'low_stock' | 'expiring' | 'expired'>('all');
  const [reorderQtyMap, setReorderQtyMap] = useState<Record<string, number>>({});
  const [reorderExcluded, setReorderExcluded] = useState<Record<string, boolean>>({});

  // Pharmacy Dashboard Expenses Out & Change In form + SLHDSC WhatsApp lock
  const [phmExpEntryType, setPhmExpEntryType] = useState<'expense_out' | 'change_in'>('expense_out');
  const [phmExpStaff, setPhmExpStaff] = useState<string>('');
  const [phmExpMode, setPhmExpMode] = useState<'Cash' | 'UPI'>('Cash');
  const [phmExpAmount, setPhmExpAmount] = useState<string>('');
  const [phmExpDate, setPhmExpDate] = useState<string>(todayStr());
  const [phmExpDesc, setPhmExpDesc] = useState<string>('');
  const [savingPhmExp, setSavingPhmExp] = useState(false);

  // POS Screen Expense Out & Change In toggle & inline status
  const [posShowExpenseCard, setPosShowExpenseCard] = useState(false);
  const [posExpenseSuccessMsg, setPosExpenseSuccessMsg] = useState('');

  type PhmExpSlhdscSnapshot = {
    voucherNo: string;
    entryType: 'expense_out' | 'change_in';
    date: string;
    staff: string;
    paymentMode: 'Cash' | 'PhonePe' | 'DMK Account' | 'UPI' | 'Card' | 'Bank Transfer';
    amount: number;
    description: string;
    timeStr: string;
  };

  const [pendingExpSlhdsc, setPendingExpSlhdsc] = useState<PhmExpSlhdscSnapshot | null>(() => {
    try {
      const raw = localStorage.getItem(`pharmacy_pending_exp_slhdsc_${todayStr()}`);
      return raw ? (JSON.parse(raw) as PhmExpSlhdscSnapshot) : null;
    } catch {
      return null;
    }
  });
  const [lastSavedPhmExp, setLastSavedPhmExp] = useState<PhmExpSlhdscSnapshot | null>(null);
  const activeLastPhmExp = lastSavedPhmExp || pendingExpSlhdsc;
  const isNewExpLockedBySlhdsc = Boolean(pendingExpSlhdsc);

  const [expSlhdscModalOpen, setExpSlhdscModalOpen] = useState(false);
  const [expSlhdscForm, setExpSlhdscForm] = useState({
    voucherNo: '',
    entryType: 'expense_out' as 'expense_out' | 'change_in',
    dateTime: '',
    staff: '',
    cashBefore: '0',
    phonePeBefore: '0',
    paymentMode: 'Cash' as 'Cash' | 'PhonePe' | 'DMK Account' | 'UPI' | 'Card' | 'Bank Transfer',
    amount: '0',
    description: '',
  });

  // Stock Audit / Adjustment form
  const [auditMedId, setAuditMedId] = useState(medicines[0]?.id || '');
  const [auditNewQty, setAuditNewQty] = useState<string>('');
  const [auditAction, setAuditAction] = useState<StockLog['actionType']>('Physical Audit');
  const [auditReason, setAuditReason] = useState('');

  // Add Medicine Modal
  const [medModal, setMedModal] = useState(false);
  const [editingMed, setEditingMed] = useState<Medicine | null>(null);
  const [batchSourceMed, setBatchSourceMed] = useState<Medicine | null>(null);
  const [medForm, setMedForm] = useState<Partial<Medicine>>({ gstPercent: 12, minStock: 30, stockQty: 0, sellingPrice: 0 });

  // Add Purchase Modal
  const [purModal, setPurModal] = useState(false);
  const [purSupplierId, setPurSupplierId] = useState(pharmacyDistributors[0]?.id || '');
  const [purMedId, setPurMedId] = useState(medicines[0]?.id || '');
  const [purInvoiceNo, setPurInvoiceNo] = useState('');
  const [purQty, setPurQty] = useState(50);
  const [purPrice, setPurPrice] = useState(0);
  const [purIsNewBatch, setPurIsNewBatch] = useState(false);
  const [purBatchNo, setPurBatchNo] = useState('');
  const [purExpiryDate, setPurExpiryDate] = useState(todayStr());
  const [purMfgDate, setPurMfgDate] = useState('');
  const [purMrp, setPurMrp] = useState(0);
  const [purSellingPrice, setPurSellingPrice] = useState(0);
  const [purBoxNumber, setPurBoxNumber] = useState('');

  const buildNewBatchForm = (source: Medicine): Partial<Medicine> => ({
    name: source.name,
    composition: source.composition ?? source.genericName ?? '',
    genericName: source.genericName ?? source.composition ?? '',
    brandName: source.brandName || '',
    category: source.category || 'Tablets',
    manufacturer: source.manufacturer || '',
    pack: source.pack || source.unit || '1x10',
    unit: source.unit || '',
    hsnCode: source.hsnCode || '',
    barcode: source.barcode || '',
    boxNumber: source.boxNumber || source.rackNo || '',
    rackNo: source.rackNo || source.boxNumber || '',
    minStock: source.minStock ?? 30,
    gstPercent: source.gstPercent ?? 12,
    discountPercent: source.discountPercent ?? 0,
    purchasePrice: source.purchasePrice ?? 0,
    adjustedRate: source.adjustedRate ?? source.purchasePrice ?? 0,
    marginPercent: source.marginPercent ?? 0,
    mrp: source.mrp ?? source.sellingPrice ?? 0,
    sellingPrice: source.sellingPrice ?? source.mrp ?? 0,
    preferredSupplierId: source.preferredSupplierId || '',
    preferredSupplierName: source.preferredSupplierName || '',
    batchNo: '',
    expiryDate: todayStr(),
    mfgDate: '',
    stockQty: 0,
    freeQty: 0,
    looseQty: 0,
  });

  const openNewBatchModal = (source: Medicine) => {
    setEditingMed(null);
    setBatchSourceMed(source);
    setMedForm(buildNewBatchForm(source));
    setMedModal(true);
  };

  const resetPurchaseBatchFields = (med?: Medicine) => {
    setPurIsNewBatch(false);
    setPurBatchNo(med?.batchNo || '');
    setPurExpiryDate(med?.expiryDate || todayStr());
    setPurMfgDate(med?.mfgDate || '');
    setPurPrice(med?.purchasePrice || 0);
    setPurMrp(med?.mrp || med?.sellingPrice || 0);
    setPurSellingPrice(med?.sellingPrice || med?.mrp || 0);
    setPurBoxNumber(med?.boxNumber || med?.rackNo || '');
  };

  // Bulk Import Modal in Medicine Master
  const [bulkImportModal, setBulkImportModal] = useState(false);
  const [deleteMedTarget, setDeleteMedTarget] = useState<Medicine | null>(null);
  const [medActionTarget, setMedActionTarget] = useState<Medicine | null>(null);
  const [deletingMed, setDeletingMed] = useState(false);
  const [returnSaleTarget, setReturnSaleTarget] = useState<PharmacySale | null>(null);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<number, number>>({});
  const [returnReason, setReturnReason] = useState('Customer return');
  const [processingReturn, setProcessingReturn] = useState(false);
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importDuplicates, setImportDuplicates] = useState(0);
  const [importingStock, setImportingStock] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const openReturnModal = (sale: PharmacySale) => {
    const initial: Record<number, number> = {};
    (sale.items || []).forEach((_, idx) => {
      initial[idx] = 0;
    });
    setReturnSaleTarget(sale);
    setReturnQtyMap(initial);
    setReturnReason('Customer return');
  };

  const now = new Date();
  const isExpired = (dateStr: string) => new Date(dateStr) < now;
  const daysToExpiry = (dateStr: string) => Math.ceil((new Date(dateStr).getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

  const stats = useMemo(() => {
    const today = todayStr();
    let todaySales = 0;
    let todayCashSale = 0;
    let todayPhonePeSale = 0;
    let todayCardBankSale = 0;
    let todayDues = 0;
    let todayBillCount = 0;
    let totalCustomerDues = 0;
    const todaySalesList: PharmacySale[] = [];

    for (const s of sales) {
      if (s.status !== 'Completed') continue;
      let saleCash = 0;
      let saleUpi = 0;
      let saleCardBank = 0;
      let saleDue = 0;

      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) {
          const amt = Number(sp.amount) || 0;
          if (amt <= 0) continue;
          const m = (sp.mode || '').toLowerCase();
          if (m === 'credit' || m === 'due') {
            saleDue += amt;
          } else if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            saleUpi += amt;
          } else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank') {
            saleCardBank += amt;
          } else {
            saleCash += amt;
          }
        }
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        saleDue = Math.max(0, s.totalAmount - paid);
        if (paid > 0) {
          const m = (s.paymentMode || 'Cash').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            saleUpi += paid;
          } else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank') {
            saleCardBank += paid;
          } else if (m !== 'credit') {
            saleCash += paid;
          }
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
      totalCustomerDues += currentDue;

      if (s.saleDate === today) {
        todayBillCount += 1;
        todaySales += s.totalAmount;
        todayCashSale += saleCash;
        todayPhonePeSale += saleUpi;
        todayCardBankSale += saleCardBank;
        todayDues += currentDue;
        todaySalesList.push(s);
      }
    }

    // Include standalone Pharmacy Charges invoices created directly in Billing (not linked from POS)
    for (const inv of invoices) {
      if (
        inv.category !== 'Pharmacy Charges' ||
        inv.paymentStatus === 'Cancelled' ||
        inv.paymentStatus === 'Refunded' ||
        (inv.notes || '').startsWith('Linked from Pharmacy Bill')
      ) {
        continue;
      }
      const invDue = Math.max(0, inv.balanceDue || 0);
      totalCustomerDues += invDue;
      if (inv.date === today) {
        todayBillCount += 1;
        todaySales += inv.totalAmount || 0;
        todayDues += invDue;
        if (inv.splitPayments && inv.splitPayments.length > 0) {
          for (const sp of inv.splitPayments) {
            const amt = Number(sp.amount) || 0;
            if (amt <= 0) continue;
            const m = (sp.mode || '').toLowerCase();
            if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
              todayPhonePeSale += amt;
            } else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank') {
              todayCardBankSale += amt;
            } else if (m !== 'credit' && m !== 'due') {
              todayCashSale += amt;
            }
          }
        } else {
          const paid = inv.paidAmount || 0;
          const m = (inv.paymentMode || 'Cash').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            todayPhonePeSale += paid;
          } else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank') {
            todayCardBankSale += paid;
          } else if (m !== 'credit' && m !== 'due') {
            todayCashSale += paid;
          }
        }
      }
    }

    const totalSales = sales.filter((s) => s.status === 'Completed').reduce((s, x) => s + x.totalAmount, 0);
    const totalPurchases = purchases.reduce((s, p) => s + p.totalAmount, 0);
    const invValue = medicines.reduce((s, m) => s + (m.purchasePrice ?? m.sellingPrice * 0.65) * m.stockQty, 0);
    const lowStock = medicines.filter((m) => m.stockQty <= m.minStock);
    const expired = medicines.filter((m) => isExpired(m.expiryDate));
    const exp30 = medicines.filter((m) => { const d = daysToExpiry(m.expiryDate); return d >= 0 && d <= 30; });
    const exp60 = medicines.filter((m) => { const d = daysToExpiry(m.expiryDate); return d > 30 && d <= 60; });
    const exp90 = medicines.filter((m) => { const d = daysToExpiry(m.expiryDate); return d > 60 && d <= 90; });
    const pendingSupp = purchases.filter((p) => p.paymentStatus !== 'Paid').reduce((s, p) => s + Math.max(0, p.totalAmount - (p.paidAmount || 0)), 0);
    return {
      todaySales,
      todayCashSale,
      todayPhonePeSale,
      todayCardBankSale,
      todayDues,
      todayBillCount,
      totalCustomerDues,
      todaySalesList,
      totalSales,
      totalPurchases,
      invValue,
      lowStock,
      expired,
      exp30,
      exp60,
      exp90,
      pendingSupp,
    };
  }, [medicines, sales, purchases, invoices]);

  const parsePackSize = (packStr?: string, unitStr?: string): number => {
    const raw = (packStr || unitStr || '').trim();
    if (!raw) return 1;
    // Multi-ampoule/bottle with volume or weight on 2nd factor (e.g., "5x10ml", "1x100 ml") -> count is 1st number
    const volMul = raw.match(/(\d+)\s*[xX×*]\s*\d+(?:\.\d+)?\s*(?:ml|l|ltr|gm|g|mg|mcg|kg)\b/i);
    if (volMul) return Math.max(1, Number(volMul[1]));
    // Single bottle/tube/vial with volume or weight (e.g., "100ml", "60 ml", "30gm")
    if (/^\d+(?:\.\d+)?\s*(?:ml|l|ltr|gm|g|mg|mcg|kg)\b/i.test(raw)) return 1;
    // Standard pack multiplier (e.g., "1x10", "2x15", "10 x 10 Tabs")
    const mulMatch = raw.match(/(\d+)\s*[xX×*]\s*(\d+)/);
    if (mulMatch) return Math.max(1, Number(mulMatch[1]) * Number(mulMatch[2]));
    // Descriptive pack strings (e.g., "Strip of 10", "Pack of 15", "Box of 20")
    const ofMatch = raw.match(/\bof\s+(\d+)\b/i);
    if (ofMatch) return Math.max(1, Number(ofMatch[1]));
    // Unit-suffixed count (e.g., "10 Tabs", "15 Caps", "10's", "10 pcs")
    const unitCountMatch = raw.match(
      /\b(\d+)\s*(?:'?s|tab(?:let)?s?|cap(?:sule)?s?|units?|pcs?|pc|nos?|strip(?:s)?|sachet(?:s)?|amp(?:oule)?s?|vial(?:s)?|loz(?:enge)?s?|gum(?:s)?)\b/i
    );
    if (unitCountMatch) return Math.max(1, Number(unitCountMatch[1]));
    // Standalone integer (e.g., "10", "15")
    const pureNum = raw.match(/(?:^|\s)(\d+)(?:$|\s)/);
    if (pureNum) return Math.max(1, Number(pureNum[1]));
    return 1;
  };

  const parsePackUnits = (med: Medicine): number => parsePackSize(med.pack, med.unit);

  const computeLoosePrice = (packPrice: number, ps: number): number =>
    ps > 1 ? Number((packPrice / ps).toFixed(2)) : Number(packPrice.toFixed(2));

  const getCartUsedUnits = (medId: string, ps: number, excludeIndex?: number) =>
    cart.reduce((sum, c, i) => {
      if (i === excludeIndex || c.medicineId !== medId) return sum;
      return sum + (c.saleUnit === 'Loose' ? c.qty : c.qty * ps);
    }, 0);

  const addToCart = (med: Medicine, mode: 'Pack' | 'Loose' = 'Pack') => {
    setPosError(null);
    if (isNewSaleLockedBySlhdsc) {
      setPosError(`Sale ${pendingSlhdscInvoice} completed — send SLHDSC WhatsApp message first before entering a new sale.`);
      return;
    }
    if (isExpired(med.expiryDate)) {
      setPosError(`Blocked: ${formatMedicineName(med)} (Batch ${med.batchNo}) expired on ${med.expiryDate}. Expired medicine sales are prohibited.`);
      return;
    }
    const ps = parsePackUnits(med);
    const totalAvailUnits = med.stockQty * ps + (med.looseQty ?? 0);
    if (totalAvailUnits <= 0) {
      setPosError(`${formatMedicineName(med)} is out of stock.`);
      return;
    }
    const usedUnits = getCartUsedUnits(med.id, ps);
    const unitsPerAdd = mode === 'Loose' ? 1 : ps;
    if (usedUnits + unitsPerAdd > totalAvailUnits) {
      setPosError(
        `Insufficient stock for ${formatMedicineName(med)} (${mode}). Available: ${med.stockQty} pack(s) & ${med.looseQty ?? 0} loose.`
      );
      return;
    }
    const packSell = Number((med.sellingPrice || med.mrp || 0).toFixed(2));
    const unitPrice = mode === 'Loose' ? computeLoosePrice(packSell, ps) : packSell;

    const existingIdx = cart.findIndex((c) => c.medicineId === med.id && c.saleUnit === mode);
    if (existingIdx >= 0) {
      setCart(
        cart.map((c, idx) => {
          if (idx !== existingIdx) return c;
          const usedElsewhere = getCartUsedUnits(med.id, ps, idx);
          const rem = Math.max(1, totalAvailUnits - usedElsewhere);
          const maxForMode = mode === 'Loose' ? rem : Math.max(1, Math.floor(rem / ps));
          const nextQty = Math.min(maxForMode, c.qty + 1);
          return {
            ...c,
            qty: nextQty,
            maxQty: maxForMode,
            amount: Number((nextQty * c.unitPrice).toFixed(2)),
          };
        })
      );
    } else {
      const maxForMode =
        mode === 'Loose'
          ? Math.max(1, totalAvailUnits - usedUnits)
          : Math.max(1, Math.floor((totalAvailUnits - usedUnits) / ps));
      setCart([
        ...cart,
        {
          medicineId: med.id,
          name: formatMedicineName(med).slice(0, 160),
          batchNo: med.batchNo,
          expiryDate: med.expiryDate,
          qty: 1,
          unitPrice,
          packPrice: packSell,
          saleUnit: mode,
          packSize: ps,
          gstPercent: med.gstPercent ?? 12,
          amount: Number(unitPrice.toFixed(2)),
          maxQty: maxForMode,
          expired: false,
        },
      ]);
    }
  };

  const switchCartUnit = (idx: number, nextUnit: 'Pack' | 'Loose') => {
    setPosError(null);
    const item = cart[idx];
    if (!item || item.saleUnit === nextUnit) return;
    const med = medicines.find((m) => m.id === item.medicineId);
    if (!med) return;
    const ps = item.packSize || parsePackUnits(med);
    const totalAvailUnits = med.stockQty * ps + (med.looseQty ?? 0);
    const usedElsewhere = getCartUsedUnits(med.id, ps, idx);
    const remainingUnits = Math.max(0, totalAvailUnits - usedElsewhere);
    const maxAllowed = nextUnit === 'Loose' ? remainingUnits : Math.floor(remainingUnits / ps);
    if (maxAllowed <= 0) {
      setPosError(`No ${nextUnit.toLowerCase()} stock remaining for ${formatMedicineName(med)}.`);
      return;
    }
    const nextQty = Math.min(item.qty, maxAllowed);
    const nextPrice =
      nextUnit === 'Loose'
        ? computeLoosePrice(item.packPrice, ps)
        : Number(item.packPrice.toFixed(2));

    const dupIdx = cart.findIndex((c, i) => i !== idx && c.medicineId === item.medicineId && c.saleUnit === nextUnit);
    if (dupIdx >= 0) {
      const mergedQty = Math.min(
        cart[dupIdx].qty + nextQty,
        nextUnit === 'Loose' ? totalAvailUnits : Math.floor(totalAvailUnits / ps)
      );
      setCart(
        cart
          .map((c, i) =>
            i === dupIdx
              ? { ...c, qty: mergedQty, maxQty: nextUnit === 'Loose' ? totalAvailUnits : Math.floor(totalAvailUnits / ps), amount: Number((mergedQty * c.unitPrice).toFixed(2)) }
              : c
          )
          .filter((_, i) => i !== idx)
      );
    } else {
      setCart(
        cart.map((c, i) =>
          i === idx
            ? {
                ...c,
                saleUnit: nextUnit,
                qty: nextQty,
                unitPrice: nextPrice,
                maxQty: maxAllowed,
                amount: Number((nextQty * nextPrice).toFixed(2)),
              }
            : c
        )
      );
    }
  };

  const addPackAndLooseToCart = (med: Medicine) => {
    setPosError(null);
    if (isNewSaleLockedBySlhdsc) {
      setPosError(`Sale ${pendingSlhdscInvoice} completed — send SLHDSC WhatsApp message first before entering a new sale.`);
      return;
    }
    if (isExpired(med.expiryDate)) {
      setPosError(`Blocked: ${formatMedicineName(med)} (Batch ${med.batchNo}) expired on ${med.expiryDate}. Expired medicine sales are prohibited.`);
      return;
    }
    const ps = parsePackUnits(med);
    const totalAvailUnits = med.stockQty * ps + (med.looseQty ?? 0);
    const usedUnits = getCartUsedUnits(med.id, ps);
    const hasPack = cart.some((c) => c.medicineId === med.id && c.saleUnit === 'Pack');
    const hasLoose = cart.some((c) => c.medicineId === med.id && c.saleUnit === 'Loose');
    const neededUnits = (!hasPack ? ps : 0) + (!hasLoose ? 1 : 1);
    if (usedUnits + neededUnits > totalAvailUnits) {
      setPosError(
        `Insufficient stock for ${formatMedicineName(med)} (Pack + Loose requires ${ps + 1} units). Available: ${med.stockQty} pack(s) & ${med.looseQty ?? 0} loose.`
      );
      return;
    }
    const packSell = Number((med.sellingPrice || med.mrp || 0).toFixed(2));
    const looseSell = computeLoosePrice(packSell, ps);
    const medLabel = formatMedicineName(med).slice(0, 160);
    let nextCart = [...cart];

    if (!hasPack) {
      const rem = totalAvailUnits - getCartUsedUnitsFrom(nextCart, med.id, ps);
      const maxPack = Math.max(1, Math.floor(rem / ps));
      nextCart.push({
        medicineId: med.id,
        name: medLabel,
        batchNo: med.batchNo,
        expiryDate: med.expiryDate,
        qty: 1,
        unitPrice: packSell,
        packPrice: packSell,
        saleUnit: 'Pack',
        packSize: ps,
        gstPercent: med.gstPercent ?? 12,
        amount: Number(packSell.toFixed(2)),
        maxQty: maxPack,
        expired: false,
      });
    }

    const looseIdx = nextCart.findIndex((c) => c.medicineId === med.id && c.saleUnit === 'Loose');
    if (looseIdx >= 0) {
      const usedElsewhere = getCartUsedUnitsFrom(nextCart, med.id, ps, looseIdx);
      const maxLoose = Math.max(1, totalAvailUnits - usedElsewhere);
      const nextQ = Math.min(maxLoose, nextCart[looseIdx].qty + 1);
      nextCart[looseIdx] = {
        ...nextCart[looseIdx],
        qty: nextQ,
        maxQty: maxLoose,
        amount: Number((nextQ * nextCart[looseIdx].unitPrice).toFixed(2)),
      };
    } else {
      const usedAll = getCartUsedUnitsFrom(nextCart, med.id, ps);
      const maxLoose = Math.max(1, totalAvailUnits - usedAll);
      const packIdx = nextCart.findIndex((c) => c.medicineId === med.id && c.saleUnit === 'Pack');
      const looseRow = {
        medicineId: med.id,
        name: medLabel,
        batchNo: med.batchNo,
        expiryDate: med.expiryDate,
        qty: 1,
        unitPrice: looseSell,
        packPrice: packSell,
        saleUnit: 'Loose' as const,
        packSize: ps,
        gstPercent: med.gstPercent ?? 12,
        amount: Number(looseSell.toFixed(2)),
        maxQty: maxLoose,
        expired: false,
      };
      if (packIdx >= 0) {
        nextCart.splice(packIdx + 1, 0, looseRow);
      } else {
        nextCart.push(looseRow);
      }
    }
    setCart(nextCart);
  };

  function getCartUsedUnitsFrom(
    rows: typeof cart,
    medId: string,
    ps: number,
    excludeIndex?: number
  ) {
    return rows.reduce((sum, c, i) => {
      if (i === excludeIndex || c.medicineId !== medId) return sum;
      return sum + (c.saleUnit === 'Loose' ? c.qty : c.qty * ps);
    }, 0);
  }

  const addCompanionUnitToCart = (idx: number) => {
    setPosError(null);
    const item = cart[idx];
    if (!item || !item.medicineId) return;
    const med = medicines.find((m) => m.id === item.medicineId);
    if (!med) return;
    const companionUnit: 'Pack' | 'Loose' = item.saleUnit === 'Pack' ? 'Loose' : 'Pack';
    if (cart.some((c) => c.medicineId === item.medicineId && c.saleUnit === companionUnit)) return;

    const ps = item.packSize || parsePackUnits(med);
    const totalAvailUnits = med.stockQty * ps + (med.looseQty ?? 0);
    const usedUnits = getCartUsedUnits(med.id, ps);
    const remainingUnits = Math.max(0, totalAvailUnits - usedUnits);
    const maxAllowed = companionUnit === 'Loose' ? remainingUnits : Math.floor(remainingUnits / ps);
    if (maxAllowed < 1) {
      setPosError(
        `No ${companionUnit.toLowerCase()} stock remaining for ${formatMedicineName(med)}.`
      );
      return;
    }
    const unitPrice =
      companionUnit === 'Loose'
        ? computeLoosePrice(item.packPrice, ps)
        : Number(item.packPrice.toFixed(2));
    const companionRow = {
      ...item,
      saleUnit: companionUnit,
      qty: 1,
      unitPrice,
      maxQty: maxAllowed,
      amount: Number(unitPrice.toFixed(2)),
    };
    const next = [...cart];
    next.splice(companionUnit === 'Loose' ? idx + 1 : idx, 0, companionRow);
    setCart(next);
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (isNewSaleLockedBySlhdsc) {
      setPosError(`Sale ${pendingSlhdscInvoice} completed — send SLHDSC WhatsApp message first before entering a new sale.`);
      return;
    }
    const q = barcodeInput.trim().toLowerCase();
    if (!q) return;
    const exactMatch =
      medicines.find((m) => (m.barcode || '').toLowerCase() === q) ||
      medicines.find((m) => (m.medicineCode || '').toLowerCase() === q) ||
      medicines.find((m) => (m.batchNo || '').toLowerCase() === q);
    const match = exactMatch || fefoMeds[0];
    if (match) {
      addToCart(match, 'Pack');
      setBarcodeInput('');
    } else {
      setPosError(`No medicine matching "${barcodeInput}"`);
    }
  };

  // Pharmacy MRP / selling price is GST-inclusive: back-calculate the included GST portion
  // instead of adding GST on top of the bill total.
  const subtotal = cart.reduce((s, c) => s + c.amount, 0);
  const posDiscount = computeDiscountAmount(subtotal, posDiscountMode, posDiscountValue);
  const netAfterDiscount = Math.max(0, subtotal - posDiscount);
  const gstAmount = cart.reduce((s, c) => {
    const lineNet = subtotal > 0 ? (c.amount / subtotal) * netAfterDiscount : 0;
    const rate = Math.max(0, c.gstPercent ?? 12);
    return s + (rate > 0 ? lineNet - lineNet / (1 + rate / 100) : 0);
  }, 0);
  const totalAmount = Math.round(netAfterDiscount);

  const fefoMeds = useMemo(() => {
    const q = barcodeInput.trim();
    const list = q ? medicines.filter((m) => matchMedicineQuery(m, q)) : medicines;
    return [...list].sort((a, b) => {
      const aExp = isExpired(a.expiryDate) ? 1 : 0;
      const bExp = isExpired(b.expiryDate) ? 1 : 0;
      if (aExp !== bExp) return aExp - bExp;
      const aOos = a.stockQty <= 0 && (a.looseQty ?? 0) <= 0 ? 1 : 0;
      const bOos = b.stockQty <= 0 && (b.looseQty ?? 0) <= 0 ? 1 : 0;
      if (aOos !== bOos) return aOos - bOos;
      return (a.expiryDate || '9999-12-31').localeCompare(b.expiryDate || '9999-12-31');
    });
  }, [medicines, barcodeInput]);

  const fefoTopByName = useMemo(() => {
    const map = new Map<string, string>();
    const counts = new Map<string, number>();
    medicines.forEach((m) => {
      if (!isExpired(m.expiryDate) && m.stockQty > 0) {
        const key = m.name.trim().toLowerCase();
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
    fefoMeds.forEach((m) => {
      const key = m.name.trim().toLowerCase();
      if (!isExpired(m.expiryDate) && m.stockQty > 0 && !map.has(key) && ((counts.get(key) || 0) > 1 || daysToExpiry(m.expiryDate) <= 90)) {
        map.set(key, m.id);
      }
    });
    return new Set(map.values());
  }, [fefoMeds, medicines]);

  const cleanRxMedToken = (raw?: string) =>
    (raw || '')
      .toLowerCase()
      .replace(/^(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|syr|syrup|inj|injection|drops|drop|oint|ointment|cream|gel)\.?\s+/i, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const matchRxMedicineToInventory = (rxName: string, rxGeneric?: string): Medicine | null => {
    const nKey = cleanRxMedToken(rxName);
    const gKey = cleanRxMedToken(rxGeneric);
    if (!nKey && !gKey) return null;

    const candidates = medicines
      .filter((m) => !isExpired(m.expiryDate) && (m.stockQty > 0 || (m.looseQty ?? 0) > 0))
      .sort((a, b) => (a.expiryDate || '9999-12-31').localeCompare(b.expiryDate || '9999-12-31') || b.stockQty - a.stockQty);

    let best: { med: Medicine; score: number } | null = null;
    for (const m of candidates) {
      const mName = cleanRxMedToken(m.name);
      const mBrand = cleanRxMedToken(m.brandName);
      const mGen = cleanRxMedToken(m.genericName || m.composition);
      const mFull = cleanRxMedToken(formatMedicineName(m));
      let score = 0;

      if (nKey && (mName === nKey || mBrand === nKey || mFull === nKey)) score = 100;
      else if (nKey && (mName.startsWith(nKey) || mBrand.startsWith(nKey) || nKey.startsWith(mName) && mName.length >= 4)) score = 80;
      else if (nKey && (mName.includes(nKey) || mFull.includes(nKey) || (mBrand && nKey.includes(mBrand) && mBrand.length >= 4))) score = 65;
      else if (gKey && mGen && (mGen === gKey || mGen.includes(gKey) || gKey.includes(mGen))) score = 55;
      else if (nKey && mGen && nKey.length >= 5 && (mGen.includes(nKey) || nKey.includes(mGen))) score = 45;

      if (score > 0 && (!best || score > best.score)) {
        best = { med: m, score };
        if (score === 100) break;
      }
    }
    return best ? best.med : null;
  };

  const dispensedRxIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of sales) {
      if (s.status !== 'Cancelled' && s.prescriptionId) {
        set.add(s.prescriptionId);
      }
    }
    return set;
  }, [sales]);

  const getRxCreatedTimeMs = (rx: Prescription): number => {
    const raw = rx.createdAt;
    if (!raw) return 0;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'object') {
      const ts = raw as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
      if (typeof ts.toMillis === 'function') {
        const ms = ts.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      }
      if (typeof ts.seconds === 'number' && Number.isFinite(ts.seconds)) {
        return Math.round(ts.seconds * 1000 + (Number(ts.nanoseconds) || 0) / 1e6);
      }
    }
    if (typeof raw === 'string') {
      const parsed = Date.parse(raw);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
  };

  const closedRxIdSet = useMemo(() => new Set(localClosedRxState.closedIds || []), [localClosedRxState.closedIds]);
  const clearedRxBeforeMs = localClosedRxState.clearedBeforeMs || 0;

  const unclosedPendingRxList = useMemo(() => {
    return prescriptions.filter((rx) => {
      if ((rx.medicines?.length || 0) === 0 || dispensedRxIds.has(rx.id)) return false;
      if (closedRxIdSet.has(rx.id)) return false;
      const rxTime = getRxCreatedTimeMs(rx);
      if (clearedRxBeforeMs > 0 && rxTime > 0 && rxTime <= clearedRxBeforeMs) return false;
      return true;
    });
  }, [prescriptions, dispensedRxIds, closedRxIdSet, clearedRxBeforeMs]);

  const pendingPrescriptions = useMemo(() => {
    const q = rxQueueSearch.trim().toLowerCase();
    return unclosedPendingRxList
      .filter((rx) => {
        if (!q) return true;
        return `${rx.rxNumber} ${rx.patientName} ${rx.patientCode || ''} ${rx.doctorName} ${rx.date}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.rxNumber || '').localeCompare(a.rxNumber || ''))
      .map((rx) => {
        let matchedCount = 0;
        for (const item of rx.medicines) {
          if (matchRxMedicineToInventory(item.name, item.genericName)) matchedCount += 1;
        }
        const totalCount = rx.medicines.length;
        const status: 'Ready' | 'Partial' | 'Out of Stock' =
          matchedCount === totalCount ? 'Ready' : matchedCount > 0 ? 'Partial' : 'Out of Stock';
        return { rx, matchedCount, totalCount, status };
      });
  }, [unclosedPendingRxList, rxQueueSearch, medicines]);

  const handleCloseSinglePendingRx = async (rx: Prescription) => {
    setClosingSingleRxId(rx.id);
    const prev = localClosedRxState;
    const nextIds = Array.from(new Set([...(prev.closedIds || []), rx.id])).slice(-450);
    const nextState: PharmacyClosedRxState = {
      closedIds: nextIds,
      clearedBeforeMs: prev.clearedBeforeMs || 0,
    };
    setLocalClosedRxState(nextState);
    if (loadedRxId === rx.id) {
      setLoadedRxId(null);
      setRxLoadNotice(null);
    }
    try {
      await onUpdateClosedPendingRx?.(nextState);
      onNotify?.(`Closed ${rx.rxNumber} from pending prescriptions queue.`);
    } catch (err) {
      setLocalClosedRxState(prev);
      onError?.(err instanceof Error ? err.message : 'Unable to close pending prescription.');
    } finally {
      setClosingSingleRxId(null);
    }
  };

  const handleClearAllPendingRx = async () => {
    setClearingPendingRx(true);
    const prev = localClosedRxState;
    let maxServerMs = prev.clearedBeforeMs || 0;
    const idSet = new Set(prev.closedIds || []);
    for (const rx of unclosedPendingRxList) {
      const ts = getRxCreatedTimeMs(rx);
      if (ts > 0) {
        if (ts > maxServerMs) maxServerMs = ts;
      } else {
        idSet.add(rx.id);
      }
    }
    const nextState: PharmacyClosedRxState = {
      closedIds: Array.from(idSet).slice(-450),
      clearedBeforeMs: maxServerMs,
    };
    setLocalClosedRxState(nextState);
    setClearPendingRxConfirmOpen(false);
    if (loadedRxId && unclosedPendingRxList.some((r) => r.id === loadedRxId)) {
      setLoadedRxId(null);
      setRxLoadNotice(null);
    }
    setRxQueueSearch('');
    try {
      await onUpdateClosedPendingRx?.(nextState);
      onNotify?.('Cleared all pending OPD prescriptions from the queue.');
    } catch (err) {
      setLocalClosedRxState(prev);
      onError?.(err instanceof Error ? err.message : 'Unable to clear pending prescriptions.');
    } finally {
      setClearingPendingRx(false);
    }
  };

  const loadedRx = useMemo(
    () => (loadedRxId ? prescriptions.find((rx) => rx.id === loadedRxId) || null : null),
    [loadedRxId, prescriptions]
  );

  const handleLoadPrescriptionToCart = (rx: Prescription) => {
    if (isNewSaleLockedBySlhdsc) {
      setPosError(`Sale ${pendingSlhdscInvoice} completed — send SLHDSC WhatsApp message first before loading a prescription.`);
      return;
    }
    setPosError(null);

    const usedUnitsByMed = new Map<string, number>();
    const nextCart: (LineItem & {
      maxQty: number;
      expired: boolean;
      packPrice: number;
      saleUnit: 'Pack' | 'Loose';
      packSize: number;
    })[] = [];
    const missing: string[] = [];
    const clamped: string[] = [];

    for (const item of rx.medicines || []) {
      const med = matchRxMedicineToInventory(item.name, item.genericName);
      if (!med) {
        missing.push(item.name);
        continue;
      }
      const ps = parsePackUnits(med);
      const totalAvailUnits = med.stockQty * ps + (med.looseQty ?? 0);
      const usedSoFar = usedUnitsByMed.get(med.id) || 0;
      const remUnits = totalAvailUnits - usedSoFar;
      if (remUnits <= 0) {
        missing.push(item.name);
        continue;
      }
      const reqUnits = Math.max(1, Math.round(Number(item.quantity) || 1));
      const useLoose = ps > 1 && (reqUnits % ps !== 0 || med.stockQty <= 0 || remUnits < ps);
      const packSell = Number((med.sellingPrice || med.mrp || 0).toFixed(2));
      const mode: 'Pack' | 'Loose' = useLoose ? 'Loose' : 'Pack';
      const unitPrice = useLoose ? computeLoosePrice(packSell, ps) : packSell;
      const desiredQty = useLoose ? reqUnits : Math.max(1, Math.round(reqUnits / ps));
      const maxForMode = useLoose ? remUnits : Math.floor(remUnits / ps);
      if (maxForMode <= 0) {
        missing.push(item.name);
        continue;
      }
      const finalQty = Math.min(desiredQty, maxForMode);
      if (finalQty < desiredQty) {
        clamped.push(`${item.name} (${finalQty}/${desiredQty})`);
      }
      const unitsConsumed = useLoose ? finalQty : finalQty * ps;
      usedUnitsByMed.set(med.id, usedSoFar + unitsConsumed);

      const existingIdx = nextCart.findIndex((c) => c.medicineId === med.id && c.saleUnit === mode);
      if (existingIdx >= 0) {
        const prev = nextCart[existingIdx];
        const combinedQty = prev.qty + finalQty;
        nextCart[existingIdx] = {
          ...prev,
          qty: combinedQty,
          amount: Number((combinedQty * prev.unitPrice).toFixed(2)),
        };
      } else {
        nextCart.push({
          medicineId: med.id,
          name: formatMedicineName(med).slice(0, 160),
          batchNo: med.batchNo,
          expiryDate: med.expiryDate,
          qty: finalQty,
          unitPrice,
          packPrice: packSell,
          saleUnit: mode,
          packSize: ps,
          gstPercent: med.gstPercent ?? 12,
          amount: Number((finalQty * unitPrice).toFixed(2)),
          maxQty: maxForMode,
          expired: false,
        });
      }
    }

    setPosPatientId(rx.patientId || '');
    setPosWalkIn(rx.patientName || 'Walk-in Customer');
    setCart(nextCart);
    setLoadedRxId(rx.id);
    setRxLoadNotice({
      rxNumber: rx.rxNumber,
      loaded: nextCart.length,
      missing,
      clamped,
    });
    if (nextCart.length === 0) {
      setPosError(`None of the medicines on ${rx.rxNumber} are currently in stock.`);
    } else {
      onNotify?.(
        `Loaded ${nextCart.length} item(s) from ${rx.rxNumber} for ${rx.patientName}${missing.length ? ` · ${missing.length} unavailable` : ''}.`
      );
    }
  };

  const splitEntries: SplitPayment[] = useMemo(() => {
    const list: SplitPayment[] = [];
    if (Number(splitCash) > 0) list.push({ mode: 'Cash', amount: Number(splitCash) });
    if (Number(splitUpi) > 0) list.push({ mode: 'PhonePe', amount: Number(splitUpi) });
    if (Number(splitCard) > 0) list.push({ mode: 'DMK Account', amount: Number(splitCard) });
    if (Number(splitCredit) > 0) list.push({ mode: 'Credit', amount: Number(splitCredit) });
    return list;
  }, [splitCash, splitUpi, splitCard, splitCredit]);

  const splitTotalPaid = splitEntries
    .filter((s) => s.mode !== 'Credit')
    .reduce((acc, s) => acc + s.amount, 0);
  const splitAllocated = splitEntries.reduce((acc, s) => acc + s.amount, 0);

  const handleCheckout = async (shouldPrint = false) => {
    if (isNewSaleLockedBySlhdsc) {
      setPosError(`Send SLHDSC WhatsApp message for ${pendingSlhdscInvoice} before recording a new sale.`);
      openSlhdscModal();
      return;
    }
    if (cart.length === 0 || savingSale) return;
    setPosError(null);
    if (posMode === 'Mixed' && Math.abs(splitAllocated - totalAmount) > 0.5) {
      setPosError(`Split payment sum (${formatCurrency(splitAllocated)}) must equal net payable (${formatCurrency(totalAmount)}).`);
      return;
    }
    const pat = patients.find((p) => p.id === posPatientId);
    const paid =
      posMode === 'Mixed'
        ? splitTotalPaid
        : posPaid !== ''
          ? Number(posPaid)
          : posMode === 'Credit'
            ? 0
            : totalAmount;
    const status: PharmacySale['paymentStatus'] = paid >= totalAmount ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
    const byMedId = new Map<string, typeof cart>();
    cart.forEach((c) => {
      if (!c.medicineId) return;
      const arr = byMedId.get(c.medicineId) || [];
      arr.push(c);
      byMedId.set(c.medicineId, arr);
    });
    const updates: { id: string; newQty: number; newLooseQty?: number }[] = [];
    byMedId.forEach((rows, medId) => {
      const med = medicines.find((m) => m.id === medId);
      if (!med) return;
      const ps = parsePackUnits(med);
      const startLoose = med.looseQty ?? 0;
      const hasLooseSale = rows.some((r) => r.saleUnit === 'Loose');
      const totalUnitsSold = rows.reduce((s, r) => s + (r.saleUnit === 'Loose' ? r.qty : r.qty * ps), 0);

      if (!hasLooseSale) {
        const packsSold = rows.reduce((s, r) => s + r.qty, 0);
        updates.push({ id: med.id, newQty: Math.max(0, med.stockQty - packsSold), newLooseQty: startLoose });
      } else if (ps > 1) {
        const startTotal = med.stockQty * ps + startLoose;
        const remTotal = Math.max(0, startTotal - totalUnitsSold);
        updates.push({
          id: med.id,
          newQty: Math.floor(remTotal / ps),
          newLooseQty: remTotal % ps,
        });
      } else {
        const fromLoose = Math.min(startLoose, totalUnitsSold);
        const remFromPack = totalUnitsSold - fromLoose;
        updates.push({
          id: med.id,
          newQty: Math.max(0, med.stockQty - remFromPack),
          newLooseQty: startLoose - fromLoose,
        });
      }
    });
    if (cart.length > 30) {
      setPosError('Maximum 30 items per bill. Please split this sale into two bills.');
      return;
    }
    const effectiveBillingStaff =
      (selectedBillingStaff || counterStaffNames[0] || staffName).trim().slice(0, 120) || staffName;
    const salePayload: Omit<PharmacySale, 'id' | 'createdBy'> = {
      invoiceNo: `PHM-2026-${String(sales.length + 1).padStart(3, '0')}`,
      patientId: pat?.id || '',
      patientName: (pat?.fullName || posWalkIn || 'Walk-in Customer').trim().slice(0, 140) || 'Walk-in Customer',
      ...(loadedRxId ? { prescriptionId: loadedRxId } : {}),
      items: cart.map(({ maxQty: _m, expired: _e, packPrice: _pp, ...rest }) => rest),
      subtotal,
      discount: posDiscount,
      ...(posDiscount > 0 ? { discountType: posDiscountMode, discountValue: posDiscountValue } : {}),
      gstAmount: Number(gstAmount.toFixed(2)),
      totalAmount,
      paidAmount: paid,
      paymentMode: posMode,
      ...(posMode === 'Mixed' ? { splitPayments: splitEntries } : {}),
      paymentStatus: status,
      billingStaff: effectiveBillingStaff,
      saleDate: todayStr(),
      saleTime: formatWaTimestamp(),
      saleTimeMs: Date.now(),
      status: 'Completed',
    };
    setSavingSale(true);
    try {
      await onCreateSale(salePayload, updates);
      const completedSale: PharmacySale = {
        ...salePayload,
        id: salePayload.invoiceNo,
        createdBy: staffName,
      };
      setLastSale(completedSale);
      setPendingSlhdscInvoice(completedSale.invoiceNo);
      try {
        localStorage.setItem(`pharmacy_pending_slhdsc_${todayStr()}`, completedSale.invoiceNo);
      } catch {
        // Ignore storage errors
      }
      setCart([]);
      setLoadedRxId(null);
      setRxLoadNotice(null);
      setPosDiscountValue(0);
      setPosDiscountMode('amount');
      setPosPaid('');
      setSplitCash('');
      setSplitUpi('');
      setSplitCard('');
      setSplitCredit('');
      if (shouldPrint) {
        printPharmacySalePdf(completedSale);
      }
    } catch (err) {
      setPosError(err instanceof Error ? err.message : 'Unable to complete sale.');
    } finally {
      setSavingSale(false);
    }
  };

  const computeAdjRate = (rate?: number, discountPct?: number, qty?: number, freeQty?: number) => {
    const r = Number(rate) || 0;
    if (r <= 0) return 0;
    const d = Math.max(0, Number(discountPct) || 0);
    const q = Math.max(0, Number(qty) || 0);
    const f = Math.max(0, Number(freeQty) || 0);
    const netRate = r * (1 - d / 100);
    const eff = q > 0 && q + f > 0 ? (netRate * q) / (q + f) : netRate;
    return Number(eff.toFixed(2));
  };

  const computeMarginPct = (sellOrMrp?: number, effRate?: number) => {
    const s = Number(sellOrMrp) || 0;
    const r = Number(effRate) || 0;
    if (s <= 0 || r <= 0) return 0;
    return Number((((s - r) / s) * 100).toFixed(2));
  };

  const formatRs = (val: number) => {
    const rounded = Math.round((Number(val) || 0) * 100) / 100;
    const abs = Math.abs(rounded);
    const numStr = Number.isInteger(abs) ? String(abs) : abs.toFixed(2);
    return rounded < 0 ? `-₹${numStr}` : `₹${numStr}`;
  };

  const formatWaTimestamp = (d = new Date()) =>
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

  const sortedClosings = useMemo(
    () => [...counterClosings].sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0)),
    [counterClosings]
  );

  const latestClosing = sortedClosings[0] || null;
  const latestTodayClosing = useMemo(
    () => sortedClosings.find((c) => c.date === todayStr()) || null,
    [sortedClosings]
  );

  const toPhmMillis = (v: unknown): number => {
    if (!v) return 0;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'object' && v !== null) {
      const obj = v as { toMillis?: () => number; seconds?: number };
      if (typeof obj.toMillis === 'function') return obj.toMillis();
      if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    }
    if (typeof v === 'string') {
      const ms = Date.parse(v);
      return Number.isNaN(ms) ? 0 : ms;
    }
    return 0;
  };

  const getPhmRecordTimeMs = (
    rec: unknown,
    prefer: 'saleTimeMs' | 'createdAt' | 'updatedAt' = 'createdAt'
  ): number => {
    if (!rec || typeof rec !== 'object') return 0;
    const r = rec as Record<string, unknown>;
    if (prefer === 'saleTimeMs') {
      const st = toPhmMillis(r.saleTimeMs);
      if (st > 0) return st;
    }
    if (prefer === 'updatedAt') {
      const ut = toPhmMillis(r.updatedAt);
      if (ut > 0) return ut;
    }
    const ct = toPhmMillis(r.createdAt);
    if (ct > 0) return ct;
    return toPhmMillis(r.updatedAt);
  };

  const isPhmSinceClose = (
    txTimeMs: number,
    txDateStr: string | undefined,
    cutoffMs: number,
    cutoffDateStr: string
  ): boolean => {
    if (cutoffMs <= 0) return true;
    if (txTimeMs > 0) return txTimeMs > cutoffMs;
    if (!txDateStr) return false;
    if (!cutoffDateStr) return true;
    return txDateStr > cutoffDateStr;
  };

  const getDailyCounterAdj = () => {
    try {
      const raw =
        localStorage.getItem('slhdsc_counter_adj_open') ||
        localStorage.getItem(`slhdsc_counter_adj_${todayStr()}`);
      if (!raw) return { cashDelta: 0, phonePeDelta: 0 };
      const parsed = JSON.parse(raw) as { cashDelta?: number; phonePeDelta?: number };
      return {
        cashDelta: Number(parsed.cashDelta) || 0,
        phonePeDelta: Number(parsed.phonePeDelta) || 0,
      };
    } catch {
      return { cashDelta: 0, phonePeDelta: 0 };
    }
  };

  const computeTodayCumCashPhonePe = (excludeInvoiceNo?: string) => {
    const today = todayStr();
    let cumCashToday = 0;
    let cumPhonePeToday = 0;

    for (const s of sales) {
      if (s.saleDate !== today || s.status === 'Cancelled') continue;
      if (excludeInvoiceNo && s.invoiceNo === excludeInvoiceNo) continue;
      const sign = s.status === 'Returned' || s.paymentStatus === 'Refunded' ? -1 : 1;
      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) {
          const amt = Number(sp.amount) || 0;
          if (amt <= 0) continue;
          const m = (sp.mode || '').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            cumPhonePeToday += sign * amt;
          } else if (m !== 'credit' && m !== 'due' && !m.includes('dmk') && m !== 'card' && m !== 'bank transfer' && m !== 'bank') {
            cumCashToday += sign * amt;
          }
        }
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        if (paid > 0) {
          const m = (s.paymentMode || 'Cash').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            cumPhonePeToday += sign * paid;
          } else if (m !== 'credit' && !m.includes('dmk') && m !== 'card' && m !== 'bank transfer' && m !== 'bank') {
            cumCashToday += sign * paid;
          }
        }
      }
    }

    for (const inv of invoices) {
      if (inv.category !== 'Pharmacy Charges' || inv.paymentStatus === 'Cancelled') continue;
      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          if (entry.date !== today) continue;
          const m = (entry.mode || 'Cash').toLowerCase();
          const amt = Number(entry.amount) || 0;
          if (entry.type === 'Due Received') {
            if (m === 'upi' || m.includes('phonepe')) cumPhonePeToday += amt;
            else if (m === 'cash') cumCashToday += amt;
          } else if (entry.type === 'Initial' && !(inv.notes || '').startsWith('Linked from Pharmacy Bill')) {
            if (m === 'upi' || m.includes('phonepe')) cumPhonePeToday += amt;
            else if (m === 'cash') cumCashToday += amt;
          } else if (entry.type === 'Refund') {
            if (m === 'upi' || m.includes('phonepe')) cumPhonePeToday -= amt;
            else if (m === 'cash') cumCashToday -= amt;
          }
        }
      }
    }

    return {
      cumCashToday: Number(cumCashToday.toFixed(2)),
      cumPhonePeToday: Number(cumPhonePeToday.toFixed(2)),
    };
  };

  const pharmacyExpenses = useMemo(
    () =>
      expenses
        .filter(isPharmacyOrDistributorExpense)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.voucherNo || '').localeCompare(a.voucherNo || '')),
    [expenses]
  );

  const filteredPharmacyExpenses = useMemo(() => {
    const today = todayStr();
    const curMonth = today.slice(0, 7);
    return pharmacyExpenses.filter((ex) => {
      const d = ex.date || '';
      if (phmExpDateMode === 'today') return d === today;
      if (phmExpDateMode === 'month') return d.startsWith(curMonth);
      if (phmExpDateMode === 'custom') {
        if (phmExpFrom && d < phmExpFrom) return false;
        if (phmExpTo && d > phmExpTo) return false;
      }
      return true;
    });
  }, [pharmacyExpenses, phmExpDateMode, phmExpFrom, phmExpTo]);

  const phmExpPeriodLabel = useMemo(() => {
    if (phmExpDateMode === 'today') return `Today (${todayStr()})`;
    if (phmExpDateMode === 'month') return `Month (${todayStr().slice(0, 7)})`;
    if (phmExpDateMode === 'custom') return `${phmExpFrom || 'Start'} to ${phmExpTo || 'End'}`;
    return 'All Dates';
  }, [phmExpDateMode, phmExpFrom, phmExpTo]);

  const posCheckoutRef = useRef<(shouldPrint?: boolean) => void>(handleCheckout);
  posCheckoutRef.current = handleCheckout;

  useEffect(() => {
    if (tab !== 'pos') return;
    const MODES: PharmacySale['paymentMode'][] = ['Cash', 'PhonePe', 'DMK Account', 'Credit', 'Mixed'];
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        posBarcodeInputRef.current?.focus();
        posBarcodeInputRef.current?.select?.();
      } else if (e.key === 'F4') {
        e.preventDefault();
        const input = posPatientBoxRef.current?.querySelector('input');
        input?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        setPosMode((prev) => {
          const idx = MODES.indexOf(prev);
          return MODES[(idx + 1) % MODES.length];
        });
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (cart.length > 0 && !savingSale && !isNewSaleLockedBySlhdsc) {
          e.preventDefault();
          posCheckoutRef.current(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, cart.length, savingSale, isNewSaleLockedBySlhdsc]);

  const classifyPharmacyExpenseKind = (exp: Expense): 'expense_out' | 'change_in' | 'distributor_payment' => {
    if (exp.entryType === 'expense_out') return 'expense_out';
    if (exp.entryType === 'change_in') return 'change_in';
    if (exp.entryType === 'distributor_payment') return 'distributor_payment';
    const cat = (exp.category || '').toLowerCase();
    if (cat === 'pharmacy change in') return 'change_in';
    if (cat === 'pharmacy expenses out') return 'expense_out';
    return 'distributor_payment';
  };

  const computeTodayPharmacyLedger = (excludeVoucherNo?: string) => {
    const today = todayStr();
    let cumExpOutCashToday = 0;
    let cumExpOutUpiToday = 0;
    let cumChangeInCashToday = 0;
    let cumChangeInUpiToday = 0;
    let cumDistCashOutToday = 0;
    let cumDistUpiOutToday = 0;
    let cumDistBankToday = 0;

    for (const exp of pharmacyExpenses) {
      if (exp.date !== today) continue;
      if (excludeVoucherNo && exp.voucherNo === excludeVoucherNo) continue;
      const amt = Math.max(0, Number(exp.amount) || 0);
      if (amt <= 0) continue;
      const kind = classifyPharmacyExpenseKind(exp);
      const isCash = (exp.paymentMode || 'Cash').toLowerCase() === 'cash';
      const isUpi = (exp.paymentMode || '').toLowerCase() === 'upi' || (exp.paymentMode || '').toLowerCase().includes('phonepe');

      if (kind === 'expense_out') {
        if (isCash) cumExpOutCashToday += amt;
        else if (isUpi) cumExpOutUpiToday += amt;
      } else if (kind === 'change_in') {
        if (isCash) cumChangeInCashToday += amt;
        else if (isUpi) cumChangeInUpiToday += amt;
      } else {
        if (isCash) cumDistCashOutToday += amt;
        else if (isUpi) cumDistUpiOutToday += amt;
        else cumDistBankToday += amt;
      }
    }

    const cumUpiOutToday = Number((cumExpOutUpiToday + cumDistUpiOutToday - cumChangeInUpiToday).toFixed(2));
    return {
      cumExpOutCashToday: Number(cumExpOutCashToday.toFixed(2)),
      cumExpOutUpiToday: Number(cumExpOutUpiToday.toFixed(2)),
      cumChangeInToday: Number(cumChangeInCashToday.toFixed(2)),
      cumChangeInUpiToday: Number(cumChangeInUpiToday.toFixed(2)),
      cumDistCashOutToday: Number(cumDistCashOutToday.toFixed(2)),
      cumDistUpiOutToday: cumUpiOutToday,
      cumDistBankToday: Number(cumDistBankToday.toFixed(2)),
    };
  };

  const computeOpenShiftTotals = (excludeInvoiceNo?: string, excludeVoucherNo?: string) => {
    const lastCloseMs = latestClosing?.closedAtMs || 0;
    const lastCloseDate = latestClosing?.date || '';
    const openingFloat = latestClosing ? Number(latestClosing.remainingFloat || 0) : 0;

    type DayDetailRow = {
      date: string;
      bills: number;
      cashIn: number;
      phonePeIn: number;
      cardBankIn: number;
      dueCreated: number;
      returnsCash: number;
      returnsUpi: number;
      expOutCash: number;
      expOutUpi: number;
      changeInCash: number;
      changeInUpi: number;
      distCashOut: number;
      distUpiOut: number;
      distBankOut: number;
      netCash: number;
      netPhonePe: number;
    };

    const dayMap = new Map<string, DayDetailRow>();
    const ensureDay = (dStr: string): DayDetailRow => {
      const key = dStr || todayStr();
      let row = dayMap.get(key);
      if (!row) {
        row = {
          date: key,
          bills: 0,
          cashIn: 0,
          phonePeIn: 0,
          cardBankIn: 0,
          dueCreated: 0,
          returnsCash: 0,
          returnsUpi: 0,
          expOutCash: 0,
          expOutUpi: 0,
          changeInCash: 0,
          changeInUpi: 0,
          distCashOut: 0,
          distUpiOut: 0,
          distBankOut: 0,
          netCash: 0,
          netPhonePe: 0,
        };
        dayMap.set(key, row);
      }
      return row;
    };

    let cashSalesSinceClose = 0;
    let phonePeSinceClose = 0;
    let cardBankSinceClose = 0;
    let dueCreatedSinceClose = 0;
    let returnsCashSinceClose = 0;
    let returnsUpiSinceClose = 0;
    let expOutCashSinceClose = 0;
    let expOutUpiSinceClose = 0;
    let changeInCashSinceClose = 0;
    let changeInUpiSinceClose = 0;
    let distCashOutSinceClose = 0;
    let distUpiOutSinceClose = 0;
    let distBankSinceClose = 0;

    for (const s of sales) {
      if (s.status === 'Cancelled') continue;
      if (excludeInvoiceNo && s.invoiceNo === excludeInvoiceNo) continue;
      const saleMs = getPhmRecordTimeMs(s, 'saleTimeMs');
      if (!isPhmSinceClose(saleMs, s.saleDate, lastCloseMs, lastCloseDate)) continue;

      const dayRow = ensureDay(s.saleDate || todayStr());
      if (s.status === 'Returned' || s.paymentStatus === 'Refunded') {
        const refAmt = s.paidAmount ?? s.totalAmount;
        if (s.splitPayments && s.splitPayments.length > 0) {
          for (const sp of s.splitPayments) {
            const amt = Number(sp.amount) || 0;
            if (amt <= 0) continue;
            const m = (sp.mode || '').toLowerCase();
            if (m === 'credit' || m === 'due') continue;
            if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
              returnsUpiSinceClose += amt;
              dayRow.returnsUpi += amt;
            } else if (!m.includes('dmk') && m !== 'card' && m !== 'bank transfer' && m !== 'bank') {
              returnsCashSinceClose += amt;
              dayRow.returnsCash += amt;
            }
          }
        } else {
          const m = (s.paymentMode || 'Cash').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            returnsUpiSinceClose += refAmt;
            dayRow.returnsUpi += refAmt;
          } else if (m !== 'credit' && !m.includes('dmk') && m !== 'card' && m !== 'bank transfer' && m !== 'bank') {
            returnsCashSinceClose += refAmt;
            dayRow.returnsCash += refAmt;
          }
        }
        continue;
      }

      dayRow.bills += 1;
      if (s.splitPayments && s.splitPayments.length > 0) {
        for (const sp of s.splitPayments) {
          const amt = Number(sp.amount) || 0;
          if (amt <= 0) continue;
          const m = (sp.mode || '').toLowerCase();
          if (m === 'credit' || m === 'due') {
            dueCreatedSinceClose += amt;
            dayRow.dueCreated += amt;
          } else if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            phonePeSinceClose += amt;
            dayRow.phonePeIn += amt;
          } else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank') {
            cardBankSinceClose += amt;
            dayRow.cardBankIn += amt;
          } else {
            cashSalesSinceClose += amt;
            dayRow.cashIn += amt;
          }
        }
      } else {
        const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
        const dueAmt = Math.max(0, s.totalAmount - paid);
        dueCreatedSinceClose += dueAmt;
        dayRow.dueCreated += dueAmt;
        if (paid > 0) {
          const m = (s.paymentMode || 'Cash').toLowerCase();
          if (m === 'upi' || m.includes('phonepe') || m.includes('gpay') || m.includes('paytm')) {
            phonePeSinceClose += paid;
            dayRow.phonePeIn += paid;
          } else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank') {
            cardBankSinceClose += paid;
            dayRow.cardBankIn += paid;
          } else if (m !== 'credit') {
            cashSalesSinceClose += paid;
            dayRow.cashIn += paid;
          }
        }
      }
    }

    for (const inv of invoices) {
      if (inv.category !== 'Pharmacy Charges' || inv.paymentStatus === 'Cancelled') continue;
      const isLinked = (inv.notes || '').startsWith('Linked from Pharmacy Bill');
      const invCreatedMs = getPhmRecordTimeMs(inv, 'createdAt');
      const invUpdatedMs = getPhmRecordTimeMs(inv, 'updatedAt');

      if (!isLinked && isPhmSinceClose(invCreatedMs, inv.date, lastCloseMs, lastCloseDate)) {
        const dayRow = ensureDay(inv.date || todayStr());
        dayRow.bills += 1;
        if (inv.paymentStatus !== 'Refunded') {
          const dAmt = Math.max(0, inv.balanceDue || 0);
          dueCreatedSinceClose += dAmt;
          dayRow.dueCreated += dAmt;
        }
        if (!(inv.paymentHistory && inv.paymentHistory.length > 0)) {
          if (inv.paymentStatus === 'Refunded') {
            const m = (inv.paymentMode || 'Cash').toLowerCase();
            if (m === 'upi' || m.includes('phonepe')) {
              returnsUpiSinceClose += inv.paidAmount || 0;
              dayRow.returnsUpi += inv.paidAmount || 0;
            } else if (m === 'cash') {
              returnsCashSinceClose += inv.paidAmount || 0;
              dayRow.returnsCash += inv.paidAmount || 0;
            }
          } else if (inv.paidAmount > 0) {
            const m = (inv.paymentMode || 'Cash').toLowerCase();
            if (m === 'upi' || m.includes('phonepe')) {
              phonePeSinceClose += inv.paidAmount;
              dayRow.phonePeIn += inv.paidAmount;
            } else if (m.includes('dmk') || m === 'card' || m === 'bank transfer' || m === 'bank') {
              cardBankSinceClose += inv.paidAmount;
              dayRow.cardBankIn += inv.paidAmount;
            } else if (m === 'cash') {
              cashSalesSinceClose += inv.paidAmount;
              dayRow.cashIn += inv.paidAmount;
            }
          }
        }
      }

      if (inv.paymentHistory && inv.paymentHistory.length > 0) {
        for (const entry of inv.paymentHistory) {
          const entryMs = entry.timestampMs || (entry.type === 'Initial' ? invCreatedMs : invUpdatedMs > invCreatedMs ? invUpdatedMs : invCreatedMs);
          if (entry.type === 'Initial' && isLinked) continue;
          if (!isPhmSinceClose(entryMs, entry.date, lastCloseMs, lastCloseDate)) continue;
          const m = (entry.mode || 'Cash').toLowerCase();
          const amt = Number(entry.amount) || 0;
          if (amt <= 0) continue;
          const dayRow = ensureDay(entry.date || inv.date || todayStr());
          if (entry.type === 'Due Received' || (entry.type === 'Initial' && !isLinked)) {
            if (m === 'upi' || m.includes('phonepe')) {
              phonePeSinceClose += amt;
              dayRow.phonePeIn += amt;
            } else if (m === 'card' || m === 'bank transfer' || m === 'bank') {
              cardBankSinceClose += amt;
              dayRow.cardBankIn += amt;
            } else if (m === 'cash') {
              cashSalesSinceClose += amt;
              dayRow.cashIn += amt;
            }
          } else if (entry.type === 'Refund') {
            if (m === 'upi' || m.includes('phonepe')) {
              returnsUpiSinceClose += amt;
              dayRow.returnsUpi += amt;
            } else if (m === 'cash') {
              returnsCashSinceClose += amt;
              dayRow.returnsCash += amt;
            }
          }
        }
      }
    }

    for (const exp of pharmacyExpenses) {
      if (excludeVoucherNo && exp.voucherNo === excludeVoucherNo) continue;
      const expMs = getPhmRecordTimeMs(exp, 'createdAt');
      if (!isPhmSinceClose(expMs, exp.date, lastCloseMs, lastCloseDate)) continue;
      const amt = Math.max(0, Number(exp.amount) || 0);
      if (amt <= 0) continue;
      const kind = classifyPharmacyExpenseKind(exp);
      const isCash = (exp.paymentMode || 'Cash').toLowerCase() === 'cash';
      const isUpi = (exp.paymentMode || '').toLowerCase() === 'upi' || (exp.paymentMode || '').toLowerCase().includes('phonepe');
      const dayRow = ensureDay(exp.date || todayStr());

      if (kind === 'expense_out') {
        if (isCash) {
          expOutCashSinceClose += amt;
          dayRow.expOutCash += amt;
        } else if (isUpi) {
          expOutUpiSinceClose += amt;
          dayRow.expOutUpi += amt;
        }
      } else if (kind === 'change_in') {
        if (isCash) {
          changeInCashSinceClose += amt;
          dayRow.changeInCash += amt;
        } else if (isUpi) {
          changeInUpiSinceClose += amt;
          dayRow.changeInUpi += amt;
        }
      } else {
        if (isCash) {
          distCashOutSinceClose += amt;
          dayRow.distCashOut += amt;
        } else if (isUpi) {
          distUpiOutSinceClose += amt;
          dayRow.distUpiOut += amt;
        } else {
          distBankSinceClose += amt;
          dayRow.distBankOut += amt;
        }
      }
    }

    const shiftDayDetails = Array.from(dayMap.values())
      .map((r) => ({
        ...r,
        cashIn: Number(r.cashIn.toFixed(2)),
        phonePeIn: Number(r.phonePeIn.toFixed(2)),
        cardBankIn: Number(r.cardBankIn.toFixed(2)),
        dueCreated: Number(r.dueCreated.toFixed(2)),
        returnsCash: Number(r.returnsCash.toFixed(2)),
        returnsUpi: Number(r.returnsUpi.toFixed(2)),
        expOutCash: Number(r.expOutCash.toFixed(2)),
        expOutUpi: Number(r.expOutUpi.toFixed(2)),
        changeInCash: Number(r.changeInCash.toFixed(2)),
        changeInUpi: Number(r.changeInUpi.toFixed(2)),
        distCashOut: Number(r.distCashOut.toFixed(2)),
        distUpiOut: Number(r.distUpiOut.toFixed(2)),
        distBankOut: Number(r.distBankOut.toFixed(2)),
        netCash: Number((r.cashIn + r.changeInCash - r.returnsCash - r.expOutCash - r.distCashOut).toFixed(2)),
        netPhonePe: Number((r.phonePeIn + r.changeInUpi - r.returnsUpi - r.expOutUpi - r.distUpiOut).toFixed(2)),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const netCashSalesSinceClose = Number((cashSalesSinceClose - returnsCashSinceClose).toFixed(2));
    const netPhonePeSinceClose = Number((phonePeSinceClose - returnsUpiSinceClose).toFixed(2));
    const upiOutSinceClose = Number((expOutUpiSinceClose + distUpiOutSinceClose - changeInUpiSinceClose).toFixed(2));

    return {
      openingFloat: Number(openingFloat.toFixed(2)),
      cashSalesSinceClose: netCashSalesSinceClose,
      grossCashInSinceClose: Number(cashSalesSinceClose.toFixed(2)),
      returnsCashSinceClose: Number(returnsCashSinceClose.toFixed(2)),
      phonePeSinceClose: netPhonePeSinceClose,
      grossPhonePeInSinceClose: Number(phonePeSinceClose.toFixed(2)),
      returnsUpiSinceClose: Number(returnsUpiSinceClose.toFixed(2)),
      cardBankSinceClose: Number(cardBankSinceClose.toFixed(2)),
      dueCreatedSinceClose: Number(dueCreatedSinceClose.toFixed(2)),
      expOutCashSinceClose: Number(expOutCashSinceClose.toFixed(2)),
      expOutUpiSinceClose: Number(expOutUpiSinceClose.toFixed(2)),
      changeInCashSinceClose: Number(changeInCashSinceClose.toFixed(2)),
      changeInUpiSinceClose: Number(changeInUpiSinceClose.toFixed(2)),
      distCashOutSinceClose: Number(distCashOutSinceClose.toFixed(2)),
      distUpiOutSinceClose: Number(distUpiOutSinceClose.toFixed(2)),
      distBankSinceClose: Number(distBankSinceClose.toFixed(2)),
      upiOutSinceClose,
      shiftDayDetails,
    };
  };

  const liveCounterStatus = useMemo(() => {
    void counterAdjTick;
    const { cumCashToday, cumPhonePeToday } = computeTodayCumCashPhonePe();
    const phmLedger = computeTodayPharmacyLedger();
    const shift = computeOpenShiftTotals();
    const adj = getDailyCounterAdj();

    const cashInCounter = Number(
      (
        shift.openingFloat +
        shift.cashSalesSinceClose +
        shift.changeInCashSinceClose -
        shift.expOutCashSinceClose -
        shift.distCashOutSinceClose +
        adj.cashDelta
      ).toFixed(2)
    );
    const phonePeInCounter = Number((shift.phonePeSinceClose - shift.upiOutSinceClose + adj.phonePeDelta).toFixed(2));
    return {
      openingFloat: shift.openingFloat,
      cashSalesSinceClose: shift.cashSalesSinceClose,
      grossCashInSinceClose: shift.grossCashInSinceClose,
      returnsCashSinceClose: shift.returnsCashSinceClose,
      phonePeSinceClose: shift.phonePeSinceClose,
      cardBankSinceClose: shift.cardBankSinceClose,
      dueCreatedSinceClose: shift.dueCreatedSinceClose,
      expOutCashSinceClose: shift.expOutCashSinceClose,
      changeInCashSinceClose: shift.changeInCashSinceClose,
      distCashOutSinceClose: shift.distCashOutSinceClose,
      distDigitalOutSinceClose: Number((shift.distUpiOutSinceClose + shift.distBankSinceClose).toFixed(2)),
      upiOutSinceClose: shift.upiOutSinceClose,
      shiftDayDetails: shift.shiftDayDetails,
      cumCashToday,
      cumPhonePeToday,
      cumExpOutToday: phmLedger.cumExpOutCashToday,
      cumChangeInToday: phmLedger.cumChangeInToday,
      cumDistCashOutToday: phmLedger.cumDistCashOutToday,
      cumDistUpiOutToday: phmLedger.cumDistUpiOutToday,
      cumDistBankToday: phmLedger.cumDistBankToday,
      adjCashDelta: adj.cashDelta,
      adjPhonePeDelta: adj.phonePeDelta,
      cashInCounter,
      phonePeInCounter,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales, invoices, pharmacyExpenses, latestClosing, counterAdjTick]);

  const computeTodayCounterBefore = (excludeInvoiceNo?: string, excludeVoucherNo?: string) => {
    const shift = computeOpenShiftTotals(excludeInvoiceNo, excludeVoucherNo);
    const adj = getDailyCounterAdj();
    return {
      cashBefore: Number(
        (
          shift.openingFloat +
          shift.cashSalesSinceClose +
          shift.changeInCashSinceClose -
          shift.expOutCashSinceClose -
          shift.distCashOutSinceClose +
          adj.cashDelta
        ).toFixed(2)
      ),
      phonePeBefore: Number((shift.phonePeSinceClose - shift.upiOutSinceClose + adj.phonePeDelta).toFixed(2)),
    };
  };

  const handleRecordPharmacyExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateExpense || savingPhmExp) return;
    if (isNewExpLockedBySlhdsc) {
      onError?.(`Send SLHDSC WhatsApp message for ${pendingExpSlhdsc?.voucherNo} first to enable the next expense entry.`);
      openExpSlhdscModal();
      return;
    }
    const amt = Math.max(0, Number(phmExpAmount) || 0);
    if (amt <= 0) {
      onError?.('Please enter an amount greater than 0.');
      return;
    }
    const chosenStaff =
      (phmExpStaff || selectedBillingStaff || counterStaffNames[0] || staffName).trim().slice(0, 120) || staffName;
    const prefix = phmExpEntryType === 'change_in' ? 'PHM-CHG' : 'PHM-EXP';
    const seqRe = new RegExp(`^${prefix}-(\\d+)$`, 'i');
    let maxSeq = 0;
    for (const ex of pharmacyExpenses) {
      const m = (ex.voucherNo || '').trim().match(seqRe);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    const defaultDesc =
      phmExpEntryType === 'change_in'
        ? `Pharmacy Change In added by ${chosenStaff}`
        : `Pharmacy Expenses Out recorded by ${chosenStaff}`;
    const voucherNo = `${prefix}-${String(maxSeq + 1).padStart(4, '0')}`;
    const entryDate = phmExpDate || todayStr();
    const desc = (phmExpDesc.trim() || defaultDesc).slice(0, 400);

    setSavingPhmExp(true);
    try {
      await onCreateExpense({
        voucherNo,
        date: entryDate,
        category: phmExpEntryType === 'change_in' ? 'Pharmacy Change In' : 'Pharmacy Expenses Out',
        description: desc,
        amount: Number(amt.toFixed(2)),
        paymentMode: phmExpMode,
        paidBy: chosenStaff,
        counterType: 'pharmacy',
        entryType: phmExpEntryType,
      });
      const snapshot: PhmExpSlhdscSnapshot = {
        voucherNo,
        entryType: phmExpEntryType,
        date: entryDate,
        staff: chosenStaff,
        paymentMode: phmExpMode,
        amount: Number(amt.toFixed(2)),
        description: desc,
        timeStr: formatWaTimestamp(),
      };
      setLastSavedPhmExp(snapshot);
      setPendingExpSlhdsc(snapshot);
      try {
        localStorage.setItem(`pharmacy_pending_exp_slhdsc_${todayStr()}`, JSON.stringify(snapshot));
      } catch {
        // Ignore storage errors
      }
      setPhmExpAmount('');
      setPhmExpDesc('');
      onNotify?.(
        `${snapshot.entryType === 'change_in' ? 'Change In' : 'Expense Out'} ${snapshot.voucherNo} (${formatRs(snapshot.amount)}) recorded.`
      );
      setPosExpenseSuccessMsg(
        `${snapshot.entryType === 'change_in' ? 'Change In' : 'Expense Out'} ${snapshot.voucherNo} (${formatRs(snapshot.amount)}) recorded successfully!`
      );
      setTimeout(() => {
        setPosExpenseSuccessMsg('');
      }, 5000);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to save pharmacy entry.');
    } finally {
      setSavingPhmExp(false);
    }
  };

  const openExpSlhdscModal = (overrideTarget?: PhmExpSlhdscSnapshot) => {
    const target = overrideTarget || activeLastPhmExp;
    if (!target) return;
    const before = computeTodayCounterBefore(undefined, target.voucherNo);
    setExpSlhdscForm({
      voucherNo: target.voucherNo,
      entryType: target.entryType,
      dateTime: target.timeStr || formatWaTimestamp(),
      staff: target.staff || selectedBillingStaff || counterStaffNames[0] || staffName,
      cashBefore: String(before.cashBefore),
      phonePeBefore: String(before.phonePeBefore),
      paymentMode: target.paymentMode || 'Cash',
      amount: String(target.amount),
      description: target.description,
    });
    setExpSlhdscModalOpen(true);
  };

  const expSlhdscFinalCash = useMemo(() => {
    const before = Number(expSlhdscForm.cashBefore) || 0;
    const amt = Math.max(0, Number(expSlhdscForm.amount) || 0);
    if (expSlhdscForm.paymentMode !== 'Cash') return Number(before.toFixed(2));
    return Number((expSlhdscForm.entryType === 'change_in' ? before + amt : before - amt).toFixed(2));
  }, [expSlhdscForm]);

  const expSlhdscFinalPhonePe = useMemo(() => {
    const before = Number(expSlhdscForm.phonePeBefore) || 0;
    const amt = Math.max(0, Number(expSlhdscForm.amount) || 0);
    if (expSlhdscForm.paymentMode !== 'UPI' && expSlhdscForm.paymentMode !== 'PhonePe') return Number(before.toFixed(2));
    return Number((expSlhdscForm.entryType === 'change_in' ? before + amt : before - amt).toFixed(2));
  }, [expSlhdscForm]);

  const buildExpSlhdscMessage = () => {
    const amt = Math.max(0, Number(expSlhdscForm.amount) || 0);
    const modeLabel =
      expSlhdscForm.paymentMode === 'UPI'
        ? 'PhonePe'
        : expSlhdscForm.paymentMode === 'Card' || expSlhdscForm.paymentMode === 'Bank Transfer'
          ? 'DMK Account'
          : expSlhdscForm.paymentMode;
    const entryLine =
      expSlhdscForm.entryType === 'change_in'
        ? `🔁 Expenses Out Change In: +${formatRs(amt)} (${modeLabel})`
        : `💸 Expenses Out: -${formatRs(amt)} (${modeLabel})`;
    return [
      '💊 *PHARMACY EXPENSE / CHANGE ENTRY* (Shri Lakshmi Pharmacy Daily Counter)',
      `🧾 Voucher: ${expSlhdscForm.voucherNo}`,
      `📅 Date & Time: ${expSlhdscForm.dateTime}`,
      `🧑‍⚕️ Staff: ${expSlhdscForm.staff || staffName}`,
      `💵 Cash In Counter (Before): ${formatRs(Number(expSlhdscForm.cashBefore) || 0)}`,
      `📱 PhonePe (Before): ${formatRs(Number(expSlhdscForm.phonePeBefore) || 0)}`,
      entryLine,
      `📝 Reason: ${expSlhdscForm.description || '-'}`,
      `💵 *Final Cash In Counter: ${formatRs(expSlhdscFinalCash)}*`,
      `📱 *Final Cash In PhonePe: ${formatRs(expSlhdscFinalPhonePe)}*`,
    ].join('\n');
  };

  const handleConfirmSendExpSlhdsc = (openWa = true) => {
    const msg = buildExpSlhdscMessage();
    navigator.clipboard?.writeText(msg).catch(() => {});
    if (openWa) {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      const unlockedVoucher = pendingExpSlhdsc?.voucherNo;
      if (unlockedVoucher && unlockedVoucher === expSlhdscForm.voucherNo) {
        setPendingExpSlhdsc(null);
        try {
          localStorage.removeItem(`pharmacy_pending_exp_slhdsc_${todayStr()}`);
        } catch {
          // Ignore storage errors
        }
      }
      onNotify?.(
        unlockedVoucher
          ? `SLHDSC WhatsApp opened for ${unlockedVoucher} — next expense entry unlocked.`
          : `SLHDSC WhatsApp opened for ${expSlhdscForm.voucherNo}.`
      );
    } else {
      onNotify?.(
        pendingExpSlhdsc
          ? 'SLHDSC expense message copied. Click "Send to SLHDSC WhatsApp" to unlock next expense entry.'
          : 'SLHDSC expense message copied to clipboard.'
      );
    }
    setExpSlhdscModalOpen(false);
  };

  const handleSendPatientBillPdf = async () => {
    const useCart = cart.length > 0;
    const srcItems = useCart ? cart : activeLastSale?.items || [];
    if (srcItems.length === 0) return;

    const patId = useCart ? posPatientId : activeLastSale?.patientId || '';
    const pat = patients.find((p) => p.id === patId);
    const patName = pat?.fullName || (useCart ? posWalkIn : activeLastSale?.patientName) || 'Walk-in Customer';
    const rawDigits = (pat?.whatsapp || pat?.phone || '').replace(/\D/g, '');
    const waPhone = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;

    let saleForPdf: PharmacySale;
    if (!useCart && activeLastSale) {
      saleForPdf = activeLastSale;
    } else {
      const paid =
        posMode === 'Mixed'
          ? splitTotalPaid
          : posPaid !== ''
            ? Number(posPaid)
            : posMode === 'Credit'
              ? 0
              : totalAmount;
      const status: PharmacySale['paymentStatus'] =
        paid >= totalAmount ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
      saleForPdf = {
        id: 'DRAFT',
        invoiceNo: `PHM-DRAFT-${todayStr().replace(/-/g, '')}`,
        patientId: pat?.id || '',
        patientName: patName,
        items: cart.map(({ maxQty: _m, expired: _e, packPrice: _pp, ...rest }) => rest),
        subtotal,
        discount: posDiscount,
        ...(posDiscount > 0 ? { discountType: posDiscountMode, discountValue: posDiscountValue } : {}),
        gstAmount: Number(gstAmount.toFixed(2)),
        totalAmount,
        paidAmount: paid,
        paymentMode: posMode,
        ...(posMode === 'Mixed' ? { splitPayments: splitEntries } : {}),
        paymentStatus: status,
        billingStaff: (selectedBillingStaff || counterStaffNames[0] || staffName).trim() || staffName,
        saleDate: todayStr(),
        status: 'Completed',
        createdBy: staffName,
      };
    }

    const pdfFile = createPharmacySalePdfFile(saleForPdf);
    const canShareFile =
      typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function' &&
      navigator.canShare({ files: [pdfFile] });

    if (canShareFile) {
      try {
        await navigator.share({
          files: [pdfFile],
          title: `Pharmacy Bill ${saleForPdf.invoiceNo}`,
        });
        onNotify?.(`Bill PDF shared directly for ${patName} (${pdfFile.name}).`);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Fall through to WhatsApp Web fallback when share sheet is blocked (e.g. iframe/desktop)
      }
    }

    downloadPharmacySalePdf(saleForPdf);
    window.open(waPhone ? `https://wa.me/${waPhone}` : 'https://wa.me/', '_blank', 'noopener,noreferrer');
    onNotify?.(
      waPhone
        ? `Desktop browsers cannot attach files directly to wa.me links — PDF saved (${pdfFile.name}) & WhatsApp opened for ${patName}; drop/attach the file to send.`
        : `Desktop browsers cannot attach files directly to wa.me links — PDF saved (${pdfFile.name}) & WhatsApp opened; select patient chat and attach the file.`
    );
  };

  const openSlhdscModal = () => {
    const useCart = cart.length > 0;
    const sourceSale = !useCart ? activeLastSale : null;
    const before = computeTodayCounterBefore(sourceSale?.invoiceNo);
    const activeStaff =
      (useCart
        ? selectedBillingStaff
        : sourceSale?.billingStaff || selectedBillingStaff) ||
      counterStaffNames[0] ||
      staffName;

    let patLabel = 'Walk-in';
    let saleAmt = 0;
    let payModeLabel = 'Cash';
    let payStatusLabel = 'Full Received';
    let saleCashIn = 0;
    let salePhonePeIn = 0;

    if (useCart) {
      const pat = patients.find((p) => p.id === posPatientId);
      patLabel = (pat?.fullName || posWalkIn || 'Walk-in').trim() || 'Walk-in';
      saleAmt = totalAmount;
      const paid =
        posMode === 'Mixed'
          ? splitTotalPaid
          : posPaid !== ''
            ? Number(posPaid)
            : posMode === 'Credit'
              ? 0
              : totalAmount;
      if (posMode === 'Mixed') {
        const parts: string[] = [];
        splitEntries.forEach((sp) => {
          if (sp.amount <= 0) return;
          if (sp.mode === 'Cash') saleCashIn += sp.amount;
          if (sp.mode === 'UPI') salePhonePeIn += sp.amount;
          parts.push(`${sp.mode === 'UPI' ? 'PhonePe' : sp.mode} ${formatRs(sp.amount)}`);
        });
        payModeLabel = parts.length > 0 ? parts.join(' + ') : 'Mixed';
      } else {
        payModeLabel = posMode === 'UPI' ? 'PhonePe' : posMode;
        if (posMode === 'Cash') saleCashIn = paid;
        else if (posMode === 'UPI') salePhonePeIn = paid;
      }
      payStatusLabel =
        saleAmt === 0 || paid >= saleAmt
          ? 'Full Received'
          : paid > 0
            ? `Partial Received (${formatRs(paid)})`
            : 'Credit / Pending';
    } else if (sourceSale) {
      patLabel =
        sourceSale.patientName === 'Walk-in Customer'
          ? 'Walk-in'
          : sourceSale.patientName || 'Walk-in';
      saleAmt = sourceSale.totalAmount || 0;
      const paid =
        sourceSale.paidAmount ?? (sourceSale.paymentMode === 'Credit' ? 0 : saleAmt);
      if (sourceSale.splitPayments && sourceSale.splitPayments.length > 0) {
        const parts: string[] = [];
        sourceSale.splitPayments.forEach((sp) => {
          if (sp.amount <= 0) return;
          const m = (sp.mode || '').toLowerCase();
          if (m === 'cash') saleCashIn += sp.amount;
          if (m === 'upi' || m.includes('phonepe')) salePhonePeIn += sp.amount;
          parts.push(`${sp.mode === 'UPI' ? 'PhonePe' : sp.mode} ${formatRs(sp.amount)}`);
        });
        payModeLabel = parts.length > 0 ? parts.join(' + ') : 'Mixed';
      } else {
        payModeLabel =
          sourceSale.paymentMode === 'UPI' ? 'PhonePe' : sourceSale.paymentMode || 'Cash';
        if (sourceSale.paymentMode === 'Cash') saleCashIn = paid;
        else if (sourceSale.paymentMode === 'UPI' || sourceSale.paymentMode === 'PhonePe') salePhonePeIn = paid;
      }
      payStatusLabel =
        saleAmt === 0 || paid >= saleAmt
          ? 'Full Received'
          : paid > 0
            ? `Partial Received (${formatRs(paid)})`
            : 'Credit / Pending';
    }

    setSlhdscForm({
      dateTime: formatWaTimestamp(),
      staff: activeStaff,
      cashBefore: String(before.cashBefore),
      phonePeBefore: String(before.phonePeBefore),
      patientName: patLabel,
      saleAmount: String(saleAmt),
      paymentMode: payModeLabel,
      paymentStatus: payStatusLabel,
      saleCashIn,
      salePhonePeIn,
      oldDueReceived: '0',
      oldDueMode: 'Cash',
      expensesOut: '0',
      expensesChangeIn: '0',
      returnAmount: '0',
      returnMode: 'Cash',
      isUnsavedCart: useCart,
    });
    setSlhdscModalOpen(true);
  };

  const slhdscFinalCash = useMemo(() => {
    const before = Number(slhdscForm.cashBefore) || 0;
    const dueCash = slhdscForm.oldDueMode === 'Cash' ? Math.max(0, Number(slhdscForm.oldDueReceived) || 0) : 0;
    const expOut = Math.max(0, Number(slhdscForm.expensesOut) || 0);
    const expChg = Math.max(0, Number(slhdscForm.expensesChangeIn) || 0);
    const retCash = slhdscForm.returnMode === 'Cash' ? Math.abs(Number(slhdscForm.returnAmount) || 0) : 0;
    return Number((before + slhdscForm.saleCashIn + dueCash - expOut + expChg - retCash).toFixed(2));
  }, [slhdscForm]);

  const slhdscFinalPhonePe = useMemo(() => {
    const before = Number(slhdscForm.phonePeBefore) || 0;
    const dueUpi = slhdscForm.oldDueMode === 'PhonePe' ? Math.max(0, Number(slhdscForm.oldDueReceived) || 0) : 0;
    const retUpi = slhdscForm.returnMode === 'PhonePe' ? Math.abs(Number(slhdscForm.returnAmount) || 0) : 0;
    return Number((before + slhdscForm.salePhonePeIn + dueUpi - retUpi).toFixed(2));
  }, [slhdscForm]);

  const buildSlhdscMessage = () => {
    const retAmt = Math.abs(Number(slhdscForm.returnAmount) || 0);
    const oldDueAmt = Math.max(0, Number(slhdscForm.oldDueReceived) || 0);
    const expOutAmt = Math.max(0, Number(slhdscForm.expensesOut) || 0);
    const expChgAmt = Math.max(0, Number(slhdscForm.expensesChangeIn) || 0);
    return [
      '💊 *PHARMACY SALES & CASH ENTRY* (Shri Lakshmi Pharmacy Daily Counter)',
      `📅 Date & Time: ${slhdscForm.dateTime}`,
      `🧑‍⚕️ Staff: ${slhdscForm.staff || staffName}`,
      `💵 Cash In Counter (Before): ${formatRs(Number(slhdscForm.cashBefore) || 0)}`,
      `📱 PhonePe (Before): ${formatRs(Number(slhdscForm.phonePeBefore) || 0)}`,
      `👤 Patient Name: ${slhdscForm.patientName || 'Walk-in'}`,
      `💰 Sale Amount: ${formatRs(Number(slhdscForm.saleAmount) || 0)}`,
      `💳 Payment Mode: ${slhdscForm.paymentMode || 'Cash'}`,
      `✅ Payment Status: ${slhdscForm.paymentStatus || 'Full Received'}`,
      `🔄 Old Due Received: ${oldDueAmt > 0 ? `${formatRs(oldDueAmt)} (${slhdscForm.oldDueMode})` : '₹0'}`,
      `💸 Expenses Out: ${formatRs(expOutAmt)}`,
      `🔁 Expenses Out Change In: ${formatRs(expChgAmt)}`,
      `↩️ Return to Customer: ${retAmt > 0 ? `-${formatRs(retAmt)} (${slhdscForm.returnMode})` : '₹0'}`,
      `💵 *Final Cash In Counter: ${formatRs(slhdscFinalCash)}*`,
      `📱 *Final Cash In PhonePe: ${formatRs(slhdscFinalPhonePe)}*`,
    ].join('\n');
  };

  const handleConfirmSendSlhdsc = (openWa = true) => {
    const retAmt = Math.abs(Number(slhdscForm.returnAmount) || 0);
    const oldDueAmt = Math.max(0, Number(slhdscForm.oldDueReceived) || 0);
    const expOutAmt = Math.max(0, Number(slhdscForm.expensesOut) || 0);
    const expChgAmt = Math.max(0, Number(slhdscForm.expensesChangeIn) || 0);
    const deltaCash =
      (slhdscForm.oldDueMode === 'Cash' ? oldDueAmt : 0) -
      expOutAmt +
      expChgAmt -
      (slhdscForm.returnMode === 'Cash' ? retAmt : 0);
    const deltaPhonePe =
      (slhdscForm.oldDueMode === 'PhonePe' ? oldDueAmt : 0) -
      (slhdscForm.returnMode === 'PhonePe' ? retAmt : 0);

    if (deltaCash !== 0 || deltaPhonePe !== 0) {
      try {
        const prevAdj = getDailyCounterAdj();
        const nextAdj = JSON.stringify({
          cashDelta: Number((prevAdj.cashDelta + deltaCash).toFixed(2)),
          phonePeDelta: Number((prevAdj.phonePeDelta + deltaPhonePe).toFixed(2)),
        });
        localStorage.setItem('slhdsc_counter_adj_open', nextAdj);
        localStorage.setItem(`slhdsc_counter_adj_${todayStr()}`, nextAdj);
        setCounterAdjTick((t) => t + 1);
      } catch {
        // Ignore storage failure
      }
    }

    const msg = buildSlhdscMessage();
    navigator.clipboard?.writeText(msg).catch(() => {});
    if (openWa) {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      const unlockedInvoice = pendingSlhdscInvoice;
      if (unlockedInvoice) {
        setPendingSlhdscInvoice(null);
        try {
          localStorage.removeItem(`pharmacy_pending_slhdsc_${todayStr()}`);
        } catch {
          // Ignore storage errors
        }
      }
      setPosError(null);
      onNotify?.(
        unlockedInvoice
          ? `SLHDSC WhatsApp opened for ${unlockedInvoice} — new sales unlocked.`
          : 'SLHDSC message copied & WhatsApp opened — select SLHDSC group to send.'
      );
    } else {
      onNotify?.(
        pendingSlhdscInvoice
          ? `SLHDSC message copied. Click "Send to SLHDSC WhatsApp" to unlock new sales.`
          : 'SLHDSC message copied to clipboard.'
      );
    }
    setSlhdscModalOpen(false);
  };

  const openCloseCounterModal = () => {
    const activeStaff = selectedBillingStaff || counterStaffNames[0] || staffName;
    const expected = Math.max(0, liveCounterStatus.cashInCounter);
    setCloseDenomSummary('');
    setCloseForm({
      closedBy: activeStaff,
      collectedBy: staffName || 'Management',
      oldDueCashIn: '0',
      expensesOut: '0',
      expensesChangeIn: '0',
      returnsOut: '0',
      collectedCash: String(expected),
      remarks: '',
    });
    setCloseCounterOpen(true);
  };

  const closeExpectedCash = useMemo(() => {
    const extraDue = Math.max(0, Number(closeForm.oldDueCashIn) || 0);
    const extraExp = Math.max(0, Number(closeForm.expensesOut) || 0);
    const extraChg = Math.max(0, Number(closeForm.expensesChangeIn) || 0);
    const extraRet = Math.abs(Number(closeForm.returnsOut) || 0);
    return Number((liveCounterStatus.cashInCounter + extraDue - extraExp + extraChg - extraRet).toFixed(2));
  }, [liveCounterStatus.cashInCounter, closeForm.oldDueCashIn, closeForm.expensesOut, closeForm.expensesChangeIn, closeForm.returnsOut]);

  const closeCollectedNum = Math.max(0, Number(closeForm.collectedCash) || 0);
  const closeRemainingFloat = Number((closeExpectedCash - closeCollectedNum).toFixed(2));

  const handleConfirmCloseCounter = async (sendWhatsApp: boolean) => {
    if (!onCloseCounter || closingCounter) return;
    const today = todayStr();
    const todayCount = counterClosings.filter((c) => c.date === today).length + 1;
    const closingNo = `CLS-${today.replace(/-/g, '')}-${String(todayCount).padStart(2, '0')}`;
    const closedAtStr = formatWaTimestamp();
    const closedBy = (closeForm.closedBy || selectedBillingStaff || staffName).trim().slice(0, 120) || staffName;
    const collectedBy = (closeForm.collectedBy || staffName).trim().slice(0, 120) || staffName;
    const combinedRemarks = [closeDenomSummary, closeForm.remarks.trim()].filter(Boolean).join(' · ').slice(0, 400);

    const totalExpensesOut = Number(
      (liveCounterStatus.expOutCashSinceClose + Math.max(0, Number(closeForm.expensesOut) || 0)).toFixed(2)
    );
    const totalChangeIn = Number(
      (liveCounterStatus.changeInCashSinceClose + Math.max(0, Number(closeForm.expensesChangeIn) || 0)).toFixed(2)
    );

    const totalReturnsOut = Number(
      (liveCounterStatus.returnsCashSinceClose + Math.abs(Number(closeForm.returnsOut) || 0)).toFixed(2)
    );

    const payload: Omit<PharmacyCounterClosing, 'id' | 'createdBy'> = {
      closingNo,
      date: today,
      closedAtStr,
      closedAtMs: Date.now(),
      closedBy,
      collectedBy,
      openingFloat: liveCounterStatus.openingFloat,
      cashSalesIn: liveCounterStatus.cashSalesSinceClose,
      phonePeSalesIn: liveCounterStatus.phonePeSinceClose,
      cumCashSalesToday: liveCounterStatus.cumCashToday,
      cumPhonePeSalesToday: liveCounterStatus.cumPhonePeToday,
      cumExpOutToday: liveCounterStatus.cumExpOutToday,
      cumChangeInToday: liveCounterStatus.cumChangeInToday,
      cumDistCashOutToday: liveCounterStatus.cumDistCashOutToday,
      cumDistUpiOutToday: liveCounterStatus.cumDistUpiOutToday,
      oldDueCashIn: Math.max(0, Number(closeForm.oldDueCashIn) || 0),
      expensesOut: totalExpensesOut,
      expensesChangeIn: totalChangeIn,
      distCashOut: liveCounterStatus.distCashOutSinceClose,
      distDigitalOut: liveCounterStatus.upiOutSinceClose,
      returnsOut: totalReturnsOut,
      expectedCash: closeExpectedCash,
      collectedCash: closeCollectedNum,
      remainingFloat: closeRemainingFloat,
      phonePeTotal: liveCounterStatus.phonePeInCounter,
      ...(combinedRemarks ? { remarks: combinedRemarks } : {}),
    };

    setClosingCounter(true);
    try {
      await onCloseCounter(payload);
      try {
        localStorage.removeItem('slhdsc_counter_adj_open');
        localStorage.removeItem(`slhdsc_counter_adj_${today}`);
        localStorage.removeItem(`pharmacy_pending_slhdsc_${today}`);
        localStorage.removeItem(`pharmacy_pending_exp_slhdsc_${today}`);
        setPendingSlhdscInvoice(null);
        setPendingExpSlhdsc(null);
        setCounterAdjTick((t) => t + 1);
      } catch {
        // Ignore storage errors
      }
      if (sendWhatsApp) {
        const shiftDaysSummary =
          liveCounterStatus.shiftDayDetails.length > 0
            ? `📆 Open Shift Days (${liveCounterStatus.shiftDayDetails.length}): ${liveCounterStatus.shiftDayDetails[0].date} → ${liveCounterStatus.shiftDayDetails[liveCounterStatus.shiftDayDetails.length - 1].date}`
            : `📅 Closing Date: ${today}`;
        const msg = [
          '💊 *PHARMACY COUNTER CLOSED & CASH COLLECTED* (Shri Lakshmi Pharmacy)',
          `🧾 Closing No: ${closingNo}`,
          `📅 Date & Time: ${closedAtStr}`,
          shiftDaysSummary,
          `🧑‍⚕️ Closed By: ${closedBy}`,
          `🤝 Cash Collected By: ${collectedBy}`,
          `💵 Opening Float: ${formatRs(liveCounterStatus.openingFloat)}`,
          `💰 Cash Sales & Due In (Shift Net): ${formatRs(liveCounterStatus.cashSalesSinceClose)}`,
          `💸 Expenses Out (Shift): -${formatRs(totalExpensesOut)}`,
          `🔁 Change In (Shift): +${formatRs(totalChangeIn)}`,
          `🚚 Distributor Cash Paid (Shift): -${formatRs(liveCounterStatus.distCashOutSinceClose)}`,
          `📱 PhonePe / UPI (Shift Net): ${formatRs(liveCounterStatus.phonePeInCounter)}`,
          `🏦 Expected Cash In Counter: ${formatRs(closeExpectedCash)}`,
          `✅ *Cash Collected: ${formatRs(closeCollectedNum)}*`,
          `💵 *Remaining Float In Counter: ${formatRs(closeRemainingFloat)}*`,
          ...(closeForm.remarks.trim() ? [`📝 Remarks: ${closeForm.remarks.trim()}`] : []),
        ].join('\n');
        navigator.clipboard?.writeText(msg).catch(() => {});
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      }
      setCloseCounterOpen(false);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to close counter.');
    } finally {
      setClosingCounter(false);
    }
  };

  const filteredMeds = useMemo(() => {
    const q = search.trim();
    if (!q) return medicines;
    return medicines.filter((m) => matchMedicineQuery(m, q));
  }, [medicines, search]);

  const allTimeCustomerDuesList = useMemo(() => {
    const items: (
      | { kind: 'invoice'; key: string; invoice: Invoice; refNo: string; patientName: string; date: string; total: number; paid: number; due: number; sourceLabel: string }
      | { kind: 'sale'; key: string; sale: PharmacySale; refNo: string; patientName: string; date: string; total: number; paid: number; due: number; sourceLabel: string }
    )[] = [];
    const linkedSaleNos = new Set<string>();

    for (const inv of invoices) {
      if (inv.category !== 'Pharmacy Charges' || inv.paymentStatus === 'Cancelled' || inv.paymentStatus === 'Refunded') continue;
      const m = (inv.notes || '').match(/Linked from Pharmacy Bill\s+(\S+)/);
      if (m?.[1]) linkedSaleNos.add(m[1]);
      const due = Math.max(0, Number(inv.balanceDue || 0));
      if (due <= 0.01) continue;
      items.push({
        kind: 'invoice',
        key: `inv-${inv.id}`,
        invoice: inv,
        refNo: inv.invoiceNo,
        patientName: inv.patientName,
        date: inv.date || '',
        total: inv.totalAmount || 0,
        paid: inv.paidAmount || 0,
        due,
        sourceLabel: m?.[1] ? `POS ${m[1]}` : 'Pharmacy Invoice',
      });
    }

    for (const s of sales) {
      if (s.status !== 'Completed') continue;
      if (linkedSaleNos.has(s.invoiceNo)) continue;
      const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
      const due = Math.max(0, Number((s.totalAmount - paid).toFixed(2)));
      if (due <= 0.01) continue;
      items.push({
        kind: 'sale',
        key: `sale-${s.id}`,
        sale: s,
        refNo: s.invoiceNo,
        patientName: s.patientName,
        date: s.saleDate || '',
        total: s.totalAmount || 0,
        paid,
        due,
        sourceLabel: 'Walk-in / POS Credit',
      });
    }

    return items.sort((a, b) => b.date.localeCompare(a.date) || b.refNo.localeCompare(a.refNo));
  }, [invoices, sales]);

  const filteredCustomerDuesList = useMemo(() => {
    const q = customerDueSearch.trim().toLowerCase();
    if (!q) return allTimeCustomerDuesList;
    return allTimeCustomerDuesList.filter((it) =>
      `${it.refNo} ${it.patientName} ${it.sourceLabel} ${it.date}`.toLowerCase().includes(q)
    );
  }, [allTimeCustomerDuesList, customerDueSearch]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Shri Lakshmi Pharmacy"
        subtitle="Medicine master, batch & expiry guard, fast POS billing, purchases, and low-stock alerts"
        actions={
          <div className="flex items-center gap-2">
            {onCloseCounter && (canCreate || canEdit) && (
              <button
                type="button"
                onClick={openCloseCounterModal}
                className={btnSecondaryCls}
                title="Collect cash and close pharmacy counter"
              >
                <Lock className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                Close Counter
                {canSeeFinance && (
                  <span className="font-mono text-[11px] font-semibold text-[#047857] dark:text-[#34D399]">
                    ({formatRs(liveCounterStatus.cashInCounter)})
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTab('pos');
                setPosFullScreen(true);
              }}
              className={btnPrimaryCls}
              title="Open full-screen POS sale window"
            >
              <Plus className="w-4 h-4" /> Add Sale
            </button>
          </div>
        }
      />

      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-[#DCE6EE] dark:border-[#1E293B]">
        {([
          ['overview', 'Dashboard'],
          ['expenses', `Expenses & Change In (${pharmacyExpenses.length})`],
          ['pos', 'POS & Billing'],
          ['inventory', 'Medicine Master & Stock'],
          ['purchases', 'Purchases'],
          ['distributors', `Distributors (${pharmacyDistributors.length})`],
          ['alerts', `Alerts (${stats.lowStock.length + stats.expired.length + stats.exp30.length})`],
          ['sales', 'Sales History'],
          ['audit', `Stock Audit (${stockLogs.length})`],
          ['staff', 'Staff Details'],
        ] as [Tab, string][]).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              tab === key ? 'border-[#059669] text-[#047857] dark:text-[#34D399]' : 'border-transparent text-[#5B6B7F] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatBox
              label="Today's Cash Sale"
              value={canSeeFinance ? formatCurrency(stats.todayCashSale) : 'Restricted'}
              sub="Cash counter collections"
              icon={<Banknote className="w-4 h-4" />}
              tone="teal"
            />
            <StatBox
              label="Today's PhonePe / UPI"
              value={canSeeFinance ? formatCurrency(stats.todayPhonePeSale) : 'Restricted'}
              sub="PhonePe · GPay · UPI"
              icon={<Smartphone className="w-4 h-4" />}
              tone="violet"
            />
            <StatBox
              label="Today's Dues"
              value={canSeeFinance ? formatCurrency(stats.todayDues) : 'Restricted'}
              sub={canSeeFinance ? `All-time dues: ${formatCurrency(stats.totalCustomerDues)}` : 'Credit / balance pending'}
              danger={stats.todayDues > 0}
              icon={<Clock className="w-4 h-4" />}
              tone="rose"
            />
            <StatBox
              label="Today's Total Sales"
              value={canSeeFinance ? formatCurrency(stats.todaySales) : 'Restricted'}
              sub={
                canSeeFinance
                  ? `${stats.todayBillCount} bill(s)${stats.todayCardBankSale > 0 ? ` · Card/Bank: ${formatCurrency(stats.todayCardBankSale)}` : ''}`
                  : `${stats.todayBillCount} bill(s) today`
              }
              icon={<IndianRupee className="w-4 h-4" />}
              tone="emerald"
            />
          </div>

          {canSeeFinance && (
            <div className="bg-white dark:bg-[#111827] border border-[#99F6E4] dark:border-[#0F766E]/50 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/20 border border-[#A7F3D0] dark:border-[#059669]/50 flex items-center justify-center shrink-0">
                    <Banknote className="w-5 h-5 text-[#047857] dark:text-[#34D399]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-[#0F766E] dark:text-[#2DD4BF]">
                        Total Cash in Counter (Open Shift · Close to Close)
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F0FDFA] dark:bg-[#0F766E]/20 border border-[#99F6E4] dark:border-[#0F766E]/40 text-[10px] font-medium text-[#0F766E] dark:text-[#5EEAD4]">
                        {latestClosing
                          ? `Since ${latestClosing.closingNo} (${latestClosing.date})`
                          : 'All Days Since Opening'}
                      </span>
                    </div>
                    <div
                      className={`text-2xl sm:text-3xl font-mono font-bold tabular-nums mt-0.5 ${
                        liveCounterStatus.cashInCounter < 0
                          ? 'text-[#DC2626] dark:text-[#F87171]'
                          : 'text-[#0F172A] dark:text-[#F1F5F9]'
                      }`}
                    >
                      {formatRs(liveCounterStatus.cashInCounter)}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] mt-1">
                      <span>Float: {formatRs(liveCounterStatus.openingFloat)}</span>
                      <span className="text-[#047857] dark:text-[#34D399]">+ Net Cash Sales &amp; Due: {formatRs(liveCounterStatus.cashSalesSinceClose)}</span>
                      <span className="text-[#047857] dark:text-[#34D399]">+ Change In: {formatRs(liveCounterStatus.changeInCashSinceClose)}</span>
                      <span className="text-[#B91C1C] dark:text-[#F87171]">− Exp Out: {formatRs(liveCounterStatus.expOutCashSinceClose)}</span>
                      <span className="text-[#B45309] dark:text-[#FBBF24]">− Dist Cash: {formatRs(liveCounterStatus.distCashOutSinceClose)}</span>
                      {(liveCounterStatus.adjCashDelta !== 0) && (
                        <span>
                          {liveCounterStatus.adjCashDelta > 0 ? '+' : '−'} Adj: {formatRs(Math.abs(liveCounterStatus.adjCashDelta))}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#E2E8F0] dark:border-[#1E293B]">
                  <div className="px-3.5 py-2 rounded-lg bg-[#F5F3FF] dark:bg-[#7C3AED]/15 border border-[#DDD6FE] dark:border-[#7C3AED]/45">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-[#6D28D9] dark:text-[#C4B5FD]">
                      PhonePe / UPI (Shift Net)
                    </div>
                    <div className="text-sm font-mono font-bold tabular-nums text-[#4C1D95] dark:text-[#DDD6FE]">
                      {formatRs(liveCounterStatus.phonePeInCounter)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('expenses')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      isNewExpLockedBySlhdsc
                        ? 'border-[#F59E0B] bg-[#FFFBEB] dark:bg-[#D97706]/20 text-[#92400E] dark:text-[#FDE68A]'
                        : 'border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#0F172A] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9]'
                    }`}
                  >
                    {isNewExpLockedBySlhdsc && <Lock className="w-3.5 h-3.5 text-[#D97706]" />}
                    Expenses &amp; Dist Pay
                  </button>
                  {onCloseCounter && (canCreate || canEdit) && (
                    <button
                      type="button"
                      onClick={openCloseCounterModal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] hover:bg-[#115E59] text-white transition-colors cursor-pointer shadow-sm"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Close Counter
                    </button>
                  )}
                </div>
              </div>

              {liveCounterStatus.shiftDayDetails.length > 0 && (
                <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      Day-by-Day Details Since Last Close ({liveCounterStatus.shiftDayDetails.length} {liveCounterStatus.shiftDayDetails.length === 1 ? 'day' : 'days'})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShiftDayDetailsOpen((v) => !v)}
                      className="text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                    >
                      {shiftDayDetailsOpen ? 'Hide Day Details' : 'Show Day Details'}
                    </button>
                  </div>
                  {shiftDayDetailsOpen && (
                    <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            <th className="py-2 px-3 font-medium">Date</th>
                            <th className="py-2 px-2.5 font-medium text-right">Bills</th>
                            <th className="py-2 px-2.5 font-medium text-right">Cash In</th>
                            <th className="py-2 px-2.5 font-medium text-right">PhonePe In</th>
                            <th className="py-2 px-2.5 font-medium text-right">Returns (-)</th>
                            <th className="py-2 px-2.5 font-medium text-right">Change In (+)</th>
                            <th className="py-2 px-2.5 font-medium text-right">Exp Out (-)</th>
                            <th className="py-2 px-2.5 font-medium text-right">Dist Cash (-)</th>
                            <th className="py-2 px-3 font-medium text-right">Net Day Cash</th>
                          </tr>
                        </thead>
                        <tbody>
                          {liveCounterStatus.shiftDayDetails.map((d) => (
                            <tr key={d.date} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                              <td className="py-1.5 px-3 font-mono font-medium text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">{d.date}</td>
                              <td className="py-1.5 px-2.5 font-mono text-right text-[#64748B] dark:text-[#94A3B8]">{d.bills}</td>
                              <td className="py-1.5 px-2.5 font-mono text-right text-[#047857] dark:text-[#34D399]">{formatRs(d.cashIn)}</td>
                              <td className="py-1.5 px-2.5 font-mono text-right text-[#6D28D9] dark:text-[#C4B5FD]">{formatRs(d.phonePeIn)}</td>
                              <td className="py-1.5 px-2.5 font-mono text-right text-[#B91C1C] dark:text-[#F87171]">
                                {d.returnsCash + d.returnsUpi > 0 ? `-${formatRs(d.returnsCash + d.returnsUpi)}` : '₹0'}
                              </td>
                              <td className="py-1.5 px-2.5 font-mono text-right text-[#047857] dark:text-[#34D399]">{formatRs(d.changeInCash)}</td>
                              <td className="py-1.5 px-2.5 font-mono text-right text-[#B91C1C] dark:text-[#F87171]">{formatRs(d.expOutCash)}</td>
                              <td className="py-1.5 px-2.5 font-mono text-right text-[#B45309] dark:text-[#FBBF24]">{formatRs(d.distCashOut)}</td>
                              <td className={`py-1.5 px-3 font-mono text-right font-semibold ${d.netCash < 0 ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                                {formatRs(d.netCash)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatBox
              label="Total Sales (All Time)"
              value={canSeeFinance ? formatCurrency(stats.totalSales) : 'Restricted'}
              sub="Click to view all old bills"
              tone="teal"
              onClick={() => {
                setSalesPeriodMode('all');
                setTab('sales');
              }}
            />
            <StatBox label="Inventory Value" value={canSeeFinance ? formatCurrency(stats.invValue) : 'Restricted'} tone="sky" onClick={() => setTab('inventory')} />
            <StatBox label="Supplier Pending" value={canSeeFinance ? formatCurrency(stats.pendingSupp) : 'Restricted'} sub="Click to pay distributors" warn={stats.pendingSupp > 0} tone="amber" onClick={() => setTab('distributors')} />
            <StatBox
              label="Customer Dues (All Time)"
              value={canSeeFinance ? formatCurrency(stats.totalCustomerDues) : 'Restricted'}
              sub={`${allTimeCustomerDuesList.length} pending bill(s) · Click to collect`}
              danger={stats.totalCustomerDues > 0}
              tone="rose"
              onClick={() => setCustomerDuesModalOpen(true)}
            />
            <StatBox label="Low-Stock Medicines" value={String(stats.lowStock.length)} warn={stats.lowStock.length > 0} tone="amber" onClick={() => setTab('alerts')} />
            <StatBox label="Expired Batches" value={String(stats.expired.length)} danger={stats.expired.length > 0} tone="rose" onClick={() => setTab('alerts')} />
            <StatBox label="Pharmacy Distributors" value={String(pharmacyDistributors.length)} tone="indigo" onClick={() => setTab('distributors')} />
            <StatBox label="Total SKUs" value={String(medicines.length)} tone="sky" onClick={() => setTab('inventory')} />
          </div>

          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Today&apos;s Pharmacy Bills ({todayStr()})</h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Cash, PhonePe / UPI, and credit due breakdown for today&apos;s counter sales</p>
              </div>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('pos');
                    setPosFullScreen(true);
                  }}
                  className={btnPrimaryCls}
                >
                  <Plus className="w-4 h-4" /> Add Sale (Full Screen)
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2.5 px-5 font-medium">Invoice</th>
                    <th className="py-2.5 px-4 font-medium">Patient / Customer</th>
                    <th className="py-2.5 px-4 font-medium">Mode</th>
                    <th className="py-2.5 px-4 font-medium text-right">Bill Total</th>
                    <th className="py-2.5 px-4 font-medium text-right">Paid</th>
                    <th className="py-2.5 px-4 font-medium text-right">Due</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-5 font-medium text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.todaySalesList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                        No pharmacy bills recorded today yet. Use POS &amp; Billing to create a Cash, PhonePe/UPI, or Due sale.
                      </td>
                    </tr>
                  ) : (
                    stats.todaySalesList.map((s) => {
                      const paid = s.paidAmount ?? (s.paymentMode === 'Credit' ? 0 : s.totalAmount);
                      const due = Math.max(0, s.totalAmount - paid);
                      const modeLabel =
                        s.paymentMode === 'UPI'
                          ? 'PhonePe / UPI'
                          : s.paymentMode === 'Mixed' && s.splitPayments?.length
                            ? s.splitPayments
                                .map((sp) => `${sp.mode === 'UPI' ? 'PhonePe/UPI' : sp.mode === 'Credit' ? 'Due' : sp.mode}: ${formatCurrency(sp.amount)}`)
                                .join(' · ')
                            : s.paymentMode;
                      return (
                        <tr key={s.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                          <td className="py-2.5 px-5 font-mono text-xs tabular-nums">{s.invoiceNo}</td>
                          <td className="py-2.5 px-4 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{s.patientName}</td>
                          <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{modeLabel}</td>
                          <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums">
                            {canSeeFinance ? formatCurrency(s.totalAmount) : '-'}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                            {canSeeFinance ? formatCurrency(paid) : '-'}
                          </td>
                          <td className={`py-2.5 px-4 font-mono text-xs text-right tabular-nums ${due > 0 ? 'text-[#B91C1C] dark:text-[#F87171] font-semibold' : 'text-[#64748B] dark:text-[#94A3B8]'}`}>
                            {canSeeFinance ? formatCurrency(due) : '-'}
                          </td>
                          <td className="py-2.5 px-4"><StatusText status={s.paymentStatus} /></td>
                          <td className="py-2.5 px-5 text-right">
                            <div className="inline-flex gap-1">
                              <button onClick={() => downloadPharmacyThermalPdf(s)} className={btnGhostCls} title="80mm Thermal Receipt">
                                <Printer className="w-3.5 h-3.5" /> 80mm
                              </button>
                              <button onClick={() => downloadPharmacySalePdf(s)} className={btnGhostCls}>
                                <Download className="w-3.5 h-3.5" /> PDF
                              </button>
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

          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Counter Closings &amp; Cash Collections</h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Current Cash in Counter:{' '}
                  <strong className="font-mono text-[#047857] dark:text-[#34D399]">
                    {canSeeFinance ? formatRs(liveCounterStatus.cashInCounter) : 'Restricted'}
                  </strong>
                  {' · '}PhonePe (Shift):{' '}
                  <strong className="font-mono text-[#6D28D9] dark:text-[#C4B5FD]">
                    {canSeeFinance ? formatRs(liveCounterStatus.phonePeInCounter) : 'Restricted'}
                  </strong>
                </p>
              </div>
              {onCloseCounter && (canCreate || canEdit) && (
                <button
                  type="button"
                  onClick={openCloseCounterModal}
                  className={btnSecondaryCls}
                >
                  <Lock className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" /> Close Counter &amp; Collect Cash
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2.5 px-5 font-medium">Closing No</th>
                    <th className="py-2.5 px-4 font-medium">Date &amp; Time</th>
                    <th className="py-2.5 px-4 font-medium">Closed By</th>
                    <th className="py-2.5 px-4 font-medium">Collected By</th>
                    <th className="py-2.5 px-4 font-medium text-right">Exp Out</th>
                    <th className="py-2.5 px-4 font-medium text-right">Dist Paid</th>
                    <th className="py-2.5 px-4 font-medium text-right">Expected Cash</th>
                    <th className="py-2.5 px-4 font-medium text-right">Cash Collected</th>
                    <th className="py-2.5 px-4 font-medium text-right">Float Left</th>
                    <th className="py-2.5 px-5 font-medium text-right">PhonePe (Shift)</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedClosings.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                        No counter closings recorded yet. Click &ldquo;Close Counter &amp; Collect Cash&rdquo; when handing over counter cash.
                      </td>
                    </tr>
                  ) : (
                    sortedClosings.slice(0, 20).map((c) => (
                      <tr key={c.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                        <td className="py-2.5 px-5 font-mono text-xs tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{c.closingNo}</td>
                        <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{c.closedAtStr}</td>
                        <td className="py-2.5 px-4 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{c.closedBy}</td>
                        <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{c.collectedBy}</td>
                        <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                          {canSeeFinance ? formatRs(c.expensesOut || 0) : '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                          {canSeeFinance ? formatRs((c.distCashOut || 0) + (c.distDigitalOut || 0)) : '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums">
                          {canSeeFinance ? formatRs(c.expectedCash) : '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums font-semibold text-[#15803D] dark:text-[#4ADE80]">
                          {canSeeFinance ? formatRs(c.collectedCash) : '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-right tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                          {canSeeFinance ? formatRs(c.remainingFloat) : '-'}
                        </td>
                        <td className="py-2.5 px-5 font-mono text-xs text-right tabular-nums text-[#6D28D9] dark:text-[#C4B5FD]">
                          {canSeeFinance ? formatRs(c.phonePeTotal) : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Pharmacy Counter Ledger — Expenses Out, Change In &amp; Distributor Payments
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Pharmacy sales, expenses out, change in, and distributor payments are reconciled together as one Pharmacy counter
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {canSeeFinance && (
                <>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#B91C1C] dark:text-[#F87171] font-mono font-medium">
                    Exp Out (Shift): -{formatRs(liveCounterStatus.expOutCashSinceClose)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399] font-mono font-medium">
                    Change In (Shift): +{formatRs(liveCounterStatus.changeInCashSinceClose)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] dark:bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24] font-mono font-medium">
                    Dist Paid Cash (Shift): -{formatRs(liveCounterStatus.distCashOutSinceClose)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF] font-mono font-semibold border border-[#99F6E4] dark:border-[#0F766E]/50">
                    Counter Cash: {formatRs(liveCounterStatus.cashInCounter)}
                  </span>
                </>
              )}
              {onAddDistributorPayment && pharmacyDistributors.length > 0 && (canCreate || canEdit) && (
                <button
                  type="button"
                  onClick={() => {
                    if (pharmacyDistributors.length === 1) {
                      setPayDist(pharmacyDistributors[0]);
                    } else {
                      setExpDistPickId(pharmacyDistributors[0].id);
                      setExpDistPickerOpen(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold cursor-pointer shadow-xs"
                >
                  <Truck className="w-3.5 h-3.5" />
                  Pay Distributor
                </button>
              )}
            </div>
          </div>

          {onCreateExpense && (canCreate || canEdit) && (
            <form onSubmit={handleRecordPharmacyExpense} className="p-4 bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] space-y-3">
              {isNewExpLockedBySlhdsc && pendingExpSlhdsc && (
                <div className="px-3.5 py-2.5 rounded-lg bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FCD34D] dark:border-[#D97706]/50 text-xs text-[#92400E] dark:text-[#FDE68A] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="w-4 h-4 shrink-0 text-[#B45309] dark:text-[#FBBF24]" />
                    <span>
                      {pendingExpSlhdsc.entryType === 'change_in' ? 'Change In' : 'Expense Out'}{' '}
                      <strong className="font-mono">{pendingExpSlhdsc.voucherNo}</strong> ({formatRs(pendingExpSlhdsc.amount)} ·{' '}
                      {pendingExpSlhdsc.paymentMode === 'UPI' ? 'PhonePe' : pendingExpSlhdsc.paymentMode}) saved. Send WhatsApp message to SLHDSC group to enable the next entry.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openExpSlhdscModal(pendingExpSlhdsc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0369A1] hover:bg-[#075985] text-white text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    <Send className="w-3 h-3" />
                    Send SLHDSC Msg
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <Field label="Entry Type">
                  <select
                    disabled={isNewExpLockedBySlhdsc}
                    value={phmExpEntryType}
                    onChange={(e) => {
                      const nextType = e.target.value as 'expense_out' | 'change_in';
                      setPhmExpEntryType(nextType);
                      if (nextType === 'change_in') setPhmExpMode('Cash');
                    }}
                    className={`${inputCls} disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                  >
                    <option value="expense_out">Expenses Out</option>
                    <option value="change_in">Change In</option>
                  </select>
                </Field>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    Staff Name
                  </label>
                  <div className="flex flex-wrap items-center gap-1 min-h-[38px] pt-0.5">
                    {(counterStaffNames.length > 0 ? counterStaffNames : [staffName]).map((n) => {
                      const isSel = (phmExpStaff || selectedBillingStaff || counterStaffNames[0] || staffName) === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          disabled={isNewExpLockedBySlhdsc}
                          onClick={() => setPhmExpStaff(n)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                            isSel
                              ? 'bg-[#0F766E] text-white border-[#0F766E] font-semibold shadow-xs ring-1 ring-[#0F766E]'
                              : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#0F766E]'
                          } disabled:opacity-50 disabled:cursor-not-allowed`}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Field label="Mode">
                  <select
                    disabled={isNewExpLockedBySlhdsc}
                    value={phmExpMode}
                    onChange={(e) => setPhmExpMode(e.target.value as 'Cash' | 'UPI')}
                    className={`${inputCls} disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">PhonePe</option>
                  </select>
                </Field>
                <Field label="Amount (₹)">
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    required
                    disabled={isNewExpLockedBySlhdsc}
                    value={phmExpAmount}
                    onChange={(e) => setPhmExpAmount(e.target.value)}
                    placeholder="0.00"
                    className={`${inputCls} disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                  />
                </Field>
                <Field label="Date">
                  <input
                    type="date"
                    disabled={isNewExpLockedBySlhdsc}
                    value={phmExpDate}
                    onChange={(e) => setPhmExpDate(e.target.value)}
                    className={`${inputCls} disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                  />
                </Field>
                <div className="flex items-center gap-1.5 self-end">
                  <button
                    type="submit"
                    disabled={savingPhmExp || isNewExpLockedBySlhdsc}
                    className="h-[38px] px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer flex-1 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {savingPhmExp
                      ? 'Saving...'
                      : phmExpEntryType === 'change_in'
                        ? 'Add Change In'
                        : 'Add Expense Out'}
                  </button>
                  <button
                    type="button"
                    disabled={!activeLastPhmExp}
                    onClick={() => openExpSlhdscModal()}
                    title={
                      activeLastPhmExp
                        ? `Send ${activeLastPhmExp.voucherNo} to SLHDSC WhatsApp group`
                        : 'Add an expense or change-in entry first to enable SLHDSC WhatsApp message'
                    }
                    className={`inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 h-[38px] ${
                      isNewExpLockedBySlhdsc
                        ? 'border-[#0369A1] bg-[#0369A1] hover:bg-[#075985] text-white ring-2 ring-[#BAE6FD]'
                        : 'border-[#BAE6FD] dark:border-[#0284C7]/50 bg-[#F0F9FF] dark:bg-[#0284C7]/15 hover:bg-[#E0F2FE] dark:hover:bg-[#0284C7]/35 text-[#0369A1] dark:text-[#38BDF8]'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    SLHDSC
                  </button>
                </div>
              </div>
              <Field label="Description / Purpose">
                <input
                  disabled={isNewExpLockedBySlhdsc}
                  value={phmExpDesc}
                  maxLength={350}
                  onChange={(e) => setPhmExpDesc(e.target.value)}
                  placeholder={
                    isNewExpLockedBySlhdsc
                      ? `Locked: Send SLHDSC WhatsApp for ${pendingExpSlhdsc?.voucherNo} before entering next expense...`
                      : phmExpEntryType === 'change_in'
                        ? 'e.g. Loose change added to pharmacy drawer, returned balance'
                        : 'e.g. Courier charges, petty cash, packing bags, staff tea'
                  }
                  className={`${inputCls} disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                />
              </Field>
            </form>
          )}

          <div className="px-4 py-3 bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                <CalendarRange className="w-3.5 h-3.5" />
                Period:
              </span>
              <div className="inline-flex rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] overflow-hidden bg-white dark:bg-[#111827] text-xs">
                {([
                  ['all', 'All'],
                  ['today', 'Today'],
                  ['month', 'This Month'],
                  ['custom', 'Range'],
                ] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPhmExpDateMode(mode)}
                    className={`px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                      phmExpDateMode === mode
                        ? 'bg-[#0F766E] text-white'
                        : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {phmExpDateMode === 'custom' && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    value={phmExpFrom}
                    onChange={(e) => setPhmExpFrom(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-[#DCE6EE] dark:border-[#1E293B] bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] text-xs"
                  />
                  <span className="text-[#64748B] dark:text-[#94A3B8]">to</span>
                  <input
                    type="date"
                    value={phmExpTo}
                    onChange={(e) => setPhmExpTo(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-[#DCE6EE] dark:border-[#1E293B] bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] text-xs"
                  />
                </div>
              )}
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {filteredPharmacyExpenses.length} {filteredPharmacyExpenses.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                printCounterExpensesPdf(
                  filteredPharmacyExpenses,
                  'Pharmacy Counter Expenses & Change In',
                  phmExpPeriodLabel
                )
              }
              disabled={filteredPharmacyExpenses.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Report
            </button>
          </div>

          {/* Mobile card layout */}
          <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
            {filteredPharmacyExpenses.length === 0 ? (
              <div className="py-7 px-4 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                No pharmacy expenses out, change in, or distributor payments match this period.
              </div>
            ) : (
              (showAllPhmExp ? filteredPharmacyExpenses : filteredPharmacyExpenses.slice(0, 60)).map((ex) => {
                const kind = classifyPharmacyExpenseKind(ex);
                const typeLabel =
                  kind === 'change_in'
                    ? 'Change In (+)'
                    : kind === 'expense_out'
                      ? 'Expense Out (-)'
                      : 'Distributor (-)';
                const badgeCls =
                  kind === 'change_in'
                    ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]'
                    : kind === 'expense_out'
                      ? 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#B91C1C] dark:text-[#F87171]'
                      : 'bg-[#FFFBEB] dark:bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]';
                const isPendingThis = pendingExpSlhdsc?.voucherNo === ex.voucherNo;
                return (
                  <div key={ex.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeCls}`}>
                            {typeLabel}
                          </span>
                          <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">{ex.voucherNo}</span>
                        </div>
                        <div className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9] mt-1 break-words">
                          {ex.description}
                        </div>
                        {ex.vendor && (
                          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">{ex.vendor}</div>
                        )}
                      </div>
                      <div
                        className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                          kind === 'change_in' ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#B91C1C] dark:text-[#F87171]'
                        }`}
                      >
                        {canSeeFinance ? `${kind === 'change_in' ? '+' : '-'}${formatRs(ex.amount)}` : '-'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <span>
                        <span className="font-mono">{ex.date}</span> · {ex.paymentMode === 'UPI' ? 'PhonePe' : ex.paymentMode === 'Card' || ex.paymentMode === 'Bank Transfer' ? 'DMK Account' : ex.paymentMode} · {ex.paidBy || '-'}
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        {(kind === 'expense_out' || kind === 'change_in') && (
                          <button
                            type="button"
                            onClick={() =>
                              openExpSlhdscModal({
                                voucherNo: ex.voucherNo,
                                entryType: kind,
                                date: ex.date,
                                staff: ex.paidBy || selectedBillingStaff || staffName,
                                paymentMode: ex.paymentMode,
                                amount: ex.amount,
                                description: ex.description,
                                timeStr: `${ex.date} (${formatWaTimestamp().split(',').pop()?.trim() || ''})`,
                              })
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                              isPendingThis
                                ? 'bg-[#0369A1] text-white'
                                : 'text-[#0369A1] dark:text-[#38BDF8] hover:bg-[#F0F9FF] dark:hover:bg-[#0284C7]/25 border border-[#BAE6FD] dark:border-[#0284C7]/50'
                            }`}
                          >
                            <Send className="w-3 h-3" />
                            SLHDSC
                          </button>
                        )}
                        {canDelete && onDeleteExpense && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteExpense(ex.id);
                              if (pendingExpSlhdsc?.voucherNo === ex.voucherNo) {
                                setPendingExpSlhdsc(null);
                                try {
                                  localStorage.removeItem(`pharmacy_pending_exp_slhdsc_${todayStr()}`);
                                } catch {
                                  // Ignore storage errors
                                }
                              }
                            }}
                            className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] rounded-lg hover:bg-[#FEF2F2] dark:hover:bg-[#DC2626]/25 cursor-pointer"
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

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2.5 px-5 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Voucher</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Staff</th>
                  <th className="py-2.5 px-4 font-medium">Description / Vendor</th>
                  <th className="py-2.5 px-4 font-medium">Mode</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPharmacyExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-7 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                      No pharmacy expenses out, change in, or distributor payments match this period.
                    </td>
                  </tr>
                ) : (
                  (showAllPhmExp ? filteredPharmacyExpenses : filteredPharmacyExpenses.slice(0, 60)).map((ex) => {
                    const kind = classifyPharmacyExpenseKind(ex);
                    const typeLabel =
                      kind === 'change_in'
                        ? 'Change In (+)'
                        : kind === 'expense_out'
                          ? 'Expense Out (-)'
                          : 'Distributor (-)';
                    const badgeCls =
                      kind === 'change_in'
                        ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399]'
                        : kind === 'expense_out'
                          ? 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 text-[#B91C1C] dark:text-[#F87171]'
                          : 'bg-[#FFFBEB] dark:bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]';
                    const isPendingThis = pendingExpSlhdsc?.voucherNo === ex.voucherNo;
                    return (
                      <tr key={ex.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                        <td className="py-2.5 px-5 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{ex.date}</td>
                        <td className="py-2.5 px-4 font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9]">{ex.voucherNo}</td>
                        <td className="py-2.5 px-4">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeCls}`}>
                            {typeLabel}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{ex.paidBy || '-'}</td>
                        <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                          <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{ex.description}</div>
                          {ex.vendor && <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{ex.vendor}</div>}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{ex.paymentMode === 'UPI' ? 'PhonePe / UPI' : ex.paymentMode}</td>
                        <td
                          className={`py-2.5 px-4 font-mono text-xs text-right tabular-nums font-semibold ${
                            kind === 'change_in' ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#B91C1C] dark:text-[#F87171]'
                          }`}
                        >
                          {canSeeFinance ? `${kind === 'change_in' ? '+' : '-'}${formatRs(ex.amount)}` : '-'}
                        </td>
                        <td className="py-2.5 px-5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {(kind === 'expense_out' || kind === 'change_in') && (
                              <button
                                type="button"
                                onClick={() =>
                                  openExpSlhdscModal({
                                    voucherNo: ex.voucherNo,
                                    entryType: kind,
                                    date: ex.date,
                                    staff: ex.paidBy || selectedBillingStaff || staffName,
                                    paymentMode: ex.paymentMode,
                                    amount: ex.amount,
                                    description: ex.description,
                                    timeStr: `${ex.date} (${formatWaTimestamp().split(',').pop()?.trim() || ''})`,
                                  })
                                }
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                  isPendingThis
                                    ? 'bg-[#0369A1] text-white'
                                    : 'text-[#0369A1] dark:text-[#38BDF8] hover:bg-[#F0F9FF] dark:hover:bg-[#0284C7]/25 border border-[#BAE6FD] dark:border-[#0284C7]/50'
                                }`}
                                title="Send to SLHDSC WhatsApp"
                              >
                                <Send className="w-3 h-3" />
                                SLHDSC
                              </button>
                            )}
                            {canDelete && onDeleteExpense && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteExpense(ex.id);
                                  if (pendingExpSlhdsc?.voucherNo === ex.voucherNo) {
                                    setPendingExpSlhdsc(null);
                                    try {
                                      localStorage.removeItem(`pharmacy_pending_exp_slhdsc_${todayStr()}`);
                                    } catch {
                                      // Ignore storage errors
                                    }
                                  }
                                }}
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
          {filteredPharmacyExpenses.length > 60 && (
            <div className="px-5 py-3 border-t border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-between text-xs">
              <span className="text-[#64748B] dark:text-[#94A3B8]">
                Showing {showAllPhmExp ? filteredPharmacyExpenses.length : 60} of {filteredPharmacyExpenses.length} entries
              </span>
              <button
                type="button"
                onClick={() => setShowAllPhmExp((v) => !v)}
                className="font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
              >
                {showAllPhmExp ? 'Show Latest 60' : `Show All ${filteredPharmacyExpenses.length} Entries`}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'pos' && (
        <div className={posFullScreen ? "fixed inset-0 z-50 bg-[#F8FAFC] dark:bg-[#0B1120] p-4 sm:p-6 overflow-y-auto space-y-4 shadow-2xl" : "bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 space-y-4"}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F1F5F9] dark:border-[#1E293B]">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              <ShoppingCart className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
              Current Bill ({cart.length} {cart.length === 1 ? 'item' : 'items'})
              {posFullScreen && (
                <span className="ml-2 px-2 py-0.5 text-[10px] font-semibold bg-[#ECFDF5] dark:bg-[#059669]/20 text-[#047857] dark:text-[#34D399] rounded-md border border-[#A7F3D0] dark:border-[#059669]/50">
                  Full Screen Sale Mode
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg px-2 py-1">
                <span><kbd className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">F2</kbd> Med</span>
                <span>·</span>
                <span><kbd className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">F4</kbd> Patient</span>
                <span>·</span>
                <span><kbd className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">F8</kbd> Mode</span>
                <span>·</span>
                <span><kbd className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Ctrl+↵</kbd> Save</span>
              </span>
              {onCreateExpense && (canCreate || canEdit) && (
                <button
                  type="button"
                  onClick={() => {
                    setPhmExpStaff(selectedBillingStaff || counterStaffNames[0] || staffName);
                    setPhmExpDate(todayStr());
                    setPosShowExpenseCard((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg border transition-all cursor-pointer shadow-xs ${
                    posShowExpenseCard
                      ? 'bg-[#B45309] text-white border-[#B45309] ring-2 ring-[#FDE68A]'
                      : 'bg-[#FEF3C7] dark:bg-[#78350F]/30 hover:bg-[#FDE68A] dark:hover:bg-[#78350F]/50 text-[#92400E] dark:text-[#FDE68A] border-[#FCD34D] dark:border-[#B45309]/50'
                  }`}
                  title="Record counter expense out or change in directly on this billing screen"
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>{posShowExpenseCard ? 'Hide Expense / Change In' : 'Enter Expense Out or Change In'}</span>
                  {isNewExpLockedBySlhdsc && (
                    <Lock className="w-3 h-3 text-[#B45309] dark:text-[#FDE68A] ml-0.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPosFullScreen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#111827] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] transition-colors cursor-pointer"
                title={posFullScreen ? "Exit Full Screen" : "Expand to Full Screen"}
              >
                {posFullScreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                    <span>Exit Full Screen</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                    <span>Full Screen</span>
                  </>
                )}
              </button>
              {onCloseCounter && (canCreate || canEdit) && (
                <button
                  type="button"
                  onClick={openCloseCounterModal}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] hover:bg-[#ECFDF5] dark:hover:bg-[#059669]/25 hover:border-[#A7F3D0] dark:hover:border-[#10B981]/60 text-[#0F766E] dark:text-[#2DD4BF] transition-colors cursor-pointer"
                  title="Collect cash and close counter"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {canSeeFinance ? `Cash ${formatRs(liveCounterStatus.cashInCounter)}` : 'Close Counter'}
                </button>
              )}
            </div>
          </div>

          {posShowExpenseCard && onCreateExpense && (canCreate || canEdit) && (
            <div className="rounded-xl border-2 border-[#F59E0B]/60 dark:border-[#D97706]/60 bg-gradient-to-br from-[#FFFBEB] via-[#FEF3C7]/20 to-[#F8FAFC] dark:from-[#78350F]/20 dark:via-[#0F172A] dark:to-[#0B1120] p-4 space-y-3.5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#FDE68A] dark:border-[#78350F]/40">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-[#FEF3C7] dark:bg-[#78350F]/40 text-[#B45309] dark:text-[#FDE68A]">
                    <Banknote className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] uppercase tracking-wide">
                      Counter Cash Entry · Expense Out & Change In
                    </h4>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      Record petty expenses or add cash drawer change directly from this billing screen
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {canSeeFinance && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-white dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] text-[#0F766E] dark:text-[#2DD4BF]">
                      Drawer Cash: {formatRs(liveCounterStatus.cashInCounter)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setPosShowExpenseCard(false)}
                    className="p-1 rounded-md text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                    title="Close Expense Entry"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {posExpenseSuccessMsg && (
                <div className="p-2.5 rounded-lg bg-[#ECFDF5] dark:bg-[#059669]/20 border border-[#A7F3D0] dark:border-[#059669]/50 text-xs font-semibold text-[#047857] dark:text-[#34D399] flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {posExpenseSuccessMsg}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPosExpenseSuccessMsg('')}
                    className="text-xs hover:underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {isNewExpLockedBySlhdsc && pendingExpSlhdsc && (
                <div className="px-3.5 py-2.5 rounded-lg bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FCD34D] dark:border-[#D97706]/50 text-xs text-[#92400E] dark:text-[#FDE68A] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="w-4 h-4 shrink-0 text-[#B45309] dark:text-[#FBBF24]" />
                    <span>
                      {pendingExpSlhdsc.entryType === 'change_in' ? 'Change In' : 'Expense Out'}{' '}
                      <strong className="font-mono">{pendingExpSlhdsc.voucherNo}</strong> ({formatRs(pendingExpSlhdsc.amount)} ·{' '}
                      {pendingExpSlhdsc.paymentMode === 'UPI' ? 'PhonePe' : pendingExpSlhdsc.paymentMode}) saved. Send WhatsApp message to SLHDSC group to enable next entry.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openExpSlhdscModal(pendingExpSlhdsc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0369A1] hover:bg-[#075985] text-white text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    <Send className="w-3 h-3" />
                    Send SLHDSC Msg
                  </button>
                </div>
              )}

              <form onSubmit={handleRecordPharmacyExpense} className="space-y-3">
                {/* Row 1: Entry Type Toggle & Staff Selection */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                  <div>
                    <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1.5">
                      Entry Type:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isNewExpLockedBySlhdsc}
                        onClick={() => {
                          setPhmExpEntryType('expense_out');
                        }}
                        className={`px-3 py-2 text-xs font-bold rounded-lg border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          phmExpEntryType === 'expense_out'
                            ? 'bg-[#EF4444] text-white border-[#DC2626] shadow-xs ring-2 ring-[#FCA5A5]'
                            : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#EF4444] hover:text-[#DC2626]'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        Expenses Out
                      </button>
                      <button
                        type="button"
                        disabled={isNewExpLockedBySlhdsc}
                        onClick={() => {
                          setPhmExpEntryType('change_in');
                          setPhmExpMode('Cash');
                        }}
                        className={`px-3 py-2 text-xs font-bold rounded-lg border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          phmExpEntryType === 'change_in'
                            ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs ring-2 ring-[#5EEAD4]'
                            : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#0F766E] hover:text-[#0F766E]'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Change In
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                        Staff Member:
                      </label>
                      <span className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] font-semibold">
                        {phmExpStaff || selectedBillingStaff || counterStaffNames[0] || staffName}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(counterStaffNames.length > 0 ? counterStaffNames : [staffName]).map((n) => {
                        const isSelected =
                          (phmExpStaff || selectedBillingStaff || counterStaffNames[0] || staffName) === n;
                        return (
                          <button
                            key={n}
                            type="button"
                            disabled={isNewExpLockedBySlhdsc}
                            onClick={() => {
                              setPhmExpStaff(n);
                              setSelectedBillingStaff(n);
                            }}
                            className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#0F766E] text-white border-[#0F766E] font-semibold shadow-xs ring-1 ring-[#0F766E]'
                                : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#0F766E] hover:text-[#0F766E]'
                            } disabled:opacity-50 disabled:cursor-not-allowed`}
                          >
                            {n}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Row 2: Mode, Amount with quick chips, Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                      Payment Mode:
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isNewExpLockedBySlhdsc}
                        onClick={() => setPhmExpMode('Cash')}
                        className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          phmExpMode === 'Cash'
                            ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                            : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155]'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        Cash
                      </button>
                      <button
                        type="button"
                        disabled={isNewExpLockedBySlhdsc || phmExpEntryType === 'change_in'}
                        onClick={() => setPhmExpMode('UPI')}
                        className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          phmExpMode === 'UPI' && phmExpEntryType !== 'change_in'
                            ? 'bg-[#6366F1] text-white border-[#6366F1] shadow-xs'
                            : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155]'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                        title={phmExpEntryType === 'change_in' ? 'Change In is cash only' : 'PhonePe / UPI'}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        PhonePe
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                        Amount (₹):
                      </label>
                      <div className="flex items-center gap-1">
                        {[50, 100, 200, 500].map((quick) => (
                          <button
                            key={quick}
                            type="button"
                            disabled={isNewExpLockedBySlhdsc}
                            onClick={() => setPhmExpAmount(String(quick))}
                            className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-white dark:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] cursor-pointer"
                          >
                            ₹{quick}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="relative">
                      <IndianRupee className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        required
                        disabled={isNewExpLockedBySlhdsc}
                        value={phmExpAmount}
                        onChange={(e) => setPhmExpAmount(e.target.value)}
                        placeholder="0.00"
                        className={`${inputCls} pl-8 font-semibold bg-white dark:bg-[#1E293B] disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                      Entry Date:
                    </label>
                    <input
                      type="date"
                      disabled={isNewExpLockedBySlhdsc}
                      value={phmExpDate}
                      onChange={(e) => setPhmExpDate(e.target.value)}
                      className={`${inputCls} bg-white dark:bg-[#1E293B] disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={savingPhmExp || isNewExpLockedBySlhdsc}
                      className="h-[38px] px-4 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer flex-1 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      {savingPhmExp
                        ? 'Saving...'
                        : phmExpEntryType === 'change_in'
                          ? 'Add Change In'
                          : 'Add Expense Out'}
                    </button>
                    <button
                      type="button"
                      disabled={!activeLastPhmExp}
                      onClick={() => openExpSlhdscModal()}
                      title={
                        activeLastPhmExp
                          ? `Send ${activeLastPhmExp.voucherNo} to SLHDSC WhatsApp group`
                          : 'Add an expense or change-in entry first to enable SLHDSC WhatsApp message'
                      }
                      className={`inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 h-[38px] ${
                        isNewExpLockedBySlhdsc
                          ? 'border-[#0369A1] bg-[#0369A1] hover:bg-[#075985] text-white ring-2 ring-[#BAE6FD]'
                          : 'border-[#BAE6FD] dark:border-[#0284C7]/50 bg-[#F0F9FF] dark:bg-[#0284C7]/15 hover:bg-[#E0F2FE] dark:hover:bg-[#0284C7]/35 text-[#0369A1] dark:text-[#38BDF8]'
                      }`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      SLHDSC
                    </button>
                  </div>
                </div>

                {/* Row 3: Description with quick suggestion chips */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                      Description / Purpose:
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-[#94A3B8] mr-0.5">Quick:</span>
                      {(phmExpEntryType === 'change_in'
                        ? ['Cash Drawer Float', 'Loose Change Added', 'Advance Returned', 'Cash Received']
                        : ['Tea & Snacks', 'Courier Charges', 'Packing Bags', 'Petty Cash', 'Cleaning & Maint', 'Stationery']
                      ).map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          disabled={isNewExpLockedBySlhdsc}
                          onClick={() => setPhmExpDesc(chip)}
                          className="px-2 py-0.5 text-[10px] rounded-md bg-white dark:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F766E] hover:border-[#0F766E] cursor-pointer"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    disabled={isNewExpLockedBySlhdsc}
                    value={phmExpDesc}
                    maxLength={350}
                    onChange={(e) => setPhmExpDesc(e.target.value)}
                    placeholder={
                      isNewExpLockedBySlhdsc
                        ? `Locked: Send SLHDSC WhatsApp for ${pendingExpSlhdsc?.voucherNo} before entering next expense...`
                        : phmExpEntryType === 'change_in'
                          ? 'e.g. Loose change added to pharmacy drawer, returned balance'
                          : 'e.g. Courier charges, petty cash, packing bags, staff tea'
                    }
                    className={`${inputCls} bg-white dark:bg-[#1E293B] disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                  />
                </div>
              </form>
            </div>
          )}

          {isNewSaleLockedBySlhdsc && (
            <div className="px-3.5 py-2.5 rounded-lg bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FCD34D] dark:border-[#D97706]/50 text-xs text-[#92400E] dark:text-[#FDE68A] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Lock className="w-4 h-4 shrink-0 text-[#B45309] dark:text-[#FBBF24]" />
                <span>
                  Bill <strong className="font-mono">{pendingSlhdscInvoice}</strong> completed. Send WhatsApp message to SLHDSC group to enter or record a new sale.
                </span>
              </div>
              <button
                type="button"
                onClick={openSlhdscModal}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0369A1] hover:bg-[#075985] text-white text-[11px] font-semibold cursor-pointer shrink-0"
              >
                <Send className="w-3 h-3" />
                Send SLHDSC Msg
              </button>
            </div>
          )}

          {posError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/45 text-xs text-red-700 dark:text-[#FCA5A5] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {posError}
            </div>
          )}

          {/* Pending OPD Prescriptions Queue */}
          {(unclosedPendingRxList.length > 0 || loadedRx || rxLoadNotice) && (
            <div className="rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A]/70 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                <button
                  type="button"
                  onClick={() => setRxQueueOpen((o) => !o)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                  Pending OPD Prescriptions ({pendingPrescriptions.length})
                  {rxQueueOpen ? <ChevronUp className="w-3.5 h-3.5 text-[#64748B]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" />}
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {rxQueueOpen && unclosedPendingRxList.length > 2 && (
                    <input
                      value={rxQueueSearch}
                      onChange={(e) => setRxQueueSearch(e.target.value)}
                      placeholder="Search Rx #, patient..."
                      className="px-2.5 py-1 text-[11px] rounded-md border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] w-40"
                    />
                  )}
                  {loadedRx && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#ECFDF5] dark:bg-[#059669]/20 text-[#0F766E] dark:text-[#6EE7B7] border border-[#A7F3D0] dark:border-[#10B981]/40">
                      Linked: {loadedRx.rxNumber}
                      <button
                        type="button"
                        onClick={() => {
                          setLoadedRxId(null);
                          setRxLoadNotice(null);
                        }}
                        className="hover:text-[#047857] cursor-pointer"
                        title="Unlink prescription"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {unclosedPendingRxList.length > 0 && (
                    <button
                      type="button"
                      disabled={clearingPendingRx}
                      onClick={() => setClearPendingRxConfirmOpen(true)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-red-200 dark:border-[#DC2626]/40 bg-white dark:bg-[#111827] text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-red-50 dark:hover:bg-[#DC2626]/15 transition-colors cursor-pointer disabled:opacity-50"
                      title="Clear all current pending OPD prescriptions from this queue"
                    >
                      <Trash2 className="w-3 h-3" />
                      {clearingPendingRx ? 'Clearing...' : 'Clear All'}
                    </button>
                  )}
                  {rxQueueOpen && (
                    <button
                      type="button"
                      onClick={() => setRxQueueOpen(false)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] transition-colors cursor-pointer"
                      title="Close Pending OPD Prescriptions panel"
                    >
                      <X className="w-3 h-3" />
                      Close
                    </button>
                  )}
                </div>
              </div>

              {rxLoadNotice && (
                <div className="px-3.5 py-2 text-[11px] bg-[#ECFEFF] dark:bg-[#0E7490]/15 border-b border-[#CFFAFE] dark:border-[#0891B2]/30 text-[#155E75] dark:text-[#A5F3FC] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Loaded <strong>{rxLoadNotice.loaded}</strong> medicine(s) from <strong className="font-mono">{rxLoadNotice.rxNumber}</strong>.
                    {rxLoadNotice.missing.length > 0 && (
                      <span className="text-[#B45309] dark:text-[#FDE68A]"> Out of stock / unmatched: {rxLoadNotice.missing.join(', ')}.</span>
                    )}
                    {rxLoadNotice.clamped.length > 0 && (
                      <span className="text-[#B45309] dark:text-[#FDE68A]"> Qty adjusted to stock: {rxLoadNotice.clamped.join(', ')}.</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRxLoadNotice(null)}
                    className="text-[11px] underline cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {rxQueueOpen && pendingPrescriptions.length > 0 && (
                <div className="p-2.5 flex gap-2.5 overflow-x-auto">
                  {pendingPrescriptions.slice(0, 12).map(({ rx, matchedCount, totalCount, status }) => {
                    const isLoaded = loadedRxId === rx.id;
                    const badgeCls =
                      status === 'Ready'
                        ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0] dark:bg-[#059669]/20 dark:text-[#6EE7B7] dark:border-[#10B981]/40'
                        : status === 'Partial'
                          ? 'bg-[#FFFBEB] text-[#B45309] border-[#FCD34D] dark:bg-[#D97706]/20 dark:text-[#FDE68A] dark:border-[#D97706]/40'
                          : 'bg-red-50 text-red-700 border-red-200 dark:bg-[#DC2626]/20 dark:text-[#FCA5A5] dark:border-[#DC2626]/40';
                    return (
                      <div
                        key={rx.id}
                        className={`min-w-[235px] max-w-[260px] shrink-0 rounded-lg border p-2.5 bg-white dark:bg-[#111827] flex flex-col justify-between gap-2 ${
                          isLoaded
                            ? 'border-[#0F766E] dark:border-[#2DD4BF] ring-1 ring-[#0F766E]/30'
                            : 'border-[#E2E8F0] dark:border-[#1E293B]'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF]">{rx.rxNumber}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${badgeCls}`}>
                                {status} · {matchedCount}/{totalCount}
                              </span>
                              <button
                                type="button"
                                disabled={closingSingleRxId === rx.id || clearingPendingRx}
                                onClick={() => handleCloseSinglePendingRx(rx)}
                                className="p-0.5 rounded text-[#64748B] dark:text-[#94A3B8] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] hover:bg-red-50 dark:hover:bg-[#DC2626]/15 transition-colors cursor-pointer disabled:opacity-50"
                                title={`Close ${rx.rxNumber} from pending queue`}
                                aria-label={`Close ${rx.rxNumber}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{rx.patientName}</div>
                          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                            {rx.doctorName} · {rx.date}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLoadPrescriptionToCart(rx)}
                          className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            isLoaded
                              ? 'bg-[#ECFDF5] text-[#047857] dark:bg-[#059669]/25 dark:text-[#6EE7B7] border border-[#A7F3D0] dark:border-[#10B981]/50'
                              : 'bg-[#0F766E] hover:bg-[#0D655F] text-white'
                          }`}
                        >
                          <ShoppingCart className="w-3 h-3" />
                          {isLoaded ? 'Reload to Cart' : 'Load to Cart'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {rxQueueOpen && unclosedPendingRxList.length > 0 && pendingPrescriptions.length === 0 && (
                <div className="px-3.5 py-3 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  No pending OPD prescriptions match "{rxQueueSearch}".
                </div>
              )}
            </div>
          )}

          {/* Patient & Staff Selection */}
          <div className="grid md:grid-cols-2 gap-3 items-start">
            <div ref={posPatientBoxRef} className="space-y-2">
              <PatientSearchPicker
                patients={patients}
                value={posPatientId}
                onChange={setPosPatientId}
                variant="compact"
                allowWalkIn
                walkInLabel="Walk-in Customer"
                placeholder="Search patient by name, phone, or ID..."
              />
              {!posPatientId && (
                <input
                  value={posWalkIn}
                  onChange={(e) => setPosWalkIn(e.target.value)}
                  placeholder="Walk-in customer name (optional)"
                  className={inputCls}
                />
              )}
            </div>
            <div className="flex flex-col gap-1.5 justify-end">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                  Staff:
                  <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                    {selectedBillingStaff || counterStaffNames[0] || staffName}
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  {onCreateExpense && (canCreate || canEdit) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhmExpStaff(selectedBillingStaff || counterStaffNames[0] || staffName);
                        setPhmExpDate(todayStr());
                        setPosShowExpenseCard((v) => !v);
                      }}
                      className="text-[11px] font-semibold text-[#B45309] dark:text-[#FDE68A] hover:underline cursor-pointer flex items-center gap-1"
                      title="Enter Expense Out or Change In"
                    >
                      <Banknote className="w-3 h-3" />
                      {posShowExpenseCard ? 'Hide Expense' : '+ Expense / Change In'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab('staff')}
                    className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer font-medium"
                    title="Manage counter staff names"
                  >
                    {counterStaffNames.length === 0 ? '+ Add Staff' : 'Manage'}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(counterStaffNames.length > 0 ? counterStaffNames : [staffName]).map((name) => {
                  const isSelected = (selectedBillingStaff || counterStaffNames[0] || staffName) === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        setSelectedBillingStaff(name);
                        setPhmExpStaff(name);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs font-semibold ring-1 ring-[#0F766E]'
                          : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-[#2DD4BF]'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Search to Add Medicine in Current Bill (below Staff selection) */}
          <div className="rounded-xl border border-[#DCE6EE] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={posBarcodeInputRef}
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={handleBarcodeEnter}
                  disabled={isNewSaleLockedBySlhdsc}
                  placeholder={
                    isNewSaleLockedBySlhdsc
                      ? `Locked: Send SLHDSC WhatsApp for ${pendingSlhdscInvoice} before next sale...`
                      : 'Scan barcode or search medicine by brand, generic, box no, batch to add...'
                  }
                  className={`${inputCls} pl-9 bg-white dark:bg-[#111827] disabled:bg-[#F1F5F9] dark:disabled:bg-[#1E293B] disabled:text-[#94A3B8]`}
                />
              </div>
              {barcodeInput.trim() && (
                <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <span>
                    <strong className="text-[#0F172A] dark:text-[#F1F5F9]">{fefoMeds.length}</strong> batch{fefoMeds.length === 1 ? '' : 'es'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBarcodeInput('')}
                    className="text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                  >
                    Clear search
                  </button>
                </div>
              )}
            </div>

            {barcodeInput.trim() && (
              <div className="bg-white dark:bg-[#111827] rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] divide-y divide-[#F1F5F9] dark:divide-[#1E293B] max-h-60 overflow-y-auto px-3">
                {fefoMeds.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No matching medicine batches found.</p>
                ) : (
                  fefoMeds.map((m) => {
                    const exp = isExpired(m.expiryDate);
                    const expDays = m.expiryDate ? daysToExpiry(m.expiryDate) : 999;
                    const nearExp = !exp && expDays <= 90;
                    const lowStock = m.stockQty <= 0 || m.stockQty <= (m.minStock || 0);
                    const isFefo = fefoTopByName.has(m.id);
                    const ps = parsePackUnits(m);
                    const packSell = Number((m.sellingPrice || m.mrp || 0).toFixed(2));
                    const looseRate = computeLoosePrice(packSell, ps);
                    const totalUnitsAvail = m.stockQty * ps + (m.looseQty ?? 0);
                    const packLabel = m.pack || m.unit;
                    const boxStored = m.boxNumber || m.rackNo;
                    return (
                      <div key={m.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="truncate">
                              {(() => {
                                const brand = cleanMedicineField(m.brandName);
                                const drug = cleanMedicineField(m.name) || m.name;
                                if (brand) {
                                  return (
                                    <>
                                      <span>{brand}</span>
                                      {drug && drug.toLowerCase() !== brand.toLowerCase() && (
                                        <span className="font-normal text-[#475569] dark:text-[#CBD5E1]"> · {drug}</span>
                                      )}
                                    </>
                                  );
                                }
                                return drug;
                              })()}
                            </span>
                            {packLabel && (
                              <span className="text-[10px] font-mono font-normal text-[#64748B] dark:text-[#94A3B8]">[{packLabel}{ps > 1 ? ` · ${ps}u` : ''}]</span>
                            )}
                            {isFefo && <span className="text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF]">FEFO</span>}
                            {exp && <span className="text-[11px] font-semibold text-[#DC2626] dark:text-[#F87171]">EXPIRED</span>}
                          </div>
                          <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>
                              <span className="text-[#64748B] dark:text-[#94A3B8]">Box:</span>{' '}
                              <span className="font-mono font-medium text-[#0F766E] dark:text-[#2DD4BF]">{boxStored || '—'}</span>
                            </span>
                            <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
                            <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Batch {m.batchNo || '—'}</span>
                            <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
                            <span className={`font-mono ${exp ? 'text-[#DC2626] dark:text-[#F87171] font-semibold' : nearExp ? 'text-[#B45309] dark:text-[#FBBF24] font-semibold' : 'text-[#64748B] dark:text-[#94A3B8]'}`}>
                              Exp: {m.expiryDate || '—'}
                            </span>
                            <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
                            <span className={`font-mono ${m.stockQty <= 0 ? 'text-[#DC2626] dark:text-[#F87171] font-semibold' : lowStock ? 'text-[#B45309] dark:text-[#FBBF24] font-semibold' : 'text-[#047857] dark:text-[#34D399] font-medium'}`}>
                              Stock: {m.stockQty} Pk{(m.looseQty ?? 0) > 0 ? ` + ${m.looseQty} Ls` : ''}
                            </span>
                            {getMedicineCombination(m) ? (
                              <>
                                <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
                                <span className="text-[#64748B] dark:text-[#94A3B8] truncate max-w-[260px]">{getMedicineCombination(m)}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => addToCart(m, 'Pack')}
                            disabled={isNewSaleLockedBySlhdsc || exp || m.stockQty <= 0}
                            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399] hover:bg-[#059669] hover:text-white hover:border-[#059669] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                            title={
                              isNewSaleLockedBySlhdsc
                                ? `Send SLHDSC message for ${pendingSlhdscInvoice} first`
                                : `Add 1 Pack${ps > 1 ? ` (${ps} units)` : ''} @ ${formatCurrency(packSell)}`
                            }
                          >
                            + Pack ({formatCurrency(packSell)})
                          </button>
                          <button
                            type="button"
                            onClick={() => addToCart(m, 'Loose')}
                            disabled={isNewSaleLockedBySlhdsc || exp || totalUnitsAvail <= 0}
                            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#C7D2FE] dark:border-[#4F46E5]/50 bg-[#EEF2FF] dark:bg-[#4F46E5]/15 text-[#4338CA] dark:text-[#A5B4FC] hover:bg-[#4338CA] hover:text-white hover:border-[#4338CA] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                            title={
                              isNewSaleLockedBySlhdsc
                                ? `Send SLHDSC message for ${pendingSlhdscInvoice} first`
                                : `Add 1 Loose Unit @ ${formatCurrency(looseRate)} (${packLabel || '1 unit'})`
                            }
                          >
                            + Loose ({formatCurrency(looseRate)})
                          </button>
                          {(ps > 1 || totalUnitsAvail >= 2) && (
                            <button
                              type="button"
                              onClick={() => addPackAndLooseToCart(m)}
                              disabled={isNewSaleLockedBySlhdsc || exp || m.stockQty <= 0 || totalUnitsAvail < ps + 1}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#99F6E4] dark:border-[#0F766E]/50 bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#0F766E] hover:text-white hover:border-[#0F766E] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                              title={
                                isNewSaleLockedBySlhdsc
                                  ? `Send SLHDSC message for ${pendingSlhdscInvoice} first`
                                  : `Add 1 Pack + 1 Loose unit together`
                              }
                            >
                              + Pack &amp; Loose
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Full-Width Cart Items List */}
          <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
            {cart.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                Search above and click &ldquo;+ Pack&rdquo;, &ldquo;+ Loose&rdquo;, or &ldquo;+ Pack &amp; Loose&rdquo; to add medicines to the current bill.
              </p>
            ) : (
              <div className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B] max-h-80 overflow-y-auto px-4">
                {cart.map((c, idx) => {
                  const companionUnit: 'Pack' | 'Loose' = c.saleUnit === 'Pack' ? 'Loose' : 'Pack';
                  const hasCompanion = Boolean(
                    c.medicineId && cart.some((other) => other.medicineId === c.medicineId && other.saleUnit === companionUnit)
                  );
                  const med = medicines.find((m) => m.id === c.medicineId);
                  const boxStored = (med?.boxNumber || med?.rackNo || '').trim();
                  return (
                  <div key={`${c.medicineId}-${c.saleUnit}`} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1 rounded bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/50 text-[11px] font-mono font-bold text-[#0F766E] dark:text-[#2DD4BF] shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{c.name}</span>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold shrink-0 ${
                            boxStored
                              ? 'bg-[#FEF3C7] dark:bg-[#D97706]/20 border-[#FCD34D] dark:border-[#D97706]/40 text-[#92400E] dark:text-[#FCD34D]'
                              : 'bg-[#F1F5F9] dark:bg-[#1E293B] border-[#E2E8F0] dark:border-[#334155] text-[#64748B] dark:text-[#94A3B8]'
                          }`}
                        >
                          Box: {boxStored || '—'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums mt-0.5 pl-7">
                        <span className="text-[#0F766E] dark:text-[#2DD4BF]">Batch: {c.batchNo || '—'} · Exp: {c.expiryDate || '—'}</span>
                        <span className="mx-1.5 text-[#CBD5E1] dark:text-[#475569]">|</span>
                        {c.packSize > 1
                          ? `1 Pack = ${c.packSize}u · Pk ${formatCurrency(c.packPrice)} · Ls ${formatCurrency(computeLoosePrice(c.packPrice, c.packSize))}/u`
                          : `Single unit pack (1u) · ${formatCurrency(c.packPrice)}/u`}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pl-7 md:pl-0 shrink-0">
                      <div className="flex items-center gap-1.5">
                        <div className="inline-flex rounded-md border border-[#E2E8F0] dark:border-[#1E293B] overflow-hidden">
                          {(['Pack', 'Loose'] as const).map((u) => (
                            <button
                              key={u}
                              type="button"
                              onClick={() => switchCartUnit(idx, u)}
                              className={`px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                                c.saleUnit === u
                                  ? u === 'Pack'
                                    ? 'bg-[#059669] text-white'
                                    : 'bg-[#4338CA] text-white'
                                  : 'bg-white dark:bg-[#111827] text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                              }`}
                            >
                              {u}
                            </button>
                          ))}
                        </div>
                        {!hasCompanion && c.medicineId && (
                          <button
                            type="button"
                            onClick={() => addCompanionUnitToCart(idx)}
                            className={`px-2 py-1 text-[11px] font-semibold rounded border cursor-pointer transition-colors whitespace-nowrap ${
                              companionUnit === 'Loose'
                                ? 'border-[#C7D2FE] dark:border-[#4F46E5]/50 bg-[#EEF2FF] dark:bg-[#4F46E5]/15 text-[#4338CA] dark:text-[#A5B4FC] hover:bg-[#4338CA] hover:text-white'
                                : 'border-[#A7F3D0] dark:border-[#059669]/50 bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399] hover:bg-[#059669] hover:text-white'
                            }`}
                            title={`Also add ${companionUnit} qty for this medicine`}
                          >
                            + {companionUnit}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 font-mono tabular-nums text-xs text-[#64748B] dark:text-[#94A3B8]">
                        <span
                          className="px-2 py-1 rounded bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] font-mono text-xs tabular-nums"
                          title={`Rate per ${c.saleUnit}`}
                        >
                          {formatCurrency(c.unitPrice)}
                        </span>
                        <span>×</span>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, c.maxQty)}
                          value={c.qty}
                          onChange={(e) => {
                            const med = medicines.find((m) => m.id === c.medicineId);
                            const ps = med ? parsePackUnits(med) : c.packSize;
                            const totalAvail = med ? med.stockQty * ps + (med.looseQty ?? 0) : c.maxQty;
                            const usedElsewhere = med ? getCartUsedUnits(med.id, ps, idx) : 0;
                            const rem = Math.max(1, totalAvail - usedElsewhere);
                            const maxQ = c.saleUnit === 'Loose' ? rem : Math.max(1, Math.floor(rem / ps));
                            const q = Math.min(maxQ, Math.max(1, Number(e.target.value) || 1));
                            const next = [...cart];
                            next[idx] = { ...next[idx], qty: q, maxQty: maxQ, amount: Number((q * c.unitPrice).toFixed(2)) };
                            setCart(next);
                          }}
                          className="w-16 px-2 py-1 border border-[#E2E8F0] dark:border-[#1E293B] rounded text-center font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9]"
                        />
                        <span className="text-[11px] text-[#94A3B8]">{c.saleUnit}</span>
                      </div>

                      <span className="w-20 text-right font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                        {formatCurrency(c.amount)}
                      </span>

                      <button
                        type="button"
                        onClick={() => setCart(cart.filter((_, i) => i !== idx))}
                        className="p-1 text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#DC2626]/25 rounded cursor-pointer"
                        title="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Payment & Checkout Summary */}
          <div className="border-t border-[#E2E8F0] dark:border-[#1E293B] pt-4 grid lg:grid-cols-2 gap-5 items-start text-xs">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 items-start">
                <DiscountInput
                  label="Discount"
                  subtotal={subtotal}
                  mode={posDiscountMode}
                  value={posDiscountValue}
                  onModeChange={setPosDiscountMode}
                  onValueChange={setPosDiscountValue}
                  compact
                />
                <Field label="Payment Mode">
                  <select value={posMode} onChange={(e) => setPosMode(e.target.value as PharmacySale['paymentMode'])} className={inputCls}>
                    <option value="Cash">Cash</option>
                    <option value="PhonePe">PhonePe</option>
                    <option value="DMK Account">DMK Account</option>
                    <option value="Credit">Credit (Due)</option>
                    <option value="Mixed">Mixed / Split</option>
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['Paid', 'Partial', 'Due'] as const).map((st) => {
                  const curPaid =
                    posMode === 'Mixed'
                      ? splitTotalPaid
                      : posPaid !== ''
                        ? Number(posPaid)
                        : posMode === 'Credit'
                          ? 0
                          : totalAmount;
                  const curSt =
                    posMode === 'Credit' || curPaid <= 0
                      ? 'Due'
                      : curPaid >= totalAmount
                        ? 'Paid'
                        : 'Partial';
                  const active = curSt === st;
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
                      onClick={() => {
                        if (st === 'Due') {
                          setPosMode('Credit');
                          setPosPaid('0');
                        } else if (st === 'Paid') {
                          if (posMode === 'Credit') setPosMode('Cash');
                          setPosPaid(String(totalAmount));
                        } else {
                          if (posMode === 'Credit') setPosMode('Cash');
                          const half = totalAmount > 1 ? String(Math.floor(totalAmount / 2)) : '0';
                          setPosPaid(half);
                        }
                      }}
                      className={`px-2 py-1.5 text-xs font-medium rounded border cursor-pointer transition-colors ${
                        active ? activeCls : 'bg-white dark:bg-[#111827] border-[#E2E8F0] dark:border-[#1E293B] text-[#475569] dark:text-[#CBD5E1] hover:border-[#94A3B8] dark:hover:border-[#64748B]'
                      }`}
                    >
                      {st === 'Partial' ? 'Partial Due' : st}
                    </button>
                  );
                })}
              </div>
              {posMode === 'Mixed' ? (
                <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] space-y-2">
                  <div className="text-[11px] font-semibold text-[#475569] dark:text-[#CBD5E1]">Split Payment Allocation</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min={0} placeholder="Cash" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} className={inputCls} />
                    <input type="number" min={0} placeholder="PhonePe" value={splitUpi} onChange={(e) => setSplitUpi(e.target.value)} className={inputCls} />
                    <input type="number" min={0} placeholder="DMK Account" value={splitCard} onChange={(e) => setSplitCard(e.target.value)} className={inputCls} />
                    <input type="number" min={0} placeholder="Credit (Due)" value={splitCredit} onChange={(e) => setSplitCredit(e.target.value)} className={inputCls} />
                  </div>
                  <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                    <span>Allocated: {formatCurrency(splitAllocated)}</span>
                    <span className={Math.abs(splitAllocated - totalAmount) > 0.5 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#15803D] dark:text-[#4ADE80]'}>
                      Diff: {formatCurrency(totalAmount - splitAllocated)}
                    </span>
                  </div>
                </div>
              ) : (
                <Field label="Amount Paid (leave blank for full)">
                  <input type="number" min={0} value={posPaid} onChange={(e) => setPosPaid(e.target.value)} placeholder={String(totalAmount)} className={inputCls} />
                </Field>
              )}
            </div>

            <div className="space-y-3 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4">
              <div className="space-y-1.5 font-mono tabular-nums">
                <div className="flex justify-between text-[#64748B] dark:text-[#94A3B8]"><span>Subtotal (incl. GST)</span><span>{formatCurrency(subtotal)}</span></div>
                {posDiscount > 0 && (
                  <div className="flex justify-between text-[#047857] dark:text-[#34D399]"><span>Discount</span><span>-{formatCurrency(posDiscount)}</span></div>
                )}
                <div className="flex justify-between text-[#64748B] dark:text-[#94A3B8]"><span>GST (included)</span><span>{formatCurrency(gstAmount)}</span></div>
                <div className="flex justify-between text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] pt-1.5 border-t border-[#E2E8F0] dark:border-[#1E293B]"><span>Net Payable</span><span>{formatCurrency(totalAmount)}</span></div>
                {(() => {
                  const curPaid =
                    posMode === 'Mixed'
                      ? splitTotalPaid
                      : posPaid !== ''
                        ? Math.min(totalAmount, Math.max(0, Number(posPaid) || 0))
                        : posMode === 'Credit'
                          ? 0
                          : totalAmount;
                  const curDue = Math.max(0, totalAmount - curPaid);
                  return curDue > 0 ? (
                    <div className="flex justify-between text-xs font-semibold text-[#B91C1C] dark:text-[#F87171]">
                      <span>{curPaid > 0 ? 'Partial Due' : 'Balance Due'}</span>
                      <span>{formatCurrency(curDue)}</span>
                    </div>
                  ) : null;
                })()}
              </div>

              {(() => {
                const canSendOrPrintAfterSale = cart.length === 0 && Boolean(activeLastSale);
                return (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleCheckout(false)}
                      disabled={isNewSaleLockedBySlhdsc || cart.length === 0 || !canCreate || savingSale}
                      className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#059669] hover:bg-[#047857] text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {savingSale ? 'Saving...' : 'Complete Sale'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (canSendOrPrintAfterSale && activeLastSale) {
                          printPharmacySalePdf(activeLastSale);
                        }
                      }}
                      disabled={!canSendOrPrintAfterSale}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#111827] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                      title={
                        canSendOrPrintAfterSale && activeLastSale
                          ? `Print invoice (${activeLastSale.invoiceNo})`
                          : 'Complete sale first to enable Print'
                      }
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={handleSendPatientBillPdf}
                      disabled={!canSendOrPrintAfterSale}
                      title={
                        canSendOrPrintAfterSale
                          ? 'Send Bill PDF to Patient'
                          : 'Complete sale first to enable Patient PDF'
                      }
                      aria-label="Send Bill PDF to Patient"
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-[#ECFDF5] dark:bg-[#059669]/15 hover:bg-[#D1FAE5] dark:hover:bg-[#059669]/35 text-[#047857] dark:text-[#34D399] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span className="text-[11px] font-semibold">Pt PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={openSlhdscModal}
                      disabled={!canSendOrPrintAfterSale}
                      title={
                        canSendOrPrintAfterSale
                          ? 'Send daily counter sale entry to SLHDSC WhatsApp group'
                          : 'Complete sale first to enable SLHDSC WhatsApp message'
                      }
                      aria-label="Send message to SLHDSC group"
                      className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${
                        canSendOrPrintAfterSale && isNewSaleLockedBySlhdsc
                          ? 'border-[#0369A1] bg-[#0369A1] hover:bg-[#075985] text-white ring-2 ring-[#BAE6FD]'
                          : 'border-[#BAE6FD] dark:border-[#0284C7]/50 bg-[#F0F9FF] dark:bg-[#0284C7]/15 hover:bg-[#E0F2FE] dark:hover:bg-[#0284C7]/35 text-[#0369A1] dark:text-[#38BDF8]'
                      }`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span className="text-[11px] font-semibold">SLHDSC</span>
                    </button>
                  </div>
                );
              })()}

              {activeLastSale && cart.length === 0 && (
                <div
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] ${
                    isNewSaleLockedBySlhdsc
                      ? 'bg-[#FFFBEB] dark:bg-[#D97706]/15 border-[#FCD34D] dark:border-[#D97706]/50 text-[#92400E] dark:text-[#FDE68A]'
                      : 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 text-[#047857] dark:text-[#34D399]'
                  }`}
                >
                  <span className="truncate font-mono">
                    Saved: {activeLastSale.invoiceNo} ({formatCurrency(activeLastSale.totalAmount)})
                    {isNewSaleLockedBySlhdsc ? ' · Send SLHDSC to unlock next bill' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadPharmacySalePdf(activeLastSale)}
                    className="inline-flex items-center gap-1 font-sans font-medium underline hover:no-underline cursor-pointer shrink-0"
                  >
                    <Download className="w-3 h-3" /> PDF
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search brand, drug, composition, supplier, batch, HSN, box..."
                className={`${inputCls} pl-9`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canExport && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const exportRows = filteredMeds.map((m) => {
                        const ps = parsePackUnits(m);
                        const mrpVal = m.mrp ?? m.sellingPrice;
                        const packSellVal = m.sellingPrice || mrpVal;
                        const looseSellVal = computeLoosePrice(packSellVal, ps);
                        const rate = m.purchasePrice ?? 0;
                        const adjRate =
                          m.adjustedRate !== undefined
                            ? m.adjustedRate
                            : computeAdjRate(rate, m.discountPercent, m.stockQty, m.freeQty);
                        const marginVal =
                          m.marginPercent !== undefined
                            ? m.marginPercent
                            : computeMarginPct(packSellVal, adjRate || rate);
                        const base: Record<string, unknown> = {
                          'Medicine Code': m.medicineCode,
                          'Drug Name': m.name,
                          Composition: m.composition || m.genericName || '',
                          'Brand Name': m.brandName || '',
                          Category: m.category,
                          'MRP (₹)': mrpVal,
                          'Selling Price / Pack (₹)': packSellVal,
                          'Loose Price / Unit (₹)': looseSellVal,
                          Qty: m.stockQty,
                          Free: m.freeQty ?? 0,
                          Pack: m.pack || m.unit || '',
                          'Pack Size': ps,
                          Supplier: m.preferredSupplierName || '',
                          'Expiry Date': m.expiryDate,
                        };
                        if (canSeeFinance) {
                          base['Rate (₹)'] = rate;
                          base['Adj. Rate (₹)'] = adjRate;
                        }
                        base['Box Number'] = m.boxNumber || m.rackNo || '';
                        base['GST (%)'] = m.gstPercent ?? 12;
                        base['Discount (%)'] = m.discountPercent ?? 0;
                        if (canSeeFinance) {
                          base['Margin (%)'] = marginVal;
                        }
                        base['Batch'] = m.batchNo;
                        base['HSN Code'] = m.hsnCode || '';
                        base['MFG'] = m.mfgDate || m.manufacturer || '';
                        base['Loose'] = m.looseQty ?? 0;
                        base['Min Stock'] = m.minStock;
                        return base;
                      });
                      const ws = XLSX.utils.json_to_sheet(exportRows.length > 0 ? exportRows : [{ note: 'No medicine records' }]);
                      const wb = XLSX.utils.book_new();
                      XLSX.utils.book_append_sheet(wb, ws, 'MedicineStock');
                      XLSX.writeFile(wb, `Medicine_Master_Stock_${todayStr()}.xlsx`);
                      onNotify?.(`Exported ${exportRows.length} medicine record(s) to Excel.`);
                    }}
                    className={btnSecondaryCls}
                    title="Export current Medicine Master & Stock to Excel (.xlsx)"
                  >
                    <Download className="w-4 h-4" /> Export Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const exportRows = filteredMeds.map((m) => {
                        const ps = parsePackUnits(m);
                        const mrpVal = m.mrp ?? m.sellingPrice;
                        const packSellVal = m.sellingPrice || mrpVal;
                        const looseSellVal = computeLoosePrice(packSellVal, ps);
                        const rate = m.purchasePrice ?? 0;
                        const adjRate =
                          m.adjustedRate !== undefined
                            ? m.adjustedRate
                            : computeAdjRate(rate, m.discountPercent, m.stockQty, m.freeQty);
                        const marginVal =
                          m.marginPercent !== undefined
                            ? m.marginPercent
                            : computeMarginPct(packSellVal, adjRate || rate);
                        const base: Record<string, unknown> = {
                          'Medicine Code': m.medicineCode,
                          'Drug Name': m.name,
                          Composition: m.composition || m.genericName || '',
                          'Brand Name': m.brandName || '',
                          Category: m.category,
                          'MRP (₹)': mrpVal,
                          'Selling Price / Pack (₹)': packSellVal,
                          'Loose Price / Unit (₹)': looseSellVal,
                          Qty: m.stockQty,
                          Free: m.freeQty ?? 0,
                          Pack: m.pack || m.unit || '',
                          'Pack Size': ps,
                          Supplier: m.preferredSupplierName || '',
                          'Expiry Date': m.expiryDate,
                        };
                        if (canSeeFinance) {
                          base['Rate (₹)'] = rate;
                          base['Adj. Rate (₹)'] = adjRate;
                        }
                        base['Box Number'] = m.boxNumber || m.rackNo || '';
                        base['GST (%)'] = m.gstPercent ?? 12;
                        base['Discount (%)'] = m.discountPercent ?? 0;
                        if (canSeeFinance) {
                          base['Margin (%)'] = marginVal;
                        }
                        base['Batch'] = m.batchNo;
                        base['HSN Code'] = m.hsnCode || '';
                        base['MFG'] = m.mfgDate || m.manufacturer || '';
                        base['Loose'] = m.looseQty ?? 0;
                        base['Min Stock'] = m.minStock;
                        return base;
                      });
                      const ws = XLSX.utils.json_to_sheet(exportRows.length > 0 ? exportRows : [{ note: 'No medicine records' }]);
                      const wb = XLSX.utils.book_new();
                      XLSX.utils.book_append_sheet(wb, ws, 'MedicineStock');
                      XLSX.writeFile(wb, `Medicine_Master_Stock_${todayStr()}.csv`);
                      onNotify?.(`Exported ${exportRows.length} medicine record(s) to CSV.`);
                    }}
                    className={btnSecondaryCls}
                    title="Export current Medicine Master & Stock to CSV"
                  >
                    <FileSpreadsheet className="w-4 h-4" /> CSV
                  </button>
                </>
              )}
              {canCreate && onImportMedicines && (
                <button
                  type="button"
                  onClick={() => {
                    setImportRows([]);
                    setImportFileName('');
                    setImportDuplicates(0);
                    setImportError(null);
                    setBulkImportModal(true);
                  }}
                  className={btnSecondaryCls}
                >
                  <Upload className="w-4 h-4" /> Bulk Import
                </button>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMed(null);
                    setBatchSourceMed(null);
                    setMedForm({
                      gstPercent: 12,
                      minStock: 30,
                      stockQty: 0,
                      freeQty: 0,
                      looseQty: 0,
                      discountPercent: 0,
                      purchasePrice: 0,
                      adjustedRate: 0,
                      marginPercent: 0,
                      mrp: 0,
                      sellingPrice: 0,
                      pack: '1x10',
                      expiryDate: todayStr(),
                    });
                    setMedModal(true);
                  }}
                  className={btnPrimaryCls}
                >
                  <Plus className="w-4 h-4" /> Add Medicine Stock
                </button>
              )}
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Brand Name</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">MRP (₹)</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Qty</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Free</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">Pack</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">Supplier</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">Expiry Date</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Rate (₹)</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Adj. Rate (₹)</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">Box Number</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">GST (%)</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Discount (%)</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Margin (%)</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">Batch</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">HSN Code</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">MFG</th>
                    <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Loose</th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMeds.length === 0 ? (
                    <tr>
                      <td colSpan={18} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {medicines.length === 0 ? 'No medicines added yet. Click Add Medicine Stock to begin.' : `No medicines matching "${search}".`}
                      </td>
                    </tr>
                  ) : (
                    filteredMeds.map((m) => {
                      const exp = isExpired(m.expiryDate);
                      const low = m.stockQty <= m.minStock;
                      const ps = parsePackUnits(m);
                      const rate = m.purchasePrice ?? 0;
                      const adjRate =
                        m.adjustedRate !== undefined
                          ? m.adjustedRate
                          : computeAdjRate(rate, m.discountPercent, m.stockQty, m.freeQty);
                      const mrpVal = m.mrp ?? m.sellingPrice;
                      const packSellVal = m.sellingPrice || mrpVal;
                      const looseSellVal = computeLoosePrice(packSellVal, ps);
                      const marginVal =
                        m.marginPercent !== undefined
                          ? m.marginPercent
                          : computeMarginPct(packSellVal, adjRate || rate);
                      const packDisplay = m.pack || m.unit || '-';
                      return (
                        <tr key={m.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                          <td className="py-2.5 px-3 min-w-[200px] max-w-[260px]">
                            <button
                              type="button"
                              onClick={() => setMedActionTarget(m)}
                              className="text-left text-[#0F172A] dark:text-[#F1F5F9] font-semibold hover:text-[#0F766E] dark:hover:text-[#5EEAD4] hover:underline cursor-pointer transition-colors block"
                              title="Click to Edit or Add New Batch"
                            >
                              {cleanMedicineField(m.brandName) || cleanMedicineField(m.name) || m.name || '-'}
                            </button>
                            <div
                              className="text-[11px] font-normal text-[#64748B] dark:text-[#94A3B8] truncate max-w-[240px]"
                              title={[cleanMedicineField(m.name), getMedicineCombination(m) || m.category, m.medicineCode].filter(Boolean).join(' · ')}
                            >
                              {[
                                cleanMedicineField(m.brandName) && cleanMedicineField(m.name) && cleanMedicineField(m.name).toLowerCase() !== cleanMedicineField(m.brandName).toLowerCase()
                                  ? cleanMedicineField(m.name)
                                  : '',
                                getMedicineCombination(m) || m.category,
                                m.medicineCode || '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums whitespace-nowrap">
                            <div>{formatCurrency(mrpVal)}</div>
                            {packSellVal !== mrpVal && (
                              <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">Pk {formatCurrency(packSellVal)}</div>
                            )}
                            {ps > 1 && (
                              <div className="text-[10px] text-[#4338CA] dark:text-[#A5B4FC]">Ls {formatCurrency(looseSellVal)}/u</div>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums whitespace-nowrap">
                            <span className={low ? 'text-[#DC2626] dark:text-[#F87171] font-semibold' : 'text-[#0F172A] dark:text-[#F1F5F9] font-medium'}>{m.stockQty}</span>
                            <span className="text-[#94A3B8] text-[10px]"> / {m.minStock}</span>
                          </td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums text-[#0F766E] dark:text-[#2DD4BF] whitespace-nowrap">{m.freeQty ?? 0}</td>
                          <td className="py-2.5 px-2.5 text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                            <div>{packDisplay}</div>
                            {ps > 1 && <div className="text-[10px] font-mono text-[#64748B] dark:text-[#94A3B8]">{ps}u / pack</div>}
                          </td>
                          <td className="py-2.5 px-2.5 text-[#475569] dark:text-[#CBD5E1] max-w-[130px] truncate" title={m.preferredSupplierName || '-'}>
                            {m.preferredSupplierName || '-'}
                          </td>
                          <td className="py-2.5 px-2.5 font-mono tabular-nums whitespace-nowrap">
                            <span className={exp ? 'text-[#DC2626] dark:text-[#F87171] font-semibold' : daysToExpiry(m.expiryDate) <= 30 ? 'text-[#D97706] dark:text-[#FBBF24] font-medium' : 'text-[#475569] dark:text-[#CBD5E1]'}>
                              {m.expiryDate}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums whitespace-nowrap">
                            {rate > 0 ? formatCurrency(rate) : '-'}
                          </td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums text-[#047857] dark:text-[#34D399] whitespace-nowrap">
                            {adjRate > 0 ? formatCurrency(adjRate) : '-'}
                          </td>
                          <td className="py-2.5 px-2.5 font-mono text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{m.boxNumber || m.rackNo || '-'}</td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums whitespace-nowrap">{m.gstPercent ?? 12}%</td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums whitespace-nowrap">{m.discountPercent ?? 0}%</td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums text-[#1D4ED8] dark:text-[#60A5FA] whitespace-nowrap">{marginVal}%</td>
                          <td className="py-2.5 px-2.5 font-mono text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{m.batchNo}</td>
                          <td className="py-2.5 px-2.5 font-mono text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{m.hsnCode || '-'}</td>
                          <td className="py-2.5 px-2.5 text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">{m.mfgDate || m.manufacturer || '-'}</td>
                          <td className="py-2.5 px-2.5 font-mono text-right tabular-nums text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                            <div>{m.looseQty ?? 0}</div>
                            {ps > 1 && <div className="text-[10px] text-[#94A3B8]">{m.stockQty * ps + (m.looseQty ?? 0)}u</div>}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canCreate && (
                                <button
                                  type="button"
                                  onClick={() => openNewBatchModal(m)}
                                  className="px-2 py-1 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-teal-50 dark:hover:bg-[#0F766E]/20 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1"
                                  title="Add a new batch for this medicine"
                                >
                                  <CopyPlus className="w-3.5 h-3.5" /> New Batch
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  onClick={() => {
                                    setEditingMed(m);
                                    setBatchSourceMed(null);
                                    setMedForm({ ...m, pack: m.pack || m.unit || '1x10' });
                                    setMedModal(true);
                                  }}
                                  className={btnGhostCls}
                                >
                                  <Pencil className="w-3.5 h-3.5" /> Edit
                               </button>
                              )}
                              {(canEdit || canDelete) && onDeleteMedicine && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteMedTarget(m)}
                                  className="px-2 py-1 text-xs font-medium text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1"
                                  title="Delete medicine from inventory"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Delete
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
        </div>
      )}

      {tab === 'purchases' && (
        <div className="space-y-3">
          {canCreate && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const firstMed = medicines[0];
                  setPurSupplierId(pharmacyDistributors[0]?.id || '');
                  setPurMedId(firstMed?.id || '');
                  setPurInvoiceNo('');
                  setPurQty(50);
                  resetPurchaseBatchFields(firstMed);
                  setPurModal(true);
                }}
                className={btnSecondaryCls}
              >
                <Plus className="w-4 h-4" /> New Purchase
              </button>
            </div>
          )}
          <div className="bg-white dark:bg-[#111827] border border-[#DCE6EE] dark:border-[#1E293B] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2.5 px-5 font-medium">PO / Invoice</th>
                  <th className="py-2.5 px-4 font-medium">Supplier</th>
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Items</th>
                  <th className="py-2.5 px-4 font-medium text-right">Total</th>
                  <th className="py-2.5 px-5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {purchases.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No purchase entries yet.</td></tr>
                ) : (
                  purchases.map((p) => (
                    <tr key={p.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                      <td className="py-3 px-5 font-mono text-xs tabular-nums">{p.poNumber} · {p.invoiceNo}</td>
                      <td className="py-3 px-4 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{p.supplierName}</td>
                      <td className="py-3 px-4 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums">{p.invoiceDate}</td>
                      <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                        {p.items.length > 0 ? (
                          <div>{p.items.map((i) => `${i.name} (×${i.qty})`).join(', ')}</div>
                        ) : (
                          <div className="italic text-[#94A3B8]">Bill entry</div>
                        )}
                        {p.remarks && (
                          <div className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] mt-0.5">Note: {p.remarks}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">{canSeeFinance ? formatCurrency(p.totalAmount) : '-'}</td>
                      <td className="py-3 px-5"><StatusText status={p.paymentStatus} /></td>
                    </tr>
                  ))
                )}
              </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'distributors' && (
        <DistributorSummaryPanel
          title="Pharmacy Distributor Summary"
          distributors={pharmacyDistributors}
          purchases={purchases}
          expenses={expenses}
          canCreate={canCreate}
          canEdit={canEdit}
          canPay={canEdit || canCreate}
          canSeeFinance={canSeeFinance}
          onAddDistributor={
            canCreate && onSaveDistributor
              ? () => {
                  setEditingDist(null);
                  setDistForm({ status: 'Active', paymentTerms: 'Net 30', openingBalance: 0, distributorType: 'Pharmacy' });
                  setDistModal(true);
                }
              : undefined
          }
          onEditDistributor={
            canEdit && onSaveDistributor
              ? (dist) => {
                  const { id: _id, createdBy: _cb, createdAt: _ca, updatedAt: _ua, ...editable } = dist as Distributor & {
                    createdBy?: unknown;
                    createdAt?: unknown;
                    updatedAt?: unknown;
                  };
                  setEditingDist(dist);
                  setDistForm({ ...editable, distributorType: dist.distributorType || 'Pharmacy' });
                  setDistModal(true);
                }
              : undefined
          }
          onAddBill={onAddDistributorBill ? (dist) => setBillDist(dist) : undefined}
          onAddPayment={onAddDistributorPayment ? (dist) => setPayDist(dist) : undefined}
          onAddService={onAddDistributorService ? (dist) => setServiceDist(dist) : undefined}
          onViewHistory={(dist, t) => setHistoryState({ dist, tab: t })}
          onError={onError}
        />
      )}

      {tab === 'alerts' && (() => {
        const expiringSoon = [...stats.exp30, ...stats.exp60, ...stats.exp90];
        const getOrderQty = (m: Medicine) =>
          reorderQtyMap[m.id] ?? (m.reorderQty || Math.max((m.minStock || 5) * 2, 10));
        const selectedLowStock = stats.lowStock.filter((m) => !reorderExcluded[m.id]);

        const normalizeWaPhone = (raw?: string) => {
          const digits = (raw || '').replace(/\D/g, '');
          if (digits.length === 10) return `91${digits}`;
          if (digits.length >= 11) return digits;
          return '';
        };

        // Group selected low-stock medicines by distributor (matched against distributors list for phone)
        type DistGroup = {
          key: string;
          supplierName: string;
          distributor: Distributor | null;
          waPhone: string;
          items: { med: Medicine; qty: number; estCost: number }[];
          totalEst: number;
        };
        const distGroupsMap = new Map<string, DistGroup>();
        selectedLowStock.forEach((m) => {
          const supName = m.preferredSupplierName?.trim() || 'Any / Unassigned Supplier';
          const matchedDist =
            distributors.find((d) => m.preferredSupplierId && d.id === m.preferredSupplierId) ||
            distributors.find((d) => d.companyName.trim().toLowerCase() === supName.toLowerCase()) ||
            null;
          const groupKey = matchedDist?.id || supName.toLowerCase();
          const qty = getOrderQty(m);
          const estCost = Number(((qty || 0) * (m.purchasePrice || m.adjustedRate || 0)).toFixed(2));
          let grp = distGroupsMap.get(groupKey);
          if (!grp) {
            grp = {
              key: groupKey,
              supplierName: matchedDist?.companyName || supName,
              distributor: matchedDist,
              waPhone: normalizeWaPhone(matchedDist?.phone || matchedDist?.contactPerson),
              items: [],
              totalEst: 0,
            };
            distGroupsMap.set(groupKey, grp);
          }
          grp.items.push({ med: m, qty, estCost });
          grp.totalEst = Number((grp.totalEst + estCost).toFixed(2));
        });
        const distGroups = Array.from(distGroupsMap.values()).sort((a, b) => b.items.length - a.items.length);

        const buildDistributorPoText = (grp: DistGroup) => {
          const lines: string[] = [
            `*PURCHASE ORDER — ${grp.supplierName}*`,
            `Shri Lakshmi Pharmacy · Date: ${todayStr()}`,
            '',
            ...grp.items.map(
              (it, idx) =>
                `${idx + 1}. ${formatMedicineName(it.med)}${it.med.pack ? ` (${it.med.pack})` : ''} — *Qty: ${it.qty}* (Avail: ${it.med.stockQty})`
            ),
            '',
            `Total Items: ${grp.items.length}${grp.totalEst > 0 ? ` · Est Purchase: ${formatRs(grp.totalEst)}` : ''}`,
            'Please confirm availability & dispatch.',
          ];
          return lines.join('\n');
        };

        const buildReorderText = () => {
          const lines: string[] = [
            `*Pharmacy Reorder & Expiry List* (${todayStr()})`,
            'Shri Lakshmi Hospital & Diabetes Specialty Center',
            '',
          ];
          if (selectedLowStock.length > 0) {
            lines.push(`*LOW STOCK REORDER (${selectedLowStock.length} selected)*`);
            distGroups.forEach((grp) => {
              lines.push(`*Supplier: ${grp.supplierName}*${grp.distributor?.phone ? ` (${grp.distributor.phone})` : ''}`);
              grp.items.forEach(({ med, qty }) => {
                lines.push(`- ${formatMedicineName(med)} | Stock: ${med.stockQty} (Min: ${med.minStock}) | *Order: ${qty}*`);
              });
              lines.push('');
            });
          } else {
            lines.push('Low Stock Selected: None');
            lines.push('');
          }
          if (expiringSoon.length > 0) {
            lines.push(`*NEAR EXPIRY (<=90 DAYS · ${expiringSoon.length})*`);
            expiringSoon.slice(0, 40).forEach((m) => {
              lines.push(`- ${formatMedicineName(m)} | Batch ${m.batchNo} | Exp ${m.expiryDate} (${daysToExpiry(m.expiryDate)}d) | Qty ${m.stockQty}`);
            });
            if (expiringSoon.length > 40) {
              lines.push(`...and ${expiringSoon.length - 40} more batches`);
            }
          }
          return lines.join('\n');
        };

        const waReorderUrl = `https://wa.me/?text=${encodeURIComponent(buildReorderText().slice(0, 1800))}`;
        const lowStockWithOverrides = selectedLowStock.map((m) => ({
          ...m,
          reorderQty: getOrderQty(m),
        }));

        return (
          <div className="space-y-4">
            {/* Header & Global Actions */}
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  Low-Stock &amp; Near-Expiry Reorder WhatsApp List
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  {selectedLowStock.length}/{stats.lowStock.length} low-stock selected · {expiringSoon.length} expiring within 90 days · {stats.expired.length} expired
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] overflow-hidden text-xs">
                  {(
                    [
                      ['all', 'All'],
                      ['low_stock', `Low Stock (${stats.lowStock.length})`],
                      ['expiring', `Near Expiry (${expiringSoon.length})`],
                      ['expired', `Expired (${stats.expired.length})`],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setReorderFilter(k)}
                      className={`px-2.5 py-1.5 font-medium cursor-pointer ${
                        reorderFilter === k
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={selectedLowStock.length === 0 && expiringSoon.length === 0}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(buildReorderText());
                      onNotify?.('Reorder & near-expiry list copied for WhatsApp.');
                    } catch {
                      onError?.('Could not copy reorder list to clipboard.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy All
                </button>
                <a
                  href={selectedLowStock.length === 0 && expiringSoon.length === 0 ? undefined : waReorderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={selectedLowStock.length === 0 && expiringSoon.length === 0}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] ${
                    selectedLowStock.length === 0 && expiringSoon.length === 0 ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  WhatsApp Full List
                </a>
                <button
                  type="button"
                  disabled={lowStockWithOverrides.length === 0 && expiringSoon.length === 0}
                  onClick={() => printLowStockReorderPdf(lowStockWithOverrides, expiringSoon)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5F58] text-xs font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Reorder PDF
                </button>
              </div>
            </div>

            {/* Distributor-Grouped One-Click WhatsApp Orders */}
            {(reorderFilter === 'all' || reorderFilter === 'low_stock') && distGroups.length > 0 && (
              <div className="bg-white dark:bg-[#111827] border border-[#A7F3D0] dark:border-[#059669]/45 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#047857] dark:text-[#34D399]">
                    <Truck className="w-4 h-4" />
                    Supplier-Wise WhatsApp Purchase Orders ({distGroups.length} supplier group{distGroups.length === 1 ? '' : 's'})
                  </div>
                  <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    Sends directly to saved distributor phone
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {distGroups.map((grp) => {
                    const poMsg = buildDistributorPoText(grp);
                    const url = `https://wa.me/${grp.waPhone}?text=${encodeURIComponent(poMsg.slice(0, 1800))}`;
                    return (
                      <div
                        key={grp.key}
                        className="border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] rounded-lg p-3 flex flex-col justify-between gap-2.5"
                      >
                        <div>
                          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                            {grp.supplierName}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 font-mono">
                            {grp.distributor?.phone ? `📞 ${grp.distributor.phone}` : 'No phone saved · pick in WhatsApp'}
                          </div>
                          <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1] mt-1">
                            {grp.items.length} item(s) · Total Qty:{' '}
                            <strong className="font-mono">{grp.items.reduce((s, x) => s + x.qty, 0)}</strong>
                            {grp.totalEst > 0 && (
                              <> · Est <strong className="font-mono text-[#0F766E] dark:text-[#2DD4BF]">{formatRs(grp.totalEst)}</strong></>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => navigator.clipboard?.writeText(poMsg).catch(() => {})}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-medium"
                          >
                            <Send className="w-3 h-3" />
                            WhatsApp Order
                          </a>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(poMsg);
                                onNotify?.(`Copied ${grp.supplierName} purchase order.`);
                              } catch {
                                onError?.('Unable to copy order text.');
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-md border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827] text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] cursor-pointer"
                            title="Copy supplier PO"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Editable Low-Stock Reorder Table */}
            {(reorderFilter === 'all' || reorderFilter === 'low_stock') && (
              <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-[#D97706] dark:text-[#FBBF24]">
                    Low-Stock Reorder Selection ({selectedLowStock.length} / {stats.lowStock.length})
                  </h4>
                  {stats.lowStock.length > 0 && (
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setReorderExcluded({})}
                        className="text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <span className="text-[#CBD5E1]">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          const allExcl: Record<string, boolean> = {};
                          stats.lowStock.forEach((m) => { allExcl[m.id] = true; });
                          setReorderExcluded(allExcl);
                        }}
                        className="text-[#64748B] hover:underline cursor-pointer"
                      >
                        Deselect All
                      </button>
                    </div>
                  )}
                </div>
                {stats.lowStock.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    All medicines are above minimum stock levels.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-[#64748B] dark:text-[#94A3B8]">
                          <th className="py-2 px-3 w-8">Include</th>
                          <th className="py-2 px-3 font-medium">Medicine</th>
                          <th className="py-2 px-3 font-medium text-right">Stock / Min</th>
                          <th className="py-2 px-3 font-medium">Preferred Supplier</th>
                          <th className="py-2 px-3 font-medium text-right">Order Qty</th>
                          <th className="py-2 px-4 font-medium text-right">Est Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                        {stats.lowStock.map((m) => {
                          const checked = !reorderExcluded[m.id];
                          const qty = getOrderQty(m);
                          const unitCost = m.purchasePrice || m.adjustedRate || 0;
                          return (
                            <tr key={m.id} className={checked ? '' : 'opacity-50'}>
                              <td className="py-2 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setReorderExcluded((prev) => ({ ...prev, [m.id]: !e.target.checked }))
                                  }
                                  className="rounded border-[#CBD5E1] cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{formatMedicineName(m)}</div>
                                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                  Batch {m.batchNo} · Exp {m.expiryDate}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                <span className="font-bold text-[#DC2626] dark:text-[#F87171]">{m.stockQty}</span>
                                <span className="text-[#94A3B8]"> / {m.minStock}</span>
                              </td>
                              <td className="py-2 px-3 text-[#475569] dark:text-[#CBD5E1]">
                                {m.preferredSupplierName || 'Any supplier'}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={qty}
                                  onChange={(e) =>
                                    setReorderQtyMap((prev) => ({
                                      ...prev,
                                      [m.id]: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                                    }))
                                  }
                                  className="w-20 px-2 py-1 text-right font-mono rounded border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A] text-[#0F172A] dark:text-[#F1F5F9]"
                                />
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                                {unitCost > 0 ? formatRs(qty * unitCost) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Expiry Sections */}
            {(reorderFilter === 'all' || reorderFilter === 'expiring' || reorderFilter === 'expired') && (
              <div className="grid lg:grid-cols-2 gap-4">
                {(reorderFilter === 'all' || reorderFilter === 'expired') && (
                  <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
                    <h3 className="text-sm font-semibold mb-3 text-[#B91C1C] dark:text-[#F87171]">
                      Already Expired ({stats.expired.length})
                    </h3>
                    {stats.expired.length === 0 ? (
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">No expired batches on shelf.</p>
                    ) : (
                      <ul className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                        {stats.expired.map((m) => (
                          <li key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div>
                              <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{formatMedicineName(m)}</div>
                              <div className="text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                                Batch {m.batchNo} · Expired {m.expiryDate} · Qty {m.stockQty} (POS Blocked)
                              </div>
                            </div>
                            {canEdit && m.stockQty > 0 && (
                              <button
                                onClick={() => onAdjustStock(m, 0, 'Expiry Disposal', `Expired batch ${m.batchNo} disposed`)}
                                className="px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] dark:text-[#F87171] border border-red-200 dark:border-[#DC2626]/45 hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                Dispose Expired Batch
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {(reorderFilter === 'all' || reorderFilter === 'expiring') && (
                  <>
                    <AlertGroup
                      title={`Expiring Within 30 Days (${stats.exp30.length})`}
                      items={stats.exp30.map((m) => ({
                        name: formatMedicineName(m),
                        meta: `Batch ${m.batchNo} · ${daysToExpiry(m.expiryDate)} days left · Qty ${m.stockQty}`,
                      }))}
                      tone="warning"
                    />
                    <AlertGroup
                      title={`Expiring Within 31–90 Days (${stats.exp60.length + stats.exp90.length})`}
                      items={[...stats.exp60, ...stats.exp90].map((m) => ({
                        name: formatMedicineName(m),
                        meta: `Batch ${m.batchNo} · ${daysToExpiry(m.expiryDate)} days left · Qty ${m.stockQty}`,
                      }))}
                      tone="info"
                    />
                  </>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {tab === 'sales' && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={salesQuery}
                  onChange={(e) => setSalesQuery(e.target.value)}
                  placeholder="Search sales by patient name, phone, ID, staff, or invoice..."
                  className={`${inputCls} pl-9`}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] overflow-hidden bg-[#F8FAFC] dark:bg-[#0F172A] text-xs">
                  {([
                    ['all', 'All Dates'],
                    ['day', 'Specific Day'],
                    ['range', 'Date Range'],
                    ['month', 'Specific Month'],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSalesPeriodMode(mode)}
                      className={`px-3 py-1.5 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        salesPeriodMode === mode
                          ? 'bg-[#059669] text-white'
                          : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-white dark:hover:bg-[#111827]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {salesPeriodMode === 'day' && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={salesDay}
                      onChange={(e) => setSalesDay(e.target.value)}
                      className={`${inputCls} py-1.5 text-xs w-auto`}
                    />
                    <button
                      type="button"
                      onClick={() => setSalesDay(todayStr())}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] hover:bg-[#ECFDF5] dark:hover:bg-[#059669]/25 text-[#0F766E] dark:text-[#2DD4BF] cursor-pointer"
                    >
                      Today
                    </button>
                  </div>
                )}

                {salesPeriodMode === 'range' && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <input
                      type="date"
                      value={salesFrom}
                      onChange={(e) => setSalesFrom(e.target.value)}
                      className={`${inputCls} py-1.5 text-xs w-auto`}
                      title="From date"
                    />
                    <span className="text-[#64748B] dark:text-[#94A3B8]">to</span>
                    <input
                      type="date"
                      value={salesTo}
                      onChange={(e) => setSalesTo(e.target.value)}
                      className={`${inputCls} py-1.5 text-xs w-auto`}
                      title="To date"
                    />
                  </div>
                )}

                {salesPeriodMode === 'month' && (
                  <input
                    type="month"
                    value={salesMonth}
                    onChange={(e) => setSalesMonth(e.target.value)}
                    className={`${inputCls} py-1.5 text-xs w-auto`}
                  />
                )}

                <button
                  type="button"
                  disabled={filteredSales.length === 0}
                  onClick={() => printPharmacySalesHistoryPdf(filteredSales, salesPeriodLabel, canSeeFinance)}
                  className={`${btnSecondaryCls} py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed`}
                  title="Print sales history for selected period"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Report
                </button>
                <button
                  type="button"
                  disabled={filteredSales.length === 0}
                  onClick={() => downloadPharmacySalesHistoryPdf(filteredSales, salesPeriodLabel, canSeeFinance)}
                  className={`${btnPrimaryCls} py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed`}
                  title="Download PDF report for selected period"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9] dark:border-[#1E293B] text-xs text-[#475569] dark:text-[#CBD5E1]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{salesPeriodLabel}</span>
                <span className="text-[#CBD5E1] dark:text-[#475569]">|</span>
                <span>
                  Bills: <strong className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">{filteredSales.length}</strong>
                  {filteredSalesSummary.returned > 0 ? ` (${filteredSalesSummary.returned} returned)` : ''}
                </span>
              </div>
              {canSeeFinance && (
                <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                  <span className="text-[#0F766E] dark:text-[#2DD4BF] font-semibold">
                    Total: {formatCurrency(filteredSalesSummary.total)}
                  </span>
                  <span>Cash: {formatCurrency(filteredSalesSummary.cash)}</span>
                  <span>PhonePe/UPI: {formatCurrency(filteredSalesSummary.upi)}</span>
                  {filteredSalesSummary.due > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomerDuesModalOpen(true)}
                      className="text-[#B91C1C] dark:text-[#F87171] underline hover:opacity-80 cursor-pointer"
                    >
                      Due: {formatCurrency(filteredSalesSummary.due)} (Collect)
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2.5 px-5 font-medium">Invoice</th>
                    <th className="py-2.5 px-4 font-medium">Patient / Customer</th>
                    <th className="py-2.5 px-4 font-medium">Date</th>
                    <th className="py-2.5 px-4 font-medium">Mode</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSales.length === 0 ? (
                    <tr><td colSpan={7} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">{sales.length === 0 ? 'No pharmacy sales yet.' : `No sales matching "${salesPeriodLabel}"${salesQuery ? ` and "${salesQuery}"` : ''}.`}</td></tr>
                  ) : (
                    filteredSales.map((s) => (
                    <tr key={s.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                      <td className="py-3 px-5 font-mono text-xs tabular-nums">{s.invoiceNo}</td>
                      <td className="py-3 px-4 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{s.patientName}</td>
                      <td className="py-3 px-4 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums">
                        <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{s.saleDate}</div>
                        <div className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] font-mono">{s.saleTime || formatWaTimestamp(new Date(s.saleTimeMs || Date.now()))}</div>
                        {s.billingStaff && <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] font-sans">Staff: {s.billingStaff}</div>}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{s.paymentMode}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">{canSeeFinance ? formatCurrency(s.totalAmount) : '-'}</td>
                      <td className="py-3 px-4">
                        <StatusText status={s.status === 'Returned' ? 'Returned' : s.paymentStatus} />
                        {s.returnReason && (
                          <div className="text-[10px] text-[#B45309] dark:text-[#FBBF24] mt-0.5 max-w-[200px] truncate" title={s.returnReason}>
                            {s.returnReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex gap-1">
                          <button onClick={() => printPharmacySalePdf(s)} className={btnGhostCls} title="Print Invoice">
                            <Printer className="w-3.5 h-3.5" /> Print
                          </button>
                          <button onClick={() => downloadPharmacyThermalPdf(s)} className={btnGhostCls} title="80mm Thermal Receipt">
                            <Printer className="w-3.5 h-3.5" /> 80mm
                          </button>
                          <button onClick={() => downloadPharmacySalePdf(s)} className={btnGhostCls}><Download className="w-3.5 h-3.5" /> PDF</button>
                          {canEdit && s.status === 'Completed' && (
                            <button onClick={() => openReturnModal(s)} className={btnGhostCls}>
                              <RotateCcw className="w-3.5 h-3.5" /> Return
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-4">
          {canEdit && medicines.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const med = medicines.find((m) => m.id === (auditMedId || medicines[0]?.id));
                if (!med || auditNewQty === '') return;
                await onAdjustStock(med, Math.max(0, Number(auditNewQty)), auditAction, auditReason || auditAction);
                setAuditNewQty('');
                setAuditReason('');
              }}
              className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                <ClipboardCheck className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" /> Physical Stock Audit & Adjustment
              </div>
              <div className="grid sm:grid-cols-4 gap-3">
                <MedicineSearchPicker
                  medicines={medicines}
                  value={auditMedId || medicines[0]?.id || ''}
                  placeholder="Search medicine by brand, name, batch, or box..."
                  clearLabel="Change"
                  onChange={setAuditMedId}
                />
                <select value={auditAction} onChange={(e) => setAuditAction(e.target.value as StockLog['actionType'])} className={inputCls}>
                  <option>Physical Audit</option>
                  <option>Adjustment</option>
                  <option>Damage</option>
                  <option>Expiry Disposal</option>
                </select>
                <input type="number" min={0} required placeholder="New physical qty" value={auditNewQty} onChange={(e) => setAuditNewQty(e.target.value)} className={inputCls} />
                <input placeholder="Reason / remarks" value={auditReason} onChange={(e) => setAuditReason(e.target.value)} className={inputCls} />
              </div>
              <div className="flex justify-end">
                <button type="submit" className={btnPrimaryCls}>Record Stock Adjustment</button>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2.5 px-5 font-medium">Date</th>
                    <th className="py-2.5 px-4 font-medium">Medicine / Batch</th>
                    <th className="py-2.5 px-4 font-medium">Action</th>
                    <th className="py-2.5 px-4 font-medium text-right">Prev → New (Delta)</th>
                    <th className="py-2.5 px-4 font-medium">Actor</th>
                    <th className="py-2.5 px-5 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {stockLogs.length === 0 ? (
                    <tr><td colSpan={6} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No stock audit entries recorded yet.</td></tr>
                  ) : (
                    stockLogs.map((l) => (
                      <tr key={l.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                        <td className="py-2.5 px-5 font-mono text-xs text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap tabular-nums">{l.dateStr}</td>
                        <td className="py-2.5 px-4 text-xs">
                          <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            {(() => {
                              const lm = medicines.find((x) => x.id === l.medicineId);
                              return lm ? formatMedicineName(lm) : l.medicineName;
                            })()}
                          </div>
                          <div className="text-[#64748B] dark:text-[#94A3B8] font-mono">{l.batchNo || '-'}</div>
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF]">{l.actionType}</td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                          {l.previousQty} → {l.newQty} ({l.changeQty >= 0 ? `+${l.changeQty}` : l.changeQty})
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{l.actorName}</td>
                        <td className="py-2.5 px-5 text-xs text-[#64748B] dark:text-[#94A3B8]">{l.reason || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'staff' && (
        <div className="max-w-xl space-y-4">
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              <Users className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" /> Pharmacy Counter Staff Names
            </div>
            {(canCreate || canEdit) && (
              <form onSubmit={handleAddCounterStaff} className="flex items-center gap-2">
                <input
                  value={newCounterStaffName}
                  onChange={(e) => setNewCounterStaffName(e.target.value)}
                  maxLength={80}
                  placeholder="Enter staff name (e.g. Hariesh)"
                  className={inputCls}
                />
                <button
                  type="submit"
                  disabled={!newCounterStaffName.trim() || savingCounterStaff}
                  className={`${btnPrimaryCls} whitespace-nowrap shrink-0`}
                >
                  <Plus className="w-4 h-4" />
                  {savingCounterStaff ? 'Saving...' : 'Add'}
                </button>
              </form>
            )}

            <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
              {counterStaffNames.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                  No staff names added yet. Add staff names above to select them under Current Bill.
                </div>
              ) : (
                counterStaffNames.map((name, idx) => (
                  <div key={name} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-mono text-[#94A3B8] w-5">{idx + 1}.</span>
                      <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{name}</span>
                    </div>
                    {(canEdit || canCreate) && (
                      <button
                        type="button"
                        disabled={savingCounterStaff}
                        onClick={() => handleDeleteCounterStaff(name)}
                        className="p-1.5 rounded-lg text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 transition-colors cursor-pointer disabled:opacity-40"
                        title={`Delete ${name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Medicine Modal */}
      <Modal
        open={medModal}
        onClose={() => {
          setMedModal(false);
          setBatchSourceMed(null);
        }}
        title={
          editingMed
            ? 'Edit Medicine Stock Entry'
            : batchSourceMed
            ? `Add New Batch — ${formatMedicineName(batchSourceMed)}`
            : 'Add Medicine to Master & Stock'
        }
        maxWidth="max-w-4xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const rateNum = Math.max(0, Number(medForm.purchasePrice) || 0);
            const discNum = Math.max(0, Number(medForm.discountPercent) || 0);
            const qtyNum = Math.max(0, Number(medForm.stockQty) || 0);
            const freeNum = Math.max(0, Number(medForm.freeQty) || 0);
            const looseNum = Math.max(0, Number(medForm.looseQty) || 0);
            const mrpNum = Math.max(0, Number(medForm.mrp) || 0);
            const sellNum = Math.max(0, Number(medForm.sellingPrice || mrpNum) || 0);
            const adjNum =
              medForm.adjustedRate !== undefined && medForm.adjustedRate !== null && !Number.isNaN(Number(medForm.adjustedRate))
                ? Math.max(0, Number(medForm.adjustedRate))
                : computeAdjRate(rateNum, discNum, qtyNum, freeNum);
            const marginNum =
              medForm.marginPercent !== undefined && medForm.marginPercent !== null && !Number.isNaN(Number(medForm.marginPercent))
                ? Number(medForm.marginPercent)
                : computeMarginPct(sellNum || mrpNum, adjNum || rateNum);

            const payload: Partial<Medicine> = {
              name: (medForm.name || '').trim().slice(0, 160),
              composition: cleanMedicineField(medForm.composition).slice(0, 240),
              genericName: (cleanMedicineField(medForm.genericName) || cleanMedicineField(medForm.composition)).slice(0, 160),
              brandName: cleanMedicineField(medForm.brandName).slice(0, 120),
              category: (medForm.category || 'Tablets').trim().slice(0, 80),
              manufacturer: (medForm.manufacturer || '').trim().slice(0, 120),
              mfgDate: (medForm.mfgDate || '').trim().slice(0, 40),
              pack: (medForm.pack || '').trim().slice(0, 40),
              hsnCode: (medForm.hsnCode || '').trim().slice(0, 30),
              barcode: (medForm.barcode || '').trim().slice(0, 60),
              boxNumber: (medForm.boxNumber || '').trim().slice(0, 30),
              rackNo: (medForm.rackNo || medForm.boxNumber || '').trim().slice(0, 30),
              batchNo: (medForm.batchNo || '').trim().slice(0, 60),
              expiryDate: (medForm.expiryDate || todayStr()).trim().slice(0, 30),
              stockQty: qtyNum,
              freeQty: freeNum,
              looseQty: looseNum,
              minStock: Math.max(0, Number(medForm.minStock) || 0),
              gstPercent: Math.max(0, Number(medForm.gstPercent) || 0),
              discountPercent: discNum,
              purchasePrice: rateNum,
              adjustedRate: adjNum,
              marginPercent: marginNum,
              mrp: mrpNum > 0 ? mrpNum : sellNum,
              sellingPrice: sellNum,
              preferredSupplierId: (medForm.preferredSupplierId || '').trim().slice(0, 128),
              preferredSupplierName: (medForm.preferredSupplierName || '').trim().slice(0, 140),
            };
            await onSaveMedicine(payload, editingMed?.id);
            setMedModal(false);
            setBatchSourceMed(null);
          }}
          className="space-y-4"
        >
          {!editingMed && medicines.length > 0 && (
            <div className="p-3 rounded-xl bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/50 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1 min-w-0">
                <label className="block text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF] mb-1">
                  Add New Batch of an Existing Medicine (Optional)
                </label>
                <MedicineSearchPicker
                  medicines={medicines}
                  value={batchSourceMed?.id || ''}
                  placeholder="Search existing medicine by brand, drug name, composition, batch, or box..."
                  emptyLabel="— Create a completely new medicine —"
                  clearLabel="Change"
                  onChange={(medId) => {
                    const src = medicines.find((x) => x.id === medId);
                    if (src) {
                      setBatchSourceMed(src);
                      setMedForm(buildNewBatchForm(src));
                    } else {
                      setBatchSourceMed(null);
                      setMedForm({
                        gstPercent: 12,
                        minStock: 30,
                        stockQty: 0,
                        freeQty: 0,
                        looseQty: 0,
                        discountPercent: 0,
                        purchasePrice: 0,
                        adjustedRate: 0,
                        marginPercent: 0,
                        mrp: 0,
                        sellingPrice: 0,
                        pack: '1x10',
                        expiryDate: todayStr(),
                      });
                    }
                  }}
                />
                {batchSourceMed && (
                  <p className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] mt-1">
                    Master details copied from <strong>{formatMedicineName(batchSourceMed)}</strong> (prev. batch{' '}
                    <span className="font-mono">{batchSourceMed.batchNo}</span>). Enter the new Batch No, Expiry Date, and Stock Qty below.
                  </p>
                )}
              </div>
              {batchSourceMed && (
                <button
                  type="button"
                  onClick={() => {
                    setBatchSourceMed(null);
                    setMedForm({
                      gstPercent: 12,
                      minStock: 30,
                      stockQty: 0,
                      freeQty: 0,
                      looseQty: 0,
                      discountPercent: 0,
                      purchasePrice: 0,
                      adjustedRate: 0,
                      marginPercent: 0,
                      mrp: 0,
                      sellingPrice: 0,
                      pack: '1x10',
                      expiryDate: todayStr(),
                    });
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] bg-white dark:bg-[#111827] border border-[#99F6E4] dark:border-[#0F766E]/50 rounded-lg hover:bg-teal-50 dark:hover:bg-[#0F766E]/20 cursor-pointer shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          )}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="Brand Name">
              <input
                maxLength={120}
                value={medForm.brandName || ''}
                onChange={(e) => setMedForm({ ...medForm, brandName: e.target.value })}
                placeholder="e.g. Glycomet GP 2 / USV"
                className={inputCls}
              />
            </Field>
            <Field label="Drug Name" required>
              <input
                required
                maxLength={160}
                value={medForm.name || ''}
                onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                placeholder="e.g. Glimepiride + Metformin"
                className={inputCls}
              />
            </Field>
            <Field label="Composition / Salt">
              <input
                maxLength={240}
                value={medForm.composition ?? medForm.genericName ?? ''}
                onChange={(e) => setMedForm({ ...medForm, composition: e.target.value, genericName: e.target.value })}
                placeholder="e.g. Glimepiride 2mg + Metformin 500mg"
                className={inputCls}
              />
            </Field>
            <Field label="Category" required>
              <input
                required
                maxLength={80}
                value={medForm.category || ''}
                onChange={(e) => setMedForm({ ...medForm, category: e.target.value })}
                placeholder="Tablets / Syrup / Injection"
                className={inputCls}
              />
            </Field>

            <Field label="MRP / Pack (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={medForm.mrp ?? 0}
                onChange={(e) => {
                  const mrpVal = Number(e.target.value);
                  const nextSell = !medForm.sellingPrice || medForm.sellingPrice === medForm.mrp ? mrpVal : medForm.sellingPrice;
                  const effRate = medForm.adjustedRate ?? computeAdjRate(medForm.purchasePrice, medForm.discountPercent, medForm.stockQty, medForm.freeQty);
                  setMedForm({
                    ...medForm,
                    mrp: mrpVal,
                    sellingPrice: nextSell,
                    marginPercent: computeMarginPct(nextSell || mrpVal, effRate),
                  });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Selling Price / Pack (₹)" required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={medForm.sellingPrice ?? 0}
                onChange={(e) => {
                  const sellVal = Number(e.target.value);
                  const effRate = medForm.adjustedRate ?? computeAdjRate(medForm.purchasePrice, medForm.discountPercent, medForm.stockQty, medForm.freeQty);
                  setMedForm({
                    ...medForm,
                    sellingPrice: sellVal,
                    marginPercent: computeMarginPct(sellVal || medForm.mrp, effRate),
                  });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Qty (Packs)" required>
              <input
                type="number"
                min={0}
                required
                value={medForm.stockQty ?? 0}
                onChange={(e) => {
                  const q = Number(e.target.value);
                  const adj = computeAdjRate(medForm.purchasePrice, medForm.discountPercent, q, medForm.freeQty);
                  setMedForm({
                    ...medForm,
                    stockQty: q,
                    adjustedRate: adj,
                    marginPercent: computeMarginPct(medForm.sellingPrice || medForm.mrp, adj),
                  });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Free (Packs)">
              <input
                type="number"
                min={0}
                value={medForm.freeQty ?? 0}
                onChange={(e) => {
                  const f = Number(e.target.value);
                  const adj = computeAdjRate(medForm.purchasePrice, medForm.discountPercent, medForm.stockQty, f);
                  setMedForm({
                    ...medForm,
                    freeQty: f,
                    adjustedRate: adj,
                    marginPercent: computeMarginPct(medForm.sellingPrice || medForm.mrp, adj),
                  });
                }}
                className={inputCls}
              />
            </Field>

            <Field label="Pack (e.g. 1x10 / Strip of 15)">
              <input
                maxLength={40}
                value={medForm.pack || ''}
                onChange={(e) => setMedForm({ ...medForm, pack: e.target.value })}
                placeholder="e.g. 1x10 / Strip of 15 / 100ml"
                className={inputCls}
              />
            </Field>
            <Field label="Supplier">
              <select
                value={medForm.preferredSupplierId || ''}
                onChange={(e) => {
                  const dist = pharmacyDistributors.find((d) => d.id === e.target.value);
                  setMedForm({
                    ...medForm,
                    preferredSupplierId: e.target.value,
                    preferredSupplierName: dist?.companyName || medForm.preferredSupplierName || '',
                  });
                }}
                className={inputCls}
              >
                <option value="">Select Supplier / Custom</option>
                {pharmacyDistributors.map((d) => (
                  <option key={d.id} value={d.id}>{d.companyName}</option>
                ))}
              </select>
            </Field>
            <Field label="Supplier Name (Custom)">
              <input
                maxLength={140}
                value={medForm.preferredSupplierName || ''}
                onChange={(e) => setMedForm({ ...medForm, preferredSupplierName: e.target.value })}
                placeholder="Or type supplier name"
                className={inputCls}
              />
            </Field>
            <Field label="Expiry Date" required>
              <input
                type="date"
                required
                value={medForm.expiryDate || ''}
                onChange={(e) => setMedForm({ ...medForm, expiryDate: e.target.value })}
                className={inputCls}
              />
            </Field>

            <Field label="Rate (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={medForm.purchasePrice ?? 0}
                onChange={(e) => {
                  const r = Number(e.target.value);
                  const adj = computeAdjRate(r, medForm.discountPercent, medForm.stockQty, medForm.freeQty);
                  setMedForm({
                    ...medForm,
                    purchasePrice: r,
                    adjustedRate: adj,
                    marginPercent: computeMarginPct(medForm.sellingPrice || medForm.mrp, adj),
                  });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Discount (%)">
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={medForm.discountPercent ?? 0}
                onChange={(e) => {
                  const disc = Number(e.target.value);
                  const adj = computeAdjRate(medForm.purchasePrice, disc, medForm.stockQty, medForm.freeQty);
                  setMedForm({
                    ...medForm,
                    discountPercent: disc,
                    adjustedRate: adj,
                    marginPercent: computeMarginPct(medForm.sellingPrice || medForm.mrp, adj),
                  });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Adj. Rate (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={medForm.adjustedRate ?? 0}
                onChange={(e) => {
                  const adj = Number(e.target.value);
                  setMedForm({
                    ...medForm,
                    adjustedRate: adj,
                    marginPercent: computeMarginPct(medForm.sellingPrice || medForm.mrp, adj),
                  });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Margin (%)">
              <input
                type="number"
                step="0.01"
                value={medForm.marginPercent ?? 0}
                onChange={(e) => setMedForm({ ...medForm, marginPercent: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>

            <Field label="GST (%)">
              <input
                type="number"
                min={0}
                max={28}
                step="0.01"
                value={medForm.gstPercent ?? 12}
                onChange={(e) => setMedForm({ ...medForm, gstPercent: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
            <Field label="Box Number">
              <input
                maxLength={30}
                value={medForm.boxNumber || ''}
                onChange={(e) => setMedForm({ ...medForm, boxNumber: e.target.value })}
                placeholder="e.g. B-12"
                className={inputCls}
              />
            </Field>
            <Field label="Batch Number" required>
              <input
                required
                maxLength={60}
                value={medForm.batchNo || ''}
                onChange={(e) => setMedForm({ ...medForm, batchNo: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="HSN Code">
              <input
                maxLength={30}
                value={medForm.hsnCode || ''}
                onChange={(e) => setMedForm({ ...medForm, hsnCode: e.target.value })}
                placeholder="e.g. 30049099"
                className={inputCls}
              />
            </Field>

            <Field label="MFG (Date / Company)">
              <input
                maxLength={40}
                value={medForm.mfgDate || ''}
                onChange={(e) => setMedForm({ ...medForm, mfgDate: e.target.value })}
                placeholder="e.g. 2025-11"
                className={inputCls}
              />
            </Field>
            <Field label="Manufacturer">
              <input
                maxLength={120}
                value={medForm.manufacturer || ''}
                onChange={(e) => setMedForm({ ...medForm, manufacturer: e.target.value })}
                placeholder="e.g. Cipla Ltd"
                className={inputCls}
              />
            </Field>
            <Field label="Loose (Units)">
              <input
                type="number"
                min={0}
                value={medForm.looseQty ?? 0}
                onChange={(e) => setMedForm({ ...medForm, looseQty: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
            <Field label="Minimum Stock Alert" required>
              <input
                type="number"
                min={0}
                required
                value={medForm.minStock ?? 0}
                onChange={(e) => setMedForm({ ...medForm, minStock: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>

            <Field label="Rack Number">
              <input
                maxLength={30}
                value={medForm.rackNo || ''}
                onChange={(e) => setMedForm({ ...medForm, rackNo: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Barcode">
              <input
                maxLength={60}
                value={medForm.barcode || ''}
                onChange={(e) => setMedForm({ ...medForm, barcode: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          {(() => {
            const ps = parsePackSize(medForm.pack, medForm.unit);
            const mrpPack = Math.max(0, Number(medForm.mrp) || 0);
            const sellPack = Math.max(0, Number(medForm.sellingPrice || mrpPack) || 0);
            const adjPack =
              medForm.adjustedRate !== undefined && medForm.adjustedRate !== null && !Number.isNaN(Number(medForm.adjustedRate))
                ? Math.max(0, Number(medForm.adjustedRate))
                : computeAdjRate(medForm.purchasePrice, medForm.discountPercent, medForm.stockQty, medForm.freeQty);
            const looseSell = computeLoosePrice(sellPack, ps);
            const looseMrp = computeLoosePrice(mrpPack || sellPack, ps);
            const looseCost = computeLoosePrice(adjPack || Number(medForm.purchasePrice || 0), ps);
            const totalUnits = Math.max(0, Number(medForm.stockQty) || 0) * ps + Math.max(0, Number(medForm.looseQty) || 0);
            return (
              <div className="rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A] px-4 py-3 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Pack Size</div>
                  <div className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                    {ps} unit{ps > 1 ? 's' : ''} / pack
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Pack Billing Price</div>
                  <div className="font-mono font-semibold text-[#047857] dark:text-[#34D399] mt-0.5">
                    {formatCurrency(sellPack)} / Pack
                    {mrpPack > 0 && mrpPack !== sellPack ? ` (MRP ${formatCurrency(mrpPack)})` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Loose Billing Price</div>
                  <div className="font-mono font-semibold text-[#4338CA] dark:text-[#A5B4FC] mt-0.5">
                    {formatCurrency(looseSell)} / Unit
                    {ps > 1 && looseMrp !== looseSell ? ` (MRP ${formatCurrency(looseMrp)})` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Stock &amp; Unit Cost</div>
                  <div className="font-mono text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                    {totalUnits} total units{looseCost > 0 ? ` · Cost ${formatCurrency(looseCost)}/u` : ''}
                  </div>
                </div>
              </div>
            );
          })()}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setMedModal(false);
                setBatchSourceMed(null);
              }}
              className={btnSecondaryCls}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimaryCls}>
              {!editingMed && batchSourceMed ? 'Save New Batch' : 'Save Medicine'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Purchase Modal */}
      <Modal open={purModal} onClose={() => setPurModal(false)} title="Record Medicine Purchase (Auto-Updates Stock)" maxWidth="max-w-lg">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const sup = distributors.find((d) => d.id === purSupplierId);
            const med = medicines.find((m) => m.id === purMedId);
            if (!sup || !med) return;
            const trimmedBatch = purBatchNo.trim();
            const batchDiffers = Boolean(
              trimmedBatch && trimmedBatch.toLowerCase() !== (med.batchNo || '').trim().toLowerCase()
            );
            const asNewBatch = Boolean(purIsNewBatch || batchDiffers);
            const effBatch = asNewBatch ? (trimmedBatch || med.batchNo) : med.batchNo;
            const effExpiry = asNewBatch ? (purExpiryDate || med.expiryDate) : med.expiryDate;
            const sub = purQty * purPrice;
            const gst = sub * ((med.gstPercent ?? 12) / 100);
            await onCreatePurchase(
              {
                poNumber: `PO-2026-${String(purchases.length + 1).padStart(3, '0')}`,
                invoiceNo: purInvoiceNo || `SUP-${Date.now().toString().slice(-4)}`,
                invoiceDate: todayStr(),
                supplierId: sup.id,
                supplierName: sup.companyName,
                items: [
                  {
                    name: formatMedicineName(med).slice(0, 160),
                    batchNo: effBatch,
                    expiryDate: effExpiry,
                    qty: purQty,
                    unitPrice: purPrice,
                    gstPercent: med.gstPercent ?? 12,
                    amount: sub,
                    medicineId: med.id,
                  },
                ],
                subtotal: sub,
                discount: 0,
                gstAmount: Number(gst.toFixed(2)),
                totalAmount: Math.round(sub + gst),
                paidAmount: 0,
                paymentStatus: 'Pending',
                status: 'Approved',
              },
              med.id,
              purQty,
              asNewBatch
                ? {
                    createNewBatch: true,
                    batchNo: effBatch,
                    expiryDate: effExpiry,
                    mfgDate: purMfgDate.trim() || undefined,
                    purchasePrice: purPrice,
                    mrp: purMrp > 0 ? purMrp : med.mrp || med.sellingPrice,
                    sellingPrice: purSellingPrice > 0 ? purSellingPrice : med.sellingPrice,
                    boxNumber: purBoxNumber.trim() || med.boxNumber || med.rackNo || '',
                    gstPercent: med.gstPercent ?? 12,
                  }
                : undefined
            );
            setPurModal(false);
          }}
          className="space-y-3.5"
        >
          <Field label="Pharmacy Distributor / Supplier" required>
            <select required value={purSupplierId} onChange={(e) => setPurSupplierId(e.target.value)} className={inputCls}>
              {pharmacyDistributors.length === 0 && <option value="">No pharmacy distributors found</option>}
              {pharmacyDistributors.map((d) => <option key={d.id} value={d.id}>{d.companyName}</option>)}
            </select>
          </Field>
          <Field label="Medicine" required>
            <MedicineSearchPicker
              medicines={medicines}
              value={purMedId}
              placeholder="Search medicine by brand, drug name, composition, batch, or box..."
              clearLabel="Change"
              onChange={(medId) => {
                setPurMedId(medId);
                const m = medicines.find((x) => x.id === medId);
                resetPurchaseBatchFields(m);
              }}
            />
          </Field>
          <Field label="Supplier Invoice No" required><input required value={purInvoiceNo} onChange={(e) => setPurInvoiceNo(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity" required><input type="number" min={1} required value={purQty} onChange={(e) => setPurQty(Number(e.target.value))} className={inputCls} /></Field>
            <Field label="Unit Price / Rate (INR)" required><input type="number" min={0} step="0.01" required value={purPrice} onChange={(e) => setPurPrice(Number(e.target.value))} className={inputCls} /></Field>
          </div>
          <div className="p-3 rounded-xl bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/50 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] cursor-pointer">
              <input
                type="checkbox"
                checked={purIsNewBatch}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setPurIsNewBatch(checked);
                  const sel = medicines.find((x) => x.id === purMedId);
                  if (checked) {
                    setPurBatchNo('');
                    setPurExpiryDate(sel?.expiryDate || todayStr());
                    setPurMfgDate('');
                    setPurMrp(sel?.mrp || sel?.sellingPrice || 0);
                    setPurSellingPrice(sel?.sellingPrice || sel?.mrp || 0);
                    setPurBoxNumber(sel?.boxNumber || sel?.rackNo || '');
                  } else {
                    setPurBatchNo(sel?.batchNo || '');
                  }
                }}
                className="rounded border-[#CBD5E1] dark:border-[#334155] text-[#0F766E] dark:text-[#2DD4BF] focus:ring-[#0F766E]"
              />
              Add as new batch (keep existing batch separate in stock)
            </label>
            {purIsNewBatch && (
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="New Batch No" required>
                  <input
                    required
                    maxLength={60}
                    value={purBatchNo}
                    onChange={(e) => setPurBatchNo(e.target.value)}
                    placeholder="e.g. BATCH-2026B"
                    className={`${inputCls} bg-white dark:bg-[#111827] font-mono text-xs`}
                  />
                </Field>
                <Field label="Expiry Date" required>
                  <input
                    type="date"
                    required
                    value={purExpiryDate}
                    onChange={(e) => setPurExpiryDate(e.target.value)}
                    className={`${inputCls} bg-white dark:bg-[#111827] font-mono text-xs`}
                  />
                </Field>
                <Field label="MRP / Pack (INR)">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={purMrp}
                    onChange={(e) => setPurMrp(Number(e.target.value))}
                    className={`${inputCls} bg-white dark:bg-[#111827] font-mono text-xs`}
                  />
                </Field>
                <Field label="Selling Price (INR)">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={purSellingPrice}
                    onChange={(e) => setPurSellingPrice(Number(e.target.value))}
                    className={`${inputCls} bg-white dark:bg-[#111827] font-mono text-xs`}
                  />
                </Field>
                <Field label="MFG Date">
                  <input
                    maxLength={40}
                    value={purMfgDate}
                    onChange={(e) => setPurMfgDate(e.target.value)}
                    placeholder="MM/YYYY"
                    className={`${inputCls} bg-white dark:bg-[#111827] font-mono text-xs`}
                  />
                </Field>
                <Field label="Box / Rack No">
                  <input
                    maxLength={30}
                    value={purBoxNumber}
                    onChange={(e) => setPurBoxNumber(e.target.value)}
                    placeholder="e.g. A-12"
                    className={`${inputCls} bg-white dark:bg-[#111827] font-mono text-xs`}
                  />
                </Field>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPurModal(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" className={btnPrimaryCls}>
              {purIsNewBatch ? 'Approve Purchase & Create New Batch' : 'Approve Purchase & Add Stock'}
            </button>
          </div>
        </form>
      </Modal>
      {/* Add / Edit Pharmacy Distributor Modal */}
      <Modal open={distModal} onClose={() => setDistModal(false)} title={editingDist ? 'Edit Pharmacy Distributor' : 'Add Pharmacy Distributor'} maxWidth="max-w-xl">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (onSaveDistributor) {
              await onSaveDistributor({ ...distForm, distributorType: distForm.distributorType || 'Pharmacy' }, editingDist?.id);
            }
            setDistModal(false);
          }}
          className="space-y-3.5"
        >
          <div className="grid sm:grid-cols-2 gap-3.5">
            <Field label="Company Name" required><input required value={distForm.companyName || ''} onChange={(e) => setDistForm({ ...distForm, companyName: e.target.value })} className={inputCls} /></Field>
            <Field label="Distributor Type" required>
              <select
                value={distForm.distributorType || 'Pharmacy'}
                onChange={(e) => setDistForm({ ...distForm, distributorType: e.target.value as 'Pharmacy' | 'Laboratory' | 'Both' })}
                className={inputCls}
              >
                <option value="Pharmacy">Pharmacy</option>
                <option value="Both">Both Pharmacy &amp; Lab</option>
              </select>
            </Field>
            <Field label="Contact Person"><input value={distForm.contactPerson || ''} onChange={(e) => setDistForm({ ...distForm, contactPerson: e.target.value })} className={inputCls} /></Field>
            <Field label="Phone" required><input required value={distForm.phone || ''} onChange={(e) => setDistForm({ ...distForm, phone: e.target.value })} className={inputCls} /></Field>
            <Field label="GSTIN"><input value={distForm.gstin || ''} onChange={(e) => setDistForm({ ...distForm, gstin: e.target.value })} className={inputCls} /></Field>
            <Field label="Drug License No"><input value={distForm.drugLicenseNo || ''} onChange={(e) => setDistForm({ ...distForm, drugLicenseNo: e.target.value })} className={inputCls} /></Field>
            <Field label="Payment Terms"><input value={distForm.paymentTerms || 'Net 30'} onChange={(e) => setDistForm({ ...distForm, paymentTerms: e.target.value })} className={inputCls} /></Field>
            <Field label="Opening Balance (INR)"><input type="number" value={distForm.openingBalance ?? 0} onChange={(e) => setDistForm({ ...distForm, openingBalance: Number(e.target.value) })} className={inputCls} /></Field>
            <Field label="Medicine Supplies / Notes" className="sm:col-span-2">
              <input value={distForm.supplyNotes || ''} onChange={(e) => setDistForm({ ...distForm, supplyNotes: e.target.value })} placeholder="e.g. Diabetes care, cardiac, insulin cold-chain..." className={inputCls} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDistModal(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" className={btnPrimaryCls}>Save Distributor</button>
          </div>
        </form>
      </Modal>

      {onAddDistributorBill && (
        <DistributorBillModal
          distributor={billDist}
          existingPurchasesCount={purchases.length}
          medicines={medicines}
          onClose={() => setBillDist(null)}
          onSubmit={onAddDistributorBill}
        />
      )}

      {onAddDistributorPayment && (
        <DistributorPaymentModal
          distributor={payDist}
          purchases={purchases}
          expenses={expenses}
          onClose={() => setPayDist(null)}
          onSubmit={onAddDistributorPayment}
        />
      )}

      {onAddDistributorService && (
        <DistributorServiceModal
          distributor={serviceDist}
          expenses={expenses}
          onClose={() => setServiceDist(null)}
          onSubmit={onAddDistributorService}
        />
      )}

      <DistributorHistoryModal
        distributor={historyState?.dist || null}
        initialTab={historyState?.tab || 'items'}
        purchases={purchases}
        expenses={expenses}
        canCreate={canCreate}
        canEdit={canEdit}
        canPay={canEdit || canCreate}
        onAddBill={onAddDistributorBill ? (d) => setBillDist(d) : undefined}
        onAddPayment={onAddDistributorPayment ? (d) => setPayDist(d) : undefined}
        onAddService={onAddDistributorService ? (d) => setServiceDist(d) : undefined}
        onClose={() => setHistoryState(null)}
      />

      {/* Quick Distributor Picker from Expenses & Change In */}
      <Modal
        open={expDistPickerOpen}
        onClose={() => setExpDistPickerOpen(false)}
        title="Pay Pharmacy Distributor"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <Field label="Select Distributor">
            <select
              value={expDistPickId || pharmacyDistributors[0]?.id || ''}
              onChange={(e) => setExpDistPickId(e.target.value)}
              className={inputCls}
            >
              {pharmacyDistributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.companyName} (Due: ₹{(d.currentBalance || 0).toLocaleString('en-IN')})
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setExpDistPickerOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const chosen = pharmacyDistributors.find((d) => d.id === (expDistPickId || pharmacyDistributors[0]?.id));
                setExpDistPickerOpen(false);
                if (chosen) setPayDist(chosen);
              }}
              className={btnPrimaryCls}
            >
              Continue to Payment
            </button>
          </div>
        </div>
      </Modal>

      {/* All-Time Customer Dues Modal */}
      <Modal
        open={customerDuesModalOpen}
        onClose={() => {
          if (!savingDuePay) {
            setCustomerDuesModalOpen(false);
            setCollectingDueTarget(null);
          }
        }}
        title="Pharmacy Customer Dues (All Time)"
        subtitle={`Total Outstanding: ${formatCurrency(stats.totalCustomerDues)} across ${allTimeCustomerDuesList.length} pending bill(s)`}
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={customerDueSearch}
                onChange={(e) => setCustomerDueSearch(e.target.value)}
                placeholder="Search customer name, invoice no, date..."
                className={`${inputCls} pl-8 py-1.5 text-xs`}
              />
            </div>
            <span className="text-xs font-mono font-semibold text-[#B91C1C] dark:text-[#F87171]">
              Filtered Due: {formatCurrency(filteredCustomerDuesList.reduce((s, r) => s + r.due, 0))}
            </span>
          </div>

          {collectingDueTarget && (() => {
            const resolvedDue = resolveDueCollection(collectingDueTarget.due, duePayState);
            return (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (resolvedDue.collected <= 0 || resolvedDue.isOver) {
                    onError?.('Please enter a valid payment amount within the pending balance.');
                    return;
                  }
                  const amt = Number(Math.min(collectingDueTarget.due, resolvedDue.collected).toFixed(2));
                  setSavingDuePay(true);
                  try {
                    if (collectingDueTarget.kind === 'invoice' && onRecordInvoicePayment) {
                      await onRecordInvoicePayment(collectingDueTarget.invoice, amt, resolvedDue.modeLabel, resolvedDue.splitEntries);
                    } else if (collectingDueTarget.kind === 'sale' && onCollectSaleDue) {
                      await onCollectSaleDue(collectingDueTarget.sale, amt, resolvedDue.modeLabel, resolvedDue.splitEntries);
                    }
                    setCollectingDueTarget(null);
                    setDuePayState(createInitialDueCollectionState(0));
                  } catch (err) {
                    onError?.(err instanceof Error ? err.message : 'Unable to record due payment.');
                  } finally {
                    setSavingDuePay(false);
                  }
                }}
                className="p-4 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-[#047857] dark:text-[#34D399]">Collecting Due for: </span>
                    <strong className="text-[#0F172A] dark:text-[#F1F5F9]">{collectingDueTarget.patientName}</strong>
                    <span className="font-mono text-[#64748B] dark:text-[#94A3B8]"> · {collectingDueTarget.refNo}</span>
                  </div>
                  <span className="font-mono font-bold text-[#DC2626] dark:text-[#F87171]">
                    Pending: {formatCurrency(collectingDueTarget.due)}
                  </span>
                </div>
                <DueCollectionFields
                  totalDue={collectingDueTarget.due}
                  state={duePayState}
                  onChange={setDuePayState}
                  compact
                />
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingDuePay}
                    onClick={() => setCollectingDueTarget(null)}
                    className={btnSecondaryCls}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingDuePay || resolvedDue.collected <= 0 || resolvedDue.isOver}
                    className={btnPrimaryCls}
                  >
                    {savingDuePay ? 'Saving...' : 'Collect Due'}
                  </button>
                </div>
              </form>
            );
          })()}

          <div className="max-h-96 overflow-y-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Ref / Bill No</th>
                  <th className="py-2.5 px-3 font-medium">Customer / Patient</th>
                  <th className="py-2.5 px-3 font-medium text-right">Total</th>
                  <th className="py-2.5 px-3 font-medium text-right">Paid</th>
                  <th className="py-2.5 px-3 font-medium text-right">Due</th>
                  <th className="py-2.5 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomerDuesList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#64748B] dark:text-[#94A3B8]">
                      No pending pharmacy customer dues found.
                    </td>
                  </tr>
                ) : (
                  filteredCustomerDuesList.map((item) => (
                    <tr key={item.key} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                      <td className="py-2 px-3 font-mono whitespace-nowrap">{item.date}</td>
                      <td className="py-2 px-3 font-mono">
                        <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{item.refNo}</div>
                        <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">{item.sourceLabel}</div>
                      </td>
                      <td className="py-2 px-3 font-medium text-[#0F172A] dark:text-[#F1F5F9]">{item.patientName}</td>
                      <td className="py-2 px-3 font-mono text-right">{formatCurrency(item.total)}</td>
                      <td className="py-2 px-3 font-mono text-right text-[#059669] dark:text-[#34D399]">{formatCurrency(item.paid)}</td>
                      <td className="py-2 px-3 font-mono text-right font-bold text-[#DC2626] dark:text-[#F87171]">{formatCurrency(item.due)}</td>
                      <td className="py-2 px-3 text-right">
                        {(item.kind === 'invoice' ? onRecordInvoicePayment : onCollectSaleDue) && (canCreate || canEdit) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCollectingDueTarget(item);
                              setDuePayState(createInitialDueCollectionState(item.due, 'Cash'));
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Collect
                          </button>
                        ) : (
                          <span className="text-[#94A3B8]">Pending</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      {/* Bulk Import Medicines Modal */}
      <Modal
        open={bulkImportModal}
        onClose={() => !importingStock && setBulkImportModal(false)}
        title="Bulk Import Medicine Master & Stock (Excel / CSV)"
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B]">
            <div className="text-xs text-[#475569] dark:text-[#CBD5E1] space-y-0.5">
              <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Upload spreadsheet (.xlsx, .xls, or .csv)</div>
              <div>Matching Drug Name + Batch records already in inventory are automatically skipped.</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const headers = [
                    'id',
                    'name',
                    'composition',
                    'description',
                    'mrp',
                    'stock',
                    'pack',
                    'supplier',
                    'expiry_date',
                    'rate',
                    'box_number',
                    'gst',
                    'margin',
                    'discount',
                    'brand_name',
                    'batch',
                    'hsn_code',
                    'mfg',
                    'last_updated',
                    'created_at',
                  ];
                  const sample = [
                    {
                      id: 'MED-101',
                      name: 'Sample Tablet 500mg',
                      composition: 'Generic Salt 500mg',
                      description: 'General',
                      mrp: 60,
                      stock: 100,
                      pack: '1x10',
                      supplier: 'Apex Pharma Distributors',
                      expiry_date: '2027-12-31',
                      rate: 30,
                      box_number: 'B-1',
                      gst: 12,
                      margin: 25,
                      discount: 0,
                      brand_name: 'Sample Brand',
                      batch: 'B2026-01',
                      hsn_code: '30049099',
                      mfg: '2026-01',
                      last_updated: todayStr(),
                      created_at: todayStr(),
                    },
                  ];
                  const ws = XLSX.utils.json_to_sheet(sample, { header: headers });
                  const wb = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(wb, ws, 'MedicineTemplate');
                  XLSX.writeFile(wb, 'Medicine_Master_Template.xlsx');
                }}
                className={btnSecondaryCls}
              >
                <Download className="w-4 h-4" /> Template
              </button>
              <label className={btnPrimaryCls}>
                <Upload className="w-4 h-4" /> Choose File
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={async (e) => {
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
                      setImportRows(rows);
                      const existingKeys = new Set(
                        medicines.map((m) => `${m.name.trim().toLowerCase()}::${m.batchNo.trim().toLowerCase()}`)
                      );
                      const dups = rows.filter((r) => {
                        const rawName = String(
                          r.name ?? r['Drug Name'] ?? r['Drug Name / Composition'] ?? r['Medicine Name'] ?? r.Medicine ?? ''
                        ).trim().toLowerCase();
                        const rawBatch = String(
                          r.batch ?? r.batchNo ?? r.Batch ?? r['Batch No'] ?? r['Batch Number'] ?? 'B-IMP'
                        ).trim().toLowerCase();
                        return rawName && existingKeys.has(`${rawName}::${rawBatch}`);
                      }).length;
                      setImportDuplicates(dups);
                    } catch (err) {
                      setImportRows([]);
                      setImportError(err instanceof Error ? err.message : 'Unable to read spreadsheet file.');
                    }
                  }}
                />
              </label>
            </div>
          </div>

          {importError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/45 text-xs text-red-700 dark:text-[#FCA5A5] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {importError}
            </div>
          )}

          {importRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {importFileName} · {importRows.length} row(s) detected
                </span>
                {importDuplicates > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[#B45309] dark:text-[#FBBF24]">
                    <AlertTriangle className="w-3.5 h-3.5" /> {importDuplicates} existing Drug + Batch match(es) will be skipped
                  </span>
                )}
              </div>
              <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg max-h-60">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                      {Object.keys(importRows[0]).map((k) => (
                        <th key={k} className="py-2 px-3 font-medium whitespace-nowrap">{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 6).map((r, i) => (
                      <tr key={i} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                        {Object.keys(importRows[0]).map((k) => {
                          const v = r[k];
                          const display = v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '');
                          return <td key={k} className="py-2 px-3 text-[#334155] dark:text-[#CBD5E1] whitespace-nowrap">{display}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <button
              type="button"
              disabled={importingStock}
              onClick={() => setBulkImportModal(false)}
              className={btnSecondaryCls}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importingStock || importRows.length === 0 || !onImportMedicines}
              onClick={async () => {
                if (!onImportMedicines || importRows.length === 0) return;
                setImportingStock(true);
                setImportError(null);
                try {
                  await onImportMedicines(importRows);
                  setBulkImportModal(false);
                  setImportRows([]);
                  setImportFileName('');
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Bulk import failed.';
                  setImportError(msg);
                  onError?.(msg);
                } finally {
                  setImportingStock(false);
                }
              }}
              className={btnPrimaryCls}
            >
              <Upload className="w-4 h-4" />
              {importingStock ? 'Importing...' : `Import ${importRows.length} Medicine(s)`}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteMedTarget)}
        onClose={() => {
          if (!deletingMed) setDeleteMedTarget(null);
        }}
        title="Delete Medicine Batch"
        maxWidth="max-w-md"
      >
        {deleteMedTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#334155] dark:text-[#CBD5E1]">
              Are you sure you want to delete{' '}
              <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{formatMedicineName(deleteMedTarget)}</span>{' '}
              (Batch <span className="font-mono">{deleteMedTarget.batchNo}</span>) from inventory? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingMed}
                onClick={() => setDeleteMedTarget(null)}
                className={btnSecondaryCls}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingMed}
                onClick={async () => {
                  if (!onDeleteMedicine) return;
                  setDeletingMed(true);
                  try {
                    await onDeleteMedicine(deleteMedTarget.id);
                    onNotify?.(`Deleted ${formatMedicineName(deleteMedTarget)} from inventory.`);
                    setDeleteMedTarget(null);
                  } catch (err) {
                    onError?.(err instanceof Error ? err.message : 'Failed to delete medicine.');
                  } finally {
                    setDeletingMed(false);
                  }
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {deletingMed ? 'Deleting...' : 'Delete Medicine'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(returnSaleTarget)}
        onClose={() => {
          if (!processingReturn) setReturnSaleTarget(null);
        }}
        title={returnSaleTarget ? `Return Sale · ${returnSaleTarget.invoiceNo}` : 'Return Sale'}
        maxWidth="max-w-2xl"
      >
        {returnSaleTarget && (() => {
          const items = returnSaleTarget.items || [];
          const origSubtotal = items.reduce((sum, it) => sum + (Number(it.amount) || 0), 0);
          const origDiscount = Number(returnSaleTarget.discount) || 0;
          const totalSoldUnits = items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
          const totalReturnUnits = items.reduce(
            (sum, it, idx) => sum + Math.min(Number(it.qty) || 0, Math.max(0, Number(returnQtyMap[idx]) || 0)),
            0
          );
          const isFullReturn = totalSoldUnits > 0 && totalReturnUnits >= totalSoldUnits;
          const remainingItems: LineItem[] = [];
          const returnedSummaryParts: string[] = [];
          items.forEach((it, idx) => {
            const ret = Math.min(Number(it.qty) || 0, Math.max(0, Number(returnQtyMap[idx]) || 0));
            const rem = (Number(it.qty) || 0) - ret;
            if (ret > 0) {
              returnedSummaryParts.push(`${ret}${it.saleUnit ? ` ${it.saleUnit}` : 'x'} ${it.name}${it.batchNo ? ` (${it.batchNo})` : ''}`);
            }
            if (rem > 0) {
              remainingItems.push({
                ...it,
                qty: rem,
                amount: Number((rem * it.unitPrice).toFixed(2)),
              });
            }
          });
          const newSubtotal = Number(remainingItems.reduce((sum, it) => sum + it.amount, 0).toFixed(2));
          const newDiscount = origSubtotal > 0 ? Number(((origDiscount * newSubtotal) / origSubtotal).toFixed(2)) : 0;
          const newNet = Math.max(0, newSubtotal - newDiscount);
          const newGst = Number(
            remainingItems
              .reduce((sum, it) => {
                const lineNet = newSubtotal > 0 ? (it.amount / newSubtotal) * newNet : 0;
                const r = Math.max(0, it.gstPercent ?? 12);
                return sum + (r > 0 ? lineNet - lineNet / (1 + r / 100) : 0);
              }, 0)
              .toFixed(2)
          );
          const newTotal = isFullReturn ? 0 : Math.round(newNet);
          const refundAmount = isFullReturn
            ? returnSaleTarget.totalAmount
            : Math.max(0, returnSaleTarget.totalAmount - newTotal);

          const handleConfirmReturn = async () => {
            if (totalReturnUnits <= 0 || processingReturn) return;
            setProcessingReturn(true);
            try {
              const reasonText = (returnReason || 'Customer return').trim();
              const byMedId = new Map<string, { packs: number; loose: number; labels: string[] }>();
              items.forEach((it, idx) => {
                const ret = Math.min(Number(it.qty) || 0, Math.max(0, Number(returnQtyMap[idx]) || 0));
                if (ret <= 0 || !it.medicineId) return;
                const cur = byMedId.get(it.medicineId) || { packs: 0, loose: 0, labels: [] };
                if (it.saleUnit === 'Loose') {
                  cur.loose += ret;
                  cur.labels.push(`${ret} Loose`);
                } else {
                  cur.packs += ret;
                  cur.labels.push(`${ret} Pack`);
                }
                byMedId.set(it.medicineId, cur);
              });

              const stockRestores: SaleReturnPayload['stockRestores'] = [];
              byMedId.forEach((agg, medId) => {
                const med = medicines.find((m) => m.id === medId);
                if (!med) return;
                const ps = parsePackUnits(med);
                if (agg.loose > 0 && ps > 1) {
                  const totalUnits = med.stockQty * ps + (med.looseQty ?? 0) + agg.packs * ps + agg.loose;
                  stockRestores.push({
                    medicineId: med.id,
                    name: formatMedicineName(med),
                    batchNo: med.batchNo,
                    prevQty: med.stockQty,
                    newQty: Math.floor(totalUnits / ps),
                    newLooseQty: totalUnits % ps,
                    returnUnitsLabel: agg.labels.join(' + '),
                  });
                } else {
                  stockRestores.push({
                    medicineId: med.id,
                    name: formatMedicineName(med),
                    batchNo: med.batchNo,
                    prevQty: med.stockQty,
                    newQty: med.stockQty + agg.packs,
                    ...(agg.loose > 0 ? { newLooseQty: (med.looseQty ?? 0) + agg.loose } : {}),
                    returnUnitsLabel: agg.labels.join(' + '),
                  });
                }
              });

              let updatedSalePatch: Partial<PharmacySale>;
              if (isFullReturn) {
                updatedSalePatch = {
                  status: 'Returned',
                  paymentStatus: 'Refunded',
                  returnReason: reasonText.slice(0, 400),
                };
              } else {
                const note = `Partial return (${todayStr()}): ${returnedSummaryParts.join(', ')} · Refund ${formatCurrency(refundAmount)} · ${reasonText}`;
                const combinedReason = returnSaleTarget.returnReason
                  ? `${returnSaleTarget.returnReason} | ${note}`
                  : note;
                const prevPaid = returnSaleTarget.paidAmount ?? returnSaleTarget.totalAmount;
                const newPaid = Math.min(newTotal, prevPaid);
                const newPayStatus: PharmacySale['paymentStatus'] =
                  newPaid >= newTotal ? 'Paid' : newPaid > 0 ? 'Partial' : 'Pending';

                let adjustedSplits: SplitPayment[] | undefined;
                if (returnSaleTarget.splitPayments && returnSaleTarget.splitPayments.length > 0) {
                  let toCut = refundAmount;
                  const cloned = returnSaleTarget.splitPayments.map((sp) => ({ ...sp }));
                  // Reduce Credit (due) entries first, then paid modes from the end
                  for (let i = 0; i < cloned.length && toCut > 0; i++) {
                    if (cloned[i].mode === 'Credit' && cloned[i].amount > 0) {
                      const cut = Math.min(cloned[i].amount, toCut);
                      cloned[i].amount = Number((cloned[i].amount - cut).toFixed(2));
                      toCut = Number((toCut - cut).toFixed(2));
                    }
                  }
                  for (let i = cloned.length - 1; i >= 0 && toCut > 0; i--) {
                    if (cloned[i].amount > 0) {
                      const cut = Math.min(cloned[i].amount, toCut);
                      cloned[i].amount = Number((cloned[i].amount - cut).toFixed(2));
                      toCut = Number((toCut - cut).toFixed(2));
                    }
                  }
                  adjustedSplits = cloned.filter((sp) => sp.amount > 0);
                }

                updatedSalePatch = {
                  items: remainingItems,
                  subtotal: newSubtotal,
                  discount: newDiscount,
                  gstAmount: newGst,
                  totalAmount: newTotal,
                  paidAmount: newPaid,
                  paymentStatus: newPayStatus,
                  ...(adjustedSplits ? { splitPayments: adjustedSplits } : {}),
                  returnReason: combinedReason.slice(0, 400),
                  status: 'Completed',
                };
              }

              await onReturnSale(returnSaleTarget, {
                isFullReturn,
                reason: reasonText,
                refundAmount,
                updatedSalePatch,
                stockRestores,
              });
              setReturnSaleTarget(null);
            } catch (err) {
              onError?.(err instanceof Error ? err.message : 'Failed to process return.');
            } finally {
              setProcessingReturn(false);
            }
          };

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg px-3.5 py-2.5">
                <div>
                  <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{returnSaleTarget.patientName}</span>
                  <span className="ml-2 font-mono">{returnSaleTarget.saleDate}</span>
                  <span className="ml-2">· Bill Total {formatCurrency(returnSaleTarget.totalAmount)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const all: Record<number, number> = {};
                      items.forEach((it, idx) => {
                        all[idx] = Number(it.qty) || 0;
                      });
                      setReturnQtyMap(all);
                    }}
                    className="text-[#0F766E] dark:text-[#2DD4BF] font-medium hover:underline cursor-pointer"
                  >
                    Full Return (All)
                  </button>
                  <span className="text-[#CBD5E1] dark:text-[#475569]">|</span>
                  <button
                    type="button"
                    onClick={() => {
                      const none: Record<number, number> = {};
                      items.forEach((_, idx) => {
                        none[idx] = 0;
                      });
                      setReturnQtyMap(none);
                    }}
                    className="text-[#64748B] dark:text-[#94A3B8] font-medium hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                        <th className="py-2 px-3 font-medium">Medicine / Batch</th>
                        <th className="py-2 px-3 font-medium text-right">Sold</th>
                        <th className="py-2 px-3 font-medium text-right">Rate</th>
                        <th className="py-2 px-3 font-medium text-center">Return Qty</th>
                        <th className="py-2 px-3 font-medium text-right">Line Refund</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                      {items.map((it, idx) => {
                        const maxQty = Number(it.qty) || 0;
                        const retQty = Math.min(maxQty, Math.max(0, Number(returnQtyMap[idx]) || 0));
                        const lineRefund = Number((retQty * it.unitPrice).toFixed(2));
                        return (
                          <tr key={`${it.medicineId || it.name}-${idx}`}>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{it.name}</div>
                              <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] font-mono">
                                Batch {it.batchNo || '—'} · Exp {it.expiryDate || '—'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                              {maxQty} {it.saleUnit || 'Pack'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                              {formatCurrency(it.unitPrice)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="number"
                                min={0}
                                max={maxQty}
                                step={1}
                                value={retQty}
                                onChange={(e) => {
                                  const raw = Math.floor(Number(e.target.value) || 0);
                                  const clamped = Math.min(maxQty, Math.max(0, raw));
                                  setReturnQtyMap((prev) => ({ ...prev, [idx]: clamped }));
                                }}
                                className="w-16 px-2 py-1 border border-[#CBD5E1] dark:border-[#334155] rounded text-center font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9]"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#B91C1C] dark:text-[#F87171]">
                              {lineRefund > 0 ? formatCurrency(lineRefund) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <Field label="Return Reason">
                <input
                  value={returnReason}
                  maxLength={250}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Customer return, dosage change, damaged pack..."
                  className={inputCls}
                />
              </Field>

              <div className="grid sm:grid-cols-3 gap-3 bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FDE68A] dark:border-[#D97706]/50 rounded-lg p-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#92400E] dark:text-[#FDE68A] font-semibold">Return Type</div>
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                    {totalReturnUnits === 0
                      ? 'Select items to return'
                      : isFullReturn
                        ? 'Full Return (All Items)'
                        : `Partial Return (${totalReturnUnits} of ${totalSoldUnits})`}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#92400E] dark:text-[#FDE68A] font-semibold">Refund Amount</div>
                  <div className="font-mono font-semibold text-[#B91C1C] dark:text-[#F87171] mt-0.5">
                    {formatCurrency(refundAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#92400E] dark:text-[#FDE68A] font-semibold">Remaining Bill Total</div>
                  <div className="font-mono font-semibold text-[#047857] dark:text-[#34D399] mt-0.5">
                    {formatCurrency(newTotal)}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={processingReturn}
                  onClick={() => setReturnSaleTarget(null)}
                  className={btnSecondaryCls}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={totalReturnUnits <= 0 || processingReturn}
                  onClick={handleConfirmReturn}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {processingReturn
                    ? 'Processing...'
                    : isFullReturn
                      ? `Confirm Full Return (${formatCurrency(refundAmount)})`
                      : `Confirm Partial Return (${formatCurrency(refundAmount)})`}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={Boolean(medActionTarget)}
        onClose={() => setMedActionTarget(null)}
        title={medActionTarget ? medActionTarget.brandName || medActionTarget.name : 'Medicine Actions'}
        subtitle={
          medActionTarget
            ? [
                medActionTarget.brandName ? medActionTarget.name : '',
                medActionTarget.composition || medActionTarget.genericName || medActionTarget.category,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        maxWidth="max-w-sm"
      >
        {medActionTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-3 text-xs">
              <div>
                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">Batch</div>
                <div className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{medActionTarget.batchNo || '-'}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">Expiry</div>
                <div className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{medActionTarget.expiryDate || '-'}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">Stock</div>
                <div className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {medActionTarget.stockQty}
                  {(medActionTarget.looseQty ?? 0) > 0 ? ` +${medActionTarget.looseQty}u` : ''}
                </div>
              </div>
            </div>

            {canEdit || canCreate ? (
              <div className="grid gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = medActionTarget;
                      setMedActionTarget(null);
                      setEditingMed(target);
                      setBatchSourceMed(null);
                      setMedForm({ ...target, pack: target.pack || target.unit || '1x10' });
                      setMedModal(true);
                    }}
                    className={`${btnPrimaryCls} w-full justify-center`}
                  >
                    <Pencil className="w-4 h-4" /> Edit Medicine
                  </button>
                )}
                {canCreate && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = medActionTarget;
                      setMedActionTarget(null);
                      openNewBatchModal(target);
                    }}
                    className={`${btnSecondaryCls} w-full justify-center text-[#0F766E] dark:text-[#2DD4BF] border-[#99F6E4] dark:border-[#0F766E]/50 bg-[#F0FDFA] dark:bg-[#0F766E]/15 hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/35`}
                  >
                    <CopyPlus className="w-4 h-4" /> Add New Batch
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] text-center">
                You do not have permission to edit medicines or add new batches.
              </p>
            )}

            <div className="flex justify-end pt-1 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <button
                type="button"
                onClick={() => setMedActionTarget(null)}
                className={btnGhostCls}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={slhdscModalOpen}
        onClose={() => setSlhdscModalOpen(false)}
        title="Send Counter Entry to SLHDSC WhatsApp Group"
        subtitle="Review daily counter details before opening WhatsApp"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {isNewSaleLockedBySlhdsc && (
            <div className="px-3 py-2 rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/45 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
              New sale entry is locked for <strong>{pendingSlhdscInvoice}</strong>. Click <strong>Send to SLHDSC WhatsApp</strong> below to unlock the next sale.
            </div>
          )}
          {slhdscForm.isUnsavedCart && (
            <div className="px-3 py-2 rounded-lg bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FDE68A] dark:border-[#D97706]/50 text-xs text-[#92400E] dark:text-[#FDE68A]">
              Note: Current cart is not yet saved. Click <strong>Complete Sale</strong> first if you want this bill saved in Sales History.
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Staff">
              <input
                value={slhdscForm.staff}
                onChange={(e) => setSlhdscForm((prev) => ({ ...prev, staff: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Patient Name">
              <input
                value={slhdscForm.patientName}
                onChange={(e) => setSlhdscForm((prev) => ({ ...prev, patientName: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Cash In Counter (Before)">
              <input
                type="number"
                step="0.01"
                value={slhdscForm.cashBefore}
                onChange={(e) => setSlhdscForm((prev) => ({ ...prev, cashBefore: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="PhonePe (Before)">
              <input
                type="number"
                step="0.01"
                value={slhdscForm.phonePeBefore}
                onChange={(e) => setSlhdscForm((prev) => ({ ...prev, phonePeBefore: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Old Due Received">
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={slhdscForm.oldDueReceived}
                  onChange={(e) => setSlhdscForm((prev) => ({ ...prev, oldDueReceived: e.target.value }))}
                  className={inputCls}
                />
                <select
                  value={slhdscForm.oldDueMode}
                  onChange={(e) => setSlhdscForm((prev) => ({ ...prev, oldDueMode: e.target.value as 'Cash' | 'PhonePe' }))}
                  className="px-2 py-1.5 text-xs border border-[#CBD5E1] dark:border-[#334155] rounded-lg bg-white dark:bg-[#111827]"
                >
                  <option value="Cash">Cash</option>
                  <option value="PhonePe">PhonePe</option>
                </select>
              </div>
            </Field>
            <Field label="Return to Customer">
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={slhdscForm.returnAmount}
                  onChange={(e) => setSlhdscForm((prev) => ({ ...prev, returnAmount: e.target.value }))}
                  className={inputCls}
                />
                <select
                  value={slhdscForm.returnMode}
                  onChange={(e) => setSlhdscForm((prev) => ({ ...prev, returnMode: e.target.value as 'Cash' | 'PhonePe' }))}
                  className="px-2 py-1.5 text-xs border border-[#CBD5E1] dark:border-[#334155] rounded-lg bg-white dark:bg-[#111827]"
                >
                  <option value="Cash">Cash</option>
                  <option value="PhonePe">PhonePe</option>
                </select>
              </div>
            </Field>
            <Field label="Expenses Out (Cash)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={slhdscForm.expensesOut}
                onChange={(e) => setSlhdscForm((prev) => ({ ...prev, expensesOut: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Expenses Out Change In">
              <input
                type="number"
                min={0}
                step="0.01"
                value={slhdscForm.expensesChangeIn}
                onChange={(e) => setSlhdscForm((prev) => ({ ...prev, expensesChangeIn: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] mb-1.5">
              WhatsApp Message Preview
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-[#0F172A] dark:text-[#F1F5F9] leading-relaxed">
              {buildSlhdscMessage()}
            </pre>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSlhdscModalOpen(false)}
              className={btnGhostCls}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleConfirmSendSlhdsc(false)}
              className={btnSecondaryCls}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Only
            </button>
            <button
              type="button"
              onClick={() => handleConfirmSendSlhdsc(true)}
              className={btnPrimaryCls}
            >
              <Send className="w-3.5 h-3.5" />
              Send to SLHDSC WhatsApp
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={expSlhdscModalOpen}
        onClose={() => setExpSlhdscModalOpen(false)}
        title="Send Expense / Change Entry to SLHDSC WhatsApp Group"
        subtitle="Review counter balances before opening WhatsApp"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {pendingExpSlhdsc && pendingExpSlhdsc.voucherNo === expSlhdscForm.voucherNo && (
            <div className="px-3 py-2 rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/45 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
              Next expense entry is locked for <strong>{pendingExpSlhdsc.voucherNo}</strong>. Click{' '}
              <strong>Send to SLHDSC WhatsApp</strong> below to unlock the next expense entry.
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Staff">
              <input
                value={expSlhdscForm.staff}
                onChange={(e) => setExpSlhdscForm((prev) => ({ ...prev, staff: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Voucher &amp; Type">
              <input
                readOnly
                value={`${expSlhdscForm.voucherNo} · ${expSlhdscForm.entryType === 'change_in' ? 'Change In (+)' : 'Expenses Out (-)'}`}
                className={`${inputCls} bg-[#F8FAFC] dark:bg-[#0F172A] text-[#475569] dark:text-[#CBD5E1]`}
              />
            </Field>
            <Field label="Cash In Counter (Before)">
              <input
                type="number"
                step="0.01"
                value={expSlhdscForm.cashBefore}
                onChange={(e) => setExpSlhdscForm((prev) => ({ ...prev, cashBefore: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="PhonePe (Before)">
              <input
                type="number"
                step="0.01"
                value={expSlhdscForm.phonePeBefore}
                onChange={(e) => setExpSlhdscForm((prev) => ({ ...prev, phonePeBefore: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label={expSlhdscForm.entryType === 'change_in' ? 'Change In Amount' : 'Expense Out Amount'}>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={expSlhdscForm.amount}
                  onChange={(e) => setExpSlhdscForm((prev) => ({ ...prev, amount: e.target.value }))}
                  className={inputCls}
                />
                <select
                  value={expSlhdscForm.paymentMode}
                  onChange={(e) =>
                    setExpSlhdscForm((prev) => ({
                      ...prev,
                      paymentMode: e.target.value as 'Cash' | 'UPI',
                    }))
                  }
                  className="px-2 py-1.5 text-xs border border-[#CBD5E1] dark:border-[#334155] rounded-lg bg-white dark:bg-[#111827]"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">PhonePe</option>
                </select>
              </div>
            </Field>
            <Field label="Description / Purpose">
              <input
                value={expSlhdscForm.description}
                onChange={(e) => setExpSlhdscForm((prev) => ({ ...prev, description: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] mb-1.5">
              WhatsApp Message Preview
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-[#0F172A] dark:text-[#F1F5F9] leading-relaxed">
              {buildExpSlhdscMessage()}
            </pre>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setExpSlhdscModalOpen(false)}
              className={btnGhostCls}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleConfirmSendExpSlhdsc(false)}
              className={btnSecondaryCls}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Only
            </button>
            <button
              type="button"
              onClick={() => handleConfirmSendExpSlhdsc(true)}
              className={btnPrimaryCls}
            >
              <Send className="w-3.5 h-3.5" />
              Send to SLHDSC WhatsApp
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={closeCounterOpen}
        onClose={() => {
          if (!closingCounter) setCloseCounterOpen(false);
        }}
        title="Close Counter & Collect Cash"
        subtitle={
          latestClosing
            ? `Open shift since ${latestClosing.closingNo} (${latestClosing.closedAtStr || latestClosing.date}) across ${liveCounterStatus.shiftDayDetails.length || 1} day(s)`
            : 'Verify open-shift counter balance across all unclosed days and record cash handover'
        }
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-3 text-xs">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Opening Float</div>
              <div className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {formatRs(liveCounterStatus.openingFloat)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Cash Sales &amp; Due In</div>
              <div className="font-mono font-semibold text-[#047857] dark:text-[#34D399] mt-0.5">
                {formatRs(liveCounterStatus.cashSalesSinceClose)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">PhonePe Net (Shift)</div>
              <div className="font-mono font-semibold text-[#6D28D9] dark:text-[#C4B5FD] mt-0.5">
                {formatRs(liveCounterStatus.phonePeInCounter)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Expenses Out (Cash)</div>
              <div className="font-mono font-semibold text-[#B91C1C] dark:text-[#F87171] mt-0.5">
                -{formatRs(liveCounterStatus.expOutCashSinceClose)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Change In (Cash)</div>
              <div className="font-mono font-semibold text-[#047857] dark:text-[#34D399] mt-0.5">
                +{formatRs(liveCounterStatus.changeInCashSinceClose)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">Dist Cash Paid</div>
              <div className="font-mono font-semibold text-[#B45309] dark:text-[#FBBF24] mt-0.5">
                -{formatRs(liveCounterStatus.distCashOutSinceClose)}
              </div>
            </div>
          </div>

          {liveCounterStatus.shiftDayDetails.length > 0 && (
            <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-3 py-2 bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-[11px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Day Details Included in This Close ({liveCounterStatus.shiftDayDetails.length} {liveCounterStatus.shiftDayDetails.length === 1 ? 'Day' : 'Days'})
              </div>
              <div className="max-h-40 overflow-y-auto overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-1.5 px-2.5 font-medium">Date</th>
                      <th className="py-1.5 px-2 font-medium text-right">Bills</th>
                      <th className="py-1.5 px-2 font-medium text-right">Cash In</th>
                      <th className="py-1.5 px-2 font-medium text-right">PhonePe</th>
                      <th className="py-1.5 px-2 font-medium text-right">Exp/Dist Cash</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">Net Cash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liveCounterStatus.shiftDayDetails.map((d) => (
                      <tr key={d.date} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                        <td className="py-1.5 px-2.5 font-mono text-[#0F172A] dark:text-[#F1F5F9]">{d.date}</td>
                        <td className="py-1.5 px-2 font-mono text-right">{d.bills}</td>
                        <td className="py-1.5 px-2 font-mono text-right text-[#047857] dark:text-[#34D399]">{formatRs(d.cashIn)}</td>
                        <td className="py-1.5 px-2 font-mono text-right text-[#6D28D9] dark:text-[#C4B5FD]">{formatRs(d.netPhonePe)}</td>
                        <td className="py-1.5 px-2 font-mono text-right text-[#B91C1C] dark:text-[#F87171]">
                          -{formatRs(d.expOutCash + d.distCashOut)}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-right font-semibold">{formatRs(d.netCash)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {liveCounterStatus.adjCashDelta !== 0 && (
            <div className="px-3 py-2 rounded-lg bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FDE68A] dark:border-[#D97706]/50 text-xs text-[#92400E] dark:text-[#FDE68A]">
              Includes open-shift SLHDSC counter adjustments:{' '}
              <strong className="font-mono">{formatRs(liveCounterStatus.adjCashDelta)}</strong>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                Closed By (Counter Staff):
              </label>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {(counterStaffNames.length > 0 ? counterStaffNames : [staffName]).map((n) => {
                  const isSel = closeForm.closedBy === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCloseForm((prev) => ({ ...prev, closedBy: n }))}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                        isSel
                          ? 'bg-[#0F766E] text-white border-[#0F766E] font-semibold shadow-xs ring-1 ring-[#0F766E]'
                          : 'bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#0F766E]'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>
            <Field label="Cash Collected By">
              <input
                value={closeForm.collectedBy}
                maxLength={120}
                onChange={(e) => setCloseForm((prev) => ({ ...prev, collectedBy: e.target.value }))}
                placeholder="Manager / Doctor / Owner name"
                className={inputCls}
              />
            </Field>
            <Field label="Additional Old Due Cash In (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={closeForm.oldDueCashIn}
                onChange={(e) => setCloseForm((prev) => ({ ...prev, oldDueCashIn: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Additional Expenses Out (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={closeForm.expensesOut}
                onChange={(e) => setCloseForm((prev) => ({ ...prev, expensesOut: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Expenses Change In (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={closeForm.expensesChangeIn}
                onChange={(e) => setCloseForm((prev) => ({ ...prev, expensesChangeIn: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Additional Cash Returns Out (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={closeForm.returnsOut}
                onChange={(e) => setCloseForm((prev) => ({ ...prev, returnsOut: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>

          <CashDenominationCounter
            expectedCash={closeExpectedCash}
            onApplyCountedCash={(countedTotal, summaryText) => {
              setCloseDenomSummary(summaryText);
              setCloseForm((prev) => ({ ...prev, collectedCash: String(Math.max(0, countedTotal)) }));
            }}
            onChange={(_total, summaryText, hasCounts) => {
              setCloseDenomSummary(hasCounts ? summaryText : '');
            }}
          />

          <div className="p-3.5 rounded-xl bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#059669]/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#047857] dark:text-[#34D399]">Expected Cash In Counter:</span>
              <span className="text-base font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {formatRs(closeExpectedCash)}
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
                    setCloseForm((prev) => ({ ...prev, collectedCash: String(Math.max(0, closeExpectedCash)) }))
                  }
                  className="px-2.5 py-2 text-xs font-medium rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-white dark:bg-[#111827] text-[#047857] dark:text-[#34D399] hover:bg-[#D1FAE5] dark:hover:bg-[#059669]/35 whitespace-nowrap cursor-pointer"
                >
                  Collect Full
                </button>
              </div>
            </Field>

            <div className="flex items-center justify-between text-xs pt-1 border-t border-[#A7F3D0] dark:border-[#059669]/50">
              <span className="text-[#047857] dark:text-[#34D399] font-medium">Remaining Float Left In Counter:</span>
              <span
                className={`font-mono font-semibold ${
                  closeRemainingFloat < 0 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-[#F1F5F9]'
                }`}
              >
                {formatRs(closeRemainingFloat)}
              </span>
            </div>
          </div>

          <Field label="Remarks (Optional)">
            <input
              value={closeForm.remarks}
              maxLength={400}
              onChange={(e) => setCloseForm((prev) => ({ ...prev, remarks: e.target.value }))}
              placeholder="Shift handover note, denomination note..."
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
              {closingCounter ? 'Closing...' : 'Collect & Close Counter'}
            </button>
            <button
              type="button"
              disabled={closingCounter}
              onClick={() => handleConfirmCloseCounter(true)}
              className={btnSecondaryCls}
            >
              <Send className="w-3.5 h-3.5" />
              Close &amp; WhatsApp SLHDSC
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={clearPendingRxConfirmOpen}
        title="Clear All Pending OPD Prescriptions?"
        message={`This will clear all ${unclosedPendingRxList.length} pending OPD prescription(s) from the Pharmacy queue. The original prescription records will remain safe in the Prescriptions module, and any new OPD prescriptions added afterward will still appear here.`}
        confirmLabel="Clear All"
        danger
        onConfirm={handleClearAllPendingRx}
        onCancel={() => setClearPendingRxConfirmOpen(false)}
      />
    </div>
  );
}

function StatBox({
  label,
  value,
  sub,
  icon,
  warn,
  danger,
  tone = 'teal',
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: React.ReactNode;
  warn?: boolean;
  danger?: boolean;
  tone?: 'teal' | 'emerald' | 'sky' | 'indigo' | 'violet' | 'amber' | 'rose';
  onClick?: () => void;
}) {
  const palette = {
    teal: 'bg-[#F0FDFA] dark:bg-[#0F766E]/15 border-[#99F6E4] dark:border-[#0F766E]/50 text-[#0F766E] dark:text-[#2DD4BF]',
    emerald: 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 text-[#047857] dark:text-[#34D399]',
    sky: 'bg-[#F0F9FF] dark:bg-[#0284C7]/15 border-[#BAE6FD] dark:border-[#0284C7]/50 text-[#0369A1] dark:text-[#38BDF8]',
    indigo: 'bg-[#EEF2FF] dark:bg-[#4F46E5]/15 border-[#C7D2FE] dark:border-[#4F46E5]/50 text-[#4338CA] dark:text-[#A5B4FC]',
    violet: 'bg-[#F5F3FF] dark:bg-[#7C3AED]/15 border-[#DDD6FE] dark:border-[#7C3AED]/50 text-[#6D28D9] dark:text-[#C4B5FD]',
    amber: 'bg-[#FFFBEB] dark:bg-[#D97706]/15 border-[#FDE68A] dark:border-[#D97706]/50 text-[#B45309] dark:text-[#FBBF24]',
    rose: 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 border-[#FECACA] dark:border-[#DC2626]/45 text-[#B91C1C] dark:text-[#F87171]',
  }[tone];
  const iconBg = {
    teal: 'bg-[#0F766E] text-white',
    emerald: 'bg-[#059669] text-white',
    sky: 'bg-[#0284C7] text-white',
    indigo: 'bg-[#4338CA] text-white',
    violet: 'bg-[#6D28D9] text-white',
    amber: 'bg-[#D97706] text-white',
    rose: 'bg-[#DC2626] text-white',
  }[tone];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={`text-left border rounded-2xl p-4 flex items-start justify-between gap-3 ${palette} ${
        onClick ? 'cursor-pointer hover:brightness-[0.98] dark:hover:brightness-110 transition-all' : ''
      }`}
    >
      <div className="min-w-0">
        <div className="text-xs font-medium opacity-90 mb-1.5 whitespace-nowrap truncate">{label}</div>
        <div className={`text-xl font-mono font-semibold tabular-nums ${danger ? 'text-[#B91C1C] dark:text-[#F87171]' : warn ? 'text-[#B45309] dark:text-[#FBBF24]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
          {value}
        </div>
        {sub && <div className="text-[11px] opacity-80 mt-1 truncate">{sub}</div>}
      </div>
      {icon && (
        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
          {icon}
        </div>
      )}
    </Tag>
  );
}

function AlertGroup({ title, items, tone }: { title: string; items: { name: string; meta: string }[]; tone: 'warning' | 'danger' | 'info' }) {
  const titleColor = tone === 'danger' ? 'text-[#B91C1C] dark:text-[#F87171]' : tone === 'warning' ? 'text-[#B45309] dark:text-[#FBBF24]' : 'text-[#0F766E] dark:text-[#2DD4BF]';
  return (
    <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5">
      <h3 className={`text-sm font-semibold mb-3 ${titleColor}`}>{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">No alerts in this category.</p>
      ) : (
        <ul className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
          {items.map((it, i) => (
            <li key={i} className="py-2.5 text-xs">
              <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{it.name}</div>
              <div className="text-[#64748B] dark:text-[#94A3B8] mt-0.5">{it.meta}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
