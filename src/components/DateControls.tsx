import React from 'react';
import { Calendar, Filter } from 'lucide-react';
import { ALL_SUPPORTED_YEARS, formatDDMMYYYY, getWeekdayName } from '../lib/dateUtils';
import { t } from '../i18n';
import type { DatePreset, Language } from '../types';

export const YearSelect: React.FC<{
  value: number;
  onChange: (year: number) => void;
  includeAll?: boolean;
  allLabel?: string;
  className?: string;
  ariaLabel?: string;
}> = ({ value, onChange, includeAll, allLabel = 'All Years', className = '', ariaLabel = 'Select Year' }) => {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className={`border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-900 font-medium tabular-nums focus:outline-none focus:border-amber-500 ${className}`}
    >
      {includeAll && <option value={0}>{allLabel}</option>}
      {ALL_SUPPORTED_YEARS.map((y) => (
        <option key={y} value={y}>
          {y}
        </option>
      ))}
    </select>
  );
};

export const DatePickerWithDay: React.FC<{
  value: string;
  onChange: (yyyyMmDd: string) => void;
  lang: Language;
  label?: string;
  required?: boolean;
  className?: string;
}> = ({ value, onChange, lang, label, required, className = '' }) => {
  const dayName = getWeekdayName(value, lang);
  const formatted = formatDDMMYYYY(value);

  return (
    <div className={className}>
      {label && <label className="block text-xs font-semibold text-slate-600 mb-1">{label}</label>}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="relative flex-1">
          <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="date"
            min="2026-01-01"
            max="3000-12-31"
            required={required}
            value={value}
            onChange={(e) => {
              const v = e.target.value;
              if (!v || (v >= '2026-01-01' && v <= '3000-12-31')) {
                onChange(v);
              }
            }}
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm bg-white text-slate-900 tabular-nums focus:outline-none focus:border-amber-500"
          />
        </div>
        {value && (
          <div className="px-2.5 py-1.5 bg-slate-900 text-amber-300 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap flex items-center gap-1.5">
            <span>{formatted}</span>
            <span className="text-slate-400">•</span>
            <span className="text-white">{dayName}</span>
          </div>
        )}
      </div>
    </div>
  );
};

export const DateFilterBar: React.FC<{
  lang: Language;
  preset: DatePreset;
  onPresetChange: (p: DatePreset) => void;
  startDate: string;
  endDate: string;
  onStartDateChange: (d: string) => void;
  onEndDateChange: (d: string) => void;
  selectedYear?: number;
  onYearChange?: (y: number) => void;
  showYearSelect?: boolean;
}> = ({
  lang,
  preset,
  onPresetChange,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  selectedYear,
  onYearChange,
  showYearSelect = true,
}) => {
  const presets: Array<{ id: DatePreset; label: string }> = [
    { id: 'all', label: t(lang, 'all') },
    { id: 'today', label: t(lang, 'filterToday') },
    { id: 'yesterday', label: t(lang, 'filterYesterday') },
    { id: 'this_week', label: t(lang, 'filterThisWeek') },
    { id: 'this_month', label: t(lang, 'filterThisMonth') },
    { id: 'this_year', label: t(lang, 'filterThisYear') },
    { id: 'custom', label: t(lang, 'filterCustomRange') },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-xs space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 mr-1">
          <Filter className="w-3.5 h-3.5 text-amber-600" />
          {t(lang, 'filter')}:
        </span>
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPresetChange(p.id)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              preset === p.id
                ? 'bg-slate-900 text-amber-400'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {p.label}
          </button>
        ))}

        {showYearSelect && selectedYear !== undefined && onYearChange && (
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">{t(lang, 'year')}:</span>
            <YearSelect value={selectedYear} onChange={onYearChange} />
          </div>
        )}
      </div>

      {preset === 'custom' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <DatePickerWithDay
            lang={lang}
            label={t(lang, 'fromDate')}
            value={startDate}
            onChange={onStartDateChange}
          />
          <DatePickerWithDay
            lang={lang}
            label={t(lang, 'toDate')}
            value={endDate}
            onChange={onEndDateChange}
          />
        </div>
      )}
    </div>
  );
};
