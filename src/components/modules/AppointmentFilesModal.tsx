import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Upload,
  RefreshCw,
  Eye,
  Download,
  Trash2,
  FolderOpen,
  X,
  Check,
  Image as ImageIcon,
} from 'lucide-react';
import { Appointment, HospitalDocument, Patient } from '../../lib/types';
import { fetchFileBlobWithStatus, isDriveStorageRef } from '../../lib/docVault';
import {
  Modal,
  ConfirmDialog,
  Field,
  inputCls,
  btnPrimaryCls,
  btnSecondaryCls,
  btnGhostCls,
} from '../ui/Primitives';

const DOC_CATEGORIES = [
  'Scanned Prescriptions',
  'Previous Medical Reports',
  'Blood Test Reports',
  'X-ray / MRI / CT Scans',
  'Clinical Photos',
  'Referral Letters',
  'Insurance Documents',
  'Discharge Summaries',
];

interface Props {
  appointment: Appointment | null;
  patient?: Patient;
  initialMode: 'upload' | 'camera';
  documents: HospitalDocument[];
  onClose: () => void;
  onUpload: (
    patient: Patient,
    files: FileList | File[],
    category: string,
    description: string,
    tags: string[]
  ) => Promise<void>;
  onDelete?: (doc: HospitalDocument) => Promise<void>;
  canUpload: boolean;
  canDelete: boolean;
}

export function AppointmentFilesModal({
  appointment,
  patient,
  initialMode,
  documents,
  onClose,
  onUpload,
  onDelete,
  canUpload,
  canDelete,
}: Props) {
  const [mode, setMode] = useState<'upload' | 'camera'>(initialMode);
  const [category, setCategory] = useState(
    initialMode === 'camera' ? 'Clinical Photos' : 'Scanned Prescriptions'
  );
  const [description, setDescription] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [scope, setScope] = useState<'visit' | 'all'>('visit');

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);

  // Preview modal state
  const [previewDoc, setPreviewDoc] = useState<{ name: string; url: string; type: string; message?: string } | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<HospitalDocument | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const clearCapture = useCallback(() => {
    setCapturedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCapturedBlob(null);
  }, []);

  const startCamera = useCallback(
    async (nextFacing: 'environment' | 'user') => {
      stopCamera();
      setCameraError('');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Live camera is not supported in this browser. Use Device Camera below.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
      } catch {
        setCameraError(
          'Camera permission denied or no camera available. You can still capture using Device Camera below.'
        );
        setCameraActive(false);
      }
    },
    [stopCamera]
  );

  useEffect(() => {
    if (!appointment) {
      stopCamera();
      clearCapture();
      return;
    }
    setMode(initialMode);
    setCategory(initialMode === 'camera' ? 'Clinical Photos' : 'Scanned Prescriptions');
    setDescription(`Visit ${appointment.appointmentNo} · ${appointment.date}`);
    setScope('visit');
    setCameraError('');
    clearCapture();
    if (initialMode === 'camera' && canUpload) {
      startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointment?.id, initialMode]);

  useEffect(() => {
    if (!appointment) return;
    if (mode === 'camera' && !capturedUrl && canUpload) {
      startCamera(facingMode);
    } else if (mode !== 'camera') {
      stopCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, facingMode]);

  useEffect(() => {
    return () => {
      stopCamera();
      if (capturedUrl) URL.revokeObjectURL(capturedUrl);
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resolvedPatient: Patient | undefined = useMemo(() => {
    if (!appointment) return undefined;
    if (patient) return patient;
    return {
      id: appointment.patientId,
      patientCode: appointment.patientCode || appointment.patientId,
      uhid: '',
      fullName: appointment.patientName,
      gender: 'Other',
      phone: '',
      status: 'Active',
      createdBy: '',
    };
  }, [appointment, patient]);

  const patientDocs = useMemo(() => {
    if (!appointment) return [];
    return documents.filter((d) => d.patientId === appointment.patientId);
  }, [documents, appointment]);

  const visitDocs = useMemo(() => {
    if (!appointment) return [];
    return patientDocs.filter(
      (d) =>
        (d.tags || []).includes(appointment.appointmentNo) ||
        (d.description || '').includes(appointment.appointmentNo)
    );
  }, [patientDocs, appointment]);

  const displayedDocs = scope === 'visit' ? visitDocs : patientDocs;

  const handleUploadFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0 || !appointment || !resolvedPatient) return;
    setUploading(true);
    try {
      const tags = [appointment.appointmentNo, 'Appointment'];
      await onUpload(
        resolvedPatient,
        files,
        category,
        description.trim() || `Visit ${appointment.appointmentNo}`,
        tags
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSnapPhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        clearCapture();
        setCapturedBlob(blob);
        setCapturedUrl(URL.createObjectURL(blob));
        stopCamera();
      },
      'image/jpeg',
      0.88
    );
  };

  const handleSaveCapturedPhoto = async () => {
    if (!capturedBlob || !appointment || !resolvedPatient) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `Photo_${appointment.appointmentNo}_${stamp}.jpg`;
    const file = new File([capturedBlob], fileName, { type: 'image/jpeg' });
    await handleUploadFiles([file]);
    clearCapture();
    startCamera(facingMode);
  };

  const handleClose = () => {
    stopCamera();
    clearCapture();
    if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
    setPreviewDoc(null);
    onClose();
  };

  return (
    <>
      <Modal
        open={Boolean(appointment)}
        onClose={handleClose}
        title={appointment ? `Files & Photos · ${appointment.patientName}` : 'Files & Photos'}
        subtitle={appointment ? `${appointment.appointmentNo} · ${appointment.date} · ${appointment.doctorName}` : ''}
        maxWidth="max-w-2xl"
      >
        {appointment && (
          <div className="space-y-4">
            {canUpload && (
              <>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      clearCapture();
                      setMode('upload');
                    }}
                    className={`py-2 px-3 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      mode === 'upload'
                        ? 'bg-white dark:bg-[#111827] text-[#4338CA] dark:text-[#A5B4FC] shadow-sm'
                        : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (category === 'Scanned Prescriptions') setCategory('Clinical Photos');
                      setMode('camera');
                    }}
                    className={`py-2 px-3 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      mode === 'camera'
                        ? 'bg-white dark:bg-[#111827] text-[#BE185D] dark:text-[#F472B6] shadow-sm'
                        : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Capture Photo
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Document Category">
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className={inputCls}
                    >
                      {DOC_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Description / Note">
                    <input
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="e.g. Old prescription, lab report, wound photo"
                      className={inputCls}
                    />
                  </Field>
                </div>

                {mode === 'upload' ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      handleUploadFiles(e.dataTransfer.files);
                    }}
                    className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                      dragging ? 'border-[#4338CA] bg-[#EEF2FF]/60 dark:bg-[#4F46E5]/15' : 'border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0F172A]'
                    }`}
                  >
                    <Upload className="w-6 h-6 text-[#4338CA] dark:text-[#A5B4FC] mx-auto mb-2" />
                    <p className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] mb-1">
                      Drop PDF, scan, or image files here
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mb-3">
                      Files are saved to this patient&apos;s record and synced with Documents.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <label className={`${btnPrimaryCls} cursor-pointer`}>
                        <Upload className="w-3.5 h-3.5" />
                        {uploading ? 'Uploading...' : 'Choose Files'}
                        <input
                          type="file"
                          multiple
                          accept="image/*,.pdf,.doc,.docx,.txt"
                          className="hidden"
                          disabled={uploading}
                          onChange={(e) => {
                            handleUploadFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <label className={`${btnSecondaryCls} cursor-pointer`}>
                        <Camera className="w-3.5 h-3.5" />
                        Quick Camera
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          disabled={uploading}
                          onChange={(e) => {
                            handleUploadFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#0F172A] overflow-hidden">
                    <div className="relative aspect-video bg-[#0F172A] flex items-center justify-center overflow-hidden">
                      {capturedUrl ? (
                        <img
                          src={capturedUrl}
                          alt="Captured preview"
                          className="w-full h-full object-contain bg-black"
                        />
                      ) : (
                        <>
                          <video
                            ref={videoRef}
                            autoPlay
                            playsInline
                            muted
                            className={`w-full h-full object-contain ${cameraActive ? 'block' : 'hidden'}`}
                          />
                          {!cameraActive && (
                            <div className="text-center px-6 py-8 text-white/85 space-y-3">
                              <ImageIcon className="w-8 h-8 mx-auto text-white/50" />
                              <p className="text-xs leading-relaxed">
                                {cameraError || 'Starting camera preview...'}
                              </p>
                              <div className="flex flex-wrap items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => startCamera(facingMode)}
                                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-medium cursor-pointer"
                                >
                                  Retry Camera
                                </button>
                                <label className="px-3 py-1.5 rounded-lg bg-[#BE185D] hover:bg-[#9D174D] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer">
                                  <Camera className="w-3.5 h-3.5" />
                                  Use Device Camera
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    className="hidden"
                                    disabled={uploading}
                                    onChange={(e) => {
                                      handleUploadFiles(e.target.files);
                                      e.target.value = '';
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                      <canvas ref={canvasRef} className="hidden" />
                    </div>

                    <div className="px-4 py-3 bg-white dark:bg-[#111827] border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                      {capturedUrl ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              clearCapture();
                              startCamera(facingMode);
                            }}
                            className={btnSecondaryCls}
                          >
                            <RefreshCw className="w-3.5 h-3.5" /> Retake
                          </button>
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={handleSaveCapturedPhoto}
                            className={btnPrimaryCls}
                          >
                            <Check className="w-3.5 h-3.5" />
                            {uploading ? 'Saving...' : 'Save Photo'}
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                              }
                              className={btnSecondaryCls}
                            >
                              <RefreshCw className="w-3.5 h-3.5" /> Switch Camera
                            </button>
                            <label className={`${btnGhostCls} cursor-pointer`}>
                              <Upload className="w-3.5 h-3.5" /> Upload Image
                              <input
                                type="file"
                                accept="image/*"
                                capture="environment"
                                className="hidden"
                                disabled={uploading}
                                onChange={(e) => {
                                  handleUploadFiles(e.target.files);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                          <button
                            type="button"
                            disabled={!cameraActive}
                            onClick={handleSnapPhoto}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#BE185D] hover:bg-[#9D174D] rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Camera className="w-3.5 h-3.5" /> Snap Photo
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-1.5">
                  <FolderOpen className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                  Attached Files
                </div>
                <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] dark:bg-[#1E293B] rounded-lg text-[11px]">
                  <button
                    type="button"
                    onClick={() => setScope('visit')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      scope === 'visit' ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] font-medium shadow-sm' : 'text-[#64748B] dark:text-[#94A3B8]'
                    }`}
                  >
                    This Visit ({visitDocs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope('all')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      scope === 'all' ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-[#F1F5F9] font-medium shadow-sm' : 'text-[#64748B] dark:text-[#94A3B8]'
                    }`}
                  >
                    All Patient ({patientDocs.length})
                  </button>
                </div>
              </div>

              {displayedDocs.length === 0 ? (
                <div className="text-center py-6 px-4 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {scope === 'visit'
                    ? 'No files or photos attached to this appointment yet.'
                    : 'No files uploaded for this patient yet.'}
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg">
                  {displayedDocs.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-[#111827]">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">{d.fileName}</div>
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                          {d.category} · {d.fileSizeLabel || '-'} · {d.uploadedDate} ·{' '}
                          <span className={isDriveStorageRef(d.storageRef) ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#B45309] dark:text-[#FBBF24]'}>
                            {isDriveStorageRef(d.storageRef) ? 'Drive' : 'Local'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetchFileBlobWithStatus(d.storageRef || d.id);
                            setPreviewDoc({
                              name: d.fileName,
                              url: res.blob ? URL.createObjectURL(res.blob) : '',
                              type: d.fileType,
                              message: res.message,
                            });
                          }}
                          className={btnGhostCls}
                          title="Preview"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetchFileBlobWithStatus(d.storageRef || d.id);
                            if (!res.blob) {
                              setPreviewDoc({
                                name: d.fileName,
                                url: '',
                                type: d.fileType,
                                message: res.message || 'Unable to download this file.',
                              });
                              return;
                            }
                            const url = URL.createObjectURL(res.blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = d.fileName;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className={btnGhostCls}
                          title="Download"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && onDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDoc(d)}
                            className="p-1.5 text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/20 rounded cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <button type="button" onClick={handleClose} className={btnSecondaryCls}>
                <X className="w-3.5 h-3.5" /> Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(previewDoc)}
        onClose={() => {
          if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
          setPreviewDoc(null);
        }}
        title={previewDoc?.name || 'Document Preview'}
        maxWidth="max-w-3xl"
      >
        {previewDoc?.url ? (
          previewDoc.type.startsWith('image/') ? (
            <img src={previewDoc.url} alt={previewDoc.name} className="max-h-[68vh] mx-auto rounded-lg" />
          ) : (
            <iframe
              src={previewDoc.url}
              title={previewDoc.name}
              className="w-full h-[68vh] border border-[#E2E8F0] dark:border-[#1E293B] rounded-lg"
            />
          )
        ) : (
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8] text-center py-8">
            {previewDoc?.message || 'File preview is stored on the uploading device. Connect Google Drive to access backed-up files.'}
          </p>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeleteDoc)}
        title="Delete document?"
        message={
          confirmDeleteDoc
            ? isDriveStorageRef(confirmDeleteDoc.storageRef)
              ? `Delete "${confirmDeleteDoc.fileName}"? This removes the record from the hospital app and deletes its Google Drive backup if Drive is connected.`
              : `Delete "${confirmDeleteDoc.fileName}" from the hospital app and this device?`
            : ''
        }
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDeleteDoc(null)}
        onConfirm={async () => {
          const target = confirmDeleteDoc;
          setConfirmDeleteDoc(null);
          if (target && onDelete) await onDelete(target);
        }}
      />
    </>
  );
}
