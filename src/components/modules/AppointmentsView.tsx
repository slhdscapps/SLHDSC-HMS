import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  Search,
  MessageSquare,
  Calendar,
  Printer,
  FlaskConical,
  FileText,
  Receipt,
  Download,
  Pencil,
  X,
  Check,
  Plus,
  Trash2,
  BedDouble,
  Send,
  Users,
  CheckCircle2,
  Clock,
  CalendarCheck,
  Upload,
  PhoneCall,
  Copy,
  Wallet,
  HeartPulse,
} from 'lucide-react';
import {
  Admission,
  Appointment,
  Consultation,
  Doctor,
  Expense,
  HospitalDocument,
  Invoice,
  LabOrder,
  LabParameter,
  LabTest,
  Patient,
  Prescription,
} from '../../lib/types';
import { AppointmentFilesModal } from './AppointmentFilesModal';
import { CounterExpensePanel } from './CounterExpensePanel';
import { todayStr } from '../../lib/firebase';
import { formatBpInput } from '../../lib/clinical';
import {
  ConsolidatedBillData,
  ConsolidatedBillLine,
  downloadCombinedLabReportPdf,
  downloadConsolidatedBillPdf,
  downloadInvoicePdf,
  downloadLabReportPdf,
  printCombinedLabReportPdf,
  printConsolidatedBillPdf,
  printInvoicePdf,
  printLabReportPdf,
  printManualPrescriptionLetterhead,
} from '../../lib/pdf';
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
  formatDiscountLabel,
} from '../ui/DiscountInput';
import {
  EMPTY_SPLIT,
  INITIAL_PAYMENT_STATE,
  PaymentEntryState,
  PaymentModeChoice,
  PaymentModeFields,
  normalizeBasePaymentMode,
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
  appointments: Appointment[];
  patients: Patient[];
  doctors: Doctor[];
  labTests?: LabTest[];
  labOrders?: LabOrder[];
  admissions?: Admission[];
  invoices?: Invoice[];
  expenses?: Expense[];
  documents?: HospitalDocument[];
  prescriptions?: Prescription[];
  consultations?: Consultation[];
  staffName?: string;
  initialTab?: 'appointments' | 'followups' | 'dues' | 'expenses';
  onTabChange?: (tab: 'appointments' | 'followups' | 'dues' | 'expenses') => void;
  initialPatient?: Patient | null;
  onClearInitialPatient?: () => void;
  onCreate: (data: Omit<Appointment, 'id' | 'createdBy'>) => Promise<void>;
  onUpdateStatus: (id: string, status: Appointment['status']) => Promise<void>;
  onSaveVitals?: (
    appt: Appointment,
    vitals: { bp?: string; pulse?: string; temp?: string; spo2?: string; weight?: string; height?: string },
    clinicalNotes?: string,
    existingConsultation?: Consultation
  ) => Promise<void>;
  onCreateLabOrder?: (order: Omit<LabOrder, 'id' | 'createdBy'>) => Promise<void>;
  onUpdateLabOrder?: (id: string, patch: Partial<LabOrder>) => Promise<void>;
  onCreateInvoice?: (invoice: Omit<Invoice, 'id' | 'createdBy'>) => Promise<void>;
  onRecordInvoicePayment?: (inv: Invoice, amount: number, mode: string, splitEntries?: DueSplitResolvedEntry[]) => Promise<void>;
  onCreateExpense?: (exp: Omit<Expense, 'id' | 'createdBy'>) => Promise<void>;
  onDeleteExpense?: (id: string) => Promise<void>;
  onNotify?: (message: string) => void;
  onError?: (message: string) => void;
  onUpdateAppointmentPayment?: (id: string, patch: Partial<Appointment>) => Promise<void>;
  onUpdateAppointment?: (id: string, patch: Partial<Appointment>) => Promise<void>;
  onUpdatePrescription?: (id: string, patch: Partial<Prescription>) => Promise<void>;
  onUploadDocuments?: (
    patient: Patient,
    files: FileList | File[],
    category: string,
    description: string,
    tags: string[]
  ) => Promise<void>;
  onDeleteDocument?: (doc: HospitalDocument) => Promise<void>;
  onOpenPatient: (id: string) => void;
  canCreate: boolean;
  canEdit: boolean;
  canDeleteExpense?: boolean;
  canCreateLab?: boolean;
  canEditLab?: boolean;
  canApproveLab?: boolean;
  canCreateInvoice?: boolean;
  canUploadDocs?: boolean;
  canDeleteDocs?: boolean;
  canSeeFinance?: boolean;
}

const PROCEDURE_PRESETS = [
  'Wound Dressing',
  'Nebulization',
  'IV Fluids / Cannulation',
  'IM / IV Injection',
  'ECG',
  'Suture Removal',
];

const BED_PRESETS = [
  'Observation / Day Care Bed',
  'General Ward Bed',
  'Semi-Private Room',
  'Private Room',
  'ICU Bed',
  'Nursing Charges',
];

function paymentStateFromAppointment(a: Appointment): PaymentEntryState {
  const modeRaw = a.paymentMode || 'Cash';
  const mode: PaymentModeChoice =
    modeRaw === 'Split' || modeRaw === 'Due' ? modeRaw : normalizeBasePaymentMode(modeRaw);
  const inferredStatus =
    a.paymentStatus === 'Paid'
      ? 'Paid'
      : a.paymentStatus === 'Partial'
        ? 'Partial'
        : a.paymentStatus === 'Pending' || mode === 'Due'
          ? 'Due'
          : (a.balanceDue ?? 0) > 0 && (a.paidAmount ?? 0) > 0
            ? 'Partial'
            : (a.paidAmount ?? 0) > 0 && (a.balanceDue ?? 0) === 0
              ? 'Paid'
              : undefined;
  if (mode === 'Split' && a.splitPayments && a.splitPayments.length > 0) {
    let cashSum = 0;
    let phonepeSum = 0;
    let dmkSum = 0;
    for (const s of a.splitPayments) {
      if (s.mode === 'Credit' || s.amount <= 0) continue;
      const bucket = normalizeBasePaymentMode(s.mode);
      if (bucket === 'PhonePe') phonepeSum += Number(s.amount) || 0;
      else if (bucket === 'DMK Account') dmkSum += Number(s.amount) || 0;
      else cashSum += Number(s.amount) || 0;
    }
    return {
      mode: 'Split',
      statusChoice: inferredStatus,
      received: '',
      split: {
        cash: cashSum > 0 ? String(Number(cashSum.toFixed(2))) : '',
        phonepe: phonepeSum > 0 ? String(Number(phonepeSum.toFixed(2))) : '',
        dmk: dmkSum > 0 ? String(Number(dmkSum.toFixed(2))) : '',
      },
    };
  }
  if (mode === 'Due') {
    return { mode: 'Due', statusChoice: 'Due', received: '0', split: EMPTY_SPLIT };
  }
  return {
    mode,
    statusChoice: inferredStatus,
    received: a.paidAmount !== undefined && a.paidAmount > 0 ? String(a.paidAmount) : '',
    split: EMPTY_SPLIT,
  };
}

function nextInvoiceNo(existing: Invoice[]): string {
  const year = new Date().getFullYear();
  const prefix = `INV-${year}-`;
  let maxSeq = 0;
  existing.forEach((inv) => {
    if (inv.invoiceNo && inv.invoiceNo.startsWith(prefix)) {
      const num = parseInt(inv.invoiceNo.slice(prefix.length), 10);
      if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

interface ChargeLineDraft {
  id: string;
  name: string;
  qty: number;
  unitPrice: number;
}

const isPackageItem = (t: LabTest) => t.department === 'Package' || t.category === 'Health Package';

const isPharmacyInvoice = (category?: string) => (category || '').toLowerCase().includes('pharmacy');

function classifyInvoiceSection(category: string): 'OP' | 'Lab' | 'Proc/Bed' {
  const c = (category || '').toLowerCase();
  if (c.includes('lab') || c.includes('diag') || c.includes('blood') || c.includes('test')) return 'Lab';
  if (
    c.includes('proc') ||
    c.includes('operation') ||
    c.includes('nursing') ||
    c.includes('ip') ||
    c.includes('ward') ||
    c.includes('admission') ||
    c.includes('bed')
  ) {
    return 'Proc/Bed';
  }
  return 'OP';
}

function calcStayDays(admissionDate: string, dischargeDate?: string): number {
  const start = new Date(admissionDate);
  const end = new Date(dischargeDate || todayStr());
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const diff = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff + 1);
}

function addDaysIso(baseDate: string, days: number): string {
  const parts = (baseDate || todayStr()).split('-').map(Number);
  const d =
    parts.length === 3 && !parts.some(Number.isNaN)
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function diffDaysIso(targetDate: string, baseDate: string): number {
  const tParts = (targetDate || '').split('-').map(Number);
  const bParts = (baseDate || '').split('-').map(Number);
  if (tParts.length !== 3 || bParts.length !== 3 || tParts.some(Number.isNaN) || bParts.some(Number.isNaN)) {
    return 9999;
  }
  const tMs = new Date(tParts[0], tParts[1] - 1, tParts[2]).getTime();
  const bMs = new Date(bParts[0], bParts[1] - 1, bParts[2]).getTime();
  return Math.round((tMs - bMs) / (1000 * 60 * 60 * 24));
}

function normalizeWaPhone(raw?: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function buildFollowUpMessage(a: Appointment, followUpDate: string, remarks: string): string {
  const parts = [
    `Hello ${a.patientName},`,
    `Greetings from Shri Lakshmi Hospital & Diabetes Specialty Center.`,
    `Thank you for visiting ${a.doctorName} on ${a.date} (${a.appointmentNo}).`,
    followUpDate
      ? `Your follow-up visit is scheduled for ${followUpDate}.`
      : `Please schedule your follow-up visit as advised by the doctor.`,
  ];
  if (remarks.trim()) {
    parts.push(`Remarks: ${remarks.trim()}.`);
  }
  parts.push(`Please contact reception to confirm your time slot.`);
  return parts.join(' ');
}

function buildReminderMessage(a: Appointment): string {
  return `Reminder from Shri Lakshmi Hospital & Diabetes Specialty Center: Your appointment ${a.appointmentNo} (Token #${a.tokenNo}) with ${a.doctorName} is scheduled on ${a.date} at ${a.timeSlot}.`;
}

function formatSlotFromMinutes(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${period}`;
}

const ROUND_THE_CLOCK_TIME_SLOTS: string[] = Array.from({ length: 96 }, (_, i) =>
  formatSlotFromMinutes(i * 15)
);

function getCurrent15MinSlot(now: Date = new Date()): string {
  const totalMinutes = now.getHours() * 60 + now.getMinutes();
  const roundedUp = Math.ceil(totalMinutes / 15) * 15;
  return formatSlotFromMinutes(roundedUp);
}

function buildBillPaymentWhatsAppMessage(
  bill: ConsolidatedBillData,
  receivedNow: number,
  balanceDue: number,
  paymentMode: string
): string {
  const sectionTotals = new Map<string, number>();
  for (const l of bill.lines) {
    const label =
      l.section === 'OP'
        ? 'OP Consultation'
        : l.section === 'Lab'
          ? 'Laboratory Tests'
          : l.section === 'IP'
            ? 'IPD Charges'
            : 'Procedures / Bed Charges';
    sectionTotals.set(label, (sectionTotals.get(label) || 0) + Number(l.amount || 0));
  }
  const sectionSummary = Array.from(sectionTotals.entries())
    .map(([k, v]) => `• ${k}: ₹${Number(v.toFixed(2)).toLocaleString('en-IN')}`)
    .join('\n');

  const discParts: string[] = [];
  if (bill.sectionDiscounts?.op?.discount) discParts.push(`OP -₹${bill.sectionDiscounts.op.discount}`);
  if (bill.sectionDiscounts?.lab?.discount) discParts.push(`Lab -₹${bill.sectionDiscounts.lab.discount}`);
  if (bill.sectionDiscounts?.procBed?.discount) discParts.push(`Proc/Bed -₹${bill.sectionDiscounts.procBed.discount}`);

  const billSubtotal = Number(bill.subtotal ?? bill.totalAmount ?? 0);
  const billDiscount = Number(bill.discount ?? 0);

  const lines = [
    `*Shri Lakshmi Hospital & Diabetes Specialty Center*`,
    `Hello ${bill.patientName},`,
    `Thank you for your payment on ${bill.billDate}.`,
    '',
    `*Paid For:*`,
    sectionSummary || `• Hospital Services (${bill.scopeLabel})`,
    '',
    `Total Bill Amount: ₹${Number(billSubtotal.toFixed(2)).toLocaleString('en-IN')}`,
    ...(billDiscount > 0
      ? [
          `Saved as Discount: ₹${Number(billDiscount.toFixed(2)).toLocaleString('en-IN')}${
            discParts.length ? ` (${discParts.join(', ')})` : ''
          }`,
        ]
      : []),
    `Net Payable: ₹${Number(bill.totalAmount.toFixed(2)).toLocaleString('en-IN')}`,
    ...(bill.totalPaid > 0
      ? [`Previously Paid: ₹${Number(bill.totalPaid.toFixed(2)).toLocaleString('en-IN')}`]
      : []),
    `*Paid Now: ₹${Number(receivedNow.toFixed(2)).toLocaleString('en-IN')}* (${paymentMode})`,
    balanceDue > 0.01
      ? `Balance Due: ₹${Number(balanceDue.toFixed(2)).toLocaleString('en-IN')}`
      : `Status: Fully Paid — Thank you!`,
    '',
    `Wishing you good health!`,
  ];
  return lines.join('\n');
}

interface BillCandidate extends ConsolidatedBillLine {
  key: string;
  defaultChecked: boolean;
  note?: string;
}

export function AppointmentsView({
  appointments,
  patients,
  doctors,
  labTests = [],
  labOrders = [],
  admissions = [],
  invoices = [],
  expenses = [],
  documents = [],
  prescriptions = [],
  consultations = [],
  staffName = 'Staff',
  initialTab = 'appointments',
  onTabChange,
  initialPatient,
  onClearInitialPatient,
  onCreate,
  onUpdateStatus,
  onSaveVitals,
  onCreateLabOrder,
  onUpdateLabOrder,
  onCreateInvoice,
  onRecordInvoicePayment,
  onCreateExpense,
  onDeleteExpense,
  onNotify,
  onError,
  onUpdateAppointmentPayment,
  onUpdateAppointment,
  onUpdatePrescription,
  onUploadDocuments,
  onDeleteDocument,
  onOpenPatient,
  canCreate,
  canEdit,
  canDeleteExpense = false,
  canCreateLab = false,
  canEditLab = false,
  canApproveLab = false,
  canCreateInvoice = false,
  canUploadDocs = false,
  canDeleteDocs = false,
  canSeeFinance = true,
}: Props) {
  const [activeTab, setActiveTab] = useState<'appointments' | 'followups' | 'dues' | 'expenses'>(initialTab);
  const [lastSavedBillMsg, setLastSavedBillMsg] = useState<{
    appointmentId: string;
    patientName: string;
    phone: string;
    text: string;
  } | null>(null);
  const [duesFilter, setDuesFilter] = useState<'all' | 'lab' | 'op' | 'ip'>('all');
  const [duesSearch, setDuesSearch] = useState('');
  const [collectDueTarget, setCollectDueTarget] = useState<
    | { kind: 'invoice'; invoice: Invoice; refNo: string; patientId: string; patientName: string; date: string; category: string; total: number; paid: number; due: number }
    | { kind: 'appointment'; appt: Appointment; refNo: string; patientId: string; patientName: string; date: string; category: string; total: number; paid: number; due: number }
    | { kind: 'lab_order'; order: LabOrder; refNo: string; patientId: string; patientName: string; date: string; category: string; total: number; paid: number; due: number }
    | null
  >(null);
  const [collectDueState, setCollectDueState] = useState<DueCollectionState>(() => createInitialDueCollectionState(0));
  const [savingCollectDue, setSavingCollectDue] = useState(false);
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly' | 'all'>('daily');
  const [filterDate, setFilterDate] = useState(todayStr());
  const [filterDoc, setFilterDoc] = useState('all');
  const [statusTileFilter, setStatusTileFilter] = useState<'all' | 'completed' | 'pending' | 'followup'>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(Boolean(initialPatient));

  // Follow-ups tab filters
  const [fuFilterUrgency, setFuFilterUrgency] = useState<'all' | 'red' | 'yellow' | 'pending' | 'done'>('all');
  const [fuFilterDate, setFuFilterDate] = useState('');
  const [fuFilterDoc, setFuFilterDoc] = useState('all');
  const [fuSearch, setFuSearch] = useState('');
  const [togglingCallId, setTogglingCallId] = useState<string | null>(null);

  const [patientId, setPatientId] = useState(initialPatient?.id || '');
  const [doctorId, setDoctorId] = useState(doctors[0]?.id || '');
  const [date, setDate] = useState(todayStr());
  const [timeSlot, setTimeSlot] = useState(() => getCurrent15MinSlot());
  const [visitType, setVisitType] = useState<Appointment['visitType']>('OPD');
  const [useValidOp, setUseValidOp] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Blood test ordering modal
  const [orderAppt, setOrderAppt] = useState<Appointment | null>(null);
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'tests' | 'packages'>('all');
  const [priority, setPriority] = useState<LabOrder['priority']>('Routine');
  const [orderPaymentStatus, setOrderPaymentStatus] = useState<'Paid' | 'Pending'>('Pending');
  const [orderPaymentMode, setOrderPaymentMode] = useState<'Cash' | 'PhonePe' | 'DMK Account'>('Cash');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [orderingLab, setOrderingLab] = useState(false);

  // Patient vitals entry modal
  const [vitalsAppt, setVitalsAppt] = useState<Appointment | null>(null);
  const [vitalBp, setVitalBp] = useState('');
  const [vitalPulse, setVitalPulse] = useState('');
  const [vitalTemp, setVitalTemp] = useState('');
  const [vitalSpo2, setVitalSpo2] = useState('');
  const [vitalWeight, setVitalWeight] = useState('');
  const [vitalHeight, setVitalHeight] = useState('');
  const [vitalNotes, setVitalNotes] = useState('');
  const [savingVitals, setSavingVitals] = useState(false);

  const consultationByApptId = useMemo(() => {
    const map = new Map<string, Consultation>();
    for (const c of consultations) {
      if (!c.appointmentId) continue;
      const existing = map.get(c.appointmentId);
      if (!existing || (c.vitals && Object.values(c.vitals).some((v) => Boolean((v || '').trim())))) {
        map.set(c.appointmentId, c);
      }
    }
    return map;
  }, [consultations]);

  const formatVitalsSummary = (c?: Consultation) => {
    const v = c?.vitals;
    if (!v) return '';
    const parts: string[] = [];
    if (v.bp?.trim()) parts.push(`BP ${v.bp.trim()}`);
    if (v.pulse?.trim()) parts.push(`P ${v.pulse.trim()}`);
    if (v.temp?.trim()) parts.push(`T ${v.temp.trim()}`);
    if (v.spo2?.trim()) parts.push(`SpO2 ${v.spo2.trim()}`);
    if (v.weight?.trim()) parts.push(`Wt ${v.weight.trim()}`);
    if (v.height?.trim()) parts.push(`Ht ${v.height.trim()}`);
    return parts.join(' · ');
  };

  const openVitalsModal = (a: Appointment) => {
    const existing = consultationByApptId.get(a.id);
    setVitalBp(existing?.vitals?.bp || '');
    setVitalPulse(existing?.vitals?.pulse || '');
    setVitalTemp(existing?.vitals?.temp || '');
    setVitalSpo2(existing?.vitals?.spo2 || '');
    setVitalWeight(existing?.vitals?.weight || '');
    setVitalHeight(existing?.vitals?.height || '');
    setVitalNotes(existing?.clinicalNotes || '');
    setVitalsAppt(a);
  };

  const handleSaveVitals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vitalsAppt || !onSaveVitals || savingVitals) return;
    const vitals = {
      bp: vitalBp.trim().slice(0, 30),
      pulse: vitalPulse.trim().slice(0, 30),
      temp: vitalTemp.trim().slice(0, 30),
      spo2: vitalSpo2.trim().slice(0, 30),
      weight: vitalWeight.trim().slice(0, 30),
      height: vitalHeight.trim().slice(0, 30),
    };
    if (!Object.values(vitals).some(Boolean)) {
      onError?.('Please enter at least one vital reading (BP, Pulse, Temp, SpO2, Weight, or Height).');
      return;
    }
    setSavingVitals(true);
    try {
      await onSaveVitals(
        vitalsAppt,
        vitals,
        vitalNotes.trim().slice(0, 2000),
        consultationByApptId.get(vitalsAppt.id)
      );
      setVitalsAppt(null);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to save vitals.');
    } finally {
      setSavingVitals(false);
    }
  };

  // Linked lab reports modal + inline report editor modal
  const [reportsAppt, setReportsAppt] = useState<Appointment | null>(null);
  const [editReportOrder, setEditReportOrder] = useState<LabOrder | null>(null);
  const [paramDraft, setParamDraft] = useState<LabParameter[]>([]);
  const [editRemarks, setEditRemarks] = useState('');
  const [editSampleStatus, setEditSampleStatus] = useState<LabOrder['sampleStatus']>('Collected');
  const [editPaymentStatus, setEditPaymentStatus] = useState<'Paid' | 'Pending'>('Pending');
  const [editPaymentMode, setEditPaymentMode] = useState<'Cash' | 'PhonePe' | 'DMK Account'>('Cash');
  const [savingReport, setSavingReport] = useState(false);

  // Consolidated OP/Lab/Proc-Bed bill modal
  const [billAppt, setBillAppt] = useState<Appointment | null>(null);
  const [billScope, setBillScope] = useState<'visit' | 'all'>('all');
  const [billSelection, setBillSelection] = useState<Record<string, boolean>>({});
  const [opDiscountMode, setOpDiscountMode] = useState<DiscountMode>('amount');
  const [opDiscountValue, setOpDiscountValue] = useState(0);
  const [labDiscountMode, setLabDiscountMode] = useState<DiscountMode>('amount');
  const [labDiscountValue, setLabDiscountValue] = useState(0);
  const [procBedDiscountMode, setProcBedDiscountMode] = useState<DiscountMode>('amount');
  const [procBedDiscountValue, setProcBedDiscountValue] = useState(0);
  const [billPaymentState, setBillPaymentState] = useState<PaymentEntryState>(INITIAL_PAYMENT_STATE);
  const [savingBillPayment, setSavingBillPayment] = useState(false);

  // Procedure / Bed Charges invoice modal
  const [chargeAppt, setChargeAppt] = useState<Appointment | null>(null);
  const [chargeCategory, setChargeCategory] = useState<'Procedure Charges' | 'Admission & Bed Charges'>('Procedure Charges');
  const [chargeDate, setChargeDate] = useState(todayStr());
  const [chargeItems, setChargeItems] = useState<ChargeLineDraft[]>([{ id: '1', name: '', qty: 1, unitPrice: 0 }]);
  const [chargeDiscountMode, setChargeDiscountMode] = useState<DiscountMode>('amount');
  const [chargeDiscountValue, setChargeDiscountValue] = useState(0);
  const [chargeGstPct, setChargeGstPct] = useState(0);
  const [chargePaymentState, setChargePaymentState] = useState<PaymentEntryState>(INITIAL_PAYMENT_STATE);
  const [chargeNotes, setChargeNotes] = useState('');
  const [savingCharge, setSavingCharge] = useState(false);
  const [savedChargeInvoice, setSavedChargeInvoice] = useState<Invoice | null>(null);

  // Follow-up Date & Remarks modal
  const [followUpAppt, setFollowUpAppt] = useState<Appointment | null>(null);
  const [fuDate, setFuDate] = useState('');
  const [fuRemarks, setFuRemarks] = useState('');
  const [fuMarkDone, setFuMarkDone] = useState(false);
  const [savingFu, setSavingFu] = useState(false);

  // Follow-up Call Done & Call Remarks modal (for Appointments & Prescriptions)
  const [callDoneAppt, setCallDoneAppt] = useState<Appointment | null>(null);
  const [callDoneRx, setCallDoneRx] = useState<Prescription | null>(null);
  const [callRemarksDraft, setCallRemarksDraft] = useState('');
  const [callDoneChecked, setCallDoneChecked] = useState(true);
  const [savingCallDone, setSavingCallDone] = useState(false);

  // Inline Call Remarks quick editor (keyed as 'apt:<id>' or 'rx:<id>')
  const [inlineRemarkKey, setInlineRemarkKey] = useState<string | null>(null);
  const [inlineRemarkDraft, setInlineRemarkDraft] = useState('');
  const [savingInlineRemarkKey, setSavingInlineRemarkKey] = useState<string | null>(null);

  // WhatsApp Message modal (Follow-up Msg + Reminder)
  const [msgAppt, setMsgAppt] = useState<Appointment | null>(null);
  const [msgKind, setMsgKind] = useState<'followup' | 'reminder'>('followup');
  const [msgFollowUpDate, setMsgFollowUpDate] = useState('');
  const [msgRemarks, setMsgRemarks] = useState('');
  const [msgText, setMsgText] = useState('');
  const [msgSaveDetails, setMsgSaveDetails] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);

  // Files & Camera Photo Capture modal
  const [filesAppt, setFilesAppt] = useState<Appointment | null>(null);
  const [filesInitialMode, setFilesInitialMode] = useState<'upload' | 'camera'>('upload');

  const openChargeModal = (a: Appointment, defaultCat: 'Procedure Charges' | 'Admission & Bed Charges' = 'Procedure Charges') => {
    setChargeAppt(a);
    setChargeCategory(defaultCat);
    setChargeDate(todayStr());
    setChargeItems([{ id: String(Date.now()), name: '', qty: 1, unitPrice: 0 }]);
    setChargeDiscountMode('amount');
    setChargeDiscountValue(0);
    setChargeGstPct(0);
    setChargePaymentState(INITIAL_PAYMENT_STATE);
    setChargeNotes(`Visit ${a.appointmentNo} · ${a.doctorName}`);
    setSavedChargeInvoice(null);
  };

  const chargeSubtotal = useMemo(
    () => chargeItems.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0),
    [chargeItems]
  );
  const chargeDiscount = computeDiscountAmount(chargeSubtotal, chargeDiscountMode, chargeDiscountValue);
  const chargeTaxable = Math.max(0, chargeSubtotal - chargeDiscount);
  const chargeGstAmount = Number(((chargeTaxable * (Number(chargeGstPct) || 0)) / 100).toFixed(2));
  const chargeTotal = Math.round(chargeTaxable + chargeGstAmount);
  const chargeResolved = useMemo(
    () => resolvePaymentSummary(chargeTotal, chargePaymentState),
    [chargeTotal, chargePaymentState]
  );

  const addChargePreset = (label: string) => {
    setChargeItems((prev) => {
      if (prev.length === 1 && !prev[0].name.trim()) {
        return [{ ...prev[0], name: label }];
      }
      return [...prev, { id: `${Date.now()}_${prev.length}`, name: label, qty: 1, unitPrice: 0 }];
    });
  };

  const handleSaveChargeBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chargeAppt || !onCreateInvoice) return;
    const validItems = chargeItems
      .filter((it) => it.name.trim() && Number(it.qty) > 0 && Number(it.unitPrice) >= 0)
      .map((it) => {
        const qty = Number(it.qty) || 1;
        const unitPrice = Number(it.unitPrice) || 0;
        return {
          name: it.name.trim(),
          qty,
          unitPrice,
          gstPercent: Number(chargeGstPct) || 0,
          amount: Number((qty * unitPrice).toFixed(2)),
        };
      });
    if (validItems.length === 0) return;

    const invoiceNo = nextInvoiceNo(invoices);
    const payload: Omit<Invoice, 'id' | 'createdBy'> = {
      invoiceNo,
      patientId: chargeAppt.patientId,
      patientName: chargeAppt.patientName,
      category: chargeCategory,
      items: validItems,
      subtotal: Number(chargeSubtotal.toFixed(2)),
      discount: chargeDiscount,
      ...(chargeDiscount > 0 ? { discountType: chargeDiscountMode, discountValue: chargeDiscountValue } : {}),
      gstAmount: chargeGstAmount,
      depositApplied: 0,
      totalAmount: chargeTotal,
      paidAmount: chargeResolved.paidNow,
      balanceDue: chargeResolved.dueAfter,
      paymentMode: chargeResolved.paymentModeLabel,
      ...(chargeResolved.splitPayments.length > 0 ? { splitPayments: chargeResolved.splitPayments } : {}),
      paymentStatus: chargeResolved.paymentStatus,
      paymentHistory: chargeResolved.buildHistory(chargeDate, staffName, 'Initial'),
      cashierName: staffName,
      notes: chargeNotes.trim() || undefined,
      date: chargeDate,
    };

    setSavingCharge(true);
    try {
      await onCreateInvoice(payload);
      setSavedChargeInvoice({ ...payload, id: invoiceNo, createdBy: staffName });
    } finally {
      setSavingCharge(false);
    }
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const switchMainTab = (next: 'appointments' | 'followups' | 'dues' | 'expenses') => {
    setActiveTab(next);
    onTabChange?.(next);
  };

  useEffect(() => {
    if (initialPatient) {
      setPatientId(initialPatient.id);
      setDoctorId((prev) => prev || doctors[0]?.id || '');
      setTimeSlot(getCurrent15MinSlot());
      setModalOpen(true);
    }
  }, [initialPatient, doctors]);

  const patientById = useMemo(() => {
    const map = new Map<string, Patient>();
    patients.forEach((p) => map.set(p.id, p));
    return map;
  }, [patients]);

  const activeCatalog = useMemo(() => labTests.filter((t) => t.status === 'Active'), [labTests]);

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return activeCatalog
      .filter((t) => {
        const isPkg = isPackageItem(t);
        if (catalogFilter === 'tests' && isPkg) return false;
        if (catalogFilter === 'packages' && !isPkg) return false;
        if (q) {
          const hay = `${t.testCode || ''} ${t.name || ''} ${t.category || ''} ${t.sampleType || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [activeCatalog, catalogQuery, catalogFilter]);

  const selectedCatalogItems = useMemo(
    () => selectedTestIds.map((id) => labTests.find((t) => t.id === id)).filter((t): t is LabTest => Boolean(t)),
    [selectedTestIds, labTests]
  );

  const selectedOrderTotal = useMemo(
    () => selectedCatalogItems.reduce((sum, t) => sum + (Number(t.price) || 0), 0),
    [selectedCatalogItems]
  );

  const ordersForAppointment = (a: Appointment) =>
    labOrders.filter(
      (o) =>
        o.reportStatus !== 'Cancelled' &&
        (o.appointmentId === a.id || (o.patientId === a.patientId && o.orderedDate === a.date))
    );

  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const base = new Date(filterDate);
    return appointments
      .filter((a) => {
        if (filterDoc !== 'all' && a.doctorId !== filterDoc) return false;
        if (q) {
          const pat = patientById.get(a.patientId);
          const phoneMatch =
            (pat?.phone && pat.phone.toLowerCase().includes(q)) ||
            (qDigits.length >= 3 && pat?.phone && pat.phone.replace(/\D/g, '').includes(qDigits)) ||
            (qDigits.length >= 3 && pat?.whatsapp && pat.whatsapp.replace(/\D/g, '').includes(qDigits));
          if (
            !a.patientName.toLowerCase().includes(q) &&
            !a.appointmentNo.toLowerCase().includes(q) &&
            !a.doctorName.toLowerCase().includes(q) &&
            !phoneMatch
          ) {
            return false;
          }
        }
        if (viewMode === 'all') return true;
        if (viewMode === 'daily') return a.date === filterDate;
        const ad = new Date(a.date);
        const diffDays = (ad.getTime() - base.getTime()) / (1000 * 60 * 60 * 24);
        if (viewMode === 'weekly') return diffDays >= -1 && diffDays <= 7;
        return ad.getMonth() === base.getMonth() && ad.getFullYear() === base.getFullYear();
      })
      .sort((a, b) => (a.date === b.date ? b.tokenNo - a.tokenNo : b.date.localeCompare(a.date)));
  }, [appointments, filterDate, filterDoc, search, viewMode, patientById]);

  const tileCounts = useMemo(() => {
    let completed = 0;
    let pending = 0;
    let followUp = 0;
    for (const a of baseFiltered) {
      if (a.status === 'Completed') completed += 1;
      else pending += 1;
      if (a.followUpDate) followUp += 1;
    }
    return {
      total: baseFiltered.length,
      completed,
      pending,
      followUp,
    };
  }, [baseFiltered]);

  const filtered = useMemo(() => {
    if (statusTileFilter === 'all') return baseFiltered;
    if (statusTileFilter === 'completed') return baseFiltered.filter((a) => a.status === 'Completed');
    if (statusTileFilter === 'pending') return baseFiltered.filter((a) => a.status !== 'Completed');
    return baseFiltered.filter((a) => Boolean(a.followUpDate));
  }, [baseFiltered, statusTileFilter]);

  const eligibleValidOpAppt = useMemo(() => {
    if (!patientId || !date) return null;
    const paidOps = appointments
      .filter(
        (a) =>
          a.patientId === patientId &&
          a.status !== 'Cancelled' &&
          a.status !== 'No Show' &&
          Number(a.fee) > 0 &&
          a.date <= date
      )
      .sort((a, b) => b.date.localeCompare(a.date));
    for (const prev of paidOps) {
      const daysSince = diffDaysIso(date, prev.date);
      if (daysSince >= 0 && daysSince <= 15) {
        return {
          appt: prev,
          daysSince,
          validUntil: addDaysIso(prev.date, 15),
        };
      }
    }
    return null;
  }, [appointments, patientId, date]);

  useEffect(() => {
    if (!modalOpen) return;
    if (eligibleValidOpAppt) {
      setUseValidOp(true);
      setVisitType('Follow-up');
    } else {
      setUseValidOp(false);
      setVisitType((prev) => (prev === 'Follow-up' ? 'OPD' : prev));
    }
  }, [eligibleValidOpAppt, modalOpen]);

  const followUpRows = useMemo(() => {
    const today = todayStr();
    return appointments
      .filter((a) => Boolean(a.followUpDate) && a.status !== 'Cancelled' && a.status !== 'No Show')
      .map((a) => {
        const fuDateVal = a.followUpDate || '';
        const daysLeft = diffDaysIso(fuDateVal, today);
        const callDone = Boolean(a.followUpCallDone);
        const urgency: 'done' | 'red' | 'yellow' | 'upcoming' = callDone
          ? 'done'
          : daysLeft <= 1
            ? 'red'
            : daysLeft <= 3
              ? 'yellow'
              : 'upcoming';
        return { appt: a, daysLeft, callDone, urgency };
      })
      .sort((x, y) => (x.appt.followUpDate || '').localeCompare(y.appt.followUpDate || '') || x.appt.patientName.localeCompare(y.appt.patientName));
  }, [appointments]);

  const rxFollowUpRows = useMemo(() => {
    const today = todayStr();
    const existingKeys = new Set(
      appointments
        .filter((a) => a.followUpDate && a.status !== 'Cancelled' && a.status !== 'No Show')
        .map((a) => `${a.patientId}::${a.followUpDate}`)
    );
    const seen = new Set<string>();
    return prescriptions
      .filter((rx) => Boolean(rx.followUpDate))
      .filter((rx) => {
        const key = `${rx.patientId}::${rx.followUpDate}`;
        if (existingKeys.has(key) || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((rx) => {
        const daysLeft = diffDaysIso(rx.followUpDate || '', today);
        const callDone = Boolean(rx.followUpCallDone);
        const urgency: 'done' | 'red' | 'yellow' | 'upcoming' = callDone
          ? 'done'
          : daysLeft <= 1
            ? 'red'
            : daysLeft <= 3
              ? 'yellow'
              : 'upcoming';
        return { rx, daysLeft, callDone, urgency };
      })
      .sort((a, b) => (a.rx.followUpDate || '').localeCompare(b.rx.followUpDate || ''));
  }, [prescriptions, appointments]);

  const followUpSummary = useMemo(() => {
    let red = 0;
    let yellow = 0;
    let pending = 0;
    let done = 0;
    for (const r of followUpRows) {
      if (r.callDone) {
        done += 1;
      } else {
        pending += 1;
        if (r.urgency === 'red') red += 1;
        else if (r.urgency === 'yellow') yellow += 1;
      }
    }
    for (const r of rxFollowUpRows) {
      if (r.callDone) {
        done += 1;
      } else {
        pending += 1;
        if (r.urgency === 'red') red += 1;
        else if (r.urgency === 'yellow') yellow += 1;
      }
    }
    return { total: followUpRows.length + rxFollowUpRows.length, red, yellow, pending, done };
  }, [followUpRows, rxFollowUpRows]);

  const filteredFollowUps = useMemo(() => {
    const q = fuSearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return followUpRows.filter(({ appt: a, urgency, callDone }) => {
      if (fuFilterUrgency === 'red' && urgency !== 'red') return false;
      if (fuFilterUrgency === 'yellow' && urgency !== 'yellow') return false;
      if (fuFilterUrgency === 'pending' && callDone) return false;
      if (fuFilterUrgency === 'done' && !callDone) return false;
      if (fuFilterDoc !== 'all' && a.doctorId !== fuFilterDoc) return false;
      if (fuFilterDate && a.followUpDate !== fuFilterDate) return false;
      if (q) {
        const pat = patientById.get(a.patientId);
        const phoneMatch =
          (pat?.phone && pat.phone.toLowerCase().includes(q)) ||
          (qDigits.length >= 3 && pat?.phone && pat.phone.replace(/\D/g, '').includes(qDigits)) ||
          (qDigits.length >= 3 && pat?.whatsapp && pat.whatsapp.replace(/\D/g, '').includes(qDigits));
        if (
          !a.patientName.toLowerCase().includes(q) &&
          !a.appointmentNo.toLowerCase().includes(q) &&
          !a.doctorName.toLowerCase().includes(q) &&
          !(a.remarks || '').toLowerCase().includes(q) &&
          !(a.followUpCallRemarks || '').toLowerCase().includes(q) &&
          !phoneMatch
        ) {
          return false;
        }
      }
      return true;
    });
  }, [followUpRows, fuFilterUrgency, fuFilterDoc, fuFilterDate, fuSearch, patientById]);

  const rxOnlyFollowUps = useMemo(() => {
    const q = fuSearch.trim().toLowerCase();
    return rxFollowUpRows.filter(({ rx, urgency, callDone }) => {
      if (fuFilterUrgency === 'red' && urgency !== 'red') return false;
      if (fuFilterUrgency === 'yellow' && urgency !== 'yellow') return false;
      if (fuFilterUrgency === 'pending' && callDone) return false;
      if (fuFilterUrgency === 'done' && !callDone) return false;
      if (fuFilterDoc !== 'all' && rx.doctorId !== fuFilterDoc) return false;
      if (fuFilterDate && rx.followUpDate !== fuFilterDate) return false;
      if (!q) return true;
      const pat = patientById.get(rx.patientId);
      return `${rx.patientName} ${rx.rxNumber} ${rx.doctorName} ${rx.diagnosis} ${rx.followUpCallRemarks || ''} ${pat?.phone || ''} ${pat?.whatsapp || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [rxFollowUpRows, fuFilterUrgency, fuFilterDoc, fuFilterDate, fuSearch, patientById]);

  const buildRecallListSummary = () => {
    const dueRows = filteredFollowUps.filter((r) => !r.callDone);
    const dueRxRows = rxOnlyFollowUps.filter((r) => !r.callDone);
    const lines: string[] = [
      `📋 *FOLLOW-UP RECALL LIST* (${todayStr()})`,
      `Shri Lakshmi Hospital & Diabetes Specialty Center`,
      `Pending: ${dueRows.length} appointment follow-up(s)${dueRxRows.length > 0 ? ` + ${dueRxRows.length} Rx follow-up(s)` : ''}`,
      '',
    ];
    dueRows.slice(0, 40).forEach(({ appt: a, daysLeft }, idx) => {
      const pat = patientById.get(a.patientId);
      const phone = pat?.whatsapp || pat?.phone || 'No phone';
      const dueTag =
        daysLeft < 0
          ? `Overdue ${Math.abs(daysLeft)}d`
          : daysLeft === 0
            ? 'Due Today'
            : `In ${daysLeft}d`;
      lines.push(`${idx + 1}. ${a.patientName} · ${phone} · ${a.followUpDate} (${dueTag}) · ${a.doctorName}`);
    });
    if (dueRxRows.length > 0) {
      lines.push('', '*From Prescriptions / OPD (No apt linked):*');
      dueRxRows.slice(0, 20).forEach(({ rx, daysLeft }, idx) => {
        const pat = patientById.get(rx.patientId);
        const phone = pat?.whatsapp || pat?.phone || 'No phone';
        const dueTag =
          daysLeft < 0
            ? `Overdue ${Math.abs(daysLeft)}d`
            : daysLeft === 0
              ? 'Due Today'
              : `In ${daysLeft}d`;
        lines.push(`${idx + 1}. ${rx.patientName} · ${phone} · ${rx.followUpDate} (${dueTag}) · ${rx.rxNumber}`);
      });
    }
    return lines.join('\n');
  };

  const handleDirectWhatsAppRecall = (a: Appointment) => {
    const pat = patientById.get(a.patientId);
    const phone = normalizeWaPhone(pat?.whatsapp || pat?.phone);
    const msg = buildFollowUpMessage(a, a.followUpDate || '', a.remarks || '');
    navigator.clipboard?.writeText(msg).catch(() => {});
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify?.(
      phone
        ? `Opened WhatsApp recall for ${a.patientName}.`
        : `Copied recall message for ${a.patientName} (no phone saved).`
    );
  };

  const handleRxWhatsAppRecall = (rx: Prescription) => {
    const pat = patientById.get(rx.patientId);
    const phone = normalizeWaPhone(pat?.whatsapp || pat?.phone);
    const msg = [
      `Hello ${rx.patientName},`,
      `Greetings from Shri Lakshmi Hospital & Diabetes Specialty Center.`,
      `As advised on your prescription ${rx.rxNumber} with ${rx.doctorName} (${rx.date}),`,
      `your follow-up visit is due on ${rx.followUpDate}.`,
      `Please contact reception to book your preferred time slot.`,
    ].join(' ');
    navigator.clipboard?.writeText(msg).catch(() => {});
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify?.(`Opened WhatsApp recall for ${rx.patientName} (${rx.rxNumber}).`);
  };

  const handleCopyRecallList = () => {
    const text = buildRecallListSummary();
    navigator.clipboard?.writeText(text).then(
      () => onNotify?.('Follow-up recall list copied to clipboard.'),
      () => onError?.('Unable to copy recall list.')
    );
  };

  const handleShareRecallListWhatsApp = () => {
    const text = buildRecallListSummary();
    navigator.clipboard?.writeText(text).catch(() => {});
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    onNotify?.('Opened recall summary in WhatsApp.');
  };

  const openCallDoneModal = (a: Appointment) => {
    setCallDoneRx(null);
    setCallDoneAppt(a);
    setCallRemarksDraft(a.followUpCallRemarks || '');
    setCallDoneChecked(a.followUpCallDone !== undefined ? Boolean(a.followUpCallDone) || true : true);
  };

  const openRxCallDoneModal = (rx: Prescription) => {
    setCallDoneAppt(null);
    setCallDoneRx(rx);
    setCallRemarksDraft(rx.followUpCallRemarks || '');
    setCallDoneChecked(rx.followUpCallDone !== undefined ? Boolean(rx.followUpCallDone) || true : true);
  };

  const handleQuickToggleApptCall = async (a: Appointment) => {
    const nextDone = !Boolean(a.followUpCallDone);
    setTogglingCallId(a.id);
    try {
      await persistAppointmentPatch(a.id, {
        followUpCallDone: nextDone,
        followUpCallCompletedAt: nextDone ? todayStr() : '',
        followUpCallBy: nextDone ? staffName : '',
      });
      if (nextDone && !(a.followUpCallRemarks || '').trim()) {
        setInlineRemarkKey(`apt:${a.id}`);
        setInlineRemarkDraft('');
      }
    } finally {
      setTogglingCallId(null);
    }
  };

  const handleQuickToggleRxCall = async (rx: Prescription) => {
    if (!onUpdatePrescription) return;
    const nextDone = !Boolean(rx.followUpCallDone);
    setTogglingCallId(`rx:${rx.id}`);
    try {
      await onUpdatePrescription(rx.id, {
        followUpCallDone: nextDone,
        followUpCallCompletedAt: nextDone ? todayStr() : '',
        followUpCallBy: nextDone ? staffName : '',
      });
      if (nextDone && !(rx.followUpCallRemarks || '').trim()) {
        setInlineRemarkKey(`rx:${rx.id}`);
        setInlineRemarkDraft('');
      }
    } finally {
      setTogglingCallId(null);
    }
  };

  const handleSaveInlineCallRemarks = async (target: { kind: 'apt'; item: Appointment } | { kind: 'rx'; item: Prescription }) => {
    const key = `${target.kind}:${target.item.id}`;
    const cleaned = inlineRemarkDraft.trim().slice(0, 500);
    setSavingInlineRemarkKey(key);
    try {
      if (target.kind === 'apt') {
        await persistAppointmentPatch(target.item.id, {
          followUpCallRemarks: cleaned,
          followUpCallDone: target.item.followUpCallDone ?? true,
          followUpCallCompletedAt: target.item.followUpCallDone
            ? (target.item.followUpCallCompletedAt || todayStr())
            : todayStr(),
          followUpCallBy: target.item.followUpCallBy || staffName,
        });
      } else if (onUpdatePrescription) {
        await onUpdatePrescription(target.item.id, {
          followUpCallRemarks: cleaned,
          followUpCallDone: target.item.followUpCallDone ?? true,
          followUpCallCompletedAt: target.item.followUpCallDone
            ? (target.item.followUpCallCompletedAt || todayStr())
            : todayStr(),
          followUpCallBy: target.item.followUpCallBy || staffName,
        });
      }
      setInlineRemarkKey(null);
      setInlineRemarkDraft('');
    } finally {
      setSavingInlineRemarkKey(null);
    }
  };

  const handleSaveCallDone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callDoneAppt && !callDoneRx) return;
    setSavingCallDone(true);
    const cleaned = callRemarksDraft.trim().slice(0, 500);
    try {
      if (callDoneAppt) {
        setTogglingCallId(callDoneAppt.id);
        await persistAppointmentPatch(callDoneAppt.id, {
          followUpCallDone: callDoneChecked,
          followUpCallCompletedAt: callDoneChecked ? (callDoneAppt.followUpCallCompletedAt || todayStr()) : '',
          followUpCallBy: callDoneChecked ? staffName : '',
          followUpCallRemarks: cleaned,
        });
        setCallDoneAppt(null);
      } else if (callDoneRx && onUpdatePrescription) {
        setTogglingCallId(`rx:${callDoneRx.id}`);
        await onUpdatePrescription(callDoneRx.id, {
          followUpCallDone: callDoneChecked,
          followUpCallCompletedAt: callDoneChecked ? (callDoneRx.followUpCallCompletedAt || todayStr()) : '',
          followUpCallBy: callDoneChecked ? staffName : '',
          followUpCallRemarks: cleaned,
        });
        setCallDoneRx(null);
      }
    } finally {
      setSavingCallDone(false);
      setTogglingCallId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const pat = patients.find((p) => p.id === patientId);
    const doc = doctors.find((d) => d.id === doctorId);
    if (!pat || !doc) return;
    setSaving(true);
    try {
      const sameDayCount = appointments.filter((a) => a.date === date).length;
      const isValidOpBooking = Boolean(eligibleValidOpAppt && useValidOp);
      await onCreate({
        appointmentNo: `APT-${String(appointments.length + 1).padStart(3, '0')}`,
        tokenNo: sameDayCount + 1,
        patientId: pat.id,
        patientName: pat.fullName,
        patientCode: pat.patientCode,
        doctorId: doc.id,
        doctorName: doc.name,
        department: doc.department,
        date,
        timeSlot,
        visitType,
        status: visitType === 'Walk-in' ? 'Waiting' : 'Booked',
        fee: isValidOpBooking ? 0 : doc.fee,
        ...(isValidOpBooking
          ? {
              isValidOp: true,
              validOpRefNo: eligibleValidOpAppt!.appt.appointmentNo,
            }
          : {}),
        notes,
      });
      setModalOpen(false);
      setPatientId('');
      setUseValidOp(false);
      setNotes('');
      onClearInitialPatient?.();
    } finally {
      setSaving(false);
    }
  };

  const openOrderLabModal = (a: Appointment) => {
    setOrderAppt(a);
    setSelectedTestIds([]);
    setCatalogQuery('');
    setCatalogFilter('all');
    setPriority('Routine');
    setOrderPaymentStatus('Pending');
    setOrderPaymentMode('Cash');
    setClinicalNotes('');
  };

  const toggleTestSelection = (id: string) => {
    setSelectedTestIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleOrderBloodTests = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderAppt || !onCreateLabOrder || selectedCatalogItems.length === 0) return;
    setOrderingLab(true);
    try {
      const year = new Date().getFullYear();
      const maxSeq = labOrders.reduce((max, o) => {
        const parts = (o.orderNo || '').split('-');
        const n = Number(parts[parts.length - 1]);
        return Number.isFinite(n) && n > max ? n : max;
      }, labOrders.length);
      const orderNo = `LO-${year}-${String(maxSeq + 1).padStart(3, '0')}`;
      const sampleBarcode = `SB-${Date.now().toString().slice(-6)}`;
      const combinedTestName = selectedCatalogItems
        .map((t) => t.name)
        .join(' + ')
        .slice(0, 395);
      const uniqCategories = Array.from(new Set(selectedCatalogItems.map((t) => t.category).filter(Boolean)));
      const uniqSamples = Array.from(new Set(selectedCatalogItems.map((t) => t.sampleType).filter(Boolean)));
      const combinedParams: LabParameter[] = [];
      for (const t of selectedCatalogItems) {
        const tParams = t.parameters && t.parameters.length > 0
          ? t.parameters
          : [{ name: 'Result', unit: '', refRange: '-', inputType: 'text' as const }];
        for (const p of tParams) {
          if (combinedParams.length >= 120) break;
          combinedParams.push({
            name: p.name,
            unit: p.unit || '',
            refRange: p.refRange || '',
            value: '',
            flag: 'Normal',
            ...(p.inputType ? { inputType: p.inputType } : {}),
            ...(selectedCatalogItems.length > 1 ? { section: t.name } : {}),
          });
        }
      }

      await onCreateLabOrder({
        orderNo,
        patientId: orderAppt.patientId,
        patientName: orderAppt.patientName,
        doctorId: orderAppt.doctorId,
        doctorName: orderAppt.doctorName,
        appointmentId: orderAppt.id,
        testId: selectedCatalogItems.length === 1 ? selectedCatalogItems[0].id : '',
        testName: combinedTestName,
        category: (uniqCategories.join(', ') || 'Diagnostics').slice(0, 118),
        sampleType: (uniqSamples.join(', ') || 'Serum').slice(0, 118),
        sampleBarcode,
        priority,
        clinicalNotes: clinicalNotes.trim() || undefined,
        sampleStatus: 'Pending Collection',
        reportStatus: 'Pending',
        parameters: combinedParams,
        hasCritical: false,
        price: selectedOrderTotal,
        paymentStatus: orderPaymentStatus,
        ...(orderPaymentStatus === 'Paid' ? { paymentMode: orderPaymentMode } : {}),
        orderedDate: orderAppt.date || todayStr(),
      });
      if (orderPaymentStatus === 'Paid' && selectedOrderTotal > 0 && onCreateInvoice) {
        const orderDate = orderAppt.date || todayStr();
        const labMaxSeq = invoices.reduce((max, inv) => {
          const m = (inv.invoiceNo || '').match(/^INV-LAB-(\d+)$/);
          const n = m ? Number(m[1]) : 0;
          return Number.isFinite(n) && n > max ? n : max;
        }, invoices.length);
        const nowMs = Date.now();
        await onCreateInvoice({
          invoiceNo: `INV-LAB-${String(labMaxSeq + 1).padStart(3, '0')}`,
          patientId: orderAppt.patientId,
          patientName: orderAppt.patientName,
          category: 'Laboratory Charges',
          items: [{ name: combinedTestName.slice(0, 160), qty: 1, unitPrice: selectedOrderTotal, gstPercent: 0, amount: selectedOrderTotal }],
          subtotal: selectedOrderTotal,
          discount: 0,
          gstAmount: 0,
          depositApplied: 0,
          totalAmount: selectedOrderTotal,
          paidAmount: selectedOrderTotal,
          balanceDue: 0,
          paymentMode: orderPaymentMode,
          paymentStatus: 'Paid',
          paymentHistory: [
            {
              date: orderDate,
              amount: selectedOrderTotal,
              mode: orderPaymentMode,
              type: 'Initial' as const,
              by: staffName,
              timestampMs: nowMs,
            },
          ],
          cashierName: staffName,
          notes: `Lab Order ${orderNo}`,
          date: orderDate,
        });
      }
      setOrderAppt(null);
      setSelectedTestIds([]);
    } finally {
      setOrderingLab(false);
    }
  };

  const openReportEditor = (order: LabOrder) => {
    const master = labTests.find((t) => t.id === order.testId);
    const params =
      order.parameters && order.parameters.length > 0
        ? order.parameters.map((p) => ({ ...p }))
        : (master?.parameters || [{ name: 'Result', unit: '', refRange: '', value: '' }]).map((p) => ({ ...p }));
    setParamDraft(params);
    setEditRemarks(order.remarks || '');
    setEditSampleStatus(order.sampleStatus);
    setEditPaymentStatus(order.paymentStatus || 'Pending');
    setEditPaymentMode(order.paymentMode ? normalizeBasePaymentMode(order.paymentMode) : 'Cash');
    setEditReportOrder(order);
  };

  const handleSaveReport = async (status: LabOrder['reportStatus']) => {
    if (!editReportOrder || !onUpdateLabOrder) return;
    setSavingReport(true);
    try {
      const cleanParams = paramDraft
        .filter((p) => p.name.trim())
        .slice(0, 120)
        .map((p) => ({
          name: p.name.trim(),
          unit: (p.unit || '').trim(),
          refRange: (p.refRange || '').trim(),
          value: (p.value || '').trim(),
          flag: p.flag || 'Normal',
          ...(p.inputType ? { inputType: p.inputType } : {}),
          ...(p.section ? { section: p.section } : {}),
        }));
      await onUpdateLabOrder(editReportOrder.id, {
        parameters: cleanParams,
        hasCritical: cleanParams.some((p) => p.flag === 'Critical'),
        remarks: editRemarks.trim(),
        sampleStatus: editSampleStatus,
        paymentStatus: editPaymentStatus,
        ...(editPaymentStatus === 'Paid' ? { paymentMode: editPaymentMode } : {}),
        ...(editSampleStatus !== 'Pending Collection'
          ? { collectionDate: editReportOrder.collectionDate || todayStr(), collectedBy: editReportOrder.collectedBy || staffName }
          : {}),
        technicianName: staffName,
        reportStatus: status,
        ...(status === 'Verified' || status === 'Approved' || status === 'Released'
          ? { verifiedBy: staffName }
          : {}),
      });
      const orderPrice = Math.max(0, Number(editReportOrder.price) || 0);
      if (
        editPaymentStatus === 'Paid' &&
        editReportOrder.paymentStatus !== 'Paid' &&
        orderPrice > 0 &&
        onCreateInvoice
      ) {
        const existingLinked = invoices.find(
          (inv) =>
            inv.paymentStatus !== 'Cancelled' &&
            inv.paymentStatus !== 'Refunded' &&
            classifyInvoiceSection(inv.category) === 'Lab' &&
            inv.patientId === editReportOrder.patientId &&
            Boolean(editReportOrder.orderNo && (inv.notes || '').includes(editReportOrder.orderNo))
        );
        if (existingLinked && onRecordInvoicePayment && (Number(existingLinked.balanceDue) || 0) > 0.01) {
          await onRecordInvoicePayment(existingLinked, Number(existingLinked.balanceDue) || orderPrice, editPaymentMode, [
            { mode: editPaymentMode, amount: Number(existingLinked.balanceDue) || orderPrice },
          ]);
        } else if (!existingLinked) {
          const orderDate = editReportOrder.orderedDate || todayStr();
          const labMaxSeq = invoices.reduce((max, inv) => {
            const m = (inv.invoiceNo || '').match(/^INV-LAB-(\d+)$/);
            const n = m ? Number(m[1]) : 0;
            return Number.isFinite(n) && n > max ? n : max;
          }, invoices.length);
          const nowMs = Date.now();
          await onCreateInvoice({
            invoiceNo: `INV-LAB-${String(labMaxSeq + 1).padStart(3, '0')}`,
            patientId: editReportOrder.patientId,
            patientName: editReportOrder.patientName,
            category: 'Laboratory Charges',
            items: [{ name: editReportOrder.testName.slice(0, 160), qty: 1, unitPrice: orderPrice, gstPercent: 0, amount: orderPrice }],
            subtotal: orderPrice,
            discount: 0,
            gstAmount: 0,
            depositApplied: 0,
            totalAmount: orderPrice,
            paidAmount: orderPrice,
            balanceDue: 0,
            paymentMode: editPaymentMode,
            paymentStatus: 'Paid',
            paymentHistory: [
              {
                date: todayStr(),
                amount: orderPrice,
                mode: editPaymentMode,
                type: orderDate === todayStr() ? ('Initial' as const) : ('Due Received' as const),
                by: staffName,
                timestampMs: nowMs,
              },
            ],
            cashierName: staffName,
            notes: `Lab Order ${editReportOrder.orderNo}`,
            date: orderDate,
          });
        }
      }
      setEditReportOrder(null);
    } finally {
      setSavingReport(false);
    }
  };

  const buildBillCandidates = (appt: Appointment, scope: 'visit' | 'all'): BillCandidate[] => {
    const out: BillCandidate[] = [];
    const patInvs = invoices.filter(
      (inv) =>
        inv.patientId === appt.patientId &&
        inv.paymentStatus !== 'Cancelled' &&
        inv.paymentStatus !== 'Refunded' &&
        !isPharmacyInvoice(inv.category) &&
        (scope === 'all' || inv.date === appt.date)
    );
    const isOpCovered = (a: Appointment) => {
      const opInvs = patInvs.filter(
        (inv) => classifyInvoiceSection(inv.category) === 'OP' && inv.date === a.date
      );
      if (opInvs.length === 0) return false;
      if (opInvs.some((inv) => a.appointmentNo && (inv.notes || '').includes(a.appointmentNo))) return true;
      const sameDateAppts = appointments.filter(
        (x) =>
          x.patientId === appt.patientId &&
          x.date === a.date &&
          x.status !== 'Cancelled' &&
          x.status !== 'No Show'
      );
      return sameDateAppts.length === 1 && opInvs.some((inv) => !/APT-\d+/.test(inv.notes || ''));
    };

    // 1. Existing hospital invoices (OP / Lab / Proc-Bed — Pharmacy excluded)
    patInvs.forEach((inv) => {
      const sec = classifyInvoiceSection(inv.category);
      out.push({
        key: `inv:${inv.id}`,
        section: sec,
        date: inv.date,
        refNo: inv.invoiceNo,
        description: `${inv.category} Invoice (${inv.paymentStatus})`,
        amount: Number(inv.totalAmount) || 0,
        paid: Number(inv.paidAmount) || 0,
        defaultChecked: true,
      });
    });

    // 2. OP Consultation Fees (only unchecked when an OP invoice actually covers this consultation)
    const patAppts = appointments.filter(
      (a) =>
        a.patientId === appt.patientId &&
        a.status !== 'Cancelled' &&
        a.status !== 'No Show' &&
        (scope === 'all' || a.id === appt.id || a.date === appt.date)
    );
    patAppts.forEach((a) => {
      const covered = isOpCovered(a);
      const feeAmt = Math.max(0, Number(a.fee) || 0);
      const apptPaidRaw = Math.max(0, Number(a.paidAmount) || 0);
      const apptOpPaid = covered ? 0 : Number(Math.min(feeAmt, apptPaidRaw).toFixed(2));
      out.push({
        key: `op:${a.id}`,
        section: 'OP',
        date: a.date,
        refNo: a.appointmentNo,
        description: `OP Consultation · ${a.doctorName} (${a.isValidOp ? 'Valid OP' : a.visitType || 'OPD'})`,
        amount: feeAmt,
        paid: apptOpPaid,
        defaultChecked: !covered,
        note: covered
          ? 'OP invoice exists for this visit (unchecked to avoid double billing)'
          : a.isValidOp
            ? `Valid OP (₹0 fee${a.validOpRefNo ? `, ref ${a.validOpRefNo}` : ''})`
            : a.paymentStatus === 'Partial' && (a.balanceDue ?? 0) > 0.01
              ? `Partial due remaining: ${formatCurrency(a.balanceDue ?? 0)}`
              : undefined,
      });
    });

    // 3. IP Admissions & Ward Charges (only covered by Admission & Bed Charges invoices, never Procedure/Dressing)
    const patAdms = admissions.filter(
      (adm) =>
        adm.patientId === appt.patientId &&
        (scope === 'all' || adm.admissionDate === appt.date || adm.status === 'Admitted')
    );
    patAdms.forEach((adm) => {
      const days = calcStayDays(adm.admissionDate, adm.dischargeDate);
      const daily = Number(adm.dailyCharges) || 0;
      const deposit = Number(adm.depositAmount) || 0;
      const amount = daily * days;
      const covered = patInvs.some((inv) => {
        if (inv.category !== 'Admission & Bed Charges') return false;
        const notes = inv.notes || '';
        if (adm.admissionNo && notes.includes(adm.admissionNo)) return true;
        return !/ADM-\d+/.test(notes) && inv.date >= adm.admissionDate;
      });
      out.push({
        key: `ip:${adm.id}`,
        section: 'IP',
        date: adm.admissionDate,
        refNo: adm.admissionNo,
        description: `IP Stay · ${adm.wardName || 'Ward'} Bed ${adm.bedNo} (${days} day${days > 1 ? 's' : ''} × ${formatCurrency(daily)})`,
        amount,
        paid: deposit,
        defaultChecked: !covered,
        note: covered ? 'Bed/IP invoice exists (unchecked to avoid double billing)' : deposit > 0 ? `Includes deposit ${formatCurrency(deposit)}` : undefined,
      });
    });

    // 4. Lab Orders (Blood Tests / Packages) — only mark covered if an invoice references THIS order (or matching legacy item name)
    const patLabs = labOrders.filter(
      (o) =>
        o.patientId === appt.patientId &&
        o.reportStatus !== 'Cancelled' &&
        (scope === 'all' || o.appointmentId === appt.id || o.orderedDate === appt.date)
    );
    patLabs.forEach((o) => {
      const labAmt = Math.max(0, Number(o.price) || 0);
      const covered = patInvs.some((inv) => {
        if (classifyInvoiceSection(inv.category) !== 'Lab') return false;
        const notes = inv.notes || '';
        if (o.orderNo && notes.includes(o.orderNo)) return true;
        const hasAnyOrderRef = /LO-\d{4}-\d+/.test(notes);
        if (!hasAnyOrderRef && inv.date === o.orderedDate) {
          const itemMatches = (inv.items || []).some(
            (it) => it.name && o.testName && it.name.trim().toLowerCase() === o.testName.trim().toLowerCase()
          );
          if (itemMatches) return true;
        }
        return false;
      });
      const labPaid = o.paymentStatus === 'Paid' ? labAmt : 0;
      out.push({
        key: `lab:${o.id}`,
        section: 'Lab',
        date: o.orderedDate,
        refNo: o.orderNo,
        description: `Lab: ${o.testName}`,
        amount: labAmt,
        paid: labPaid,
        defaultChecked: !covered,
        note: covered
          ? 'Lab invoice exists for this order (unchecked to avoid double billing)'
          : o.paymentStatus !== 'Paid' && labAmt > 0
            ? 'Pending payment'
            : undefined,
      });
    });

    return out;
  };

  const billCandidates = useMemo(() => {
    if (!billAppt) return [];
    return buildBillCandidates(billAppt, billScope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billAppt, billScope, appointments, admissions, labOrders, invoices]);

  const openConsolidatedBillModal = (a: Appointment, scope: 'visit' | 'all' = 'all') => {
    setBillAppt(a);
    setLastSavedBillMsg(null);
    setBillScope(scope);
    const items = buildBillCandidates(a, scope);
    const nextSel: Record<string, boolean> = {};
    items.forEach((it) => {
      nextSel[it.key] = it.defaultChecked;
    });
    setBillSelection(nextSel);
    setOpDiscountMode('amount');
    setOpDiscountValue(a.opDiscount ?? 0);
    setLabDiscountMode('amount');
    setLabDiscountValue(a.labDiscount ?? 0);
    setProcBedDiscountMode('amount');
    setProcBedDiscountValue(a.procBedDiscount ?? 0);

    // If a partial due is kept on this bill, default the payment input ONLY to the remaining due to collect.
    const checkedItems = items.filter((it) => it.defaultChecked);
    const grossSum = checkedItems.reduce((s, it) => s + it.amount, 0);
    const opSub = checkedItems.filter((it) => it.section === 'OP').reduce((s, it) => s + it.amount, 0);
    const labSub = checkedItems.filter((it) => it.section === 'Lab').reduce((s, it) => s + it.amount, 0);
    const procSub = checkedItems.filter((it) => it.section === 'Proc/Bed' || it.section === 'IP').reduce((s, it) => s + it.amount, 0);
    const totalDisc =
      computeDiscountAmount(opSub, 'amount', a.opDiscount ?? 0) +
      computeDiscountAmount(labSub, 'amount', a.labDiscount ?? 0) +
      computeDiscountAmount(procSub, 'amount', a.procBedDiscount ?? 0);
    const paidSum = checkedItems.reduce((s, it) => s + it.paid, 0);
    const remainingDue = Math.max(0, Number((Math.max(0, grossSum - totalDisc) - paidSum).toFixed(2)));
    const baseMode: PaymentModeChoice = normalizeBasePaymentMode(a.paymentMode);

    if (remainingDue > 0.01) {
      // Never auto-fill Paid for unpaid/new/second bills; show remaining due clearly until staff enters a payment.
      setBillPaymentState({
        mode: baseMode,
        statusChoice: 'Due',
        received: '',
        split: EMPTY_SPLIT,
      });
    } else if (remainingDue <= 0.01 && (a.paidAmount ?? 0) > 0) {
      setBillPaymentState({
        mode: baseMode,
        statusChoice: 'Paid',
        received: '',
        split: EMPTY_SPLIT,
      });
    } else {
      setBillPaymentState(paymentStateFromAppointment(a));
    }
  };

  const switchBillScope = (scope: 'visit' | 'all') => {
    setBillScope(scope);
    if (!billAppt) return;
    const items = buildBillCandidates(billAppt, scope);
    const nextSel: Record<string, boolean> = {};
    items.forEach((it) => {
      nextSel[it.key] = it.defaultChecked;
    });
    setBillSelection(nextSel);
  };

  const selectedBillLines = useMemo(
    () => billCandidates.filter((c) => billSelection[c.key]),
    [billCandidates, billSelection]
  );

  const opSubtotal = useMemo(
    () => selectedBillLines.filter((c) => c.section === 'OP').reduce((s, c) => s + c.amount, 0),
    [selectedBillLines]
  );
  const labSubtotal = useMemo(
    () => selectedBillLines.filter((c) => c.section === 'Lab').reduce((s, c) => s + c.amount, 0),
    [selectedBillLines]
  );
  const procBedSubtotal = useMemo(
    () => selectedBillLines.filter((c) => c.section === 'Proc/Bed' || c.section === 'IP').reduce((s, c) => s + c.amount, 0),
    [selectedBillLines]
  );

  const billSubtotal = useMemo(
    () => selectedBillLines.reduce((s, c) => s + c.amount, 0),
    [selectedBillLines]
  );

  const opDiscountAmt = computeDiscountAmount(opSubtotal, opDiscountMode, opDiscountValue);
  const labDiscountAmt = computeDiscountAmount(labSubtotal, labDiscountMode, labDiscountValue);
  const procBedDiscountAmt = computeDiscountAmount(procBedSubtotal, procBedDiscountMode, procBedDiscountValue);
  const billDiscountAmt = Number((opDiscountAmt + labDiscountAmt + procBedDiscountAmt).toFixed(2));
  const billNetTotal = Math.max(0, Number((billSubtotal - billDiscountAmt).toFixed(2)));
  const billAlreadyPaid = useMemo(
    () => selectedBillLines.reduce((s, c) => s + c.paid, 0),
    [selectedBillLines]
  );
  const billPayableNow = Math.max(0, Number((billNetTotal - billAlreadyPaid).toFixed(2)));
  const billResolved = useMemo(
    () => resolvePaymentSummary(billPayableNow, billPaymentState),
    [billPayableNow, billPaymentState]
  );

  const consolidatedBillData: ConsolidatedBillData | null = useMemo(() => {
    if (!billAppt) return null;
    const pat = patientById.get(billAppt.patientId);
    const chosen = selectedBillLines;
    return {
      patientName: billAppt.patientName,
      patientCode: pat?.patientCode || billAppt.patientCode,
      uhid: pat?.uhid,
      phone: pat?.phone,
      doctorName: billAppt.doctorName,
      scopeLabel: billScope === 'visit' ? `Visit Date: ${billAppt.date}` : 'All OP / Lab / Proc-Bed Records',
      billDate: todayStr(),
      lines: chosen.map(({ section, date: dt, refNo, description, amount, paid }) => ({
        section,
        date: dt,
        refNo,
        description,
        amount,
        paid,
      })),
      sectionDiscounts: {
        op: {
          subtotal: opSubtotal,
          discount: opDiscountAmt,
          label: formatDiscountLabel(opDiscountMode, opDiscountValue) || undefined,
          net: Math.max(0, Number((opSubtotal - opDiscountAmt).toFixed(2))),
        },
        lab: {
          subtotal: labSubtotal,
          discount: labDiscountAmt,
          label: formatDiscountLabel(labDiscountMode, labDiscountValue) || undefined,
          net: Math.max(0, Number((labSubtotal - labDiscountAmt).toFixed(2))),
        },
        procBed: {
          subtotal: procBedSubtotal,
          discount: procBedDiscountAmt,
          label: formatDiscountLabel(procBedDiscountMode, procBedDiscountValue) || undefined,
          net: Math.max(0, Number((procBedSubtotal - procBedDiscountAmt).toFixed(2))),
        },
      },
      subtotal: billSubtotal,
      discount: billDiscountAmt,
      totalAmount: billNetTotal,
      totalPaid: billAlreadyPaid,
      amountReceived: billResolved.paidNow,
      paymentMode: billResolved.paymentModeLabel,
      splitPayments: billResolved.splitPayments.length > 0 ? billResolved.splitPayments : undefined,
      balanceDue: billResolved.dueAfter,
    };
  }, [
    billAppt,
    selectedBillLines,
    billScope,
    patientById,
    opSubtotal,
    labSubtotal,
    procBedSubtotal,
    opDiscountAmt,
    labDiscountAmt,
    procBedDiscountAmt,
    opDiscountMode,
    opDiscountValue,
    labDiscountMode,
    labDiscountValue,
    procBedDiscountMode,
    procBedDiscountValue,
    billSubtotal,
    billDiscountAmt,
    billNetTotal,
    billAlreadyPaid,
    billResolved,
  ]);

  const handleSaveBillPayment = async () => {
    if (!billAppt || !onUpdateAppointmentPayment) return;
    setSavingBillPayment(true);
    try {
      const paidNowTotal = Math.max(0, Number(billResolved.paidNow) || 0);
      const nextDueTotal = billResolved.dueAfter <= 0.01 ? 0 : Number(billResolved.dueAfter.toFixed(2));

      // Build a consumable queue of payment mode chunks so split payments are accurately distributed without double-counting
      const paymentQueue: DueSplitResolvedEntry[] =
        billResolved.paymentModeLabel === 'Split'
          ? billResolved.splitPayments
              .filter((sp) => sp.mode !== 'Credit' && sp.amount > 0)
              .map((sp) => ({
                mode: sp.mode as DueSplitResolvedEntry['mode'],
                amount: Number(sp.amount),
              }))
          : paidNowTotal > 0
            ? [
                {
                  mode: normalizeBasePaymentMode(billResolved.paymentModeLabel) as DueSplitResolvedEntry['mode'],
                  amount: paidNowTotal,
                },
              ]
            : [];

      const takePayment = (needed: number): { total: number; splits: DueSplitResolvedEntry[]; modeLabel: string } => {
        let left = Math.max(0, Number(needed.toFixed(2)));
        const taken: DueSplitResolvedEntry[] = [];
        for (const chunk of paymentQueue) {
          if (left <= 0.001) break;
          if (chunk.amount <= 0.001) continue;
          const use = Number(Math.min(left, chunk.amount).toFixed(2));
          if (use <= 0) continue;
          taken.push({ mode: chunk.mode, amount: use });
          chunk.amount = Number((chunk.amount - use).toFixed(2));
          left = Number((left - use).toFixed(2));
        }
        const total = Number(taken.reduce((s, t) => s + t.amount, 0).toFixed(2));
        const modeLabel =
          taken.length > 1 ? 'Split' : taken.length === 1 ? taken[0].mode : billResolved.paymentModeLabel;
        return { total, splits: taken, modeLabel };
      };

      const selectedOpLine = selectedBillLines.find((l) => l.key === `op:${billAppt.id}`);
      const opNetFee = selectedOpLine
        ? Math.max(0, Number((selectedOpLine.amount - opDiscountAmt).toFixed(2)))
        : Math.max(0, Number(((Number(billAppt.fee) || 0) - opDiscountAmt).toFixed(2)));
      const prevApptOpPaid = Math.min(
        opNetFee > 0 ? opNetFee : Math.max(0, Number(billAppt.paidAmount) || 0),
        Math.max(0, Number(billAppt.paidAmount) || 0)
      );
      const opRemaining = selectedOpLine ? Math.max(0, Number((opNetFee - prevApptOpPaid).toFixed(2))) : 0;

      // 1. Allocate to OP consultation fee first
      const opAlloc = paidNowTotal > 0 && opRemaining > 0 ? takePayment(opRemaining) : { total: 0, splits: [], modeLabel: billAppt.paymentMode || billResolved.paymentModeLabel };
      const nextApptPaid = Number((prevApptOpPaid + opAlloc.total).toFixed(2));
      const nextOpDueRaw = Math.max(0, Number((opNetFee - nextApptPaid).toFixed(2)));
      const nextOpDue = nextOpDueRaw <= 0.01 ? 0 : nextOpDueRaw;
      const nextOpStatus: 'Paid' | 'Partial' | 'Pending' =
        nextOpDue <= 0.01 ? 'Paid' : nextApptPaid > 0 ? 'Partial' : 'Pending';

      // 2. Allocate directly to selected unpaid invoices (Procedure/Dressing, Bed, Lab invoices)
      const selectedUnpaidInvoices = selectedBillLines
        .filter((l) => l.key.startsWith('inv:'))
        .map((l) => invoices.find((inv) => inv.id === l.key.slice(4)))
        .filter((inv): inv is Invoice => Boolean(inv && (Number(inv.balanceDue) || 0) > 0.01));

      if (onRecordInvoicePayment) {
        for (const inv of selectedUnpaidInvoices) {
          const invDue = Math.max(0, Number((inv.totalAmount - inv.paidAmount).toFixed(2)));
          if (invDue <= 0.01) continue;
          const alloc = takePayment(invDue);
          if (alloc.total > 0) {
            await onRecordInvoicePayment(inv, alloc.total, alloc.modeLabel, alloc.splits);
          }
        }
      }

      // 3. Allocate directly to selected unpaid lab orders — ALWAYS create/update a linked Laboratory Charges invoice with exact paymentMode & splitPayments
      const selectedUnpaidLabOrders = selectedBillLines
        .filter((l) => l.key.startsWith('lab:'))
        .map((l) => labOrders.find((o) => o.id === l.key.slice(4)))
        .filter((o): o is LabOrder => Boolean(o && o.paymentStatus !== 'Paid' && (Number(o.price) || 0) > 0));

      const labMaxSeqBase = invoices.reduce((max, inv) => {
        const m = (inv.invoiceNo || '').match(/^INV-LAB-(\d+)$/);
        const n = m ? Number(m[1]) : 0;
        return Number.isFinite(n) && n > max ? n : max;
      }, invoices.length);
      let createdLabInvOffset = 0;
      let labDiscLeft = Math.max(0, Number(labDiscountAmt) || 0);
      for (const order of selectedUnpaidLabOrders) {
        const rawPrice = Math.max(0, Number(order.price) || 0);
        const discForOrder = Math.min(rawPrice, labDiscLeft);
        labDiscLeft = Number((labDiscLeft - discForOrder).toFixed(2));
        const orderPayable = Math.max(0, Number((rawPrice - discForOrder).toFixed(2)));
        const alloc = takePayment(orderPayable);
        const settled = orderPayable <= 0.01 || alloc.total >= orderPayable - 0.01;
        const existingLinked = invoices.find(
          (inv) =>
            inv.paymentStatus !== 'Cancelled' &&
            inv.paymentStatus !== 'Refunded' &&
            classifyInvoiceSection(inv.category) === 'Lab' &&
            inv.patientId === order.patientId &&
            Boolean(order.orderNo && (inv.notes || '').includes(order.orderNo))
        );

        if (alloc.total > 0) {
          if (existingLinked && onRecordInvoicePayment) {
            await onRecordInvoicePayment(existingLinked, alloc.total, alloc.modeLabel, alloc.splits);
          } else if (!existingLinked && onCreateInvoice) {
            const invNo = `INV-LAB-${String(labMaxSeqBase + 1 + createdLabInvOffset).padStart(3, '0')}`;
            createdLabInvOffset += 1;
            const balRaw = Math.max(0, Number((orderPayable - alloc.total).toFixed(2)));
            const bal = balRaw <= 0.01 ? 0 : balRaw;
            const nowMs = Date.now();
            const orderDate = order.orderedDate || todayStr();
            const txType = orderDate === todayStr() ? ('Initial' as const) : ('Due Received' as const);
            await onCreateInvoice({
              invoiceNo: invNo,
              patientId: order.patientId,
              patientName: order.patientName,
              category: 'Laboratory Charges',
              items: [{ name: order.testName.slice(0, 160), qty: 1, unitPrice: rawPrice, gstPercent: 0, amount: rawPrice }],
              subtotal: rawPrice,
              discount: discForOrder,
              gstAmount: 0,
              depositApplied: 0,
              totalAmount: orderPayable,
              paidAmount: alloc.total,
              balanceDue: bal,
              paymentMode: alloc.modeLabel,
              ...(alloc.splits.length > 1 || bal > 0.01
                ? {
                    splitPayments: [
                      ...alloc.splits.map((sp) => ({ mode: sp.mode, amount: sp.amount })),
                      ...(bal > 0.01 ? [{ mode: 'Credit' as const, amount: bal }] : []),
                    ],
                  }
                : {}),
              paymentStatus: bal <= 0.01 ? 'Paid' : 'Partial',
              paymentHistory: alloc.splits.map((sp) => ({
                date: todayStr(),
                amount: sp.amount,
                mode: sp.mode,
                type: txType,
                by: staffName,
                timestampMs: nowMs,
              })),
              cashierName: staffName,
              notes: `Lab Order ${order.orderNo}`,
              date: orderDate,
            });
          }
        }
        if (settled && onUpdateLabOrder && (orderPayable <= 0.01 || alloc.total > 0)) {
          await onUpdateLabOrder(order.id, {
            paymentStatus: 'Paid',
            paymentMode: alloc.total > 0 ? alloc.modeLabel : normalizeBasePaymentMode(order.paymentMode || 'Cash'),
          });
        }
      }

      // 4. Update the appointment's own OP payment status & consolidated discounts (without dumping invoice/lab payments into appt.paidAmount)
      const apptSplitPayload =
        opAlloc.total > 0 && (opAlloc.splits.length > 1 || nextOpDue > 0.01)
          ? [
              ...opAlloc.splits.map((sp) => ({ mode: sp.mode, amount: sp.amount })),
              ...(nextOpDue > 0.01 ? [{ mode: 'Credit' as const, amount: nextOpDue }] : []),
            ]
          : undefined;
      await onUpdateAppointmentPayment(billAppt.id, {
        opDiscount: opDiscountAmt,
        labDiscount: labDiscountAmt,
        procBedDiscount: procBedDiscountAmt,
        discount: billDiscountAmt,
        discountType: 'amount',
        discountValue: billDiscountAmt,
        paidAmount: nextApptPaid,
        balanceDue: nextOpDue,
        paymentMode:
          opAlloc.total === 0 && billAppt.paymentMode
            ? billAppt.paymentMode
            : opAlloc.total > 0
              ? opAlloc.modeLabel
              : billResolved.paymentModeLabel,
        paymentStatus: nextOpStatus,
        ...(apptSplitPayload ? { splitPayments: apptSplitPayload } : {}),
      });

      if (consolidatedBillData) {
        const pat = patientById.get(billAppt.patientId);
        const msgText = buildBillPaymentWhatsAppMessage(
          consolidatedBillData,
          paidNowTotal,
          nextDueTotal,
          billResolved.paymentModeLabel
        );
        setLastSavedBillMsg({
          appointmentId: billAppt.id,
          patientName: billAppt.patientName,
          phone: normalizeWaPhone(pat?.whatsapp || pat?.phone),
          text: msgText,
        });
      }
      // Keep local billAppt state fresh so repeated clicks don't double-add the same payment
      setBillAppt((prev) =>
        prev
          ? {
              ...prev,
              opDiscount: opDiscountAmt,
              labDiscount: labDiscountAmt,
              procBedDiscount: procBedDiscountAmt,
              discount: billDiscountAmt,
              paidAmount: nextApptPaid,
              balanceDue: nextOpDue,
              paymentStatus: nextOpStatus,
            }
          : null
      );
      if (nextDueTotal <= 0.01) {
        setBillPaymentState((prev) => ({ ...prev, received: '', statusChoice: 'Paid', split: EMPTY_SPLIT }));
      } else {
        setBillPaymentState((prev) => ({ ...prev, received: '', statusChoice: 'Due', split: EMPTY_SPLIT }));
      }
    } finally {
      setSavingBillPayment(false);
    }
  };

  const handleSendBillWhatsApp = (override?: { phone: string; text: string; patientName: string }) => {
    const target = override || (consolidatedBillData && billAppt
      ? {
          phone: normalizeWaPhone(patientById.get(billAppt.patientId)?.whatsapp || patientById.get(billAppt.patientId)?.phone),
          text: buildBillPaymentWhatsAppMessage(
            consolidatedBillData,
            billResolved.paidNow,
            billResolved.dueAfter,
            billResolved.paymentModeLabel
          ),
          patientName: billAppt.patientName,
        }
      : null);
    if (!target) return;
    navigator.clipboard?.writeText(target.text).catch(() => {});
    const url = target.phone
      ? `https://wa.me/${target.phone}?text=${encodeURIComponent(target.text)}`
      : `https://wa.me/?text=${encodeURIComponent(target.text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify?.(
      target.phone
        ? `Opened WhatsApp payment receipt for ${target.patientName}.`
        : `Copied payment receipt for ${target.patientName} (no phone saved).`
    );
  };

  // Unified Hospital Dues (strictly excludes Pharmacy Charges)
  const hospitalDueRows = useMemo(() => {
    const rows: (
      | { key: string; kind: 'invoice'; group: 'lab' | 'op' | 'ip'; invoice: Invoice; refNo: string; patientId: string; patientName: string; date: string; category: string; detail: string; total: number; paid: number; due: number }
      | { key: string; kind: 'appointment'; group: 'op'; appt: Appointment; refNo: string; patientId: string; patientName: string; date: string; category: string; detail: string; total: number; paid: number; due: number }
      | { key: string; kind: 'lab_order'; group: 'lab'; order: LabOrder; refNo: string; patientId: string; patientName: string; date: string; category: string; detail: string; total: number; paid: number; due: number }
    )[] = [];

    const invoicedLabOrderRefs = new Set<string>();
    for (const inv of invoices) {
      if (inv.category === 'Pharmacy Charges') continue;
      if (inv.paymentStatus === 'Cancelled' || inv.paymentStatus === 'Refunded') continue;
      if (inv.notes) {
        const matches = inv.notes.match(/LO-\d{4}-\d+/g);
        if (matches) matches.forEach((m) => invoicedLabOrderRefs.add(m));
      }
      const due = Number(inv.balanceDue ?? Math.max(0, (inv.totalAmount || 0) - (inv.paidAmount || 0)));
      if (due <= 0.01) continue;
      const cat = (inv.category || '').toLowerCase();
      const group: 'lab' | 'op' | 'ip' = cat.includes('lab')
        ? 'lab'
        : cat.includes('consult') || cat.includes('opd')
          ? 'op'
          : 'ip';
      rows.push({
        key: `inv_${inv.id}`,
        kind: 'invoice',
        group,
        invoice: inv,
        refNo: inv.invoiceNo,
        patientId: inv.patientId,
        patientName: inv.patientName,
        date: inv.date,
        category: inv.category,
        detail: inv.items?.map((i) => i.name).join(', ') || inv.notes || '',
        total: inv.totalAmount || 0,
        paid: inv.paidAmount || 0,
        due,
      });
    }

    for (const lo of labOrders) {
      if (lo.paymentStatus === 'Paid' || lo.reportStatus === 'Cancelled') continue;
      if (invoicedLabOrderRefs.has(lo.orderNo)) continue;
      const price = Number(lo.price || 0);
      if (price <= 0) continue;
      rows.push({
        key: `lo_${lo.id}`,
        kind: 'lab_order',
        group: 'lab',
        order: lo,
        refNo: lo.orderNo,
        patientId: lo.patientId,
        patientName: lo.patientName,
        date: lo.orderedDate,
        category: 'Laboratory Charges',
        detail: lo.testName,
        total: price,
        paid: 0,
        due: price,
      });
    }

    for (const a of appointments) {
      if (a.status === 'Cancelled' || a.status === 'No Show') continue;
      const due = Number(a.balanceDue || 0);
      if (due <= 0.01) continue;
      rows.push({
        key: `apt_${a.id}`,
        kind: 'appointment',
        group: 'op',
        appt: a,
        refNo: a.appointmentNo,
        patientId: a.patientId,
        patientName: a.patientName,
        date: a.date,
        category: 'OP / Appointment',
        detail: `${a.doctorName}${a.notes ? ` · ${a.notes}` : ''}`,
        total: Math.max(due + (a.paidAmount || 0), (a.fee || 0) - (a.discount || 0)),
        paid: a.paidAmount || 0,
        due,
      });
    }

    return rows.sort((x, y) => (y.date || '').localeCompare(x.date || '') || y.due - x.due);
  }, [invoices, labOrders, appointments]);

  const duesSummary = useMemo(() => {
    let total = 0;
    let lab = 0;
    let op = 0;
    let ip = 0;
    for (const r of hospitalDueRows) {
      total += r.due;
      if (r.group === 'lab') lab += r.due;
      else if (r.group === 'op') op += r.due;
      else ip += r.due;
    }
    return {
      count: hospitalDueRows.length,
      total: Number(total.toFixed(2)),
      lab: Number(lab.toFixed(2)),
      op: Number(op.toFixed(2)),
      ip: Number(ip.toFixed(2)),
    };
  }, [hospitalDueRows]);

  const filteredHospitalDues = useMemo(() => {
    const q = duesSearch.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return hospitalDueRows.filter((r) => {
      if (duesFilter !== 'all' && r.group !== duesFilter) return false;
      if (!q) return true;
      const pat = patientById.get(r.patientId);
      const hay = `${r.patientName} ${r.refNo} ${r.category} ${r.detail} ${r.date} ${pat?.phone || ''} ${pat?.whatsapp || ''}`.toLowerCase();
      if (hay.includes(q)) return true;
      if (digits.length >= 3 && [pat?.phone, pat?.whatsapp].some((ph) => (ph || '').replace(/\D/g, '').includes(digits))) return true;
      return false;
    });
  }, [hospitalDueRows, duesFilter, duesSearch, patientById]);

  const buildDuesListSummary = () => {
    const lines = [
      `💰 *HOSPITAL PENDING DUES LIST* (${todayStr()})`,
      `Shri Lakshmi Hospital & Diabetes Specialty Center`,
      `Total Pending: ₹${duesSummary.total.toLocaleString('en-IN')} (${filteredHospitalDues.length} item(s))`,
      `Lab: ₹${duesSummary.lab.toLocaleString('en-IN')} · OP: ₹${duesSummary.op.toLocaleString('en-IN')} · Proc/Bed: ₹${duesSummary.ip.toLocaleString('en-IN')}`,
      '',
    ];
    filteredHospitalDues.slice(0, 40).forEach((r, idx) => {
      const pat = patientById.get(r.patientId);
      const phone = pat?.whatsapp || pat?.phone || 'No phone';
      lines.push(`${idx + 1}. ${r.patientName} · ${phone} · ${r.refNo} (${r.category}) · Due ₹${r.due.toLocaleString('en-IN')}`);
    });
    return lines.join('\n');
  };

  const handleDueWhatsAppReminder = (row: (typeof hospitalDueRows)[number]) => {
    const pat = patientById.get(row.patientId);
    const phone = normalizeWaPhone(pat?.whatsapp || pat?.phone);
    const msg = [
      `*Shri Lakshmi Hospital & Diabetes Specialty Center*`,
      `Hello ${row.patientName},`,
      `This is a polite reminder regarding your pending balance for ${row.category} (${row.refNo}, dated ${row.date}).`,
      `Total Amount: ₹${Number(row.total.toFixed(2)).toLocaleString('en-IN')}`,
      ...(row.paid > 0 ? [`Paid: ₹${Number(row.paid.toFixed(2)).toLocaleString('en-IN')}`] : []),
      `*Pending Balance Due: ₹${Number(row.due.toFixed(2)).toLocaleString('en-IN')}*`,
      `Please contact hospital reception or pay at the counter at your convenience. Thank you!`,
    ].join('\n');
    navigator.clipboard?.writeText(msg).catch(() => {});
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify?.(`Opened WhatsApp due reminder for ${row.patientName}.`);
  };

  const handleConfirmCollectDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectDueTarget || savingCollectDue) return;
    const resolvedDue = resolveDueCollection(collectDueTarget.due, collectDueState);
    if (resolvedDue.collected <= 0) {
      onError?.('Enter a valid amount greater than 0.');
      return;
    }
    if (resolvedDue.isOver) {
      onError?.(`Amount cannot exceed the pending due of ${formatCurrency(collectDueTarget.due)}.`);
      return;
    }
    const amt = Number(Math.min(collectDueTarget.due, resolvedDue.collected).toFixed(2));
    const modeLabel = resolvedDue.modeLabel;
    const splitEntries = resolvedDue.splitEntries;
    const splitPayload =
      resolvedDue.modeLabel === 'Split' || resolvedDue.remaining > 0.01
        ? [
            ...splitEntries.map((sp) => ({ mode: sp.mode, amount: sp.amount })),
            ...(resolvedDue.remaining > 0.01 ? [{ mode: 'Credit' as const, amount: resolvedDue.remaining }] : []),
          ]
        : undefined;
    setSavingCollectDue(true);
    try {
      if (collectDueTarget.kind === 'invoice') {
        if (onRecordInvoicePayment) {
          await onRecordInvoicePayment(collectDueTarget.invoice, amt, modeLabel, splitEntries);
        }
      } else if (collectDueTarget.kind === 'appointment') {
        if (onUpdateAppointmentPayment) {
          const prevPaid = Math.max(0, Number(collectDueTarget.appt.paidAmount) || 0);
          const prevDue = Math.max(0, Number(collectDueTarget.appt.balanceDue) || 0);
          const nextPaid = Number((prevPaid + amt).toFixed(2));
          const rawNextDue = Math.max(0, Number((prevDue - amt).toFixed(2)));
          const nextDue = rawNextDue <= 0.01 ? 0 : rawNextDue;
          await onUpdateAppointmentPayment(collectDueTarget.appt.id, {
            paidAmount: nextPaid,
            balanceDue: nextDue,
            paymentMode: modeLabel,
            paymentStatus: nextDue <= 0.01 ? 'Paid' : 'Partial',
            ...(splitPayload ? { splitPayments: splitPayload } : {}),
          });
          // Mark linked unpaid lab orders Paid if this collection settles the consolidated balance
          if (nextDue <= 0.01 && onUpdateLabOrder) {
            const linkedLabs = labOrders.filter(
              (lo) =>
                lo.patientId === collectDueTarget.appt.patientId &&
                lo.reportStatus !== 'Cancelled' &&
                lo.paymentStatus !== 'Paid' &&
                (lo.appointmentId === collectDueTarget.appt.id || lo.orderedDate === collectDueTarget.appt.date)
            );
            const unpaidLabTotal = linkedLabs.reduce((s, l) => s + (Number(l.price) || 0), 0);
            const apptNetFee = Math.max(0, (Number(collectDueTarget.appt.fee) || 0) - (Number(collectDueTarget.appt.opDiscount) || 0));
            if (linkedLabs.length > 0 && nextPaid >= apptNetFee + unpaidLabTotal - (Number(collectDueTarget.appt.labDiscount) || 0) - 0.01) {
              for (const lo of linkedLabs) {
                await onUpdateLabOrder(lo.id, { paymentStatus: 'Paid' });
              }
            }
          }
        }
      } else if (collectDueTarget.kind === 'lab_order') {
        const order = collectDueTarget.order;
        const paidNow = Number(Math.min(order.price, amt).toFixed(2));
        const rawBal = Math.max(0, Number((order.price - paidNow).toFixed(2)));
        const bal = rawBal <= 0.01 ? 0 : rawBal;
        const existingLinked = invoices.find(
          (inv) =>
            inv.paymentStatus !== 'Cancelled' &&
            inv.paymentStatus !== 'Refunded' &&
            classifyInvoiceSection(inv.category) === 'Lab' &&
            inv.patientId === order.patientId &&
            Boolean(order.orderNo && (inv.notes || '').includes(order.orderNo))
        );
        if (existingLinked && onRecordInvoicePayment) {
          await onRecordInvoicePayment(existingLinked, paidNow, modeLabel, splitEntries);
        } else if (!existingLinked && onCreateInvoice) {
          const labMaxSeq = invoices.reduce((max, inv) => {
            const m = (inv.invoiceNo || '').match(/^INV-LAB-(\d+)$/);
            const n = m ? Number(m[1]) : 0;
            return Number.isFinite(n) && n > max ? n : max;
          }, invoices.length);
          const invNo = `INV-LAB-${String(labMaxSeq + 1).padStart(3, '0')}`;
          const nowMs = Date.now();
          await onCreateInvoice({
            invoiceNo: invNo,
            patientId: order.patientId,
            patientName: order.patientName,
            category: 'Laboratory Charges',
            items: [{ name: order.testName.slice(0, 160), qty: 1, unitPrice: order.price, gstPercent: 0, amount: order.price }],
            subtotal: order.price,
            discount: 0,
            gstAmount: 0,
            depositApplied: 0,
            totalAmount: order.price,
            paidAmount: paidNow,
            balanceDue: bal,
            paymentMode: modeLabel,
            ...(splitPayload ? { splitPayments: splitPayload } : {}),
            paymentStatus: bal <= 0.01 ? 'Paid' : 'Partial',
            paymentHistory: splitEntries.map((sp) => ({
              date: todayStr(),
              amount: sp.amount,
              mode: sp.mode,
              type: 'Due Received' as const,
              by: staffName,
              timestampMs: nowMs,
            })),
            cashierName: staffName,
            notes: `Lab Order ${order.orderNo}`,
            date: order.orderedDate || todayStr(),
          });
        }
        if (bal <= 0.01 && onUpdateLabOrder) {
          await onUpdateLabOrder(order.id, { paymentStatus: 'Paid', paymentMode: modeLabel });
        }
      }
      setCollectDueTarget(null);
    } finally {
      setSavingCollectDue(false);
    }
  };

  const persistAppointmentPatch = async (id: string, patch: Partial<Appointment>) => {
    if (onUpdateAppointment) {
      await onUpdateAppointment(id, patch);
    } else if (onUpdateAppointmentPayment) {
      await onUpdateAppointmentPayment(id, patch);
    }
  };

  const openFollowUpModal = (a: Appointment) => {
    setFollowUpAppt(a);
    setFuDate(a.followUpDate || '');
    setFuRemarks(a.remarks || '');
    setFuMarkDone(a.status === 'Completed');
  };

  const openMessageModal = (a: Appointment, forcedKind?: 'followup' | 'reminder', overrideDate?: string, overrideRemarks?: string) => {
    const fuD = overrideDate !== undefined ? overrideDate : a.followUpDate || '';
    const rem = overrideRemarks !== undefined ? overrideRemarks : a.remarks || '';
    const defaultKind: 'followup' | 'reminder' =
      forcedKind || (fuD || rem || a.status === 'Completed' ? 'followup' : 'reminder');
    setMsgAppt(a);
    setMsgKind(defaultKind);
    setMsgFollowUpDate(fuD);
    setMsgRemarks(rem);
    setMsgSaveDetails(false);
    setMsgText(
      defaultKind === 'followup'
        ? buildFollowUpMessage(a, fuD, rem)
        : buildReminderMessage(a)
    );
  };

  const handleSaveFollowUp = async (alsoOpenMessage: boolean) => {
    if (!followUpAppt) return;
    setSavingFu(true);
    try {
      const cleanedRemarks = fuRemarks.trim();
      const patch: Partial<Appointment> = {
        followUpDate: fuDate || '',
        remarks: cleanedRemarks,
      };
      if (fuMarkDone && followUpAppt.status !== 'Completed') {
        patch.status = 'Completed';
      }
      await persistAppointmentPatch(followUpAppt.id, patch);
      const updatedAppt: Appointment = {
        ...followUpAppt,
        ...patch,
      };
      setFollowUpAppt(null);
      if (alsoOpenMessage) {
        openMessageModal(updatedAppt, 'followup', fuDate || '', cleanedRemarks);
      }
    } finally {
      setSavingFu(false);
    }
  };

  const handleSwitchMsgKind = (nextKind: 'followup' | 'reminder') => {
    if (!msgAppt) return;
    setMsgKind(nextKind);
    setMsgText(
      nextKind === 'followup'
        ? buildFollowUpMessage(msgAppt, msgFollowUpDate, msgRemarks)
        : buildReminderMessage(msgAppt)
    );
  };

  const handleSendWhatsAppMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgAppt || !msgText.trim()) return;
    setSendingMsg(true);
    try {
      if (msgKind === 'followup' && msgSaveDetails && canEdit) {
        await persistAppointmentPatch(msgAppt.id, {
          followUpDate: msgFollowUpDate || '',
          remarks: msgRemarks.trim(),
        });
      }
      const pat = patients.find((p) => p.id === msgAppt.patientId);
      const phone = (pat?.whatsapp || pat?.phone || '').replace(/\D/g, '');
      const encoded = encodeURIComponent(msgText.trim());
      window.open(`https://wa.me/${phone}?text=${encoded}`, '_blank', 'noopener,noreferrer');
      setMsgAppt(null);
    } finally {
      setSendingMsg(false);
    }
  };

  const closeModal = () => {
    setModalOpen(false);
    onClearInitialPatient?.();
  };

  const activeReportOrders = useMemo(
    () => (reportsAppt ? ordersForAppointment(reportsAppt) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reportsAppt, labOrders]
  );

  return (
    <div className="space-y-5">
      <SectionHeader
        title={
          activeTab === 'followups'
            ? 'Follow-up Calls & Tracking'
            : activeTab === 'expenses'
              ? 'Expenses & Change In'
              : 'Appointment Management'
        }
        subtitle={
          activeTab === 'followups'
            ? 'Date-wise patient follow-ups · Red (overdue / within 1 day) & Yellow (2–3 days before follow-up)'
            : activeTab === 'expenses'
              ? 'OPD / Appointment counter expenses out and change-in entries (Hospital Counter)'
              : 'Scheduling, token queue, blood test orders, report entry & printing, and consolidated OP/Lab/Proc-Bed billing'
        }
        actions={
          canCreate ? (
            <button
              onClick={() => {
                setPatientId(initialPatient?.id || '');
                setDoctorId(doctors[0]?.id || '');
                setDate(todayStr());
                setTimeSlot(getCurrent15MinSlot());
                setModalOpen(true);
              }}
              className={btnPrimaryCls}
            >
              <CalendarPlus className="w-4 h-4" />
              Book Appointment
            </button>
          ) : undefined
        }
      />

      {/* Module Tabs: Appointments | Follow-ups | Expenses & Change In */}
      <div className="flex items-center gap-6 border-b border-[#E2E8F0] dark:border-[#1E293B] overflow-x-auto">
        <button
          type="button"
          onClick={() => switchMainTab('appointments')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'appointments'
              ? 'border-[#0F766E] text-[#0F766E] dark:text-[#2DD4BF]'
              : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
          }`}
        >
          Appointments{' '}
          <span className="ml-1 font-mono text-xs text-[#94A3B8] tabular-nums">{appointments.length}</span>
        </button>
        <button
          type="button"
          onClick={() => switchMainTab('followups')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'followups'
              ? 'border-[#D97706] text-[#B45309] dark:text-[#FBBF24]'
              : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
          }`}
        >
          <span>Follow-ups</span>
          <span className="font-mono text-xs text-[#94A3B8] tabular-nums">{followUpSummary.total}</span>
          {followUpSummary.red + followUpSummary.yellow > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] font-semibold font-mono tabular-nums leading-none">
              {followUpSummary.red + followUpSummary.yellow} due
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => switchMainTab('dues')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'dues'
              ? 'border-[#0369A1] text-[#0369A1] dark:text-[#38BDF8]'
              : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>Dues</span>
          {duesSummary.count > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#0369A1] text-white text-[10px] font-semibold font-mono tabular-nums leading-none">
              {duesSummary.count}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => switchMainTab('expenses')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'expenses'
              ? 'border-[#0F766E] text-[#0F766E] dark:text-[#2DD4BF]'
              : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
          }`}
        >
          Expenses &amp; Change In
        </button>
      </div>

      {activeTab === 'dues' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => setDuesFilter('all')}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#F8FAFC] dark:bg-[#0F172A] border-[#E2E8F0] dark:border-[#1E293B] ${
                duesFilter === 'all' ? 'ring-2 ring-[#0369A1]/40' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">Total Hospital Dues</div>
                <div className="text-xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] font-mono tabular-nums mt-0.5">
                  {formatCurrency(duesSummary.total)}
                </div>
              </div>
              <Wallet className="w-5 h-5 text-[#0369A1] dark:text-[#38BDF8] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setDuesFilter(duesFilter === 'lab' ? 'all' : 'lab')}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#F0F9FF] dark:bg-[#0284C7]/15 border-[#BAE6FD] dark:border-[#0284C7]/50 ${
                duesFilter === 'lab' ? 'ring-2 ring-[#0284C7]/45' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#0369A1] dark:text-[#38BDF8]">Lab Dues Only</div>
                <div className="text-xl font-semibold text-[#0C4A6E] dark:text-[#7DD3FC] font-mono tabular-nums mt-0.5">
                  {formatCurrency(duesSummary.lab)}
                </div>
              </div>
              <FlaskConical className="w-5 h-5 text-[#0284C7] dark:text-[#38BDF8] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setDuesFilter(duesFilter === 'op' ? 'all' : 'op')}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#F0FDFA] dark:bg-[#0F766E]/15 border-[#99F6E4] dark:border-[#0F766E]/50 ${
                duesFilter === 'op' ? 'ring-2 ring-[#0F766E]/40' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF]">OP / Consult Dues</div>
                <div className="text-xl font-semibold text-[#134E4A] dark:text-[#5EEAD4] font-mono tabular-nums mt-0.5">
                  {formatCurrency(duesSummary.op)}
                </div>
              </div>
              <Receipt className="w-5 h-5 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setDuesFilter(duesFilter === 'ip' ? 'all' : 'ip')}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#FFFBEB] dark:bg-[#D97706]/15 border-[#FDE68A] dark:border-[#D97706]/50 ${
                duesFilter === 'ip' ? 'ring-2 ring-[#D97706]/40' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">Proc / Bed Dues</div>
                <div className="text-xl font-semibold text-[#78350F] dark:text-[#FDE68A] font-mono tabular-nums mt-0.5">
                  {formatCurrency(duesSummary.ip)}
                </div>
              </div>
              <BedDouble className="w-5 h-5 text-[#D97706] dark:text-[#FBBF24] shrink-0" />
            </button>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg text-xs">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'lab', label: 'Lab Only' },
                    { id: 'op', label: 'OP / Consult' },
                    { id: 'ip', label: 'Proc / Bed' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDuesFilter(t.id)}
                    className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      duesFilter === t.id
                        ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm'
                        : 'text-[#64748B] dark:text-[#94A3B8]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative flex-1 md:flex-none md:w-64">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={duesSearch}
                  onChange={(e) => setDuesSearch(e.target.value)}
                  placeholder="Search patient, ref, phone..."
                  className={`${inputCls} pl-9`}
                />
              </div>
              <button
                type="button"
                disabled={filteredHospitalDues.length === 0}
                onClick={() => {
                  navigator.clipboard?.writeText(buildDuesListSummary()).then(
                    () => onNotify?.('Hospital dues list copied to clipboard.'),
                    () => onError?.('Unable to copy dues list.')
                  );
                }}
                className="h-9 px-3 rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" /> Copy List
              </button>
              <button
                type="button"
                disabled={filteredHospitalDues.length === 0}
                onClick={() => {
                  const text = buildDuesListSummary();
                  navigator.clipboard?.writeText(text).catch(() => {});
                  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                }}
                className="h-9 px-3 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" /> WhatsApp List
              </button>
            </div>
          </div>

          {filteredHospitalDues.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-5 h-5" />}
              title="No pending hospital dues"
              description="Pending OP, Lab, and Procedure/Bed dues appear here."
            />
          ) : (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Date / Ref</th>
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Patient &amp; Phone</th>
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Category / Details</th>
                      <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Total</th>
                      <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Paid</th>
                      <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Due</th>
                      <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHospitalDues.map((row) => {
                      const pat = patientById.get(row.patientId);
                      const phone = pat?.whatsapp || pat?.phone || '';
                      return (
                        <tr key={row.key} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60">
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{row.refNo}</div>
                            <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">{row.date}</div>
                          </td>
                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() => onOpenPatient(row.patientId)}
                              className="text-left font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer"
                            >
                              {row.patientName}
                            </button>
                            <div className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1]">{phone || '-'}</div>
                          </td>
                          <td className="py-3 px-3 max-w-[260px]">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                row.group === 'lab'
                                  ? 'bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD] dark:bg-[#0284C7]/20 dark:text-[#7DD3FC] dark:border-[#0284C7]/40'
                                  : row.group === 'op'
                                    ? 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4] dark:bg-[#0F766E]/20 dark:text-[#5EEAD4] dark:border-[#0F766E]/40'
                                    : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#D97706]/20 dark:text-[#FDE68A] dark:border-[#D97706]/40'
                              }`}
                            >
                              {row.category}
                            </span>
                            {row.detail && (
                              <div className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5" title={row.detail}>
                                {row.detail}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono text-xs text-right tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(row.total)}</td>
                          <td className="py-3 px-3 font-mono text-xs text-right tabular-nums text-[#15803D] dark:text-[#4ADE80]">{formatCurrency(row.paid)}</td>
                          <td className="py-3 px-3 font-mono text-xs text-right font-semibold tabular-nums text-[#DC2626] dark:text-[#F87171]">{formatCurrency(row.due)}</td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDueWhatsAppReminder(row)}
                                className="h-7 px-2.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title="Send WhatsApp Due Reminder"
                              >
                                <Send className="w-3 h-3" /> Remind
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (row.kind === 'invoice') {
                                    setCollectDueTarget({ kind: 'invoice', invoice: row.invoice, refNo: row.refNo, patientId: row.patientId, patientName: row.patientName, date: row.date, category: row.category, total: row.total, paid: row.paid, due: row.due });
                                  } else if (row.kind === 'appointment') {
                                    setCollectDueTarget({ kind: 'appointment', appt: row.appt, refNo: row.refNo, patientId: row.patientId, patientName: row.patientName, date: row.date, category: row.category, total: row.total, paid: row.paid, due: row.due });
                                  } else {
                                    setCollectDueTarget({ kind: 'lab_order', order: row.order, refNo: row.refNo, patientId: row.patientId, patientName: row.patientName, date: row.date, category: row.category, total: row.total, paid: row.paid, due: row.due });
                                  }
                                  setCollectDueState(createInitialDueCollectionState(row.due, 'Cash'));
                                }}
                                className="h-7 px-2.5 rounded-lg bg-[#0369A1] hover:bg-[#075985] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Wallet className="w-3 h-3" /> Collect
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'expenses' ? (
        <CounterExpensePanel
          title="Appointment / OPD Counter — Expenses Out & Change In"
          subtitle="Recorded under Hospital Counter (reconciled with OP, Lab & Proc/Bed counter)"
          voucherPrefix="OPD"
          categoryLabel="OPD"
          expenses={expenses}
          staffName={staffName}
          canCreate={canCreate || canEdit}
          canDelete={canDeleteExpense}
          canSeeFinance={true}
          onCreateExpense={onCreateExpense}
          onDeleteExpense={onDeleteExpense}
          onNotify={onNotify}
          onError={onError}
        />
      ) : activeTab === 'followups' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => setFuFilterUrgency('all')}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#F8FAFC] dark:bg-[#0F172A] border-[#E2E8F0] dark:border-[#1E293B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] ${
                fuFilterUrgency === 'all' ? 'ring-2 ring-[#0F766E]/35' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">Total Follow-ups</div>
                <div className="text-2xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] font-mono tabular-nums mt-0.5">{followUpSummary.total}</div>
              </div>
              <div className="w-10 h-10 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                <CalendarCheck className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFuFilterUrgency((prev) => (prev === 'red' ? 'all' : 'red'))}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#FEF2F2] dark:bg-[#DC2626]/15 border-[#FECACA] dark:border-[#DC2626]/45 hover:bg-[#FEE2E2]/80 dark:hover:bg-[#DC2626]/35 ${
                fuFilterUrgency === 'red' ? 'ring-2 ring-[#DC2626]/40' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#B91C1C] dark:text-[#F87171] whitespace-nowrap">Red · Overdue / ≤1 Day</div>
                <div className="text-2xl font-semibold text-[#991B1B] dark:text-[#FCA5A5] font-mono tabular-nums mt-0.5">{followUpSummary.red}</div>
              </div>
              <div className="w-10 h-10 rounded-lg bg-[#DC2626] text-white flex items-center justify-center shrink-0">
                <PhoneCall className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFuFilterUrgency((prev) => (prev === 'yellow' ? 'all' : 'yellow'))}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#FEFCE8] dark:bg-[#CA8A04]/15 border-[#FEF08A] dark:border-[#CA8A04]/50 hover:bg-[#FEF9C3]/80 dark:hover:bg-[#CA8A04]/30 ${
                fuFilterUrgency === 'yellow' ? 'ring-2 ring-[#CA8A04]/40' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#A16207] dark:text-[#FACC15] whitespace-nowrap">Yellow · 2–3 Days Left</div>
                <div className="text-2xl font-semibold text-[#854D0E] dark:text-[#FDE047] font-mono tabular-nums mt-0.5">{followUpSummary.yellow}</div>
              </div>
              <div className="w-10 h-10 rounded-lg bg-[#EAB308] text-white flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFuFilterUrgency((prev) => (prev === 'done' ? 'all' : 'done'))}
              className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 hover:bg-[#D1FAE5]/80 dark:hover:bg-[#059669]/35 ${
                fuFilterUrgency === 'done' ? 'ring-2 ring-[#15803D]/35' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80] whitespace-nowrap">Call Completed</div>
                <div className="text-2xl font-semibold text-[#14532D] dark:text-[#86EFAC] font-mono tabular-nums mt-0.5">{followUpSummary.done}</div>
              </div>
              <div className="w-10 h-10 rounded-lg bg-[#15803D] text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </button>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg text-xs">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: `Pending (${followUpSummary.pending})` },
                    { id: 'red', label: `Red (${followUpSummary.red})` },
                    { id: 'yellow', label: `Yellow (${followUpSummary.yellow})` },
                    { id: 'done', label: `Completed (${followUpSummary.done})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFuFilterUrgency(t.id)}
                    className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      fuFilterUrgency === t.id ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm' : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <input
                type="date"
                value={fuFilterDate}
                onChange={(e) => setFuFilterDate(e.target.value)}
                className="px-3 py-2 text-xs bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg font-mono"
                title="Filter by follow-up date"
              />
              {fuFilterDate && (
                <button
                  type="button"
                  onClick={() => setFuFilterDate('')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] rounded-lg cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Clear date
                </button>
              )}
              <select
                value={fuFilterDoc}
                onChange={(e) => setFuFilterDoc(e.target.value)}
                className="px-3 py-2 text-xs bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg"
              >
                <option value="all">All Doctors</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2 flex-wrap w-full md:w-auto justify-end">
              <div className="relative flex-1 md:flex-none md:w-64">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={fuSearch}
                  onChange={(e) => setFuSearch(e.target.value)}
                  placeholder="Search patient, phone, remarks..."
                  className={`${inputCls} pl-9`}
                />
              </div>
              <button
                type="button"
                onClick={handleCopyRecallList}
                disabled={filteredFollowUps.filter((r) => !r.callDone).length === 0 && rxOnlyFollowUps.filter((r) => !r.callDone).length === 0}
                className="h-9 px-3 rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Copy pending recall list for reception"
              >
                <Copy className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                Copy Recall List
              </button>
              <button
                type="button"
                onClick={handleShareRecallListWhatsApp}
                disabled={filteredFollowUps.filter((r) => !r.callDone).length === 0 && rxOnlyFollowUps.filter((r) => !r.callDone).length === 0}
                className="h-9 px-3 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Share daily follow-up recall list on WhatsApp"
              >
                <Send className="w-3.5 h-3.5" />
                WhatsApp Recall List
              </button>
            </div>
          </div>

          {filteredFollowUps.length === 0 && rxOnlyFollowUps.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck className="w-5 h-5" />}
              title="No follow-ups in this view"
              description="Follow-up dates entered in Appointments or OPD Consultation appear here date-wise."
            />
          ) : filteredFollowUps.length > 0 ? (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Follow-up Date</th>
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Patient &amp; Phone</th>
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Last Visit / Doctor</th>
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Remarks</th>
                      <th className="py-3 px-3 font-medium whitespace-nowrap">Follow-up Call</th>
                      <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredFollowUps.map(({ appt: a, daysLeft, callDone, urgency }) => {
                      const pat = patientById.get(a.patientId);
                      const phone = pat?.phone || pat?.whatsapp || '';
                      const isRed = urgency === 'red';
                      const isYellow = urgency === 'yellow';
                      const rowBg = callDone
                        ? 'bg-[#ECFDF5]/60 dark:bg-[#059669]/15 hover:bg-[#ECFDF5] dark:hover:bg-[#059669]/25'
                        : isRed
                          ? 'bg-[#FEF2F2] dark:bg-[#DC2626]/15 hover:bg-[#FEE2E2]/70 dark:hover:bg-[#DC2626]/35 border-l-4 border-l-[#DC2626]'
                          : isYellow
                            ? 'bg-[#FEFCE8] dark:bg-[#CA8A04]/15 hover:bg-[#FEF9C3]/70 dark:hover:bg-[#CA8A04]/30 border-l-4 border-l-[#EAB308]'
                            : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]';
                      const badgeCls = callDone
                        ? 'bg-[#DCFCE7] dark:bg-[#16A34A]/25 text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#16A34A]/50'
                        : isRed
                          ? 'bg-[#FEE2E2] dark:bg-[#DC2626]/25 text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#DC2626]/55'
                          : isYellow
                            ? 'bg-[#FEF08A] dark:bg-[#CA8A04]/25 text-[#854D0E] dark:text-[#FDE047] border-[#FACC15] dark:border-[#EAB308]/50'
                            : 'bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#E2E8F0] dark:border-[#1E293B]';
                      const urgencyText = callDone
                        ? `Call Done${a.followUpCallCompletedAt ? ` (${a.followUpCallCompletedAt})` : ''}`
                        : daysLeft < 0
                          ? `Overdue by ${Math.abs(daysLeft)}d`
                          : daysLeft === 0
                            ? 'Due Today'
                            : daysLeft === 1
                              ? '1 day left (Call Now)'
                              : `In ${daysLeft} days`;

                      return (
                        <tr key={a.id} className={`border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 transition-colors ${rowBg}`}>
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <div className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                              {a.followUpDate}
                            </div>
                            <span className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badgeCls}`}>
                              {urgencyText}
                            </span>
                          </td>
                          <td className="py-3 px-3 align-middle">
                            <button
                              type="button"
                              onClick={() => onOpenPatient(a.patientId)}
                              className="text-left font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer"
                            >
                              {a.patientName}
                            </button>
                            <div className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1] tabular-nums mt-0.5">
                              {phone || a.patientCode || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-3 align-middle">
                            <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{a.doctorName}</div>
                            <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                              {a.appointmentNo} · Visit {a.date}
                            </div>
                          </td>
                          <td className="py-3 px-3 align-middle min-w-[210px] max-w-[280px]">
                            <div className="text-xs text-[#334155] dark:text-[#CBD5E1] line-clamp-2" title={a.remarks || ''}>
                              {a.remarks || <span className="text-[#94A3B8]">—</span>}
                            </div>
                            {inlineRemarkKey === `apt:${a.id}` ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleSaveInlineCallRemarks({ kind: 'apt', item: a });
                                }}
                                className="mt-1.5 space-y-1.5"
                              >
                                <input
                                  autoFocus
                                  maxLength={500}
                                  value={inlineRemarkDraft}
                                  onChange={(e) => setInlineRemarkDraft(e.target.value)}
                                  placeholder="Type call follow-up remarks..."
                                  className="w-full px-2 py-1 text-xs rounded-md border border-[#0F766E] bg-white dark:bg-[#0F172A] text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:ring-1 focus:ring-[#0F766E]"
                                />
                                <div className="flex items-center gap-1">
                                  <button
                                    type="submit"
                                    disabled={savingInlineRemarkKey === `apt:${a.id}`}
                                    className="px-2 py-0.5 rounded bg-[#0F766E] hover:bg-[#115E59] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                                  >
                                    <Check className="w-3 h-3" />
                                    {savingInlineRemarkKey === `apt:${a.id}` ? 'Saving...' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openCallDoneModal(a)}
                                    className="px-1.5 py-0.5 rounded border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] text-[10px] hover:border-[#0F766E] cursor-pointer"
                                    title="Open quick presets"
                                  >
                                    Presets
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineRemarkKey(null);
                                      setInlineRemarkDraft('');
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] text-[10px] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <div className="mt-1 flex flex-col items-start gap-1">
                                {a.followUpCallRemarks && (
                                  <div
                                    className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#CCFBF1] dark:border-[#0F766E]/40 rounded px-1.5 py-0.5 line-clamp-2 w-full"
                                    title={`Call Remarks: ${a.followUpCallRemarks}`}
                                  >
                                    <span className="font-semibold">Call:</span> {a.followUpCallRemarks}
                                  </div>
                                )}
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineRemarkKey(`apt:${a.id}`);
                                      setInlineRemarkDraft(a.followUpCallRemarks || '');
                                    }}
                                    className="text-[10px] font-medium text-[#0369A1] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Pencil className="w-2.5 h-2.5" />
                                    {a.followUpCallRemarks ? 'Update call remarks' : '+ Add call remarks'}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            {canEdit ? (
                              <div className="flex flex-col items-start gap-1">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={togglingCallId === a.id}
                                    onClick={() => handleQuickToggleApptCall(a)}
                                    className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                                      callDone
                                        ? 'bg-[#DCFCE7] dark:bg-[#16A34A]/25 border-[#86EFAC] dark:border-[#16A34A]/50 text-[#15803D] dark:text-[#4ADE80] hover:bg-[#BBF7D0] dark:hover:bg-[#16A34A]/40'
                                        : isRed
                                          ? 'bg-white dark:bg-[#111827] border-[#FCA5A5] dark:border-[#DC2626]/55 text-[#B91C1C] dark:text-[#F87171] hover:bg-[#FEE2E2] dark:hover:bg-[#DC2626]/35'
                                          : isYellow
                                            ? 'bg-white dark:bg-[#111827] border-[#FACC15] dark:border-[#EAB308]/50 text-[#854D0E] dark:text-[#FDE047] hover:bg-[#FEF9C3] dark:hover:bg-[#CA8A04]/30'
                                            : 'bg-white dark:bg-[#111827] border-[#CBD5E1] dark:border-[#334155] text-[#334155] dark:text-[#CBD5E1] hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-[#5EEAD4]'
                                    }`}
                                    title={callDone ? 'Click to untick / mark pending' : 'Tick to mark follow-up call done'}
                                  >
                                    <span
                                      className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                        callDone
                                          ? 'bg-[#15803D] border-[#15803D] text-white'
                                          : 'bg-white dark:bg-[#111827] border-[#94A3B8]'
                                      }`}
                                    >
                                      {callDone && <Check className="w-3 h-3 stroke-[3]" />}
                                    </span>
                                    <span>{togglingCallId === a.id ? 'Saving...' : callDone ? 'Call Done' : 'Mark Done'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openCallDoneModal(a)}
                                    className="h-8 w-8 rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] hover:border-[#0F766E] text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] inline-flex items-center justify-center cursor-pointer"
                                    title="Open call remarks modal with quick presets"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                {callDone && a.followUpCallBy && (
                                  <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">By {a.followUpCallBy}</span>
                                )}
                              </div>
                            ) : (
                              <span className={`text-xs font-medium ${callDone ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#64748B] dark:text-[#94A3B8]'}`}>
                                {callDone ? 'Completed' : 'Pending'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDirectWhatsAppRecall(a)}
                                className="h-7 px-2.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title="One-click WhatsApp Follow-up Recall"
                              >
                                <Send className="w-3 h-3" /> Recall
                              </button>
                              <button
                                type="button"
                                onClick={() => openMessageModal(a, 'followup')}
                                className="h-7 px-2.5 rounded-lg border border-[#BBF7D0] dark:border-[#16A34A]/50 bg-[#F0FDF4] dark:bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80] hover:bg-[#DCFCE7] dark:hover:bg-[#16A34A]/35 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                title="Edit & Send Custom WhatsApp Message"
                              >
                                <MessageSquare className="w-3 h-3" /> Msg
                              </button>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openFollowUpModal(a)}
                                  className="h-7 px-2.5 rounded-lg border border-[#BAE6FD] dark:border-[#0284C7]/50 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#38BDF8] hover:bg-[#E0F2FE] dark:hover:bg-[#0284C7]/35 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                  title="Edit Follow-up Date or Remarks"
                                >
                                  <Pencil className="w-3 h-3" /> Edit
                                </button>
                              )}
                              {canCreate && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPatientId(a.patientId);
                                    setDoctorId(a.doctorId || doctors[0]?.id || '');
                                    setDate(todayStr());
                                    setNotes(`Follow-up for ${a.appointmentNo}`);
                                    setTimeSlot(getCurrent15MinSlot());
                                    setModalOpen(true);
                                  }}
                                  className="h-7 px-2.5 rounded-lg border border-[#99F6E4] dark:border-[#0F766E]/50 bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/35 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                  title="Book Follow-up Appointment (auto-checks 15-day Valid OP)"
                                >
                                  <CalendarPlus className="w-3 h-3" /> Book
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
          ) : null}

          {rxOnlyFollowUps.length > 0 && (
            <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-2">
                  <FileText className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                  Follow-ups from Prescriptions / OPD ({rxOnlyFollowUps.length})
                </div>
                <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Not yet linked to a follow-up appointment
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Follow-up Date</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Patient &amp; Phone</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Rx / Doctor</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Diagnosis &amp; Remarks</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Follow-up Call</th>
                      <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rxOnlyFollowUps.map(({ rx, daysLeft, callDone, urgency }) => {
                      const pat = patientById.get(rx.patientId);
                      const phone = pat?.whatsapp || pat?.phone || '';
                      const isRed = urgency === 'red';
                      const isYellow = urgency === 'yellow';
                      const urgencyCls = callDone
                        ? 'bg-[#DCFCE7] dark:bg-[#16A34A]/25 text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#16A34A]/50'
                        : isRed
                          ? 'bg-[#FEE2E2] dark:bg-[#DC2626]/25 text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#DC2626]/55'
                          : isYellow
                            ? 'bg-[#FEF08A] dark:bg-[#CA8A04]/25 text-[#854D0E] dark:text-[#FDE047] border-[#FACC15] dark:border-[#EAB308]/50'
                            : 'bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#E2E8F0] dark:border-[#1E293B]';
                      const urgencyLabel = callDone
                        ? `Call Done${rx.followUpCallCompletedAt ? ` (${rx.followUpCallCompletedAt})` : ''}`
                        : daysLeft < 0
                          ? `Overdue by ${Math.abs(daysLeft)}d`
                          : daysLeft === 0
                            ? 'Due Today'
                            : daysLeft === 1
                              ? '1 day left'
                              : `In ${daysLeft} days`;
                      return (
                        <tr
                          key={rx.id}
                          className={`border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 transition-colors ${
                            callDone
                              ? 'bg-[#ECFDF5]/60 dark:bg-[#059669]/15 hover:bg-[#ECFDF5] dark:hover:bg-[#059669]/25'
                              : isRed
                                ? 'bg-[#FEF2F2]/70 dark:bg-[#DC2626]/10 border-l-4 border-l-[#DC2626]'
                                : isYellow
                                  ? 'bg-[#FEFCE8]/70 dark:bg-[#CA8A04]/10 border-l-4 border-l-[#EAB308]'
                                  : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                            <div className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{rx.followUpDate}</div>
                            <span className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold ${urgencyCls}`}>
                              {urgencyLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 align-middle">
                            <button
                              type="button"
                              onClick={() => onOpenPatient(rx.patientId)}
                              className="text-left font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer"
                            >
                              {rx.patientName}
                            </button>
                            <div className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1] mt-0.5">
                              {phone || rx.patientCode || '-'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-middle">
                            <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{rx.doctorName}</div>
                            <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {rx.rxNumber} · {rx.date}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-middle min-w-[210px] max-w-[280px]">
                            <div className="text-xs text-[#334155] dark:text-[#CBD5E1] line-clamp-2" title={rx.diagnosis}>
                              {rx.diagnosis || '—'}
                            </div>
                            {inlineRemarkKey === `rx:${rx.id}` ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleSaveInlineCallRemarks({ kind: 'rx', item: rx });
                                }}
                                className="mt-1.5 space-y-1.5"
                              >
                                <input
                                  autoFocus
                                  maxLength={500}
                                  value={inlineRemarkDraft}
                                  onChange={(e) => setInlineRemarkDraft(e.target.value)}
                                  placeholder="Type call follow-up remarks..."
                                  className="w-full px-2 py-1 text-xs rounded-md border border-[#0F766E] bg-white dark:bg-[#0F172A] text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:ring-1 focus:ring-[#0F766E]"
                                />
                                <div className="flex items-center gap-1">
                                  <button
                                    type="submit"
                                    disabled={savingInlineRemarkKey === `rx:${rx.id}`}
                                    className="px-2 py-0.5 rounded bg-[#0F766E] hover:bg-[#115E59] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                                  >
                                    <Check className="w-3 h-3" />
                                    {savingInlineRemarkKey === `rx:${rx.id}` ? 'Saving...' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openRxCallDoneModal(rx)}
                                    className="px-1.5 py-0.5 rounded border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] text-[10px] hover:border-[#0F766E] cursor-pointer"
                                    title="Open quick presets"
                                  >
                                    Presets
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineRemarkKey(null);
                                      setInlineRemarkDraft('');
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] text-[10px] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <div className="mt-1 flex flex-col items-start gap-1">
                                {rx.followUpCallRemarks && (
                                  <div
                                    className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#CCFBF1] dark:border-[#0F766E]/40 rounded px-1.5 py-0.5 line-clamp-2 w-full"
                                    title={`Call Remarks: ${rx.followUpCallRemarks}`}
                                  >
                                    <span className="font-semibold">Call:</span> {rx.followUpCallRemarks}
                                  </div>
                                )}
                                {canEdit && onUpdatePrescription && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineRemarkKey(`rx:${rx.id}`);
                                      setInlineRemarkDraft(rx.followUpCallRemarks || '');
                                    }}
                                    className="text-[10px] font-medium text-[#0369A1] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Pencil className="w-2.5 h-2.5" />
                                    {rx.followUpCallRemarks ? 'Update call remarks' : '+ Add call remarks'}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                            {canEdit && onUpdatePrescription ? (
                              <div className="flex flex-col items-start gap-1">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={togglingCallId === `rx:${rx.id}`}
                                    onClick={() => handleQuickToggleRxCall(rx)}
                                    className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                                      callDone
                                        ? 'bg-[#DCFCE7] dark:bg-[#16A34A]/25 border-[#86EFAC] dark:border-[#16A34A]/50 text-[#15803D] dark:text-[#4ADE80] hover:bg-[#BBF7D0] dark:hover:bg-[#16A34A]/40'
                                        : isRed
                                          ? 'bg-white dark:bg-[#111827] border-[#FCA5A5] dark:border-[#DC2626]/55 text-[#B91C1C] dark:text-[#F87171] hover:bg-[#FEE2E2] dark:hover:bg-[#DC2626]/35'
                                          : isYellow
                                            ? 'bg-white dark:bg-[#111827] border-[#FACC15] dark:border-[#EAB308]/50 text-[#854D0E] dark:text-[#FDE047] hover:bg-[#FEF9C3] dark:hover:bg-[#CA8A04]/30'
                                            : 'bg-white dark:bg-[#111827] border-[#CBD5E1] dark:border-[#334155] text-[#334155] dark:text-[#CBD5E1] hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-[#5EEAD4]'
                                    }`}
                                    title={callDone ? 'Click to untick / mark pending' : 'Tick to mark follow-up call done'}
                                  >
                                    <span
                                      className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                        callDone
                                          ? 'bg-[#15803D] border-[#15803D] text-white'
                                          : 'bg-white dark:bg-[#111827] border-[#94A3B8]'
                                      }`}
                                    >
                                      {callDone && <Check className="w-3 h-3 stroke-[3]" />}
                                    </span>
                                    <span>{togglingCallId === `rx:${rx.id}` ? 'Saving...' : callDone ? 'Call Done' : 'Mark Done'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openRxCallDoneModal(rx)}
                                    className="h-8 w-8 rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] hover:border-[#0F766E] text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] inline-flex items-center justify-center cursor-pointer"
                                    title="Open call remarks modal with quick presets"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                {callDone && rx.followUpCallBy && (
                                  <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">By {rx.followUpCallBy}</span>
                                )}
                              </div>
                            ) : (
                              <span className={`text-xs font-medium ${callDone ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#64748B] dark:text-[#94A3B8]'}`}>
                                {callDone ? 'Completed' : 'Pending'}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 align-middle text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleRxWhatsAppRecall(rx)}
                                className="h-7 px-2.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title="One-click WhatsApp Follow-up Recall"
                              >
                                <Send className="w-3 h-3" /> Recall
                              </button>
                              {canCreate && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPatientId(rx.patientId);
                                    setDoctorId(rx.doctorId || doctors[0]?.id || '');
                                    setDate(rx.followUpDate || todayStr());
                                    setNotes(`Follow-up for ${rx.rxNumber}`);
                                    setTimeSlot(getCurrent15MinSlot());
                                    setModalOpen(true);
                                  }}
                                  className="h-7 px-2.5 rounded-lg border border-[#99F6E4] dark:border-[#0F766E]/50 bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/35 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <CalendarPlus className="w-3 h-3" /> Book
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
          )}
        </div>
      ) : (
        <>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setStatusTileFilter('all')}
          className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#F0FDFA] dark:bg-[#0F766E]/15 border-[#99F6E4] dark:border-[#0F766E]/50 hover:bg-[#CCFBF1]/70 dark:hover:bg-[#0F766E]/35 ${
            statusTileFilter === 'all' ? 'ring-2 ring-[#0F766E]/35' : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] whitespace-nowrap">Total Appointments</div>
            <div className="text-2xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] font-mono tabular-nums mt-0.5">{tileCounts.total}</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusTileFilter((prev) => (prev === 'completed' ? 'all' : 'completed'))}
          className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 hover:bg-[#D1FAE5]/70 dark:hover:bg-[#059669]/35 ${
            statusTileFilter === 'completed' ? 'ring-2 ring-[#15803D]/35' : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80] whitespace-nowrap">Completed</div>
            <div className="text-2xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] font-mono tabular-nums mt-0.5">{tileCounts.completed}</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#15803D] text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusTileFilter((prev) => (prev === 'pending' ? 'all' : 'pending'))}
          className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#FFFBEB] dark:bg-[#D97706]/15 border-[#FDE68A] dark:border-[#D97706]/50 hover:bg-[#FEF3C7]/70 dark:hover:bg-[#D97706]/35 ${
            statusTileFilter === 'pending' ? 'ring-2 ring-[#D97706]/35' : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24] whitespace-nowrap">Pending / Active</div>
            <div className="text-2xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] font-mono tabular-nums mt-0.5">{tileCounts.pending}</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#D97706] text-white flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusTileFilter((prev) => (prev === 'followup' ? 'all' : 'followup'))}
          className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition-colors cursor-pointer bg-[#EFF6FF] dark:bg-[#2563EB]/15 border-[#BFDBFE] dark:border-[#2563EB]/50 hover:bg-[#DBEAFE]/70 dark:hover:bg-[#2563EB]/35 ${
            statusTileFilter === 'followup' ? 'ring-2 ring-[#1D4ED8]/35' : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] whitespace-nowrap">Follow-ups Set</div>
            <div className="text-2xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] font-mono tabular-nums mt-0.5">{tileCounts.followUp}</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
            <CalendarCheck className="w-5 h-5" />
          </div>
        </button>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg">
            {(['daily', 'weekly', 'monthly', 'all'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setViewMode(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer transition-colors whitespace-nowrap ${
                  viewMode === m ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm' : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg font-mono"
          />
          <select
            value={filterDoc}
            onChange={(e) => setFilterDoc(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg"
          >
            <option value="all">All Doctors</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          {statusTileFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setStatusTileFilter('all')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" /> Clear filter
            </button>
          )}
        </div>
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, or APT no..." className={`${inputCls} pl-9`} />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Calendar className="w-5 h-5" />}
          title="No appointments in this view"
          description={
            statusTileFilter !== 'all'
              ? 'No appointments match the selected status filter. Clear the filter or switch date range.'
              : 'Switch date range to Weekly/Monthly or book a new OPD or walk-in appointment.'
          }
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Token</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Patient</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Doctor / Dept</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Schedule</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Type · Fee</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Status &amp; Follow-up</th>
                  <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => {
                  const linkedOrders = ordersForAppointment(a);
                  const linkedConsult = consultationByApptId.get(a.id);
                  const vitalsSummary = formatVitalsSummary(linkedConsult);
                  const hasVitals = Boolean(vitalsSummary);
                  const docCount = onUploadDocuments
                    ? documents.filter(
                        (d) =>
                          d.patientId === a.patientId &&
                          ((d.tags || []).includes(a.appointmentNo) ||
                            (d.description || '').includes(a.appointmentNo))
                      ).length
                    : 0;
                  const actionBtnCount =
                    (onSaveVitals ? 1 : 0) +
                    (canCreateLab && onCreateLabOrder ? 1 : 0) +
                    1 + // Reports
                    (canCreateInvoice && onCreateInvoice ? 1 : 0) +
                    (canSeeFinance ? 1 : 0) +
                    1 + // Letterhead
                    1 + // Msg
                    (onUploadDocuments ? 1 : 0); // Files (includes camera photo option)
                  const actionGridCols = Math.max(1, Math.ceil(actionBtnCount / 2));
                  const actionGridCls =
                    actionGridCols >= 4
                      ? 'grid-cols-4 w-[364px]'
                      : actionGridCols === 3
                        ? 'grid-cols-3 w-[280px]'
                        : actionGridCols === 2
                          ? 'grid-cols-2 w-[196px]'
                          : 'grid-cols-1 w-[104px]';
                  const actionBtnBaseCls =
                    'h-7 w-full min-w-0 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors overflow-hidden';

                  return (
                    <tr key={a.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC]/80 dark:hover:bg-[#1E293B]/80">
                      <td className="py-3 px-3 align-middle">
                        <div className="inline-flex items-center justify-center min-w-[40px] px-2 py-1 rounded-lg bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/50 font-mono text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums">
                          #{a.tokenNo}
                        </div>
                        <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums mt-1">{a.appointmentNo}</div>
                      </td>
                      <td className="py-3 px-3 align-middle">
                        {(() => {
                          const pat = patientById.get(a.patientId);
                          const phoneText = (pat?.phone || pat?.whatsapp || '').trim();
                          const addrText = (pat?.address || [pat?.city, pat?.state].filter(Boolean).join(', ') || '').trim();
                          return (
                            <>
                              <button onClick={() => onOpenPatient(a.patientId)} className="text-left font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer">
                                {a.patientName}
                              </button>
                              {phoneText && (
                                <div className="text-[11px] font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1] mt-0.5">
                                  {phoneText}
                                </div>
                              )}
                              {addrText && (
                                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate max-w-[190px]" title={addrText}>
                                  {addrText}
                                </div>
                              )}
                              {!phoneText && !addrText && (
                                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate max-w-[145px]">{a.notes || a.patientCode || '-'}</div>
                              )}
                              {hasVitals && (
                                <div className="text-[10px] font-mono text-[#BE123C] dark:text-[#FDA4AF] truncate max-w-[190px] mt-0.5" title={vitalsSummary}>
                                  {vitalsSummary}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">{a.doctorName}</div>
                        <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">{a.department}</div>
                      </td>
                      <td className="py-3 px-3 align-middle font-mono text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums whitespace-nowrap">
                        <div>{a.date}</div>
                        <div className="text-[#94A3B8]">{a.timeSlot}</div>
                      </td>
                      <td className="py-3 px-3 align-middle text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          <span>{a.visitType || 'OPD'} · {formatCurrency(a.fee)}</span>
                          {a.isValidOp && (
                            <span
                              className="px-1.5 py-0.5 rounded bg-[#DCFCE7] dark:bg-[#16A34A]/25 border border-[#86EFAC] dark:border-[#16A34A]/50 text-[#15803D] dark:text-[#4ADE80] text-[10px] font-semibold"
                              title={a.validOpRefNo ? `Free Valid OP within 15 days of ${a.validOpRefNo}` : 'Valid OP (₹0 Fee)'}
                            >
                              Valid OP
                            </span>
                          )}
                        </div>
                        {(() => {
                          const bDue = Number(a.balanceDue ?? 0);
                          const pAmt = Number(a.paidAmount ?? 0);
                          const hasOpStatus = Boolean(
                            a.paymentStatus || a.paymentMode || a.balanceDue !== undefined || a.paidAmount !== undefined
                          );
                          const isPaid =
                            a.paymentStatus === 'Paid' ||
                            (pAmt > 0 && bDue <= 0.01) ||
                            (Number(a.fee || 0) === 0 && bDue <= 0.01);
                          const isPartial = !isPaid && (a.paymentStatus === 'Partial' || (pAmt > 0 && bDue > 0.01));

                          // Compute any unpaid second bills (Lab orders or Procedure/Dressing/Bed invoices) for this patient on the same date
                          const patDayInvs = invoices.filter(
                            (inv) =>
                              inv.patientId === a.patientId &&
                              inv.date === a.date &&
                              inv.paymentStatus !== 'Cancelled' &&
                              inv.paymentStatus !== 'Refunded' &&
                              !isPharmacyInvoice(inv.category)
                          );
                          const invLabRefs = new Set<string>();
                          let extraInvDue = 0;
                          for (const inv of patDayInvs) {
                            const m = (inv.notes || '').match(/LO-\d{4}-\d+/g);
                            if (m) m.forEach((ref) => invLabRefs.add(ref));
                            const d = Number(inv.balanceDue ?? Math.max(0, (inv.totalAmount || 0) - (inv.paidAmount || 0)));
                            if (d > 0.01) extraInvDue += d;
                          }
                          let extraLabDue = 0;
                          for (const lo of labOrders) {
                            if (lo.patientId !== a.patientId || lo.reportStatus === 'Cancelled' || lo.paymentStatus === 'Paid') continue;
                            if (lo.appointmentId ? lo.appointmentId !== a.id : lo.orderedDate !== a.date) continue;
                            if (lo.orderNo && invLabRefs.has(lo.orderNo)) continue;
                            const price = Math.max(0, Number(lo.price) || 0);
                            if (price > 0) extraLabDue += price;
                          }
                          const sameDayExtraDue = Number((extraInvDue + extraLabDue).toFixed(2));

                          return (
                            <>
                              {hasOpStatus && (
                                <div
                                  className={`text-[11px] font-mono mt-0.5 ${
                                    isPaid
                                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                                      : isPartial
                                        ? 'text-[#B45309] dark:text-[#FBBF24]'
                                        : 'text-[#B91C1C] dark:text-[#F87171]'
                                  }`}
                                >
                                  {isPaid
                                    ? Number(a.fee || 0) === 0 && pAmt === 0
                                      ? 'Free / Valid OP'
                                      : `Paid (${a.paymentMode || 'Cash'})`
                                    : isPartial
                                      ? `Partial · Due ${formatCurrency(bDue)}`
                                      : `Due ${formatCurrency(a.balanceDue !== undefined ? bDue : a.fee)}`}
                                </div>
                              )}
                              {sameDayExtraDue > 0.01 && (
                                <div className="text-[11px] font-mono mt-0.5 font-semibold text-[#B91C1C] dark:text-[#F87171]">
                                  +Lab/Proc Due {formatCurrency(sameDayExtraDue)}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <div className="flex flex-col items-start gap-1.5 w-[142px]">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStatus(a.id, a.status === 'Completed' ? 'Booked' : 'Completed')
                              }
                              className={`h-7 w-full inline-flex items-center justify-start gap-1.5 px-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                                a.status === 'Completed'
                                  ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 text-[#15803D] dark:text-[#4ADE80] hover:bg-[#D1FAE5] dark:hover:bg-[#059669]/35'
                                  : 'bg-white dark:bg-[#111827] border-[#E2E8F0] dark:border-[#1E293B] text-[#475569] dark:text-[#CBD5E1] hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-[#5EEAD4]'
                              }`}
                              title={a.status === 'Completed' ? 'Completed (click to undo)' : 'Mark as Completed'}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                  a.status === 'Completed'
                                    ? 'bg-[#15803D] border-[#15803D] text-white'
                                    : 'bg-white dark:bg-[#111827] border-[#CBD5E1] dark:border-[#334155]'
                                }`}
                              >
                                {a.status === 'Completed' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </span>
                              {a.status === 'Completed' ? 'Completed' : 'Mark Done'}
                            </button>
                          ) : (
                            <span
                              className={`h-7 w-full inline-flex items-center justify-start gap-1.5 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                                a.status === 'Completed'
                                  ? 'bg-[#ECFDF5] dark:bg-[#059669]/15 border-[#A7F3D0] dark:border-[#059669]/50 text-[#15803D] dark:text-[#4ADE80]'
                                  : 'bg-[#F8FAFC] dark:bg-[#0F172A] border-[#E2E8F0] dark:border-[#1E293B] text-[#64748B] dark:text-[#94A3B8]'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                                  a.status === 'Completed'
                                    ? 'bg-[#15803D] border-[#15803D] text-white'
                                    : 'bg-white dark:bg-[#111827] border-[#CBD5E1] dark:border-[#334155]'
                                }`}
                              >
                                {a.status === 'Completed' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </span>
                              {a.status === 'Completed' ? 'Completed' : 'Pending'}
                            </span>
                          )}

                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => openFollowUpModal(a)}
                              className={`h-7 w-full inline-flex items-center justify-start gap-1.5 text-[11px] font-medium px-2.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                                a.followUpDate || a.remarks
                                  ? 'bg-[#F0F9FF] dark:bg-[#0284C7]/15 border-[#BAE6FD] dark:border-[#0284C7]/50 text-[#0369A1] dark:text-[#38BDF8] hover:bg-[#E0F2FE] dark:hover:bg-[#0284C7]/35'
                                  : 'bg-white dark:bg-[#111827] border-[#E2E8F0] dark:border-[#1E293B] text-[#475569] dark:text-[#CBD5E1] hover:border-[#0284C7] hover:text-[#0369A1] dark:hover:text-[#7DD3FC]'
                              }`}
                              title={
                                a.followUpDate || a.remarks
                                  ? `Follow-up: ${a.followUpDate || 'Not set'}${a.remarks ? ` · ${a.remarks}` : ''}`
                                  : 'Enter Follow-up Date & Remarks'
                              }
                            >
                              <Calendar className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{a.followUpDate ? `F/U: ${a.followUpDate}` : a.remarks ? 'Remarks' : '+ Follow-up'}</span>
                            </button>
                          ) : (a.followUpDate || a.remarks) ? (
                            <span className="h-7 w-full inline-flex items-center justify-start gap-1.5 text-[11px] font-medium px-2.5 rounded-lg bg-[#F0F9FF] dark:bg-[#0284C7]/15 border border-[#BAE6FD] dark:border-[#0284C7]/50 text-[#0369A1] dark:text-[#38BDF8] whitespace-nowrap">
                              <Calendar className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{a.followUpDate ? `F/U: ${a.followUpDate}` : 'Remarks'}</span>
                            </span>
                          ) : null}

                          {a.remarks && (
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] w-full truncate" title={a.remarks}>
                              {a.remarks}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-middle text-right">
                        <div className={`grid gap-1.5 ml-auto ${actionGridCls}`}>
                          {onSaveVitals && (
                            <button
                              type="button"
                              onClick={() => openVitalsModal(a)}
                              className={`${actionBtnBaseCls} ${
                                hasVitals
                                  ? 'border-[#FDA4AF] dark:border-[#E11D48]/60 bg-[#FFE4E6] dark:bg-[#E11D48]/25 text-[#BE123C] dark:text-[#FDA4AF] hover:bg-[#FECDD3] dark:hover:bg-[#E11D48]/35'
                                  : 'border-[#FECDD3] dark:border-[#E11D48]/50 bg-[#FFF1F2] dark:bg-[#E11D48]/15 text-[#BE123C] dark:text-[#FB7185] hover:bg-[#FFE4E6] dark:hover:bg-[#E11D48]/30'
                              }`}
                              title={hasVitals ? `Edit Vitals (${vitalsSummary})` : 'Enter Patient Vitals (BP, Pulse, Temp, SpO2, Weight, Height)'}
                            >
                              <HeartPulse className="w-3 h-3 shrink-0" />
                              <span>{hasVitals ? 'Vitals ✓' : 'Vitals'}</span>
                            </button>
                          )}
                          {canCreateLab && onCreateLabOrder && (
                            <button
                              type="button"
                              onClick={() => openOrderLabModal(a)}
                              className={`${actionBtnBaseCls} border-[#DDD6FE] dark:border-[#7C3AED]/50 bg-[#F5F3FF] dark:bg-[#7C3AED]/15 text-[#6D28D9] dark:text-[#C4B5FD] hover:bg-[#EDE9FE] dark:hover:bg-[#7C3AED]/35`}
                              title="Order Blood Tests / Packages"
                            >
                              <FlaskConical className="w-3 h-3 shrink-0" />
                              <span>Tests</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setReportsAppt(a)}
                            className={`${actionBtnBaseCls} border-[#BFDBFE] dark:border-[#2563EB]/50 bg-[#EFF6FF] dark:bg-[#2563EB]/15 text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#DBEAFE] dark:hover:bg-[#2563EB]/35`}
                            title="Enter & Print Lab Reports"
                          >
                            <FileText className="w-3 h-3 shrink-0" />
                            <span>Reports{linkedOrders.length > 0 ? ` (${linkedOrders.length})` : ''}</span>
                          </button>
                          {canCreateInvoice && onCreateInvoice && (
                            <button
                              type="button"
                              onClick={() => openChargeModal(a, 'Procedure Charges')}
                              className={`${actionBtnBaseCls} border-[#FDE68A] dark:border-[#D97706]/50 bg-[#FFFBEB] dark:bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24] hover:bg-[#FEF3C7] dark:hover:bg-[#D97706]/35`}
                              title="Generate Bill for Procedure or Bed Charges"
                            >
                              <BedDouble className="w-3 h-3 shrink-0" />
                              <span>Proc/Bed</span>
                            </button>
                          )}
                          {canSeeFinance && (
                            <button
                              type="button"
                              onClick={() => openConsolidatedBillModal(a, 'all')}
                              className={`${actionBtnBaseCls} border-[#A7F3D0] dark:border-[#059669]/50 bg-[#ECFDF5] dark:bg-[#059669]/15 text-[#047857] dark:text-[#34D399] hover:bg-[#D1FAE5] dark:hover:bg-[#059669]/35`}
                              title="Consolidated Bill (OP + IP + Lab)"
                            >
                              <Receipt className="w-3 h-3 shrink-0" />
                              <span>Bill</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              printManualPrescriptionLetterhead(
                                a,
                                patients.find((p) => p.id === a.patientId),
                                doctors.find((d) => d.id === a.doctorId)
                              )
                            }
                            className={`${actionBtnBaseCls} border-[#99F6E4] dark:border-[#0F766E]/50 bg-[#F0FDFA] dark:bg-[#0F766E]/15 text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/35`}
                            title="Print A4 Letterhead for Manual Prescription"
                          >
                            <Printer className="w-3 h-3 shrink-0" />
                            <span>Letterhead</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openMessageModal(a)}
                            className={`${actionBtnBaseCls} border-[#BBF7D0] dark:border-[#16A34A]/50 bg-[#F0FDF4] dark:bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80] hover:bg-[#DCFCE7] dark:hover:bg-[#16A34A]/35`}
                            title="Send Follow-up or Reminder Message"
                          >
                            <MessageSquare className="w-3 h-3 shrink-0" />
                            <span>{a.followUpDate || a.status === 'Completed' ? 'F/U Msg' : 'Msg'}</span>
                          </button>
                          {onUploadDocuments && (
                            <button
                              type="button"
                              onClick={() => {
                                setFilesInitialMode('upload');
                                setFilesAppt(a);
                              }}
                              className={`${actionBtnBaseCls} border-[#C7D2FE] dark:border-[#4F46E5]/50 bg-[#EEF2FF] dark:bg-[#4F46E5]/15 text-[#4338CA] dark:text-[#A5B4FC] hover:bg-[#E0E7FF] dark:hover:bg-[#4F46E5]/35`}
                              title="Upload Files or Capture Photo for this Appointment"
                            >
                              <Upload className="w-3 h-3 shrink-0" />
                              <span>Files{docCount > 0 ? ` (${docCount})` : ''}</span>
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
      )}
        </>
      )}

      {/* BOOK APPOINTMENT MODAL */}
      <Modal open={modalOpen} onClose={closeModal} title="Book Appointment" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label="Patient (Search by Name or Phone Number)" required>
            <PatientSearchPicker
              patients={patients}
              value={patientId}
              onChange={setPatientId}
              autoFocus
            />
          </Field>
          <Field label="Doctor" required>
            <select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className={inputCls}>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.department} ({formatCurrency(d.fee)})</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Date" required>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Time Slot" required>
              <select value={timeSlot} onChange={(e) => setTimeSlot(e.target.value)} className={`${inputCls} font-mono`}>
                {ROUND_THE_CLOCK_TIME_SLOTS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          </div>
          {eligibleValidOpAppt && (
            <div className="p-3 rounded-lg bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#86EFAC] dark:border-[#16A34A]/50 space-y-1.5">
              <label className="flex items-center justify-between gap-2 text-xs font-semibold text-[#15803D] dark:text-[#4ADE80] cursor-pointer select-none">
                <span className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useValidOp}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setUseValidOp(checked);
                      if (checked) setVisitType('Follow-up');
                    }}
                    className="rounded border-[#15803D] text-[#15803D] dark:text-[#4ADE80]"
                  />
                  Book without fee as Valid OP (15-Day Follow-up)
                </span>
                <span className="font-mono">{useValidOp ? '₹0 Fee' : formatCurrency(doctors.find((d) => d.id === doctorId)?.fee || 0)}</span>
              </label>
              <div className="text-[11px] text-[#166534] dark:text-[#86EFAC] font-mono">
                Paid OP: {eligibleValidOpAppt.appt.appointmentNo} ({eligibleValidOpAppt.appt.date} ·{' '}
                {eligibleValidOpAppt.daysSince === 0 ? 'Same day' : `${eligibleValidOpAppt.daysSince}d ago`}) · Free OP valid till {eligibleValidOpAppt.validUntil}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3.5 items-end">
            <Field label="Visit Type">
              <select value={visitType} onChange={(e) => setVisitType(e.target.value as Appointment['visitType'])} className={inputCls}>
                <option>OPD</option>
                <option>Walk-in</option>
                <option>Follow-up</option>
                <option>Online</option>
              </select>
            </Field>
            <div className="px-3 py-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between text-xs">
              <span className="text-[#64748B] dark:text-[#94A3B8]">OP Fee</span>
              <span className={`font-mono font-semibold tabular-nums ${eligibleValidOpAppt && useValidOp ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#0F172A] dark:text-[#F1F5F9]'}`}>
                {eligibleValidOpAppt && useValidOp ? '₹0 (Valid OP)' : formatCurrency(doctors.find((d) => d.id === doctorId)?.fee || 0)}
              </span>
            </div>
          </div>
          <Field label="Appointment Notes">
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} placeholder="Reason for visit..." />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={closeModal} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving || !patientId || !doctorId} className={btnPrimaryCls}>{saving ? 'Booking...' : 'Confirm & Generate Token'}</button>
          </div>
        </form>
      </Modal>

      {/* ORDER BLOOD TESTS MODAL */}
      <Modal
        open={Boolean(orderAppt)}
        onClose={() => !orderingLab && setOrderAppt(null)}
        title="Order Blood Tests / Packages"
        subtitle={orderAppt ? `${orderAppt.patientName} · ${orderAppt.appointmentNo} · ${orderAppt.doctorName}` : ''}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleOrderBloodTests} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Search CBP, LFT, Lipid, HbA1c, package..."
                className={`${inputCls} pl-8 py-1.5 text-xs`}
                autoFocus
              />
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg text-xs">
              {(['all', 'tests', 'packages'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCatalogFilter(k)}
                  className={`px-2.5 py-1 rounded-md capitalize cursor-pointer ${
                    catalogFilter === k ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm font-medium' : 'text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          {selectedCatalogItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 p-2.5 bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#CCFBF1] dark:border-[#0F766E]/40 rounded-lg">
              {selectedCatalogItems.map((t) => (
                <span key={t.id} className="inline-flex items-center gap-1 px-2 py-0.5 bg-white dark:bg-[#111827] border border-[#99F6E4] dark:border-[#0F766E]/50 rounded text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF]">
                  {t.name}
                  <button type="button" onClick={() => toggleTestSelection(t.id)} className="text-[#0F766E]/70 hover:text-[#DC2626] dark:hover:text-[#FCA5A5] cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <span className="ml-auto font-mono text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums">
                Total: {formatCurrency(selectedOrderTotal)}
              </span>
            </div>
          )}

          <div className="max-h-56 overflow-y-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
            {filteredCatalog.length === 0 ? (
              <div className="p-4 text-xs text-center text-[#64748B] dark:text-[#94A3B8]">No active tests or packages found.</div>
            ) : (
              filteredCatalog.map((t) => {
                const checked = selectedTestIds.includes(t.id);
                return (
                  <label
                    key={t.id}
                    className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer text-xs ${
                      checked ? 'bg-[#F0FDFA] dark:bg-[#0F766E]/15' : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTestSelection(t.id)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">{t.name}</div>
                      <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-mono">
                        {t.testCode} · {t.sampleType} · {(t.parameters || []).length} param(s)
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums shrink-0">
                      {formatCurrency(t.price)}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <div className={`grid gap-3 ${orderPaymentStatus === 'Paid' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
            <Field label="Priority">
              <select value={priority} onChange={(e) => setPriority(e.target.value as LabOrder['priority'])} className={inputCls}>
                <option value="Routine">Routine</option>
                <option value="Urgent">Urgent</option>
                <option value="STAT">STAT</option>
              </select>
            </Field>
            <Field label="Payment Status">
              <select value={orderPaymentStatus} onChange={(e) => setOrderPaymentStatus(e.target.value as 'Paid' | 'Pending')} className={inputCls}>
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
              </select>
            </Field>
            {orderPaymentStatus === 'Paid' && (
              <Field label="Payment Mode">
                <select value={orderPaymentMode} onChange={(e) => setOrderPaymentMode(e.target.value as 'Cash' | 'PhonePe' | 'DMK Account')} className={inputCls}>
                  <option value="Cash">Cash</option>
                  <option value="PhonePe">PhonePe</option>
                  <option value="DMK Account">DMK Account</option>
                </select>
              </Field>
            )}
          </div>
          <Field label="Clinical Notes">
            <input value={clinicalNotes} onChange={(e) => setClinicalNotes(e.target.value)} className={inputCls} placeholder="Fasting / clinical indication..." />
          </Field>

          <div className="flex justify-between items-center pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <span className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
              {selectedCatalogItems.length} selected · Combined order: {formatCurrency(selectedOrderTotal)}
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setOrderAppt(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" disabled={orderingLab || selectedCatalogItems.length === 0} className={btnPrimaryCls}>
                {orderingLab ? 'Ordering...' : 'Create Combined Lab Order'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* LINKED LAB REPORTS LIST MODAL */}
      <Modal
        open={Boolean(reportsAppt)}
        onClose={() => setReportsAppt(null)}
        title="Blood Test Reports"
        subtitle={reportsAppt ? `${reportsAppt.patientName} · ${reportsAppt.appointmentNo} · ${reportsAppt.date}` : ''}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {activeReportOrders.length} linked blood test order(s) for this appointment
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const printableOrders = activeReportOrders.filter((o) => o.reportStatus !== 'Cancelled');
                const pat = reportsAppt ? patientById.get(reportsAppt.patientId) : undefined;
                if (printableOrders.length < 2 || !pat) return null;
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => printCombinedLabReportPdf(pat, printableOrders)}
                      className={btnPrimaryCls}
                      title="Print all tests in this consultation as a single laboratory report"
                    >
                      <Printer className="w-3.5 h-3.5" /> Single Report ({printableOrders.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadCombinedLabReportPdf(pat, printableOrders)}
                      className={btnSecondaryCls}
                      title="Download all tests in this consultation as one PDF report"
                    >
                      <Download className="w-3.5 h-3.5" /> Single PDF
                    </button>
                  </>
                );
              })()}
              {canCreateLab && onCreateLabOrder && reportsAppt && (
                <button
                  type="button"
                  onClick={() => {
                    const target = reportsAppt;
                    setReportsAppt(null);
                    openOrderLabModal(target);
                  }}
                  className={btnSecondaryCls}
                >
                  <FlaskConical className="w-3.5 h-3.5" /> Order Tests
                </button>
              )}
            </div>
          </div>

          {activeReportOrders.length === 0 ? (
            <EmptyState
              icon={<FlaskConical className="w-5 h-5" />}
              title="No blood tests ordered yet"
              description="Use Order Tests to add blood tests or packages for this appointment."
            />
          ) : (
            <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
              {activeReportOrders.map((o) => {
                const pat = patientById.get(o.patientId);
                return (
                  <div key={o.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{o.testName}</span>
                        <StatusText status={o.reportStatus} />
                      </div>
                      <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums mt-0.5">
                        {o.orderNo} · {o.sampleBarcode || '-'} · {o.sampleStatus} · {formatCurrency(o.price)} ({o.paymentStatus === 'Paid' && o.paymentMode ? `Paid · ${o.paymentMode}` : o.paymentStatus || 'Pending'})
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canEditLab && onUpdateLabOrder && (!['Released', 'Cancelled'].includes(o.reportStatus) || canApproveLab) && (
                        <button onClick={() => openReportEditor(o)} className={btnSecondaryCls}>
                          <Pencil className="w-3.5 h-3.5" /> {o.reportStatus === 'Pending' ? 'Enter Report' : 'Edit Report'}
                        </button>
                      )}
                      <button onClick={() => printLabReportPdf(o, pat)} className={btnGhostCls} title="Print Report">
                        <Printer className="w-3.5 h-3.5" /> Print
                      </button>
                      <button onClick={() => downloadLabReportPdf(o, pat)} className={btnGhostCls} title="Download PDF">
                        <Download className="w-3.5 h-3.5" /> PDF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* ENTER / EDIT REPORT MODAL */}
      <Modal
        open={Boolean(editReportOrder)}
        onClose={() => !savingReport && setEditReportOrder(null)}
        title={`Enter Lab Report · ${editReportOrder?.orderNo || ''}`}
        subtitle={editReportOrder ? `${editReportOrder.patientName} · ${editReportOrder.testName}` : ''}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className={`grid gap-3 p-3 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg ${editPaymentStatus === 'Paid' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
            <Field label="Sample Status">
              <select value={editSampleStatus} onChange={(e) => setEditSampleStatus(e.target.value as LabOrder['sampleStatus'])} className={`${inputCls} py-1.5 text-xs`}>
                <option>Pending Collection</option>
                <option>Collected</option>
                <option>Accepted</option>
                <option>Rejected</option>
              </select>
            </Field>
            <Field label="Payment Status">
              <select value={editPaymentStatus} onChange={(e) => setEditPaymentStatus(e.target.value as 'Paid' | 'Pending')} className={`${inputCls} py-1.5 text-xs`}>
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
              </select>
            </Field>
            {editPaymentStatus === 'Paid' && (
              <Field label="Payment Mode">
                <select value={editPaymentMode} onChange={(e) => setEditPaymentMode(e.target.value as 'Cash' | 'PhonePe' | 'DMK Account')} className={`${inputCls} py-1.5 text-xs`}>
                  <option value="Cash">Cash</option>
                  <option value="PhonePe">PhonePe</option>
                  <option value="DMK Account">DMK Account</option>
                </select>
              </Field>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8] sticky top-0">
                  <th className="py-2 px-3 font-medium">Parameter</th>
                  <th className="py-2 px-3 font-medium">Result</th>
                  <th className="py-2 px-3 font-medium">Unit</th>
                  <th className="py-2 px-3 font-medium">Reference Range</th>
                </tr>
              </thead>
              <tbody>
                {paramDraft.map((p, idx) => {
                  const showSection = p.section && (idx === 0 || paramDraft[idx - 1]?.section !== p.section);
                  return (
                    <React.Fragment key={idx}>
                      {showSection && (
                        <tr className="bg-[#F0FDFA] dark:bg-[#0F766E]/15 border-b border-[#CCFBF1] dark:border-[#0F766E]/40">
                          <td colSpan={4} className="py-1.5 px-3 font-semibold text-[#0F766E] dark:text-[#2DD4BF]">{p.section}</td>
                        </tr>
                      )}
                      <tr className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                        <td className="py-2 px-3 font-medium text-[#0F172A] dark:text-[#F1F5F9]">{p.name}</td>
                        <td className="py-1.5 px-3">
                          <input
                            value={p.value || ''}
                            onChange={(e) => {
                              const next = [...paramDraft];
                              next[idx] = { ...next[idx], value: e.target.value };
                              setParamDraft(next);
                            }}
                            placeholder="Enter value"
                            className={`${inputCls} py-1 text-xs font-mono`}
                          />
                        </td>
                        <td className="py-2 px-3 font-mono text-[#64748B] dark:text-[#94A3B8]">{p.unit || '-'}</td>
                        <td className="py-2 px-3 font-mono text-[#64748B] dark:text-[#94A3B8]">{p.refRange || '-'}</td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Field label="Clinical Remarks">
            <textarea rows={2} value={editRemarks} onChange={(e) => setEditRemarks(e.target.value)} className={inputCls} placeholder="Interpretation or pathologist remarks..." />
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <button
              type="button"
              onClick={() => editReportOrder && printLabReportPdf({ ...editReportOrder, parameters: paramDraft, remarks: editRemarks }, patientById.get(editReportOrder.patientId))}
              className={btnGhostCls}
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={savingReport} onClick={() => handleSaveReport('Draft')} className={btnSecondaryCls}>
                Save Draft
              </button>
              <button type="button" disabled={savingReport} onClick={() => handleSaveReport('Entered')} className={btnSecondaryCls}>
                Save Report
              </button>
              {canApproveLab && (
                <button type="button" disabled={savingReport} onClick={() => handleSaveReport('Released')} className={btnPrimaryCls}>
                  Verify &amp; Release
                </button>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* CONSOLIDATED OP / LAB / PROC-BED BILL MODAL */}
      <Modal
        open={Boolean(billAppt)}
        onClose={() => setBillAppt(null)}
        title="Consolidated Bill (OP / Lab / Proc-Bed)"
        subtitle={billAppt ? `${billAppt.patientName} · ${billAppt.patientCode || ''}` : ''}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg text-xs">
              <button
                type="button"
                onClick={() => switchBillScope('all')}
                className={`px-3 py-1 rounded-md cursor-pointer ${billScope === 'all' ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm font-medium' : 'text-[#64748B] dark:text-[#94A3B8]'}`}
              >
                All OP / Lab / Proc-Bed
              </button>
              <button
                type="button"
                onClick={() => switchBillScope('visit')}
                className={`px-3 py-1 rounded-md cursor-pointer ${billScope === 'visit' ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm font-medium' : 'text-[#64748B] dark:text-[#94A3B8]'}`}
              >
                This Visit Date ({billAppt?.date})
              </button>
            </div>
            <div className="flex items-center gap-2">
              {canCreateInvoice && onCreateInvoice && billAppt && (
                <button
                  type="button"
                  onClick={() => {
                    const target = billAppt;
                    setBillAppt(null);
                    openChargeModal(target, 'Procedure Charges');
                  }}
                  className={btnSecondaryCls}
                >
                  <Plus className="w-3.5 h-3.5" /> Procedure / Bed Bill
                </button>
              )}
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Pharmacy excluded · Uncheck any item to omit</span>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
            {billCandidates.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No OP, Lab, or Proc/Bed charges found for this selection.</div>
            ) : (
              billCandidates.map((c) => {
                const checked = Boolean(billSelection[c.key]);
                return (
                  <label
                    key={c.key}
                    className={`flex items-start gap-3 px-3.5 py-2.5 text-xs cursor-pointer ${checked ? 'bg-white dark:bg-[#111827]' : 'bg-[#F8FAFC] dark:bg-[#0F172A] opacity-70'}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={checked}
                      onChange={(e) => setBillSelection((prev) => ({ ...prev, [c.key]: e.target.checked }))}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[10px] font-semibold uppercase text-[#0F766E] dark:text-[#2DD4BF]">{c.section}</span>
                        <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{c.description}</span>
                      </div>
                      <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {c.date} · {c.refNo}
                        {c.note ? ` · ${c.note}` : ''}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{formatCurrency(c.amount)}</div>
                      {c.paid > 0 && <div className="text-[10px] text-[#15803D] dark:text-[#4ADE80]">Paid: {formatCurrency(c.paid)}</div>}
                    </div>
                  </label>
                );
              })
            )}
          </div>

          {consolidatedBillData && (
            <div className="space-y-3 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    <span>OP Discount</span>
                    <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">Sub: {formatCurrency(opSubtotal)}</span>
                  </div>
                  <DiscountInput
                    label=""
                    subtotal={opSubtotal}
                    mode={opDiscountMode}
                    value={opDiscountValue}
                    onModeChange={setOpDiscountMode}
                    onValueChange={setOpDiscountValue}
                    compact
                  />
                  <div className="flex justify-between text-[11px] font-mono text-[#0F766E] dark:text-[#2DD4BF]">
                    <span>Disc: -{formatCurrency(opDiscountAmt)}</span>
                    <span>Net: {formatCurrency(Math.max(0, opSubtotal - opDiscountAmt))}</span>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    <span>Lab Discount</span>
                    <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">Sub: {formatCurrency(labSubtotal)}</span>
                  </div>
                  <DiscountInput
                    label=""
                    subtotal={labSubtotal}
                    mode={labDiscountMode}
                    value={labDiscountValue}
                    onModeChange={setLabDiscountMode}
                    onValueChange={setLabDiscountValue}
                    compact
                  />
                  <div className="flex justify-between text-[11px] font-mono text-[#0F766E] dark:text-[#2DD4BF]">
                    <span>Disc: -{formatCurrency(labDiscountAmt)}</span>
                    <span>Net: {formatCurrency(Math.max(0, labSubtotal - labDiscountAmt))}</span>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    <span>Proc / Bed Discount</span>
                    <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">Sub: {formatCurrency(procBedSubtotal)}</span>
                  </div>
                  <DiscountInput
                    label=""
                    subtotal={procBedSubtotal}
                    mode={procBedDiscountMode}
                    value={procBedDiscountValue}
                    onModeChange={setProcBedDiscountMode}
                    onValueChange={setProcBedDiscountValue}
                    compact
                  />
                  <div className="flex justify-between text-[11px] font-mono text-[#0F766E] dark:text-[#2DD4BF]">
                    <span>Disc: -{formatCurrency(procBedDiscountAmt)}</span>
                    <span>Net: {formatCurrency(Math.max(0, procBedSubtotal - procBedDiscountAmt))}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] px-3 py-2 text-xs font-mono tabular-nums space-y-1">
                <div className="flex justify-between text-[#64748B] dark:text-[#94A3B8]">
                  <span>Gross Subtotal (OP + Lab + Proc/Bed)</span>
                  <span>{formatCurrency(billSubtotal)}</span>
                </div>
                {billDiscountAmt > 0 && (
                  <div className="flex justify-between text-[#0F766E] dark:text-[#2DD4BF]">
                    <span>
                      Total Section Discounts
                      {[
                        opDiscountAmt > 0 ? `OP -${formatCurrency(opDiscountAmt)}` : '',
                        labDiscountAmt > 0 ? `Lab -${formatCurrency(labDiscountAmt)}` : '',
                        procBedDiscountAmt > 0 ? `Proc/Bed -${formatCurrency(procBedDiscountAmt)}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                        ? ` (${[
                            opDiscountAmt > 0 ? `OP -${formatCurrency(opDiscountAmt)}` : '',
                            labDiscountAmt > 0 ? `Lab -${formatCurrency(labDiscountAmt)}` : '',
                            procBedDiscountAmt > 0 ? `Proc/Bed -${formatCurrency(procBedDiscountAmt)}` : '',
                          ]
                            .filter(Boolean)
                            .join(', ')})`
                        : ''}
                    </span>
                    <span>-{formatCurrency(billDiscountAmt)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#0F172A] dark:text-[#F1F5F9] font-semibold">
                  <span>Net Payable</span>
                  <span>{formatCurrency(billNetTotal)}</span>
                </div>
                {billAlreadyPaid > 0 && (
                  <div className="flex justify-between text-[#15803D] dark:text-[#4ADE80]">
                    <span>Already Paid / Deposits</span>
                    <span>-{formatCurrency(billAlreadyPaid)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#0F766E] dark:text-[#2DD4BF] font-semibold pt-1 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                  <span>Payable Now</span>
                  <span>{formatCurrency(billPayableNow)}</span>
                </div>
              </div>

              <PaymentModeFields
                totalDue={billPayableNow}
                state={billPaymentState}
                onChange={setBillPaymentState}
                amountLabel="Amount Received Now (INR)"
              />

              {lastSavedBillMsg && billAppt && lastSavedBillMsg.appointmentId === billAppt.id && (
                <div className="px-3.5 py-2.5 rounded-lg bg-[#ECFDF5] dark:bg-[#059669]/15 border border-[#A7F3D0] dark:border-[#10B981]/40 text-xs text-[#065F46] dark:text-[#A7F3FC] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#059669] dark:text-[#34D399]" />
                    <span>
                      Payment saved for <strong>{lastSavedBillMsg.patientName}</strong>! Send receipt details on WhatsApp.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(lastSavedBillMsg.text).then(
                          () => onNotify?.('Payment receipt copied to clipboard.'),
                          () => onError?.('Unable to copy receipt.')
                        );
                      }}
                      className="h-7 px-2.5 rounded-md border border-[#6EE7B7] dark:border-[#10B981]/50 bg-white dark:bg-[#111827] text-[#047857] dark:text-[#6EE7B7] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copy Msg
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendBillWhatsApp(lastSavedBillMsg)}
                      className="h-7 px-3 rounded-md bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3 h-3" /> Send WhatsApp Msg
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-3 pt-3 border-t border-[#F1F5F9] dark:border-[#1E293B]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span>
                    Received Now: <strong className="text-[#15803D] dark:text-[#4ADE80]">{formatCurrency(billResolved.paidNow)}</strong>
                  </span>
                  <span className={billResolved.dueAfter > 0 ? 'text-[#B91C1C] dark:text-[#F87171] font-semibold' : 'text-[#0F766E] dark:text-[#2DD4BF] font-semibold'}>
                    Balance Due: {formatCurrency(billResolved.dueAfter)}
                  </span>
                </div>
                <div className={`grid gap-2 ${onUpdateAppointmentPayment ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'}`}>
                  {onUpdateAppointmentPayment && (
                    <button
                      type="button"
                      disabled={savingBillPayment || consolidatedBillData.lines.length === 0}
                      onClick={handleSaveBillPayment}
                      className={`${btnPrimaryCls} w-full h-9 text-xs px-3`}
                    >
                      <Check className="w-3.5 h-3.5" /> {savingBillPayment ? 'Saving...' : 'Save Payment'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={consolidatedBillData.lines.length === 0}
                    onClick={() => printConsolidatedBillPdf(consolidatedBillData)}
                    className={`${btnSecondaryCls} w-full h-9 text-xs px-3`}
                  >
                    <Printer className="w-3.5 h-3.5" /> Print Bill
                  </button>
                  <button
                    type="button"
                    disabled={consolidatedBillData.lines.length === 0}
                    onClick={() => handleSendBillWhatsApp()}
                    className="w-full h-9 px-3 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Send payment receipt on WhatsApp to this patient"
                  >
                    <Send className="w-3.5 h-3.5" /> WhatsApp Msg
                  </button>
                  <button
                    type="button"
                    disabled={consolidatedBillData.lines.length === 0}
                    onClick={() => downloadConsolidatedBillPdf(consolidatedBillData)}
                    className={`${btnSecondaryCls} w-full h-9 text-xs px-3`}
                  >
                    <Download className="w-3.5 h-3.5" /> Download PDF
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* COLLECT HOSPITAL DUE MODAL */}
      <Modal
        open={Boolean(collectDueTarget)}
        onClose={() => setCollectDueTarget(null)}
        title="Collect Pending Hospital Due"
        subtitle={collectDueTarget ? `${collectDueTarget.patientName} · ${collectDueTarget.refNo} (${collectDueTarget.category})` : ''}
      >
        {collectDueTarget && (
          <form onSubmit={handleConfirmCollectDue} className="space-y-4">
            {collectDueTarget.paid > 0 ? (
              <div className="px-3.5 py-2.5 rounded-lg bg-[#FFFBEB] dark:bg-[#D97706]/15 border border-[#FDE68A] dark:border-[#D97706]/50 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#92400E] dark:text-[#FDE68A]">
                  Partial Due — collect only remaining balance
                </span>
                <span className="font-mono font-bold text-[#DC2626] dark:text-[#F87171] tabular-nums">
                  {formatCurrency(collectDueTarget.due)}
                </span>
              </div>
            ) : (
              <div className="px-3.5 py-2.5 rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/40 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#991B1B] dark:text-[#FCA5A5]">
                  Amount Pending to Collect
                </span>
                <span className="font-mono font-bold text-[#DC2626] dark:text-[#F87171] tabular-nums">
                  {formatCurrency(collectDueTarget.due)}
                </span>
              </div>
            )}
            <DueCollectionFields
              totalDue={collectDueTarget.due}
              state={collectDueState}
              onChange={setCollectDueState}
            />
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <button type="button" onClick={() => setCollectDueTarget(null)} className={btnSecondaryCls}>Cancel</button>
              <button
                type="submit"
                disabled={
                  savingCollectDue ||
                  resolveDueCollection(collectDueTarget.due, collectDueState).collected <= 0 ||
                  resolveDueCollection(collectDueTarget.due, collectDueState).isOver
                }
                className={btnPrimaryCls}
              >
                <Check className="w-3.5 h-3.5" /> {savingCollectDue ? 'Saving...' : 'Save Due Collection'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* GENERATE PROCEDURE / BED CHARGES BILL MODAL */}
      <Modal
        open={Boolean(chargeAppt)}
        onClose={() => setChargeAppt(null)}
        title="Generate Procedure / Bed Charges Bill"
        subtitle={chargeAppt ? `${chargeAppt.patientName} · ${chargeAppt.appointmentNo} · ${chargeAppt.doctorName}` : ''}
        maxWidth="max-w-2xl"
      >
        {savedChargeInvoice ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#BBF7D0] dark:border-[#16A34A]/50 bg-[#F0FDF4] dark:bg-[#16A34A]/15 p-4 space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#15803D] dark:text-[#4ADE80]">
                <Check className="w-4 h-4" /> Bill Generated: <span className="font-mono">{savedChargeInvoice.invoiceNo}</span>
              </div>
              <div className="text-xs text-[#166534] dark:text-[#86EFAC] font-mono tabular-nums">
                {savedChargeInvoice.category} · Total: {formatCurrency(savedChargeInvoice.totalAmount)} · Paid: {formatCurrency(savedChargeInvoice.paidAmount)} · Balance: {formatCurrency(savedChargeInvoice.balanceDue)} ({savedChargeInvoice.paymentStatus})
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => printInvoicePdf(savedChargeInvoice)}
                className={btnPrimaryCls}
              >
                <Printer className="w-3.5 h-3.5" /> Print Bill
              </button>
              <button
                type="button"
                onClick={() => downloadInvoicePdf(savedChargeInvoice)}
                className={btnSecondaryCls}
              >
                <Download className="w-3.5 h-3.5" /> Download PDF
              </button>
              {chargeAppt && (
                <button
                  type="button"
                  onClick={() => {
                    const target = chargeAppt;
                    setChargeAppt(null);
                    setSavedChargeInvoice(null);
                    openConsolidatedBillModal(target, 'all');
                  }}
                  className={btnSecondaryCls}
                >
                  <Receipt className="w-3.5 h-3.5" /> Consolidated Bill
                </button>
              )}
              <button
                type="button"
                onClick={() => setChargeAppt(null)}
                className={btnGhostCls}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveChargeBill} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg text-xs">
                {(['Procedure Charges', 'Admission & Bed Charges'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setChargeCategory(cat)}
                    className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                      chargeCategory === cat ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm font-medium' : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {cat === 'Procedure Charges' ? 'Procedure Charges' : 'Bed / Room Charges'}
                  </button>
                ))}
              </div>
              <input
                type="date"
                value={chargeDate}
                onChange={(e) => setChargeDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg font-mono"
              />
            </div>

            <div>
              <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mb-1.5">Quick add</div>
              <div className="flex flex-wrap gap-1.5">
                {(chargeCategory === 'Procedure Charges' ? PROCEDURE_PRESETS : BED_PRESETS).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => addChargePreset(preset)}
                    className="px-2 py-1 text-[11px] rounded border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-[#334155] dark:text-[#CBD5E1] hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-[#64748B] dark:text-[#94A3B8]">
                  <tr>
                    <th className="py-2 px-3 text-left font-medium">Description</th>
                    <th className="py-2 px-2 text-right font-medium w-20">{chargeCategory === 'Admission & Bed Charges' ? 'Days' : 'Qty'}</th>
                    <th className="py-2 px-2 text-right font-medium w-28">Rate (INR)</th>
                    <th className="py-2 px-2 text-right font-medium w-24">Amount</th>
                    <th className="py-2 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                  {chargeItems.map((it) => {
                    const amt = (Number(it.qty) || 0) * (Number(it.unitPrice) || 0);
                    return (
                      <tr key={it.id}>
                        <td className="p-2">
                          <input
                            required
                            value={it.name}
                            onChange={(e) =>
                              setChargeItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x)))
                            }
                            placeholder={chargeCategory === 'Procedure Charges' ? 'e.g. Wound Dressing' : 'e.g. General Ward Bed'}
                            className={inputCls}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={1}
                            step="1"
                            required
                            value={it.qty}
                            onChange={(e) =>
                              setChargeItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)))
                            }
                            className={`${inputCls} text-right font-mono`}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            required
                            value={it.unitPrice}
                            onChange={(e) =>
                              setChargeItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, unitPrice: Math.max(0, Number(e.target.value) || 0) } : x)))
                            }
                            className={`${inputCls} text-right font-mono`}
                          />
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {formatCurrency(amt)}
                        </td>
                        <td className="p-2 text-center">
                          {chargeItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setChargeItems((prev) => prev.filter((x) => x.id !== it.id))}
                              className="text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] cursor-pointer"
                              title="Remove row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-3 py-2 bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <button
                  type="button"
                  onClick={() =>
                    setChargeItems((prev) => [...prev, { id: `${Date.now()}_${prev.length}`, name: '', qty: 1, unitPrice: 0 }])
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Line Item
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <DiscountInput
                label="Discount"
                subtotal={chargeSubtotal}
                mode={chargeDiscountMode}
                value={chargeDiscountValue}
                onModeChange={setChargeDiscountMode}
                onValueChange={setChargeDiscountValue}
              />
              <Field label="GST %">
                <input
                  type="number"
                  min={0}
                  max={28}
                  step="any"
                  value={chargeGstPct}
                  onChange={(e) => setChargeGstPct(Math.max(0, Number(e.target.value) || 0))}
                  className={`${inputCls} font-mono`}
                />
              </Field>
            </div>

            <PaymentModeFields
              totalDue={chargeTotal}
              state={chargePaymentState}
              onChange={setChargePaymentState}
            />

            <Field label="Notes (optional)">
              <input value={chargeNotes} onChange={(e) => setChargeNotes(e.target.value)} className={inputCls} />
            </Field>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <div className="text-xs font-mono tabular-nums space-y-0.5">
                <div>
                  Subtotal: {formatCurrency(chargeSubtotal)}
                  {chargeGstAmount > 0 ? ` · GST: ${formatCurrency(chargeGstAmount)}` : ''}
                  {chargeDiscount > 0 ? ` · Disc: -${formatCurrency(chargeDiscount)}` : ''}
                </div>
                <div className="text-sm font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                  Total: {formatCurrency(chargeTotal)} · Balance Due: {formatCurrency(chargeResolved.dueAfter)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setChargeAppt(null)} className={btnSecondaryCls}>
                  Cancel
                </button>
                <button type="submit" disabled={savingCharge || chargeItems.every((i) => !i.name.trim())} className={btnPrimaryCls}>
                  {savingCharge ? 'Generating...' : 'Generate Bill'}
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* FOLLOW-UP CALL DONE & CALL REMARKS MODAL (Appointments & Prescriptions) */}
      <Modal
        open={Boolean(callDoneAppt || callDoneRx)}
        onClose={() => {
          if (!savingCallDone) {
            setCallDoneAppt(null);
            setCallDoneRx(null);
          }
        }}
        title={
          callDoneAppt
            ? `Follow-up Call · ${callDoneAppt.patientName}`
            : callDoneRx
              ? `Follow-up Call · ${callDoneRx.patientName}`
              : 'Follow-up Call'
        }
        maxWidth="max-w-lg"
      >
        {(callDoneAppt || callDoneRx) && (() => {
          const patientId = callDoneAppt ? callDoneAppt.patientId : callDoneRx!.patientId;
          const refNo = callDoneAppt ? callDoneAppt.appointmentNo : callDoneRx!.rxNumber;
          const doctorName = callDoneAppt ? callDoneAppt.doctorName : callDoneRx!.doctorName;
          const followUpDate = callDoneAppt ? callDoneAppt.followUpDate : callDoneRx!.followUpDate;
          const adviceText = callDoneAppt ? callDoneAppt.remarks : callDoneRx!.diagnosis;
          const pat = patientById.get(patientId);
          const phone = pat?.phone || pat?.whatsapp || '';
          const quickPresets = [
            'Confirmed visit',
            'Will visit in 2-3 days',
            'Requested reschedule',
            'Already visited',
            'No answer / Switched off',
          ];
          return (
            <form onSubmit={handleSaveCallDone} className="space-y-4">
              <div className="p-3 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg space-y-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF]">{refNo}</span>
                    {' · '}
                    {doctorName}
                  </div>
                  <div className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">
                    Follow-up: <strong>{followUpDate}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">Phone: {phone || '-'}</span>
                  {adviceText && (
                    <span className="text-[#64748B] dark:text-[#94A3B8] truncate max-w-[260px]" title={adviceText}>
                      {callDoneAppt ? 'Advice:' : 'Dx:'} {adviceText}
                    </span>
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-[#BBF7D0] dark:border-[#16A34A]/50 bg-[#ECFDF5]/60 dark:bg-[#059669]/15 text-xs font-medium text-[#14532D] dark:text-[#86EFAC] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={callDoneChecked}
                  onChange={(e) => setCallDoneChecked(e.target.checked)}
                  className="rounded border-[#15803D] text-[#15803D] dark:text-[#4ADE80]"
                />
                <span>Mark follow-up call as Completed</span>
              </label>

              <div className="space-y-2">
                <Field label="Call Remarks (optional)">
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={callRemarksDraft}
                    onChange={(e) => setCallRemarksDraft(e.target.value)}
                    placeholder="Enter call outcome, patient response, rescheduled date, or notes..."
                    className={inputCls}
                    autoFocus
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-1.5">
                  {quickPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setCallRemarksDraft((prev) =>
                          prev.trim()
                            ? prev.toLowerCase().includes(preset.toLowerCase())
                              ? prev
                              : `${prev.trim()} · ${preset}`
                            : preset
                        )
                      }
                      className="px-2 py-1 text-[11px] rounded border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-[#334155] dark:text-[#CBD5E1] hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <button
                  type="button"
                  disabled={savingCallDone}
                  onClick={() => {
                    setCallDoneAppt(null);
                    setCallDoneRx(null);
                  }}
                  className={btnSecondaryCls}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCallDone}
                  className={btnPrimaryCls}
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingCallDone
                    ? 'Saving...'
                    : callDoneChecked
                      ? 'Save Call Done'
                      : 'Save as Pending'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* FOLLOW-UP DATE & REMARKS MODAL */}
      <Modal
        open={Boolean(followUpAppt)}
        onClose={() => setFollowUpAppt(null)}
        title={followUpAppt ? `Follow-up & Remarks · ${followUpAppt.patientName}` : 'Follow-up & Remarks'}
        maxWidth="max-w-lg"
      >
        {followUpAppt && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveFollowUp(false);
            }}
            className="space-y-4"
          >
            <div className="p-3 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
              <div>
                <span className="font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF]">{followUpAppt.appointmentNo}</span>
                {' · '}
                {followUpAppt.doctorName}
              </div>
              <div className="font-mono text-[#64748B] dark:text-[#94A3B8]">Visit: {followUpAppt.date}</div>
            </div>

            <div className="space-y-2">
              <Field label="Follow-up Date">
                <input
                  type="date"
                  value={fuDate}
                  onChange={(e) => setFuDate(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-1.5">
                {[3, 7, 15, 30].map((days) => {
                  const base = followUpAppt.date >= todayStr() ? followUpAppt.date : todayStr();
                  const target = addDaysIso(base, days);
                  const active = fuDate === target;
                  return (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setFuDate(target)}
                      className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] border-[#E2E8F0] dark:border-[#1E293B] hover:border-[#0F766E]'
                      }`}
                    >
                      +{days} Days
                    </button>
                  );
                })}
                {fuDate && (
                  <button
                    type="button"
                    onClick={() => setFuDate('')}
                    className="px-2.5 py-1 text-xs rounded-md border border-[#E2E8F0] dark:border-[#1E293B] text-[#64748B] dark:text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] cursor-pointer"
                  >
                    Clear Date
                  </button>
                )}
              </div>
            </div>

            <Field label="Remarks / Doctor Advice">
              <textarea
                rows={3}
                value={fuRemarks}
                onChange={(e) => setFuRemarks(e.target.value)}
                placeholder="Enter follow-up remarks, tests to bring, dietary/medication advice..."
                className={inputCls}
              />
            </Field>

            {followUpAppt.status !== 'Completed' && (
              <label className="flex items-center gap-2 text-xs text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={fuMarkDone}
                  onChange={(e) => setFuMarkDone(e.target.checked)}
                  className="rounded border-[#CBD5E1] dark:border-[#334155] text-[#0F766E] dark:text-[#2DD4BF]"
                />
                Also mark this appointment as Completed
              </label>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <button type="button" onClick={() => setFollowUpAppt(null)} className={btnSecondaryCls}>
                Cancel
              </button>
              <button type="submit" disabled={savingFu} className={btnSecondaryCls}>
                {savingFu ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                disabled={savingFu}
                onClick={() => handleSaveFollowUp(true)}
                className={btnPrimaryCls}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                {savingFu ? 'Saving...' : 'Save & Send Follow-up Msg'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* WHATSAPP MESSAGE MODAL (FOLLOW-UP / REMINDER) */}
      <Modal
        open={Boolean(msgAppt)}
        onClose={() => setMsgAppt(null)}
        title={msgAppt ? `Send Message · ${msgAppt.patientName}` : 'Send Message'}
        maxWidth="max-w-lg"
      >
        {msgAppt && (() => {
          const pat = patients.find((p) => p.id === msgAppt.patientId);
          const phone = pat?.whatsapp || pat?.phone || '';
          return (
            <form onSubmit={handleSendWhatsAppMsg} className="space-y-4">
              <div className="p-3 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-[#475569] dark:text-[#CBD5E1]">
                  <span className="font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF]">{msgAppt.appointmentNo}</span>
                  {' · '}
                  {msgAppt.doctorName}
                </div>
                <div className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">
                  {phone ? `WhatsApp: ${phone}` : <span className="text-[#B91C1C] dark:text-[#F87171]">No phone number on file</span>}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSwitchMsgKind('followup')}
                  className={`py-2 px-3 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    msgKind === 'followup'
                      ? 'bg-white dark:bg-[#111827] text-[#0F766E] dark:text-[#2DD4BF] shadow-sm'
                      : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  Follow-up Message
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMsgKind('reminder')}
                  className={`py-2 px-3 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    msgKind === 'reminder'
                      ? 'bg-white dark:bg-[#111827] text-[#0F766E] dark:text-[#2DD4BF] shadow-sm'
                      : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  Appointment Reminder
                </button>
              </div>

              {msgKind === 'followup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg">
                  <Field label="Follow-up Date">
                    <input
                      type="date"
                      value={msgFollowUpDate}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        setMsgFollowUpDate(nextDate);
                        setMsgSaveDetails(true);
                        setMsgText(buildFollowUpMessage(msgAppt, nextDate, msgRemarks));
                      }}
                      className={`${inputCls} font-mono`}
                    />
                  </Field>
                  <Field label="Remarks">
                    <input
                      value={msgRemarks}
                      onChange={(e) => {
                        const nextRem = e.target.value;
                        setMsgRemarks(nextRem);
                        setMsgSaveDetails(true);
                        setMsgText(buildFollowUpMessage(msgAppt, msgFollowUpDate, nextRem));
                      }}
                      placeholder="Follow-up remarks..."
                      className={inputCls}
                    />
                  </Field>
                  {canEdit && (
                    <label className="sm:col-span-2 flex items-center gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={msgSaveDetails}
                        onChange={(e) => setMsgSaveDetails(e.target.checked)}
                        className="rounded border-[#CBD5E1] dark:border-[#334155] text-[#0F766E] dark:text-[#2DD4BF]"
                      />
                      Save follow-up date & remarks to this appointment
                    </label>
                  )}
                </div>
              )}

              <Field label="Message Text">
                <textarea
                  rows={4}
                  required
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  className={inputCls}
                />
              </Field>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <button type="button" onClick={() => setMsgAppt(null)} className={btnSecondaryCls}>
                  Cancel
                </button>
                <button type="submit" disabled={sendingMsg || !msgText.trim()} className={btnPrimaryCls}>
                  <Send className="w-3.5 h-3.5" />
                  {sendingMsg ? 'Opening...' : 'Send on WhatsApp'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {onUploadDocuments && (
        <AppointmentFilesModal
          appointment={filesAppt}
          patient={filesAppt ? patientById.get(filesAppt.patientId) : undefined}
          initialMode={filesInitialMode}
          documents={documents}
          onClose={() => setFilesAppt(null)}
          onUpload={onUploadDocuments}
          onDelete={onDeleteDocument}
          canUpload={canUploadDocs}
          canDelete={canDeleteDocs}
        />
      )}

      {/* PATIENT VITALS ENTRY MODAL */}
      <Modal
        open={Boolean(vitalsAppt)}
        onClose={() => !savingVitals && setVitalsAppt(null)}
        title="Patient Vitals Entry"
        subtitle={
          vitalsAppt
            ? `${vitalsAppt.patientName} · Token #${vitalsAppt.tokenNo} · ${vitalsAppt.appointmentNo} · ${vitalsAppt.doctorName}`
            : ''
        }
        maxWidth="max-w-xl"
      >
        {vitalsAppt && (
          <form onSubmit={handleSaveVitals} className="space-y-4">
            {patientById.get(vitalsAppt.patientId)?.allergies && (
              <div className="px-3 py-2 rounded-lg bg-[#FEF2F2] dark:bg-[#DC2626]/15 border border-[#FECACA] dark:border-[#DC2626]/40 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                <strong>Known Allergies:</strong> {patientById.get(vitalsAppt.patientId)?.allergies}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field label="Blood Pressure (BP)">
                <input
                  value={vitalBp}
                  onChange={(e) => setVitalBp((prev) => formatBpInput(e.target.value, prev))}
                  inputMode="numeric"
                  maxLength={7}
                  placeholder="120/80"
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field label="Pulse (bpm)">
                <input
                  value={vitalPulse}
                  onChange={(e) => setVitalPulse(e.target.value)}
                  maxLength={30}
                  placeholder="72"
                  className={inputCls}
                />
              </Field>
              <Field label="Temp (°F)">
                <input
                  value={vitalTemp}
                  onChange={(e) => setVitalTemp(e.target.value)}
                  maxLength={30}
                  placeholder="98.6"
                  className={inputCls}
                />
              </Field>
              <Field label="SpO2 (%)">
                <input
                  value={vitalSpo2}
                  onChange={(e) => setVitalSpo2(e.target.value)}
                  maxLength={30}
                  placeholder="98%"
                  className={inputCls}
                />
              </Field>
              <Field label="Weight (kg)">
                <input
                  value={vitalWeight}
                  onChange={(e) => setVitalWeight(e.target.value)}
                  maxLength={30}
                  placeholder="70 kg"
                  className={inputCls}
                />
              </Field>
              <Field label="Height (cm)">
                <input
                  value={vitalHeight}
                  onChange={(e) => setVitalHeight(e.target.value)}
                  maxLength={30}
                  placeholder="168 cm"
                  className={inputCls}
                />
              </Field>
            </div>

            <Field label="Nursing / Vitals Notes (optional)">
              <textarea
                rows={2}
                value={vitalNotes}
                onChange={(e) => setVitalNotes(e.target.value)}
                maxLength={2000}
                placeholder="Any remarks (e.g., sitting BP, fasting, fever since morning)..."
                className={inputCls}
              />
            </Field>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Syncs directly to OPD Queue &amp; Patient Profile
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVitalsAppt(null)}
                  disabled={savingVitals}
                  className={btnSecondaryCls}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingVitals}
                  className={btnPrimaryCls}
                >
                  <HeartPulse className="w-4 h-4" />
                  {savingVitals ? 'Saving...' : 'Save Vitals'}
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

