'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export function parseCsvList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function joinCsvList(items: string[]): string {
  return items.map((s) => s.trim()).filter(Boolean).join(', ');
}

interface MultiSelectProps {
  values: string[];
  onChange: (values: string[]) => void;
  options: string[];
  placeholder?: string;
  allowCustom?: boolean;
  exclusiveNoneValue?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}

export function MultiSelect({
  values,
  onChange,
  options,
  placeholder = 'Select one or more...',
  allowCustom = true,
  exclusiveNoneValue,
  disabled = false,
  invalid = false,
  className,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const allOptions = useMemo(() => {
    const merged = new Set([...options, ...values]);
    return Array.from(merged);
  }, [options, values]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((opt) => opt.toLowerCase().includes(q));
  }, [allOptions, query]);

  const trimmed = query.trim();
  const canAddCustom =
    allowCustom &&
    trimmed.length > 0 &&
    !allOptions.some((o) => o.toLowerCase() === trimmed.toLowerCase());

  const toggleItem = (item: string) => {
    if (disabled) return;
    const exists = values.includes(item);
    if (exists) {
      onChange(values.filter((v) => v !== item));
      return;
    }
    if (exclusiveNoneValue && item === exclusiveNoneValue) {
      onChange([item]);
      return;
    }
    const base = exclusiveNoneValue
      ? values.filter((v) => v !== exclusiveNoneValue)
      : values;
    onChange([...base, item]);
  };

  return (
    <div className={cn('space-y-1.5', className)}>
      <div
        className={cn(
          'rounded-lg border bg-white px-2.5 py-2 shadow-xs transition-colors',
          invalid ? 'border-red-400' : 'border-slate-200',
          disabled && 'opacity-60 cursor-not-allowed bg-slate-50'
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-1 flex-wrap items-center gap-1.5 min-w-0">
            {values.length === 0 ? (
              <span className="text-xs text-slate-400 px-0.5">{placeholder}</span>
            ) : (
              values.map((val) => (
                <span
                  key={val}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-900"
                >
                  <span className="truncate max-w-[14rem]">{val}</span>
                  {!disabled && (
                    <button
                      type="button"
                      aria-label={`Remove ${val}`}
                      onClick={() => toggleItem(val)}
                      className="rounded hover:bg-emerald-100 p-0.5 text-emerald-700 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))
            )}
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen((p) => !p)}
            aria-expanded={open}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <span>{open ? 'Done' : 'Choose'}</span>
            <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} />
          </button>
        </div>

        {open && !disabled && (
          <div className="mt-2 border-t border-slate-100 pt-2 space-y-2">
            <div className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1">
              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canAddCustom) {
                    e.preventDefault();
                    toggleItem(trimmed);
                    setQuery('');
                  }
                }}
                placeholder={allowCustom ? 'Filter or type custom item...' : 'Filter options...'}
                className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 outline-none"
              />
              {values.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-[11px] text-slate-500 hover:text-red-600 cursor-pointer shrink-0"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1">
              {filtered.map((opt) => {
                const selected = values.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleItem(opt)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                      selected
                        ? 'bg-emerald-50 text-emerald-900 font-medium'
                        : 'text-slate-700 hover:bg-slate-50'
                    )}
                  >
                    <span className="truncate">{opt}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                  </button>
                );
              })}
            </div>

            {canAddCustom && (
              <button
                type="button"
                onClick={() => {
                  toggleItem(trimmed);
                  setQuery('');
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add &ldquo;{trimmed}&rdquo;
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
