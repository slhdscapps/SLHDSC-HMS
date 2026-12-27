import React, { useEffect } from 'react';
import { X, AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 dark:bg-black/65 backdrop-blur-[1px] no-print">
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl shadow-lg overflow-hidden`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 text-[#0F172A] dark:text-[#F1F5F9]">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed mb-6">{message}</p>
      <div className="flex items-center justify-end gap-2.5">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm font-medium text-[#334155] dark:text-[#E2E8F0] border border-[#E2E8F0] dark:border-[#334155] rounded-lg hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors cursor-pointer whitespace-nowrap"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            danger ? 'bg-[#DC2626] hover:bg-[#B91C1C]' : 'bg-[#0F766E] hover:bg-[#115E59]'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export type StatusTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info';

export function statusToneFor(status: string): StatusTone {
  const s = status.toLowerCase();
  if (
    ['active', 'completed', 'paid', 'approved', 'released', 'verified', 'available', 'accepted', 'confirmed', 'normal'].includes(s)
  ) {
    return 'positive';
  }
  if (
    ['pending', 'partial', 'waiting', 'in consultation', 'cleaning', 'draft', 'entered', 'pending verification', 'pending collection', 'on leave', 'urgent', 'low', 'warning', 'booked', 'collected'].includes(s)
  ) {
    return 'warning';
  }
  if (
    ['cancelled', 'rejected', 'expired', 'critical', 'stat', 'no show', 'returned', 'refunded', 'high', 'abnormal', 'inactive', 'maintenance'].includes(s)
  ) {
    return 'danger';
  }
  if (['admitted', 'occupied', 'transferred', 'info', 'opd', 'follow-up'].includes(s)) {
    return 'info';
  }
  return 'neutral';
}

// Zero-pill clean semantic text indicator (no capsule box, no hue-only signaling).
export function StatusText({ status, className = '' }: { status: string; className?: string }) {
  const tone = statusToneFor(status);
  const toneClass =
    tone === 'positive'
      ? 'text-[#15803D] dark:text-[#4ADE80]'
      : tone === 'warning'
      ? 'text-[#B45309] dark:text-[#FBBF24]'
      : tone === 'danger'
      ? 'text-[#B91C1C] dark:text-[#F87171]'
      : tone === 'info'
      ? 'text-[#0F766E] dark:text-[#2DD4BF]'
      : 'text-[#475569] dark:text-[#94A3B8]';
  return <span className={`text-xs font-medium whitespace-nowrap ${toneClass} ${className}`}>{status}</span>;
}

export function Field({
  label,
  required,
  children,
  className = '',
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1.5">
        {label}
        {required && <span className="text-[#DC2626] dark:text-[#F87171] ml-0.5">*</span>}
      </span>
      {children}
    </label>
  );
}

export const inputCls =
  'w-full px-3 py-2 text-sm text-[#0F172A] dark:text-[#F1F5F9] bg-white dark:bg-[#0F172A] border border-[#DCE6EE] dark:border-[#334155] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]/25 dark:focus:ring-[#2DD4BF]/25 focus:border-[#0D9488] dark:focus:border-[#2DD4BF] transition-colors placeholder:text-[#94A3B8] dark:placeholder:text-[#64748B]';

export const btnPrimaryCls =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-gradient-to-r from-[#0F766E] to-[#0D9488] rounded-lg hover:from-[#115E59] hover:to-[#0F766E] shadow-sm shadow-teal-900/10 transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export const btnSecondaryCls =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#1E293B] dark:text-[#E2E8F0] bg-white dark:bg-[#1E293B] border border-[#DCE6EE] dark:border-[#334155] rounded-lg hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/20 hover:border-[#99F6E4] dark:hover:border-[#0F766E]/60 hover:text-[#0F766E] dark:hover:text-[#5EEAD4] transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export const btnGhostCls =
  'inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F766E] dark:hover:text-[#5EEAD4] hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/20 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 bg-white dark:bg-[#111827] border border-[#DCE6EE] dark:border-[#1E293B] rounded-2xl">
      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#CCFBF1] to-[#E0F2FE] dark:from-[#0F766E]/30 dark:to-[#0284C7]/30 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center mb-3.5">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1">{title}</h3>
      <p className="text-xs text-[#5B6B7F] dark:text-[#94A3B8] max-w-sm mb-4 leading-relaxed">{description}</p>
      {action}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
      <div>
        <h2 className="text-xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] tracking-tight">{title}</h2>
        {subtitle && <p className="text-sm text-[#5B6B7F] dark:text-[#94A3B8] mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
      {toasts.map((t) => {
        const Icon =
          t.type === 'success'
            ? CheckCircle2
            : t.type === 'error'
            ? AlertCircle
            : t.type === 'warning'
            ? AlertTriangle
            : Info;
        const style =
          t.type === 'success'
            ? 'bg-[#F0FDF4] dark:bg-[#052E16] border-[#BBF7D0] dark:border-[#166534] text-[#14532D] dark:text-[#DCFCE7]'
            : t.type === 'error'
            ? 'bg-[#FEF2F2] dark:bg-[#450A0A] border-[#FECACA] dark:border-[#991B1B] text-[#7F1D1D] dark:text-[#FEE2E2]'
            : t.type === 'warning'
            ? 'bg-[#FFFBEB] dark:bg-[#451A03] border-[#FDE68A] dark:border-[#92400E] text-[#78350F] dark:text-[#FEF3C7]'
            : 'bg-[#F0F9FF] dark:bg-[#082F49] border-[#BAE6FD] dark:border-[#075985] text-[#0C4A6E] dark:text-[#E0F2FE]';
        const iconColor =
          t.type === 'success'
            ? 'text-[#16A34A] dark:text-[#4ADE80]'
            : t.type === 'error'
            ? 'text-[#DC2626] dark:text-[#F87171]'
            : t.type === 'warning'
            ? 'text-[#D97706] dark:text-[#FBBF24]'
            : 'text-[#0284C7] dark:text-[#38BDF8]';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 border rounded-xl px-4 py-3 shadow-md ${style}`}
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
            <p className="text-xs font-medium flex-1 leading-relaxed">{t.message}</p>
            <button
              onClick={() => onDismiss(t.id)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}
