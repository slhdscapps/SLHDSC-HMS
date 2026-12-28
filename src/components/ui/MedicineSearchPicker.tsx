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

const PLACEHOLDER_MED_VALUES = new Set([
  'nil',
  'nill',
  'none',
  'na',
  'n/a',
  'null',
  'undefined',
  '-',
  '--',
  '---',
  '.',
]);

export function cleanMedicineField(val?: string): string {
  const t = (val || '').trim();
  if (!t || PLACEHOLDER_MED_VALUES.has(t.toLowerCase())) return '';
  return t;
}

export function getMedicineBrandOnly(m: {
  name?: string;
  brandName?: string;
}): string {
  const explicitBrand = cleanMedicineField(m.brandName);
  if (explicitBrand) {
    const sepIdx = explicitBrand.indexOf(' · ');
    return sepIdx > 0 ? explicitBrand.slice(0, sepIdx).trim() : explicitBrand;
  }
  const raw = cleanMedicineField(m.name) || (m.name || '').trim();
  const sepIdx = raw.indexOf(' · ');
  if (sepIdx > 0) return raw.slice(0, sepIdx).trim();
  const parenIdx = raw.indexOf(' (');
  if (parenIdx > 0) return raw.slice(0, parenIdx).trim();
  return raw;
}

export function getMedicineCombination(m: {
  name?: string;
  brandName?: string;
  composition?: string;
  genericName?: string;
}): string {
  const brand = getMedicineBrandOnly(m).toLowerCase();
  const comp = cleanMedicineField(m.composition);
  const gen = cleanMedicineField(m.genericName);
  const drug = cleanMedicineField(m.name);

  const primaryComp =
    comp && comp.toLowerCase() !== brand
      ? comp
      : gen && gen.toLowerCase() !== brand
        ? gen
        : '';

  const validDrug = drug && drug.toLowerCase() !== brand ? drug : '';

  if (primaryComp && validDrug) {
    if (
      validDrug.toLowerCase().includes(primaryComp.toLowerCase()) &&
      validDrug.length > primaryComp.length
    ) {
      return validDrug;
    }
    return primaryComp;
  }
  return primaryComp || validDrug;
}

export function formatMedicineName(m: Pick<Medicine, 'name' | 'brandName'>): string {
  const brand = cleanMedicineField(m.brandName);
  const drug = cleanMedicineField(m.name) || (m.name || '').trim();
  if (brand && drug && brand.toLowerCase() !== drug.toLowerCase()) {
    return `${brand} · ${drug}`;
  }
  return brand || drug;
}

export function matchMedicineQuery(m: Medicine, rawQuery: string): boolean {
  const raw = rawQuery.trim().toLowerCase();
  if (!raw) return true;
  const fields = [
    cleanMedicineField(m.name),
    cleanMedicineField(m.brandName),
    cleanMedicineField(m.composition),
    cleanMedicineField(m.genericName),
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
              {(() => {
                const brand = cleanMedicineField(selectedMed.brandName);
                const drug = cleanMedicineField(selectedMed.name) || selectedMed.name;
                if (brand) {
                  return (
                    <>
                      <span>{brand}</span>
                      {drug && drug.toLowerCase() !== brand.toLowerCase() && (
                        <span className="ml-1 font-normal text-[#64748B] dark:text-[#94A3B8]">· {drug}</span>
                      )}
                    </>
                  );
                }
                return drug;
              })()}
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
                        {(() => {
                          const brand = cleanMedicineField(m.brandName);
                          const drug = cleanMedicineField(m.name) || m.name;
                          if (brand) {
                            return (
                              <>
                                <span className="font-semibold">{brand}</span>
                                {drug && drug.toLowerCase() !== brand.toLowerCase() && (
                                  <span className="ml-1.5 text-[11px] font-normal text-[#475569] dark:text-[#CBD5E1]">
                                    · {drug}
                                  </span>
                                )}
                              </>
                            );
                          }
                          return drug;
                        })()}
                      </div>
                      {getMedicineCombination(m) && (
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                          {getMedicineCombination(m)}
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

interface RxMedicineInputProps {
  medicines: Medicine[];
  value: string;
  combination?: string;
  onChange: (patch: { name: string; brandName: string; genericName: string; composition: string }) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function RxMedicineInput({
  medicines,
  value,
  combination = '',
  onChange,
  placeholder = 'Search brand or combination...',
  disabled = false,
}: RxMedicineInputProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const uniqueMeds = useMemo(() => {
    const map = new Map<
      string,
      { brand: string; combo: string; stockQty: number; searchBlob: string }
    >();
    for (const m of medicines) {
      const brand = getMedicineBrandOnly(m);
      if (!brand || PLACEHOLDER_MED_VALUES.has(brand.toLowerCase())) continue;
      const combo = getMedicineCombination(m);
      const searchBlob = [
        brand,
        combo,
        cleanMedicineField(m.name),
        cleanMedicineField(m.composition),
        cleanMedicineField(m.genericName),
        cleanMedicineField(m.strength),
        m.category || '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const key = `${brand.toLowerCase()}||${combo.toLowerCase()}`;
      const existing = map.get(key);
      if (existing) {
        existing.stockQty += Number(m.stockQty) || 0;
      } else {
        map.set(key, {
          brand,
          combo,
          stockQty: Number(m.stockQty) || 0,
          searchBlob,
        });
      }
    }
    return Array.from(map.values());
  }, [medicines]);

  const matched = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return uniqueMeds.slice(0, 25);
    return uniqueMeds.filter((m) => m.searchBlob.includes(q)).slice(0, 25);
  }, [uniqueMeds, value]);

  const inferredCombo = useMemo(() => {
    const cleanProp = cleanMedicineField(combination);
    if (cleanProp) return cleanProp;
    const q = value.trim().toLowerCase();
    if (!q) return '';
    const exact = uniqueMeds.find((m) => m.brand.toLowerCase() === q);
    return exact?.combo || '';
  }, [combination, uniqueMeds, value]);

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

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        onChange={(e) => {
          const nextVal = e.target.value;
          const exact = uniqueMeds.find((m) => m.brand.toLowerCase() === nextVal.trim().toLowerCase());
          const nextCombo = exact ? exact.combo : '';
          onChange({
            name: nextVal,
            brandName: nextVal,
            genericName: nextCombo,
            composition: nextCombo,
          });
          setOpen(true);
        }}
        className={`${inputCls} font-medium`}
      />
      {inferredCombo && (
        <div
          className="mt-1 px-0.5 text-[11px] text-[#475569] dark:text-[#94A3B8] leading-tight truncate"
          title={inferredCombo}
        >
          {inferredCombo}
        </div>
      )}

      {open && !disabled && uniqueMeds.length > 0 && (
        <div className="absolute z-50 left-0 right-0 min-w-[260px] mt-1 bg-white dark:bg-[#111827] border border-[#CBD5E1] dark:border-[#334155] rounded-lg shadow-lg overflow-hidden">
          <div className="max-h-56 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
            {matched.length === 0 ? (
              <div className="px-3 py-3 text-center text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                No stocked medicine matching &ldquo;{value}&rdquo; — custom brand name will be used.
              </div>
            ) : (
              matched.map((m, idx) => (
                <button
                  key={`${m.brand}-${idx}`}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange({
                      name: m.brand,
                      brandName: m.brand,
                      genericName: m.combo,
                      composition: m.combo,
                    });
                    setOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[#F0FDFA] dark:hover:bg-[#0F766E]/20 transition-colors flex items-start justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                      {m.brand}
                    </div>
                    {m.combo ? (
                      <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] leading-snug mt-0.5 break-words">
                        {m.combo}
                      </div>
                    ) : null}
                  </div>
                  <span
                    className={`text-[10px] font-mono tabular-nums shrink-0 mt-0.5 ${
                      m.stockQty <= 0
                        ? 'text-[#DC2626] dark:text-[#F87171]'
                        : 'text-[#047857] dark:text-[#34D399]'
                    }`}
                  >
                    Stk {m.stockQty}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
