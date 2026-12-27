import { clearDriveAccessToken, getDriveAccessToken } from './firebase';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
export const DRIVE_FOLDER_NAME = 'Shri Lakshmi HMS - Medical Documents';
export const DRIVE_BACKUP_FOLDER_NAME = 'Shri Lakshmi HMS - Full Backups';
export const DRIVE_PREFIX = 'gdrive:';

const cachedFolders = new Map<string, { id: string; token: string }>();

export interface DriveBackupEntry {
  id: string;
  name: string;
  size: number;
  modifiedTime: string;
  webViewLink?: string;
}

export class DriveAuthError extends Error {
  code: string;
  constructor(message = 'Google Drive is not connected in this session. Click "Connect Google Drive" to continue.', code = 'drive/auth-required') {
    super(message);
    this.name = 'DriveAuthError';
    this.code = code;
  }
}

export function isDriveStorageRef(storageRef?: string | null): boolean {
  return Boolean(storageRef && storageRef.startsWith(DRIVE_PREFIX));
}

export function extractDriveFileId(storageRef: string): string {
  return storageRef.startsWith(DRIVE_PREFIX) ? storageRef.slice(DRIVE_PREFIX.length) : storageRef;
}

export function toDriveStorageRef(fileId: string): string {
  return `${DRIVE_PREFIX}${fileId}`;
}

function requireToken(): string {
  const token = getDriveAccessToken();
  if (!token) {
    throw new DriveAuthError();
  }
  return token;
}

function handleUnauthorized(res: Response): void {
  if (res.status === 401) {
    cachedFolders.clear();
    clearDriveAccessToken();
    throw new DriveAuthError('Your Google Drive session expired. Click "Connect Google Drive" to reconnect.', 'drive/token-expired');
  }
}

async function readDriveError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    if (data?.error?.message) return data.error.message;
  } catch {
    // ignore JSON parse issues
  }
  return `Google Drive request failed (${res.status}).`;
}

export function resetDriveFolderCache(): void {
  cachedFolders.clear();
}

async function ensureNamedDriveFolder(
  token: string,
  folderName: string,
  description: string
): Promise<string> {
  const cached = cachedFolders.get(folderName);
  if (cached && cached.token === token) {
    return cached.id;
  }

  const query = `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const searchParams = new URLSearchParams({
    q: query,
    fields: 'files(id, name)',
    pageSize: '5',
    spaces: 'drive',
  });

  const searchRes = await fetch(`${DRIVE_API}/files?${searchParams.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  handleUnauthorized(searchRes);
  if (!searchRes.ok) {
    throw new Error(await readDriveError(searchRes));
  }
  const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  const existing = searchData.files?.[0]?.id;
  if (existing) {
    cachedFolders.set(folderName, { id: existing, token });
    return existing;
  }

  const createRes = await fetch(`${DRIVE_API}/files?fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      description,
    }),
  });
  handleUnauthorized(createRes);
  if (!createRes.ok) {
    throw new Error(await readDriveError(createRes));
  }
  const created = (await createRes.json()) as { id: string };
  if (!created.id) {
    throw new Error('Google Drive did not return a folder ID.');
  }
  cachedFolders.set(folderName, { id: created.id, token });
  return created.id;
}

export async function ensureDriveFolder(token: string): Promise<string> {
  return ensureNamedDriveFolder(
    token,
    DRIVE_FOLDER_NAME,
    'Automatic medical document backup folder for Shri Lakshmi Hospital & Diabetes Specialty Center HMS.'
  );
}

export async function ensureDriveBackupFolder(token: string): Promise<string> {
  return ensureNamedDriveFolder(
    token,
    DRIVE_BACKUP_FOLDER_NAME,
    'Full one-file .zip recovery backups for Shri Lakshmi Hospital & Diabetes Specialty Center HMS.'
  );
}

export async function uploadFileToDrive(
  blob: Blob,
  fileName: string,
  mimeType: string,
  docId: string,
  patientName?: string
): Promise<{ fileId: string }> {
  const token = requireToken();
  const folderId = await ensureDriveFolder(token);

  const safePatient = (patientName || '').trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 40);
  const displayName = safePatient ? `${safePatient} - ${fileName || 'document'}` : fileName || 'document';

  const metadata: Record<string, unknown> = {
    name: displayName.slice(0, 180),
    parents: [folderId],
    mimeType: mimeType || blob.type || 'application/octet-stream',
    appProperties: {
      hmsDocId: docId,
      ...(safePatient ? { patient: safePatient } : {}),
    },
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName || 'document');

  const res = await fetch(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  handleUnauthorized(res);
  if (!res.ok) {
    throw new Error(await readDriveError(res));
  }
  const data = (await res.json()) as { id?: string };
  if (!data.id) {
    throw new Error('Google Drive did not return a file ID after upload.');
  }
  return { fileId: data.id };
}

export async function uploadBackupArchiveToDrive(
  blob: Blob,
  fileName: string,
  totalRecords: number
): Promise<{ fileId: string; webViewLink?: string; folderId: string; folderUrl: string }> {
  const token = requireToken();
  const folderId = await ensureDriveBackupFolder(token);

  const metadata: Record<string, unknown> = {
    name: fileName.slice(0, 180),
    parents: [folderId],
    mimeType: 'application/zip',
    description: `Shri Lakshmi HMS complete recovery archive (${totalRecords} database records).`,
    appProperties: {
      hmsBackup: 'true',
      totalRecords: String(totalRecords),
    },
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const res = await fetch(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink,size`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  handleUnauthorized(res);
  if (!res.ok) {
    throw new Error(await readDriveError(res));
  }
  const data = (await res.json()) as { id?: string; webViewLink?: string };
  if (!data.id) {
    throw new Error('Google Drive did not return a file ID for the backup archive.');
  }
  return {
    fileId: data.id,
    webViewLink: data.webViewLink,
    folderId,
    folderUrl: `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`,
  };
}

export async function listDriveBackups(): Promise<{
  folderId: string;
  folderUrl: string;
  files: DriveBackupEntry[];
}> {
  const token = requireToken();
  const folderId = await ensureDriveBackupFolder(token);
  const query = `'${folderId}' in parents and trashed=false`;
  const params = new URLSearchParams({
    q: query,
    fields: 'files(id,name,size,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '30',
    spaces: 'drive',
  });
  const res = await fetch(`${DRIVE_API}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  handleUnauthorized(res);
  if (!res.ok) {
    throw new Error(await readDriveError(res));
  }
  const data = (await res.json()) as {
    files?: { id: string; name: string; size?: string; modifiedTime?: string; webViewLink?: string }[];
  };
  return {
    folderId,
    folderUrl: `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`,
    files: (data.files || []).map((f) => ({
      id: f.id,
      name: f.name,
      size: Number(f.size || 0),
      modifiedTime: f.modifiedTime || '',
      webViewLink: f.webViewLink,
    })),
  };
}

export async function downloadFileFromDrive(fileId: string): Promise<Blob> {
  const token = requireToken();
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  handleUnauthorized(res);
  if (res.status === 404) {
    throw new Error('This file was not found in Google Drive (it may have been moved or deleted).');
  }
  if (!res.ok) {
    throw new Error(await readDriveError(res));
  }
  return await res.blob();
}

export async function deleteFileFromDrive(fileId: string): Promise<void> {
  const token = requireToken();
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) {
    return;
  }
  handleUnauthorized(res);
  if (!res.ok) {
    throw new Error(await readDriveError(res));
  }
}
