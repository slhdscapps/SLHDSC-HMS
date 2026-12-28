import React, { useMemo, useState } from 'react';
import {
  ClipboardPlus,
  FilePlus2,
  FlaskConical,
  Eye,
  Plus,
  Trash2,
  ShieldAlert,
  Search,
  CheckCircle2,
  Printer,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  Appointment,
  Consultation,
  Doctor,
  LabOrder,
  LabParameter,
  LabTest,
  Medicine,
  Patient,
  Prescription,
  RxMedicineItem,
} from '../../lib/types';
import { nowDisplay, todayStr } from '../../lib/firebase';
import { checkAllergyConflicts, formatBpInput } from '../../lib/clinical';
import { getPrescriptionPrintBrandName, printPrescriptionPdf } from '../../lib/pdf';
import {
  Modal,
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
import { RxMedicineInput } from '../ui/MedicineSearchPicker';

interface Props {
  appointments: Appointment[];
  consultations: Consultation[];
  patients: Patient[];
  doctors: Doctor[];
  medicines?: Medicine[];
  labTests?: LabTest[];
  prescriptions?: Prescription[];
  labOrders?: LabOrder[];
  staffName?: string;
  onSaveConsultation: (c: Omit<Consultation, 'id' | 'createdBy'>) => Promise<string | void>;
  onSavePrescription?: (rx: Omit<Prescription, 'id' | 'createdBy'>) => Promise<void>;
  onCreateLabOrders?: (orders: Omit<LabOrder, 'id' | 'createdBy'>[]) => Promise<void>;
  onUpdateAppointment?: (id: string, patch: Partial<Appointment>) => Promise<void>;
  onOpenPatient: (id: string) => void;
  onWriteRx: (patient: Patient) => void;
  onOrderLab: (patient: Patient) => void;
  canCreate: boolean;
}

const OPD_TEMPLATES: {
  name: string;
  diagnosis: string;
  instructions: string;
  items: RxMedicineItem[];
}[] = [
  {
    name: 'Viral Fever / URI',
    diagnosis: 'Acute Upper Respiratory Tract Infection',
    instructions: 'Adequate hydration, warm saline gargles, rest.',
    items: [
      {
        name: 'Dolo 650',
        brandName: 'Dolo 650',
        genericName: 'Paracetamol 650mg',
        composition: 'Paracetamol 650mg',
        dosage: '1 tab',
        frequency: 'TDS',
        duration: '5 days',
        quantity: 15,
        foodTiming: 'After food',
        instructions: '',
      },
    ],
  },
  {
    name: 'Diabetes Follow-up',
    diagnosis: 'Type 2 Diabetes Mellitus — Routine Review',
    instructions: 'Low-glycemic diet, 30 min daily walk, monitor fasting sugar.',
    items: [
      {
        name: 'Glycomet 500 SR',
        brandName: 'Glycomet 500 SR',
        genericName: 'Metformin 500mg SR',
        composition: 'Metformin 500mg SR',
        dosage: '1 tab',
        frequency: 'BD',
        duration: '30 days',
        quantity: 60,
        foodTiming: 'After food',
        instructions: '',
      },
    ],
  },
  {
    name: 'Hypertension Follow-up',
    diagnosis: 'Essential Hypertension',
    instructions: 'Low-salt diet, daily BP monitoring.',
    items: [
      {
        name: 'Telma 40',
        brandName: 'Telma 40',
        genericName: 'Telmisartan 40mg',
        composition: 'Telmisartan 40mg',
        dosage: '1 tab',
        frequency: 'OD',
        duration: '30 days',
        quantity: 30,
        foodTiming: 'Before breakfast',
        instructions: '',
      },
      {
        name: 'Ecosprin 75',
        brandName: 'Ecosprin 75',
        genericName: 'Aspirin 75mg',
        composition: 'Aspirin 75mg',
        dosage: '1 tab',
        frequency: 'OD',
        duration: '30 days',
        quantity: 30,
        foodTiming: 'After lunch',
        instructions: '',
      },
    ],
  },
  {
    name: 'Gastritis / Acidity',
    diagnosis: 'Acute Gastritis / Acid Peptic Disease',
    instructions: 'Avoid spicy/oily foods, small frequent meals.',
    items: [
      {
        name: 'Pan 40',
        brandName: 'Pan 40',
        genericName: 'Pantoprazole 40mg',
        composition: 'Pantoprazole 40mg',
        dosage: '1 tab',
        frequency: 'OD',
        duration: '14 days',
        quantity: 14,
        foodTiming: 'Before breakfast',
        instructions: '',
      },
    ],
  },
];

const BLANK_RX_ITEM = (): RxMedicineItem => ({
  name: '',
  brandName: '',
  genericName: '',
  composition: '',
  dosage: '1 tab',
  frequency: 'BD',
  duration: '5 days',
  quantity: 10,
  foodTiming: 'After food',
  instructions: '',
});

export function OpdView({
  appointments,
  consultations,
  patients,
  doctors,
  medicines = [],
  labTests = [],
  prescriptions = [],
  labOrders = [],
  staffName = 'Doctor',
  onSaveConsultation,
  onSavePrescription,
  onCreateLabOrders,
  onUpdateAppointment,
  onOpenPatient,
  onWriteRx,
  onOrderLab,
  canCreate,
}: Props) {
  const today = todayStr();
  const [queueFilter, setQueueFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const queue = useMemo(() => {
    const base = appointments
      .filter((a) => a.date === today && a.status !== 'Cancelled')
      .sort((a, b) => (a.tokenNo || 0) - (b.tokenNo || 0));
    if (queueFilter === 'pending') return base.filter((a) => a.status !== 'Completed');
    if (queueFilter === 'completed') return base.filter((a) => a.status === 'Completed');
    return base;
  }, [appointments, today, queueFilter]);

  const [modalOpen, setModalOpen] = useState(false);
  const [activeAppointmentId, setActiveAppointmentId] = useState('');
  const [patientId, setPatientId] = useState('');
  const [doctorId, setDoctorId] = useState(doctors[0]?.id || '');
  const [bp, setBp] = useState('');
  const [pulse, setPulse] = useState('');
  const [temp, setTemp] = useState('');
  const [spo2, setSpo2] = useState('');
  const [weight, setWeight] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');

  // Inline Rx State
  const [showRxSection, setShowRxSection] = useState(true);
  const [rxItems, setRxItems] = useState<RxMedicineItem[]>([BLANK_RX_ITEM()]);
  const [rxInstructions, setRxInstructions] = useState('');
  const [printRxOnSave, setPrintRxOnSave] = useState(false);

  // Inline Lab Order State
  const [showLabSection, setShowLabSection] = useState(true);
  const [labSearch, setLabSearch] = useState('');
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [labPriority, setLabPriority] = useState<'Routine' | 'Urgent' | 'STAT'>('Routine');
  const [labPaymentStatus, setLabPaymentStatus] = useState<'Pending' | 'Paid'>('Pending');

  // Complete appointment checkbox
  const [markAptCompleted, setMarkAptCompleted] = useState(true);
  const [saving, setSaving] = useState(false);

  const selectedPatient = useMemo(() => patients.find((p) => p.id === patientId), [patients, patientId]);
  const selectedDoctor = useMemo(() => doctors.find((d) => d.id === doctorId), [doctors, doctorId]);

  const allergyWarnings = useMemo(
    () =>
      checkAllergyConflicts(
        selectedPatient?.allergies,
        rxItems.flatMap((i) => [i.name, i.brandName || '', i.genericName || '', i.composition || ''].filter(Boolean))
      ),
    [selectedPatient, rxItems]
  );

  const activeCatalogTests = useMemo(() => {
    const q = labSearch.trim().toLowerCase();
    return labTests
      .filter((t) => t.status === 'Active')
      .filter((t) => {
        if (!q) return true;
        return `${t.name} ${t.category} ${t.testCode} ${t.department || ''}`.toLowerCase().includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [labTests, labSearch]);

  const selectedLabTests = useMemo(
    () => labTests.filter((t) => selectedTestIds.includes(t.id)),
    [labTests, selectedTestIds]
  );
  const selectedLabTotal = useMemo(
    () => selectedLabTests.reduce((sum, t) => sum + (Number(t.price) || 0), 0),
    [selectedLabTests]
  );
  const validRxCount = useMemo(() => rxItems.filter((i) => i.name.trim()).length, [rxItems]);

  const startConsult = (apt?: Appointment) => {
    const existing = apt ? consultations.find((c) => c.appointmentId === apt.id) : undefined;
    const isPlaceholderDiag = existing?.diagnosis === 'Pending Doctor Evaluation';
    setActiveAppointmentId(apt?.id || '');
    setPatientId(apt?.patientId || '');
    setDoctorId(apt?.doctorId || doctors[0]?.id || '');
    setSymptoms(
      existing && existing.symptoms && existing.symptoms !== 'Vitals recorded at appointment desk'
        ? existing.symptoms
        : apt?.notes || ''
    );
    setDiagnosis(existing && !isPlaceholderDiag ? existing.diagnosis : '');
    setClinicalNotes(existing?.clinicalNotes || '');
    setTreatmentPlan(existing?.treatmentPlan || '');
    setBp(existing?.vitals?.bp || '');
    setPulse(existing?.vitals?.pulse || '');
    setTemp(existing?.vitals?.temp || '');
    setSpo2(existing?.vitals?.spo2 || '');
    setWeight(existing?.vitals?.weight || '');
    setFollowUpDate(existing?.followUpDate || apt?.followUpDate || '');
    setShowRxSection(true);
    setRxItems([BLANK_RX_ITEM()]);
    setRxInstructions('');
    setPrintRxOnSave(false);
    setShowLabSection(true);
    setLabSearch('');
    setSelectedTestIds([]);
    setLabPriority('Routine');
    setLabPaymentStatus('Pending');
    setMarkAptCompleted(Boolean(apt));
    setModalOpen(true);
  };

  const toggleLabTest = (testId: string) => {
    setSelectedTestIds((prev) =>
      prev.includes(testId) ? prev.filter((id) => id !== testId) : prev.length < 15 ? [...prev, testId] : prev
    );
  };

  const applyTemplate = (tplIdx: number) => {
    const tpl = OPD_TEMPLATES[tplIdx];
    if (!tpl) return;
    if (!diagnosis.trim()) setDiagnosis(tpl.diagnosis);
    if (!rxInstructions.trim()) setRxInstructions(tpl.instructions);
    setRxItems(tpl.items.map((x) => ({ ...x })));
    setShowRxSection(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = patients.find((x) => x.id === patientId);
    const d = doctors.find((x) => x.id === doctorId);
    if (!p || !d) return;

    const validItems = rxItems
      .filter((i) => (i.brandName || i.name || '').trim())
      .slice(0, 25)
      .map((i) => {
        const brand = getPrescriptionPrintBrandName(i);
        const combo = (i.composition || i.genericName || '').trim();
        return {
          ...i,
          name: brand,
          brandName: brand,
          ...(combo ? { genericName: combo, composition: combo } : {}),
        };
      });
    const labNames = selectedLabTests.map((t) => t.name).slice(0, 15);

    setSaving(true);
    try {
      const consultId = await onSaveConsultation({
        patientId: p.id,
        patientName: p.fullName.slice(0, 140),
        doctorId: d.id,
        doctorName: d.name.slice(0, 140),
        ...(activeAppointmentId ? { appointmentId: activeAppointmentId } : {}),
        date: today,
        vitals: { bp, pulse, temp, spo2, weight },
        symptoms: symptoms.trim().slice(0, 1200),
        diagnosis: diagnosis.trim().slice(0, 1200),
        ...(clinicalNotes.trim() ? { clinicalNotes: clinicalNotes.trim().slice(0, 2000) } : {}),
        ...(treatmentPlan.trim() ? { treatmentPlan: treatmentPlan.trim().slice(0, 2000) } : {}),
        ...(followUpDate ? { followUpDate } : {}),
      });

      // 2. Save inline Prescription if any medicines entered
      if (onSavePrescription && validItems.length > 0) {
        const year = today.slice(0, 4);
        const rxNumber = `RX-${year}-${String(prescriptions.length + 1).padStart(3, '0')}`;
        const rxPayload: Omit<Prescription, 'id' | 'createdBy'> = {
          rxNumber,
          patientId: p.id,
          patientName: p.fullName.slice(0, 140),
          ...(p.patientCode ? { patientCode: p.patientCode.slice(0, 40) } : {}),
          doctorId: d.id,
          doctorName: d.name.slice(0, 140),
          ...(d.qualifications ? { doctorQualifications: d.qualifications.slice(0, 160) } : {}),
          ...(d.regNumber ? { doctorRegNo: d.regNumber.slice(0, 80) } : {}),
          ...(typeof consultId === 'string' && consultId ? { consultationId: consultId } : {}),
          date: today,
          ...(symptoms.trim() ? { symptoms: symptoms.trim().slice(0, 1000) } : {}),
          diagnosis: diagnosis.trim().slice(0, 1000),
          medicines: validItems,
          ...(labNames.length > 0 ? { labTestsRecommended: labNames } : {}),
          ...(rxInstructions.trim() || treatmentPlan.trim()
            ? { instructions: (rxInstructions.trim() || treatmentPlan.trim()).slice(0, 1500) }
            : {}),
          ...(followUpDate ? { followUpDate } : {}),
          revisionCount: 1,
          revisions: [
            {
              version: 1,
              date: nowDisplay(),
              editedBy: staffName.slice(0, 120),
              summary: 'Created from One-Screen OPD',
            },
          ],
        };
        await onSavePrescription(rxPayload);
        if (printRxOnSave) {
          printPrescriptionPdf(
            { ...rxPayload, id: 'preview', createdBy: staffName },
            p,
            d,
            {
              id: typeof consultId === 'string' && consultId ? consultId : 'preview',
              patientId: p.id,
              patientName: p.fullName,
              doctorId: d.id,
              doctorName: d.name,
              date: today,
              vitals: { bp, pulse, temp, spo2, weight },
              symptoms: symptoms.trim(),
              diagnosis: diagnosis.trim(),
              createdBy: staffName,
            }
          );
        }
      }

      // 3. Create inline Lab Orders if any catalog tests selected
      if (onCreateLabOrders && selectedLabTests.length > 0) {
        const year = today.slice(0, 4);
        let maxSeq = 0;
        for (const o of labOrders) {
          const m = (o.orderNo || '').match(/(\d+)$/);
          if (m) {
            const n = Number(m[1]);
            if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
          }
        }
        const ordersPayload: Omit<LabOrder, 'id' | 'createdBy'>[] = selectedLabTests.map((t, idx) => {
          const params: LabParameter[] = (t.parameters || []).slice(0, 120).map((pr) => ({
            ...pr,
            value: '',
            flag: 'Normal',
          }));
          return {
            orderNo: `LO-${year}-${String(maxSeq + idx + 1).padStart(3, '0')}`,
            patientId: p.id,
            patientName: p.fullName.slice(0, 140),
            doctorId: d.id,
            doctorName: d.name.slice(0, 140),
            ...(activeAppointmentId ? { appointmentId: activeAppointmentId } : {}),
            testId: t.id,
            testName: t.name.slice(0, 400),
            category: (t.category || 'Diagnostics').slice(0, 120),
            sampleType: (t.sampleType || 'Blood').slice(0, 120),
            sampleBarcode: `SB-${Math.floor(100000 + Math.random() * 899999)}`,
            priority: labPriority,
            ...(symptoms.trim() || diagnosis.trim()
              ? { clinicalNotes: `OPD: ${diagnosis.trim() || symptoms.trim()}`.slice(0, 600) }
              : {}),
            sampleStatus: 'Pending Collection',
            reportStatus: 'Pending',
            parameters: params,
            hasCritical: false,
            price: Number(t.price) || 0,
            paymentStatus: labPaymentStatus,
            orderedDate: today,
          };
        });
        await onCreateLabOrders(ordersPayload);
      }

      // 4. Mark Appointment Completed if checked
      if (onUpdateAppointment && activeAppointmentId && markAptCompleted) {
        await onUpdateAppointment(activeAppointmentId, {
          status: 'Completed',
          ...(followUpDate ? { followUpDate } : {}),
        });
      }

      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const saveButtonLabel = useMemo(() => {
    if (saving) return 'Saving Visit...';
    const parts = ['Consultation'];
    if (validRxCount > 0) parts.push(`Rx (${validRxCount})`);
    if (selectedLabTests.length > 0) parts.push(`Lab (${selectedLabTests.length})`);
    return `Save ${parts.join(' + ')}`;
  }, [saving, validRxCount, selectedLabTests.length]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="OPD & Consultations"
        subtitle={`${queue.length} patient(s) in today's queue · One-screen Vitals, Diagnosis, Prescription & Lab Orders`}
        actions={
          canCreate ? (
            <button onClick={() => startConsult()} className={btnPrimaryCls}>
              <ClipboardPlus className="w-4 h-4" />
              New OPD Consultation
            </button>
          ) : undefined
        }
      />

      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Today&apos;s OPD Queue ({today})</h3>
          <div className="inline-flex rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] overflow-hidden text-xs">
            {(
              [
                ['all', 'All'],
                ['pending', 'Waiting / In-Queue'],
                ['completed', 'Completed'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setQueueFilter(k)}
                className={`px-3 py-1.5 font-medium cursor-pointer ${
                  queueFilter === k
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                <th className="py-2.5 px-5 font-medium">Token</th>
                <th className="py-2.5 px-4 font-medium">Patient</th>
                <th className="py-2.5 px-4 font-medium">Doctor</th>
                <th className="py-2.5 px-4 font-medium">Today&apos;s Activity</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-5 font-medium text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody>
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No OPD patients matching filter for today.
                  </td>
                </tr>
              ) : (
                queue.map((a) => {
                  const pat = patients.find((p) => p.id === a.patientId);
                  const hasConsultToday = consultations.some((c) => c.patientId === a.patientId && c.date === today);
                  const rxCountToday = prescriptions.filter((r) => r.patientId === a.patientId && r.date === today).length;
                  const labCountToday = labOrders.filter(
                    (l) => l.patientId === a.patientId && l.orderedDate === today && l.reportStatus !== 'Cancelled'
                  ).length;

                  return (
                    <tr key={a.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                      <td className="py-3 px-5 font-mono text-sm font-semibold text-[#0F766E] dark:text-[#2DD4BF] tabular-nums">
                        #{a.tokenNo}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9] flex flex-wrap items-center gap-1.5">
                          <span>{a.patientName}</span>
                          {pat?.allergies && pat.allergies.toLowerCase() !== 'none' && pat.allergies.toLowerCase() !== 'nil' && (
                            <span className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-[#DC2626]/20 text-[10px] font-medium text-[#DC2626] dark:text-[#F87171]">
                              Allergy: {pat.allergies}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                          {a.timeSlot} · {a.notes || a.visitType}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{a.doctorName}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {hasConsultToday && (
                            <span className="px-2 py-0.5 rounded-full bg-[#F0FDFA] dark:bg-[#0F766E]/20 text-[#0F766E] dark:text-[#2DD4BF] font-medium">
                              Consulted
                            </span>
                          )}
                          {rxCountToday > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#EEF2FF] dark:bg-[#4F46E5]/20 text-[#4338CA] dark:text-[#A5B4FC] font-medium">
                              Rx ({rxCountToday})
                            </span>
                          )}
                          {labCountToday > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FFFBEB] dark:bg-[#D97706]/20 text-[#B45309] dark:text-[#FBBF24] font-medium">
                              Lab ({labCountToday})
                            </span>
                          )}
                          {!hasConsultToday && rxCountToday === 0 && labCountToday === 0 && (
                            <span className="text-[#94A3B8]">Awaiting consult</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4"><StatusText status={a.status} /></td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {canCreate && (
                            <button
                              onClick={() => startConsult(a)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5F58] text-white text-xs font-medium cursor-pointer"
                            >
                              <ClipboardPlus className="w-3.5 h-3.5" /> Consult / Rx / Lab
                            </button>
                          )}
                          {pat && (
                            <>
                              <button onClick={() => onWriteRx(pat)} className={btnGhostCls} title="Open standalone Prescriptions">
                                <FilePlus2 className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => onOrderLab(pat)} className={btnGhostCls} title="Open standalone Lab">
                                <FlaskConical className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => onOpenPatient(pat.id)} className={btnGhostCls} title="View Patient File">
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            </>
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

      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B]">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Recent Consultations ({consultations.length})</h3>
        </div>
        <div className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
          {consultations.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">No consultation notes recorded yet.</p>
          ) : (
            consultations.slice(0, 12).map((c) => {
              const linkedRx = prescriptions.find(
                (r) => (r.consultationId && r.consultationId === c.id) || (r.patientId === c.patientId && r.date === c.date)
              );
              const linkedLabs = labOrders.filter(
                (l) => l.patientId === c.patientId && l.orderedDate === c.date && l.reportStatus !== 'Cancelled'
              );
              return (
                <div key={c.id} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => onOpenPatient(c.patientId)}
                        className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer"
                      >
                        {c.patientName}
                      </button>
                      <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">· {c.doctorName}</span>
                      {linkedRx && (
                        <span className="px-2 py-0.5 rounded-full bg-[#EEF2FF] dark:bg-[#4F46E5]/20 text-[10px] font-medium text-[#4338CA] dark:text-[#A5B4FC]">
                          {linkedRx.rxNumber} ({linkedRx.medicines.length} meds)
                        </span>
                      )}
                      {linkedLabs.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#FFFBEB] dark:bg-[#D97706]/20 text-[10px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                          {linkedLabs.length} Lab order(s)
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">{c.date}</span>
                  </div>
                  {c.vitals && (
                    <p className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8] mb-2 tabular-nums">
                      BP {c.vitals.bp || '-'} · Pulse {c.vitals.pulse || '-'} · Temp {c.vitals.temp || '-'} · SpO2 {c.vitals.spo2 || '-'} · Wt {c.vitals.weight || '-'}
                    </p>
                  )}
                  <p className="text-xs text-[#334155] dark:text-[#CBD5E1]">
                    <strong>Symptoms:</strong> {c.symptoms} &nbsp;·&nbsp; <strong>Diagnosis:</strong> {c.diagnosis}
                  </p>
                  {c.treatmentPlan && (
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                      <strong>Plan:</strong> {c.treatmentPlan}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Unified One-Screen OPD Consultation + Rx + Lab Order Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title="One-Screen OPD Consultation, Rx & Lab Orders"
        subtitle="Record clinical notes, write e-prescription, and order lab tests in a single step"
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <Field label="Patient (Search by Name, Phone, or ID)" required>
              <PatientSearchPicker patients={patients} value={patientId} onChange={setPatientId} />
            </Field>
            <Field label="Consulting Doctor" required>
              <select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className={inputCls}>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </Field>
          </div>

          {selectedPatient && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] text-xs">
              <div className="flex flex-wrap items-center gap-3 text-[#475569] dark:text-[#CBD5E1]">
                <span className="font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF]">{selectedPatient.patientCode}</span>
                <span>{selectedPatient.age}y · {selectedPatient.gender}</span>
                {selectedPatient.bloodGroup && <span>Blood: <strong>{selectedPatient.bloodGroup}</strong></span>}
                {selectedPatient.phone && <span className="font-mono">{selectedPatient.phone}</span>}
              </div>
              {selectedPatient.allergies && (
                <div className="text-[#DC2626] dark:text-[#F87171] font-medium">
                  Known Allergies: {selectedPatient.allergies}
                </div>
              )}
            </div>
          )}

          {/* Vitals & Clinical Section */}
          <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] p-4 space-y-3 bg-white dark:bg-[#111827]">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#0F766E] dark:text-[#2DD4BF]">
              1. Vitals &amp; Clinical Notes
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <Field label="BP"><input value={bp} onChange={(e) => setBp((prev) => formatBpInput(e.target.value, prev))} inputMode="numeric" maxLength={7} placeholder="120/80" className={`${inputCls} font-mono tabular-nums`} /></Field>
              <Field label="Pulse"><input value={pulse} onChange={(e) => setPulse(e.target.value)} placeholder="72" className={inputCls} /></Field>
              <Field label="Temp °F"><input value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="98.6" className={inputCls} /></Field>
              <Field label="SpO2"><input value={spo2} onChange={(e) => setSpo2(e.target.value)} placeholder="98%" className={inputCls} /></Field>
              <Field label="Weight"><input value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="70 kg" className={inputCls} /></Field>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Chief Complaints / Symptoms" required>
                <textarea rows={2} required value={symptoms} onChange={(e) => setSymptoms(e.target.value)} placeholder="Fever, cough, follow-up sugar check..." className={inputCls} />
              </Field>
              <Field label="Clinical Notes">
                <textarea rows={2} value={clinicalNotes} onChange={(e) => setClinicalNotes(e.target.value)} placeholder="Examination findings..." className={inputCls} />
              </Field>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Provisional / Final Diagnosis" required>
                <input required value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} placeholder="e.g., Type 2 DM / Viral URI" className={inputCls} />
              </Field>
              <Field label="Treatment Plan">
                <input value={treatmentPlan} onChange={(e) => setTreatmentPlan(e.target.value)} placeholder="Continue meds, diet & review" className={inputCls} />
              </Field>
              <Field label="Follow-up Date">
                <input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className={inputCls} />
              </Field>
            </div>
          </div>

          {/* Inline E-Prescription Builder */}
          {onSavePrescription && (
            <div className="rounded-xl border border-[#CBD5E1] dark:border-[#334155] overflow-hidden bg-white dark:bg-[#111827]">
              <div className="px-4 py-2.5 bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowRxSection((v) => !v)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                  2. Inline E-Prescription (Rx)
                  {validRxCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F0FDFA] dark:bg-[#0F766E]/20 text-[#0F766E] dark:text-[#2DD4BF] text-[11px] font-mono">
                      {validRxCount} medicine(s)
                    </span>
                  )}
                  {showRxSection ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  {OPD_TEMPLATES.map((t, idx) => (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => applyTemplate(idx)}
                      className="px-2 py-1 text-[11px] rounded-md border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:border-[#0F766E] cursor-pointer"
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              </div>

              {showRxSection && (
                <div className="p-4 space-y-3">
                  {allergyWarnings.length > 0 && (
                    <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/40 text-xs text-[#DC2626] dark:text-[#F87171]">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong>Allergy Conflict:</strong> {allergyWarnings.join(' · ')}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <div className="hidden sm:grid sm:grid-cols-[minmax(0,3fr)_minmax(0,1.15fr)_minmax(0,1.05fr)_minmax(0,1.15fr)_minmax(0,0.75fr)_minmax(0,1.9fr)_28px] gap-2 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] px-0.5">
                      <span>Medicine (Brand + Combination)</span>
                      <span>Dosage</span>
                      <span>Frequency</span>
                      <span>Duration</span>
                      <span>Qty</span>
                      <span>Instructions</span>
                      <span />
                    </div>
                    {rxItems.map((it, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 sm:grid-cols-[minmax(0,3fr)_minmax(0,1.15fr)_minmax(0,1.05fr)_minmax(0,1.15fr)_minmax(0,0.75fr)_minmax(0,1.9fr)_28px] gap-2 items-start p-2 sm:p-0 rounded-lg sm:rounded-none border border-[#E2E8F0] dark:border-[#1E293B] sm:border-0"
                      >
                        <div className="col-span-12 sm:col-span-1">
                          <RxMedicineInput
                            medicines={medicines}
                            value={it.brandName || it.name}
                            combination={it.composition || it.genericName || ''}
                            placeholder="Medicine brand or combination (blank to skip)"
                            onChange={(patch) => {
                              setRxItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        name: patch.name,
                                        brandName: patch.brandName,
                                        genericName: patch.genericName,
                                        composition: patch.composition,
                                      }
                                    : row
                                )
                              );
                            }}
                          />
                        </div>
                        <input
                          placeholder="Dosage"
                          value={it.dosage}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRxItems((prev) => prev.map((row, i) => (i === idx ? { ...row, dosage: val } : row)));
                          }}
                          className={`${inputCls} col-span-6 sm:col-span-1`}
                        />
                        <select
                          value={it.frequency}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRxItems((prev) => prev.map((row, i) => (i === idx ? { ...row, frequency: val } : row)));
                          }}
                          className={`${inputCls} col-span-6 sm:col-span-1`}
                        >
                          {['OD', 'BD', 'TDS', 'QID', 'SOS', 'HS'].map((f) => (
                            <option key={f} value={f}>{f}</option>
                          ))}
                        </select>
                        <input
                          placeholder="Duration"
                          value={it.duration}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRxItems((prev) => prev.map((row, i) => (i === idx ? { ...row, duration: val } : row)));
                          }}
                          className={`${inputCls} col-span-6 sm:col-span-1`}
                        />
                        <input
                          type="number"
                          min={1}
                          placeholder="Qty"
                          value={it.quantity}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setRxItems((prev) => prev.map((row, i) => (i === idx ? { ...row, quantity: val } : row)));
                          }}
                          className={`${inputCls} col-span-6 sm:col-span-1 font-mono tabular-nums`}
                        />
                        <div className="col-span-10 sm:col-span-1 space-y-1">
                          <select
                            value={it.foodTiming || 'After food'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRxItems((prev) => prev.map((row, i) => (i === idx ? { ...row, foodTiming: val } : row)));
                            }}
                            className={inputCls}
                          >
                            <option value="After food">After food</option>
                            <option value="Before food">Before food</option>
                            <option value="Before breakfast">Before breakfast</option>
                            <option value="With food">With food</option>
                            <option value="At bedtime">At bedtime</option>
                            <option value="As directed">As directed</option>
                          </select>
                          <input
                            placeholder="Extra note (optional)"
                            value={it.instructions || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRxItems((prev) => prev.map((row, i) => (i === idx ? { ...row, instructions: val } : row)));
                            }}
                            className={`${inputCls} py-1 text-[11px]`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setRxItems((prev) =>
                              prev.length > 1 ? prev.filter((_, i) => i !== idx) : [BLANK_RX_ITEM()]
                            )
                          }
                          className="col-span-2 sm:col-span-1 h-9 flex items-center justify-center text-[#94A3B8] hover:text-[#DC2626] cursor-pointer"
                          title="Remove medicine row"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => rxItems.length < 25 && setRxItems((prev) => [...prev, BLANK_RX_ITEM()])}
                      className={btnGhostCls}
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Medicine Row
                    </button>
                    <label className="inline-flex items-center gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printRxOnSave}
                        onChange={(e) => setPrintRxOnSave(e.target.checked)}
                        className="rounded border-[#CBD5E1]"
                      />
                      <Printer className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                      Print Rx on letterhead on save
                    </label>
                  </div>

                  <Field label="Rx Dietary / Special Instructions">
                    <input
                      value={rxInstructions}
                      onChange={(e) => setRxInstructions(e.target.value)}
                      placeholder="e.g., Drink 3L water daily, review with fasting blood sugar report"
                      className={inputCls}
                    />
                  </Field>
                </div>
              )}
            </div>
          )}

          {/* Inline Lab Test Orders Selector */}
          {onCreateLabOrders && labTests.length > 0 && (
            <div className="rounded-xl border border-[#CBD5E1] dark:border-[#334155] overflow-hidden bg-white dark:bg-[#111827]">
              <div className="px-4 py-2.5 bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowLabSection((v) => !v)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer"
                >
                  <FlaskConical className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
                  3. Inline Lab Test Orders
                  {selectedLabTests.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FFFBEB] dark:bg-[#D97706]/20 text-[#B45309] dark:text-[#FBBF24] text-[11px] font-mono">
                      {selectedLabTests.length} selected · {formatCurrency(selectedLabTotal)}
                    </span>
                  )}
                  {showLabSection ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {selectedLabTests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTestIds([])}
                    className="text-[11px] text-[#DC2626] dark:text-[#F87171] hover:underline cursor-pointer"
                  >
                    Clear selected ({selectedLabTests.length})
                  </button>
                )}
              </div>

              {showLabSection && (
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        value={labSearch}
                        onChange={(e) => setLabSearch(e.target.value)}
                        placeholder="Search lab tests (CBC, HbA1c, Lipid, LFT, Thyroid)..."
                        className={`${inputCls} pl-8`}
                      />
                    </div>
                    <select
                      value={labPriority}
                      onChange={(e) => setLabPriority(e.target.value as 'Routine' | 'Urgent' | 'STAT')}
                      className={`${inputCls} w-auto`}
                    >
                      <option value="Routine">Routine</option>
                      <option value="Urgent">Urgent</option>
                      <option value="STAT">STAT</option>
                    </select>
                    <select
                      value={labPaymentStatus}
                      onChange={(e) => setLabPaymentStatus(e.target.value as 'Pending' | 'Paid')}
                      className={`${inputCls} w-auto`}
                    >
                      <option value="Pending">Pay at Lab (Pending)</option>
                      <option value="Paid">Paid Cash</option>
                    </select>
                  </div>

                  <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {activeCatalogTests.map((t) => {
                      const active = selectedTestIds.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => toggleLabTest(t.id)}
                          className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            active
                              ? 'border-[#0F766E] bg-[#F0FDFA] dark:bg-[#0F766E]/20 text-[#0F172A] dark:text-[#F1F5F9]'
                              : 'border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-[#334155] dark:text-[#CBD5E1] hover:border-[#94A3B8]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{t.name}</div>
                            <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate">{t.category}</div>
                          </div>
                          <span className="font-mono font-semibold text-[#0F766E] dark:text-[#2DD4BF] shrink-0">
                            {formatCurrency(t.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <div>
              {activeAppointmentId && onUpdateAppointment ? (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={markAptCompleted}
                    onChange={(e) => setMarkAptCompleted(e.target.checked)}
                    className="rounded border-[#CBD5E1]"
                  />
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#047857] dark:text-[#34D399]" />
                  Mark Appointment as Completed
                </label>
              ) : (
                <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Consultation{validRxCount > 0 ? ' + Rx' : ''}{selectedLabTests.length > 0 ? ` + ${selectedLabTests.length} Lab Order(s)` : ''} will be saved together.
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" disabled={saving} onClick={() => setModalOpen(false)} className={btnSecondaryCls}>
                Cancel
              </button>
              <button type="submit" disabled={saving || !patientId} className={btnPrimaryCls}>
                {saveButtonLabel}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
