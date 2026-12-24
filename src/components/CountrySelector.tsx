import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Globe2, Search, ShieldAlert, X } from 'lucide-react';
import {
  WORLD_COUNTRIES,
  getCountryByIso,
  searchWorldCountries,
  type WorldCountry,
} from '../lib/worldCountries';
import { getSuggestedLanguagesForCountry } from '../lib/worldLanguages';
import type { Language } from '../types';
import { t } from '../i18n';

interface CountrySelectorProps {
  selectedIso: string;
  onSelectCountry: (country: WorldCountry) => void;
  lang?: Language;
  disabled?: boolean;
  label?: string;
  showSuggestedLanguages?: boolean;
  currentLanguage?: Language;
  onSelectLanguage?: (langCode: Language) => void;
  compact?: boolean;
}

const PRIORITY_ISOS = new Set([
  'PK',
  'SA',
  'AE',
  'QA',
  'KW',
  'OM',
  'BH',
  'GB',
  'US',
  'CA',
  'IN',
  'AF',
  'TR',
]);

export const CountrySelector: React.FC<CountrySelectorProps> = ({
  selectedIso,
  onSelectCountry,
  lang = 'en',
  disabled = false,
  label,
  showSuggestedLanguages = true,
  currentLanguage,
  onSelectLanguage,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const activeCountry = useMemo(
    () => getCountryByIso(selectedIso) || WORLD_COUNTRIES[0],
    [selectedIso]
  );

  const suggestedLangs = useMemo(
    () => getSuggestedLanguagesForCountry(activeCountry.iso2),
    [activeCountry.iso2]
  );

  const filteredCountries = useMemo(() => {
    const matches = searchWorldCountries(query, true);
    if (query.trim()) return matches;
    const priority = matches.filter((c) => PRIORITY_ISOS.has(c.iso2));
    const rest = matches.filter((c) => !PRIORITY_ISOS.has(c.iso2));
    return [...priority, ...rest];
  }, [query]);

  const handleChoose = (c: WorldCountry) => {
    if (!c.policyAllowed) return;
    onSelectCountry(c);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wider">
          {label}
        </label>
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`w-full flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white text-left transition hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed ${
          compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-sm'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="text-xl leading-none shrink-0" aria-hidden="true">
            {activeCountry.flag}
          </span>
          <span className="font-bold text-slate-900 truncate">{activeCountry.name}</span>
          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-bold shrink-0">
            {activeCountry.callingCode}
          </span>
          <span className="text-[11px] font-bold text-slate-400 hidden sm:inline shrink-0">
            {activeCountry.iso2}
          </span>
        </span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {showSuggestedLanguages && suggestedLangs.length > 0 && onSelectLanguage && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
            <Globe2 className="w-3 h-3 text-indigo-600" />
            {t(lang, 'suggestedLanguages')}:
          </span>
          {suggestedLangs.slice(0, 4).map((sl) => {
            const isSelected = currentLanguage === sl.code;
            return (
              <button
                key={sl.code}
                type="button"
                onClick={() => onSelectLanguage(sl.code)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                {sl.nativeName}
              </button>
            );
          })}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Globe2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-black truncate">{t(lang, 'selectCountry')}</h3>
                  <p className="text-[11px] text-slate-300 truncate">
                    {WORLD_COUNTRIES.length} countries & territories worldwide
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                aria-label={t(lang, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-200 bg-slate-50">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t(lang, 'searchCountry')}
                  className="w-full pl-9 pr-8 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
              {filteredCountries.length === 0 ? (
                <div className="p-8 text-center text-sm font-semibold text-slate-500">
                  {t(lang, 'noRecords')}
                </div>
              ) : (
                filteredCountries.map((c) => {
                  const isSelected = c.iso2 === activeCountry.iso2;
                  return (
                    <button
                      key={c.iso2}
                      type="button"
                      disabled={!c.policyAllowed}
                      onClick={() => handleChoose(c)}
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition ${
                        !c.policyAllowed
                          ? 'bg-slate-50 text-slate-400 cursor-not-allowed opacity-75'
                          : isSelected
                          ? 'bg-emerald-50/90 hover:bg-emerald-50'
                          : 'hover:bg-indigo-50/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-2xl leading-none shrink-0" aria-hidden="true">
                          {c.flag}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {c.name}
                            </span>
                            <span className="text-[11px] font-bold text-slate-400">
                              {c.iso2}
                            </span>
                          </div>
                          {!c.policyAllowed && c.policyNote && (
                            <p className="text-[11px] font-semibold text-rose-600 flex items-center gap-1 mt-0.5">
                              <ShieldAlert className="w-3 h-3 shrink-0" />
                              <span>{c.policyNote}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono font-bold text-slate-800">
                          {c.callingCode}
                        </span>
                        {isSelected && c.policyAllowed && (
                          <Check className="w-4 h-4 text-emerald-600" />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
