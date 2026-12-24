import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
  swatchHex?: string;
}

interface SearchableSelectProps {
  label?: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  allowClear?: boolean;
  allowCustom?: boolean;
  customActionLabel?: string;
  onAddCustom?: (value: string) => void | Promise<void>;
  disabled?: boolean;
  emptyText?: string;
  heightClass?: string;
}

export function SearchableSelect({
  label,
  required = false,
  value,
  onChange,
  options,
  placeholder = 'Select...',
  searchPlaceholder = 'Type to search (English / اردو)...',
  allowClear = true,
  allowCustom = false,
  customActionLabel = 'Use custom:',
  onAddCustom,
  disabled = false,
  emptyText = 'No matching options',
  heightClass = 'h-10',
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 10);
    } else {
      setQuery('');
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 150);
    const tokens = q.split(/\s+/).filter(Boolean);
    const matches: SearchableOption[] = [];
    for (const opt of options) {
      const hay = `${opt.label} ${opt.value} ${opt.subtitle || ''} ${opt.badge || ''}`.toLowerCase();
      if (tokens.every((t) => hay.includes(t))) {
        matches.push(opt);
        if (matches.length >= 150) break;
      }
    }
    return matches;
  }, [options, query]);

  const selectedOption = useMemo(
    () => options.find((o) => o.value.toLowerCase() === value.trim().toLowerCase()),
    [options, value]
  );

  const trimmedQuery = query.trim();
  const exactExists = useMemo(
    () =>
      Boolean(
        trimmedQuery &&
          options.some(
            (o) =>
              o.value.trim().toLowerCase() === trimmedQuery.toLowerCase() ||
              o.label.trim().toLowerCase() === trimmedQuery.toLowerCase()
          )
      ),
    [options, trimmedQuery]
  );

  const handleSelectOption = (val: string) => {
    onChange(val);
    setOpen(false);
  };

  const handleUseCustom = () => {
    if (!trimmedQuery) return;
    onChange(trimmedQuery);
    if (onAddCustom) {
      void onAddCustom(trimmedQuery);
    }
    setOpen(false);
  };

  const renderSwatch = (swatchHex?: string) => {
    if (!swatchHex) return null;
    if (swatchHex === 'rainbow') {
      return (
        <span
          className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0 bg-gradient-to-tr from-rose-500 via-amber-400 via-emerald-500 to-indigo-600"
          aria-hidden="true"
        />
      );
    }
    return (
      <span
        className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
        style={{ backgroundColor: swatchHex }}
        aria-hidden="true"
      />
    );
  };

  return (
    <div ref={containerRef} className="relative text-xs">
      {label && (
        <label className="block font-medium text-slate-700 mb-1">
          {label} {required && <span className="text-rose-600">*</span>}
        </label>
      )}

      {/* Trigger Field */}
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((v) => !v)}
          className={`w-full ${heightClass} px-3 pe-8 rounded-lg border text-start flex items-center justify-between gap-2 transition-colors ${
            disabled
              ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
              : open
                ? 'bg-white border-[#10182D] ring-1 ring-[#10182D]/15 cursor-pointer'
                : 'bg-white border-slate-300 hover:border-slate-400 cursor-pointer'
          }`}
        >
          <span className={`flex items-center gap-1.5 min-w-0 ${value ? 'text-[#10182D] font-medium' : 'text-slate-400'}`}>
            {renderSwatch(selectedOption?.swatchHex)}
            <span className="truncate">
              {selectedOption
                ? selectedOption.subtitle
                  ? `${selectedOption.label} (${selectedOption.subtitle})`
                  : selectedOption.label
                : value || placeholder}
            </span>
          </span>
        </button>

        <div className="absolute inset-y-0 end-2 flex items-center gap-1">
          {allowClear && value && !disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
              aria-label="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 pointer-events-none transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </div>
      </div>

      {/* Hidden input for HTML5 required validation if needed */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="sr-only"
        />
      )}

      {/* Dropdown Popover */}
      {open && !disabled && (
        <div className="absolute z-40 mt-1 w-full min-w-[230px] bg-white border border-slate-300 rounded-xl shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filtered.length > 0 && exactExists) {
                    handleSelectOption(filtered[0].value);
                  } else if (allowCustom && trimmedQuery) {
                    handleUseCustom();
                  } else if (filtered.length > 0) {
                    handleSelectOption(filtered[0].value);
                  }
                } else if (e.key === 'Escape') {
                  setOpen(false);
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full text-xs bg-transparent focus:outline-none text-[#10182D]"
            />
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {allowCustom && trimmedQuery && !exactExists && (
              <button
                type="button"
                onClick={handleUseCustom}
                className="w-full px-3 py-2 text-start bg-[#FAF3DC] hover:bg-[#F5E8BA] text-[#10182D] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#A8821A] shrink-0" />
                <span className="truncate">
                  {customActionLabel} &ldquo;{trimmedQuery}&rdquo;
                </span>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-slate-400 text-[11px]">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value.toLowerCase() === value.trim().toLowerCase();
                return (
                  <button
                    key={`${opt.value}-${opt.label}`}
                    type="button"
                    onClick={() => handleSelectOption(opt.value)}
                    className={`w-full px-3 py-2 text-start flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#10182D] text-[#D6AF37]' : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      {renderSwatch(opt.swatchHex)}
                      <div className="min-w-0">
                        <div className="font-medium truncate">{opt.label}</div>
                        {opt.subtitle && (
                          <div className={`text-[11px] truncate ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                            {opt.subtitle}
                          </div>
                        )}
                      </div>
                    </div>
                    {opt.badge && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0 ${
                          isSelected ? 'bg-white/15 text-[#D6AF37]' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {opt.badge}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
