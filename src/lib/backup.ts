import JSZip from 'jszip';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db, getDriveAccessToken, serverTimestamp, todayStr } from './firebase';
import { saveSetting } from './dataService';
import { getFileBlob, isDriveStorageRef, saveFileBlob } from './docVault';
import { uploadBackupArchiveToDrive } from './driveVault';
import type { HospitalDocument } from './types';

export const BACKUP_APP_ID = 'ShriLakshmiHMS';
export const BACKUP_VERSION = 2;

export interface CollectionSpec {
  name: string;
  label: string;
  mode: 'standard' | 'noCreatedAt' | 'noUpdatedAt' | 'immutable' | 'audit' | 'setting';
  allowedKeys: string[];
  adminOnly?: boolean;
}

// Mirrors firestore.rules validation blueprints across ALL 26 hospital collections
// so backups capture every field and restores never fail on unknown keys.
export const BACKUP_COLLECTIONS: CollectionSpec[] = [
  {
    name: 'patients',
    label: 'Patients',
    mode: 'standard',
    allowedKeys: [
      'patientCode', 'uhid', 'fullName', 'age', 'dob', 'gender', 'phone', 'altPhone',
      'whatsapp', 'email', 'address', 'city', 'state', 'pinCode', 'bloodGroup',
      'emergencyContact', 'guardianName', 'category', 'insuranceProvider',
      'insurancePolicyNo', 'medicalHistory', 'allergies', 'existingConditions',
      'registrationDate', 'status', 'mergedIntoId', 'createdByName',
    ],
  },
  {
    name: 'doctors',
    label: 'Doctors',
    mode: 'standard',
    allowedKeys: [
      'doctorCode', 'name', 'photoUrl', 'specialization', 'qualifications',
      'regNumber', 'department', 'phone', 'email', 'fee', 'availableDays',
      'timings', 'leaveStatus', 'status',
    ],
  },
  {
    name: 'appointments',
    label: 'Appointments',
    mode: 'standard',
    allowedKeys: [
      'appointmentNo', 'tokenNo', 'patientId', 'patientName', 'patientCode',
      'doctorId', 'doctorName', 'department', 'date', 'timeSlot', 'visitType',
      'status', 'fee', 'discount', 'discountType', 'discountValue',
      'opDiscount', 'labDiscount', 'procBedDiscount', 'paidAmount', 'balanceDue',
      'paymentMode', 'paymentStatus', 'splitPayments', 'followUpDate',
      'followUpCallDone', 'followUpCallCompletedAt', 'followUpCallBy',
      'followUpCallRemarks', 'isValidOp', 'validOpRefNo', 'remarks', 'notes',
    ],
  },
  {
    name: 'consultations',
    label: 'OPD Consultations',
    mode: 'standard',
    allowedKeys: [
      'patientId', 'patientName', 'doctorId', 'doctorName', 'appointmentId',
      'date', 'vitals', 'symptoms', 'diagnosis', 'clinicalNotes',
      'treatmentPlan', 'followUpDate',
    ],
  },
  {
    name: 'prescriptions',
    label: 'Prescriptions',
    mode: 'standard',
    allowedKeys: [
      'rxNumber', 'patientId', 'patientName', 'patientCode', 'doctorId',
      'doctorName', 'doctorQualifications', 'doctorRegNo', 'consultationId',
      'date', 'symptoms', 'diagnosis', 'medicines', 'labTestsRecommended',
      'instructions', 'followUpDate', 'followUpCallDone', 'followUpCallCompletedAt',
      'followUpCallBy', 'followUpCallRemarks', 'revisionCount', 'revisions',
    ],
  },
  {
    name: 'wards',
    label: 'Wards & Beds',
    mode: 'noCreatedAt',
    allowedKeys: [
      'wardName', 'wardType', 'floor', 'roomNo', 'bedNo', 'dailyRate',
      'status', 'patientId', 'patientName', 'admissionId',
    ],
  },
  {
    name: 'admissions',
    label: 'IPD Admissions',
    mode: 'standard',
    allowedKeys: [
      'admissionNo', 'patientId', 'patientName', 'doctorId', 'doctorName',
      'wardId', 'wardName', 'bedNo', 'admissionDate', 'dischargeDate',
      'diagnosis', 'nursingNotes', 'treatmentSummary', 'dischargeSummary',
      'marLog', 'depositAmount', 'dailyCharges', 'status',
    ],
  },
  {
    name: 'medicines',
    label: 'Pharmacy Inventory',
    mode: 'standard',
    allowedKeys: [
      'medicineCode', 'name', 'genericName', 'brandName', 'composition',
      'category', 'manufacturer', 'mfgDate', 'strength', 'dosageForm', 'pack', 'unit', 'hsnCode',
      'gstPercent', 'barcode', 'rackNo', 'boxNumber', 'minStock', 'reorderQty', 'batchNo',
      'expiryDate', 'purchasePrice', 'discountPercent', 'adjustedRate', 'marginPercent',
      'mrp', 'sellingPrice', 'stockQty', 'freeQty', 'looseQty',
      'preferredSupplierId', 'preferredSupplierName',
    ],
  },
  {
    name: 'distributors',
    label: 'Distributors',
    mode: 'standard',
    allowedKeys: [
      'distributorCode', 'companyName', 'contactPerson', 'phone', 'email',
      'address', 'gstin', 'drugLicenseNo', 'state', 'pinCode', 'paymentTerms',
      'openingBalance', 'currentBalance', 'distributorType', 'supplyNotes', 'status',
    ],
  },
  {
    name: 'pharmacyPurchases',
    label: 'Pharmacy Purchases',
    mode: 'standard',
    allowedKeys: [
      'poNumber', 'invoiceNo', 'invoiceDate', 'supplierId', 'supplierName',
      'items', 'subtotal', 'discount', 'discountType', 'discountValue',
      'gstAmount', 'totalAmount', 'paidAmount', 'paymentStatus', 'remarks', 'status',
    ],
  },
  {
    name: 'pharmacySales',
    label: 'Pharmacy Sales',
    mode: 'standard',
    allowedKeys: [
      'invoiceNo', 'patientId', 'patientName', 'prescriptionId', 'items',
      'subtotal', 'discount', 'discountType', 'discountValue', 'gstAmount',
      'totalAmount', 'paidAmount', 'paymentMode', 'splitPayments',
      'paymentStatus', 'billingStaff', 'saleDate', 'saleTime', 'saleTimeMs',
      'returnReason', 'status',
    ],
  },
  {
    name: 'labTests',
    label: 'Lab Test Master',
    mode: 'standard',
    allowedKeys: [
      'testCode', 'name', 'category', 'sampleType', 'specimenReq',
      'department', 'price', 'processingTime', 'parameters', 'instructions',
      'status',
    ],
  },
  {
    name: 'labOrders',
    label: 'Lab Orders & Reports',
    mode: 'standard',
    allowedKeys: [
      'orderNo', 'patientId', 'patientName', 'doctorId', 'doctorName',
      'appointmentId', 'testId', 'testName', 'category', 'sampleType',
      'sampleBarcode', 'collectionDate', 'collectedBy', 'priority',
      'clinicalNotes', 'sampleStatus', 'rejectionReason', 'reportStatus',
      'parameters', 'hasCritical', 'remarks', 'technicianName', 'verifiedBy',
      'price', 'paymentStatus', 'paymentMode', 'orderedDate',
    ],
  },
  {
    name: 'invoices',
    label: 'Billing & Invoices',
    mode: 'standard',
    allowedKeys: [
      'invoiceNo', 'patientId', 'patientName', 'category', 'items', 'subtotal',
      'discount', 'discountType', 'discountValue', 'gstAmount', 'depositApplied',
      'totalAmount', 'paidAmount', 'balanceDue', 'paymentMode', 'splitPayments',
      'paymentStatus', 'paymentHistory', 'cashierName', 'notes', 'date',
    ],
  },
  {
    name: 'expenses',
    label: 'Hospital & Pharmacy Expenses',
    mode: 'standard',
    allowedKeys: [
      'voucherNo', 'date', 'category', 'description', 'vendor', 'amount',
      'paymentMode', 'referenceNo', 'paidBy', 'notes', 'counterType', 'entryType',
    ],
  },
  {
    name: 'pharmacyCounterClosings',
    label: 'Pharmacy Counter Closings',
    mode: 'immutable',
    allowedKeys: [
      'closingNo', 'date', 'closedAtStr', 'closedAtMs', 'closedBy', 'collectedBy',
      'openingFloat', 'cashSalesIn', 'phonePeSalesIn', 'cumCashSalesToday', 'cumPhonePeSalesToday',
      'cumExpOutToday', 'cumChangeInToday', 'cumDistCashOutToday', 'cumDistUpiOutToday',
      'oldDueCashIn', 'expensesOut', 'expensesChangeIn', 'distCashOut', 'distDigitalOut', 'returnsOut',
      'expectedCash', 'collectedCash', 'remainingFloat', 'phonePeTotal', 'remarks',
    ],
  },
  {
    name: 'hospitalCounterClosings',
    label: 'Hospital Counter Closings',
    mode: 'immutable',
    allowedKeys: [
      'closingNo', 'date', 'closedAtStr', 'closedAtMs', 'closedBy', 'collectedBy',
      'openingFloat', 'opCashIn', 'opDigitalIn', 'labCashIn', 'labDigitalIn',
      'procBedCashIn', 'procBedDigitalIn', 'expensesCashOut', 'expensesDigitalOut',
      'changeInCashIn', 'changeInDigitalIn',
      'cumOpCashToday', 'cumOpDigitalToday', 'cumLabCashToday', 'cumLabDigitalToday',
      'cumProcBedCashToday', 'cumProcBedDigitalToday', 'cumHospitalExpCashToday', 'cumHospitalExpDigitalToday',
      'cumHospitalChangeInCashToday', 'cumHospitalChangeInDigitalToday',
      'expectedCash', 'collectedCash', 'remainingFloat', 'digitalTotal', 'remarks',
    ],
  },
  {
    name: 'relievingNotes',
    label: 'Shift Handover / Relieving Notes',
    mode: 'standard',
    allowedKeys: [
      'noteNo', 'date', 'timeStr', 'portal', 'shiftType', 'givenByStaffName',
      'relievedToStaffName', 'department', 'notes', 'pendingTasks',
      'cashHandover', 'whatsappShared', 'createdAtMs',
    ],
  },
  {
    name: 'documents',
    label: 'Document Metadata',
    mode: 'noUpdatedAt',
    allowedKeys: [
      'patientId', 'patientName', 'fileName', 'category', 'tags',
      'description', 'fileType', 'fileSizeLabel', 'storageRef',
      'uploadedBy', 'uploadedDate', 'archived',
    ],
  },
  {
    name: 'staff',
    label: 'Staff Accounts',
    mode: 'standard',
    allowedKeys: [
      'uid', 'name', 'email', 'role', 'department', 'phone', 'active',
      'twoFactorEnabled', 'permissions', 'lastLoginAt',
    ],
  },
  {
    name: 'roles',
    label: 'Role Templates',
    mode: 'noCreatedAt',
    allowedKeys: ['roleName', 'description', 'permissions', 'isSystem'],
  },
  {
    name: 'staffInvites',
    label: 'Staff Email Invites',
    mode: 'standard',
    allowedKeys: [
      'email', 'name', 'role', 'department', 'phone', 'twoFactorEnabled',
      'permissions', 'status',
    ],
    adminOnly: true,
  },
  {
    name: 'stockLogs',
    label: 'Pharmacy Stock Logs',
    mode: 'immutable',
    allowedKeys: [
      'medicineId', 'medicineName', 'batchNo', 'actionType', 'previousQty',
      'changeQty', 'newQty', 'reason', 'actorName', 'dateStr',
    ],
  },
  {
    name: 'notifications',
    label: 'Notifications',
    mode: 'noUpdatedAt',
    allowedKeys: [
      'type', 'title', 'message', 'severity', 'targetModule', 'read', 'dateStr',
    ],
  },
  {
    name: 'auditLogs',
    label: 'Audit Logs',
    mode: 'audit',
    allowedKeys: [
      'actorUid', 'actorName', 'actorEmail', 'actorRole', 'action',
      'module', 'recordId', 'summary', 'timestampStr',
    ],
    adminOnly: true,
  },
  {
    name: 'settings',
    label: 'System Settings & Hospital Profile',
    mode: 'setting',
    allowedKeys: ['key', 'data'],
  },
];

export interface BackupPayload {
  app: string;
  version: number;
  hospitalName: string;
  createdAtIso: string;
  createdAtLocal?: string;
  dateStr: string;
  createdByName: string;
  createdByEmail: string;
  totalRecords: number;
  collectionCounts?: Record<string, number>;
  driveConnectedAtBackup?: boolean;
  localPrefs?: Record<string, string>;
  collections: Record<string, Record<string, unknown>[]>;
}

export interface ParsedBackup {
  payload: BackupPayload;
  zipFiles?: Record<string, Blob>;
  fileName: string;
}

export interface RestoreSummary {
  created: number;
  updated: number;
  skipped: number;
  filesRestored: number;
  errors: string[];
}

export interface ZipBackupResult {
  payload: BackupPayload;
  filesIncluded: number;
  filesMissing: number;
  fileName: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderUrl?: string;
}

const LOCAL_PREF_PREFIXES = ['slhdsc_', 'pharmacy_pending_', 'medcore_theme', 'slh_theme'];

function collectLocalPrefs(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (LOCAL_PREF_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        const val = window.localStorage.getItem(k);
        if (val !== null) out[k] = val;
      }
    }
  } catch {
    // ignore storage errors
  }
  return out;
}

function restoreLocalPrefs(prefs?: Record<string, string>): void {
  if (!prefs || typeof prefs !== 'object') return;
  try {
    Object.entries(prefs).forEach(([k, v]) => {
      if (typeof v === 'string' && LOCAL_PREF_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        window.localStorage.setItem(k, v);
      }
    });
  } catch {
    // ignore storage errors
  }
}

function stripFirestoreValues(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(stripFirestoreValues);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        return (obj.toDate() as Date).toISOString();
      } catch {
        return '';
      }
    }
    if ('seconds' in obj && 'nanoseconds' in obj && Object.keys(obj).length === 2) {
      const ms = Number(obj.seconds) * 1000;
      return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = stripFirestoreValues(v);
    }
    return out;
  }
  return value;
}

/**
 * Fetches 100% of records in a Firestore collection using deterministic documentId() pagination
 * so large hospitals never hit a silent 1,000-record cutoff during full backup.
 */
async function fetchAllCollectionPaginated(
  colName: string,
  pageSize = 500,
  onPage?: (countSoFar: number) => void
): Promise<Record<string, unknown>[]> {
  if (!auth.currentUser) return [];
  const results: Record<string, unknown>[] = [];
  let lastDoc: QueryDocumentSnapshot | null = null;
  const colRef = collection(db, colName);

  while (true) {
    const q: Query<DocumentData> = lastDoc
      ? query(colRef, orderBy(documentId()), startAfter(lastDoc), limit(pageSize))
      : query(colRef, orderBy(documentId()), limit(pageSize));
    const snap = await getDocs(q);
    if (snap.empty) break;
    snap.docs.forEach((d: QueryDocumentSnapshot<DocumentData>) => {
      results.push({ id: d.id, ...(d.data() as Record<string, unknown>) });
    });
    onPage?.(results.length);
    if (snap.size < pageSize) break;
    lastDoc = snap.docs[snap.docs.length - 1];
  }
  return results;
}

function formatLocalTimestampDisplay(date: Date): string {
  return date.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function backupTimestampSlug(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${y}-${m}-${d}_${hh}-${mm}-${ss}`;
}

export async function buildBackupPayload(
  createdByName: string,
  createdByEmail: string,
  isAdmin: boolean,
  onProgress?: (msg: string) => void
): Promise<BackupPayload> {
  const collections: Record<string, Record<string, unknown>[]> = {};
  const collectionCounts: Record<string, number> = {};
  let totalRecords = 0;

  for (const spec of BACKUP_COLLECTIONS) {
    if (spec.adminOnly && !isAdmin) continue;
    onProgress?.(`Reading ${spec.label}...`);
    const rows = await fetchAllCollectionPaginated(spec.name, 500, (n) => {
      if (n > 500) onProgress?.(`Reading ${spec.label} (${n} records)...`);
    });
    const cleaned = rows.map((row) => stripFirestoreValues(row) as Record<string, unknown>);
    collections[spec.name] = cleaned;
    collectionCounts[spec.name] = cleaned.length;
    totalRecords += cleaned.length;
  }

  const now = new Date();
  return {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    hospitalName: 'Shri Lakshmi Hospital & Diabetes Specialty Center',
    createdAtIso: now.toISOString(),
    createdAtLocal: formatLocalTimestampDisplay(now),
    dateStr: todayStr(),
    createdByName,
    createdByEmail,
    totalRecords,
    collectionCounts,
    driveConnectedAtBackup: Boolean(getDriveAccessToken()),
    localPrefs: collectLocalPrefs(),
    collections,
  };
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadFullBackupJson(
  createdByName: string,
  createdByEmail: string,
  isAdmin: boolean,
  onProgress?: (msg: string) => void
): Promise<BackupPayload> {
  const payload = await buildBackupPayload(createdByName, createdByEmail, isAdmin, onProgress);
  const fileName = `ShriLakshmi_FULL_BACKUP_${backupTimestampSlug(new Date(payload.createdAtIso))}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, fileName);
  if (isAdmin) {
    await saveSetting('last-backup', {
      dateStr: payload.dateStr,
      iso: payload.createdAtIso,
      localDisplay: payload.createdAtLocal,
      format: 'JSON',
      totalRecords: payload.totalRecords,
      collectionsCount: Object.keys(payload.collections).length,
      byName: createdByName,
      fileName,
    });
  }
  return payload;
}

async function buildFullBackupZipBlob(
  createdByName: string,
  createdByEmail: string,
  isAdmin: boolean,
  onProgress?: (msg: string) => void
): Promise<{ content: Blob; payload: BackupPayload; filesIncluded: number; filesMissing: number; fileName: string }> {
  const payload = await buildBackupPayload(createdByName, createdByEmail, isAdmin, onProgress);
  const zip = new JSZip();
  zip.file('backup.json', JSON.stringify(payload, null, 2));

  // Add a human-readable CSV table of record counts per collection for quick verification.
  const summaryLines = ['CollectionKey,Label,RecordCount'];
  for (const spec of BACKUP_COLLECTIONS) {
    const count = payload.collectionCounts?.[spec.name];
    if (count === undefined) continue;
    summaryLines.push(`"${spec.name}","${spec.label.replace(/"/g, '""')}",${count}`);
  }
  zip.file('collections_summary.csv', summaryLines.join('\n'));

  const docs = (payload.collections.documents || []) as unknown as HospitalDocument[];
  const lines = ['Id,FileName,PatientName,PatientId,Category,Size,UploadedBy,UploadedDate,Storage,IncludedBinary'];
  let filesIncluded = 0;
  let filesMissing = 0;

  if (docs.length > 0) {
    onProgress?.(`Packaging medical files (0/${docs.length})...`);
  }
  for (let i = 0; i < docs.length; i += 1) {
    const d = docs[i];
    onProgress?.(`Packaging medical files (${i + 1}/${docs.length}): ${d.fileName}`);
    const storageKey = d.storageRef || d.id;
    const blob = await getFileBlob(storageKey);
    if (blob) {
      const safeFile = (d.fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
      zip.file(`documents/${encodeURIComponent(storageKey)}__${safeFile}`, blob);
      filesIncluded++;
    } else {
      filesMissing++;
    }
    const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    lines.push(
      [
        esc(d.id),
        esc(d.fileName),
        esc(d.patientName),
        esc(d.patientId),
        esc(d.category),
        esc(d.fileSizeLabel || ''),
        esc(d.uploadedBy),
        esc(d.uploadedDate),
        isDriveStorageRef(d.storageRef) ? 'Google Drive' : 'Local',
        blob ? 'Yes' : 'No',
      ].join(',')
    );
  }
  zip.file('documents_manifest.csv', lines.join('\n'));
  zip.file(
    'README_RECOVERY.txt',
    [
      'Shri Lakshmi Hospital & Diabetes Specialty Center — COMPLETE FULL BACKUP ARCHIVE',
      `Snapshot Taken (Local): ${payload.createdAtLocal}`,
      `Snapshot Taken (ISO):   ${payload.createdAtIso}`,
      `Created By:             ${createdByName} (${createdByEmail})`,
      `Collections Included:   ${Object.keys(payload.collections).length}`,
      `Total Database Records: ${payload.totalRecords}`,
      `Medical Files Included: ${filesIncluded} / ${docs.length}`,
      ...(filesMissing > 0
        ? [
            `Medical Files Missing:  ${filesMissing} (connect Google Drive before downloading if files are stored in Drive, or run backup from the uploading device for local-only files)`,
          ]
        : []),
      '',
      'WHAT IS INSIDE THIS SINGLE FILE:',
      '- backup.json: All patients, doctors, appointments, OPD/IPD, prescriptions, pharmacy inventory, distributors, purchases, sales, lab master & orders, invoices, expenses, counter closings, handover/relieving notes, staff, roles, invites, stock logs, notifications, audit logs, hospital profile/settings, document metadata, and local counter preferences.',
      '- documents/: Actual uploaded PDFs, X-rays, scans, prescriptions, and photos fetched from local cache and Google Drive.',
      '- collections_summary.csv & documents_manifest.csv: Human-readable inventory of everything captured.',
      '',
      'HOW TO RESTORE IF THE APP IS EVER CORRUPTED OR RESET:',
      '1. Open Shri Lakshmi HMS and sign in as Hospital Admin.',
      '2. Go to Import / Export -> Complete Full Backup & One-File Recovery.',
      '3. Click "Choose Backup File" (or pick directly from Google Drive Saved Backups).',
      '4. Select "Merge Missing Only" (safe recovery) or "Full Restore (Overwrite Existing)", then click Restore.',
    ].join('\n')
  );

  onProgress?.('Compressing complete backup archive...');
  const content = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const fileName = `ShriLakshmi_FULL_BACKUP_${backupTimestampSlug(new Date(payload.createdAtIso))}.zip`;
  return { content, payload, filesIncluded, filesMissing, fileName };
}

export async function downloadFullBackupZip(
  createdByName: string,
  createdByEmail: string,
  isAdmin: boolean,
  onProgress?: (msg: string) => void
): Promise<ZipBackupResult> {
  const { content, payload, filesIncluded, filesMissing, fileName } = await buildFullBackupZipBlob(
    createdByName,
    createdByEmail,
    isAdmin,
    onProgress
  );
  triggerDownload(content, fileName);

  if (isAdmin) {
    await saveSetting('last-backup', {
      dateStr: payload.dateStr,
      iso: payload.createdAtIso,
      localDisplay: payload.createdAtLocal,
      format: 'ZIP',
      destination: 'Computer',
      totalRecords: payload.totalRecords,
      collectionsCount: Object.keys(payload.collections).length,
      filesIncluded,
      filesMissing,
      byName: createdByName,
      fileName,
    });
  }
  return { payload, filesIncluded, filesMissing, fileName };
}

export async function saveFullBackupToDrive(
  createdByName: string,
  createdByEmail: string,
  isAdmin: boolean,
  onProgress?: (msg: string) => void
): Promise<ZipBackupResult> {
  const { content, payload, filesIncluded, filesMissing, fileName } = await buildFullBackupZipBlob(
    createdByName,
    createdByEmail,
    isAdmin,
    onProgress
  );
  onProgress?.('Uploading complete backup archive to Google Drive...');
  const uploaded = await uploadBackupArchiveToDrive(content, fileName, payload.totalRecords);

  if (isAdmin) {
    await saveSetting('last-backup', {
      dateStr: payload.dateStr,
      iso: payload.createdAtIso,
      localDisplay: payload.createdAtLocal,
      format: 'ZIP',
      destination: 'Google Drive',
      driveFileId: uploaded.fileId,
      ...(uploaded.webViewLink ? { driveWebViewLink: uploaded.webViewLink } : {}),
      driveFolderUrl: uploaded.folderUrl,
      totalRecords: payload.totalRecords,
      collectionsCount: Object.keys(payload.collections).length,
      filesIncluded,
      filesMissing,
      byName: createdByName,
      fileName,
    });
  }
  return {
    payload,
    filesIncluded,
    filesMissing,
    fileName,
    driveFileId: uploaded.fileId,
    driveWebViewLink: uploaded.webViewLink,
    driveFolderUrl: uploaded.folderUrl,
  };
}

export async function parseBackupFile(file: File): Promise<ParsedBackup> {
  let rawJson = '';
  let zipFiles: Record<string, Blob> | undefined;

  if (file.name.toLowerCase().endsWith('.zip')) {
    const zip = await JSZip.loadAsync(file);
    const jsonEntry = zip.file('backup.json');
    if (!jsonEntry) {
      throw new Error('This ZIP file does not contain backup.json.');
    }
    rawJson = await jsonEntry.async('text');
    zipFiles = {};
    const docEntries = Object.values(zip.files).filter((f) => !f.dir && f.name.startsWith('documents/'));
    for (const entry of docEntries) {
      const base = entry.name.slice('documents/'.length);
      const sep = base.indexOf('__');
      const rawKey = sep > 0 ? base.slice(0, sep) : base;
      let key = rawKey;
      try {
        key = decodeURIComponent(rawKey);
      } catch {
        key = rawKey;
      }
      zipFiles[key] = await entry.async('blob');
    }
  } else {
    rawJson = await file.text();
  }

  let parsed: BackupPayload;
  try {
    parsed = JSON.parse(rawJson) as BackupPayload;
  } catch {
    throw new Error('Invalid JSON format. Please choose a valid hospital backup file.');
  }

  if (!parsed || parsed.app !== BACKUP_APP_ID || typeof parsed.collections !== 'object') {
    throw new Error('Unrecognized backup file. Please select a backup exported from Shri Lakshmi Hospital.');
  }

  return { payload: parsed, zipFiles, fileName: file.name };
}

function sanitizeFields(raw: Record<string, unknown>, allowedKeys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (key in raw && raw[key] !== undefined) {
      out[key] = stripFirestoreValues(raw[key]);
    }
  }
  return out;
}

export async function restoreFromBackup(
  parsed: ParsedBackup,
  mode: 'merge' | 'overwrite',
  onProgress?: (msg: string) => void
): Promise<RestoreSummary> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('You must be signed in as an Admin to restore a backup.');

  const summary: RestoreSummary = {
    created: 0,
    updated: 0,
    skipped: 0,
    filesRestored: 0,
    errors: [],
  };

  for (const spec of BACKUP_COLLECTIONS) {
    const records = parsed.payload.collections[spec.name];
    if (!Array.isArray(records) || records.length === 0) continue;

    onProgress?.(`Restoring ${spec.label} (${records.length})...`);
    for (const row of records) {
      const id = typeof row.id === 'string' ? row.id.trim() : '';
      if (!id) {
        summary.skipped++;
        continue;
      }

      // Skip restoring the last-backup pointer so live backup history stays accurate.
      if (spec.name === 'settings' && id === 'last-backup') {
        summary.skipped++;
        continue;
      }

      const data = sanitizeFields(row, spec.allowedKeys);
      const ref = doc(db, spec.name, id);

      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          if (mode === 'merge' || spec.mode === 'immutable' || spec.mode === 'audit' || spec.mode === 'noUpdatedAt') {
            summary.skipped++;
            continue;
          }
          if (spec.mode === 'setting') {
            await setDoc(ref, {
              key: String(data.key || id),
              data: (data.data && typeof data.data === 'object' ? data.data : {}) as Record<string, unknown>,
              updatedBy: uid,
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(ref, {
              ...data,
              updatedAt: serverTimestamp(),
            });
          }
          summary.updated++;
        } else {
          if (spec.mode === 'setting') {
            await setDoc(ref, {
              key: String(data.key || id),
              data: (data.data && typeof data.data === 'object' ? data.data : {}) as Record<string, unknown>,
              updatedBy: uid,
              updatedAt: serverTimestamp(),
            });
          } else if (spec.mode === 'audit') {
            await setDoc(ref, {
              ...data,
              createdAt: serverTimestamp(),
            });
          } else if (spec.mode === 'immutable' || spec.mode === 'noUpdatedAt') {
            await setDoc(ref, {
              ...data,
              createdBy: uid,
              createdAt: serverTimestamp(),
            });
          } else if (spec.mode === 'noCreatedAt') {
            await setDoc(ref, {
              ...data,
              createdBy: uid,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ...data,
              createdBy: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          summary.created++;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Write failed';
        if (summary.errors.length < 8) {
          summary.errors.push(`${spec.name}/${id}: ${msg}`);
        }
        summary.skipped++;
      }
    }
  }

  // Restore saved local preferences (theme, pending counter adjustments).
  if (parsed.payload.localPrefs) {
    restoreLocalPrefs(parsed.payload.localPrefs);
  }

  // Restore embedded document binaries into local IndexedDB cache so previews work immediately
  // and local-only files can be synced to Google Drive once connected.
  if (parsed.zipFiles) {
    onProgress?.('Restoring uploaded document files...');
    for (const [key, blob] of Object.entries(parsed.zipFiles)) {
      await saveFileBlob(key, blob);
      summary.filesRestored++;
    }
  }

  return summary;
}
