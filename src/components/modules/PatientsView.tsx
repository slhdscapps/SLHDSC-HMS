import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { QRCodeSVG } from 'qrcode.react';
import {
  UserPlus,
  Search,
  QrCode,
  Merge,
  Eye,
  Users,
  Edit3,
  Trash2,
  Download,
  Upload,
  FileSpreadsheet,
  AlertTriangle,
  ChevronDown,
} from 'lucide-react';
import { Appointment, Patient, Prescription } from '../../lib/types';
import { todayStr, calcAgeFromDob, calcDobFromAge } from '../../lib/firebase';
import {
  Modal,
  Field,
  StatusText,
  SectionHeader,
  EmptyState,
  ConfirmDialog,
  inputCls,
  btnPrimaryCls,
  btnSecondaryCls,
  btnGhostCls,
} from '../ui/Primitives';
import { PatientSearchPicker } from '../ui/PatientSearchPicker';

interface Props {
  patients: Patient[];
  appointments: Appointment[];
  prescriptions: Prescription[];
  onSave: (patient: Partial<Patient>, existingId?: string) => Promise<void>;
  onMerge: (sourceId: string, targetId: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onOpenPatient: (id: string) => void;
  onImportPatients?: (rows: Record<string, unknown>[]) => Promise<void>;
  onNotify?: (message: string) => void;
  onError?: (message: string) => void;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport?: boolean;
  canImport?: boolean;
}

const BLANK: Partial<Patient> = {
  fullName: '',
  gender: 'Male',
  dob: '',
  age: undefined,
  phone: '',
  whatsapp: '',
  address: '',
  guardianName: '',
  bloodGroup: '',
  category: 'General',
};

export function PatientsView({
  patients,
  appointments,
  prescriptions,
  onSave,
  onMerge,
  onDelete,
  onOpenPatient,
  onImportPatients,
  onNotify,
  onError,
  canCreate,
  canEdit,
  canDelete,
  canExport = true,
  canImport = canCreate,
}: Props) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [form, setForm] = useState<Partial<Patient>>(BLANK);
  const [saving, setSaving] = useState(false);
  const [qrPatient, setQrPatient] = useState<Patient | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSource, setMergeSource] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<Patient | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importDuplicates, setImportDuplicates] = useState(0);
  const [importInvalid, setImportInvalid] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);

  const activePatients = useMemo(() => patients.filter((p) => p.status !== 'Merged'), [patients]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activePatients;
    const aptPatientIds = new Set(
      appointments.filter((a) => a.appointmentNo.toLowerCase().includes(q)).map((a) => a.patientId)
    );
    const rxPatientIds = new Set(
      prescriptions.filter((r) => r.rxNumber.toLowerCase().includes(q)).map((r) => r.patientId)
    );
    return activePatients.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        p.patientCode.toLowerCase().includes(q) ||
        p.uhid.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        (p.address || '').toLowerCase().includes(q) ||
        (p.guardianName || '').toLowerCase().includes(q) ||
        aptPatientIds.has(p.id) ||
        rxPatientIds.has(p.id)
    );
  }, [activePatients, appointments, prescriptions, search]);

  const duplicateWarning = useMemo(() => {
    if (!form.phone && !form.fullName) return null;
    return activePatients.find(
      (p) =>
        p.id !== editing?.id &&
        ((form.phone && form.phone.length >= 6 && p.phone.replace(/\D/g, '') === form.phone.replace(/\D/g, '')) ||
          (form.fullName && form.fullName.trim().length > 4 && p.fullName.toLowerCase() === form.fullName.trim().toLowerCase()))
    );
  }, [activePatients, form.phone, form.fullName, editing]);

  const openNew = () => {
    setEditing(null);
    setForm({ ...BLANK, registrationDate: todayStr() });
    setModalOpen(true);
  };

  const openFamilyMember = (p: Patient) => {
    setEditing(null);
    setForm({
      ...BLANK,
      registrationDate: todayStr(),
      phone: p.phone || '',
      whatsapp: p.phone || p.whatsapp || '',
      address: p.address || '',
      guardianName: p.fullName || '',
    });
    setModalOpen(true);
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    const derivedAge = p.age !== undefined ? p.age : calcAgeFromDob(p.dob);
    const derivedDob = p.dob || (derivedAge !== undefined ? calcDobFromAge(derivedAge) : '');
    setForm({
      ...p,
      dob: derivedDob,
      age: derivedAge,
      whatsapp: p.phone || p.whatsapp || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName?.trim() || !form.phone?.trim()) return;
    setSaving(true);
    try {
      const cleanPhone = form.phone.trim();
      const cleanDob = (form.dob || '').trim() || (form.age !== undefined ? calcDobFromAge(form.age) : '');
      const cleanAge =
        form.age !== undefined && Number.isFinite(form.age)
          ? Math.max(0, Math.min(130, Math.round(form.age)))
          : calcAgeFromDob(cleanDob);
      await onSave(
        {
          ...form,
          fullName: form.fullName.trim().toUpperCase(),
          phone: cleanPhone,
          whatsapp: cleanPhone,
          ...(cleanDob ? { dob: cleanDob } : { dob: '' }),
          ...(cleanAge !== undefined ? { age: cleanAge } : {}),
        },
        editing?.id
      );
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const exportPatients = (list: Patient[], format: 'xlsx' | 'csv', scopeLabel: 'filtered' | 'all') => {
    if (list.length === 0) {
      onError?.('No patient records to export.');
      setExportMenuOpen(false);
      return;
    }
    const headers = [
      'Patient ID',
      'UHID',
      'Full Name',
      'Gender',
      'DOB',
      'Age',
      'Mobile / WhatsApp',
      'Address',
      'Case Of',
      'Blood Group',
      'Registration Date',
      'Status',
    ];
    const rows = list.map((p) => {
      const derivedAge = p.age ?? calcAgeFromDob(p.dob);
      const derivedDob = p.dob || (derivedAge !== undefined ? calcDobFromAge(derivedAge) : '');
      return {
        'Patient ID': p.patientCode,
        'UHID': p.uhid,
        'Full Name': p.fullName,
        'Gender': p.gender,
        'DOB': derivedDob,
        'Age': derivedAge ?? '',
        'Mobile / WhatsApp': p.phone || p.whatsapp || '',
        'Address': p.address || '',
        'Case Of': p.guardianName || '',
        'Blood Group': p.bloodGroup || '',
        'Registration Date': p.registrationDate || '',
        'Status': p.status,
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Patients');
    const suffix = scopeLabel === 'filtered' ? '_Filtered' : '';
    XLSX.writeFile(wb, `ShriLakshmi_Patients${suffix}_${todayStr()}.${format}`);
    setExportMenuOpen(false);
    onNotify?.(`Exported ${list.length} patient record(s) as ${format.toUpperCase()}.`);
  };

  const downloadPatientTemplate = () => {
    const headers = [
      'Full Name',
      'Gender',
      'DOB',
      'Age',
      'Mobile / WhatsApp',
      'Address',
      'Case Of',
      'Blood Group',
    ];
    const sample = [
      {
        'Full Name': 'RAMESH KUMAR',
        'Gender': 'Male',
        'DOB': '1984-05-14',
        'Age': 42,
        'Mobile / WhatsApp': '+91 98000 11223',
        'Address': '14 Temple Road, Bengaluru',
        'Case Of': 'Suresh Kumar',
        'Blood Group': 'O+',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample, { header: headers });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PatientsTemplate');
    XLSX.writeFile(wb, 'ShriLakshmi_Template_Patients.xlsx');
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
        setImportInvalid(0);
        setImportError('No rows found in the selected file.');
        return;
      }

      const existingNamePhones = new Set(
        patients.map((p) => `${p.fullName.trim().toLowerCase()}|${p.phone.replace(/\D/g, '')}`)
      );
      const existingCodes = new Set(
        patients.map((p) => (p.patientCode || '').trim().toUpperCase()).filter(Boolean)
      );
      const existingUhids = new Set(
        patients.map((p) => (p.uhid || '').trim().toUpperCase()).filter(Boolean)
      );

      let dupes = 0;
      let invalid = 0;
      rows.forEach((r) => {
        const name = String(r.fullName ?? r['Full Name'] ?? r['Patient Name'] ?? r.name ?? r.Name ?? '').trim();
        const phone = String(
          r['Mobile / WhatsApp'] ??
            r['mobile / whatsapp'] ??
            r['Mobile / WhatsApp Number'] ??
            r.phone ??
            r.Phone ??
            r.Mobile ??
            r['Mobile Number'] ??
            r['Phone Number'] ??
            r.mobile ??
            ''
        ).trim();
        if (!name || !phone) {
          invalid++;
          return;
        }
        const phoneDigits = phone.replace(/\D/g, '');
        const code = String(r.patientCode ?? r['Patient ID'] ?? r['Patient Code'] ?? r.Code ?? '').trim().toUpperCase();
        const uhid = String(r.uhid ?? r.UHID ?? r.Uhid ?? '').trim().toUpperCase();
        const key = `${name.toLowerCase()}|${phoneDigits}`;
        if (
          existingNamePhones.has(key) ||
          (code && existingCodes.has(code)) ||
          (uhid && existingUhids.has(uhid))
        ) {
          dupes++;
          return;
        }
        existingNamePhones.add(key);
        if (code) existingCodes.add(code);
        if (uhid) existingUhids.add(uhid);
      });

      setImportRows(rows);
      setImportDuplicates(dupes);
      setImportInvalid(invalid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to parse spreadsheet file.';
      setImportRows([]);
      setImportDuplicates(0);
      setImportInvalid(0);
      setImportError(msg);
      onError?.(msg);
    }
  };

  const handleConfirmImport = async () => {
    if (!onImportPatients || importRows.length === 0) return;
    setImporting(true);
    setImportError(null);
    try {
      await onImportPatients(importRows);
      setImportRows([]);
      setImportFileName('');
      setImportDuplicates(0);
      setImportInvalid(0);
      setImportOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Patient import failed.';
      setImportError(msg);
      onError?.(msg);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Patient Management"
        subtitle={`${activePatients.length} active registered patients · Search by ID, UHID, name, mobile, appointment, or Rx number`}
        actions={
          <>
            {canExport && activePatients.length > 0 && (
              <div className="relative" ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  className={btnSecondaryCls}
                >
                  <Download className="w-4 h-4" />
                  Export
                  <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                </button>
                {exportMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-60 rounded-xl bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] shadow-lg py-1.5 z-30">
                    {search.trim() && filtered.length > 0 && filtered.length !== activePatients.length ? (
                      <>
                        <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                          Filtered ({filtered.length})
                        </div>
                        <button
                          type="button"
                          onClick={() => exportPatients(filtered, 'xlsx', 'filtered')}
                          className="w-full px-3 py-2 text-left text-xs text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] flex items-center gap-2 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                          Export Filtered (.xlsx)
                        </button>
                        <button
                          type="button"
                          onClick={() => exportPatients(filtered, 'csv', 'filtered')}
                          className="w-full px-3 py-2 text-left text-xs text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] flex items-center gap-2 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8]" />
                          Export Filtered (.csv)
                        </button>
                        <div className="my-1 border-t border-[#E2E8F0] dark:border-[#1E293B]" />
                        <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                          All Active ({activePatients.length})
                        </div>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => exportPatients(activePatients, 'xlsx', 'all')}
                      className="w-full px-3 py-2 text-left text-xs text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] flex items-center gap-2 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                      Export Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={() => exportPatients(activePatients, 'csv', 'all')}
                      className="w-full px-3 py-2 text-left text-xs text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8]" />
                      Export CSV (.csv)
                    </button>
                  </div>
                )}
              </div>
            )}
            {canImport && onImportPatients && (
              <button
                type="button"
                onClick={() => {
                  setImportRows([]);
                  setImportFileName('');
                  setImportDuplicates(0);
                  setImportInvalid(0);
                  setImportError(null);
                  setImportOpen(true);
                }}
                className={btnSecondaryCls}
              >
                <Upload className="w-4 h-4" />
                Import
              </button>
            )}
            {canEdit && activePatients.length >= 2 && (
              <button onClick={() => setMergeOpen(true)} className={btnSecondaryCls}>
                <Merge className="w-4 h-4" />
                Merge Duplicates
              </button>
            )}
            {canCreate && (
              <button onClick={openNew} className={btnPrimaryCls}>
                <UserPlus className="w-4 h-4" />
                Register Patient
              </button>
            )}
          </>
        }
      />

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search Patient ID, UHID, name, mobile, address, APT, RX..."
          className={`${inputCls} pl-9`}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="No patients found"
          description="Register a new patient or adjust your search filter to locate existing records."
          action={
            canCreate ? (
              <button onClick={openNew} className={btnPrimaryCls}>
                <UserPlus className="w-4 h-4" /> Register First Patient
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2.5 px-5 font-medium">Patient</th>
                  <th className="py-2.5 px-4 font-medium">Patient ID / UHID</th>
                  <th className="py-2.5 px-4 font-medium">Mobile / WhatsApp</th>
                  <th className="py-2.5 px-4 font-medium">Address</th>
                  <th className="py-2.5 px-4 font-medium">Case Of</th>
                  <th className="py-2.5 px-4 font-medium">Blood Group</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors">
                    <td className="py-3 px-5">
                      <button
                        onClick={() => onOpenPatient(p.id)}
                        className="text-left font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] cursor-pointer"
                      >
                        {p.fullName}
                      </button>
                      <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {p.age ?? '-'}y · {p.gender}{p.dob ? ` · ${p.dob}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums">
                      <div>{p.patientCode}</div>
                      <div className="text-[#94A3B8]">{p.uhid}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      <div className="tabular-nums">{p.phone}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1] max-w-[220px]">
                      {p.address ? (
                        <div className="line-clamp-2" title={p.address}>{p.address}</div>
                      ) : (
                        <span className="text-[#94A3B8]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {p.guardianName || <span className="text-[#94A3B8]">—</span>}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {p.bloodGroup || <span className="text-[#94A3B8]">—</span>}
                    </td>
                    <td className="py-3 px-4"><StatusText status={p.status} /></td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button onClick={() => onOpenPatient(p.id)} className={btnGhostCls} title="Open Patient Dashboard">
                          <Eye className="w-3.5 h-3.5" /> Profile
                        </button>
                        {canCreate && (
                          <button
                            onClick={() => openFamilyMember(p)}
                            className={btnGhostCls}
                            title={`Add family member with same mobile (${p.phone})`}
                          >
                            <UserPlus className="w-3.5 h-3.5 text-[#4338CA] dark:text-[#A5B4FC]" /> Family
                          </button>
                        )}
                        <button onClick={() => setQrPatient(p)} className={btnGhostCls} title="View QR Code">
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <button onClick={() => openEdit(p)} className={btnGhostCls} title="Edit Patient">
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button onClick={() => setConfirmDelete(p)} className="p-1.5 text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded-md cursor-pointer" title="Delete Patient">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Registration / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Patient · ${editing.patientCode}` : 'Register New Patient'}
        subtitle="Patient ID, UHID, and QR code are generated automatically."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {duplicateWarning && (
            <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-[#D97706]/15 border border-amber-200 dark:border-[#D97706]/50 text-xs text-amber-800 dark:text-[#FDE68A] flex flex-wrap items-center justify-between gap-2">
              <span>
                Same mobile as <strong>{duplicateWarning.fullName}</strong> ({duplicateWarning.patientCode} · {duplicateWarning.phone}). Allowed when adding a family member.
              </span>
              {!editing && (
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      phone: prev.phone || duplicateWarning.phone || '',
                      whatsapp: prev.phone || duplicateWarning.phone || duplicateWarning.whatsapp || '',
                      address: prev.address || duplicateWarning.address || '',
                      guardianName: prev.guardianName || duplicateWarning.fullName || '',
                    }))
                  }
                  className="px-2.5 py-1 rounded-md bg-amber-600 text-white text-[11px] font-medium hover:bg-amber-700 cursor-pointer shrink-0"
                >
                  Copy Family Address
                </button>
              )}
            </div>
          )}
          <div className="grid sm:grid-cols-3 gap-3.5">
            <Field label="Name (Capital Letters Only)" required className="sm:col-span-2">
              <input
                required
                value={form.fullName || ''}
                onChange={(e) => {
                  const el = e.currentTarget;
                  const pos = el.selectionStart;
                  const upper = el.value.toUpperCase();
                  setForm({ ...form, fullName: upper });
                  requestAnimationFrame(() => {
                    if (document.activeElement === el && pos !== null) {
                      el.setSelectionRange(pos, pos);
                    }
                  });
                }}
                placeholder="PATIENT FULL NAME"
                className={`${inputCls} uppercase`}
                autoFocus
              />
            </Field>
            <Field label="Gender" required>
              <select
                value={form.gender || 'Male'}
                onChange={(e) => setForm({ ...form, gender: e.target.value as Patient['gender'] })}
                className={inputCls}
              >
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </select>
            </Field>
            <Field label="Date of Birth">
              <input
                type="date"
                value={form.dob || ''}
                onChange={(e) => {
                  const nextDob = e.target.value;
                  const computedAge = calcAgeFromDob(nextDob);
                  setForm((prev) => ({
                    ...prev,
                    dob: nextDob,
                    age: nextDob ? computedAge : undefined,
                  }));
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Age (Years)">
              <input
                type="number"
                min={0}
                max={130}
                value={form.age ?? ''}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    setForm((prev) => ({ ...prev, age: undefined, dob: '' }));
                    return;
                  }
                  const n = Number(raw);
                  if (!Number.isFinite(n)) return;
                  const clamped = Math.max(0, Math.min(130, Math.round(n)));
                  setForm((prev) => ({
                    ...prev,
                    age: clamped,
                    dob: calcDobFromAge(clamped),
                  }));
                }}
                placeholder="Auto from DOB"
                className={inputCls}
              />
            </Field>
            <Field label="Blood Group">
              <select
                value={form.bloodGroup || ''}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                className={inputCls}
              >
                <option value="">Select</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => <option key={b}>{b}</option>)}
              </select>
            </Field>
            <Field label="Mobile / WhatsApp Number" required>
              <input
                required
                value={form.phone || ''}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    phone: e.target.value,
                    whatsapp: e.target.value,
                  }))
                }
                placeholder="Mobile & WhatsApp number"
                className={inputCls}
              />
            </Field>
            <Field label="Case Of (C/O)" className="sm:col-span-2">
              <input
                value={form.guardianName || ''}
                onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                placeholder="S/O, W/O, D/O, or Guardian / Reference"
                className={inputCls}
              />
            </Field>
            <Field label="Address" className="sm:col-span-3">
              <input
                value={form.address || ''}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="House no., street, area / village"
                className={inputCls}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving...' : editing ? 'Update Patient' : 'Register Patient'}</button>
          </div>
        </form>
      </Modal>

      {/* QR Code Modal */}
      <Modal open={Boolean(qrPatient)} onClose={() => setQrPatient(null)} title="Patient Identity QR Card" maxWidth="max-w-sm">
        {qrPatient && (
          <div className="flex flex-col items-center text-center py-2">
            <div className="p-4 border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl bg-white dark:bg-[#111827] mb-4">
              <QRCodeSVG value={`SLH:${qrPatient.patientCode}:${qrPatient.uhid}:${qrPatient.fullName}`} size={160} />
            </div>
            <h4 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{qrPatient.fullName}</h4>
            <p className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1] mt-1 tabular-nums">{qrPatient.patientCode} · {qrPatient.uhid}</p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">{qrPatient.phone} · Blood {qrPatient.bloodGroup || '-'}</p>
            <button onClick={() => window.print()} className={`${btnSecondaryCls} mt-5`}>Print Card</button>
          </div>
        )}
      </Modal>

      {/* Merge Duplicates Modal */}
      <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Merge Duplicate Patient Records" maxWidth="max-w-md">
        <div className="space-y-4">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
            Select the duplicate record to archive and the primary record to retain. History will be linked to the primary patient record.
          </p>
          <Field label="Duplicate Record (Will be Marked Merged)">
            <PatientSearchPicker
              patients={patients}
              value={mergeSource}
              onChange={setMergeSource}
              excludeIds={mergeTarget ? [mergeTarget] : []}
              placeholder="Search duplicate patient by name, phone, or ID..."
              disableAddPatient
            />
          </Field>
          <Field label="Primary Record (Keep Active)">
            <PatientSearchPicker
              patients={patients}
              value={mergeTarget}
              onChange={setMergeTarget}
              excludeIds={mergeSource ? [mergeSource] : []}
              placeholder="Search primary patient by name, phone, or ID..."
              disableAddPatient
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setMergeOpen(false)} className={btnSecondaryCls}>Cancel</button>
            <button
              disabled={!mergeSource || !mergeTarget || mergeSource === mergeTarget}
              onClick={async () => {
                await onMerge(mergeSource, mergeTarget);
                setMergeOpen(false);
                setMergeSource('');
                setMergeTarget('');
              }}
              className={btnPrimaryCls}
            >
              Merge Records
            </button>
          </div>
        </div>
      </Modal>

      {/* Import Patients Modal */}
      <Modal
        open={importOpen}
        onClose={() => !importing && setImportOpen(false)}
        title="Import Patients (Excel / CSV)"
        subtitle="Upload an .xlsx, .xls, or .csv sheet to bulk register patients."
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Requires <strong>Full Name</strong> and <strong>Mobile / WhatsApp</strong> columns. If DOB or Age is given, the other auto-updates; Mobile is saved as WhatsApp.
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button type="button" onClick={downloadPatientTemplate} className={btnSecondaryCls}>
                <Download className="w-4 h-4" /> Template
              </button>
              <label className={`${btnPrimaryCls} ${importing ? 'opacity-50 pointer-events-none' : ''}`}>
                <Upload className="w-4 h-4" /> Select File
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportFile} />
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
                  {importFileName} · {importRows.length} row(s) parsed · {Math.max(0, importRows.length - importDuplicates - importInvalid)} ready to import
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  {importDuplicates > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#B45309] dark:text-[#FBBF24]">
                      <AlertTriangle className="w-3.5 h-3.5" /> {importDuplicates} duplicate(s) skipped
                    </span>
                  )}
                  {importInvalid > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#B45309] dark:text-[#FBBF24]">
                      <AlertTriangle className="w-3.5 h-3.5" /> {importInvalid} missing name/mobile
                    </span>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg max-h-60">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                      {Object.keys(importRows[0]).slice(0, 8).map((k) => (
                        <th key={k} className="py-2 px-3 font-medium whitespace-nowrap">{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 6).map((r, i) => (
                      <tr key={i} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                        {Object.keys(importRows[0]).slice(0, 8).map((k) => {
                          const v = r[k];
                          const display = v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : String(v ?? '');
                          return (
                            <td key={k} className="py-2 px-3 text-[#334155] dark:text-[#CBD5E1] whitespace-nowrap">
                              {display}
                            </td>
                          );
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
              disabled={importing}
              onClick={() => setImportOpen(false)}
              className={btnSecondaryCls}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || importRows.length - importDuplicates - importInvalid <= 0}
              onClick={handleConfirmImport}
              className={btnPrimaryCls}
            >
              <Upload className="w-3.5 h-3.5" />
              {importing
                ? 'Importing...'
                : `Confirm Import (${Math.max(0, importRows.length - importDuplicates - importInvalid)})`}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete Patient Record"
        message={`Permanently delete ${confirmDelete?.fullName} (${confirmDelete?.patientCode})? This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) await onDelete(confirmDelete.id);
          setConfirmDelete(null);
        }}
      />
    </div>
  );
}
