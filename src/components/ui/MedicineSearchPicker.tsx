import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pill, Search, X } from 'lucide-react';
import { Medicine } from '../../lib/types';
import { inputCls } from './Primitives';

interface MedicineSearchPickerProps {
  medicines: Medicine[];
  value: string;
  onChange: (medicineId: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  clearLabel?: string;
  maxResults?: number;
  disabled?: boolean;
  compactInput?: boolean;
  autoFocus?: boolean;
}

export function formatMedicineName(m: Pick<Medicine, 'name' | 'brandName'>): string {
  const brand = (m.brandName || '').trim();
  const drug = (m.name || '').trim();
  if (brand && drug && brand.toLowerCase() !== drug.toLowerCase()) {
    return `${brand} · ${drug}`;
  }
  return brand || drug;
}

export function matchMedicineQuery(m: Medicine, rawQuery: string): boolean {
  const raw = rawQuery.trim().toLowerCase();
  if (!raw) return true;
  const fields = [
    m.name,
    m.brandName,
    m.composition,
    m.genericName,
    m.batchNo,
    m.medicineCode,
    m.barcode,
    m.boxNumber,
    m.rackNo,
    m.hsnCode,
    m.preferredSupplierName,
  ];
  return fields.some((f) => (f || '').toLowerCase().includes(raw));
}

export function MedicineSearchPicker({
  medicines,
  value,
  onChange,
  placeholder = 'Search medicine by brand, drug name, composition, batch, or box...',
  emptyLabel,
  clearLabel = 'Change',
  maxResults = 30,
  disabled = false,
  compactInput = false,
  autoFocus = false,
}: MedicineSearchPickerProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedMed = useMemo(
    () => (value ? medicines.find((m) => m.id === value) : undefined),
    [medicines, value]
  );

  const matchedMeds = useMemo(() => {
    const q = query.trim();
    if (!q) return medicines.slice(0, Math.min(20, maxResults));
    return medicines.filter((m) => matchMedicineQuery(m, q)).slice(0, maxResults);
  }, [medicines, query, maxResults]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleSelect = (medicineId: string) => {
    onChange(medicineId);
    setQuery('');
    setOpen(false);
  };

  const nowMs = Date.now();
  const getExpiryCls = (expiryDate: string) => {
    const t = new Date(expiryDate).getTime();
    if (Number.isNaN(t)) return 'text-[#64748B] dark:text-[#94A3B8]';
    if (t < nowMs) return 'text-[#DC2626] dark:text-[#F87171] font-semibold';
    if ((t - nowMs) / (1000 * 60 * 60 * 24) <= 90) return 'text-[#D97706] dark:text-[#FBBF24] font-medium';
    return 'text-[#475569] dark:text-[#CBD5E1]';
  };

  const getStockCls = (m: Medicine) => {
    if (m.stockQty <= 0) return 'text-[#DC2626] dark:text-[#F87171] font-semibold';
    if (m.stockQty <= (m.minStock || 10)) return 'text-[#D97706] dark:text-[#FBBF24] font-semibold';
    return 'text-[#047857] dark:text-[#34D399] font-semibold';
  };

  if (selectedMed && !open) {
    const box = selectedMed.boxNumber || selectedMed.rackNo;
    return (
      <div
        ref={containerRef}
        className={`flex items-center justify-between gap-2 px-3 bg-white dark:bg-[#111827] border border-[#99F6E4] dark:border-[#0F766E]/60 rounded-lg ${
          compactInput ? 'py-1 min-h-[32px]' : 'py-1.5 min-h-[38px]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`${
              compactInput ? 'w-5 h-5' : 'w-6 h-6'
            } rounded-full bg-[#0F766E] text-white flex items-center justify-center shrink-0`}
          >
            <Pill className={compactInput ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          </div>
          <div className="min-w-0 leading-tight">
            <div className={`${compactInput ? 'text-[11px]' : 'text-xs'} font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate`}>
              {selectedMed.brandName ? (
                <>
                  <span>{selectedMed.brandName}</span>
                  {selectedMed.name && selectedMed.name.trim().toLowerCase() !== selectedMed.brandName.trim().toLowerCase() && (
                    <span className="ml-1 font-normal text-[#64748B] dark:text-[#94A3B8]">· {selectedMed.name}</span>
                  )}
                </>
              ) : (
                selectedMed.name
              )}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1] truncate">
              <span>Batch {selectedMed.batchNo}</span>
              {box ? <span className="ml-1.5 text-[#0F766E] dark:text-[#2DD4BF]">Box {box}</span> : null}
              <span className={`ml-1.5 ${getExpiryCls(selectedMed.expiryDate)}`}>
                Exp {selectedMed.expiryDate}
              </span>
              <span className={`ml-1.5 ${getStockCls(selectedMed)}`}>
                Stock {selectedMed.stockQty}
              </span>
            </div>
          </div>
        </div>
        {!disabled && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen(true);
              setTimeout(() => inputRef.current?.focus(), 20);
            }}
            className="text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:text-[#115E59] dark:hover:text-[#5EEAD4] px-2 py-0.5 rounded border border-[#99F6E4] dark:border-[#0F766E]/50 bg-[#F0FDFA] dark:bg-[#0F766E]/20 hover:bg-[#CCFBF1] dark:hover:bg-[#0F766E]/35 transition-colors shrink-0 cursor-pointer"
          >
            {clearLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <Search
        className={`${
          compactInput ? 'w-3.5 h-3.5 left-2.5' : 'w-4 h-4 left-3'
        } text-[#94A3B8] absolute top-1/2 -translate-y-1/2 pointer-events-none`}
      />
      <input
        ref={inputRef}
        type="text"
        disabled={disabled}
        value={query}
        autoFocus={autoFocus}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOpen(false);
            setQuery('');
          }
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        placeholder={placeholder}
        className={`${inputCls} ${compactInput ? 'py-1.5 text-xs pl-8 pr-7' : 'pl-9 pr-8'}`}
      />
      {(query || (selectedMed && open)) && (
        <button
          type="button"
          onClick={() => {
            if (query) {
              setQuery('');
              inputRef.current?.focus();
            } else {
              setOpen(false);
            }
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#475569] dark:hover:text-[#CBD5E1] cursor-pointer"
          aria-label="Clear medicine search"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {open && !disabled && (
        <div
          className={`absolute z-50 mt-1 bg-white dark:bg-[#111827] border border-[#CBD5E1] dark:border-[#334155] rounded-lg shadow-lg overflow-hidden ${
            compactInput ? 'right-0 w-[min(360px,85vw)] sm:left-auto' : 'left-0 right-0'
          }`}
        >
          <div className="max-h-60 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
            {emptyLabel && (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className="w-full text-left px-3 py-2 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors flex items-center justify-between gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
              >
                <span className="font-medium">{emptyLabel}</span>
              </button>
            )}
            {matchedMeds.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                No medicines matching &ldquo;{query}&rdquo;.
              </div>
            ) : (
              matchedMeds.map((m) => {
                const box = m.boxNumber || m.rackNo;
                const isSelected = m.id === value;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelect(m.id)}
                    className={`w-full text-left px-3 py-2 transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                      isSelected ? 'bg-[#F0FDFA] dark:bg-[#0F766E]/25' : 'hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/15'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                        {m.brandName ? (
                          <>
                            <span className="font-semibold">{m.brandName}</span>
                            {m.name && m.name.trim().toLowerCase() !== m.brandName.trim().toLowerCase() && (
                              <span className="ml-1.5 text-[11px] font-normal text-[#475569] dark:text-[#CBD5E1]">
                                · {m.name}
                              </span>
                            )}
                          </>
                        ) : (
                          m.name
                        )}
                      </div>
                      {(m.composition || m.genericName) && (
                        <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate">
                          {m.composition || m.genericName}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono tabular-nums mt-0.5">
                        <span className="text-[#334155] dark:text-[#CBD5E1]">Batch {m.batchNo}</span>
                        {box ? <span className="text-[#0F766E] dark:text-[#2DD4BF]">Box {box}</span> : null}
                        <span className={getExpiryCls(m.expiryDate)}>Exp {m.expiryDate}</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className={`text-[11px] ${getStockCls(m)}`}>
                        Stock {m.stockQty}
                      </div>
                      <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                        ₹{(m.mrp ?? m.sellingPrice ?? 0).toFixed(2)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          <div className="px-3 py-1.5 bg-[#F8FAFC] dark:bg-[#0F172A] border-t border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between text-[10px] text-[#64748B] dark:text-[#94A3B8]">
            <span>
              {query.trim()
                ? `${matchedMeds.length} match${matchedMeds.length === 1 ? '' : 'es'}`
                : `${matchedMeds.length} of ${medicines.length} medicines`}
            </span>
            <span>Brand · Name · Batch · Box</span>
          </div>
        </div>
      )}
    </div>
  );
}
