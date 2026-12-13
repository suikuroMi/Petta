'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ComboboxOption {
  value: string;
  label: string;
  subLabel?: string;
  keywords?: string;
  disabled?: boolean;
}

interface ComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  allowClear?: boolean;
  allowCustom?: boolean;
  customActionLabel?: string;
  disabled?: boolean;
  loading?: boolean;
  invalid?: boolean;
  id?: string;
  'aria-label'?: string;
  className?: string;
}

export function Combobox({
  value,
  onChange,
  options,
  placeholder = 'Select an option...',
  searchPlaceholder = 'Search...',
  emptyText = 'No matching options found.',
  allowClear = false,
  allowCustom = false,
  customActionLabel = 'Use custom value',
  disabled = false,
  loading = false,
  invalid = false,
  id,
  'aria-label': ariaLabel,
  className,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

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

  useEffect(() => {
    if (open) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  }, [open]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label} ${opt.subLabel ?? ''} ${opt.keywords ?? ''} ${opt.value}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const trimmedQuery = query.trim();
  const canUseCustom =
    allowCustom &&
    trimmedQuery.length > 0 &&
    !options.some(
      (o) =>
        o.value.toLowerCase() === trimmedQuery.toLowerCase() ||
        o.label.toLowerCase() === trimmedQuery.toLowerCase()
    );

  const selectableCount = filtered.length + (canUseCustom ? 1 : 0);

  const selectValue = (nextVal: string) => {
    onChange(nextVal);
    setOpen(false);
    setQuery('');
    setActiveIndex(0);
  };

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <div
        className={cn(
          'flex min-h-11 lg:min-h-9 w-full items-center rounded-lg border bg-white text-sm text-slate-900 shadow-xs transition-colors',
          invalid
            ? 'border-red-400 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-500/20'
            : 'border-slate-200 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20',
          disabled && 'cursor-not-allowed bg-slate-50 opacity-60'
        )}
      >
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          onClick={() => {
            if (disabled) return;
            setOpen((prev) => {
              const next = !prev;
              if (next) {
                setQuery('');
                setActiveIndex(0);
              }
              return next;
            });
          }}
          className="flex flex-1 min-w-0 items-center justify-between gap-2 px-3 py-1.5 text-left outline-none cursor-pointer disabled:cursor-not-allowed"
        >
          <span className={cn('truncate', !value && 'text-slate-400')}>
            {selectedOption
              ? selectedOption.label
              : value
              ? value
              : loading
              ? 'Loading options...'
              : placeholder}
          </span>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-slate-400 transition-transform',
              open && 'rotate-180'
            )}
          />
        </button>

        {allowClear && value && !disabled && (
          <button
            type="button"
            aria-label="Clear selection"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="mr-1.5 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 px-2.5 py-2 bg-slate-50/70">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setOpen(false);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (selectableCount > 0) {
                    setActiveIndex((prev) => (prev + 1) % selectableCount);
                  }
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (selectableCount > 0) {
                    setActiveIndex((prev) => (prev - 1 + selectableCount) % selectableCount);
                  }
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (activeIndex < filtered.length) {
                    const target = filtered[activeIndex];
                    if (target && !target.disabled) selectValue(target.value);
                  } else if (canUseCustom) {
                    selectValue(trimmedQuery);
                  }
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="rounded p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto p-1">
            {loading ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                Loading options...
              </div>
            ) : filtered.length === 0 && !canUseCustom ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                {emptyText}
              </div>
            ) : (
              <>
                {filtered.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        if (!opt.disabled) selectValue(opt.value);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                        isActive ? 'bg-emerald-50 text-emerald-950' : 'hover:bg-slate-50',
                        isSelected && 'font-semibold text-emerald-700',
                        opt.disabled && 'opacity-45 cursor-not-allowed'
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{opt.label}</div>
                        {opt.subLabel && (
                          <div className="truncate text-[11px] font-normal text-slate-500">
                            {opt.subLabel}
                          </div>
                        )}
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                    </button>
                  );
                })}

                {canUseCustom && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseEnter={() => setActiveIndex(filtered.length)}
                    onClick={() => selectValue(trimmedQuery)}
                    className={cn(
                      'mt-0.5 flex w-full items-center justify-between gap-2 rounded-lg border-t border-slate-100 px-2.5 py-2 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer',
                      activeIndex === filtered.length && 'bg-emerald-50'
                    )}
                  >
                    <span>
                      {customActionLabel}: <strong>&ldquo;{trimmedQuery}&rdquo;</strong>
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
