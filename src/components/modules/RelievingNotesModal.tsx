import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  MessageCircle,
  Plus,
  Search,
  Send,
  Settings2,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { RelievingNote, RelievingShiftType, StaffMember } from '../../lib/types';
import { clip, todayStr } from '../../lib/firebase';
import { readSetting, saveSetting } from '../../lib/dataService';
import {
  ConfirmDialog,
  Field,
  Modal,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../ui/Primitives';

interface Props {
  open: boolean;
  onClose: () => void;
  portal: 'admin' | 'staff' | 'pharmacy';
  hospitalName: string;
  currentStaff: StaffMember;
  staffList: StaffMember[];
  notes: RelievingNote[];
  isAdmin: boolean;
  onCreateNote: (
    note: Omit<RelievingNote, 'id' | 'createdBy'>
  ) => Promise<RelievingNote>;
  onMarkWhatsappShared: (id: string) => Promise<void>;
  onDeleteNote?: (id: string) => Promise<void>;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

const SHIFTS: RelievingShiftType[] = ['Morning', 'Afternoon', 'Evening', 'Night', 'General'];

const DEFAULT_DEPT_BY_PORTAL: Record<'admin' | 'staff' | 'pharmacy', string> = {
  admin: 'Administration',
  staff: 'Reception / OPD / Lab',
  pharmacy: 'Pharmacy Counter',
};

const PORTAL_LABEL: Record<'admin' | 'staff' | 'pharmacy', string> = {
  admin: 'Admin Portal',
  staff: 'Staff Portal',
  pharmacy: 'Pharmacy Portal',
};

const PORTAL_BADGE_CLS: Record<'admin' | 'staff' | 'pharmacy', string> = {
  admin: 'bg-[#EDE9FE] text-[#6D28D9] dark:bg-[#7C3AED]/20 dark:text-[#C4B5FD]',
  staff: 'bg-[#E0F2FE] text-[#0369A1] dark:bg-[#0284C7]/20 dark:text-[#7DD3FC]',
  pharmacy: 'bg-[#D1FAE5] text-[#047857] dark:bg-[#059669]/20 dark:text-[#6EE7B7]',
};

function defaultShiftNow(): RelievingShiftType {
  const hr = new Date().getHours();
  if (hr >= 6 && hr < 13) return 'Morning';
  if (hr >= 13 && hr < 17) return 'Afternoon';
  if (hr >= 17 && hr < 22) return 'Evening';
  return 'Night';
}

function formatCurrentTime(): string {
  return new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function nextNoteNo(existing: RelievingNote[]): string {
  let maxSeq = 0;
  for (const n of existing) {
    const m = (n.noteNo || '').trim().match(/^RLV-(\d+)$/i);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > maxSeq) maxSeq = val;
    }
  }
  return `RLV-${String(maxSeq + 1).padStart(4, '0')}`;
}

function isValidWhatsAppGroupUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'chat.whatsapp.com' || parsed.hostname.endsWith('.whatsapp.com'))
    );
  } catch {
    return false;
  }
}

export function formatRelievingWhatsAppMessage(
  hospitalName: string,
  note: Pick<
    RelievingNote,
    | 'noteNo'
    | 'date'
    | 'timeStr'
    | 'portal'
    | 'shiftType'
    | 'givenByStaffName'
    | 'relievedToStaffName'
    | 'department'
    | 'notes'
    | 'pendingTasks'
    | 'cashHandover'
  >
): string {
  const lines: string[] = [
    `*${(hospitalName || 'Hospital').toUpperCase()} — RELIEVING NOTE*`,
    `Ref: ${note.noteNo || 'NEW'} · ${PORTAL_LABEL[note.portal]}`,
    `Date: ${note.date} · ${note.timeStr}`,
    `Shift: ${note.shiftType}${note.department ? ` · ${note.department}` : ''}`,
    `Given By: *${note.givenByStaffName}*`,
  ];
  if (note.relievedToStaffName?.trim()) {
    lines.push(`Handed Over To: *${note.relievedToStaffName.trim()}*`);
  }
  lines.push('');
  lines.push(`*Relieving Notes:*`);
  lines.push(note.notes.trim());
  if (note.pendingTasks?.trim()) {
    lines.push('');
    lines.push(`*Pending / Follow-ups:*`);
    lines.push(note.pendingTasks.trim());
  }
  if (note.cashHandover?.trim()) {
    lines.push('');
    lines.push(`*Cash / Counter Handover:* ${note.cashHandover.trim()}`);
  }
  return lines.join('\n');
}

export function RelievingNotesModal({
  open,
  onClose,
  portal,
  hospitalName,
  currentStaff,
  staffList,
  notes,
  isAdmin,
  onCreateNote,
  onMarkWhatsappShared,
  onDeleteNote,
  onNotify,
  onError,
}: Props) {
  const [tab, setTab] = useState<'new' | 'history'>('new');
  const [date, setDate] = useState(todayStr());
  const [shiftType, setShiftType] = useState<RelievingShiftType>(defaultShiftNow());
  const [department, setDepartment] = useState(DEFAULT_DEPT_BY_PORTAL[portal]);
  const [givenByStaffName, setGivenByStaffName] = useState(currentStaff.name || '');
  const [relievedToStaffName, setRelievedToStaffName] = useState('');
  const [noteText, setNoteText] = useState('');
  const [pendingTasks, setPendingTasks] = useState('');
  const [cashHandover, setCashHandover] = useState('');
  const [saving, setSaving] = useState(false);
  const [lastSavedNote, setLastSavedNote] = useState<RelievingNote | null>(null);

  const [extraStaffNames, setExtraStaffNames] = useState<string[]>([]);
  const [pharmacyStaffNames, setPharmacyStaffNames] = useState<string[]>([]);
  const [addingName, setAddingName] = useState(false);
  const [newNameInput, setNewNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);

  const [groupLink, setGroupLink] = useState('');
  const [groupLinkDraft, setGroupLinkDraft] = useState('');
  const [showGroupConfig, setShowGroupConfig] = useState(false);
  const [savingGroupLink, setSavingGroupLink] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [historyPortalFilter, setHistoryPortalFilter] = useState<'all' | 'admin' | 'staff' | 'pharmacy'>('all');
  const [historyQuery, setHistoryQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<RelievingNote | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setDepartment(DEFAULT_DEPT_BY_PORTAL[portal]);
    setDate(todayStr());
    setShiftType(defaultShiftNow());
    setLastSavedNote(null);

    Promise.all([
      readSetting('relieving-staff-names').catch(() => null),
      readSetting('pharmacy-counter-staff').catch(() => null),
      readSetting('relieving-whatsapp-group').catch(() => null),
    ]).then(([relRes, pharmRes, grpRes]) => {
      if (!active) return;
      const toCleanList = (raw: unknown): string[] =>
        Array.isArray(raw)
          ? raw
              .map((v) => (typeof v === 'string' ? v.trim().slice(0, 80) : ''))
              .filter(Boolean)
              .slice(0, 50)
          : [];
      const relList = toCleanList(relRes?.names);
      const pharmList = toCleanList(pharmRes?.names);
      setExtraStaffNames(relList);
      setPharmacyStaffNames(pharmList);

      const url = typeof grpRes?.groupUrl === 'string' ? grpRes.groupUrl.trim() : '';
      setGroupLink(isValidWhatsAppGroupUrl(url) ? url : '');
      setGroupLinkDraft(url);
    });

    return () => {
      active = false;
    };
  }, [open, portal]);

  const staffNameOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (raw?: string) => {
      const cleaned = (raw || '').trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(cleaned);
    };
    if (portal === 'pharmacy') {
      pharmacyStaffNames.forEach(push);
    }
    extraStaffNames.forEach(push);
    staffList.filter((s) => s.active).forEach((s) => push(s.name));
    push(currentStaff.name);
    if (portal !== 'pharmacy') {
      pharmacyStaffNames.forEach(push);
    }
    return out;
  }, [portal, pharmacyStaffNames, extraStaffNames, staffList, currentStaff.name]);

  useEffect(() => {
    if (!open) return;
    if (!givenByStaffName && staffNameOptions.length > 0) {
      setGivenByStaffName(currentStaff.name || staffNameOptions[0]);
    }
  }, [open, givenByStaffName, staffNameOptions, currentStaff.name]);

  const sortedNotes = useMemo(
    () => [...notes].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)),
    [notes]
  );

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return sortedNotes.filter((n) => {
      if (historyPortalFilter !== 'all' && n.portal !== historyPortalFilter) return false;
      if (!q) return true;
      const hay = `${n.noteNo} ${n.date} ${n.shiftType} ${n.department || ''} ${n.givenByStaffName} ${n.relievedToStaffName || ''} ${n.notes} ${n.pendingTasks || ''} ${n.cashHandover || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [sortedNotes, historyPortalFilter, historyQuery]);

  const draftMessage = useMemo(() => {
    const timeStr = formatCurrentTime();
    return formatRelievingWhatsAppMessage(hospitalName, {
      noteNo: lastSavedNote?.noteNo || nextNoteNo(notes),
      date: date || todayStr(),
      timeStr: lastSavedNote?.timeStr || timeStr,
      portal,
      shiftType,
      givenByStaffName: givenByStaffName.trim() || currentStaff.name || 'Staff',
      relievedToStaffName: relievedToStaffName.trim(),
      department: department.trim(),
      notes: noteText.trim() || '(Enter relieving notes above)',
      pendingTasks: pendingTasks.trim(),
      cashHandover: cashHandover.trim(),
    });
  }, [
    hospitalName,
    lastSavedNote,
    notes,
    date,
    portal,
    shiftType,
    givenByStaffName,
    currentStaff.name,
    relievedToStaffName,
    department,
    noteText,
    pendingTasks,
    cashHandover,
  ]);

  const draftWaHref = `https://wa.me/?text=${encodeURIComponent(draftMessage)}`;

  const handleCopyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
      onNotify?.('Relieving note message copied for WhatsApp group.');
    } catch {
      onError?.('Could not copy automatically. Please select and copy the message text.');
    }
  };

  const handleAddStaffName = async () => {
    const trimmed = newNameInput.trim().slice(0, 80);
    if (!trimmed || savingName) return;
    if (extraStaffNames.some((n) => n.toLowerCase() === trimmed.toLowerCase())) {
      setGivenByStaffName(trimmed);
      setNewNameInput('');
      setAddingName(false);
      return;
    }
    if (extraStaffNames.length >= 50) {
      onError?.('Maximum 50 saved relieving staff names allowed.');
      return;
    }
    setSavingName(true);
    try {
      const next = [...extraStaffNames, trimmed];
      await saveSetting('relieving-staff-names', { names: next });
      setExtraStaffNames(next);
      setGivenByStaffName(trimmed);
      setNewNameInput('');
      setAddingName(false);
      onNotify?.(`Added "${trimmed}" to staff name buttons.`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to save staff name.');
    } finally {
      setSavingName(false);
    }
  };

  const handleSaveGroupLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = groupLinkDraft.trim();
    if (trimmed && !isValidWhatsAppGroupUrl(trimmed)) {
      onError?.('Enter a valid WhatsApp group invite link (https://chat.whatsapp.com/...).');
      return;
    }
    setSavingGroupLink(true);
    try {
      await saveSetting('relieving-whatsapp-group', { groupUrl: trimmed });
      setGroupLink(trimmed);
      setShowGroupConfig(false);
      onNotify?.(trimmed ? 'WhatsApp group link saved.' : 'WhatsApp group link cleared.');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to save group link.');
    } finally {
      setSavingGroupLink(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const chosenStaff = clip(givenByStaffName.trim(), 120);
    const body = clip(noteText.trim(), 1500);
    if (!chosenStaff) {
      onError?.('Please select or enter the staff name giving the relieving note.');
      return;
    }
    if (!body) {
      onError?.('Please enter the relieving note details.');
      return;
    }

    const payload: Omit<RelievingNote, 'id' | 'createdBy'> = {
      noteNo: clip(nextNoteNo(notes), 40),
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayStr(),
      timeStr: clip(formatCurrentTime(), 40),
      portal,
      shiftType,
      givenByStaffName: chosenStaff,
      relievedToStaffName: relievedToStaffName.trim() ? clip(relievedToStaffName.trim(), 120) : undefined,
      department: department.trim() ? clip(department.trim(), 80) : undefined,
      notes: body,
      pendingTasks: pendingTasks.trim() ? clip(pendingTasks.trim(), 600) : undefined,
      cashHandover: cashHandover.trim() ? clip(cashHandover.trim(), 160) : undefined,
      whatsappShared: false,
      createdAtMs: Date.now(),
    };

    setSaving(true);
    try {
      const saved = await onCreateNote(payload);
      setLastSavedNote(saved);
      onNotify?.(`Relieving note ${saved.noteNo} saved. Ready to send to WhatsApp group.`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to save relieving note.');
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setLastSavedNote(null);
    setNoteText('');
    setPendingTasks('');
    setCashHandover('');
    setRelievedToStaffName('');
    setDate(todayStr());
    setShiftType(defaultShiftNow());
  };

  const savedWaMsg = lastSavedNote
    ? formatRelievingWhatsAppMessage(hospitalName, lastSavedNote)
    : '';
  const savedWaHref = savedWaMsg ? `https://wa.me/?text=${encodeURIComponent(savedWaMsg)}` : '#';

  const todayCount = notes.filter((n) => n.date === todayStr()).length;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Relieving Notes & WhatsApp Handover"
        subtitle={`${PORTAL_LABEL[portal]} · ${todayCount} note(s) today · Shared across all portals`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          {/* Tabs + Optional Admin WhatsApp Group Link toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] dark:border-[#1E293B] pb-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTab('new')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'new'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]'
                }`}
              >
                Give Relieving Note
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'history'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]'
                }`}
              >
                Saved Notes ({notes.length})
              </button>
            </div>
            <div className="flex items-center gap-2">
              {groupLink && (
                <a
                  href={groupLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#DCFCE7] text-[#15803D] hover:bg-[#BBF7D0] dark:bg-[#16A34A]/20 dark:text-[#4ADE80] transition-colors whitespace-nowrap"
                  title="Open configured WhatsApp group"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open WA Group
                </a>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowGroupConfig((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#475569] dark:text-[#CBD5E1] border border-[#E2E8F0] dark:border-[#334155] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] cursor-pointer whitespace-nowrap"
                  title="Set WhatsApp group invite link"
                >
                  <Settings2 className="w-3.5 h-3.5" /> Group Link
                </button>
              )}
            </div>
          </div>

          {showGroupConfig && isAdmin && (
            <form
              onSubmit={handleSaveGroupLink}
              className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] flex flex-col sm:flex-row items-stretch sm:items-end gap-2"
            >
              <div className="flex-1">
                <Field label="WhatsApp Group Invite Link (optional)">
                  <input
                    value={groupLinkDraft}
                    onChange={(e) => setGroupLinkDraft(e.target.value)}
                    placeholder="https://chat.whatsapp.com/..."
                    className={`${inputCls} py-1.5 text-xs`}
                  />
                </Field>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="submit" disabled={savingGroupLink} className={`${btnPrimaryCls} py-1.5 text-xs`}>
                  {savingGroupLink ? 'Saving...' : 'Save Link'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGroupConfig(false)}
                  className={`${btnSecondaryCls} py-1.5 text-xs`}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {tab === 'new' ? (
            lastSavedNote ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-[#F0FDF4] dark:bg-[#14532D]/25 border border-[#BBF7D0] dark:border-[#16A34A]/40 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#14532D] dark:text-[#86EFAC]">
                        Relieving Note {lastSavedNote.noteNo} Saved
                      </div>
                      <p className="text-xs text-[#166534] dark:text-[#BBF7D0] mt-0.5">
                        Given by <strong>{lastSavedNote.givenByStaffName}</strong> · {lastSavedNote.shiftType} Shift. Send it to your WhatsApp group below.
                      </p>
                    </div>
                  </div>

                  <pre className="text-xs whitespace-pre-wrap font-sans bg-white dark:bg-[#0F172A] border border-[#DCFCE7] dark:border-[#1E293B] rounded-lg p-3 text-[#0F172A] dark:text-[#E2E8F0] max-h-56 overflow-y-auto">
                    {savedWaMsg}
                  </pre>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={savedWaHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        if (!lastSavedNote.whatsappShared) {
                          onMarkWhatsappShared(lastSavedNote.id).catch(() => {});
                          setLastSavedNote((prev) =>
                            prev ? { ...prev, whatsappShared: true } : prev
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-[#16A34A] hover:bg-[#15803D] text-white transition-colors whitespace-nowrap"
                    >
                      <Send className="w-4 h-4" /> Send to WhatsApp Group
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyText(savedWaMsg, 'saved')}
                      className={btnSecondaryCls}
                    >
                      {copiedKey === 'saved' ? (
                        <>
                          <Check className="w-4 h-4 text-[#16A34A]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" /> Copy Message
                        </>
                      )}
                    </button>
                    {groupLink && (
                      <a
                        href={groupLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={btnSecondaryCls}
                      >
                        <ExternalLink className="w-4 h-4 text-[#16A34A]" /> Open Group
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={resetForm}
                      className="ml-auto px-3 py-2 text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                    >
                      + Write Another Note
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveNote} className="space-y-4">
                {/* Staff Name Giving - Compact Button Pills */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                      Relieving Note Given By <span className="text-[#DC2626]">*</span>
                    </label>
                    {!addingName && (
                      <button
                        type="button"
                        onClick={() => setAddingName(true)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Add Name
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {staffNameOptions.map((name) => {
                      const active = givenByStaffName.toLowerCase() === name.toLowerCase();
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => setGivenByStaffName(name)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white dark:bg-[#0F172A] text-[#334155] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-[#2DD4BF]'
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                  {addingName && (
                    <div className="flex items-center gap-1.5 pt-1">
                      <input
                        value={newNameInput}
                        onChange={(e) => setNewNameInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddStaffName();
                          }
                        }}
                        placeholder="Enter staff name..."
                        className={`${inputCls} py-1.5 text-xs max-w-xs`}
                        autoFocus
                      />
                      <button
                        type="button"
                        disabled={savingName || !newNameInput.trim()}
                        onClick={handleAddStaffName}
                        className={`${btnPrimaryCls} py-1.5 px-3 text-xs`}
                      >
                        {savingName ? 'Saving...' : 'Add & Select'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingName(false);
                          setNewNameInput('');
                        }}
                        className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                        aria-label="Cancel add staff name"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Shift, Date, Department, Handed Over To */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-3 space-y-1.5">
                    <label className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">Shift</label>
                    <div className="flex flex-wrap gap-1.5">
                      {SHIFTS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setShiftType(s)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            shiftType === s
                              ? 'bg-[#0284C7] text-white border-[#0284C7]'
                              : 'bg-white dark:bg-[#0F172A] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155] hover:border-[#0284C7]'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>

                  <Field label="Date">
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className={`${inputCls} py-1.5 text-xs`}
                    />
                  </Field>
                  <Field label="Department / Counter">
                    <input
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      maxLength={80}
                      placeholder="e.g. Pharmacy Counter"
                      className={`${inputCls} py-1.5 text-xs`}
                    />
                  </Field>
                  <Field label="Handed Over To (optional)">
                    <input
                      value={relievedToStaffName}
                      onChange={(e) => setRelievedToStaffName(e.target.value)}
                      maxLength={120}
                      list="relieving-to-staff-list"
                      placeholder="Incoming staff name"
                      className={`${inputCls} py-1.5 text-xs`}
                    />
                    <datalist id="relieving-to-staff-list">
                      {staffNameOptions.map((n) => (
                        <option key={n} value={n} />
                      ))}
                    </datalist>
                  </Field>
                </div>

                {/* Main Notes */}
                <Field label="Relieving / Handover Notes *">
                  <textarea
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    rows={3}
                    maxLength={1500}
                    required
                    placeholder="Key updates from your shift, patient/billing notes, medicines running low, pending lab reports, etc."
                    className={`${inputCls} text-xs resize-y`}
                  />
                </Field>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Pending Tasks / Follow-ups (optional)">
                    <textarea
                      value={pendingTasks}
                      onChange={(e) => setPendingTasks(e.target.value)}
                      rows={2}
                      maxLength={600}
                      placeholder="Any calls, pending bills, or tasks for next shift..."
                      className={`${inputCls} text-xs resize-y`}
                    />
                  </Field>
                  <Field label="Cash / Counter Handover (optional)">
                    <textarea
                      value={cashHandover}
                      onChange={(e) => setCashHandover(e.target.value)}
                      rows={2}
                      maxLength={160}
                      placeholder="e.g. Cash ₹2,500 handed over · Change ₹500 in drawer"
                      className={`${inputCls} text-xs resize-y`}
                    />
                  </Field>
                </div>

                {/* Live WhatsApp Message Preview */}
                <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#15803D] dark:text-[#4ADE80] flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Group Message Preview
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyText(draftMessage, 'draft')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F766E] dark:hover:text-[#2DD4BF] cursor-pointer"
                    >
                      {copiedKey === 'draft' ? (
                        <>
                          <Check className="w-3 h-3 text-[#16A34A]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy Msg
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="text-[11px] leading-relaxed whitespace-pre-wrap font-sans text-[#334155] dark:text-[#CBD5E1] max-h-36 overflow-y-auto">
                    {draftMessage}
                  </pre>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                  <a
                    href={draftWaHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-[#16A34A] text-[#15803D] dark:text-[#4ADE80] hover:bg-[#F0FDF4] dark:hover:bg-[#14532D]/30 transition-colors whitespace-nowrap ${
                      !noteText.trim() ? 'pointer-events-none opacity-50' : ''
                    }`}
                    title="Open WhatsApp directly without saving"
                  >
                    <Send className="w-3.5 h-3.5" /> Quick WhatsApp Only
                  </a>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={onClose} className={btnSecondaryCls}>
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving || !noteText.trim() || !givenByStaffName.trim()}
                      className={btnPrimaryCls}
                    >
                      <ClipboardCheck className="w-4 h-4" />
                      {saving ? 'Saving...' : 'Save Note & Prepare WhatsApp'}
                    </button>
                  </div>
                </div>
              </form>
            )
          ) : (
            <div className="space-y-3">
              {/* History Filters */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(['all', 'staff', 'pharmacy', 'admin'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setHistoryPortalFilter(p)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        historyPortalFilter === p
                          ? 'bg-[#0F172A] text-white dark:bg-[#F1F5F9] dark:text-[#0F172A]'
                          : 'bg-[#F1F5F9] text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1] hover:bg-[#E2E8F0] dark:hover:bg-[#334155]'
                      }`}
                    >
                      {p === 'all' ? 'All Portals' : PORTAL_LABEL[p].replace(' Portal', '')}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-60">
                  <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                    placeholder="Search staff or note..."
                    className={`${inputCls} pl-8 py-1.5 text-xs`}
                  />
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#64748B] dark:text-[#94A3B8] border border-dashed border-[#CBD5E1] dark:border-[#334155] rounded-xl">
                  No relieving notes found.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
                  {filteredHistory.map((n) => {
                    const waText = formatRelievingWhatsAppMessage(hospitalName, n);
                    const waHref = `https://wa.me/?text=${encodeURIComponent(waText)}`;
                    return (
                      <div
                        key={n.id}
                        className="p-3.5 rounded-xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                                {n.noteNo}
                              </span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${PORTAL_BADGE_CLS[n.portal]}`}>
                                {PORTAL_LABEL[n.portal].replace(' Portal', '')}
                              </span>
                              <span className="text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                                {n.shiftType} Shift
                              </span>
                              {n.whatsappShared && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                                  <Check className="w-3 h-3" /> Sent WA
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              {n.date} · {n.timeStr}
                              {n.department ? ` · ${n.department}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                if (!n.whatsappShared) {
                                  onMarkWhatsappShared(n.id).catch(() => {});
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#DCFCE7] text-[#15803D] hover:bg-[#BBF7D0] dark:bg-[#16A34A]/20 dark:text-[#4ADE80] transition-colors whitespace-nowrap"
                              title="Send this relieving note to WhatsApp group"
                            >
                              <Send className="w-3 h-3" /> WhatsApp
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyText(waText, n.id)}
                              className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                              title="Copy message"
                            >
                              {copiedKey === n.id ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {isAdmin && onDeleteNote && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(n)}
                                className="p-1.5 rounded-lg text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-[#DC2626]/15 cursor-pointer"
                                title="Delete relieving note"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="text-xs text-[#0F172A] dark:text-[#F1F5F9]">
                          <span className="font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                            Given by: {n.givenByStaffName}
                          </span>
                          {n.relievedToStaffName && (
                            <span className="text-[#475569] dark:text-[#CBD5E1]">
                              {' '}→ Handed over to: <strong>{n.relievedToStaffName}</strong>
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-[#334155] dark:text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                          {n.notes}
                        </p>

                        {(n.pendingTasks || n.cashHandover) && (
                          <div className="pt-1.5 border-t border-[#F1F5F9] dark:border-[#1E293B] space-y-1 text-[11px] text-[#475569] dark:text-[#94A3B8]">
                            {n.pendingTasks && (
                              <div>
                                <strong className="text-[#334155] dark:text-[#CBD5E1]">Pending:</strong>{' '}
                                {n.pendingTasks}
                              </div>
                            )}
                            {n.cashHandover && (
                              <div>
                                <strong className="text-[#334155] dark:text-[#CBD5E1]">Handover:</strong>{' '}
                                {n.cashHandover}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Relieving Note"
        message={`Delete relieving note ${deleteTarget?.noteNo || ''} by ${deleteTarget?.givenByStaffName || ''}? This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget || !onDeleteNote) return;
          const id = deleteTarget.id;
          setDeleteTarget(null);
          try {
            await onDeleteNote(id);
          } catch (err) {
            onError?.(err instanceof Error ? err.message : 'Unable to delete relieving note.');
          }
        }}
      />
    </>
  );
}
