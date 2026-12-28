import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, limit, query, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import {
  Activity,
  LayoutDashboard,
  Users,
  Calendar,
  CalendarCheck,
  Stethoscope,
  ClipboardList,
  BedDouble,
  FileText,
  Pill,
  Truck,
  FlaskConical,
  Receipt,
  FolderOpen,
  BarChart3,
  ArrowLeftRight,
  ShieldCheck,
  Building2,
  Search,
  Bell,
  LogOut,
  Menu,
  X,
  RefreshCw,
  HardDriveDownload,
  Wallet,
  WalletCards,
  ClipboardCheck,
  Cloud,
} from 'lucide-react';
import {
  auth,
  calcAgeFromDob,
  calcDobFromAge,
  clearDriveAccessToken,
  clip,
  db,
  getDriveAccessToken,
  googleProvider,
  newId,
  nowDisplay,
  requestDriveAccessToken,
  setDriveAccessToken,
  subscribeDriveToken,
  testConnection,
  todayStr,
} from './lib/firebase';
import {
  createImmutableRecord,
  createRecord,
  fetchCollection,
  hasPermission,
  logAudit,
  readSetting,
  removeRecord,
  saveSetting,
  updateRecord,
} from './lib/dataService';
import { CBP_LAB_TEST_DEF, LFT_LAB_TEST_DEF, LIPID_LAB_TEST_DEF, isSeeded, seedSampleHospitalData } from './lib/seed';
import { deleteFileBlob, formatBytes, isDriveStorageRef, syncLocalFileToCloud, uploadDocumentFile } from './lib/docVault';
import { formatMedicineName } from './components/ui/MedicineSearchPicker';
import { downloadFullBackupZip, saveFullBackupToDrive } from './lib/backup';
import { DriveAuthError } from './lib/driveVault';
import {
  Admission,
  AppNotification,
  Appointment,
  AuditLog,
  Consultation,
  DEFAULT_BRANDING,
  DashboardWidgetId,
  Distributor,
  Doctor,
  Expense,
  HmsModule,
  HospitalBrandingConfig,
  HospitalCounterClosing,
  HospitalDocument,
  Invoice,
  LabOrder,
  LabTest,
  Medicine,
  Patient,
  PharmacyClosedRxState,
  PharmacyCounterClosing,
  PharmacyPurchase,
  PharmacySale,
  Prescription,
  RelievingNote,
  RoleTemplate,
  StaffInvite,
  StaffMember,
  StockLog,
  WardBed,
  defaultPermissionsForRole,
  mergeBrandingConfig,
} from './lib/types';
import { setActiveBranding } from './lib/pdf';
import { DueSplitResolvedEntry } from './components/ui/DueCollectionFields';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { PatientDashboard } from './components/PatientDashboard';
import { DashboardView } from './components/modules/DashboardView';
import { PatientsView } from './components/modules/PatientsView';
import { AppointmentsView } from './components/modules/AppointmentsView';
import { DoctorsView } from './components/modules/DoctorsView';
import { OpdView } from './components/modules/OpdView';
import { IpdView } from './components/modules/IpdView';
import { PrescriptionsView } from './components/modules/PrescriptionsView';
import { PharmacyView } from './components/modules/PharmacyView';
import { DistributorsView } from './components/modules/DistributorsView';
import { DistributorBillPayload, DistributorPaymentPayload, DistributorServicePayload } from './components/modules/DistributorCardPanel';
import { LabView } from './components/modules/LabView';
import { BillingView } from './components/modules/BillingView';
import { DocumentsView } from './components/modules/DocumentsView';
import { StaffRolesView } from './components/modules/StaffRolesView';
import { ImportExportView, LastBackupMeta } from './components/modules/ImportExportView';
import { ReportsView } from './components/modules/ReportsView';
import { HospitalProfileView } from './components/modules/HospitalProfileView';
import { AdminExpensesView } from './components/modules/AdminExpensesView';
import { RelievingNotesModal } from './components/modules/RelievingNotesModal';
import { ToastContainer, ToastItem, btnPrimaryCls, btnSecondaryCls } from './components/ui/Primitives';
import { QuickAddPatientContext } from './components/ui/PatientSearchPicker';
import { ThemeProvider, ThemeToggleButton } from './lib/theme';

function buildInvoiceDueUpdate(
  inv: Invoice,
  amt: number,
  mode: string,
  staffName: string,
  dateStr: string,
  splitEntries?: DueSplitResolvedEntry[]
) {
  const maxCollect = Math.max(0, Number((inv.totalAmount - inv.paidAmount).toFixed(2)));
  const safeAmt = Number(Math.min(maxCollect, Math.max(0, amt)).toFixed(2));
  if (safeAmt <= 0) return null;
  const newPaid = Number(Math.min(inv.totalAmount, inv.paidAmount + safeAmt).toFixed(2));
  const rawBal = Math.max(0, Number((inv.totalAmount - newPaid).toFixed(2)));
  const bal = rawBal <= 0.01 ? 0 : rawBal;
  const prevHist = inv.paymentHistory ? [...inv.paymentHistory] : [];
  if (prevHist.length === 0 && inv.paidAmount > 0) {
    prevHist.push({
      date: inv.date,
      amount: inv.paidAmount,
      mode: inv.paymentMode || 'Cash',
      type: 'Initial',
      by: inv.cashierName || staffName,
    });
  }
  const nowMs = Date.now();
  const validSplits = (splitEntries || []).filter((s) => s.amount > 0);
  const newEntries =
    validSplits.length > 0
      ? validSplits.map((sp) => ({
          date: dateStr,
          amount: Number(Math.min(safeAmt, sp.amount).toFixed(2)),
          mode: sp.mode,
          type: 'Due Received' as const,
          by: staffName,
          timestampMs: nowMs,
        }))
      : [
          {
            date: dateStr,
            amount: safeAmt,
            mode,
            type: 'Due Received' as const,
            by: staffName,
            timestampMs: nowMs,
          },
        ];
  const nextHist = [...prevHist, ...newEntries].slice(-25);
  const nextSplits =
    validSplits.length > 1 || (validSplits.length > 0 && bal > 0.01)
      ? [
          ...validSplits.map((sp) => ({ mode: sp.mode, amount: sp.amount })),
          ...(bal > 0.01 ? [{ mode: 'Credit' as const, amount: bal }] : []),
        ]
      : undefined;
  return {
    safeAmt,
    patch: {
      paidAmount: newPaid,
      balanceDue: bal,
      paymentMode: validSplits.length > 1 ? 'Split' : mode,
      paymentStatus: (bal <= 0.01 ? 'Paid' : 'Partial') as 'Paid' | 'Partial',
      paymentHistory: nextHist,
      ...(nextSplits ? { splitPayments: nextSplits } : {}),
    },
  };
}

const SUPER_ADMIN_EMAIL = 'bhdstorys@gmail.com';
const IDLE_LOGOUT_MS = 30 * 60 * 1000;

const NAV_ITEMS: {
  id: HmsModule;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  activeCls: string;
}[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, iconColor: 'text-[#0D9488] dark:text-[#2DD4BF]', activeCls: 'bg-[#CCFBF1]/80 text-[#0F766E] dark:bg-[#0F766E]/25 dark:text-[#5EEAD4]' },
  { id: 'patients', label: 'Patients', icon: Users, iconColor: 'text-[#0284C7] dark:text-[#38BDF8]', activeCls: 'bg-[#E0F2FE] text-[#0369A1] dark:bg-[#0284C7]/25 dark:text-[#7DD3FC]' },
  { id: 'appointments', label: 'Appointments', icon: Calendar, iconColor: 'text-[#4F46E5] dark:text-[#818CF8]', activeCls: 'bg-[#E0E7FF] text-[#4338CA] dark:bg-[#4F46E5]/25 dark:text-[#A5B4FC]' },
  { id: 'doctors', label: 'Doctors', icon: Stethoscope, iconColor: 'text-[#0891B2] dark:text-[#22D3EE]', activeCls: 'bg-[#CFFAFE] text-[#0E7490] dark:bg-[#0891B2]/25 dark:text-[#67E8F9]' },
  { id: 'opd', label: 'OPD Queue', icon: ClipboardList, iconColor: 'text-[#2563EB] dark:text-[#60A5FA]', activeCls: 'bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#2563EB]/25 dark:text-[#93C5FD]' },
  { id: 'ipd', label: 'IPD & Wards', icon: BedDouble, iconColor: 'text-[#7C3AED] dark:text-[#A78BFA]', activeCls: 'bg-[#EDE9FE] text-[#6D28D9] dark:bg-[#7C3AED]/25 dark:text-[#C4B5FD]' },
  { id: 'prescriptions', label: 'Prescriptions', icon: FileText, iconColor: 'text-[#0D9488] dark:text-[#2DD4BF]', activeCls: 'bg-[#CCFBF1]/80 text-[#0F766E] dark:bg-[#0F766E]/25 dark:text-[#5EEAD4]' },
  { id: 'pharmacy', label: 'Pharmacy POS', icon: Pill, iconColor: 'text-[#059669] dark:text-[#34D399]', activeCls: 'bg-[#D1FAE5] text-[#047857] dark:bg-[#059669]/25 dark:text-[#6EE7B7]' },
  { id: 'distributors', label: 'Distributors', icon: Truck, iconColor: 'text-[#D97706] dark:text-[#FBBF24]', activeCls: 'bg-[#FEF3C7] text-[#B45309] dark:bg-[#D97706]/25 dark:text-[#FCD34D]' },
  { id: 'laboratory', label: 'Laboratory', icon: FlaskConical, iconColor: 'text-[#0284C7] dark:text-[#38BDF8]', activeCls: 'bg-[#E0F2FE] text-[#0369A1] dark:bg-[#0284C7]/25 dark:text-[#7DD3FC]' },
  { id: 'billing', label: 'Billing & Expenses', icon: Receipt, iconColor: 'text-[#E11D48] dark:text-[#FB7185]', activeCls: 'bg-[#FFE4E6] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FDA4AF]' },
  { id: 'documents', label: 'Documents', icon: FolderOpen, iconColor: 'text-[#D97706] dark:text-[#FBBF24]', activeCls: 'bg-[#FEF3C7] text-[#B45309] dark:bg-[#D97706]/25 dark:text-[#FCD34D]' },
  { id: 'reports', label: 'Reports & Daily Close', icon: BarChart3, iconColor: 'text-[#4F46E5] dark:text-[#818CF8]', activeCls: 'bg-[#E0E7FF] text-[#4338CA] dark:bg-[#4F46E5]/25 dark:text-[#A5B4FC]' },
  { id: 'import_export', label: 'Import / Export', icon: ArrowLeftRight, iconColor: 'text-[#0891B2] dark:text-[#22D3EE]', activeCls: 'bg-[#CFFAFE] text-[#0E7490] dark:bg-[#0891B2]/25 dark:text-[#67E8F9]' },
  { id: 'staff', label: 'Staff & Roles', icon: ShieldCheck, iconColor: 'text-[#7C3AED] dark:text-[#A78BFA]', activeCls: 'bg-[#EDE9FE] text-[#6D28D9] dark:bg-[#7C3AED]/25 dark:text-[#C4B5FD]' },
  { id: 'settings', label: 'Hospital Profile', icon: Building2, iconColor: 'text-[#0F766E] dark:text-[#2DD4BF]', activeCls: 'bg-[#CCFBF1]/80 text-[#0F766E] dark:bg-[#0F766E]/25 dark:text-[#5EEAD4]' },
  { id: 'admin_expenses', label: 'Admin Expenses', icon: WalletCards, iconColor: 'text-[#BE123C] dark:text-[#FDA4AF]', activeCls: 'bg-[#FFE4E6] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FDA4AF]' },
];

const STAFF_ALLOWED_MODULES = new Set<HmsModule>([
  'dashboard',
  'patients',
  'appointments',
  'doctors',
  'opd',
  'ipd',
  'prescriptions',
  'laboratory',
  'reports',
]);
const PHARMACY_ALLOWED_MODULES = new Set<HmsModule>(['dashboard', 'pharmacy', 'distributors', 'reports']);

const DEFAULT_WIDGETS: Record<DashboardWidgetId, boolean> = {
  kpis: true,
  revenue_chart: true,
  pharmacy_summary: true,
  lab_summary: true,
  alerts: true,
  recent_patients: true,
  recent_transactions: true,
};

function HmsShell() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [staff, setStaff] = useState<StaffMember | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accessPending, setAccessPending] = useState(false);
  const [driveConnected, setDriveConnected] = useState<boolean>(() => Boolean(getDriveAccessToken()));

  const [activeModule, setActiveModule] = useState<HmsModule>('dashboard');
  const [appointmentsTab, setAppointmentsTab] = useState<'appointments' | 'followups' | 'dues' | 'expenses'>('appointments');
  const [pharmacyTab, setPharmacyTab] = useState<'overview' | 'pos' | 'inventory' | 'purchases' | 'distributors' | 'alerts' | 'sales' | 'audit' | 'staff' | 'expenses'>('overview');
  const [pharmacyFullScreenPos, setPharmacyFullScreenPos] = useState(false);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [intentPatient, setIntentPatient] = useState<Patient | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedStatus, setSeedStatus] = useState('');
  const [alreadySeeded, setAlreadySeeded] = useState(true);
  const [widgets, setWidgets] = useState<Record<DashboardWidgetId, boolean>>(DEFAULT_WIDGETS);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Core HMS state collections
  const [patients, setPatients] = useState<Patient[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [wards, setWards] = useState<WardBed[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [pharmacyPurchases, setPharmacyPurchases] = useState<PharmacyPurchase[]>([]);
  const [pharmacySales, setPharmacySales] = useState<PharmacySale[]>([]);
  const [counterClosings, setCounterClosings] = useState<PharmacyCounterClosing[]>([]);
  const [hospitalCounterClosings, setHospitalCounterClosings] = useState<HospitalCounterClosing[]>([]);
  const [labTests, setLabTests] = useState<LabTest[]>([]);
  const [labOrders, setLabOrders] = useState<LabOrder[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [documents, setDocuments] = useState<HospitalDocument[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [stockLogs, setStockLogs] = useState<StockLog[]>([]);
  const [roles, setRoles] = useState<RoleTemplate[]>([]);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [lastBackup, setLastBackup] = useState<LastBackupMeta | null>(null);
  const [quickBackingUp, setQuickBackingUp] = useState(false);
  const [savingDriveBackup, setSavingDriveBackup] = useState(false);
  const [branding, setBranding] = useState<HospitalBrandingConfig>(DEFAULT_BRANDING);
  const [relievingNotes, setRelievingNotes] = useState<RelievingNote[]>([]);
  const [relievingModalOpen, setRelievingModalOpen] = useState(false);
  const [pharmacyClosedRx, setPharmacyClosedRx] = useState<PharmacyClosedRxState>({
    closedIds: [],
    clearedBeforeMs: 0,
  });

  const toast = useCallback((type: ToastItem['type'], message: string) => {
    const id = newId('t');
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), type === 'error' ? 12000 : 4500);
  }, []);

  // Test Firestore connection on boot
  useEffect(() => {
    testConnection();
  }, []);

  // Auto-logout on prolonged inactivity (30 min)
  const idleTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!user) return;
    const reset = () => {
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => {
        signOut(auth);
        toast('info', 'Signed out after 30 minutes of inactivity for security.');
      }, IDLE_LOGOUT_MS);
    };
    const events = ['mousemove', 'keydown', 'click'];
    events.forEach((e) => window.addEventListener(e, reset));
    reset();
    return () => {
      events.forEach((e) => window.removeEventListener(e, reset));
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
    };
  }, [user, toast]);

  const loadAllData = useCallback(async (activeStaff: StaffMember) => {
    setLoadingData(true);
    try {
      const [
        pts,
        docs,
        apts,
        cons,
        rxs,
        wds,
        adms,
        meds,
        dists,
        purs,
        sales,
        closings,
        hospClosings,
        lt,
        lo,
        invs,
        exps,
        hdocs,
        stf,
        notifs,
        stLogs,
        roleDocs,
        relNotes,
        seedFlag,
        widgetPref,
        lastBackupPref,
        brandingPref,
        closedRxPref,
      ] = await Promise.all([
        fetchCollection<Patient>('patients', 250),
        fetchCollection<Doctor>('doctors', 100),
        fetchCollection<Appointment>('appointments', 250),
        fetchCollection<Consultation>('consultations', 200),
        fetchCollection<Prescription>('prescriptions', 200),
        fetchCollection<WardBed>('wards', 100),
        fetchCollection<Admission>('admissions', 150),
        fetchCollection<Medicine>('medicines', 2000),
        fetchCollection<Distributor>('distributors', 100),
        fetchCollection<PharmacyPurchase>('pharmacyPurchases', 150),
        fetchCollection<PharmacySale>('pharmacySales', 200),
        fetchCollection<PharmacyCounterClosing>('pharmacyCounterClosings', 100),
        fetchCollection<HospitalCounterClosing>('hospitalCounterClosings', 100),
        fetchCollection<LabTest>('labTests', 250),
        fetchCollection<LabOrder>('labOrders', 200),
        fetchCollection<Invoice>('invoices', 250),
        fetchCollection<Expense>('expenses', 250),
        fetchCollection<HospitalDocument>('documents', 200),
        fetchCollection<StaffMember>('staff', 100),
        fetchCollection<AppNotification>('notifications', 80),
        fetchCollection<StockLog>('stockLogs', 150),
        fetchCollection<RoleTemplate>('roles', 30),
        fetchCollection<RelievingNote>('relievingNotes', 150),
        isSeeded(),
        readSetting('dashboard-widgets'),
        readSetting('last-backup'),
        readSetting('hospital-profile'),
        readSetting('pharmacy-closed-rx'),
      ]);
      setPatients(pts);
      setDoctors(docs);
      setAppointments(apts);
      setConsultations(cons);
      setPrescriptions(rxs);
      setWards(wds);
      setAdmissions(adms);
      setMedicines(meds);
      setDistributors(dists);
      setPharmacyPurchases(purs);
      setPharmacySales(sales);
      setCounterClosings([...closings].sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0)));
      setHospitalCounterClosings([...hospClosings].sort((a, b) => (b.closedAtMs || 0) - (a.closedAtMs || 0)));
      let finalLabTests = lt;
      const standardDefs = [CBP_LAB_TEST_DEF, LFT_LAB_TEST_DEF, LIPID_LAB_TEST_DEF];
      const matchesDefByName = (t: LabTest, def: (typeof standardDefs)[number]) => {
        if (t.department === 'Package' || t.category === 'Health Package') return false;
        const nm = (t.name || '').toLowerCase();
        const cd = (t.testCode || '').toLowerCase();
        if (def.id === 'lt_cbp') {
          return (
            cd === 'lab-cbp' ||
            nm.includes('cbp') ||
            nm.includes('complete blood picture') ||
            nm.includes('complete blood pitchure')
          );
        }
        if (def.id === 'lt_lft') {
          return nm.includes('liver function') || nm === 'lft' || nm.includes('(lft)') || /\blft\b/.test(nm);
        }
        return nm.includes('lipid profile') || nm.includes('lipid');
      };
      const findStandardMatch = (list: LabTest[], def: (typeof standardDefs)[number]) =>
        list.find((t) => matchesDefByName(t, def));
      const hasAllStandardTests = (list: LabTest[]) =>
        standardDefs.every((def) => {
          const match = findStandardMatch(list, def);
          return Boolean(match && (match.parameters?.length || 0) >= def.parameters.length && match.status === 'Active');
        });
      if (hasPermission(activeStaff, 'laboratory', 'create') && !hasAllStandardTests(lt)) {
        try {
          const isAdminUser = activeStaff.role === 'Super Admin' || activeStaff.role === 'Hospital Admin';
          const alreadySynced = isAdminUser ? await readSetting('lab-master-tests-v5') : null;
          if (!alreadySynced) {
            let added = 0;
            let updated = 0;
            const errors: string[] = [];
            for (const def of standardDefs) {
              try {
                const match = findStandardMatch(lt, def);
                const { id: defId, ...rest } = def;
                if (match) {
                  if ((match.parameters?.length || 0) < def.parameters.length || match.status !== 'Active') {
                    try {
                      await updateRecord('labTests', match.id, {
                        name: def.name,
                        category: def.category,
                        sampleType: def.sampleType,
                        specimenReq: def.specimenReq,
                        department: def.department,
                        price: typeof match.price === 'number' && match.price > 0 ? match.price : def.price,
                        processingTime: match.processingTime || def.processingTime,
                        parameters: def.parameters,
                        instructions: def.instructions,
                        status: 'Active',
                      } as Record<string, unknown>);
                      updated += 1;
                    } catch (updErr) {
                      console.warn(`Update failed for ${match.id}, creating fresh ${def.name}:`, updErr);
                      await createRecord('labTests', newId('lt'), rest as unknown as Record<string, unknown>);
                      added += 1;
                    }
                  }
                } else {
                  const idTaken = lt.some((t) => t.id === defId);
                  const targetId = idTaken ? newId('lt') : defId;
                  await createRecord('labTests', targetId, rest as unknown as Record<string, unknown>);
                  added += 1;
                }
              } catch (syncErr) {
                const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
                console.error(`Failed syncing ${def.name}:`, msg);
                errors.push(def.name);
              }
            }
            if (added > 0 || updated > 0) {
              finalLabTests = await fetchCollection<LabTest>('labTests', 250);
              toast('success', `Test Master updated (${added} added, ${updated} updated).`);
            }
            if (errors.length > 0) {
              toast('error', `Could not save to Test Master: ${errors.join(', ')}.`);
            } else if (isAdminUser && hasAllStandardTests(finalLabTests)) {
              try {
                await saveSetting('lab-master-tests-v5', { synced: true, date: todayStr() });
              } catch {
                // Non-blocking flag write
              }
            }
          }
        } catch (err) {
          console.error('Lab template auto-sync failed:', err);
          toast('error', 'Could not sync standard tests to Test Master.');
        }
      }
      setLabTests(finalLabTests);
      setLabOrders(lo);
      setInvoices(invs);
      setExpenses(exps);
      setDocuments(hdocs);
      setStaffList(stf);
      setNotifications(notifs);
      setStockLogs(stLogs.sort((a, b) => (b.dateStr || '').localeCompare(a.dateStr || '')));
      setRoles(roleDocs);
      setRelievingNotes([...relNotes].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)));
      setAlreadySeeded(seedFlag || pts.length > 0);
      if (widgetPref) {
        setWidgets({ ...DEFAULT_WIDGETS, ...(widgetPref as Partial<Record<DashboardWidgetId, boolean>>) });
      } else {
        setWidgets(DEFAULT_WIDGETS);
      }
      if (lastBackupPref) {
        setLastBackup(lastBackupPref as LastBackupMeta);
      } else {
        setLastBackup(null);
      }
      if (brandingPref) {
        const merged = mergeBrandingConfig(brandingPref as Partial<HospitalBrandingConfig>);
        setBranding(merged);
        setActiveBranding(merged);
      } else {
        setActiveBranding(DEFAULT_BRANDING);
      }
      if (closedRxPref) {
        const rawIds = Array.isArray(closedRxPref.closedIds) ? closedRxPref.closedIds : [];
        const cleanedIds = rawIds
          .map((id) => (typeof id === 'string' ? clip(id.trim(), 128) : ''))
          .filter(Boolean)
          .slice(-450);
        const rawMs = typeof closedRxPref.clearedBeforeMs === 'number' && Number.isFinite(closedRxPref.clearedBeforeMs) && closedRxPref.clearedBeforeMs >= 0
          ? closedRxPref.clearedBeforeMs
          : 0;
        setPharmacyClosedRx({ closedIds: cleanedIds, clearedBeforeMs: rawMs });
      } else {
        setPharmacyClosedRx({ closedIds: [], clearedBeforeMs: 0 });
      }

      if (activeStaff.role === 'Super Admin' || activeStaff.role === 'Hospital Admin') {
        const [logs, invDocs] = await Promise.all([
          fetchCollection<AuditLog>('auditLogs', 120),
          fetchCollection<StaffInvite>('staffInvites', 100),
        ]);
        const linkedEmails = new Set(
          stf
            .filter((s) => Boolean(s.uid) && Boolean(s.email))
            .map((s) => s.email.trim().toLowerCase())
        );
        const existingInviteEmails = new Set(invDocs.map((i) => i.id.trim().toLowerCase()));
        let backfilled = false;
        for (const s of stf) {
          if (!s.active || s.uid || !s.email) continue;
          const emailLower = s.email.trim().toLowerCase();
          if (!emailLower || linkedEmails.has(emailLower) || existingInviteEmails.has(emailLower)) continue;
          try {
            await setDoc(doc(db, 'staffInvites', emailLower), {
              email: clip(emailLower, 160),
              name: clip(s.name || emailLower, 120),
              role: clip(s.role || 'Receptionist', 60),
              department: clip(s.department || '', 80),
              phone: clip(s.phone || '', 32),
              twoFactorEnabled: Boolean(s.twoFactorEnabled),
              permissions: s.permissions || defaultPermissionsForRole(s.role || 'Receptionist'),
              status: 'Pending',
              createdBy: activeStaff.uid || activeStaff.id,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            existingInviteEmails.add(emailLower);
            backfilled = true;
          } catch (syncErr) {
            console.warn(`Could not auto-create login invite for ${emailLower}:`, syncErr);
          }
        }
        const finalInvDocs = backfilled ? await fetchCollection<StaffInvite>('staffInvites', 100) : invDocs;
        setAuditLogs(logs.sort((a, b) => (b.timestampStr || '').localeCompare(a.timestampStr || '')));
        setInvites(finalInvDocs);
      }
    } finally {
      setLoadingData(false);
    }
  }, [toast]);

  useEffect(() => {
    return subscribeDriveToken(setDriveConnected);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAccessPending(false);
      if (!u) {
        clearDriveAccessToken();
        setStaff(null);
        setAuthReady(true);
        return;
      }
      setAuthError(null);
      try {
        const staffRef = doc(db, 'staff', u.uid);
        const snap = await getDoc(staffRef);
        let resolved: StaffMember | null = null;
        if (snap.exists()) {
          resolved = { id: snap.id, ...(snap.data() as Omit<StaffMember, 'id'>) };
          if (resolved.active) {
            try {
              await updateRecord('staff', u.uid, { lastLoginAt: clip(nowDisplay(), 60) });
            } catch (loginUpdErr) {
              console.warn('Could not update lastLoginAt:', loginUpdErr);
            }
          }
        } else if (u.email && u.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && u.emailVerified) {
          const profile = {
            uid: u.uid,
            name: clip(u.displayName || 'Hospital Super Admin', 120),
            email: clip(u.email, 160),
            role: 'Super Admin',
            department: 'Administration',
            phone: '',
            active: true,
            twoFactorEnabled: false,
            permissions: defaultPermissionsForRole('Super Admin'),
            lastLoginAt: clip(nowDisplay(), 60),
            createdBy: u.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(staffRef, profile);
          resolved = { id: u.uid, uid: u.uid, name: profile.name, email: profile.email, role: profile.role, active: true, permissions: profile.permissions, createdBy: u.uid };
        } else if (u.email && u.emailVerified) {
          const emailLower = u.email.trim().toLowerCase();
          const inviteRef = doc(db, 'staffInvites', emailLower);
          const inviteSnap = await getDoc(inviteRef);
          if (inviteSnap.exists()) {
            const inv = inviteSnap.data() as Omit<StaffInvite, 'id'>;
            if (inv.status === 'Pending') {
              const profile = {
                uid: u.uid,
                name: clip(inv.name || u.displayName || emailLower, 120),
                email: clip(emailLower, 160),
                role: clip(inv.role || 'Receptionist', 60),
                department: clip(inv.department || '', 80),
                phone: clip(inv.phone || '', 32),
                active: true,
                twoFactorEnabled: Boolean(inv.twoFactorEnabled),
                permissions: inv.permissions || defaultPermissionsForRole(inv.role || 'Receptionist'),
                lastLoginAt: clip(nowDisplay(), 60),
                createdBy: u.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              await setDoc(staffRef, profile);
              try {
                await updateDoc(inviteRef, { status: 'Accepted', updatedAt: serverTimestamp() });
              } catch (acceptErr) {
                console.warn('Could not mark staff invite as Accepted:', acceptErr);
              }
              resolved = {
                id: u.uid,
                uid: u.uid,
                name: profile.name,
                email: profile.email,
                role: profile.role,
                department: profile.department,
                phone: profile.phone,
                active: true,
                twoFactorEnabled: profile.twoFactorEnabled,
                permissions: profile.permissions,
                createdBy: u.uid,
              };
            }
          }
        }

        if (!resolved || !resolved.active) {
          setStaff(null);
          setAccessPending(true);
          setAuthReady(true);
          return;
        }
        setStaff(resolved);
        try {
          await loadAllData(resolved);
          await logAudit(resolved, 'LOGIN', 'auth', `${resolved.name} signed in.`);
        } catch (loadErr) {
          console.error('Data load error after sign-in:', loadErr);
          toast('error', loadErr instanceof Error ? loadErr.message : 'Signed in, but some hospital records failed to load.');
        }
      } catch (err) {
        console.error('Auth init error:', err);
        setAuthError(err instanceof Error ? err.message : 'Unable to verify staff account.');
        setAccessPending(true);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [loadAllData, toast]);

  const upsertStaffInvite = useCallback(
    async (
      invite: {
        email: string;
        name: string;
        role: string;
        department?: string;
        phone?: string;
        twoFactorEnabled?: boolean;
        permissions?: StaffInvite['permissions'];
      },
      status: 'Pending' | 'Accepted' | 'Revoked' = 'Pending'
    ) => {
      if (!staff) throw new Error('Not signed in');
      const emailLower = invite.email.trim().toLowerCase();
      if (!emailLower) throw new Error('A valid Google email address is required.');
      const inviteRef = doc(db, 'staffInvites', emailLower);
      const basePayload = {
        email: clip(emailLower, 160),
        name: clip(invite.name || emailLower, 120),
        role: clip(invite.role || 'Receptionist', 60),
        department: clip(invite.department || '', 80),
        phone: clip(invite.phone || '', 32),
        twoFactorEnabled: Boolean(invite.twoFactorEnabled),
        permissions: invite.permissions || defaultPermissionsForRole(invite.role || 'Receptionist'),
      };
      const existingSnap = await getDoc(inviteRef);
      if (existingSnap.exists()) {
        await updateDoc(inviteRef, {
          ...basePayload,
          status,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(inviteRef, {
          ...basePayload,
          status,
          createdBy: staff.uid || staff.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return emailLower;
    },
    [staff]
  );

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      setDriveAccessToken(cred?.accessToken || null);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `This website address (${window.location.hostname}) is not authorized in Firebase Authentication. Add it under Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError('The Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.');
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError('Google sign-in popup was closed before finishing. Please try again.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSeed = async () => {
    if (!staff) return;
    setSeeding(true);
    try {
      await seedSampleHospitalData(setSeedStatus);
      await loadAllData(staff);
      await logAudit(staff, 'SEED', 'settings', 'Loaded sample hospital records.');
      toast('success', 'Sample hospital records loaded across all modules.');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to load sample data.');
    } finally {
      setSeeding(false);
      setSeedStatus('');
    }
  };

  const isAdmin = staff?.role === 'Super Admin' || staff?.role === 'Hospital Admin';
  const isPharmacyStaff = staff?.role === 'Pharmacist' || staff?.role === 'Pharmacy Manager';
  const accessMode: 'admin' | 'pharmacy' | 'staff' = isAdmin ? 'admin' : isPharmacyStaff ? 'pharmacy' : 'staff';
  const allowedModules = isAdmin ? null : isPharmacyStaff ? PHARMACY_ALLOWED_MODULES : STAFF_ALLOWED_MODULES;
  const canSeeFinance = isAdmin || hasPermission(staff, 'billing', 'view');
  const canSeePharmacyFinance = isAdmin || isPharmacyStaff || canSeeFinance;

  const navigateToModule = useCallback(
    (m: string) => {
      if (m === 'pharmacy_pos_fullscreen') {
        setActiveModule('pharmacy');
        setSelectedPatientId(null);
        setPharmacyTab('pos');
        setPharmacyFullScreenPos(true);
        return;
      }
      if (m === 'pharmacy_pos') {
        setActiveModule('pharmacy');
        setSelectedPatientId(null);
        setPharmacyTab('pos');
        setPharmacyFullScreenPos(false);
        return;
      }
      const mod = m as HmsModule;
      if (allowedModules && !allowedModules.has(mod)) {
        setActiveModule('dashboard');
        setSelectedPatientId(null);
        return;
      }
      setActiveModule(mod);
      setSelectedPatientId(null);
      if (mod === 'pharmacy') {
        setPharmacyFullScreenPos(false);
      }
    },
    [allowedModules]
  );

  useEffect(() => {
    if (staff && allowedModules) {
      if (!allowedModules.has(activeModule)) {
        setActiveModule('dashboard');
      }
      if (selectedPatientId && accessMode === 'pharmacy') {
        setSelectedPatientId(null);
      }
    }
  }, [staff, allowedModules, activeModule, selectedPatientId, accessMode]);

  const visibleNav = useMemo(
    () =>
      NAV_ITEMS.filter((item) => {
        if (!allowedModules) return true;
        return allowedModules.has(item.id);
      }).map((item) => {
        if (accessMode === 'staff') {
          if (item.id === 'appointments') return { ...item, label: 'Book Appointments' };
          if (item.id === 'reports') return { ...item, label: 'Day Close' };
        }
        if (accessMode === 'pharmacy') {
          if (item.id === 'reports') return { ...item, label: 'Counter Close & Dues' };
        }
        return item;
      }),
    [allowedModules, accessMode]
  );

  const urgentFollowUpsCount = useMemo(() => {
    const tParts = todayStr().split('-').map(Number);
    const todayMs = new Date(tParts[0], tParts[1] - 1, tParts[2]).getTime();
    const isUrgentDate = (dateStr?: string) => {
      if (!dateStr) return false;
      const p = dateStr.split('-').map(Number);
      if (p.length !== 3 || p.some(Number.isNaN)) return false;
      const targetMs = new Date(p[0], p[1] - 1, p[2]).getTime();
      const diffDays = Math.round((targetMs - todayMs) / (1000 * 60 * 60 * 24));
      return diffDays <= 3;
    };
    const linkedKeys = new Set(
      appointments
        .filter((a) => a.followUpDate && a.status !== 'Cancelled' && a.status !== 'No Show')
        .map((a) => `${a.patientId}::${a.followUpDate}`)
    );
    const apptCount = appointments.filter(
      (a) => a.status !== 'Cancelled' && a.status !== 'No Show' && !a.followUpCallDone && isUrgentDate(a.followUpDate)
    ).length;
    const seenRx = new Set<string>();
    let rxCount = 0;
    for (const rx of prescriptions) {
      if (!rx.followUpDate || rx.followUpCallDone) continue;
      const key = `${rx.patientId}::${rx.followUpDate}`;
      if (linkedKeys.has(key) || seenRx.has(key)) continue;
      seenRx.add(key);
      if (isUrgentDate(rx.followUpDate)) rxCount += 1;
    }
    return apptCount + rxCount;
  }, [appointments, prescriptions]);

  const pendingHospitalDuesCount = useMemo(() => {
    const invoicedLabOrderRefs = new Set<string>();
    let count = 0;
    for (const inv of invoices) {
      if (inv.category === 'Pharmacy Charges') continue;
      if (inv.paymentStatus === 'Cancelled' || inv.paymentStatus === 'Refunded') continue;
      if (inv.notes) {
        const matches = inv.notes.match(/LO-\d{4}-\d+/g);
        if (matches) matches.forEach((m) => invoicedLabOrderRefs.add(m));
      }
      if (Number(inv.balanceDue ?? Math.max(0, (inv.totalAmount || 0) - (inv.paidAmount || 0))) > 0.01) {
        count += 1;
      }
    }
    for (const lo of labOrders) {
      if (lo.paymentStatus === 'Paid' || lo.reportStatus === 'Cancelled') continue;
      if (invoicedLabOrderRefs.has(lo.orderNo)) continue;
      if ((lo.price || 0) > 0) count += 1;
    }
    for (const a of appointments) {
      if (a.status === 'Cancelled' || a.status === 'No Show') continue;
      if ((a.balanceDue || 0) > 0.01) count += 1;
    }
    return count;
  }, [invoices, labOrders, appointments]);

  const globalResults = useMemo(() => {
    if (accessMode === 'pharmacy') return [];
    const q = globalQuery.trim().toLowerCase();
    if (!q) return [];
    return patients
      .filter(
        (p) =>
          p.status !== 'Merged' &&
          (p.fullName.toLowerCase().includes(q) ||
            p.patientCode.toLowerCase().includes(q) ||
            p.uhid.toLowerCase().includes(q) ||
            p.phone.includes(q))
      )
      .slice(0, 6);
  }, [accessMode, globalQuery, patients]);

  const visibleNotifications = useMemo(
    () =>
      !allowedModules
        ? notifications
        : notifications.filter((n) => !n.targetModule || allowedModules.has(n.targetModule as HmsModule)),
    [allowedModules, notifications]
  );
  const unreadNotifs = visibleNotifications.filter((n) => !n.read).length;

  const selectedPatient = useMemo(
    () => (accessMode !== 'pharmacy' ? patients.find((p) => p.id === selectedPatientId) || null : null),
    [accessMode, patients, selectedPatientId]
  );

  const buildNewBatchDoc = (
    source: Medicine,
    overrides: {
      batchNo?: string;
      expiryDate?: string;
      mfgDate?: string;
      stockQty: number;
      purchasePrice?: number;
      mrp?: number;
      sellingPrice?: number;
      gstPercent?: number;
      boxNumber?: string;
      supplierId?: string;
      supplierName?: string;
    },
    seqOffset = 0
  ): Record<string, unknown> => {
    const rate = overrides.purchasePrice ?? source.purchasePrice ?? 0;
    const mrpVal = overrides.mrp && overrides.mrp > 0 ? overrides.mrp : source.mrp ?? source.sellingPrice ?? 0;
    const sellVal =
      overrides.sellingPrice && overrides.sellingPrice > 0 ? overrides.sellingPrice : source.sellingPrice ?? mrpVal;
    const box = clip(overrides.boxNumber ?? source.boxNumber ?? source.rackNo ?? '', 30);
    const marginVal = sellVal > 0 && rate > 0 ? Number((((sellVal - rate) / sellVal) * 100).toFixed(2)) : source.marginPercent ?? 0;
    return {
      medicineCode: clip(`MED-${101 + medicines.length + seqOffset}`, 40),
      name: clip(source.name, 160),
      genericName: clip(source.genericName || source.composition || '', 160),
      brandName: clip(source.brandName || '', 120),
      composition: clip(source.composition || source.genericName || '', 240),
      category: clip(source.category || 'Tablets', 80),
      manufacturer: clip(source.manufacturer || '', 120),
      mfgDate: clip(overrides.mfgDate ?? '', 40),
      strength: clip(source.strength || '', 60),
      dosageForm: clip(source.dosageForm || '', 60),
      pack: clip(source.pack || source.unit || '1x10', 40),
      unit: clip(source.unit || source.pack || '', 40),
      hsnCode: clip(source.hsnCode || '', 30),
      gstPercent: Math.max(0, Number(overrides.gstPercent ?? source.gstPercent ?? 12)),
      barcode: clip(source.barcode || '', 60),
      rackNo: box,
      boxNumber: box,
      minStock: Math.max(0, Number(source.minStock ?? 30)),
      reorderQty: Math.max(0, Number(source.reorderQty ?? 0)),
      batchNo: clip(overrides.batchNo || `${source.batchNo}-NEW`, 60),
      expiryDate: clip(overrides.expiryDate || source.expiryDate || todayStr(), 30),
      purchasePrice: Math.max(0, Number(rate)),
      discountPercent: Math.max(0, Number(source.discountPercent ?? 0)),
      adjustedRate: Math.max(0, Number(rate)),
      marginPercent: Number.isFinite(marginVal) ? marginVal : 0,
      mrp: Math.max(0, Number(mrpVal)),
      sellingPrice: Math.max(0, Number(sellVal)),
      stockQty: Math.max(0, Number(overrides.stockQty)),
      freeQty: 0,
      looseQty: 0,
      preferredSupplierId: clip(overrides.supplierId ?? source.preferredSupplierId ?? '', 128),
      preferredSupplierName: clip(overrides.supplierName ?? source.preferredSupplierName ?? '', 140),
    };
  };

  const handleAddDistributorBill = async (payload: DistributorBillPayload) => {
    if (!staff) return;
    const { distributor, purchase, stockAdditions, paidMode, referenceNo } = payload;
    const id = newId('pur');
    await createRecord('pharmacyPurchases', id, purchase as unknown as Record<string, unknown>);

    // Auto-increment stock or create a new batch for linked pharmacy medicines
    let newBatchCount = 0;
    for (const add of stockAdditions) {
      const med = medicines.find((m) => m.id === add.medicineId);
      if (!med || add.addQty <= 0) continue;
      const trimmedBatch = (add.batchNo || '').trim();
      const batchDiffers =
        trimmedBatch.length > 0 && trimmedBatch.toLowerCase() !== (med.batchNo || '').trim().toLowerCase();
      if (add.createNewBatch || batchDiffers) {
        const newMedId = newId('med');
        const newBatchNo = trimmedBatch || `${med.batchNo}-${Date.now().toString().slice(-3)}`;
        const newDoc = buildNewBatchDoc(
          med,
          {
            batchNo: newBatchNo,
            expiryDate: add.expiryDate || med.expiryDate,
            mfgDate: add.mfgDate,
            stockQty: add.addQty,
            purchasePrice: add.unitPrice,
            gstPercent: add.gstPercent,
            mrp: add.mrp,
            sellingPrice: add.sellingPrice,
            boxNumber: add.boxNumber,
            supplierId: distributor.id,
            supplierName: distributor.companyName,
          },
          newBatchCount++
        );
        await createRecord('medicines', newMedId, newDoc);
        await createImmutableRecord('stockLogs', newId('slog'), {
          medicineId: newMedId,
          medicineName: clip(formatMedicineName(med), 160),
          batchNo: clip(newBatchNo, 60),
          actionType: 'Purchase',
          previousQty: 0,
          changeQty: add.addQty,
          newQty: add.addQty,
          reason: clip(`New batch · Bill ${purchase.invoiceNo} (${purchase.poNumber})`, 400),
          actorName: staff.name,
          dateStr: nowDisplay(),
        });
      } else {
        const newQty = med.stockQty + add.addQty;
        await updateRecord('medicines', med.id, { stockQty: newQty });
        await createImmutableRecord('stockLogs', newId('slog'), {
          medicineId: med.id,
          medicineName: clip(formatMedicineName(med), 160),
          batchNo: med.batchNo,
          actionType: 'Purchase',
          previousQty: med.stockQty,
          changeQty: add.addQty,
          newQty,
          reason: clip(`Bill ${purchase.invoiceNo} (${purchase.poNumber})`, 400),
          actorName: staff.name,
          dateStr: nowDisplay(),
        });
      }
    }

    const paidNow = Math.max(0, purchase.paidAmount || 0);
    const addedDue = Math.max(0, purchase.totalAmount - paidNow);
    await updateRecord('distributors', distributor.id, {
      currentBalance: (distributor.currentBalance || 0) + addedDue,
    });

    if (paidNow > 0) {
      const expCat = distributor.distributorType === 'Laboratory' ? 'Lab Reagents & Supplies' : 'Medical Consumables';
      await createRecord('expenses', newId('exp'), {
        voucherNo: `EXP-${String(expenses.length + 1).padStart(4, '0')}`,
        date: purchase.invoiceDate || todayStr(),
        category: expCat,
        description: clip(`Bill payment for ${purchase.invoiceNo} (${distributor.distributorCode})`, 400),
        vendor: clip(distributor.companyName, 160),
        amount: paidNow,
        paymentMode: paidMode || 'Bank Transfer',
        ...(referenceNo ? { referenceNo: clip(referenceNo, 80) } : {}),
        paidBy: clip(staff.name, 120),
        notes: clip(`${distributor.distributorCode} · PO ${purchase.poNumber}`, 600),
        counterType: 'pharmacy',
        entryType: 'distributor_payment',
      });
    }

    await logAudit(
      staff,
      'PURCHASE',
      distributor.distributorType === 'Laboratory' ? 'laboratory' : 'pharmacy',
      `Added bill ${purchase.invoiceNo} (${purchase.items.length} items, INR ${purchase.totalAmount}${newBatchCount > 0 ? `, ${newBatchCount} new batch${newBatchCount > 1 ? 'es' : ''}` : ''}) for ${distributor.companyName}.`,
      id
    );
    await refresh();
    toast(
      'success',
      `Bill ${purchase.invoiceNo} saved for ${distributor.companyName}${newBatchCount > 0 ? ` (${newBatchCount} new batch${newBatchCount > 1 ? 'es' : ''} added)` : ''}.`
    );
  };

  const handleAddDistributorPayment = async (payload: DistributorPaymentPayload) => {
    if (!staff) return;
    const { distributor, amount, date, paymentMode, referenceNo, notes, targetPurchaseId } = payload;
    if (accessMode === 'staff' && (distributor.distributorType || 'Pharmacy') === 'Pharmacy') {
      toast('error', 'Staff portal cannot record payments to Pharmacy distributors.');
      return;
    }
    const amt = Math.max(0, Number(amount) || 0);
    if (amt <= 0) return;

    await updateRecord('distributors', distributor.id, {
      currentBalance: Math.max(0, (distributor.currentBalance || 0) - amt),
    });

    // Allocate payment across specific bill or oldest unpaid bills
    let remaining = amt;
    const distBills = pharmacyPurchases
      .filter((p) => p.supplierId === distributor.id && (p.totalAmount || 0) - (p.paidAmount || 0) > 0)
      .sort((a, b) => (a.invoiceDate || '').localeCompare(b.invoiceDate || ''));
    const ordered = targetPurchaseId
      ? [
          ...distBills.filter((b) => b.id === targetPurchaseId),
          ...distBills.filter((b) => b.id !== targetPurchaseId),
        ]
      : distBills;

    for (const bill of ordered) {
      if (remaining <= 0) break;
      const due = Math.max(0, bill.totalAmount - (bill.paidAmount || 0));
      const apply = Math.min(due, remaining);
      if (apply > 0) {
        const nextPaid = (bill.paidAmount || 0) + apply;
        await updateRecord('pharmacyPurchases', bill.id, {
          paidAmount: nextPaid,
          paymentStatus: nextPaid >= bill.totalAmount ? 'Paid' : 'Partial',
        });
        remaining -= apply;
      }
    }

    const expCat = distributor.distributorType === 'Laboratory' ? 'Lab Reagents & Supplies' : 'Medical Consumables';
    await createRecord('expenses', newId('exp'), {
      voucherNo: `EXP-${String(expenses.length + 1).padStart(4, '0')}`,
      date: date || todayStr(),
      category: expCat,
      description: clip(`Distributor payment to ${distributor.companyName} (${distributor.distributorCode})`, 400),
      vendor: clip(distributor.companyName, 160),
      amount: amt,
      paymentMode,
      ...(referenceNo ? { referenceNo: clip(referenceNo, 80) } : {}),
      paidBy: clip(staff.name, 120),
      notes: clip(`${distributor.distributorCode}${notes ? ` · ${notes}` : ''}`, 600),
      counterType: accessMode === 'staff' ? 'hospital' : 'pharmacy',
      entryType: 'distributor_payment',
    });

    await logAudit(staff, 'PAYMENT', 'distributors', `Paid INR ${amt} (${paymentMode}) to ${distributor.companyName}.`, distributor.id);
    await refresh();
    toast('success', `Recorded payment of INR ${amt} to ${distributor.companyName}.`);
  };

  const handleAddDistributorService = async (payload: DistributorServicePayload) => {
    if (!staff) return;
    const { distributor, amount, date, paymentMode = 'Bank Transfer', notes } = payload;
    const amt = Math.max(0, Number(amount) || 0);
    if (amt <= 0) return;

    await createRecord('expenses', newId('exp'), {
      voucherNo: clip(`SRV-${String(expenses.length + 1).padStart(4, '0')}`, 40),
      date: clip(date || todayStr(), 30),
      category: 'Vendor Service',
      description: clip(`Service entry for ${distributor.companyName} (${distributor.distributorCode})`, 400),
      vendor: clip(distributor.companyName, 160),
      amount: Number(amt.toFixed(2)),
      paymentMode,
      paidBy: clip(staff.name, 120),
      notes: clip(`${distributor.distributorCode}${notes ? ` · ${notes}` : ''}`, 600),
      counterType: 'pharmacy',
      entryType: 'distributor_payment',
    });

    await logAudit(staff, 'SERVICE', 'distributors', `Recorded service INR ${amt} (${date || todayStr()}) for ${distributor.companyName}.`, distributor.id);
    await refresh();
    toast('success', `Recorded service of INR ${amt} for ${distributor.companyName}.`);
  };

  const handleImportMedicines = async (rows: Record<string, unknown>[]) => {
    const pick = (row: Record<string, unknown>, keys: string[]): unknown => {
      const rowKeys = Object.keys(row);
      for (const k of keys) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return row[k];
        const matchKey = rowKeys.find((rk) => rk.trim().toLowerCase() === k.toLowerCase());
        if (matchKey && row[matchKey] !== undefined && row[matchKey] !== null && String(row[matchKey]).trim() !== '') {
          return row[matchKey];
        }
      }
      return undefined;
    };
    const toNum = (v: unknown, fallback = 0): number => {
      if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : fallback;
      const cleaned = String(v ?? '').replace(/[₹,%\s]/g, '').replace(/^rs\.?/i, '');
      const n = Number(cleaned);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };
    const normalizeDateStr = (v: unknown, fallback: string): string => {
      if (v === undefined || v === null || String(v).trim() === '') return clip(fallback, 30);
      if (v instanceof Date && !Number.isNaN(v.getTime())) {
        return v.toISOString().slice(0, 10);
      }
      if (typeof v === 'number' && Number.isFinite(v) && v > 20000 && v < 100000) {
        const d = new Date(Math.round((v - 25569) * 86400 * 1000));
        if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
      }
      const s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      const parsed = new Date(s);
      if (!Number.isNaN(parsed.getTime()) && s.length > 15) {
        return parsed.toISOString().slice(0, 10);
      }
      return clip(s, 30);
    };

    const existingBatchKeys = new Set(
      medicines.map((m) => `${m.name.trim().toLowerCase()}::${m.batchNo.trim().toLowerCase()}`)
    );
    const distributorIdByName = new Map(
      distributors.map((d) => [d.companyName.trim().toLowerCase(), d.id])
    );
    let added = 0;
    for (const r of rows) {
      const rawName = pick(r, ['name', 'Drug Name', 'Drug Name / Composition', 'Medicine Name', 'Medicine', 'Item Name']);
      const name = clip(String(rawName ?? ''), 160);
      if (!name) continue;
      const batchNo = clip(String(pick(r, ['batch', 'batchNo', 'Batch', 'Batch No', 'Batch Number']) ?? 'B-IMP'), 60) || 'B-IMP';
      const dedupKey = `${name.toLowerCase()}::${batchNo.toLowerCase()}`;
      if (existingBatchKeys.has(dedupKey)) continue;
      existingBatchKeys.add(dedupKey);

      const rawId = clip(String(pick(r, ['id', 'medicineCode', 'Medicine Code', 'Code']) ?? ''), 40);
      const medicineCode = rawId || clip(`MED-${101 + medicines.length + added}`, 40);
      const mrp = toNum(pick(r, ['mrp', 'MRP', 'MRP (₹)']), 0);
      const sellingPrice = toNum(pick(r, ['sellingPrice', 'Selling Price', 'Selling Price / Pack (₹)', 'Sell Price', 'Selling Price (₹)']), mrp);
      const purchasePrice = toNum(pick(r, ['rate', 'purchasePrice', 'Purchase Price', 'Rate (₹)', 'Rate', 'Cost']), 0);
      const adjustedRate = toNum(pick(r, ['adjustedRate', 'Adj. Rate (₹)', 'Adj Rate']), purchasePrice);
      const discountPercent = toNum(pick(r, ['discount', 'discountPercent', 'Discount (%)', 'Discount']), 0);
      const gstPercent = toNum(pick(r, ['gst', 'gstPercent', 'GST (%)', 'GST']), 12);
      const marginPercentRaw = pick(r, ['margin', 'marginPercent', 'Margin (%)', 'Margin']);
      const marginPercent = marginPercentRaw !== undefined ? toNum(marginPercentRaw, 0) : undefined;
      const stockQty = toNum(pick(r, ['stock', 'stockQty', 'Qty', 'Qty (Packs)', 'Qty (Stock)', 'Stock']), 0);
      const freeQty = toNum(pick(r, ['freeQty', 'Free', 'Free (Packs)', 'Free Qty']), 0);
      const looseQty = toNum(pick(r, ['looseQty', 'Loose', 'Loose (Units)', 'Loose Qty']), 0);
      const minStock = toNum(pick(r, ['minStock', 'Min Stock']), 10);

      const cleanPlaceholder = (s: string) =>
        /^(nil|nill|none|na|n\/a|null|-+|\.)$/i.test(s.trim()) ? '' : s.trim();
      const rawComposition = cleanPlaceholder(String(pick(r, ['composition', 'Composition', 'Salt', 'genericName', 'Generic Name']) ?? ''));
      const rawDescription = cleanPlaceholder(String(pick(r, ['description', 'Description']) ?? ''));
      const composition = clip(rawComposition || rawDescription, 240);
      const genericName = clip(cleanPlaceholder(String(pick(r, ['genericName', 'Generic Name', 'composition', 'Composition']) ?? '')), 160);
      const brandName = clip(cleanPlaceholder(String(pick(r, ['brand_name', 'brandName', 'Brand Name', 'Brand']) ?? '')), 120);
      const rawCategory = String(pick(r, ['category', 'Category']) ?? '').trim();
      const category = clip(rawCategory || rawDescription || 'General', 80) || 'General';
      const pack = clip(String(pick(r, ['pack', 'Pack', 'unit', 'Unit']) ?? ''), 40);
      const expiryDate = normalizeDateStr(pick(r, ['expiry_date', 'expiryDate', 'Expiry Date', 'Expiry', 'Exp']), todayStr()) || todayStr();
      const boxNumber = clip(String(pick(r, ['box_number', 'boxNumber', 'Box Number', 'Box', 'rackNo', 'Rack No']) ?? ''), 30);
      const hsnCode = clip(String(pick(r, ['hsn_code', 'hsnCode', 'HSN Code', 'HSN']) ?? ''), 30);
      const mfgDate = normalizeDateStr(pick(r, ['mfg', 'mfgDate', 'MFG', 'MFG Date']), '');
      const manufacturer = clip(String(pick(r, ['manufacturer', 'Manufacturer', 'Company']) ?? ''), 120);
      const preferredSupplierName = clip(String(pick(r, ['supplier', 'preferredSupplierName', 'Supplier', 'Supplier Name']) ?? ''), 140);
      const preferredSupplierId = preferredSupplierName
        ? distributorIdByName.get(preferredSupplierName.toLowerCase())
        : undefined;

      await createRecord('medicines', newId('med'), {
        medicineCode,
        name,
        ...(genericName ? { genericName } : {}),
        ...(composition ? { composition } : {}),
        ...(brandName ? { brandName } : {}),
        category,
        ...(manufacturer ? { manufacturer } : {}),
        ...(mfgDate ? { mfgDate: clip(mfgDate, 40) } : {}),
        ...(pack ? { pack, unit: pack } : {}),
        ...(hsnCode ? { hsnCode } : {}),
        ...(boxNumber ? { boxNumber, rackNo: boxNumber } : {}),
        batchNo,
        expiryDate,
        stockQty,
        freeQty,
        looseQty,
        minStock,
        gstPercent,
        discountPercent,
        purchasePrice,
        adjustedRate,
        ...(marginPercent !== undefined ? { marginPercent } : {}),
        mrp: mrp > 0 ? mrp : sellingPrice,
        sellingPrice: sellingPrice > 0 ? sellingPrice : mrp,
        ...(preferredSupplierId ? { preferredSupplierId } : {}),
        ...(preferredSupplierName ? { preferredSupplierName } : {}),
      });
      added++;
    }
    await refresh();
    toast('success', `Imported ${added} medicine(s)${rows.length > added ? ` (${rows.length - added} skipped)` : ''}.`);
  };

  const handleImportPatients = async (rows: Record<string, unknown>[]) => {
    if (!staff) return;
    const pick = (row: Record<string, unknown>, keys: string[]): unknown => {
      const rowKeys = Object.keys(row);
      for (const k of keys) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return row[k];
        const matchKey = rowKeys.find((rk) => rk.trim().toLowerCase() === k.toLowerCase());
        if (matchKey && row[matchKey] !== undefined && row[matchKey] !== null && String(row[matchKey]).trim() !== '') {
          return row[matchKey];
        }
      }
      return undefined;
    };
    const normalizeDateStr = (v: unknown): string => {
      if (v === undefined || v === null || String(v).trim() === '') return '';
      if (v instanceof Date && !Number.isNaN(v.getTime())) {
        return v.toISOString().slice(0, 10);
      }
      if (typeof v === 'number' && Number.isFinite(v) && v > 1000 && v < 100000) {
        const d = new Date(Math.round((v - 25569) * 86400 * 1000));
        if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
      }
      const s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      const parsed = new Date(s);
      if (!Number.isNaN(parsed.getTime()) && s.length > 8) {
        return parsed.toISOString().slice(0, 10);
      }
      return s;
    };

    const existingNamePhones = new Set(
      patients.map((p) => `${p.fullName.trim().toLowerCase()}|${p.phone.replace(/\D/g, '')}`)
    );
    const existingCodes = new Set(
      patients.map((p) => (p.patientCode || '').trim().toUpperCase()).filter(Boolean)
    );
    const existingUhids = new Set(
      patients.map((p) => (p.uhid || '').trim().toUpperCase()).filter(Boolean)
    );

    const year = new Date().getFullYear();
    let maxPatSeq = patients.reduce((max, p) => {
      const m = /(\d+)$/.exec(p.patientCode || '');
      const n = m ? Number(m[1]) : 0;
      return Number.isFinite(n) && n > max ? n : max;
    }, patients.length);
    let maxUhidSeq = patients.reduce((max, p) => {
      const m = /(\d+)$/.exec(p.uhid || '');
      const n = m ? Number(m[1]) : 0;
      return Number.isFinite(n) && n > max ? n : max;
    }, 88100 + patients.length);

    let added = 0;
    let skipped = 0;
    for (const r of rows) {
      const fullName = clip(
        String(pick(r, ['fullName', 'Full Name', 'Patient Name', 'name', 'Name']) ?? '').trim().toUpperCase(),
        140
      );
      const phone = clip(
        String(
          pick(r, [
            'Mobile / WhatsApp',
            'mobile / whatsapp',
            'Mobile / WhatsApp Number',
            'phone',
            'Phone',
            'Mobile',
            'Mobile Number',
            'Phone Number',
            'mobile',
          ]) ?? ''
        ),
        32
      );
      const phoneDigits = phone.replace(/\D/g, '');
      if (!fullName || !phone) {
        skipped++;
        continue;
      }

      const rawCode = clip(String(pick(r, ['patientCode', 'Patient ID', 'Patient Code', 'Code']) ?? ''), 40);
      const rawUhid = clip(String(pick(r, ['uhid', 'UHID', 'Uhid']) ?? ''), 40);
      const namePhoneKey = `${fullName.toLowerCase()}|${phoneDigits}`;

      if (
        existingNamePhones.has(namePhoneKey) ||
        (rawCode && existingCodes.has(rawCode.toUpperCase())) ||
        (rawUhid && existingUhids.has(rawUhid.toUpperCase()))
      ) {
        skipped++;
        continue;
      }

      const validCustomCode = rawCode && /^[a-zA-Z0-9_-]{1,40}$/.test(rawCode) ? rawCode : '';
      let patientCode = validCustomCode;
      while (!patientCode || existingCodes.has(patientCode.toUpperCase())) {
        maxPatSeq += 1;
        patientCode = clip(`PAT-${year}-${String(maxPatSeq).padStart(3, '0')}`, 40);
      }

      let uhid = rawUhid;
      while (!uhid || existingUhids.has(uhid.toUpperCase())) {
        maxUhidSeq += 1;
        uhid = clip(`UHID-${maxUhidSeq}`, 40);
      }

      existingNamePhones.add(namePhoneKey);
      existingCodes.add(patientCode.toUpperCase());
      existingUhids.add(uhid.toUpperCase());

      const genderRaw = String(pick(r, ['gender', 'Gender', 'Sex']) ?? '').trim().toLowerCase();
      const gender: Patient['gender'] =
        genderRaw === 'female' || genderRaw === 'f'
          ? 'Female'
          : genderRaw === 'other' || genderRaw === 'o'
          ? 'Other'
          : 'Male';

      const ageRaw = pick(r, ['age', 'Age']);
      const ageNum = ageRaw !== undefined ? Number(String(ageRaw).replace(/[^\d.]/g, '')) : NaN;
      const parsedAge = Number.isFinite(ageNum) && ageNum >= 0 && ageNum <= 130 ? Math.round(ageNum) : undefined;
      const parsedDob = clip(normalizeDateStr(pick(r, ['dob', 'DOB', 'Date of Birth', 'Birth Date'])), 30);

      const dob = parsedDob || (parsedAge !== undefined ? calcDobFromAge(parsedAge) : '');
      const age = parsedAge !== undefined ? parsedAge : calcAgeFromDob(dob);

      const altPhone = clip(String(pick(r, ['altPhone', 'Alt Phone', 'Alternate Phone']) ?? ''), 32);
      const explicitWhatsapp = clip(String(pick(r, ['whatsapp', 'WhatsApp', 'WhatsApp Number']) ?? ''), 32);
      const whatsapp = explicitWhatsapp || phone;
      const email = clip(String(pick(r, ['email', 'Email', 'Email Address']) ?? ''), 160);
      const address = clip(String(pick(r, ['address', 'Address']) ?? ''), 300);
      const city = clip(String(pick(r, ['city', 'City']) ?? ''), 80);
      const state = clip(String(pick(r, ['state', 'State']) ?? ''), 80);
      const pinCode = clip(String(pick(r, ['pinCode', 'PIN Code', 'Pin Code', 'Pincode', 'PIN']) ?? ''), 20);
      const bloodGroup = clip(String(pick(r, ['bloodGroup', 'Blood Group', 'Blood']) ?? ''), 12);
      const emergencyContact = clip(String(pick(r, ['emergencyContact', 'Emergency Contact']) ?? ''), 120);
      const guardianName = clip(
        String(pick(r, ['Case Of', 'caseOf', 'case_of', 'C/O', 'c/o', 'Care Of', 'careOf', 'guardianName', 'Guardian Name', 'Guardian']) ?? ''),
        120
      );
      const category = clip(String(pick(r, ['category', 'Category', 'Patient Category']) ?? 'General'), 40) || 'General';
      const insuranceProvider = clip(String(pick(r, ['insuranceProvider', 'Insurance Provider']) ?? ''), 120);
      const insurancePolicyNo = clip(String(pick(r, ['insurancePolicyNo', 'Policy Number', 'Insurance Policy No']) ?? ''), 80);
      const allergies = clip(String(pick(r, ['allergies', 'Allergies', 'Known Allergies']) ?? ''), 800);
      const existingConditions = clip(String(pick(r, ['existingConditions', 'Existing Conditions']) ?? ''), 1000);
      const medicalHistory = clip(String(pick(r, ['medicalHistory', 'Medical History']) ?? ''), 2000);
      const registrationDate =
        clip(normalizeDateStr(pick(r, ['registrationDate', 'Registration Date', 'Reg Date'])) || todayStr(), 40) ||
        todayStr();

      const id = newId('pat');
      await createRecord('patients', id, {
        patientCode,
        uhid,
        fullName,
        gender,
        ...(age !== undefined ? { age } : {}),
        ...(dob ? { dob } : {}),
        phone,
        ...(altPhone ? { altPhone } : {}),
        whatsapp,
        ...(email ? { email } : {}),
        ...(address ? { address } : {}),
        ...(city ? { city } : {}),
        ...(state ? { state } : {}),
        ...(pinCode ? { pinCode } : {}),
        ...(bloodGroup ? { bloodGroup } : {}),
        ...(emergencyContact ? { emergencyContact } : {}),
        ...(guardianName ? { guardianName } : {}),
        category,
        ...(insuranceProvider ? { insuranceProvider } : {}),
        ...(insurancePolicyNo ? { insurancePolicyNo } : {}),
        ...(medicalHistory ? { medicalHistory } : {}),
        ...(allergies ? { allergies } : {}),
        ...(existingConditions ? { existingConditions } : {}),
        registrationDate,
        status: 'Active',
        createdByName: clip(staff.name, 120),
      });
      added++;
    }
    if (added > 0) {
      await logAudit(staff, 'IMPORT', 'patients', `Bulk imported ${added} patient record(s)${skipped > 0 ? ` (${skipped} skipped)` : ''}.`);
    }
    await refresh();
    toast('success', `Imported ${added} patient(s)${skipped > 0 ? ` (${skipped} duplicate/incomplete skipped)` : ''}.`);
  };

  const handleConnectDrive = async (): Promise<boolean> => {
    try {
      await requestDriveAccessToken();
      toast('success', 'Google Drive connected. New uploads and synced files will back up to your Drive folder.');
      return true;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        toast('error', 'The Google popup was blocked by your browser. Please allow popups for this site and try again.');
      } else if (code === 'auth/popup-closed-by-user') {
        toast('warning', 'Google Drive connection was cancelled.');
      } else {
        toast('error', err instanceof Error ? err.message : 'Unable to connect Google Drive.');
      }
      return false;
    }
  };

  const handleSaveToDrive = async () => {
    if (!staff) return;
    if (!driveConnected) {
      const ok = await handleConnectDrive();
      if (!ok) return;
    }
    setSavingDriveBackup(true);
    try {
      let res;
      try {
        res = await saveFullBackupToDrive(staff.name, staff.email, isAdmin);
      } catch (err) {
        if (err instanceof DriveAuthError && (err.code === 'drive/token-expired' || err.code === 'drive/auth-required')) {
          const ok = await handleConnectDrive();
          if (!ok) return;
          res = await saveFullBackupToDrive(staff.name, staff.email, isAdmin);
        } else {
          throw err;
        }
      }
      const colCount = Object.keys(res.payload.collections).length;
      await logAudit(
        staff,
        'BACKUP',
        'settings',
        `Saved full backup ${res.fileName} to Google Drive (${res.payload.totalRecords} records across ${colCount} modules, ${res.filesIncluded} files${res.filesMissing ? `, ${res.filesMissing} missing` : ''}).`
      );
      await refresh();
      if (res.filesMissing > 0) {
        toast(
          'warning',
          `Saved to Google Drive (${res.payload.totalRecords} records, ${res.filesIncluded} files). ${res.filesMissing} local-only file(s) not found on this device.`
        );
      } else {
        toast(
          'success',
          `Full backup saved to Google Drive (${res.payload.totalRecords} records across ${colCount} modules, ${res.filesIncluded} files).`
        );
      }
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Google Drive backup failed.');
    } finally {
      setSavingDriveBackup(false);
    }
  };

  const uploadDocumentsForPatient = async (
    p: Patient,
    files: FileList | File[],
    category: string,
    description = '',
    tags: string[] = [],
    sourceLabel?: string
  ) => {
    if (!staff) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    let driveCount = 0;
    let localCount = 0;
    let lastFallbackReason = '';

    for (const file of list) {
      const id = newId('doc');
      const uploadRes = await uploadDocumentFile(id, file, p.fullName);
      if (uploadRes.cloudSynced) {
        driveCount++;
      } else {
        localCount++;
        if (uploadRes.errorMessage) lastFallbackReason = uploadRes.errorMessage;
      }
      await createImmutableRecord('documents', id, {
        patientId: p.id,
        patientName: clip(p.fullName, 140),
        fileName: clip(file.name, 200),
        category: clip(category, 80),
        tags: tags.slice(0, 10),
        description: clip(description, 600),
        fileType: clip(file.type || 'application/octet-stream', 100),
        fileSizeLabel: clip(formatBytes(file.size), 40),
        storageRef: clip(uploadRes.storageRef, 200),
        uploadedBy: clip(staff.name, 120),
        uploadedDate: todayStr(),
        archived: false,
      });
    }

    await logAudit(
      staff,
      'UPLOAD',
      'documents',
      `Uploaded ${list.length} file(s)${sourceLabel ? ` ${sourceLabel}` : ''} for ${p.fullName} (${driveCount} Google Drive, ${localCount} local).`
    );
    await refresh();

    if (localCount === 0) {
      toast('success', `Backed up ${driveCount} document(s) to Google Drive.`);
    } else if (driveCount === 0) {
      toast('warning', `Saved ${localCount} document(s) on this device. ${lastFallbackReason}`);
    } else {
      toast('success', `Backed up ${driveCount} to Google Drive; ${localCount} saved locally only.`);
    }
  };

  const handleSyncDocumentToCloud = async (d: HospitalDocument) => {
    if (!staff) return;
    if (!getDriveAccessToken()) {
      const ok = await handleConnectDrive();
      if (!ok) return;
    }
    const res = await syncLocalFileToCloud(d.id, d.storageRef, d.fileName, d.fileType, d.patientName);
    if (!res.cloudSynced) {
      toast('error', res.errorMessage || 'Could not back up document to Google Drive.');
      return;
    }
    await updateRecord('documents', d.id, { storageRef: clip(res.storageRef, 200) }, false);
    await logAudit(staff, 'UPDATE', 'documents', `Backed up document ${d.fileName} to Google Drive.`, d.id);
    await refresh();
    toast('success', `Backed up "${d.fileName}" to Google Drive.`);
  };

  const handleSyncAllLocalToDrive = async () => {
    if (!staff) return;
    const localDocs = documents.filter((d) => !isDriveStorageRef(d.storageRef));
    if (localDocs.length === 0) {
      toast('info', 'All documents are already backed up to Google Drive.');
      return;
    }
    if (!getDriveAccessToken()) {
      const ok = await handleConnectDrive();
      if (!ok) return;
    }
    let synced = 0;
    let missingLocal = 0;
    let failed = 0;
    let lastError = '';
    for (const d of localDocs) {
      const res = await syncLocalFileToCloud(d.id, d.storageRef, d.fileName, d.fileType, d.patientName);
      if (res.cloudSynced) {
        await updateRecord('documents', d.id, { storageRef: clip(res.storageRef, 200) }, false);
        synced++;
      } else if (res.errorCode === 'local/missing') {
        missingLocal++;
      } else {
        failed++;
        if (res.errorMessage) lastError = res.errorMessage;
        if (res.errorCode === 'drive/token-expired' || res.errorCode === 'drive/auth-required') {
          break;
        }
      }
    }
    if (synced > 0) {
      await logAudit(staff, 'UPDATE', 'documents', `Batch synced ${synced} local document(s) to Google Drive.`);
      await refresh();
    }
    if (synced > 0 && failed === 0 && missingLocal === 0) {
      toast('success', `Backed up ${synced} document(s) to Google Drive.`);
    } else if (synced > 0) {
      toast(
        'warning',
        `Backed up ${synced} to Google Drive${missingLocal ? ` · ${missingLocal} not found on this device` : ''}${failed ? ` · ${failed} failed` : ''}.`
      );
    } else if (missingLocal > 0 && failed === 0) {
      toast('info', `No local files found on this device (${missingLocal} were uploaded from another device).`);
    } else {
      toast('error', lastError || 'Could not back up local files to Google Drive.');
    }
  };

  const handleDeleteDocumentWithFeedback = async (d: HospitalDocument) => {
    await removeRecord('documents', d.id);
    const delRes = await deleteFileBlob(d.storageRef || d.id);
    await refresh();
    if (delRes.driveError) {
      toast('warning', `Document removed from the app. ${delRes.driveError}`);
    } else if (delRes.driveDeleted) {
      toast('success', `"${d.fileName}" deleted from the app and Google Drive.`);
    } else {
      toast('success', `"${d.fileName}" removed.`);
    }
  };

  const handleImportDistributors = async (
    rows: Record<string, unknown>[],
    defaultType: 'Pharmacy' | 'Laboratory' | 'Both' = 'Pharmacy'
  ) => {
    if (!staff) return;
    const pick = (row: Record<string, unknown>, keys: string[]): unknown => {
      const rowKeys = Object.keys(row);
      for (const k of keys) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return row[k];
        const matchKey = rowKeys.find((rk) => rk.trim().toLowerCase() === k.toLowerCase());
        if (matchKey && row[matchKey] !== undefined && row[matchKey] !== null && String(row[matchKey]).trim() !== '') {
          return row[matchKey];
        }
      }
      return undefined;
    };
    const toNum = (v: unknown, fallback = 0): number => {
      if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
      const cleaned = String(v ?? '').replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : fallback;
    };
    const parseType = (v: unknown): 'Pharmacy' | 'Laboratory' | 'Both' => {
      const s = String(v ?? '').trim().toLowerCase();
      if (!s) return defaultType;
      if (s.includes('both') || (s.includes('pharm') && s.includes('lab'))) return 'Both';
      if (s.includes('lab') || s.includes('diag') || s.includes('reagent')) return 'Laboratory';
      if (s.includes('pharm') || s.includes('med') || s.includes('drug')) return 'Pharmacy';
      return defaultType;
    };
    const parseStatus = (v: unknown): 'Active' | 'Inactive' => {
      const s = String(v ?? '').trim().toLowerCase();
      return s === 'inactive' || s === 'disabled' || s === 'no' ? 'Inactive' : 'Active';
    };

    const existingNames = new Set(
      distributors.map((d) => d.companyName.trim().toLowerCase())
    );
    const existingGstins = new Set(
      distributors.map((d) => (d.gstin || '').trim().toUpperCase()).filter(Boolean)
    );

    let maxSeq = distributors.reduce((max, d) => {
      const m = /(\d+)$/.exec(d.distributorCode || '');
      const n = m ? Number(m[1]) : 0;
      return Number.isFinite(n) && n > max ? n : max;
    }, distributors.length);

    let added = 0;
    for (const r of rows) {
      const rawName = pick(r, [
        'companyName',
        'Company Name',
        'Distributor Name',
        'Distributor',
        'Supplier Name',
        'Supplier',
        'Vendor Name',
        'Vendor',
        'Name',
      ]);
      const companyName = clip(String(rawName ?? ''), 160);
      if (!companyName) continue;

      const nameKey = companyName.toLowerCase();
      const gstin = clip(
        String(pick(r, ['gstin', 'GSTIN', 'GST No', 'GST Number', 'GST']) ?? '').toUpperCase(),
        40
      );
      if (existingNames.has(nameKey) || (gstin && existingGstins.has(gstin))) continue;
      existingNames.add(nameKey);
      if (gstin) existingGstins.add(gstin);

      const rawCode = clip(String(pick(r, ['distributorCode', 'Distributor Code', 'Code']) ?? ''), 40);
      const distributorCode = rawCode || clip(`DIST-${String(++maxSeq).padStart(3, '0')}`, 40);
      const phone = clip(
        String(pick(r, ['phone', 'Phone', 'Mobile', 'Contact No', 'Contact Number', 'Phone Number']) ?? ''),
        32
      ) || '-';
      const contactPerson = clip(String(pick(r, ['contactPerson', 'Contact Person', 'Contact', 'Representative', 'Rep']) ?? ''), 120);
      const email = clip(String(pick(r, ['email', 'Email', 'Email Address', 'Mail']) ?? ''), 160);
      const address = clip(String(pick(r, ['address', 'Address', 'Street', 'Location']) ?? ''), 300);
      const drugLicenseNo = clip(String(pick(r, ['drugLicenseNo', 'Drug License', 'Drug License No', 'Drug License No.', 'Drug / Lab License No', 'License No', 'DL No', 'License']) ?? ''), 60);
      const state = clip(String(pick(r, ['state', 'State']) ?? ''), 80);
      const pinCode = clip(String(pick(r, ['pinCode', 'Pin Code', 'PIN', 'Pincode', 'Zip', 'Postal Code']) ?? ''), 20);
      const paymentTerms = clip(String(pick(r, ['paymentTerms', 'Payment Terms', 'Terms', 'Credit Terms']) ?? 'Net 30'), 80) || 'Net 30';
      const openingBalance = toNum(pick(r, ['openingBalance', 'Opening Balance', 'opening balanace', 'Opening Balance (INR)', 'Balance']), 0);
      const totalPaid = toNum(pick(r, ['totalPaid', 'Total Paid', 'Paid Amount', 'Amount Paid']), 0);
      const totalDuesRaw = pick(r, ['totalDues', 'Total Dues', 'Total Due', 'Dues', 'currentBalance', 'Current Balance', 'Outstanding', 'Balance Due']);
      const currentBalance =
        totalDuesRaw !== undefined
          ? toNum(totalDuesRaw, openingBalance)
          : totalPaid > 0
          ? Math.max(0, openingBalance - totalPaid)
          : openingBalance;
      const distributorType = parseType(pick(r, ['distributorType', 'Distributor Type', 'Type', 'Category']));
      const rawNotes = String(pick(r, ['supplyNotes', 'Supplies / Notes', 'Supplies', 'Notes', 'Remarks']) ?? '').trim();
      const paidNote = totalPaid > 0 ? `Imported Total Paid: INR ${totalPaid}` : '';
      const supplyNotes = clip([rawNotes, paidNote].filter(Boolean).join(' · '), 300);
      const status = parseStatus(pick(r, ['status', 'Status']));

      await createRecord('distributors', newId('dist'), {
        distributorCode,
        companyName,
        ...(contactPerson ? { contactPerson } : {}),
        phone,
        ...(email ? { email } : {}),
        ...(address ? { address } : {}),
        ...(gstin ? { gstin } : {}),
        ...(drugLicenseNo ? { drugLicenseNo } : {}),
        ...(state ? { state } : {}),
        ...(pinCode ? { pinCode } : {}),
        paymentTerms,
        openingBalance,
        currentBalance,
        distributorType,
        ...(supplyNotes ? { supplyNotes } : {}),
        status,
      });
      added++;
    }
    await logAudit(
      staff,
      'IMPORT',
      'distributors',
      `Imported ${added} distributor(s) from spreadsheet${rows.length > added ? ` (${rows.length - added} skipped)` : ''}.`
    );
    await refresh();
    toast('success', `Imported ${added} distributor(s)${rows.length > added ? ` (${rows.length - added} skipped)` : ''}.`);
  };

  const handleSaveDistributor = async (
    d: Partial<Distributor>,
    id?: string,
    defaultType?: 'Pharmacy' | 'Laboratory' | 'Both',
    label = 'Distributor'
  ) => {
    const strLimits: Record<string, number> = {
      distributorCode: 40,
      companyName: 160,
      contactPerson: 120,
      phone: 32,
      email: 160,
      address: 300,
      gstin: 40,
      drugLicenseNo: 60,
      state: 80,
      pinCode: 20,
      paymentTerms: 80,
      supplyNotes: 300,
    };
    const allowedKeys = new Set([
      ...Object.keys(strLimits),
      'openingBalance',
      'currentBalance',
      'distributorType',
      'status',
    ]);
    const clean: Record<string, unknown> = {};
    const raw = d as Record<string, unknown>;

    Object.entries(strLimits).forEach(([key, max]) => {
      if (key in raw && raw[key] !== undefined && raw[key] !== null) {
        clean[key] = clip(String(raw[key]), max);
      }
    });

    (['openingBalance', 'currentBalance'] as const).forEach((key) => {
      if (key in raw && raw[key] !== undefined && raw[key] !== null && raw[key] !== '') {
        const n = Number(raw[key]);
        if (Number.isFinite(n)) {
          clean[key] = n;
        }
      }
    });

    const rawType = raw.distributorType ?? defaultType;
    if (rawType === 'Pharmacy' || rawType === 'Laboratory' || rawType === 'Both') {
      clean.distributorType = rawType;
    } else if (defaultType) {
      clean.distributorType = defaultType;
    }

    const rawStatus = raw.status;
    if (rawStatus === 'Active' || rawStatus === 'Inactive') {
      clean.status = rawStatus;
    } else if (!id) {
      clean.status = 'Active';
    }

    if (id) {
      const existingSnap = await getDoc(doc(db, 'distributors', id));
      const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : null;
      if (existingData) {
        Object.keys(existingData).forEach((k) => {
          if (k === 'createdBy' || k === 'createdAt' || k === 'updatedAt') return;
          if (!allowedKeys.has(k)) {
            clean[k] = deleteField();
          } else if (existingData[k] === null && !(k in clean)) {
            clean[k] = deleteField();
          }
        });
        if (!('distributorCode' in clean)) {
          clean.distributorCode = clip(String(existingData.distributorCode ?? ''), 40) || `DIST-${String(distributors.length + 1).padStart(3, '0')}`;
        }
        if (!('companyName' in clean) || !String(clean.companyName).trim()) {
          clean.companyName = clip(String(existingData.companyName ?? ''), 160) || 'Distributor';
        }
        if (!('phone' in clean)) {
          clean.phone = clip(String(existingData.phone ?? ''), 32) || '-';
        }
        if (!('status' in clean)) {
          clean.status = existingData.status === 'Inactive' ? 'Inactive' : 'Active';
        }
        if (existingData.distributorType !== undefined && existingData.distributorType !== 'Pharmacy' && existingData.distributorType !== 'Laboratory' && existingData.distributorType !== 'Both' && !('distributorType' in clean)) {
          clean.distributorType = defaultType || 'Pharmacy';
        }
      }
      await updateRecord('distributors', id, clean);
      toast('success', `${label} updated.`);
    } else {
      const did = newId('dist');
      clean.distributorCode = clip(String(clean.distributorCode ?? ''), 40) || `DIST-${String(distributors.length + 1).padStart(3, '0')}`;
      clean.companyName = clip(String(clean.companyName ?? ''), 160) || 'Distributor';
      clean.phone = clip(String(clean.phone ?? ''), 32) || '-';
      if (clean.currentBalance === undefined) {
        clean.currentBalance = typeof clean.openingBalance === 'number' ? clean.openingBalance : 0;
      }
      await createRecord('distributors', did, clean);
      toast('success', `${label} added.`);
    }
    await refresh();
  };

  const handleDeleteDistributor = async (id: string) => {
    if (!staff) return;
    const target = distributors.find((d) => d.id === id);
    await removeRecord('distributors', id);
    await logAudit(
      staff,
      'DELETE',
      'distributors',
      `Deleted distributor ${target?.companyName || id} (${target?.distributorCode || id}).`,
      id
    );
    await refresh();
    toast('success', `Distributor "${target?.companyName || 'record'}" deleted.`);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] text-sm text-[#64748B] dark:text-[#94A3B8]">
        Initializing Shri Lakshmi Hospital & Diabetes Specialty Center...
      </div>
    );
  }

  if (!user) {
    return <LoginView onSignIn={handleSignIn} loading={authLoading} error={authError} />;
  }

  if (accessPending || !staff) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] p-6 relative">
        <div className="absolute top-4 right-4">
          <ThemeToggleButton showLabel />
        </div>
        <div className="max-w-md w-full bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-6 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-amber-50 dark:bg-[#D97706]/20 text-[#D97706] dark:text-[#FBBF24] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Staff Access Pending</h2>
          {authError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/40 text-xs text-red-700 dark:text-[#FCA5A5] text-left">
              {authError}
            </div>
          )}
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
            Your account (<strong>{user.email}</strong>) is signed in, but is not yet linked to an active staff profile or pending email invite. Please ask your Hospital Administrator to add or invite this exact Google email address, then sign out and sign back in.
          </p>
          <button onClick={() => signOut(auth)} className={btnSecondaryCls}>Switch Account / Sign Out</button>
        </div>
      </div>
    );
  }

  const refresh = () => loadAllData(staff);

  return (
    <div className="min-h-screen flex text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 bg-[#0F172A]/40 dark:bg-black/60 lg:hidden no-print" onClick={() => setMobileNavOpen(false)} />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur border-r border-[#DCE6EE] dark:border-[#1E293B] flex flex-col transition-transform duration-200 no-print ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-[#DCE6EE] dark:border-[#1E293B] bg-gradient-to-r from-[#F0FDFA] to-[#F0F9FF] dark:from-[#0F172A] dark:to-[#111827] flex items-center justify-between shrink-0">
          <button
            onClick={() => { setActiveModule('dashboard'); setSelectedPatientId(null); setMobileNavOpen(false); }}
            className="flex items-center gap-2.5 cursor-pointer min-w-0"
          >
            {branding.hospital.logoDataUrl ? (
              <img
                src={branding.hospital.logoDataUrl}
                alt={branding.hospital.name}
                className="w-8 h-8 rounded-lg object-contain bg-white border border-[#DCE6EE] dark:border-[#334155] p-0.5 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#0284C7] text-white shadow-sm flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0 text-left">
              <div className="text-sm font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9] leading-tight truncate">
                {branding.hospital.name || 'Shri Lakshmi Hospital'}
              </div>
              <div className="text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF] leading-tight truncate">
                {accessMode === 'admin' ? 'Admin Portal' : accessMode === 'pharmacy' ? 'Pharmacy Portal' : 'Staff Portal'}
              </div>
            </div>
          </button>
          <button onClick={() => setMobileNavOpen(false)} className="lg:hidden text-[#64748B] dark:text-[#94A3B8] cursor-pointer" aria-label="Close menu">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active =
              item.id === 'appointments'
                ? activeModule === 'appointments' && appointmentsTab === 'appointments' && !selectedPatientId
                : activeModule === item.id && !selectedPatientId;
            const followUpsActive = activeModule === 'appointments' && appointmentsTab === 'followups' && !selectedPatientId;
            const duesActive = activeModule === 'appointments' && appointmentsTab === 'dues' && !selectedPatientId;
            return (
              <React.Fragment key={item.id}>
                <button
                  onClick={() => {
                    setActiveModule(item.id);
                    if (item.id === 'appointments') setAppointmentsTab('appointments');
                    setSelectedPatientId(null);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? item.activeCls
                      : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F6F9] dark:hover:bg-[#1E293B] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? '' : item.iconColor}`} />
                  <span>{item.label}</span>
                </button>
                {item.id === 'appointments' && (
                  <>
                    <button
                      onClick={() => {
                        setActiveModule('appointments');
                        setAppointmentsTab('followups');
                        setSelectedPatientId(null);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 pl-6 pr-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        followUpsActive
                          ? 'bg-[#FEF3C7] text-[#B45309] dark:bg-[#D97706]/25 dark:text-[#FCD34D]'
                          : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F6F9] dark:hover:bg-[#1E293B] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <CalendarCheck className={`w-4 h-4 shrink-0 ${followUpsActive ? '' : 'text-[#D97706] dark:text-[#FBBF24]'}`} />
                        <span>Follow-ups</span>
                      </span>
                      {urgentFollowUpsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] font-semibold font-mono tabular-nums leading-none">
                          {urgentFollowUpsCount}
                        </span>
                      )}
                    </button>
                    <button
                      onClick={() => {
                        setActiveModule('appointments');
                        setAppointmentsTab('dues');
                        setSelectedPatientId(null);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 pl-6 pr-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        duesActive
                          ? 'bg-[#E0F2FE] text-[#0369A1] dark:bg-[#0284C7]/25 dark:text-[#7DD3FC]'
                          : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F6F9] dark:hover:bg-[#1E293B] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Wallet className={`w-4 h-4 shrink-0 ${duesActive ? '' : 'text-[#0284C7] dark:text-[#38BDF8]'}`} />
                        <span>Dues</span>
                      </span>
                      {pendingHospitalDuesCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#0369A1] text-white text-[10px] font-semibold font-mono tabular-nums leading-none">
                          {pendingHospitalDuesCount}
                        </span>
                      )}
                    </button>
                  </>
                )}
              </React.Fragment>
            );
          })}
        </nav>

        <div className="px-3 pb-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setRelievingModalOpen(true);
              setMobileNavOpen(false);
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm font-medium bg-[#F0FDFA] dark:bg-[#0F766E]/20 text-[#0F766E] dark:text-[#5EEAD4] border border-[#99F6E4] dark:border-[#0F766E]/40 hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <ClipboardCheck className="w-4 h-4 shrink-0" />
              <span>Relieving Notes</span>
            </span>
            {(() => {
              const todayRelCount = relievingNotes.filter((n) => n.date === todayStr()).length;
              return todayRelCount > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full bg-[#0F766E] text-white text-[10px] font-semibold font-mono tabular-nums leading-none">
                  {todayRelCount}
                </span>
              ) : null;
            })()}
          </button>
        </div>

        <div className="p-4 border-t border-[#DCE6EE] dark:border-[#1E293B] bg-[#F8FAFC]/80 dark:bg-[#111827]/80 shrink-0">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0D9488] to-[#0284C7] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {(staff.name || 'S').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{staff.name}</div>
                <div className="text-[11px] text-[#5B6B7F] dark:text-[#94A3B8] truncate">{staff.role}</div>
              </div>
            </div>
            <button
              onClick={() => signOut(auth)}
              title="Sign Out"
              className="p-2 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/15 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur border-b border-[#DCE6EE] dark:border-[#1E293B] px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {accessMode !== 'pharmacy' ? (
              <div className="relative max-w-md w-full">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder="Quick search patient (ID, UHID, name, phone)..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] dark:placeholder:text-[#64748B] bg-[#F8FAFC] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#111827] focus:border-[#0F766E] dark:focus:border-[#14B8A6] transition-colors"
                />
                {globalResults.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#334155] rounded-xl shadow-lg py-1.5 z-50">
                    {globalResults.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setSelectedPatientId(p.id);
                          setGlobalQuery('');
                        }}
                        className="w-full px-4 py-2 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{p.fullName}</div>
                          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">{p.patientCode} · {p.uhid}</div>
                        </div>
                        <span className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] shrink-0">Open Profile</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] truncate">
                Pharmacy Access · Billing, Expenses, Distributors, Stock, Old Bills &amp; Counter Close
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden xl:flex flex-col items-end leading-tight pr-1">
              <span className="text-[10px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                Last Backup
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#0F172A] dark:text-[#E2E8F0]">
                {lastBackup?.localDisplay
                  ? `${lastBackup.localDisplay}${lastBackup.destination === 'Google Drive' ? ' · Drive' : ''}`
                  : lastBackup?.dateStr || 'Not saved yet'}
              </span>
            </div>
            <button
              disabled={savingDriveBackup || quickBackingUp}
              onClick={handleSaveToDrive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] hover:bg-[#115E59] text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              title="Automatically save a complete .zip backup (all records & files) to Google Drive"
            >
              <Cloud className="w-4 h-4" />
              <span className="hidden sm:inline">{savingDriveBackup ? 'Saving...' : 'Save to Drive'}</span>
            </button>
            {isAdmin && (
              <button
                disabled={quickBackingUp || savingDriveBackup}
                onClick={async () => {
                  setQuickBackingUp(true);
                  try {
                    const { payload, filesIncluded, filesMissing, fileName } = await downloadFullBackupZip(staff.name, staff.email, isAdmin);
                    const colCount = Object.keys(payload.collections).length;
                    await logAudit(staff, 'BACKUP', 'settings', `Downloaded full backup ${fileName} (${payload.totalRecords} records across ${colCount} modules, ${filesIncluded} files${filesMissing ? `, ${filesMissing} missing` : ''}).`);
                    await refresh();
                    if (filesMissing > 0) {
                      toast('warning', `Backup saved (${payload.totalRecords} records, ${filesIncluded} files). ${filesMissing} file(s) skipped — connect Google Drive to include Drive files.`);
                    } else {
                      toast('success', `Full backup saved (${payload.totalRecords} records across ${colCount} modules, ${filesIncluded} files).`);
                    }
                  } catch (err) {
                    toast('error', err instanceof Error ? err.message : 'Backup download failed.');
                  } finally {
                    setQuickBackingUp(false);
                  }
                }}
                className={`${btnSecondaryCls} px-3 sm:px-4`}
                title={
                  lastBackup?.localDisplay || lastBackup?.dateStr === todayStr()
                    ? `Last backup: ${lastBackup?.localDisplay || lastBackup?.dateStr} — click to download a complete up-to-the-second backup (.zip)`
                    : 'Download complete full backup of all data & files up to right now (.zip)'
                }
              >
                <HardDriveDownload className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                <span className="hidden md:inline">{quickBackingUp ? 'Backing up...' : 'Full Backup'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setRelievingModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F0FDFA] dark:bg-[#0F766E]/20 text-[#0F766E] dark:text-[#5EEAD4] border border-[#99F6E4] dark:border-[#0F766E]/40 hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/30 transition-colors cursor-pointer whitespace-nowrap"
              title="Give relieving note & send to WhatsApp group"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span className="hidden sm:inline">Relieving Note</span>
            </button>
            <ThemeToggleButton />
            <button
              onClick={refresh}
              disabled={loadingData}
              className="p-2 rounded-lg text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
              title="Refresh Data"
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-lg text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                title="Alerts & Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#DC2626] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadNotifs}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#334155] rounded-xl shadow-lg p-3 z-50">
                  <div className="flex items-center justify-between px-2 pb-2 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                    <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Operational Alerts</span>
                    <button onClick={() => setNotifOpen(false)} className="text-xs text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer">Close</button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                    {visibleNotifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No alerts right now.</p>
                    ) : (
                      visibleNotifications.map((n) => (
                        <button
                          key={n.id}
                          onClick={async () => {
                            if (!n.read) {
                              await updateRecord('notifications', n.id, { read: true }, false);
                              setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
                            }
                            if (n.targetModule) navigateToModule(n.targetModule as HmsModule);
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left p-2.5 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] cursor-pointer ${n.read ? 'opacity-65' : ''}`}
                        >
                          <div className={`text-xs font-semibold ${n.severity === 'critical' ? 'text-[#DC2626] dark:text-[#F87171]' : n.severity === 'warning' ? 'text-[#D97706] dark:text-[#FBBF24]' : 'text-[#0F766E] dark:text-[#2DD4BF]'}`}>
                            {n.title}
                          </div>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            {accessMode !== 'pharmacy' && (
              <button
                onClick={() => { setActiveModule('patients'); setSelectedPatientId(null); }}
                className={`${btnPrimaryCls} hidden sm:inline-flex`}
              >
                Patients
              </button>
            )}
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <QuickAddPatientContext.Provider
            value={
              accessMode === 'staff' ||
              hasPermission(staff, 'patients', 'create') ||
              hasPermission(staff, 'pharmacy', 'create') ||
              hasPermission(staff, 'appointments', 'create') ||
              hasPermission(staff, 'billing', 'create') ||
              hasPermission(staff, 'laboratory', 'create') ||
              hasPermission(staff, 'opd', 'create') ||
              hasPermission(staff, 'prescriptions', 'create') ||
              hasPermission(staff, 'documents', 'create')
                ? {
                    onCreatePatient: async (data) => {
                      const id = newId('pat');
                      const seq = String(patients.length + 1).padStart(3, '0');
                      const upperName = clip(String(data.fullName || '').trim().toUpperCase(), 140);
                      await createRecord('patients', id, {
                        ...data,
                        fullName: upperName,
                        patientCode: `PAT-2026-${seq}`,
                        uhid: `UHID-${88100 + patients.length + 1}`,
                        registrationDate: data.registrationDate || todayStr(),
                        status: 'Active',
                        createdByName: staff.name,
                      });
                      await logAudit(staff, 'CREATE', 'patients', `Registered patient ${upperName} from search.`, id);
                      await refresh();
                      toast('success', `Registered ${upperName} (PAT-2026-${seq}).`);
                      return id;
                    },
                  }
                : null
            }
          >
          {accessMode !== 'pharmacy' && selectedPatient ? (
            <PatientDashboard
              patient={selectedPatient}
              patients={patients}
              appointments={appointments}
              consultations={consultations}
              prescriptions={prescriptions}
              pharmacySales={pharmacySales}
              labOrders={labOrders}
              invoices={invoices}
              documents={documents}
              admissions={admissions}
              onBack={() => setSelectedPatientId(null)}
              onSelectPatient={(id) => setSelectedPatientId(id)}
              onAddFamilyMember={async (data) => {
                const id = newId('pat');
                const seq = String(patients.length + 1).padStart(3, '0');
                const upperName = clip(String(data.fullName || '').trim().toUpperCase(), 140);
                await createRecord('patients', id, {
                  ...data,
                  fullName: upperName,
                  patientCode: `PAT-2026-${seq}`,
                  uhid: `UHID-${88100 + patients.length + 1}`,
                  registrationDate: data.registrationDate || todayStr(),
                  status: 'Active',
                  createdByName: staff.name,
                });
                await logAudit(staff, 'CREATE', 'patients', `Added family member ${upperName} (same mobile as ${selectedPatient.fullName}).`, id);
                await refresh();
                toast('success', `Added family member ${upperName} (PAT-2026-${seq}).`);
                return id;
              }}
              onBookAppointment={(p) => { setIntentPatient(p); setSelectedPatientId(null); setAppointmentsTab('appointments'); setActiveModule('appointments'); }}
              onNewPrescription={(p) => { setIntentPatient(p); setSelectedPatientId(null); setActiveModule('prescriptions'); }}
              onOrderLab={(p) => { setIntentPatient(p); setSelectedPatientId(null); setActiveModule('laboratory'); }}
              onUploadDocument={async (p, files, cat) => {
                await uploadDocumentsForPatient(p, files, cat);
              }}
              onDeleteDocument={handleDeleteDocumentWithFeedback}
              onSyncDocument={handleSyncDocumentToCloud}
              driveConnected={driveConnected}
              onConnectDrive={handleConnectDrive}
              canDeleteDoc={isAdmin}
              canSeeFinance={canSeeFinance}
            />
          ) : allowedModules && !allowedModules.has(activeModule) ? (
            <div className="p-8 text-center text-sm text-[#64748B]">
              {accessMode === 'pharmacy'
                ? 'Access restricted to Pharmacy Dashboard, POS Billing, Distributors, and Counter Close & Dues.'
                : 'Access restricted to Staff Portal modules.'}
            </div>
          ) : activeModule === 'dashboard' ? (
            <DashboardView
              patients={patients}
              doctors={doctors}
              staffList={staffList}
              appointments={appointments}
              admissions={admissions}
              invoices={invoices}
              pharmacySales={pharmacySales}
              pharmacyPurchases={pharmacyPurchases}
              medicines={medicines}
              distributors={distributors}
              labOrders={labOrders}
              expenses={expenses}
              pharmacyCounterClosings={counterClosings}
              notifications={visibleNotifications}
              widgets={widgets}
              onToggleWidget={async (id) => {
                const next = { ...widgets, [id]: !widgets[id] };
                setWidgets(next);
                if (isAdmin) await saveSetting('dashboard-widgets', next);
              }}
              onNavigate={(m) => navigateToModule(m as HmsModule)}
              onOpenPatient={(id) => { if (accessMode !== 'pharmacy') setSelectedPatientId(id); }}
              onAddDistributorPayment={handleAddDistributorPayment}
              showSeedCta={isAdmin && !alreadySeeded && patients.length === 0}
              seeding={seeding}
              seedStatus={seedStatus}
              onSeedData={handleSeed}
              canSeeFinance={accessMode === 'pharmacy' ? true : canSeeFinance}
              isAdmin={isAdmin}
              accessMode={accessMode}
              onSaveToDrive={handleSaveToDrive}
              savingDriveBackup={savingDriveBackup}
            />
          ) : activeModule === 'patients' ? (
            <PatientsView
              patients={patients}
              appointments={appointments}
              prescriptions={prescriptions}
              onSave={async (data, existingId) => {
                const normalized = {
                  ...data,
                  ...(data.fullName !== undefined
                    ? { fullName: clip(String(data.fullName || '').trim().toUpperCase(), 140) }
                    : {}),
                };
                if (existingId) {
                  await updateRecord('patients', existingId, normalized as Record<string, unknown>);
                  await logAudit(staff, 'UPDATE', 'patients', `Updated patient ${normalized.fullName}.`, existingId);
                  toast('success', 'Patient updated.');
                } else {
                  const id = newId('pat');
                  const seq = String(patients.length + 1).padStart(3, '0');
                  await createRecord('patients', id, {
                    ...normalized,
                    patientCode: `PAT-2026-${seq}`,
                    uhid: `UHID-${88100 + patients.length + 1}`,
                    registrationDate: normalized.registrationDate || todayStr(),
                    status: 'Active',
                    createdByName: staff.name,
                  });
                  await logAudit(staff, 'CREATE', 'patients', `Registered patient ${normalized.fullName}.`, id);
                  toast('success', `Registered ${normalized.fullName} (PAT-2026-${seq}).`);
                }
                await refresh();
              }}
              onMerge={async (sourceId, targetId) => {
                await updateRecord('patients', sourceId, { status: 'Merged', mergedIntoId: targetId });
                await logAudit(staff, 'MERGE', 'patients', `Merged ${sourceId} into ${targetId}.`, targetId);
                await refresh();
                toast('success', 'Duplicate patient record merged.');
              }}
              onDelete={async (id) => {
                await removeRecord('patients', id);
                await logAudit(staff, 'DELETE', 'patients', `Deleted patient ${id}.`, id);
                await refresh();
                toast('success', 'Patient deleted.');
              }}
              onOpenPatient={(id) => setSelectedPatientId(id)}
              onImportPatients={handleImportPatients}
              onNotify={(msg) => toast('success', msg)}
              onError={(msg) => toast('error', msg)}
              canCreate={isAdmin ? hasPermission(staff, 'patients', 'create') : true}
              canEdit={isAdmin ? hasPermission(staff, 'patients', 'edit') : true}
              canDelete={isAdmin && hasPermission(staff, 'patients', 'delete')}
              canExport={isAdmin ? (hasPermission(staff, 'patients', 'export') || hasPermission(staff, 'import_export', 'export')) : true}
              canImport={isAdmin ? hasPermission(staff, 'patients', 'create') : true}
            />
          ) : activeModule === 'appointments' ? (
            <AppointmentsView
              appointments={appointments}
              patients={patients}
              doctors={doctors}
              labTests={labTests}
              labOrders={labOrders}
              admissions={admissions}
              invoices={invoices}
              expenses={expenses}
              documents={documents}
              prescriptions={prescriptions}
              consultations={consultations}
              staffName={staff.name}
              initialTab={appointmentsTab}
              onTabChange={setAppointmentsTab}
              initialPatient={intentPatient}
              onClearInitialPatient={() => setIntentPatient(null)}
              onCreate={async (data) => {
                const id = newId('apt');
                await createRecord('appointments', id, data as unknown as Record<string, unknown>);
                await logAudit(staff, 'CREATE', 'appointments', `Booked ${data.appointmentNo} for ${data.patientName}${data.isValidOp ? ' (Valid OP ₹0)' : ''}.`, id);
                await refresh();
                toast('success', `Appointment booked (Token #${data.tokenNo})${data.isValidOp ? ' · Valid OP (₹0 Fee)' : ''}.`);
              }}
              onUpdateStatus={async (id, status) => {
                await updateRecord('appointments', id, { status });
                await refresh();
                toast('success', `Appointment marked ${status}.`);
              }}
              onSaveVitals={async (appt, vitals, clinicalNotes, existingConsultation) => {
                if (existingConsultation) {
                  await updateRecord('consultations', existingConsultation.id, {
                    vitals,
                    ...(clinicalNotes !== undefined ? { clinicalNotes } : {}),
                  });
                  await logAudit(staff, 'UPDATE', 'appointments', `Updated vitals for ${appt.patientName} (${appt.appointmentNo}).`, existingConsultation.id);
                } else {
                  const cid = newId('con');
                  const payload = {
                    patientId: appt.patientId,
                    patientName: clip(appt.patientName, 140),
                    doctorId: appt.doctorId,
                    doctorName: clip(appt.doctorName, 140),
                    appointmentId: appt.id,
                    date: clip(appt.date || todayStr(), 30),
                    vitals,
                    symptoms: clip(appt.notes?.trim() || 'Vitals recorded at appointment desk', 1200),
                    diagnosis: 'Pending Doctor Evaluation',
                    ...(clinicalNotes ? { clinicalNotes: clip(clinicalNotes, 2000) } : {}),
                  };
                  await createRecord('consultations', cid, payload as unknown as Record<string, unknown>);
                  await logAudit(staff, 'CREATE', 'appointments', `Recorded vitals for ${appt.patientName} (${appt.appointmentNo}).`, cid);
                }
                await refresh();
                toast('success', `Vitals saved for ${appt.patientName}.`);
              }}
              onCreateLabOrder={async (order) => {
                const id = newId('lo');
                await createRecord('labOrders', id, order as unknown as Record<string, unknown>);
                await logAudit(staff, 'ORDER', 'laboratory', `Ordered ${order.testName} from appointment for ${order.patientName}.`, id);
                await refresh();
                toast('success', `Blood test order ${order.orderNo} created.`);
              }}
              onUpdateLabOrder={async (id, patch) => {
                await updateRecord('labOrders', id, patch as unknown as Record<string, unknown>);
                await logAudit(staff, 'UPDATE', 'laboratory', `Updated lab order ${id} from appointments.`, id);
                await refresh();
                toast('success', 'Lab report saved.');
              }}
              onCreateInvoice={async (inv) => {
                const id = newId('inv');
                await createRecord('invoices', id, inv as unknown as Record<string, unknown>);
                await logAudit(staff, 'CREATE', 'billing', `Created ${inv.invoiceNo} (${inv.category}) from appointments for ${inv.patientName}.`, id);
                await refresh();
                toast('success', `Bill ${inv.invoiceNo} generated.`);
              }}
              onRecordInvoicePayment={async (inv, amt, mode, splitEntries) => {
                const res = buildInvoiceDueUpdate(inv, amt, mode, staff.name, todayStr(), splitEntries);
                if (!res) return;
                await updateRecord('invoices', inv.id, res.patch);
                await logAudit(staff, 'PAYMENT', 'billing', `Collected INR ${res.safeAmt} (${res.patch.paymentMode}) due on ${inv.invoiceNo} from dues tab.`, inv.id);
                await refresh();
                toast('success', `Collected ₹${res.safeAmt} (${res.patch.paymentMode}) for ${inv.invoiceNo}.`);
              }}
              onCreateExpense={async (exp) => {
                const id = newId('exp');
                await createRecord('expenses', id, exp as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'CREATE',
                  'appointments',
                  `OPD ${exp.entryType === 'change_in' ? 'Change In' : 'Expense Out'} ${exp.voucherNo}: INR ${exp.amount} (${exp.paymentMode}) by ${exp.paidBy || staff.name}.`,
                  id
                );
                await refresh();
              }}
              onDeleteExpense={async (id) => {
                await removeRecord('expenses', id);
                await logAudit(staff, 'DELETE', 'appointments', `Deleted OPD expense/change-in entry ${id}.`, id);
                await refresh();
                toast('info', 'Counter entry deleted.');
              }}
              onNotify={(msg) => toast('success', msg)}
              onError={(msg) => toast('error', msg)}
              onUpdateAppointmentPayment={async (id, patch) => {
                await updateRecord('appointments', id, patch as unknown as Record<string, unknown>);
                await logAudit(staff, 'UPDATE', 'appointments', `Saved bill payment (${patch.paymentMode || 'Cash'}, paid INR ${patch.paidAmount ?? 0}, due INR ${patch.balanceDue ?? 0}).`, id);
                await refresh();
                toast('success', 'Appointment bill payment saved.');
              }}
              onUpdateAppointment={async (id, patch) => {
                await updateRecord('appointments', id, patch as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'UPDATE',
                  'appointments',
                  `Updated appointment (${patch.followUpDate ? `Follow-up: ${patch.followUpDate}` : ''}${patch.followUpCallDone !== undefined ? ` Call Done: ${patch.followUpCallDone ? 'Yes' : 'No'}` : ''}${patch.followUpCallRemarks ? ` Call Remarks saved` : ''}${patch.remarks ? ` Remarks saved` : ''}${patch.status ? ` Status: ${patch.status}` : ''}).`,
                  id
                );
                await refresh();
                const isOnlyCallToggle =
                  patch.followUpCallDone !== undefined &&
                  Object.keys(patch).every((k) => ['followUpCallDone', 'followUpCallCompletedAt', 'followUpCallBy', 'followUpCallRemarks'].includes(k));
                toast(
                  'success',
                  isOnlyCallToggle
                    ? patch.followUpCallDone
                      ? 'Follow-up call marked completed.'
                      : 'Follow-up call marked pending.'
                    : 'Follow-up details saved.'
                );
              }}
              onUpdatePrescription={async (id, patch) => {
                await updateRecord('prescriptions', id, patch as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'UPDATE',
                  'prescriptions',
                  `Updated Rx follow-up call (${patch.followUpCallDone !== undefined ? `Call Done: ${patch.followUpCallDone ? 'Yes' : 'No'}` : ''}${patch.followUpCallRemarks ? ' · Remarks saved' : ''}).`,
                  id
                );
                await refresh();
                toast(
                  'success',
                  patch.followUpCallDone
                    ? 'Follow-up call marked completed.'
                    : patch.followUpCallDone === false
                      ? 'Follow-up call marked pending.'
                      : 'Follow-up call remarks saved.'
                );
              }}
              onUploadDocuments={async (p, files, cat, desc, tags) => {
                await uploadDocumentsForPatient(p, files, cat, desc, tags, 'from appointment');
              }}
              onDeleteDocument={handleDeleteDocumentWithFeedback}
              onOpenPatient={(id) => { if (accessMode !== 'pharmacy') setSelectedPatientId(id); }}
              canCreate={isAdmin ? hasPermission(staff, 'appointments', 'create') : true}
              canEdit={isAdmin ? hasPermission(staff, 'appointments', 'edit') : true}
              canDeleteExpense={isAdmin}
              canCreateLab={isAdmin ? hasPermission(staff, 'laboratory', 'create') : true}
              canEditLab={isAdmin ? hasPermission(staff, 'laboratory', 'edit') : true}
              canApproveLab={isAdmin || hasPermission(staff, 'laboratory', 'approve')}
              canCreateInvoice={isAdmin || hasPermission(staff, 'billing', 'create') || true}
              canUploadDocs={isAdmin ? (hasPermission(staff, 'documents', 'create') || hasPermission(staff, 'appointments', 'edit')) : true}
              canDeleteDocs={isAdmin}
              canSeeFinance={isAdmin ? canSeeFinance : true}
            />
          ) : activeModule === 'doctors' ? (
            <DoctorsView
              doctors={doctors}
              appointments={appointments}
              onSave={async (data, id) => {
                if (id) {
                  await updateRecord('doctors', id, data as Record<string, unknown>);
                  toast('success', 'Doctor profile updated.');
                } else {
                  const docId = newId('doc');
                  await createRecord('doctors', docId, {
                    ...data,
                    doctorCode: `DOC-${101 + doctors.length}`,
                  });
                  toast('success', 'Doctor added.');
                }
                await refresh();
              }}
              canCreate={isAdmin ? hasPermission(staff, 'doctors', 'create') : true}
              canEdit={isAdmin ? hasPermission(staff, 'doctors', 'edit') : true}
            />
          ) : activeModule === 'opd' ? (
            <OpdView
              appointments={appointments}
              consultations={consultations}
              patients={patients}
              doctors={doctors}
              medicines={medicines}
              labTests={labTests}
              prescriptions={prescriptions}
              labOrders={labOrders}
              staffName={staff.name}
              onSaveConsultation={async (c) => {
                const existingPlaceholder = c.appointmentId
                  ? consultations.find((x) => x.appointmentId === c.appointmentId && x.diagnosis === 'Pending Doctor Evaluation')
                  : undefined;
                const id = existingPlaceholder ? existingPlaceholder.id : newId('con');
                if (existingPlaceholder) {
                  await updateRecord('consultations', id, c as unknown as Record<string, unknown>);
                } else {
                  await createRecord('consultations', id, c as unknown as Record<string, unknown>);
                }
                if (c.appointmentId && c.followUpDate) {
                  try {
                    await updateRecord('appointments', c.appointmentId, { followUpDate: c.followUpDate });
                  } catch (syncErr) {
                    console.warn('Could not sync follow-up date to appointment:', syncErr);
                  }
                }
                await logAudit(staff, existingPlaceholder ? 'UPDATE' : 'CREATE', 'opd', `Recorded consultation for ${c.patientName}.`, id);
                await refresh();
                toast('success', 'OPD consultation saved.');
                return id;
              }}
              onSavePrescription={async (rx) => {
                const id = newId('rx');
                await createRecord('prescriptions', id, rx as unknown as Record<string, unknown>);
                await logAudit(staff, 'CREATE', 'prescriptions', `Created ${rx.rxNumber} for ${rx.patientName} from OPD.`, id);
                await refresh();
                toast('success', `Prescription ${rx.rxNumber} saved.`);
              }}
              onCreateLabOrders={async (orders) => {
                if (orders.length === 0) return;
                for (const o of orders) {
                  const id = newId('lo');
                  await createRecord('labOrders', id, o as unknown as Record<string, unknown>);
                  await logAudit(staff, 'ORDER', 'laboratory', `Ordered ${o.testName} for ${o.patientName} from OPD.`, id);
                }
                await refresh();
                toast('success', `Created ${orders.length} lab order(s) for ${orders[0].patientName}.`);
              }}
              onUpdateAppointment={async (id, patch) => {
                await updateRecord('appointments', id, patch as Record<string, unknown>);
                await refresh();
              }}
              onOpenPatient={(id) => setSelectedPatientId(id)}
              onWriteRx={(p) => { setIntentPatient(p); setActiveModule('prescriptions'); }}
              onOrderLab={(p) => { setIntentPatient(p); setActiveModule('laboratory'); }}
              canCreate={isAdmin ? hasPermission(staff, 'opd', 'create') : true}
            />
          ) : activeModule === 'ipd' ? (
            <IpdView
              wards={wards}
              admissions={admissions}
              patients={patients}
              doctors={doctors}
              onAdmit={async (adm, ward) => {
                const admId = newId('adm');
                await createRecord('admissions', admId, adm as unknown as Record<string, unknown>);
                await updateRecord('wards', ward.id, {
                  status: 'Occupied',
                  patientId: adm.patientId,
                  patientName: adm.patientName,
                  admissionId: admId,
                });
                await logAudit(staff, 'ADMIT', 'ipd', `Admitted ${adm.patientName} to ${ward.bedNo}.`, admId);
                await refresh();
                toast('success', `${adm.patientName} admitted to Bed ${ward.bedNo}.`);
              }}
              onUpdateAdmission={async (id, patch) => {
                await updateRecord('admissions', id, patch as Record<string, unknown>);
                await refresh();
                toast('success', 'Nursing notes & MAR updated.');
              }}
              onDischarge={async (adm, summary) => {
                await updateRecord('admissions', adm.id, {
                  status: 'Discharged',
                  dischargeDate: todayStr(),
                  dischargeSummary: summary,
                });
                await updateRecord('wards', adm.wardId, {
                  status: 'Available',
                  patientId: '',
                  patientName: '',
                  admissionId: '',
                });
                const days = Math.max(1, Math.ceil((Date.now() - new Date(adm.admissionDate).getTime()) / (1000 * 60 * 60 * 24)));
                const total = days * (adm.dailyCharges || 2500);
                const dep = adm.depositAmount || 0;
                const invId = newId('inv');
                await createRecord('invoices', invId, {
                  invoiceNo: `INV-2026-${String(invoices.length + 1).padStart(3, '0')}`,
                  patientId: adm.patientId,
                  patientName: adm.patientName,
                  category: 'Admission & Bed Charges',
                  items: [{ name: `${adm.wardName} Stay (${days} day(s)) - Bed ${adm.bedNo}`, qty: days, unitPrice: adm.dailyCharges || 2500, gstPercent: 0, amount: total }],
                  subtotal: total,
                  discount: 0,
                  gstAmount: 0,
                  depositApplied: dep,
                  totalAmount: total,
                  paidAmount: Math.min(total, dep),
                  balanceDue: Math.max(0, total - dep),
                  paymentMode: 'Cash',
                  paymentStatus: dep >= total ? 'Paid' : dep > 0 ? 'Partial' : 'Pending',
                  paymentHistory: dep > 0 ? [{ date: todayStr(), amount: Math.min(total, dep), mode: 'Cash', type: 'Initial', by: staff.name }] : [],
                  cashierName: staff.name,
                  date: todayStr(),
                });
                await refresh();
                toast('success', `${adm.patientName} discharged & final invoice generated.`);
              }}
              onAddBed={async (bed) => {
                const id = newId('bed');
                await createRecord('wards', id, bed as unknown as Record<string, unknown>, false);
                await refresh();
                toast('success', `Bed ${bed.bedNo} added.`);
              }}
              onOpenPatient={(id) => setSelectedPatientId(id)}
              canCreate={isAdmin ? hasPermission(staff, 'ipd', 'create') : true}
              canEdit={isAdmin ? hasPermission(staff, 'ipd', 'edit') : true}
            />
          ) : activeModule === 'prescriptions' ? (
            <PrescriptionsView
              prescriptions={prescriptions}
              patients={patients}
              doctors={doctors}
              medicines={medicines}
              labTests={labTests}
              consultations={consultations}
              staffName={staff.name}
              initialPatient={intentPatient}
              onClearInitialPatient={() => setIntentPatient(null)}
              onCreate={async (rx) => {
                const id = newId('rx');
                await createRecord('prescriptions', id, rx as unknown as Record<string, unknown>);
                await logAudit(staff, 'CREATE', 'prescriptions', `Created ${rx.rxNumber} for ${rx.patientName}.`, id);
                await refresh();
                toast('success', `Prescription ${rx.rxNumber} saved.`);
              }}
              onUpdate={async (id, patch) => {
                await updateRecord('prescriptions', id, patch as Record<string, unknown>);
                await logAudit(staff, 'UPDATE', 'prescriptions', `Updated prescription ${id} (v${patch.revisionCount || 2}).`, id);
                await refresh();
                toast('success', `Prescription revision v${patch.revisionCount || 2} saved.`);
              }}
              onOpenPatient={(id) => setSelectedPatientId(id)}
              canCreate={isAdmin ? hasPermission(staff, 'prescriptions', 'create') : true}
              canEdit={isAdmin ? hasPermission(staff, 'prescriptions', 'edit') : true}
            />
          ) : activeModule === 'pharmacy' ? (
            <PharmacyView
              initialTab={pharmacyTab}
              initialFullScreen={pharmacyFullScreenPos}
              onTabChange={(t) => {
                setPharmacyTab(t as typeof pharmacyTab);
                if (t !== 'pos') setPharmacyFullScreenPos(false);
              }}
              medicines={medicines}
              sales={pharmacySales}
              purchases={pharmacyPurchases}
              distributors={distributors}
              invoices={invoices}
              patients={patients}
              prescriptions={prescriptions}
              closedPendingRx={pharmacyClosedRx}
              onUpdateClosedPendingRx={async (nextState) => {
                const payload = {
                  closedIds: nextState.closedIds.map((id) => clip(id, 128)).filter(Boolean).slice(-450),
                  clearedBeforeMs: Math.max(0, Number(nextState.clearedBeforeMs) || 0),
                  updatedByName: clip(staff.name || 'Staff', 120),
                };
                await saveSetting('pharmacy-closed-rx', payload);
                setPharmacyClosedRx({
                  closedIds: payload.closedIds,
                  clearedBeforeMs: payload.clearedBeforeMs,
                });
              }}
              stockLogs={stockLogs}
              staffName={staff.name}
              onSaveMedicine={async (m, id) => {
                if (id) {
                  await updateRecord('medicines', id, m as Record<string, unknown>);
                  toast('success', 'Medicine updated.');
                } else {
                  const mid = newId('med');
                  await createRecord('medicines', mid, { ...m, medicineCode: `MED-${101 + medicines.length}` });
                  toast('success', 'Medicine added to inventory.');
                }
                await refresh();
              }}
              onCreateSale={async (sale, updates) => {
                const id = newId('sale');
                await createRecord('pharmacySales', id, sale as unknown as Record<string, unknown>);
                for (const u of updates) {
                  const prevMed = medicines.find((m) => m.id === u.id);
                  const medPatch: Record<string, unknown> = { stockQty: u.newQty };
                  if (u.newLooseQty !== undefined) medPatch.looseQty = u.newLooseQty;
                  await updateRecord('medicines', u.id, medPatch);
                  if (prevMed) {
                    await createImmutableRecord('stockLogs', newId('slog'), {
                      medicineId: prevMed.id,
                      medicineName: clip(formatMedicineName(prevMed), 160),
                      batchNo: prevMed.batchNo,
                      actionType: 'Sale',
                      previousQty: prevMed.stockQty,
                      changeQty: u.newQty - prevMed.stockQty,
                      newQty: u.newQty,
                      reason: clip(`POS ${sale.invoiceNo}${u.newLooseQty !== undefined ? ` (Loose: ${u.newLooseQty})` : ''}`, 400),
                      actorName: staff.name,
                      dateStr: nowDisplay(),
                    });
                  }
                }
                // Sync unpaid/credit pharmacy bills to the patient's unified billing ledger
                const paidAmt = sale.paidAmount ?? 0;
                if (sale.patientId && paidAmt < sale.totalAmount) {
                  const bal = Math.max(0, sale.totalAmount - paidAmt);
                  await createRecord('invoices', newId('inv'), {
                    invoiceNo: `INV-PHM-${String(invoices.length + 1).padStart(3, '0')}`,
                    patientId: sale.patientId,
                    patientName: sale.patientName,
                    category: 'Pharmacy Charges',
                    items: sale.items,
                    subtotal: sale.subtotal ?? sale.totalAmount,
                    discount: sale.discount ?? 0,
                    gstAmount: sale.gstAmount ?? 0,
                    totalAmount: sale.totalAmount,
                    paidAmount: paidAmt,
                    balanceDue: bal,
                    paymentMode: sale.paymentMode,
                    paymentStatus: paidAmt > 0 ? 'Partial' : 'Pending',
                    paymentHistory: paidAmt > 0 ? [{ date: sale.saleDate, amount: paidAmt, mode: sale.paymentMode, type: 'Initial', by: staff.name }] : [],
                    cashierName: staff.name,
                    notes: `Linked from Pharmacy Bill ${sale.invoiceNo}`,
                    date: sale.saleDate,
                  });
                }
                await logAudit(staff, 'SALE', 'pharmacy', `POS Invoice ${sale.invoiceNo} (INR ${sale.totalAmount}).`, id);
                await refresh();
                toast('success', `Sale completed · Invoice ${sale.invoiceNo}`);
              }}
              onReturnSale={async (sale, payload) => {
                await updateRecord('pharmacySales', sale.id, payload.updatedSalePatch as Record<string, unknown>);
                for (const r of payload.stockRestores) {
                  const medPatch: Record<string, unknown> = { stockQty: r.newQty };
                  if (r.newLooseQty !== undefined) medPatch.looseQty = r.newLooseQty;
                  await updateRecord('medicines', r.medicineId, medPatch);
                  await createImmutableRecord('stockLogs', newId('slog'), {
                    medicineId: r.medicineId,
                    medicineName: clip(r.name, 160),
                    batchNo: clip(r.batchNo || '', 60),
                    actionType: 'Return',
                    previousQty: r.prevQty,
                    changeQty: r.newQty - r.prevQty,
                    newQty: r.newQty,
                    reason: clip(
                      `${payload.isFullReturn ? 'Full' : 'Partial'} return ${sale.invoiceNo} (${r.returnUnitsLabel}) · ${payload.reason}`,
                      400
                    ),
                    actorName: staff.name,
                    dateStr: nowDisplay(),
                  });
                }
                await logAudit(
                  staff,
                  'RETURN',
                  'pharmacy',
                  `${payload.isFullReturn ? 'Full' : 'Partial'} return on ${sale.invoiceNo} (Refund INR ${payload.refundAmount}).`,
                  sale.id
                );
                await refresh();
                toast(
                  'info',
                  payload.isFullReturn
                    ? `Invoice ${sale.invoiceNo} returned in full · stock restored.`
                    : `Partial return saved for ${sale.invoiceNo} (Refund ₹${payload.refundAmount}) · stock restored.`
                );
              }}
              onCreatePurchase={async (p, medId, addQty, newBatch) => {
                const id = newId('pur');
                await createRecord('pharmacyPurchases', id, p as unknown as Record<string, unknown>);
                const med = medicines.find((m) => m.id === medId);
                let createdNewBatch = false;
                if (med) {
                  if (newBatch?.createNewBatch) {
                    const newMedId = newId('med');
                    const batchLabel = (newBatch.batchNo || '').trim() || `${med.batchNo}-${Date.now().toString().slice(-3)}`;
                    const newDoc = buildNewBatchDoc(med, {
                      batchNo: batchLabel,
                      expiryDate: newBatch.expiryDate || med.expiryDate,
                      mfgDate: newBatch.mfgDate,
                      stockQty: addQty,
                      purchasePrice: newBatch.purchasePrice,
                      mrp: newBatch.mrp,
                      sellingPrice: newBatch.sellingPrice,
                      boxNumber: newBatch.boxNumber,
                      gstPercent: newBatch.gstPercent,
                      supplierId: p.supplierId,
                      supplierName: p.supplierName,
                    });
                    await createRecord('medicines', newMedId, newDoc);
                    await createImmutableRecord('stockLogs', newId('slog'), {
                      medicineId: newMedId,
                      medicineName: clip(formatMedicineName(med), 160),
                      batchNo: clip(batchLabel, 60),
                      actionType: 'Purchase',
                      previousQty: 0,
                      changeQty: addQty,
                      newQty: addQty,
                      reason: clip(`New batch · PO ${p.poNumber}`, 400),
                      actorName: staff.name,
                      dateStr: nowDisplay(),
                    });
                    createdNewBatch = true;
                  } else {
                    const newQty = med.stockQty + addQty;
                    await updateRecord('medicines', medId, { stockQty: newQty });
                    await createImmutableRecord('stockLogs', newId('slog'), {
                      medicineId: med.id,
                      medicineName: clip(formatMedicineName(med), 160),
                      batchNo: med.batchNo,
                      actionType: 'Purchase',
                      previousQty: med.stockQty,
                      changeQty: addQty,
                      newQty,
                      reason: `PO ${p.poNumber}`,
                      actorName: staff.name,
                      dateStr: nowDisplay(),
                    });
                  }
                }
                const dist = distributors.find((d) => d.id === p.supplierId);
                if (dist) await updateRecord('distributors', dist.id, { currentBalance: (dist.currentBalance || 0) + p.totalAmount });
                await logAudit(
                  staff,
                  'PURCHASE',
                  'pharmacy',
                  `Approved PO ${p.poNumber} from ${p.supplierName}${createdNewBatch ? ` (new batch ${newBatch?.batchNo})` : ''}.`,
                  id
                );
                await refresh();
                toast(
                  'success',
                  createdNewBatch
                    ? `Purchase approved & new batch ${newBatch?.batchNo} created with ${addQty} stock.`
                    : `Purchase approved & stock increased by ${addQty}.`
                );
              }}
              onAdjustStock={async (med, newQty, actionType, reason) => {
                await updateRecord('medicines', med.id, { stockQty: newQty });
                await createImmutableRecord('stockLogs', newId('slog'), {
                  medicineId: med.id,
                  medicineName: clip(formatMedicineName(med), 160),
                  batchNo: med.batchNo,
                  actionType,
                  previousQty: med.stockQty,
                  changeQty: newQty - med.stockQty,
                  newQty,
                  reason,
                  actorName: staff.name,
                  dateStr: nowDisplay(),
                });
                await logAudit(staff, 'STOCK_AUDIT', 'pharmacy', `${actionType}: ${formatMedicineName(med)} (${med.stockQty} → ${newQty}).`, med.id);
                await refresh();
                toast('success', `${actionType} logged for ${formatMedicineName(med)}.`);
              }}
              onSaveDistributor={async (d, id) => {
                await handleSaveDistributor(d, id, 'Pharmacy', 'Pharmacy distributor');
              }}
              onAddDistributorBill={handleAddDistributorBill}
              onAddDistributorPayment={handleAddDistributorPayment}
              onAddDistributorService={handleAddDistributorService}
              onImportMedicines={handleImportMedicines}
              onNotify={(msg) => toast('success', msg)}
              onError={(msg) => toast('error', msg)}
              expenses={expenses}
              counterClosings={counterClosings}
              onCreateExpense={async (exp) => {
                const id = newId('exp');
                await createRecord('expenses', id, exp as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'CREATE',
                  'pharmacy',
                  `Pharmacy ${exp.entryType === 'change_in' ? 'Change In' : 'Expense Out'} ${exp.voucherNo}: INR ${exp.amount} (${exp.paymentMode}) by ${exp.paidBy || staff.name}.`,
                  id
                );
                await refresh();
                toast('success', `${exp.entryType === 'change_in' ? 'Change In' : 'Expense Out'} ${exp.voucherNo} recorded.`);
              }}
              onDeleteExpense={async (id) => {
                await removeRecord('expenses', id);
                await logAudit(staff, 'DELETE', 'pharmacy', `Deleted pharmacy expense/change-in entry ${id}.`, id);
                await refresh();
                toast('info', 'Pharmacy ledger entry deleted.');
              }}
              onCloseCounter={async (closing) => {
                const cid = newId('cls');
                await createImmutableRecord('pharmacyCounterClosings', cid, closing as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'CLOSE_COUNTER',
                  'pharmacy',
                  `Closed counter ${closing.closingNo} · Collected ₹${closing.collectedCash}, Remaining Float ₹${closing.remainingFloat}, By ${closing.closedBy} -> ${closing.collectedBy}.`,
                  cid
                );
                await refresh();
                toast('success', `Counter closed (${closing.closingNo}) · Cash collected ₹${closing.collectedCash}.`);
              }}
              onRecordInvoicePayment={async (inv, amt, mode, splitEntries) => {
                const res = buildInvoiceDueUpdate(inv, amt, mode, staff.name, todayStr(), splitEntries);
                if (!res) return;
                await updateRecord('invoices', inv.id, res.patch);
                await logAudit(staff, 'PAYMENT', 'pharmacy', `Collected INR ${res.safeAmt} (${res.patch.paymentMode}) due on ${inv.invoiceNo}.`, inv.id);
                await refresh();
                toast('success', `Collected ₹${res.safeAmt} (${res.patch.paymentMode}) for ${inv.invoiceNo}.`);
              }}
              onCollectSaleDue={async (sale, amt, mode, splitEntries) => {
                const existingLinked = invoices.find(
                  (inv) =>
                    inv.category === 'Pharmacy Charges' &&
                    inv.paymentStatus !== 'Cancelled' &&
                    inv.paymentStatus !== 'Refunded' &&
                    (inv.notes || '').includes(sale.invoiceNo)
                );
                let loggedAmt = amt;
                let loggedMode = mode;
                if (existingLinked) {
                  const res = buildInvoiceDueUpdate(existingLinked, amt, mode, staff.name, todayStr(), splitEntries);
                  if (!res) return;
                  loggedAmt = res.safeAmt;
                  loggedMode = res.patch.paymentMode;
                  await updateRecord('invoices', existingLinked.id, res.patch);
                } else {
                  const prevPaid = sale.paidAmount ?? (sale.paymentMode === 'Credit' ? 0 : sale.totalAmount);
                  const maxCollect = Math.max(0, Number((sale.totalAmount - prevPaid).toFixed(2)));
                  const safeAmt = Number(Math.min(maxCollect, Math.max(0, amt)).toFixed(2));
                  if (safeAmt <= 0) return;
                  const newPaid = Number(Math.min(sale.totalAmount, prevPaid + safeAmt).toFixed(2));
                  const rawBal = Math.max(0, Number((sale.totalAmount - newPaid).toFixed(2)));
                  const bal = rawBal <= 0.01 ? 0 : rawBal;
                  const nowMs = Date.now();
                  const initHist = prevPaid > 0
                    ? [{ date: sale.saleDate, amount: prevPaid, mode: sale.paymentMode || 'Cash', type: 'Initial' as const, by: sale.billingStaff || staff.name }]
                    : [];
                  const validSplits = (splitEntries || []).filter((s) => s.amount > 0);
                  const dueEntries =
                    validSplits.length > 0
                      ? validSplits.map((sp) => ({ date: todayStr(), amount: sp.amount, mode: sp.mode, type: 'Due Received' as const, by: staff.name, timestampMs: nowMs }))
                      : [{ date: todayStr(), amount: safeAmt, mode, type: 'Due Received' as const, by: staff.name, timestampMs: nowMs }];
                  loggedAmt = safeAmt;
                  loggedMode = validSplits.length > 1 ? 'Split' : mode;
                  const splitPayload =
                    validSplits.length > 1 || (validSplits.length > 0 && bal > 0.01)
                      ? [...validSplits.map((sp) => ({ mode: sp.mode, amount: sp.amount })), ...(bal > 0.01 ? [{ mode: 'Credit' as const, amount: bal }] : [])]
                      : undefined;
                  await createRecord('invoices', newId('inv'), {
                    invoiceNo: `INV-PHM-${String(invoices.length + 1).padStart(3, '0')}`,
                    patientId: sale.patientId || 'WALKIN',
                    patientName: sale.patientName,
                    category: 'Pharmacy Charges',
                    items: sale.items.slice(0, 30),
                    subtotal: sale.subtotal ?? sale.totalAmount,
                    discount: sale.discount ?? 0,
                    gstAmount: sale.gstAmount ?? 0,
                    totalAmount: sale.totalAmount,
                    paidAmount: newPaid,
                    balanceDue: bal,
                    paymentMode: loggedMode,
                    ...(splitPayload ? { splitPayments: splitPayload } : {}),
                    paymentStatus: bal <= 0.01 ? 'Paid' : 'Partial',
                    paymentHistory: [...initHist, ...dueEntries].slice(-25),
                    cashierName: staff.name,
                    notes: `Linked from Pharmacy Bill ${sale.invoiceNo}`,
                    date: sale.saleDate,
                  });
                }
                await logAudit(staff, 'PAYMENT', 'pharmacy', `Collected INR ${loggedAmt} (${loggedMode}) due on POS ${sale.invoiceNo}.`, sale.id);
                await refresh();
                toast('success', `Collected ₹${loggedAmt} (${loggedMode}) on ${sale.invoiceNo}.`);
              }}
              canCreate={isAdmin || isPharmacyStaff || hasPermission(staff, 'pharmacy', 'create')}
              canEdit={isAdmin || isPharmacyStaff || hasPermission(staff, 'pharmacy', 'edit')}
              canDelete={isAdmin}
              canExport={isAdmin || isPharmacyStaff || hasPermission(staff, 'pharmacy', 'export') || hasPermission(staff, 'import_export', 'export')}
              canSeeFinance={canSeePharmacyFinance}
            />
          ) : activeModule === 'distributors' ? (
            <DistributorsView
              distributors={distributors}
              purchases={pharmacyPurchases}
              expenses={expenses}
              medicines={medicines}
              onSave={async (d, id) => {
                await handleSaveDistributor(d, id, undefined, 'Distributor');
              }}
              onAddBill={handleAddDistributorBill}
              onAddPayment={handleAddDistributorPayment}
              onAddService={handleAddDistributorService}
              onImportDistributors={handleImportDistributors}
              onDelete={isAdmin ? handleDeleteDistributor : undefined}
              onError={(msg) => toast('error', msg)}
              canCreate={isAdmin || hasPermission(staff, 'distributors', 'create')}
              canEdit={isAdmin || hasPermission(staff, 'distributors', 'edit')}
              canPay={Boolean(staff)}
              canDelete={isAdmin}
              canSeeFinance={canSeePharmacyFinance}
            />
          ) : activeModule === 'laboratory' ? (
            <LabView
              labTests={labTests}
              labOrders={labOrders}
              patients={patients}
              doctors={doctors}
              distributors={distributors}
              purchases={pharmacyPurchases}
              expenses={expenses}
              staffName={staff.name}
              initialPatient={intentPatient}
              onClearInitialPatient={() => setIntentPatient(null)}
              onSaveDistributor={async (d, id) => {
                await handleSaveDistributor(d, id, 'Laboratory', 'Lab distributor');
              }}
              onAddDistributorBill={handleAddDistributorBill}
              onAddDistributorPayment={handleAddDistributorPayment}
              onAddDistributorService={handleAddDistributorService}
              onDeleteDistributor={isAdmin ? handleDeleteDistributor : undefined}
              onCreateExpense={async (exp) => {
                const id = newId('exp');
                await createRecord('expenses', id, exp as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'CREATE',
                  'laboratory',
                  `Lab ${exp.entryType === 'change_in' ? 'Change In' : 'Expense Out'} ${exp.voucherNo}: INR ${exp.amount} (${exp.paymentMode}) by ${exp.paidBy || staff.name}.`,
                  id
                );
                await refresh();
              }}
              onDeleteExpense={async (id) => {
                await removeRecord('expenses', id);
                await logAudit(staff, 'DELETE', 'laboratory', `Deleted lab expense/change-in entry ${id}.`, id);
                await refresh();
                toast('info', 'Lab counter entry deleted.');
              }}
              onNotify={(msg) => toast('success', msg)}
              onError={(msg) => toast('error', msg)}
              onSaveTest={async (t, id) => {
                if (id) {
                  await updateRecord('labTests', id, t as Record<string, unknown>);
                  await logAudit(staff, 'UPDATE', 'laboratory', `Updated lab ${t.department === 'Package' ? 'package' : 'test'} ${t.name || id}.`, id);
                  toast('success', t.department === 'Package' ? 'Lab package updated.' : 'Lab test updated.');
                } else {
                  const newTestId = newId('lt');
                  await createRecord('labTests', newTestId, t as Record<string, unknown>);
                  await logAudit(staff, 'CREATE', 'laboratory', `Added lab ${t.department === 'Package' ? 'package' : 'test'} ${t.name || newTestId}.`, newTestId);
                  toast('success', t.department === 'Package' ? 'Lab package added.' : 'Lab test added to master.');
                }
                await refresh();
              }}
              onImportTests={async (items) => {
                let added = 0;
                let updated = 0;
                for (const item of items) {
                  if (item.existingId) {
                    await updateRecord('labTests', item.existingId, item.data as Record<string, unknown>);
                    updated += 1;
                  } else {
                    const newTestId = newId('lt');
                    await createRecord('labTests', newTestId, item.data as Record<string, unknown>);
                    added += 1;
                  }
                }
                await logAudit(staff, 'IMPORT', 'laboratory', `Imported Test Master file (${added} added, ${updated} updated).`);
                await refresh();
                toast('success', `Test Master import complete: ${added} added, ${updated} updated.`);
                return { added, updated };
              }}
              onDeleteTest={async (id) => {
                const target = labTests.find((x) => x.id === id);
                await removeRecord('labTests', id);
                await logAudit(staff, 'DELETE', 'laboratory', `Deleted lab ${target?.department === 'Package' ? 'package' : 'test'} ${target?.name || id}.`, id);
                await refresh();
                toast('info', target?.department === 'Package' ? 'Lab package deleted.' : 'Lab test deleted.');
              }}
              onCreateOrder={async (o) => {
                const id = newId('lo');
                await createRecord('labOrders', id, o as unknown as Record<string, unknown>);
                await logAudit(staff, 'ORDER', 'laboratory', `Ordered ${o.testName} for ${o.patientName}.`, id);
                await refresh();
                toast('success', `Lab order ${o.orderNo} created.`);
              }}
              onCreateOrders={async (orders) => {
                if (orders.length === 0) return;
                for (const o of orders) {
                  const id = newId('lo');
                  await createRecord('labOrders', id, o as unknown as Record<string, unknown>);
                  await logAudit(staff, 'ORDER', 'laboratory', `Ordered ${o.testName} for ${o.patientName}.`, id);
                }
                await refresh();
                if (orders.length === 1) {
                  toast('success', `Lab order ${orders[0].orderNo} created.`);
                } else {
                  const total = orders.reduce((s, x) => s + x.price, 0);
                  toast(
                    'success',
                    `Created ${orders.length} lab orders (${orders[0].orderNo}–${orders[orders.length - 1].orderNo}) for ${orders[0].patientName} · ₹${total.toLocaleString('en-IN')}.`
                  );
                }
              }}
              onUpdateOrder={async (id, patch) => {
                await updateRecord('labOrders', id, patch as Record<string, unknown>);
                if (patch.hasCritical) {
                  await createImmutableRecord('notifications', newId('notif'), {
                    type: 'Critical Lab',
                    title: 'Critical lab result flagged',
                    message: `Order ${id} has critical abnormal parameters requiring doctor review.`,
                    severity: 'critical',
                    targetModule: 'laboratory',
                    read: false,
                    dateStr: todayStr(),
                  });
                }
                await refresh();
                toast('success', 'Lab order updated.');
              }}
              onDeleteOrder={async (id) => {
                const target = labOrders.find((x) => x.id === id);
                await removeRecord('labOrders', id);
                await logAudit(staff, 'DELETE', 'laboratory', `Deleted lab order ${target?.orderNo || id}.`, id);
                await refresh();
                toast('info', 'Lab order deleted.');
              }}
              onOpenPatient={(id) => { if (accessMode !== 'pharmacy') setSelectedPatientId(id); }}
              canCreate={isAdmin ? hasPermission(staff, 'laboratory', 'create') : true}
              canEdit={isAdmin ? hasPermission(staff, 'laboratory', 'edit') : true}
              canApprove={isAdmin ? hasPermission(staff, 'laboratory', 'approve') : true}
              canDelete={isAdmin}
              canSeeFinance={canSeeFinance}
              isAdmin={isAdmin}
            />
          ) : activeModule === 'billing' ? (
            <BillingView
              invoices={invoices}
              expenses={expenses}
              patients={patients}
              appointments={appointments}
              labOrders={labOrders}
              hospitalCounterClosings={hospitalCounterClosings}
              staffName={staff.name}
              onCreateInvoice={async (inv) => {
                const id = newId('inv');
                await createRecord('invoices', id, inv as unknown as Record<string, unknown>);
                await logAudit(staff, 'CREATE', 'billing', `Created ${inv.invoiceNo} for ${inv.patientName}.`, id);
                await refresh();
                toast('success', `Invoice ${inv.invoiceNo} generated.`);
              }}
              onRecordPayment={async (inv, amt, mode, splitEntries) => {
                const res = buildInvoiceDueUpdate(inv, amt, mode, staff.name, todayStr(), splitEntries);
                if (!res) return;
                await updateRecord('invoices', inv.id, res.patch);
                await logAudit(staff, 'PAYMENT', 'billing', `Collected INR ${res.safeAmt} (${res.patch.paymentMode}) due on ${inv.invoiceNo}.`, inv.id);
                await refresh();
                toast('success', `Recorded payment of INR ${res.safeAmt} (${res.patch.paymentMode}).`);
              }}
              onRefundInvoice={async (inv, amt, mode, reason) => {
                const prevHist = inv.paymentHistory ? [...inv.paymentHistory] : [];
                if (prevHist.length === 0 && inv.paidAmount > 0) {
                  prevHist.push({ date: inv.date, amount: inv.paidAmount, mode: inv.paymentMode || 'Cash', type: 'Initial', by: inv.cashierName || staff.name });
                }
                const nextHist = [...prevHist, { date: todayStr(), amount: amt, mode, type: 'Refund' as const, by: staff.name, timestampMs: Date.now() }].slice(-25);
                const remainingPaid = Math.max(0, inv.paidAmount - amt);
                const noteText = reason ? `${inv.notes ? inv.notes + ' · ' : ''}Refund: ${reason}`.slice(0, 580) : (inv.notes || '');
                await updateRecord('invoices', inv.id, {
                  paidAmount: remainingPaid,
                  balanceDue: 0,
                  paymentStatus: 'Refunded',
                  paymentHistory: nextHist,
                  ...(noteText ? { notes: noteText } : {}),
                });
                await logAudit(staff, 'REFUND', 'billing', `Refunded INR ${amt} (${mode}) on ${inv.invoiceNo}.`, inv.id);
                await refresh();
                toast('info', `Refunded INR ${amt} on ${inv.invoiceNo}.`);
              }}
              onCancelInvoice={async (inv) => {
                await updateRecord('invoices', inv.id, { paymentStatus: 'Cancelled', balanceDue: 0 });
                await refresh();
                toast('info', `Invoice ${inv.invoiceNo} cancelled.`);
              }}
              onCreateExpense={async (exp) => {
                const id = newId('exp');
                await createRecord('expenses', id, exp as unknown as Record<string, unknown>);
                await logAudit(staff, 'CREATE', 'billing', `Expense ${exp.voucherNo}: ${exp.category} INR ${exp.amount} (${exp.paymentMode}).`, id);
                await refresh();
                toast('success', `Expense ${exp.voucherNo} recorded.`);
              }}
              onDeleteExpense={async (id) => {
                await removeRecord('expenses', id);
                await logAudit(staff, 'DELETE', 'billing', `Deleted expense voucher ${id}.`, id);
                await refresh();
                toast('info', 'Expense voucher deleted.');
              }}
              onCloseCounter={async (closing) => {
                const cid = newId('hcls');
                await createImmutableRecord('hospitalCounterClosings', cid, closing as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'CLOSE_COUNTER',
                  'billing',
                  `Closed hospital counter ${closing.closingNo} · Collected ₹${closing.collectedCash}, Remaining Float ₹${closing.remainingFloat}, By ${closing.closedBy} -> ${closing.collectedBy}.`,
                  cid
                );
                await refresh();
                toast('success', `Hospital counter closed (${closing.closingNo}) · Cash collected ₹${closing.collectedCash}.`);
              }}
              onError={(msg) => toast('error', msg)}
              onOpenPatient={(id) => setSelectedPatientId(id)}
              canCreate={hasPermission(staff, 'billing', 'create')}
              canEdit={hasPermission(staff, 'billing', 'edit')}
              canApprove={hasPermission(staff, 'billing', 'approve')}
              canDeleteExpense={isAdmin}
            />
          ) : activeModule === 'documents' ? (
            <DocumentsView
              documents={documents}
              patients={patients}
              onUpload={async (p, files, cat, desc, tags) => {
                await uploadDocumentsForPatient(p, files, cat, desc, tags);
              }}
              onDelete={handleDeleteDocumentWithFeedback}
              onSyncToCloud={handleSyncDocumentToCloud}
              onSyncAllToDrive={handleSyncAllLocalToDrive}
              driveConnected={driveConnected}
              onConnectDrive={handleConnectDrive}
              onOpenPatient={(id) => setSelectedPatientId(id)}
              onNotify={(msg) => toast('success', msg)}
              onError={(msg) => toast('error', msg)}
              canCreate={hasPermission(staff, 'documents', 'create')}
              canDelete={isAdmin}
            />
          ) : activeModule === 'reports' ? (
            <ReportsView
              patients={patients}
              doctors={doctors}
              appointments={appointments}
              admissions={admissions}
              invoices={invoices}
              expenses={expenses}
              pharmacySales={pharmacySales}
              pharmacyPurchases={pharmacyPurchases}
              distributors={distributors}
              hospitalCounterClosings={hospitalCounterClosings}
              pharmacyCounterClosings={counterClosings}
              medicines={medicines}
              labOrders={labOrders}
              canSeeFinance={accessMode === 'pharmacy' ? true : canSeeFinance}
              isAdmin={isAdmin}
              accessMode={accessMode}
              canPayDistributors={Boolean(staff)}
              canCollectDues={isAdmin || isPharmacyStaff || hasPermission(staff, 'billing', 'edit') || hasPermission(staff, 'billing', 'create')}
              staffName={staff.name}
              onAddDistributorPayment={handleAddDistributorPayment}
              onCloseHospitalCounter={async (closing) => {
                const cid = newId('hcls');
                await createImmutableRecord('hospitalCounterClosings', cid, closing as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'CLOSE_COUNTER',
                  'billing',
                  `Closed hospital counter ${closing.closingNo} from Day Close · Collected ₹${closing.collectedCash}, Remaining Float ₹${closing.remainingFloat}.`,
                  cid
                );
                await refresh();
              }}
              onClosePharmacyCounter={async (closing) => {
                const cid = newId('cls');
                await createImmutableRecord('pharmacyCounterClosings', cid, closing as unknown as Record<string, unknown>);
                await logAudit(
                  staff,
                  'CLOSE_COUNTER',
                  'pharmacy',
                  `Closed pharmacy counter ${closing.closingNo} from Day Close · Collected ₹${closing.collectedCash}, Remaining Float ₹${closing.remainingFloat}.`,
                  cid
                );
                await refresh();
              }}
              onNotify={(msg) => toast('success', msg)}
              onRecordPayment={async (inv, amt, mode, splitEntries) => {
                const res = buildInvoiceDueUpdate(inv, amt, mode, staff.name, todayStr(), splitEntries);
                if (!res) return;
                await updateRecord('invoices', inv.id, res.patch);
                await logAudit(staff, 'PAYMENT', 'billing', `Collected INR ${res.safeAmt} (${res.patch.paymentMode}) due on ${inv.invoiceNo} from Reports.`, inv.id);
                await refresh();
                toast('success', `Recorded payment of INR ${res.safeAmt} (${res.patch.paymentMode}) for ${inv.invoiceNo}.`);
              }}
              onCollectSaleDue={async (sale, amt, mode, splitEntries) => {
                const existingLinked = invoices.find(
                  (inv) =>
                    inv.category === 'Pharmacy Charges' &&
                    inv.paymentStatus !== 'Cancelled' &&
                    inv.paymentStatus !== 'Refunded' &&
                    (inv.notes || '').includes(sale.invoiceNo)
                );
                let loggedAmt = amt;
                let loggedMode = mode;
                if (existingLinked) {
                  const res = buildInvoiceDueUpdate(existingLinked, amt, mode, staff.name, todayStr(), splitEntries);
                  if (!res) return;
                  loggedAmt = res.safeAmt;
                  loggedMode = res.patch.paymentMode;
                  await updateRecord('invoices', existingLinked.id, res.patch);
                } else {
                  const prevPaid = sale.paidAmount ?? (sale.paymentMode === 'Credit' ? 0 : sale.totalAmount);
                  const maxCollect = Math.max(0, Number((sale.totalAmount - prevPaid).toFixed(2)));
                  const safeAmt = Number(Math.min(maxCollect, Math.max(0, amt)).toFixed(2));
                  if (safeAmt <= 0) return;
                  const newPaid = Number(Math.min(sale.totalAmount, prevPaid + safeAmt).toFixed(2));
                  const rawBal = Math.max(0, Number((sale.totalAmount - newPaid).toFixed(2)));
                  const bal = rawBal <= 0.01 ? 0 : rawBal;
                  const nowMs = Date.now();
                  const initHist = prevPaid > 0
                    ? [{ date: sale.saleDate, amount: prevPaid, mode: sale.paymentMode || 'Cash', type: 'Initial' as const, by: sale.billingStaff || staff.name }]
                    : [];
                  const validSplits = (splitEntries || []).filter((s) => s.amount > 0);
                  const dueEntries =
                    validSplits.length > 0
                      ? validSplits.map((sp) => ({ date: todayStr(), amount: Number(Math.min(safeAmt, sp.amount).toFixed(2)), mode: sp.mode, type: 'Due Received' as const, by: staff.name, timestampMs: nowMs }))
                      : [{ date: todayStr(), amount: safeAmt, mode, type: 'Due Received' as const, by: staff.name, timestampMs: nowMs }];
                  loggedAmt = safeAmt;
                  loggedMode = validSplits.length > 1 ? 'Split' : mode;
                  const splitPayload =
                    validSplits.length > 1 || (validSplits.length > 0 && bal > 0.01)
                      ? [...validSplits.map((sp) => ({ mode: sp.mode, amount: sp.amount })), ...(bal > 0.01 ? [{ mode: 'Credit' as const, amount: bal }] : [])]
                      : undefined;
                  await createRecord('invoices', newId('inv'), {
                    invoiceNo: `INV-PHM-${String(invoices.length + 1).padStart(3, '0')}`,
                    patientId: sale.patientId || 'WALKIN',
                    patientName: sale.patientName,
                    category: 'Pharmacy Charges',
                    items: sale.items.slice(0, 30),
                    subtotal: sale.subtotal ?? sale.totalAmount,
                    discount: sale.discount ?? 0,
                    gstAmount: sale.gstAmount ?? 0,
                    totalAmount: sale.totalAmount,
                    paidAmount: newPaid,
                    balanceDue: bal,
                    paymentMode: loggedMode,
                    ...(splitPayload ? { splitPayments: splitPayload } : {}),
                    paymentStatus: bal <= 0.01 ? 'Paid' : 'Partial',
                    paymentHistory: [...initHist, ...dueEntries].slice(-25),
                    cashierName: staff.name,
                    notes: `Linked from Pharmacy Bill ${sale.invoiceNo}`,
                    date: sale.saleDate,
                  });
                }
                await logAudit(staff, 'PAYMENT', 'pharmacy', `Collected INR ${loggedAmt} (${loggedMode}) due on POS ${sale.invoiceNo} from Reports.`, sale.id);
                await refresh();
                toast('success', `Collected ₹${loggedAmt} (${loggedMode}) on ${sale.invoiceNo}.`);
              }}
              onError={(msg) => toast('error', msg)}
            />
          ) : activeModule === 'import_export' ? (
            <ImportExportView
              patients={patients}
              appointments={appointments}
              prescriptions={prescriptions}
              medicines={medicines}
              distributors={distributors}
              pharmacySales={pharmacySales}
              pharmacyPurchases={pharmacyPurchases}
              labOrders={labOrders}
              invoices={invoices}
              staffList={staffList}
              documents={documents}
              lastBackup={lastBackup}
              isAdmin={isAdmin}
              driveConnected={driveConnected}
              onConnectDrive={handleConnectDrive}
              currentStaffName={staff.name}
              currentStaffEmail={staff.email}
              consultationsCount={consultations.length}
              admissionsCount={admissions.length}
              expensesCount={expenses.length}
              doctorsCount={doctors.length}
              wardsCount={wards.length}
              labTestsCount={labTests.length}
              closingsCount={counterClosings.length + hospitalCounterClosings.length}
              relievingNotesCount={relievingNotes.length}
              stockLogsCount={stockLogs.length}
              notificationsCount={notifications.length}
              onClearPatientAndBillingData={async (_options, onProgress) => {
                if (!isAdmin) throw new Error('Only administrators can delete hospital data.');
                const currentUid = auth.currentUser?.uid || staff.uid || staff.id;

                const fullCollections = [
                  { name: 'patients', label: 'patients' },
                  { name: 'doctors', label: 'doctors' },
                  { name: 'appointments', label: 'appointments' },
                  { name: 'consultations', label: 'OPD consultations' },
                  { name: 'prescriptions', label: 'prescriptions' },
                  { name: 'admissions', label: 'IPD admissions' },
                  { name: 'wards', label: 'wards & beds' },
                  { name: 'labOrders', label: 'lab orders & reports' },
                  { name: 'labTests', label: 'lab test master & packages' },
                  { name: 'documents', label: 'patient documents' },
                  { name: 'invoices', label: 'billing invoices' },
                  { name: 'pharmacySales', label: 'pharmacy sales' },
                  { name: 'medicines', label: 'medicine inventory' },
                  { name: 'distributors', label: 'distributors' },
                  { name: 'pharmacyPurchases', label: 'distributor purchases & bills' },
                  { name: 'expenses', label: 'all expenses & vouchers' },
                  { name: 'pharmacyCounterClosings', label: 'pharmacy counter closings' },
                  { name: 'hospitalCounterClosings', label: 'hospital counter closings' },
                  { name: 'relievingNotes', label: 'relieving handover notes' },
                  { name: 'stockLogs', label: 'medicine stock logs' },
                  { name: 'notifications', label: 'notifications & alerts' },
                  { name: 'staffInvites', label: 'staff invitations' },
                ];

                const details: Record<string, number> = {};
                let deletedTotal = 0;

                const wipeCollection = async (
                  colName: string,
                  label: string,
                  shouldDelete?: (d: { id: string; data: () => Record<string, unknown> }) => boolean
                ) => {
                  let colDeleted = 0;
                  while (true) {
                    onProgress?.(`Deleting ${label} (${colDeleted} removed)...`);
                    const snap = await getDocs(query(collection(db, colName), limit(250)));
                    if (snap.empty) break;
                    let deletedInPass = 0;
                    for (const d of snap.docs) {
                      if (shouldDelete && !shouldDelete(d)) continue;
                      if (colName === 'documents') {
                        try {
                          const storageKey = String(d.data().storageRef || d.id);
                          await deleteFileBlob(storageKey);
                          if (storageKey !== d.id) await deleteFileBlob(d.id);
                        } catch {
                          // Best-effort local blob removal
                        }
                      }
                      await deleteDoc(doc(db, colName, d.id));
                      colDeleted += 1;
                      deletedInPass += 1;
                      deletedTotal += 1;
                    }
                    if (deletedInPass === 0 || snap.size < 250) break;
                  }
                  details[colName] = colDeleted;
                };

                for (const col of fullCollections) {
                  await wipeCollection(col.name, col.label);
                }

                // Delete all extra staff accounts except the signed-in admin (required by security rules to keep session active)
                await wipeCollection('staff', 'extra staff profiles', (d) => d.id !== currentUid);

                // Delete custom non-system role templates (system roles are protected by rules)
                await wipeCollection('roles', 'custom role templates', (d) => d.data().isSystem === false);

                // Delete all settings except Hospital Profile details (and keep lab auto-sync flag so empty lab tests aren't re-added on refresh)
                await wipeCollection(
                  'settings',
                  'operational settings (keeping Hospital Profile)',
                  (d) => d.id !== 'hospital-profile' && d.id !== 'lab-master-tests-v5'
                );
                try {
                  await saveSetting('lab-master-tests-v5', { synced: true, skippedAfterWipe: true, date: todayStr() });
                } catch {
                  // Non-blocking flag write
                }

                // Clear operational browser cache keys
                if (typeof window !== 'undefined' && window.localStorage) {
                  try {
                    const keysToRemove: string[] = [];
                    for (let i = 0; i < window.localStorage.length; i += 1) {
                      const k = window.localStorage.key(i);
                      if (
                        k &&
                        (k.startsWith('slhdsc_counter_adj_') ||
                          k.startsWith('pharmacy_pending_slhdsc_') ||
                          k.startsWith('pharmacy_pending_exp_slhdsc_'))
                      ) {
                        keysToRemove.push(k);
                      }
                    }
                    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
                  } catch {
                    // Ignore storage restrictions
                  }
                }

                setSelectedPatientId(null);
                setIntentPatient(null);
                setLastBackup(null);
                setWidgets(DEFAULT_WIDGETS);
                setAlreadySeeded(false);

                await logAudit(
                  staff,
                  'BULK_DELETE',
                  'settings',
                  `Cleared ALL hospital, patient, billing, pharmacy, lab, inventory, master & distributor data (${deletedTotal} records), keeping only Hospital Profile details.`
                );
                await refresh();
                return { deletedTotal, details };
              }}
              onBackupDone={async () => {
                await logAudit(staff, 'BACKUP', 'settings', 'Downloaded full recovery backup file.');
                await refresh();
              }}
              onRestored={async () => {
                await logAudit(staff, 'RESTORE', 'settings', 'Restored hospital records from backup file.');
                await refresh();
              }}
              onNotify={(msg) => toast('success', msg)}
              onError={(msg) => toast('error', msg)}
              onImportPatients={handleImportPatients}
              onImportMedicines={handleImportMedicines}
              onImportDistributors={(rows) => handleImportDistributors(rows, 'Pharmacy')}
              canExport={isAdmin || hasPermission(staff, 'import_export', 'export')}
              canImport={isAdmin || hasPermission(staff, 'import_export', 'create')}
            />
          ) : activeModule === 'admin_expenses' ? (
            isAdmin ? (
              <AdminExpensesView
                expenses={expenses}
                staffName={staff.name}
                isAdmin={isAdmin}
                onCreateExpense={async (exp) => {
                  const id = newId('exp');
                  await createRecord('expenses', id, exp as unknown as Record<string, unknown>);
                  await logAudit(staff, 'CREATE', 'admin_expenses', `Admin expense ${exp.voucherNo}: ${exp.category} INR ${exp.amount} (${exp.paymentMode}).`, id);
                  await refresh();
                  toast('success', `Admin expense ${exp.voucherNo} recorded.`);
                }}
                onDeleteExpense={async (id) => {
                  await removeRecord('expenses', id);
                  await logAudit(staff, 'DELETE', 'admin_expenses', `Deleted admin expense voucher ${id}.`, id);
                  await refresh();
                  toast('info', 'Admin expense record deleted.');
                }}
                onNotify={(msg) => toast('success', msg)}
                onError={(msg) => toast('error', msg)}
              />
            ) : (
              <div className="p-8 text-center text-sm text-[#64748B]">Restricted Admin Area</div>
            )
          ) : activeModule === 'settings' ? (
            <HospitalProfileView
              branding={branding}
              canEdit={isAdmin}
              onSave={async (cfg) => {
                await saveSetting('hospital-profile', cfg as unknown as Record<string, unknown>);
                setBranding(cfg);
                setActiveBranding(cfg);
                await logAudit(staff, 'UPDATE', 'settings', 'Updated Hospital, Pharmacy, and Lab profiles & letterhead settings.');
                toast('success', 'Hospital, Pharmacy & Lab profiles and letterheads saved.');
              }}
            />
          ) : (
            <StaffRolesView
              staffList={staffList}
              auditLogs={auditLogs}
              roles={roles}
              invites={invites}
              currentStaff={staff}
              onSaveStaff={async (data, id) => {
                const emailLower = (data.email || '').trim().toLowerCase();
                if (id) {
                  const target = staffList.find((s) => s.id === id);
                  await updateRecord('staff', id, {
                    ...data,
                    email: emailLower || target?.email || '',
                  } as Record<string, unknown>);
                  if (target && !target.uid && (emailLower || target.email)) {
                    await upsertStaffInvite(
                      {
                        email: emailLower || target.email,
                        name: data.name || target.name,
                        role: data.role || target.role,
                        department: data.department ?? target.department,
                        phone: data.phone ?? target.phone,
                        twoFactorEnabled: data.twoFactorEnabled ?? target.twoFactorEnabled,
                        permissions: data.permissions || target.permissions,
                      },
                      data.active === false ? 'Revoked' : 'Pending'
                    );
                  }
                  toast('success', 'Staff permissions updated.');
                } else {
                  const existingLinked = staffList.find(
                    (s) => Boolean(s.uid) && s.email.trim().toLowerCase() === emailLower
                  );
                  if (existingLinked) {
                    await updateRecord('staff', existingLinked.id, {
                      ...data,
                      email: emailLower,
                    } as Record<string, unknown>);
                    toast('success', `Updated existing staff account for ${emailLower}.`);
                  } else {
                    await upsertStaffInvite(
                      {
                        email: emailLower,
                        name: data.name || emailLower,
                        role: data.role || 'Receptionist',
                        department: data.department,
                        phone: data.phone,
                        twoFactorEnabled: data.twoFactorEnabled,
                        permissions: data.permissions,
                      },
                      data.active === false ? 'Revoked' : 'Pending'
                    );
                    await logAudit(staff, 'INVITE', 'staff', `Authorized ${emailLower} as ${data.role || 'Receptionist'}.`, emailLower);
                    toast('success', `Access granted for ${emailLower}. They can now sign in with Google.`);
                  }
                }
                await refresh();
              }}
              onDeleteStaff={async (id) => {
                const target = staffList.find((s) => s.id === id);
                await removeRecord('staff', id);
                if (target && !target.uid && target.email) {
                  try {
                    await removeRecord('staffInvites', target.email.trim().toLowerCase());
                  } catch {
                    // Best-effort cleanup of matching invite
                  }
                }
                await refresh();
                toast('success', 'Staff account removed.');
              }}
              onSaveRole={async (roleData) => {
                const roleId = roleData.roleName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                const existing = roles.find((r) => r.id === roleId);
                await setDoc(doc(db, 'roles', roleId), {
                  roleName: roleData.roleName,
                  description: roleData.description,
                  permissions: roleData.permissions,
                  isSystem: existing ? existing.isSystem : roleData.isSystem,
                  createdBy: existing ? existing.createdBy : staff.uid || staff.id,
                  updatedAt: serverTimestamp(),
                });
                await logAudit(staff, 'ROLE_TEMPLATE', 'staff', `Saved custom role template for ${roleData.roleName}.`, roleId);
                await refresh();
                toast('success', `Custom template saved for ${roleData.roleName}.`);
              }}
              onCreateInvite={async (invite) => {
                const emailLower = await upsertStaffInvite(invite, 'Pending');
                await logAudit(staff, 'INVITE', 'staff', `Invited ${emailLower} as ${invite.role}.`, emailLower);
                await refresh();
                toast('success', `Invite saved for ${emailLower}. Role auto-links on first Google sign-in.`);
              }}
              onDeleteInvite={async (id) => {
                await removeRecord('staffInvites', id);
                await refresh();
                toast('info', `Removed invite for ${id}.`);
              }}
              isAdmin={isAdmin}
            />
          )}
          </QuickAddPatientContext.Provider>
        </main>
      </div>

      <RelievingNotesModal
        open={relievingModalOpen}
        onClose={() => setRelievingModalOpen(false)}
        portal={accessMode}
        hospitalName={branding.hospital.name || 'Hospital'}
        currentStaff={staff}
        staffList={staffList}
        notes={relievingNotes}
        isAdmin={isAdmin}
        onCreateNote={async (payload) => {
          const nid = newId('rlv');
          await createRecord('relievingNotes', nid, payload as unknown as Record<string, unknown>);
          const created: RelievingNote = {
            ...payload,
            id: nid,
            createdBy: staff.uid || staff.id,
          };
          setRelievingNotes((prev) => [created, ...prev]);
          await logAudit(
            staff,
            'CREATE',
            'settings',
            `Recorded relieving note ${created.noteNo} (${created.portal}) by ${created.givenByStaffName}.`,
            nid
          ).catch(() => {});
          return created;
        }}
        onMarkWhatsappShared={async (id) => {
          await updateRecord('relievingNotes', id, { whatsappShared: true });
          setRelievingNotes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, whatsappShared: true } : n))
          );
        }}
        onDeleteNote={async (id) => {
          await removeRecord('relievingNotes', id);
          setRelievingNotes((prev) => prev.filter((n) => n.id !== id));
          toast('info', 'Relieving note deleted.');
        }}
        onNotify={(msg) => toast('success', msg)}
        onError={(msg) => toast('error', msg)}
      />

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <HmsShell />
      </ThemeProvider>
    </ErrorBoundary>
  );
}
