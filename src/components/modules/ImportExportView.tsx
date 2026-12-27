import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Upload, FileSpreadsheet, AlertTriangle, Archive, HardDriveDownload, RotateCcw, CheckCircle2, Trash2, Cloud, ExternalLink, RefreshCw, Clock } from 'lucide-react';
import {
  Appointment,
  Distributor,
  HospitalDocument,
  Invoice,
  LabOrder,
  Medicine,
  Patient,
  PharmacyPurchase,
  PharmacySale,
  Prescription,
  StaffMember,
} from '../../lib/types';
import { exportDocumentsZip, formatBytes, isDriveStorageRef } from '../../lib/docVault';
import {
  DRIVE_BACKUP_FOLDER_NAME,
  DriveBackupEntry,
  deleteFileFromDrive,
  downloadFileFromDrive,
  listDriveBackups,
} from '../../lib/driveVault';
import {
  BACKUP_COLLECTIONS,
  ParsedBackup,
  RestoreSummary,
  downloadFullBackupJson,
  downloadFullBackupZip,
  parseBackupFile,
  restoreFromBackup,
  saveFullBackupToDrive,
} from '../../lib/backup';
import { todayStr, calcAgeFromDob, calcDobFromAge } from '../../lib/firebase';
import { SectionHeader, Modal, ConfirmDialog, inputCls, btnPrimaryCls, btnSecondaryCls, btnGhostCls } from '../ui/Primitives';

export interface LastBackupMeta {
  dateStr?: string;
  iso?: string;
  localDisplay?: string;
  format?: string;
  destination?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderUrl?: string;
  totalRecords?: number;
  collectionsCount?: number;
  filesIncluded?: number;
  filesMissing?: number;
  byName?: string;
  fileName?: string;
}

interface Props {
  patients: Patient[];
  appointments: Appointment[];
  prescriptions: Prescription[];
  medicines: Medicine[];
  distributors: Distributor[];
  pharmacySales: PharmacySale[];
  pharmacyPurchases: PharmacyPurchase[];
  labOrders: LabOrder[];
  invoices: Invoice[];
  staffList: StaffMember[];
  documents: HospitalDocument[];
  lastBackup?: LastBackupMeta | null;
  isAdmin: boolean;
  currentStaffName: string;
  currentStaffEmail: string;
  consultationsCount?: number;
  admissionsCount?: number;
  expensesCount?: number;
  doctorsCount?: number;
  wardsCount?: number;
  labTestsCount?: number;
  closingsCount?: number;
  relievingNotesCount?: number;
  stockLogsCount?: number;
  notificationsCount?: number;
  onImportPatients: (rows: Record<string, unknown>[]) => Promise<void>;
  onImportMedicines: (rows: Record<string, unknown>[]) => Promise<void>;
  onImportDistributors?: (rows: Record<string, unknown>[]) => Promise<void>;
  onClearPatientAndBillingData?: (
    options: { includeExpenses: boolean },
    onProgress?: (msg: string) => void
  ) => Promise<{ deletedTotal: number; details: Record<string, number> }>;
  onBackupDone?: () => Promise<void>;
  onRestored?: () => Promise<void>;
  driveConnected?: boolean;
  onConnectDrive?: () => Promise<boolean>;
  onNotify?: (message: string) => void;
  onError?: (message: string) => void;
  canExport: boolean;
  canImport: boolean;
}

export function ImportExportView({
  patients,
  appointments,
  prescriptions,
  medicines,
  distributors,
  pharmacySales,
  pharmacyPurchases,
  labOrders,
  invoices,
  staffList,
  documents,
  lastBackup,
  isAdmin,
  currentStaffName,
  currentStaffEmail,
  consultationsCount = 0,
  admissionsCount = 0,
  expensesCount = 0,
  doctorsCount = 0,
  wardsCount = 0,
  labTestsCount = 0,
  closingsCount = 0,
  relievingNotesCount = 0,
  stockLogsCount = 0,
  notificationsCount = 0,
  onImportPatients,
  onImportMedicines,
  onImportDistributors,
  onClearPatientAndBillingData,
  onBackupDone,
  onRestored,
  driveConnected = false,
  onConnectDrive,
  onNotify,
  onError,
  canExport,
  canImport,
}: Props) {
  const [importType, setImportType] = useState<'patients' | 'medicines' | 'distributors'>('patients');
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [fileName, setFileName] = useState('');
  const [duplicates, setDuplicates] = useState(0);
  const [importing, setImporting] = useState(false);
  const [zipping, setZipping] = useState(false);

  // Full backup & recovery state
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupProgress, setBackupProgress] = useState('');
  const [parsedBackup, setParsedBackup] = useState<ParsedBackup | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'overwrite'>('merge');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState('');
  const [restoreResult, setRestoreResult] = useState<RestoreSummary | null>(null);

  // Google Drive saved backups browser state
  const [driveBackups, setDriveBackups] = useState<DriveBackupEntry[]>([]);
  const [driveFolderUrl, setDriveFolderUrl] = useState('');
  const [loadingDriveBackups, setLoadingDriveBackups] = useState(false);
  const [driveBackupsError, setDriveBackupsError] = useState('');
  const [busyDriveFileId, setBusyDriveFileId] = useState<string | null>(null);
  const [confirmDeleteDriveBackup, setConfirmDeleteDriveBackup] = useState<DriveBackupEntry | null>(null);

  // Clear all data except Hospital Profile state
  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const [wiping, setWiping] = useState(false);
  const [wipeProgress, setWipeProgress] = useState('');

  const backedUpToday = lastBackup?.dateStr === todayStr();
  const driveDocsCount = documents.filter((d) => isDriveStorageRef(d.storageRef)).length;
  const formatIsoLocal = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.replace('T', ' ').slice(0, 19);
    return d.toLocaleString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  };

  const loadDriveBackupsList = React.useCallback(async () => {
    if (!driveConnected) return;
    setLoadingDriveBackups(true);
    setDriveBackupsError('');
    try {
      const res = await listDriveBackups();
      setDriveBackups(res.files);
      setDriveFolderUrl(res.folderUrl);
    } catch (err) {
      setDriveBackupsError(err instanceof Error ? err.message : 'Unable to load backups from Google Drive.');
    } finally {
      setLoadingDriveBackups(false);
    }
  }, [driveConnected]);

  React.useEffect(() => {
    if (driveConnected && isAdmin) {
      loadDriveBackupsList();
    } else {
      setDriveBackups([]);
    }
  }, [driveConnected, isAdmin, loadDriveBackupsList]);

  const handleFullBackup = async (kind: 'zip' | 'json' | 'drive') => {
    if (kind === 'drive' && !driveConnected && onConnectDrive) {
      const ok = await onConnectDrive();
      if (!ok) return;
    }
    setBackupBusy(true);
    setBackupProgress(kind === 'drive' ? 'Preparing full backup for Google Drive...' : 'Preparing complete snapshot...');
    try {
      if (kind === 'drive') {
        const res = await saveFullBackupToDrive(
          currentStaffName,
          currentStaffEmail,
          isAdmin,
          setBackupProgress
        );
        const colCount = Object.keys(res.payload.collections).length;
        if (res.filesMissing > 0) {
          onNotify?.(
            `Saved to Google Drive (${res.fileName}): ${res.payload.totalRecords} records (${colCount} modules) + ${res.filesIncluded} files. ${res.filesMissing} local-only file(s) were not on this device.`
          );
        } else {
          onNotify?.(
            `Saved complete backup to Google Drive: ${res.payload.totalRecords} records across ${colCount} modules and ${res.filesIncluded} file(s).`
          );
        }
        await loadDriveBackupsList();
      } else if (kind === 'zip') {
        const { payload, filesIncluded, filesMissing, fileName: savedName } = await downloadFullBackupZip(
          currentStaffName,
          currentStaffEmail,
          isAdmin,
          setBackupProgress
        );
        const colCount = Object.keys(payload.collections).length;
        if (filesMissing > 0) {
          onNotify?.(
            `Saved ${savedName}: ${payload.totalRecords} records (${colCount} modules) + ${filesIncluded} files. ${filesMissing} file(s) not bundled (connect Google Drive or backup from uploading device).`
          );
        } else {
          onNotify?.(
            `Complete backup saved: ${payload.totalRecords} records across ${colCount} modules and ${filesIncluded} file(s).`
          );
        }
      } else {
        const payload = await downloadFullBackupJson(
          currentStaffName,
          currentStaffEmail,
          isAdmin,
          setBackupProgress
        );
        onNotify?.(
          `Full JSON backup saved: ${payload.totalRecords} records across ${Object.keys(payload.collections).length} modules.`
        );
      }
      await onBackupDone?.();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to generate backup file.');
    } finally {
      setBackupBusy(false);
      setBackupProgress('');
    }
  };

  const handleDownloadDriveBackup = async (entry: DriveBackupEntry) => {
    setBusyDriveFileId(entry.id);
    try {
      const blob = await downloadFileFromDrive(entry.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = entry.name;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.(`Downloaded "${entry.name}" from Google Drive.`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to download backup from Google Drive.');
    } finally {
      setBusyDriveFileId(null);
    }
  };

  const handleLoadDriveBackupForRestore = async (entry: DriveBackupEntry) => {
    setBusyDriveFileId(entry.id);
    setRestoreResult(null);
    setConfirmOverwrite(false);
    try {
      const blob = await downloadFileFromDrive(entry.id);
      const file = new File([blob], entry.name, { type: 'application/zip' });
      const parsed = await parseBackupFile(file);
      setParsedBackup(parsed);
      setRestoreMode('merge');
      onNotify?.(`Loaded "${entry.name}" from Google Drive — review counts below and confirm restore.`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Could not open backup archive from Google Drive.');
    } finally {
      setBusyDriveFileId(null);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreResult(null);
    setConfirmOverwrite(false);
    try {
      const parsed = await parseBackupFile(file);
      setParsedBackup(parsed);
      setRestoreMode('merge');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const handleRunRestore = async () => {
    if (!parsedBackup) return;
    if (restoreMode === 'overwrite' && !confirmOverwrite) return;
    setRestoring(true);
    setRestoreProgress('Starting recovery...');
    setRestoreResult(null);
    try {
      const summary = await restoreFromBackup(parsedBackup, restoreMode, setRestoreProgress);
      setRestoreResult(summary);
      setParsedBackup(null);
      setConfirmOverwrite(false);
      await onRestored?.();
      onNotify?.(`Recovery complete: ${summary.created} restored, ${summary.updated} updated, ${summary.filesRestored} file(s).`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Recovery failed.');
    } finally {
      setRestoring(false);
      setRestoreProgress('');
    }
  };

  const handleConfirmWipe = async () => {
    if (!onClearPatientAndBillingData || wipeConfirmText.trim() !== 'DELETE') return;
    setWiping(true);
    setWipeProgress('Starting complete data wipe...');
    try {
      const result = await onClearPatientAndBillingData({ includeExpenses: true }, setWipeProgress);
      setWipeOpen(false);
      setWipeConfirmText('');
      onNotify?.(`Deleted ${result.deletedTotal} record(s) across all modules. Only Hospital Profile details remain intact.`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to delete records.');
    } finally {
      setWiping(false);
      setWipeProgress('');
    }
  };

  const exportSheet = (name: string, rows: Record<string, unknown>[], format: 'xlsx' | 'csv', header?: string[]) => {
    const ws = XLSX.utils.json_to_sheet(
      rows.length > 0 ? rows : [{ note: 'No records' }],
      header ? { header } : undefined
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    XLSX.writeFile(wb, `ShriLakshmi_${name}.${format}`);
  };

  const downloadTemplate = (kind: 'patients' | 'medicines' | 'distributors') => {
    if (kind === 'patients') {
      const headers = ['Full Name', 'Gender', 'DOB', 'Age', 'Mobile / WhatsApp', 'Address', 'Case Of', 'Blood Group'];
      exportSheet(
        'Template_patients',
        [{
          'Full Name': 'Ramesh Kumar',
          'Gender': 'Male',
          'DOB': '1984-05-14',
          'Age': 42,
          'Mobile / WhatsApp': '+91 98000 11223',
          'Address': '14 Temple Road, Bengaluru',
          'Case Of': 'Suresh Kumar',
          'Blood Group': 'O+',
        }],
        'xlsx',
        headers
      );
      return;
    }
    if (kind === 'medicines') {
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
      exportSheet(
        'Template_medicines',
        [{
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
        }],
        'xlsx',
        headers
      );
      return;
    }
    exportSheet(
      'Template_distributors',
      [
        {
          'Name': 'Apex Pharma Distributors',
          'Contact Person': 'Rajesh Sharma',
          'Phone': '+91 98450 11223',
          'Email': 'orders@apexpharma.example',
          'Address': '12 MG Road, Bengaluru',
          'GST Number': '29ABCDE1234F1Z5',
          'Drug License': 'DL-KA-20B-1024',
        },
        {
          'Name': 'Metro Diagnostics Supplies',
          'Contact Person': 'Anita Nair',
          'Phone': '+91 98450 44556',
          'Email': 'sales@metrodiag.example',
          'Address': '45 Indiranagar, Bengaluru',
          'GST Number': '29FGHIJ5678K1Z2',
          'Drug License': 'LAB-KA-2026-08',
        },
      ],
      'xlsx',
      ['Name', 'Contact Person', 'Phone', 'Email', 'Address', 'GST Number', 'Drug License']
    );
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    try {
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data, { cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      setPreviewRows(rows);
      if (importType === 'patients') {
        const namePhones = new Set(
          patients.map((p) => `${p.fullName.trim().toLowerCase()}|${p.phone.replace(/\D/g, '')}`)
        );
        const codes = new Set(patients.map((p) => (p.patientCode || '').trim().toUpperCase()).filter(Boolean));
        const uhids = new Set(patients.map((p) => (p.uhid || '').trim().toUpperCase()).filter(Boolean));
        setDuplicates(
          rows.filter((r) => {
            const name = String(r.fullName ?? r['Full Name'] ?? r['Patient Name'] ?? r.name ?? r.Name ?? '').trim().toLowerCase();
            const phoneDigits = String(
              r['Mobile / WhatsApp'] ??
                r['mobile / whatsapp'] ??
                r['Mobile / WhatsApp Number'] ??
                r.phone ??
                r.Phone ??
                r.Mobile ??
                r['Mobile Number'] ??
                ''
            ).replace(/\D/g, '');
            const code = String(r.patientCode ?? r['Patient ID'] ?? r['Patient Code'] ?? '').trim().toUpperCase();
            const uhid = String(r.uhid ?? r.UHID ?? '').trim().toUpperCase();
            return (
              (name && phoneDigits && namePhones.has(`${name}|${phoneDigits}`)) ||
              (code && codes.has(code)) ||
              (uhid && uhids.has(uhid))
            );
          }).length
        );
      } else if (importType === 'medicines') {
        const names = new Set(medicines.map((m) => m.name.trim().toLowerCase()));
        setDuplicates(
          rows.filter((r) => {
            const raw = r.name ?? r['Drug Name'] ?? r['Drug Name / Composition'] ?? r['Medicine Name'] ?? '';
            return names.has(String(raw).trim().toLowerCase());
          }).length
        );
      } else {
        const existingNames = new Set(distributors.map((d) => d.companyName.trim().toLowerCase()));
        const existingGstins = new Set(
          distributors.map((d) => (d.gstin || '').trim().toUpperCase()).filter(Boolean)
        );
        setDuplicates(
          rows.filter((r) => {
            const name = String(
              r.companyName ?? r['Company Name'] ?? r['Distributor Name'] ?? r.Distributor ?? r['Supplier Name'] ?? r.Supplier ?? r['Vendor Name'] ?? r.Vendor ?? r.Name ?? ''
            ).trim().toLowerCase();
            const gst = String(r.gstin ?? r.GSTIN ?? r['GST No'] ?? r['GST Number'] ?? r.GST ?? '').trim().toUpperCase();
            return (name && existingNames.has(name)) || (gst && existingGstins.has(gst));
          }).length
        );
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to parse spreadsheet file.');
    }
    e.target.value = '';
  };

  const runImport = async () => {
    if (previewRows.length === 0) return;
    setImporting(true);
    try {
      if (importType === 'patients') {
        await onImportPatients(previewRows);
      } else if (importType === 'medicines') {
        await onImportMedicines(previewRows);
      } else if (onImportDistributors) {
        await onImportDistributors(previewRows);
      }
      setPreviewRows([]);
      setFileName('');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  const patientExportHeaders = [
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

  const datasets: { key: string; count: number; rows: Record<string, unknown>[]; header?: string[] }[] = [
    {
      key: 'Patients',
      count: patients.length,
      header: patientExportHeaders,
      rows: patients.map((p) => {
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
      }) as Record<string, unknown>[],
    },
    { key: 'Appointments', count: appointments.length, rows: appointments as unknown as Record<string, unknown>[] },
    { key: 'Prescriptions', count: prescriptions.length, rows: prescriptions as unknown as Record<string, unknown>[] },
    { key: 'MedicineInventory', count: medicines.length, rows: medicines as unknown as Record<string, unknown>[] },
    { key: 'PharmacySales', count: pharmacySales.length, rows: pharmacySales as unknown as Record<string, unknown>[] },
    { key: 'PharmacyPurchases', count: pharmacyPurchases.length, rows: pharmacyPurchases as unknown as Record<string, unknown>[] },
    { key: 'Distributors', count: distributors.length, rows: distributors as unknown as Record<string, unknown>[] },
    { key: 'LabOrders', count: labOrders.length, rows: labOrders as unknown as Record<string, unknown>[] },
    { key: 'Invoices', count: invoices.length, rows: invoices as unknown as Record<string, unknown>[] },
    { key: 'Staff', count: staffList.length, rows: staffList as unknown as Record<string, unknown>[] },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Daily Backup, Recovery & Data Center"
        subtitle="Download a complete recovery file at day close, restore records after any error, or export/import Excel & CSV"
      />

      {/* Full Daily Close Backup & Recovery */}
      {canExport && (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <HardDriveDownload className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Complete Full Backup &amp; One-File Recovery</h3>
                <span className="text-[#CBD5E1] dark:text-[#475569]">·</span>
                {backedUpToday ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Backed up today
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                    <AlertTriangle className="w-3.5 h-3.5" /> No backup saved today
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Includes 100% of every record up to this exact date &amp; time across all {BACKUP_COLLECTIONS.length} modules (patients, doctors, appointments, OPD/IPD, wards, prescriptions, pharmacy, distributors, purchases, sales, labs, billing, expenses, counter closings, handover notes, staff, roles, invites, stock logs, notifications, audit logs, hospital profile/settings, local preferences, and all uploaded medical files) in one <code>.zip</code> file.
              </p>
              {lastBackup?.dateStr ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-[#0F172A] dark:text-[#E2E8F0] tabular-nums bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                    <Clock className="w-3.5 h-3.5" /> Last Update:
                  </span>
                  <span>{lastBackup.localDisplay || formatIsoLocal(lastBackup.iso) || lastBackup.dateStr}</span>
                  {lastBackup.destination && (
                    <span className={lastBackup.destination === 'Google Drive' ? 'text-[#15803D] dark:text-[#4ADE80] font-sans font-medium' : 'text-[#475569] dark:text-[#CBD5E1] font-sans'}>
                      · {lastBackup.destination}
                    </span>
                  )}
                  {typeof lastBackup.totalRecords === 'number' && (
                    <span className="text-[#475569] dark:text-[#CBD5E1]">
                      · {lastBackup.totalRecords} records{typeof lastBackup.collectionsCount === 'number' ? ` (${lastBackup.collectionsCount} modules)` : ''}
                    </span>
                  )}
                  {typeof lastBackup.filesIncluded === 'number' && (
                    <span className="text-[#475569] dark:text-[#CBD5E1]">· {lastBackup.filesIncluded} files</span>
                  )}
                  {lastBackup.byName && (
                    <span className="text-[#64748B] dark:text-[#94A3B8] font-sans">· by {lastBackup.byName}</span>
                  )}
                  {(lastBackup.driveWebViewLink || lastBackup.driveFolderUrl) && (
                    <a
                      href={lastBackup.driveWebViewLink || lastBackup.driveFolderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline font-sans font-medium ml-auto"
                    >
                      Open in Drive <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ) : (
                <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#B45309] dark:text-[#FBBF24]">
                  <Clock className="w-3.5 h-3.5" /> No full backup recorded yet — save one now to Google Drive or your computer.
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                disabled={backupBusy || restoring}
                onClick={() => handleFullBackup('json')}
                className={btnSecondaryCls}
              >
                <Download className="w-4 h-4" />
                {backupBusy ? 'Preparing...' : 'Data Only (.json)'}
              </button>
              <button
                disabled={backupBusy || restoring}
                onClick={() => handleFullBackup('zip')}
                className={btnSecondaryCls}
              >
                <Archive className="w-4 h-4" />
                {backupBusy ? 'Building...' : 'Download (.zip)'}
              </button>
              <button
                disabled={backupBusy || restoring}
                onClick={() => handleFullBackup('drive')}
                className={btnPrimaryCls}
              >
                <Cloud className="w-4 h-4" />
                {backupBusy ? 'Saving to Drive...' : 'Save Backup to Drive'}
              </button>
            </div>
          </div>

          {driveDocsCount > 0 && !driveConnected && onConnectDrive && (
            <div className="px-5 py-3 bg-[#FFFBEB] dark:bg-[#451A03]/60 border-b border-[#FDE68A] dark:border-[#92400E] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <span className="text-[#92400E] dark:text-[#FDE68A]">
                {driveDocsCount} document file(s) are stored in Google Drive. Connect Google Drive first so they are also bundled inside this single backup <code>.zip</code>.
              </span>
              <button
                type="button"
                onClick={() => onConnectDrive()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg cursor-pointer shrink-0"
              >
                <Cloud className="w-3.5 h-3.5" /> Connect Google Drive
              </button>
            </div>
          )}

          {backupProgress && (
            <div className="px-5 py-2.5 bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-xs font-mono text-[#0F766E] dark:text-[#2DD4BF]">
              {backupProgress}
            </div>
          )}

          {/* Google Drive Saved Backups Browser */}
          {isAdmin && (
            <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] space-y-3 bg-[#F8FAFC]/60 dark:bg-[#0F172A]/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-1.5">
                    <Cloud className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" /> Google Drive Saved Backups
                  </h4>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    Folder: <strong>{DRIVE_BACKUP_FOLDER_NAME}</strong> — download or recover directly from any computer.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(driveFolderUrl || lastBackup?.driveFolderUrl) && (
                    <a
                      href={driveFolderUrl || lastBackup?.driveFolderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={btnGhostCls}
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Drive Folder
                    </a>
                  )}
                  {driveConnected ? (
                    <button
                      type="button"
                      disabled={loadingDriveBackups}
                      onClick={loadDriveBackupsList}
                      className={btnSecondaryCls}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingDriveBackups ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  ) : onConnectDrive ? (
                    <button
                      type="button"
                      onClick={() => onConnectDrive()}
                      className={btnSecondaryCls}
                    >
                      <Cloud className="w-3.5 h-3.5" /> Access Google Drive
                    </button>
                  ) : null}
                </div>
              </div>

              {driveConnected && (
                <>
                  {driveBackupsError && (
                    <p className="text-xs text-[#B91C1C] dark:text-[#F87171]">{driveBackupsError}</p>
                  )}
                  {loadingDriveBackups && driveBackups.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-2">Loading saved backups from Google Drive...</p>
                  ) : driveBackups.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-2">
                      No backups saved to Google Drive yet. Click <strong>Save Backup to Drive</strong> above to store your first recovery file.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg bg-white dark:bg-[#111827] overflow-hidden">
                      {driveBackups.map((entry) => {
                        const busy = busyDriveFileId === entry.id;
                        return (
                          <div key={entry.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{entry.name}</div>
                              <div className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                                {formatIsoLocal(entry.modifiedTime) || 'Saved in Drive'} · {formatBytes(entry.size || 0)}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                disabled={busy || restoring}
                                onClick={() => handleDownloadDriveBackup(entry)}
                                className={btnGhostCls}
                              >
                                <Download className="w-3.5 h-3.5" /> {busy ? 'Loading...' : 'Download'}
                              </button>
                              <button
                                type="button"
                                disabled={busy || restoring}
                                onClick={() => handleLoadDriveBackupForRestore(entry)}
                                className={btnGhostCls}
                              >
                                <RotateCcw className="w-3.5 h-3.5" /> Recover
                              </button>
                              {entry.webViewLink && (
                                <a
                                  href={entry.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={btnGhostCls}
                                  title="Open file in Google Drive"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" /> Drive
                                </a>
                              )}
                              <button
                                type="button"
                                disabled={busy || restoring}
                                onClick={() => setConfirmDeleteDriveBackup(entry)}
                                className="p-1.5 text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded cursor-pointer"
                                aria-label={`Delete ${entry.name} from Google Drive`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {isAdmin && (
            <div className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" /> Restore / Recover from Backup File
                  </h4>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    Upload any previously downloaded <code>.zip</code> or <code>.json</code> recovery file to preview and restore records safely.
                  </p>
                </div>
                <label className={`${btnSecondaryCls} shrink-0 ${restoring ? 'opacity-50 pointer-events-none' : ''}`}>
                  <Upload className="w-4 h-4" /> Choose Backup File
                  <input type="file" accept=".json,.zip" className="hidden" onChange={handleSelectBackupFile} />
                </label>
              </div>

              {parsedBackup && (
                <div className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg p-4 bg-[#F8FAFC] dark:bg-[#0F172A] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{parsedBackup.fileName}</div>
                      <div className="text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums mt-0.5">
                        Taken {parsedBackup.payload.createdAtLocal || formatIsoLocal(parsedBackup.payload.createdAtIso)} · {parsedBackup.payload.totalRecords} total record(s)
                        {parsedBackup.zipFiles ? ` · ${Object.keys(parsedBackup.zipFiles).length} embedded file(s)` : ''}
                        {parsedBackup.payload.createdByName ? ` · by ${parsedBackup.payload.createdByName}` : ''}
                      </div>
                    </div>
                    <button onClick={() => setParsedBackup(null)} className="text-xs text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer self-start">
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
                    {BACKUP_COLLECTIONS.map((spec) => {
                      const rows = parsedBackup.payload.collections[spec.name];
                      if (!Array.isArray(rows) || rows.length === 0) return null;
                      return (
                        <div key={spec.name} className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-md px-3 py-2 flex items-center justify-between gap-2">
                          <span className="text-[#475569] dark:text-[#CBD5E1] truncate">{spec.label}</span>
                          <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">{rows.length}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer bg-white dark:bg-[#111827] ${restoreMode === 'merge' ? 'border-[#0F766E]' : 'border-[#E2E8F0] dark:border-[#1E293B]'}`}>
                      <input
                        type="radio"
                        name="restoreMode"
                        checked={restoreMode === 'merge'}
                        onChange={() => { setRestoreMode('merge'); setConfirmOverwrite(false); }}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Merge Missing Only (Recommended)</div>
                        <p className="text-[#64748B] dark:text-[#94A3B8] mt-0.5">Adds deleted or missing records back without overwriting newer live changes.</p>
                      </div>
                    </label>
                    <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer bg-white dark:bg-[#111827] ${restoreMode === 'overwrite' ? 'border-[#DC2626]' : 'border-[#E2E8F0] dark:border-[#1E293B]'}`}>
                      <input
                        type="radio"
                        name="restoreMode"
                        checked={restoreMode === 'overwrite'}
                        onChange={() => setRestoreMode('overwrite')}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold text-[#B91C1C] dark:text-[#F87171]">Full Restore (Overwrite Existing)</div>
                        <p className="text-[#64748B] dark:text-[#94A3B8] mt-0.5">Replaces matching records with the snapshot. Immutable audit &amp; stock logs are preserved.</p>
                      </div>
                    </label>
                  </div>

                  {restoreMode === 'overwrite' && (
                    <label className="flex items-center gap-2 text-xs text-[#B91C1C] dark:text-[#F87171] cursor-pointer">
                      <input type="checkbox" checked={confirmOverwrite} onChange={(e) => setConfirmOverwrite(e.target.checked)} />
                      I understand this will overwrite current matching records with data from this backup file.
                    </label>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                    <span className="text-xs font-mono text-[#0F766E] dark:text-[#2DD4BF]">{restoreProgress}</span>
                    <button
                      disabled={restoring || (restoreMode === 'overwrite' && !confirmOverwrite)}
                      onClick={handleRunRestore}
                      className={btnPrimaryCls}
                    >
                      <RotateCcw className="w-4 h-4" />
                      {restoring ? 'Restoring Data...' : restoreMode === 'merge' ? 'Restore Missing Records' : 'Overwrite & Restore Backup'}
                    </button>
                  </div>
                </div>
              )}

              {restoreResult && (
                <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-xs space-y-1.5">
                  <div className="font-semibold text-[#15803D] dark:text-[#4ADE80]">
                    Recovery completed · {restoreResult.created} created · {restoreResult.updated} updated · {restoreResult.skipped} skipped · {restoreResult.filesRestored} file(s) restored
                  </div>
                  {restoreResult.errors.length > 0 && (
                    <div className="text-[#B91C1C] dark:text-[#F87171] space-y-0.5 font-mono text-[11px]">
                      {restoreResult.errors.map((er, i) => <div key={i}>{er}</div>)}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {isAdmin && onClearPatientAndBillingData && (
        <div className="bg-white dark:bg-[#111827] border border-red-200 dark:border-[#DC2626]/45 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-[#DC2626] dark:text-[#F87171]" />
              <h3 className="text-sm font-semibold text-[#991B1B] dark:text-[#FCA5A5]">Clear All Patient, Billing &amp; Distributor Data (Full Reset)</h3>
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Permanently deletes ALL hospital data — patients, doctors, appointments, OPD/IPD, wards, prescriptions, lab tests &amp; reports, medicines &amp; stock logs, distributors &amp; purchases, pharmacy sales, invoices, all expenses &amp; vouchers, counter closings, handover notes, notifications, documents, and extra staff accounts. <strong>Only Hospital Profile details remain untouched.</strong>
            </p>
            <p className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
              {patients.length} patients · {doctorsCount} doctors · {appointments.length} appointments · {consultationsCount} OPD · {prescriptions.length} Rx · {admissionsCount} IPD · {wardsCount} beds · {labTestsCount} tests · {labOrders.length} lab orders · {medicines.length} medicines · {invoices.length} invoices · {pharmacySales.length} sales · {distributors.length} distributors · {pharmacyPurchases.length} purchases · {expensesCount} expenses · {closingsCount} closings · {documents.length} docs
            </p>
          </div>
          <button
            type="button"
            disabled={wiping || backupBusy || restoring}
            onClick={() => {
              setWipeConfirmText('');
              setWipeOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-lg cursor-pointer shrink-0 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete All Data (Keep Hospital Profile)
          </button>
        </div>
      )}

      {canExport && (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E293B]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Export Hospital Data</h3>
          </div>
          <div className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
            {datasets.map((ds) => (
              <div key={ds.key} className="px-5 py-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <div>
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{ds.key}</div>
                    <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">{ds.count} record(s)</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => exportSheet(ds.key, ds.rows, 'csv', ds.header)} className={btnSecondaryCls}>
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                  <button onClick={() => exportSheet(ds.key, ds.rows, 'xlsx', ds.header)} className={btnPrimaryCls}>
                    <Download className="w-3.5 h-3.5" /> Excel (.xlsx)
                  </button>
                </div>
              </div>
            ))}
            <div className="px-5 py-3 flex items-center justify-between gap-4 bg-[#F8FAFC] dark:bg-[#0F172A]">
              <div className="flex items-center gap-3">
                <Archive className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                <div>
                  <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Uploaded Medical Documents Archive</div>
                  <div className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">{documents.length} record(s) · Local files + CSV manifest</div>
                </div>
              </div>
              <button
                disabled={zipping || documents.length === 0}
                onClick={async () => {
                  setZipping(true);
                  try {
                    const count = await exportDocumentsZip(documents);
                    onNotify?.(`Exported ZIP backup with ${count} local file(s) and CSV manifest.`);
                  } finally {
                    setZipping(false);
                  }
                }}
                className={btnPrimaryCls}
              >
                <Download className="w-3.5 h-3.5" /> {zipping ? 'Building ZIP...' : 'Download Backup ZIP'}
              </button>
            </div>
          </div>
        </div>
      )}

      {canImport && (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Bulk Import (Excel / CSV)</h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Existing records are never overwritten without explicit confirmation.</p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={importType}
                onChange={(e) => {
                  setImportType(e.target.value as 'patients' | 'medicines' | 'distributors');
                  setPreviewRows([]);
                }}
                className="px-3 py-2 text-xs border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg bg-white dark:bg-[#111827]"
              >
                <option value="patients">Patients Bulk Import</option>
                <option value="medicines">Medicine Master & Opening Stock</option>
                {onImportDistributors && (
                  <option value="distributors">Distributors & Suppliers Bulk Import</option>
                )}
              </select>
              <button onClick={() => downloadTemplate(importType)} className={btnSecondaryCls}>
                Download Template
              </button>
              <label className={btnPrimaryCls}>
                <Upload className="w-4 h-4" /> Select File
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFile} />
              </label>
            </div>
          </div>

          {previewRows.length > 0 && (
            <div className="border-t border-[#E2E8F0] dark:border-[#1E293B] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{fileName} · {previewRows.length} rows parsed</span>
                {duplicates > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[#B45309] dark:text-[#FBBF24]">
                    <AlertTriangle className="w-3.5 h-3.5" /> {duplicates} potential duplicate(s) detected (will skip existing matches)
                  </span>
                )}
              </div>
              <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg max-h-56">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-[#64748B] dark:text-[#94A3B8]">
                      {(importType === 'patients' ? Object.keys(previewRows[0]).slice(0, 6) : Object.keys(previewRows[0])).map((k) => (
                        <th key={k} className="py-2 px-3 font-medium whitespace-nowrap">{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.slice(0, 5).map((r, i) => (
                      <tr key={i} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0">
                        {(importType === 'patients' ? Object.keys(previewRows[0]).slice(0, 6) : Object.keys(previewRows[0])).map((k) => {
                          const v = r[k];
                          const display = v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '');
                          return <td key={k} className="py-2 px-3 text-[#334155] dark:text-[#CBD5E1] whitespace-nowrap">{display}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setPreviewRows([])} className={btnSecondaryCls}>Cancel</button>
                <button onClick={runImport} disabled={importing} className={btnPrimaryCls}>
                  {importing ? 'Importing...' : `Confirm Import (${previewRows.length} rows)`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {wipeOpen && (
        <Modal
          open={wipeOpen}
          onClose={() => !wiping && setWipeOpen(false)}
          title="Delete All Data (Keep Only Hospital Profile)"
          maxWidth="max-w-lg"
        >
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/45 text-xs text-[#991B1B] dark:text-[#FCA5A5] space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> This action permanently deletes EVERY record across the entire hospital system.
              </div>
              <p>Consider downloading a Full Backup above first if you might need to recover anything later.</p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs max-h-60 overflow-y-auto pr-1">
              {[
                ['Patients', patients.length],
                ['Doctors', doctorsCount],
                ['Appointments', appointments.length],
                ['OPD Consultations', consultationsCount],
                ['Prescriptions', prescriptions.length],
                ['IPD Admissions', admissionsCount],
                ['Wards & Beds', wardsCount],
                ['Lab Tests Master', labTestsCount],
                ['Lab Orders & Reports', labOrders.length],
                ['Medicine Inventory', medicines.length],
                ['Stock Audit Logs', stockLogsCount],
                ['Patient Documents', documents.length],
                ['Billing & Invoices', invoices.length],
                ['Pharmacy Sales', pharmacySales.length],
                ['Distributors', distributors.length],
                ['Distributor Purchases', pharmacyPurchases.length],
                ['Expenses & Vouchers', expensesCount],
                ['Counter Closings', closingsCount],
                ['Handover Notes', relievingNotesCount],
                ['Alerts & Notifications', notificationsCount],
                ['Extra Staff Profiles', Math.max(0, staffList.length - 1)],
              ].map(([label, count]) => (
                <div key={String(label)} className="border border-[#E2E8F0] dark:border-[#1E293B] rounded-md px-3 py-2 flex items-center justify-between gap-2 bg-[#F8FAFC] dark:bg-[#0F172A]">
                  <span className="text-[#475569] dark:text-[#CBD5E1] truncate">{label}</span>
                  <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">{count}</span>
                </div>
              ))}
            </div>

            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] border-t border-[#E2E8F0] dark:border-[#1E293B] pt-3">
              <strong>Kept safe:</strong> Hospital Profile details (name, logo, address, letterhead &amp; tax settings), your signed-in Admin login, and immutable system compliance audit logs.
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                Type <span className="font-mono text-[#DC2626] dark:text-[#F87171]">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={wipeConfirmText}
                onChange={(e) => setWipeConfirmText(e.target.value)}
                disabled={wiping}
                placeholder="Type DELETE"
                className={inputCls}
                autoFocus
              />
            </div>

            {wipeProgress && (
              <div className="text-xs font-mono text-[#DC2626] dark:text-[#F87171]">{wipeProgress}</div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <button
                type="button"
                disabled={wiping}
                onClick={() => setWipeOpen(false)}
                className={btnSecondaryCls}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={wiping || wipeConfirmText.trim() !== 'DELETE'}
                onClick={handleConfirmWipe}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-40 rounded-lg cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {wiping ? 'Deleting...' : 'Permanently Delete Data'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteDriveBackup)}
        title="Delete Google Drive backup?"
        message={
          confirmDeleteDriveBackup
            ? `Permanently delete "${confirmDeleteDriveBackup.name}" from your Google Drive folder (${DRIVE_BACKUP_FOLDER_NAME})? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete from Drive"
        danger
        onCancel={() => setConfirmDeleteDriveBackup(null)}
        onConfirm={async () => {
          const target = confirmDeleteDriveBackup;
          setConfirmDeleteDriveBackup(null);
          if (!target) return;
          setBusyDriveFileId(target.id);
          try {
            await deleteFileFromDrive(target.id);
            setDriveBackups((prev) => prev.filter((f) => f.id !== target.id));
            onNotify?.(`Deleted "${target.name}" from Google Drive.`);
          } catch (err) {
            onError?.(err instanceof Error ? err.message : 'Failed to delete backup from Google Drive.');
          } finally {
            setBusyDriveFileId(null);
          }
        }}
      />
    </div>
  );
}
