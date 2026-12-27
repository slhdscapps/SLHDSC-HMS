import React, { useMemo, useState } from 'react';
import { Upload, Search, Eye, Download, Trash2, FolderOpen, Archive, Cloud, CloudOff, RefreshCw, HardDrive } from 'lucide-react';
import { HospitalDocument, Patient } from '../../lib/types';
import { exportDocumentsZip, fetchFileBlobWithStatus, isDriveStorageRef } from '../../lib/docVault';
import { DRIVE_FOLDER_NAME } from '../../lib/driveVault';
import {
  Modal,
  ConfirmDialog,
  SectionHeader,
  EmptyState,
  inputCls,
  btnPrimaryCls,
  btnSecondaryCls,
  btnGhostCls,
} from '../ui/Primitives';
import { PatientSearchPicker } from '../ui/PatientSearchPicker';

interface Props {
  documents: HospitalDocument[];
  patients: Patient[];
  onUpload: (patient: Patient, files: FileList, category: string, description: string, tags: string[]) => Promise<void>;
  onDelete: (doc: HospitalDocument) => Promise<void>;
  onSyncToCloud?: (doc: HospitalDocument) => Promise<void>;
  onSyncAllToDrive?: () => Promise<void>;
  driveConnected?: boolean;
  onConnectDrive?: () => Promise<boolean>;
  onOpenPatient: (id: string) => void;
  onNotify?: (message: string) => void;
  onError?: (message: string) => void;
  canCreate: boolean;
  canDelete: boolean;
}

const CATEGORIES = [
  'Previous Medical Reports',
  'Scanned Prescriptions',
  'X-ray / MRI / CT Scans',
  'Blood Test Reports',
  'Insurance Documents',
  'Discharge Summaries',
  'Referral Letters',
];

export function DocumentsView({
  documents,
  patients,
  onUpload,
  onDelete,
  onSyncToCloud,
  onSyncAllToDrive,
  driveConnected = false,
  onConnectDrive,
  onOpenPatient,
  onNotify,
  onError,
  canCreate,
  canDelete,
}: Props) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [patientId, setPatientId] = useState(patients[0]?.id || '');
  const [desc, setDesc] = useState('');
  const [tags, setTags] = useState('');
  const [dragging, setDragging] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<HospitalDocument | null>(null);
  const [preview, setPreview] = useState<{
    name: string;
    url: string;
    type: string;
    isDrive?: boolean;
    needsAuth?: boolean;
    message?: string;
  } | null>(null);

  const localOnlyCount = useMemo(
    () => documents.filter((d) => !isDriveStorageRef(d.storageRef)).length,
    [documents]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return documents;
    const digits = q.replace(/\D/g, '');
    return documents.filter((d) => {
      const pat = patients.find((p) => p.id === d.patientId);
      if (
        d.fileName.toLowerCase().includes(q) ||
        d.patientName.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (d.tags || []).some((t) => t.toLowerCase().includes(q)) ||
        (pat?.patientCode || '').toLowerCase().includes(q) ||
        (pat?.uhid || '').toLowerCase().includes(q) ||
        (pat?.phone || '').toLowerCase().includes(q)
      ) {
        return true;
      }
      if (digits.length >= 2 && [pat?.phone, pat?.altPhone, pat?.whatsapp].some((ph) => (ph || '').replace(/\D/g, '').includes(digits))) {
        return true;
      }
      return false;
    });
  }, [documents, search, patients]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const pat = patients.find((p) => p.id === (patientId || patients[0]?.id));
    if (!pat) return;
    setUploading(true);
    try {
      await onUpload(
        pat,
        files,
        category,
        desc,
        tags.split(',').map((t) => t.trim()).filter(Boolean)
      );
      setDesc('');
      setTags('');
    } finally {
      setUploading(false);
    }
  };

  const handleConnectClick = async () => {
    if (!onConnectDrive) return;
    setConnecting(true);
    try {
      await onConnectDrive();
    } finally {
      setConnecting(false);
    }
  };

  const handleSyncAllClick = async () => {
    if (!onSyncAllToDrive) return;
    setSyncingAll(true);
    try {
      await onSyncAllToDrive();
    } finally {
      setSyncingAll(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Documents & File Management"
        subtitle={`${documents.length} medical documents · Free Google Drive backup with local cache and ZIP export`}
        actions={
          documents.length > 0 ? (
            <button
              disabled={zipping}
              onClick={async () => {
                setZipping(true);
                try {
                  const count = await exportDocumentsZip(documents);
                  onNotify?.(`Exported ZIP backup with ${count} file(s) and CSV manifest.`);
                } finally {
                  setZipping(false);
                }
              }}
              className={btnSecondaryCls}
            >
              <Archive className="w-4 h-4" />
              {zipping ? 'Building ZIP...' : 'Download Backup ZIP'}
            </button>
          ) : undefined
        }
      />

      {/* Google Drive Backup Status & Controls */}
      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${driveConnected ? 'bg-[#DCFCE7] dark:bg-[#15803D]/25 text-[#15803D] dark:text-[#4ADE80]' : 'bg-[#FEF3C7] dark:bg-[#B45309]/25 text-[#B45309] dark:text-[#FBBF24]'}`}>
            <HardDrive className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              {driveConnected ? 'Google Drive backup connected' : 'Google Drive backup not connected in this session'}
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
              {driveConnected
                ? `Files are saved directly to your Google Drive folder "${DRIVE_FOLDER_NAME}" for recovery on any device.`
                : 'Connect Google Drive (free) to automatically back up uploaded reports and recover them on any device.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {!driveConnected && onConnectDrive && (
            <button onClick={handleConnectClick} disabled={connecting} className={btnPrimaryCls}>
              <Cloud className="w-4 h-4" />
              {connecting ? 'Connecting...' : 'Connect Google Drive'}
            </button>
          )}
          {driveConnected && localOnlyCount > 0 && onSyncAllToDrive && (
            <button onClick={handleSyncAllClick} disabled={syncingAll} className={btnSecondaryCls}>
              <RefreshCw className={`w-4 h-4 ${syncingAll ? 'animate-spin' : ''}`} />
              {syncingAll ? 'Syncing...' : `Sync All Local (${localOnlyCount})`}
            </button>
          )}
        </div>
      </div>

      {canCreate && patients.length > 0 && (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`bg-white dark:bg-[#111827] border-2 border-dashed rounded-xl p-6 transition-colors ${
            dragging ? 'border-[#0F766E] bg-[#0F766E]/[0.03]' : 'border-[#CBD5E1] dark:border-[#334155]'
          }`}
        >
          <div className="grid sm:grid-cols-4 gap-3 mb-4">
            <PatientSearchPicker
              patients={patients}
              value={patientId || patients[0]?.id || ''}
              onChange={setPatientId}
              variant="compact"
              placeholder="Search patient name, phone, ID..."
            />
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags (comma-separated)" className={inputCls} />
            <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Brief description" className={inputCls} />
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Drag and drop PDFs, X-ray images (JPG/PNG), or Word documents (up to 25 MB) — backed up directly to Google Drive when connected.
            </p>
            <label className={`${btnPrimaryCls} ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
              <Upload className="w-4 h-4" /> {uploading ? 'Uploading...' : 'Choose Files'}
              <input type="file" multiple disabled={uploading} className="hidden" onChange={(e) => { handleFiles(e.target.files); e.target.value = ''; }} />
            </label>
          </div>
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by file name, patient, category, or tag..." className={`${inputCls} pl-9`} />
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<FolderOpen className="w-5 h-5" />} title="No documents uploaded" description="Upload patient scans, reports, prescriptions, and insurance files above." />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2.5 px-5 font-medium">File</th>
                  <th className="py-2.5 px-4 font-medium">Patient</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium">Size · Date</th>
                  <th className="py-2.5 px-4 font-medium">Backup</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const inDrive = isDriveStorageRef(d.storageRef);
                  const isBusy = busyDocId === d.id;
                  return (
                  <tr key={d.id} className="border-b border-[#F1F5F9] dark:border-[#1E293B] last:border-b-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]">
                    <td className="py-3 px-5">
                      <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{d.fileName}</div>
                      {d.description && <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate max-w-[240px]">{d.description}</div>}
                    </td>
                    <td className="py-3 px-4">
                      <button onClick={() => onOpenPatient(d.patientId)} className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer">
                        {d.patientName}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">{d.category}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">{d.fileSizeLabel || '-'} · {d.uploadedDate}</td>
                    <td className="py-3 px-4">
                      {inDrive ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
                          <Cloud className="w-3.5 h-3.5" /> Google Drive
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                          <CloudOff className="w-3.5 h-3.5" /> Local only
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {!inDrive && onSyncToCloud && (
                          <button
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyDocId(d.id);
                              try {
                                await onSyncToCloud(d);
                              } finally {
                                setBusyDocId(null);
                              }
                            }}
                            className={btnGhostCls}
                            title="Back up local copy to Google Drive"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} /> Sync
                          </button>
                        )}
                        <button
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyDocId(d.id);
                            try {
                              const res = await fetchFileBlobWithStatus(d.storageRef || d.id);
                              setPreview({
                                name: d.fileName,
                                url: res.blob ? URL.createObjectURL(res.blob) : '',
                                type: d.fileType,
                                isDrive: inDrive,
                                needsAuth: res.reason === 'auth-required',
                                message: res.message,
                              });
                            } finally {
                              setBusyDocId(null);
                            }
                          }}
                          className={btnGhostCls}
                        >
                          <Eye className="w-3.5 h-3.5" /> Preview
                        </button>
                        <button
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyDocId(d.id);
                            try {
                              const res = await fetchFileBlobWithStatus(d.storageRef || d.id);
                              if (!res.blob) {
                                onError?.(res.message || 'Could not download this file.');
                                return;
                              }
                              const url = URL.createObjectURL(res.blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = d.fileName;
                              a.click();
                              URL.revokeObjectURL(url);
                            } finally {
                              setBusyDocId(null);
                            }
                          }}
                          className={btnGhostCls}
                        >
                          <Download className="w-3.5 h-3.5" /> Download
                        </button>
                        {canDelete && (
                          <button
                            onClick={() => setConfirmDeleteDoc(d)}
                            className="p-1.5 text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded cursor-pointer"
                            aria-label={`Delete ${d.fileName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      <Modal open={Boolean(preview)} onClose={() => { if (preview?.url) URL.revokeObjectURL(preview.url); setPreview(null); }} title={preview?.name || 'Document Preview'} maxWidth="max-w-3xl">
        {preview?.url ? (
          preview.type.startsWith('image/') ? (
            <img src={preview.url} alt={preview.name} className="max-h-[65vh] mx-auto rounded-lg" />
          ) : (
            <iframe src={preview.url} title={preview.name} className="w-full h-[65vh] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg" />
          )
        ) : (
          <div className="text-center py-8 space-y-3">
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
              {preview?.message ||
                (preview?.isDrive
                  ? 'Connect Google Drive to load this backed-up file.'
                  : 'Preview file is stored on the uploading device. Sync it to Google Drive from that device for multi-device access.')}
            </p>
            {preview?.needsAuth && onConnectDrive && (
              <button onClick={handleConnectClick} disabled={connecting} className={btnPrimaryCls}>
                <Cloud className="w-4 h-4" />
                {connecting ? 'Connecting...' : 'Connect Google Drive'}
              </button>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeleteDoc)}
        title="Delete document?"
        message={
          confirmDeleteDoc
            ? isDriveStorageRef(confirmDeleteDoc.storageRef)
              ? driveConnected
                ? `Delete "${confirmDeleteDoc.fileName}"? This will remove the record from the hospital app and permanently delete the backed-up file from your Google Drive folder.`
                : `Delete "${confirmDeleteDoc.fileName}"? This removes the record from the hospital app. Connect Google Drive first if you also want its Google Drive copy deleted.`
              : `Delete "${confirmDeleteDoc.fileName}" from the hospital app and this device?`
            : ''
        }
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDeleteDoc(null)}
        onConfirm={async () => {
          const target = confirmDeleteDoc;
          setConfirmDeleteDoc(null);
          if (!target) return;
          await onDelete(target);
        }}
      />
    </div>
  );
}
