import JSZip from 'jszip';
import { getDriveAccessToken } from './firebase';
import {
  DRIVE_PREFIX,
  DriveAuthError,
  deleteFileFromDrive,
  downloadFileFromDrive,
  extractDriveFileId,
  isDriveStorageRef,
  toDriveStorageRef,
  uploadFileToDrive,
} from './driveVault';
import type { HospitalDocument } from './types';

// Hybrid medical document vault:
// Primary cloud: User's own Google Drive folder ("Shri Lakshmi HMS - Medical Documents") using `gdrive:<fileId>`.
// Local cache: IndexedDB (`medcore_doc_vault`) for instant previews and safe offline/fallback storage.

const DB_NAME = 'medcore_doc_vault';
const STORE_NAME = 'files';
export const MAX_CLOUD_FILE_BYTES = 25 * 1024 * 1024;
export { DRIVE_PREFIX, DriveAuthError, isDriveStorageRef };

export interface UploadFileResult {
  storageRef: string;
  cloudSynced: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface FetchFileResult {
  blob: Blob | null;
  reason?: 'auth-required' | 'missing-cloud' | 'missing-local' | 'error';
  message?: string;
}

export interface DeleteFileResult {
  driveDeleted: boolean;
  driveSkipped?: boolean;
  driveError?: string;
}

export function isCloudStorageRef(storageRef?: string | null): boolean {
  return isDriveStorageRef(storageRef);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveFileBlob(key: string, file: Blob): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(file, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Local doc vault save skipped:', err);
  }
}

async function getLocalBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function deleteLocalBlob(key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

/**
 * Uploads a medical document to the user's Google Drive backup folder
 * and always saves a local IndexedDB copy for instant access or safe fallback.
 */
export async function uploadDocumentFile(
  docId: string,
  file: File,
  patientName?: string
): Promise<UploadFileResult> {
  // Always cache locally immediately under docId as fallback safety.
  await saveFileBlob(docId, file);

  if (file.size > MAX_CLOUD_FILE_BYTES) {
    return {
      storageRef: docId,
      cloudSynced: false,
      errorCode: 'drive/file-too-large',
      errorMessage: 'File exceeds the 25 MB limit; stored locally only.',
    };
  }

  if (!getDriveAccessToken()) {
    return {
      storageRef: docId,
      cloudSynced: false,
      errorCode: 'drive/auth-required',
      errorMessage: 'Google Drive is not connected in this session. Click "Connect Google Drive" to back up files.',
    };
  }

  try {
    const { fileId } = await uploadFileToDrive(
      file,
      file.name,
      file.type || 'application/octet-stream',
      docId,
      patientName
    );
    const driveRef = toDriveStorageRef(fileId);
    // Cache under canonical gdrive:<fileId> key and remove duplicate local key.
    await saveFileBlob(driveRef, file);
    await deleteLocalBlob(docId);
    return { storageRef: driveRef, cloudSynced: true };
  } catch (err) {
    const code = err instanceof DriveAuthError ? err.code : 'drive/upload-failed';
    const message = err instanceof Error ? err.message : 'Google Drive upload failed.';
    console.warn('Google Drive upload failed; keeping local copy:', code, message);
    return {
      storageRef: docId,
      cloudSynced: false,
      errorCode: code,
      errorMessage: message,
    };
  }
}

/**
 * Uploads a previously local-only file (from IndexedDB or ZIP restore) to Google Drive.
 */
export async function syncLocalFileToCloud(
  docId: string,
  currentStorageRef: string | undefined,
  fileName: string,
  fileType: string,
  patientName?: string
): Promise<UploadFileResult> {
  const localKey = currentStorageRef || docId;
  const blob = (await getLocalBlob(localKey)) || (localKey !== docId ? await getLocalBlob(docId) : null);
  if (!blob) {
    return {
      storageRef: localKey,
      cloudSynced: false,
      errorCode: 'local/missing',
      errorMessage: 'Local file copy not found on this device.',
    };
  }
  if (blob.size > MAX_CLOUD_FILE_BYTES) {
    return {
      storageRef: localKey,
      cloudSynced: false,
      errorCode: 'drive/file-too-large',
      errorMessage: 'File exceeds the 25 MB limit.',
    };
  }
  if (!getDriveAccessToken()) {
    return {
      storageRef: localKey,
      cloudSynced: false,
      errorCode: 'drive/auth-required',
      errorMessage: 'Click "Connect Google Drive" first to sync local files.',
    };
  }

  try {
    const { fileId } = await uploadFileToDrive(
      blob,
      fileName || 'document',
      fileType || blob.type || 'application/octet-stream',
      docId,
      patientName
    );
    const driveRef = toDriveStorageRef(fileId);
    await saveFileBlob(driveRef, blob);
    if (localKey !== driveRef) {
      await deleteLocalBlob(localKey);
    }
    if (docId !== driveRef) {
      await deleteLocalBlob(docId);
    }
    return { storageRef: driveRef, cloudSynced: true };
  } catch (err) {
    const code = err instanceof DriveAuthError ? err.code : 'drive/upload-failed';
    const message = err instanceof Error ? err.message : 'Google Drive upload failed.';
    return {
      storageRef: localKey,
      cloudSynced: false,
      errorCode: code,
      errorMessage: message,
    };
  }
}

/**
 * Retrieves a document binary with detailed status so UI can prompt Google Drive reconnection when needed.
 */
export async function fetchFileBlobWithStatus(key: string): Promise<FetchFileResult> {
  if (!key) return { blob: null, reason: 'missing-local', message: 'Missing document reference.' };

  const cached = await getLocalBlob(key);
  if (cached) return { blob: cached };

  if (isDriveStorageRef(key)) {
    if (!getDriveAccessToken()) {
      return {
        blob: null,
        reason: 'auth-required',
        message: 'Connect Google Drive to open or download this backed-up file.',
      };
    }
    try {
      const driveBlob = await downloadFileFromDrive(extractDriveFileId(key));
      await saveFileBlob(key, driveBlob);
      return { blob: driveBlob };
    } catch (err) {
      if (err instanceof DriveAuthError) {
        return { blob: null, reason: 'auth-required', message: err.message };
      }
      return {
        blob: null,
        reason: 'missing-cloud',
        message: err instanceof Error ? err.message : 'Unable to download file from Google Drive.',
      };
    }
  }

  return {
    blob: null,
    reason: 'missing-local',
    message: 'This local-only file is stored on the device where it was uploaded.',
  };
}

/**
 * Retrieves a document binary: checks local IndexedDB cache first, then fetches from Google Drive.
 */
export async function getFileBlob(key: string): Promise<Blob | null> {
  const res = await fetchFileBlobWithStatus(key);
  return res.blob;
}

/**
 * Removes a document binary from both local IndexedDB cache and Google Drive (if synced and connected).
 */
export async function deleteFileBlob(key: string): Promise<DeleteFileResult> {
  if (!key) return { driveDeleted: false, driveSkipped: true };
  await deleteLocalBlob(key);

  if (!isDriveStorageRef(key)) {
    return { driveDeleted: false, driveSkipped: true };
  }

  if (!getDriveAccessToken()) {
    return {
      driveDeleted: false,
      driveSkipped: true,
      driveError: 'Google Drive is not connected, so the Drive copy was kept.',
    };
  }

  try {
    await deleteFileFromDrive(extractDriveFileId(key));
    return { driveDeleted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not delete the Google Drive copy.';
    console.warn('Google Drive delete warning for', key, message);
    return { driveDeleted: false, driveError: message };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function exportDocumentsZip(documents: HospitalDocument[]): Promise<number> {
  const zip = new JSZip();
  const lines = ['FileName,PatientName,PatientId,Category,Size,UploadedBy,UploadedDate,Storage,IncludedBinary'];
  let includedCount = 0;
  for (const d of documents) {
    const key = d.storageRef || d.id;
    const blob = await getFileBlob(key);
    if (blob) {
      const safeFolder = d.patientName.replace(/[^a-zA-Z0-9_-]/g, '_');
      zip.file(`${safeFolder}/${d.fileName}`, blob);
      includedCount++;
    }
    const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    lines.push(
      [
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
  const content = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(content);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ShriLakshmi_Documents_Backup_${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  URL.revokeObjectURL(url);
  return includedCount;
}
