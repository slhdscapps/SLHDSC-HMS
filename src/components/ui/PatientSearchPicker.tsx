import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Phone, Search, User, UserPlus, UserRound, X } from 'lucide-react';
import { Patient } from '../../lib/types';
import { calcAgeFromDob, calcDobFromAge } from '../../lib/firebase';
import { btnPrimaryCls, btnSecondaryCls, Field, inputCls } from './Primitives';

export interface QuickAddPatientContextValue {
  onCreatePatient: (data: Partial<Patient>) => Promise<string>;
}

export const QuickAddPatientContext = createContext<QuickAddPatientContextValue | null>(null);

interface PatientSearchPickerProps {
  patients: Patient[];
  value: string;
  onChange: (patientId: string) => void;
  /** 'panel' renders inline scrollable list (great for modals). 'compact' renders a dropdown popover (great for POS/toolbars). */
  variant?: 'panel' | 'compact';
  allowWalkIn?: boolean;
  walkInLabel?: string;
  excludeIds?: string[];
  placeholder?: string;
  autoFocus?: boolean;
  maxResults?: number;
  disabled?: boolean;
  onQuickCreatePatient?: (data: Partial<Patient>) => Promise<string>;
  disableAddPatient?: boolean;
}

export function matchPatientQuery(p: Patient, rawQuery: string): boolean {
  const raw = rawQuery.trim().toLowerCase();
  if (!raw) return true;
  if (p.fullName.toLowerCase().includes(raw)) return true;
  if (p.patientCode?.toLowerCase().includes(raw)) return true;
  if (p.uhid?.toLowerCase().includes(raw)) return true;
  if (p.email?.toLowerCase().includes(raw)) return true;
  const phones = [p.phone, p.altPhone, p.whatsapp].filter(Boolean) as string[];
  if (phones.some((ph) => ph.toLowerCase().includes(raw))) return true;
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 2 && phones.some((ph) => ph.replace(/\D/g, '').includes(digits))) return true;
  return false;
}

export function PatientSearchPicker({
  patients,
  value,
  onChange,
  variant = 'panel',
  allowWalkIn = false,
  walkInLabel = 'Walk-in Customer',
  excludeIds = [],
  placeholder = 'Type patient name, phone number, Patient ID, or UHID...',
  autoFocus = false,
  maxResults = 30,
  disabled = false,
  onQuickCreatePatient,
  disableAddPatient = false,
}: PatientSearchPickerProps) {
  const ctx = useContext(QuickAddPatientContext);
  const quickCreatePatient = !disableAddPatient ? (onQuickCreatePatient || ctx?.onCreatePatient) : undefined;

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Quick Add Patient modal state
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [familyRefName, setFamilyRefName] = useState<string | null>(null);
  const [quickForm, setQuickForm] = useState({
    fullName: '',
    gender: 'Male' as Patient['gender'],
    dob: '',
    age: '',
    phone: '',
    bloodGroup: '',
    guardianName: '',
    address: '',
  });

  const activePatients = useMemo(() => {
    const excludeSet = new Set(excludeIds);
    return patients.filter((p) => p.status !== 'Merged' && !excludeSet.has(p.id));
  }, [patients, excludeIds]);

  const selectedPatient = useMemo(
    () => (value ? patients.find((p) => p.id === value) : undefined),
    [patients, value]
  );

  const matchedPatients = useMemo(() => {
    if (!query.trim()) return activePatients.slice(0, Math.min(20, maxResults));
    return activePatients.filter((p) => matchPatientQuery(p, query)).slice(0, maxResults);
  }, [activePatients, query, maxResults]);

  const duplicateWarning = useMemo(() => {
    const cleanPhone = quickForm.phone.replace(/\D/g, '');
    const cleanName = quickForm.fullName.trim().toLowerCase();
    if (!cleanPhone && cleanName.length < 4) return null;
    return activePatients.find(
      (p) =>
        (cleanPhone.length >= 6 && (p.phone || '').replace(/\D/g, '') === cleanPhone) ||
        (cleanName.length >= 4 && p.fullName.trim().toLowerCase() === cleanName)
    ) || null;
  }, [activePatients, quickForm.phone, quickForm.fullName]);

  useEffect(() => {
    if (variant !== 'compact' || !open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [variant, open]);

  const handleSelect = (patientId: string) => {
    onChange(patientId);
    setQuery('');
    setOpen(false);
  };

  const openQuickModal = () => {
    const trimmed = query.trim();
    const digitsOnly = trimmed.replace(/\D/g, '');
    const looksLikePhone = digitsOnly.length >= 5 && digitsOnly.length >= trimmed.replace(/[\s+\-()]/g, '').length;
    setFamilyRefName(null);
    setQuickForm({
      fullName: looksLikePhone ? '' : trimmed.toUpperCase(),
      gender: 'Male',
      dob: '',
      age: '',
      phone: looksLikePhone ? trimmed : '',
      bloodGroup: '',
      guardianName: '',
      address: '',
    });
    setQuickError(null);
    setOpen(false);
    setQuickOpen(true);
  };

  const openQuickFamilyModal = (source: Patient) => {
    setFamilyRefName(source.fullName);
    setQuickForm({
      fullName: '',
      gender: 'Male',
      dob: '',
      age: '',
      phone: source.phone || '',
      bloodGroup: '',
      guardianName: source.fullName || '',
      address: source.address || '',
    });
    setQuickError(null);
    setOpen(false);
    setQuickOpen(true);
  };

  const handleQuickSave = async () => {
    if (!quickCreatePatient || quickSaving) return;
    const fullName = quickForm.fullName.trim().toUpperCase();
    const phone = quickForm.phone.trim();
    if (!fullName) {
      setQuickError('Please enter patient name.');
      return;
    }
    if (!phone) {
      setQuickError('Please enter mobile / WhatsApp number.');
      return;
    }
    setQuickError(null);
    setQuickSaving(true);
    try {
      const parsedAge = quickForm.age.trim() ? Number(quickForm.age) : NaN;
      const cleanDob = quickForm.dob.trim() || (Number.isFinite(parsedAge) ? calcDobFromAge(parsedAge) : '');
      const cleanAge = Number.isFinite(parsedAge)
        ? Math.max(0, Math.min(130, Math.round(parsedAge)))
        : calcAgeFromDob(cleanDob);
      const caseOf = quickForm.guardianName.trim() || familyRefName || '';
      const payload: Partial<Patient> = {
        fullName,
        phone,
        whatsapp: phone,
        gender: quickForm.gender || 'Male',
        category: 'General',
        ...(cleanDob ? { dob: cleanDob } : {}),
        ...(cleanAge !== undefined ? { age: cleanAge } : {}),
        ...(quickForm.bloodGroup.trim() ? { bloodGroup: quickForm.bloodGroup.trim() } : {}),
        ...(caseOf ? { guardianName: caseOf } : {}),
        ...(quickForm.address.trim() ? { address: quickForm.address.trim() } : {}),
      };
      const newId = await quickCreatePatient(payload);
      setQuickOpen(false);
      setFamilyRefName(null);
      if (newId) {
        handleSelect(newId);
      }
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Unable to register patient.');
    } finally {
      setQuickSaving(false);
    }
  };

  const quickModalPortal =
    quickOpen && quickCreatePatient && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0F172A]/50 dark:bg-black/65 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            aria-label="Register New Patient"
          >
            <div className="w-full max-w-lg bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl shadow-xl overflow-hidden">
              <div className="flex items-start justify-between gap-4 px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                <div>
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    {familyRefName ? 'Add Family Member' : 'Register New Patient'}
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {familyRefName
                      ? `Sharing mobile number & address with ${familyRefName}. New Patient ID & UHID will be generated.`
                      : 'Patient ID & UHID are generated automatically and selected right away.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !quickSaving && setQuickOpen(false)}
                  className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] transition-colors cursor-pointer"
                  aria-label="Close quick patient modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div
                className="p-5 space-y-3.5"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleQuickSave();
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    if (!quickSaving) setQuickOpen(false);
                  }
                }}
              >
                {quickError && (
                  <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/40 text-xs text-red-700 dark:text-[#FCA5A5]">
                    {quickError}
                  </div>
                )}
                {duplicateWarning && (
                  <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-[#D97706]/15 border border-amber-200 dark:border-[#D97706]/40 text-xs text-amber-800 dark:text-[#FDE68A] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Same mobile as <strong>{duplicateWarning.fullName}</strong> ({duplicateWarning.patientCode} · {duplicateWarning.phone}). Allowed if adding a family member.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickOpen(false);
                        setFamilyRefName(null);
                        handleSelect(duplicateWarning.id);
                      }}
                      className="px-2 py-1 rounded bg-amber-600 text-white text-[11px] font-medium hover:bg-amber-700 cursor-pointer shrink-0"
                    >
                      Select Existing
                    </button>
                  </div>
                )}
                <div className="grid sm:grid-cols-3 gap-3">
                  <Field label="Name (Capital Letters Only)" required className="sm:col-span-2">
                    <input
                      autoFocus
                      value={quickForm.fullName}
                      onChange={(e) => {
                        const el = e.currentTarget;
                        const pos = el.selectionStart;
                        const upper = el.value.toUpperCase();
                        setQuickForm((prev) => ({ ...prev, fullName: upper }));
                        requestAnimationFrame(() => {
                          if (document.activeElement === el && pos !== null) {
                            el.setSelectionRange(pos, pos);
                          }
                        });
                      }}
                      placeholder="PATIENT FULL NAME"
                      className={`${inputCls} uppercase`}
                    />
                  </Field>
                  <Field label="Gender" required>
                    <select
                      value={quickForm.gender}
                      onChange={(e) => setQuickForm((prev) => ({ ...prev, gender: e.target.value as Patient['gender'] }))}
                      className={inputCls}
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </Field>
                  <Field label="Date of Birth">
                    <input
                      type="date"
                      value={quickForm.dob}
                      onChange={(e) => {
                        const nextDob = e.target.value;
                        const computed = calcAgeFromDob(nextDob);
                        setQuickForm((prev) => ({
                          ...prev,
                          dob: nextDob,
                          age: nextDob && computed !== undefined ? String(computed) : '',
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
                      value={quickForm.age}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setQuickForm((prev) => ({ ...prev, age: '', dob: '' }));
                          return;
                        }
                        const n = Number(raw);
                        if (!Number.isFinite(n)) return;
                        const clamped = Math.max(0, Math.min(130, Math.round(n)));
                        setQuickForm((prev) => ({
                          ...prev,
                          age: String(clamped),
                          dob: calcDobFromAge(clamped),
                        }));
                      }}
                      placeholder="Auto from DOB"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Blood Group">
                    <select
                      value={quickForm.bloodGroup}
                      onChange={(e) => setQuickForm((prev) => ({ ...prev, bloodGroup: e.target.value }))}
                      className={inputCls}
                    >
                      <option value="">Select</option>
                      {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Mobile / WhatsApp" required>
                    <input
                      value={quickForm.phone}
                      onChange={(e) => setQuickForm((prev) => ({ ...prev, phone: e.target.value }))}
                      placeholder="Mobile & WhatsApp"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Case Of (C/O)" className="sm:col-span-2">
                    <input
                      value={quickForm.guardianName}
                      onChange={(e) => setQuickForm((prev) => ({ ...prev, guardianName: e.target.value }))}
                      placeholder="S/O, W/O, D/O, or Guardian"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Address" className="sm:col-span-3">
                    <input
                      value={quickForm.address}
                      onChange={(e) => setQuickForm((prev) => ({ ...prev, address: e.target.value }))}
                      placeholder="House no., street, area"
                      className={inputCls}
                    />
                  </Field>
                </div>
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                  <button
                    type="button"
                    disabled={quickSaving}
                    onClick={() => setQuickOpen(false)}
                    className={btnSecondaryCls}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={quickSaving}
                    onClick={handleQuickSave}
                    className={btnPrimaryCls}
                  >
                    <UserPlus className="w-4 h-4" />
                    {quickSaving ? 'Registering...' : 'Register & Select'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (variant === 'compact') {
    if (selectedPatient) {
      return (
        <>
          <div
            ref={containerRef}
            className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/50 rounded-lg min-h-[38px]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-full bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                <User className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                  {selectedPatient.fullName}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1] truncate">
                  <span className="text-[#0F766E] dark:text-[#2DD4BF]">{selectedPatient.patientCode}</span>
                  {selectedPatient.phone ? ` · ${selectedPatient.phone}` : ''}
                </div>
              </div>
            </div>
            {!disabled && (
              <div className="flex items-center gap-1.5 shrink-0">
                {quickCreatePatient && (
                  <>
                    <button
                      type="button"
                      onClick={() => openQuickFamilyModal(selectedPatient)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4338CA] dark:text-[#A5B4FC] px-2 py-0.5 rounded border border-[#C7D2FE] dark:border-[#4F46E5]/50 bg-white dark:bg-[#1E293B] hover:bg-[#EEF2FF] dark:hover:bg-[#4F46E5]/20 transition-colors cursor-pointer"
                      title={`Add family member with same mobile as ${selectedPatient.fullName}`}
                    >
                      <UserPlus className="w-3 h-3" />
                      + Family
                    </button>
                    <button
                      type="button"
                      onClick={openQuickModal}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#047857] dark:text-[#34D399] px-2 py-0.5 rounded border border-[#A7F3D0] dark:border-[#059669]/50 bg-white dark:bg-[#1E293B] hover:bg-[#ECFDF5] dark:hover:bg-[#059669]/20 transition-colors cursor-pointer"
                      title="Register new patient"
                    >
                      <UserPlus className="w-3 h-3" />
                      New
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setQuery('');
                    setOpen(true);
                    setTimeout(() => inputRef.current?.focus(), 20);
                  }}
                  className="text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:text-[#115E59] dark:hover:text-[#5EEAD4] px-2 py-0.5 rounded border border-[#99F6E4] dark:border-[#0F766E]/50 bg-white dark:bg-[#1E293B] hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/25 transition-colors shrink-0 cursor-pointer"
                  title="Change patient"
                >
                  Change
                </button>
              </div>
            )}
          </div>
          {quickModalPortal}
        </>
      );
    }

    return (
      <>
        <div ref={containerRef} className="relative">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                disabled={disabled}
                value={query}
                autoFocus={autoFocus}
                onFocus={() => setOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setOpen(false);
                }}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setOpen(true);
                }}
                placeholder={allowWalkIn ? `Search patient or use ${walkInLabel}...` : placeholder}
                className={`${inputCls} pl-9 pr-8`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setOpen(true);
                    inputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#475569] dark:hover:text-[#CBD5E1] cursor-pointer"
                  aria-label="Clear patient search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {quickCreatePatient && !disabled && (
              <button
                type="button"
                onClick={openQuickModal}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-[#ECFDF5] dark:bg-[#059669]/20 text-[#047857] dark:text-[#34D399] hover:bg-[#059669] hover:text-white hover:border-[#059669] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Register a new patient"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Patient
              </button>
            )}
          </div>

          {open && !disabled && (
            <div className="absolute z-40 left-0 right-0 mt-1 bg-white dark:bg-[#111827] border border-[#CBD5E1] dark:border-[#334155] rounded-lg shadow-lg overflow-hidden">
              <div className="max-h-56 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                {allowWalkIn && (
                  <button
                    type="button"
                    onClick={() => handleSelect('')}
                    className="w-full text-left px-3 py-2 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors flex items-center gap-2 text-xs cursor-pointer"
                  >
                    <UserRound className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8]" />
                    <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{walkInLabel}</span>
                    <span className="text-[11px] text-[#94A3B8] dark:text-[#64748B] ml-auto">No patient record</span>
                  </button>
                )}
                {matchedPatients.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-[#64748B] dark:text-[#94A3B8] space-y-2">
                    <div>No patients matching &ldquo;{query}&rdquo;.</div>
                    {quickCreatePatient && (
                      <button
                        type="button"
                        onClick={openQuickModal}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-medium cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Add &ldquo;{query.trim() || 'New Patient'}&rdquo;
                      </button>
                    )}
                  </div>
                ) : (
                  matchedPatients.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelect(p.id)}
                      className="w-full text-left px-3 py-2 hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/20 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                          {p.fullName}
                          <span className="ml-1.5 text-[11px] font-normal text-[#64748B] dark:text-[#94A3B8]">
                            {[p.age ? `${p.age}y` : '', p.gender].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#0F766E] dark:text-[#2DD4BF] truncate">
                          {p.patientCode}
                          {p.uhid ? <span className="text-[#94A3B8] dark:text-[#64748B] ml-1.5">{p.uhid}</span> : null}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-[#334155] dark:text-[#CBD5E1] shrink-0">
                        <Phone className="w-3 h-3 text-[#94A3B8]" />
                        {p.phone || '—'}
                      </span>
                    </button>
                  ))
                )}
              </div>
              <div className="px-3 py-1.5 bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                <span>
                  {query.trim()
                    ? `${matchedPatients.length} match${matchedPatients.length === 1 ? '' : 'es'}`
                    : `${matchedPatients.length} of ${activePatients.length} patients`}
                </span>
                {quickCreatePatient ? (
                  <button
                    type="button"
                    onClick={openQuickModal}
                    className="inline-flex items-center gap-1 text-[#047857] dark:text-[#34D399] font-semibold hover:underline cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" />
                    Register New Patient
                  </button>
                ) : (
                  <span>Name · Phone · ID · UHID</span>
                )}
              </div>
            </div>
          )}
        </div>
        {quickModalPortal}
      </>
    );
  }

  // Default 'panel' variant (ideal for modals)
  if (selectedPatient) {
    return (
      <>
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#F0FDFA] dark:bg-[#0F766E]/15 border border-[#99F6E4] dark:border-[#0F766E]/50 rounded-lg">
          <div className="min-w-0 flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#0F766E] text-white flex items-center justify-center shrink-0 mt-0.5">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                {selectedPatient.fullName}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5">
                <span className="font-mono tabular-nums text-[#0F766E] dark:text-[#2DD4BF] font-medium">
                  {selectedPatient.patientCode}
                </span>
                {selectedPatient.uhid && (
                  <span className="font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                    {selectedPatient.uhid}
                  </span>
                )}
                {selectedPatient.phone && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Phone className="w-3 h-3 text-[#0F766E] dark:text-[#2DD4BF]" />
                    {selectedPatient.phone}
                  </span>
                )}
                <span>
                  {[selectedPatient.age ? `${selectedPatient.age}y` : '', selectedPatient.gender]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            </div>
          </div>
          {!disabled && (
            <div className="flex items-center gap-1.5 shrink-0">
              {quickCreatePatient && (
                <>
                  <button
                    type="button"
                    onClick={() => openQuickFamilyModal(selectedPatient)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#4338CA] dark:text-[#A5B4FC] px-2.5 py-1 rounded-md border border-[#C7D2FE] dark:border-[#4F46E5]/50 bg-white dark:bg-[#1E293B] hover:bg-[#EEF2FF] dark:hover:bg-[#4F46E5]/20 transition-colors cursor-pointer whitespace-nowrap"
                    title={`Add family member with same mobile (${selectedPatient.phone})`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    + Family
                  </button>
                  <button
                    type="button"
                    onClick={openQuickModal}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#047857] dark:text-[#34D399] px-2.5 py-1 rounded-md border border-[#A7F3D0] dark:border-[#059669]/50 bg-white dark:bg-[#1E293B] hover:bg-[#ECFDF5] dark:hover:bg-[#059669]/20 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    New
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setQuery('');
                  setTimeout(() => inputRef.current?.focus(), 20);
                }}
                className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:text-[#115E59] dark:hover:text-[#5EEAD4] px-2.5 py-1 rounded-md border border-[#99F6E4] dark:border-[#0F766E]/50 bg-white dark:bg-[#1E293B] hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/25 transition-colors shrink-0 cursor-pointer"
              >
                Change
              </button>
            </div>
          )}
        </div>
        {quickModalPortal}
      </>
    );
  }

  return (
    <>
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              disabled={disabled}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className={`${inputCls} pl-9 pr-8`}
              autoFocus={autoFocus}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#475569] cursor-pointer"
                aria-label="Clear patient search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {quickCreatePatient && !disabled && (
            <button
              type="button"
              onClick={openQuickModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#A7F3D0] dark:border-[#059669]/50 bg-[#ECFDF5] dark:bg-[#059669]/20 text-[#047857] dark:text-[#34D399] hover:bg-[#059669] hover:text-white hover:border-[#059669] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Register a new patient"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Patient
            </button>
          )}
        </div>

        <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg bg-white dark:bg-[#111827] max-h-48 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
          {allowWalkIn && (
            <button
              type="button"
              onClick={() => handleSelect('')}
              className="w-full text-left px-3.5 py-2 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors flex items-center justify-between gap-3 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                <UserRound className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8]" />
                {walkInLabel}
              </span>
              <span className="text-xs text-[#94A3B8] dark:text-[#64748B]">No patient record</span>
            </button>
          )}
          {matchedPatients.length === 0 ? (
            <div className="px-3.5 py-4 text-center text-xs text-[#64748B] dark:text-[#94A3B8] space-y-2">
              <div>
                No patients found matching &ldquo;{query}&rdquo;. Try a different name, phone number, or ID.
              </div>
              {quickCreatePatient && !disabled && (
                <button
                  type="button"
                  onClick={openQuickModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-medium cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Register &ldquo;{query.trim() || 'New Patient'}&rdquo;
                </button>
              )}
            </div>
          ) : (
            matchedPatients.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelect(p.id)}
                className="w-full text-left px-3.5 py-2.5 hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/20 transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                    {p.fullName}
                    <span className="ml-2 text-xs font-normal text-[#64748B] dark:text-[#94A3B8]">
                      {[p.age ? `${p.age}y` : '', p.gender].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums mt-0.5">
                    <span className="text-[#0F766E] dark:text-[#2DD4BF]">{p.patientCode}</span>
                    {p.uhid && <span>{p.uhid}</span>}
                  </div>
                </div>
                <div className="text-right shrink-0 flex items-center gap-2">
                  <div className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                    <Phone className="w-3 h-3 text-[#94A3B8]" />
                    {p.phone || '—'}
                  </div>
                  {quickCreatePatient && !disabled && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        openQuickFamilyModal(p);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          openQuickFamilyModal(p);
                        }
                      }}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#C7D2FE] dark:border-[#4F46E5]/50 bg-[#EEF2FF] dark:bg-[#4F46E5]/15 text-[#4338CA] dark:text-[#A5B4FC] hover:bg-[#4338CA] hover:text-white text-[10px] font-semibold transition-colors whitespace-nowrap"
                      title={`Add family member with same mobile (${p.phone})`}
                    >
                      + Family
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
        <div className="flex items-center justify-between text-[11px] text-[#64748B] dark:text-[#94A3B8] px-0.5">
          <span>
            {query.trim()
              ? `${matchedPatients.length} match${matchedPatients.length === 1 ? '' : 'es'} found`
              : `Showing ${matchedPatients.length} of ${activePatients.length} patients`}
          </span>
          <span>Search matches name, phone, WhatsApp, ID, or UHID</span>
        </div>
      </div>
      {quickModalPortal}
    </>
  );
}
