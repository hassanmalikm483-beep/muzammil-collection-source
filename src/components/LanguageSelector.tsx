import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Globe2, Search, Sparkles, X } from 'lucide-react';
import type { Language } from '../types';
import {
  getAllWorldLanguages,
  getLanguageMeta,
  getSuggestedLanguagesForCountry,
  searchWorldLanguages,
} from '../lib/worldLanguages';
import { t } from '../i18n';

interface LanguageSelectorProps {
  selectedLanguage: Language;
  onSelectLanguage: (langCode: Language) => void;
  countryIso?: string | null;
  compact?: boolean;
  darkButton?: boolean;
  label?: string;
  showPersonalHint?: boolean;
  disabled?: boolean;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  selectedLanguage,
  onSelectLanguage,
  countryIso,
  compact = false,
  darkButton = false,
  label,
  showPersonalHint = false,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const activeMeta = useMemo(
    () => getLanguageMeta(selectedLanguage),
    [selectedLanguage]
  );

  const previewLangCode = hoveredCode || selectedLanguage || 'en';
  const previewMeta = useMemo(() => getLanguageMeta(previewLangCode), [previewLangCode]);

  const suggested = useMemo(
    () => (countryIso ? getSuggestedLanguagesForCountry(countryIso) : []),
    [countryIso]
  );

  const filteredLanguages = useMemo(
    () => searchWorldLanguages(query, false),
    [query]
  );

  const allCount = useMemo(() => getAllWorldLanguages(false).length, []);

  const handleChoose = (code: string) => {
    onSelectLanguage(code as Language);
    setOpen(false);
    setQuery('');
    setHoveredCode(null);
  };

  return (
    <div className={compact ? 'inline-block' : 'space-y-1.5'}>
      {label && !compact && (
        <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wider">
          {label}
        </label>
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        title={`${t(selectedLanguage, 'selectLanguage')} (${activeMeta.name})`}
        className={
          compact
            ? `flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition whitespace-nowrap ${
                darkButton
                  ? 'bg-slate-800 hover:bg-slate-700 text-amber-300 border-slate-700'
                  : 'bg-white/95 hover:bg-white text-slate-800 border-slate-300 shadow-sm'
              }`
            : 'w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-left hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <Globe2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          <span className="font-bold truncate">{activeMeta.nativeName}</span>
          {!compact && (
            <span className="text-xs text-slate-500 font-semibold truncate">
              ({activeMeta.name})
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-black uppercase shrink-0">
            {activeMeta.dir}
          </span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
      </button>

      {showPersonalHint && !compact && (
        <p className="text-[11px] font-medium text-slate-500">
          {t(selectedLanguage, 'personalLanguageHint')}
        </p>
      )}

      {open && (
        <div className="fixed inset-0 z-[130] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Globe2 className="w-5 h-5 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-black truncate">
                    {t(selectedLanguage, 'selectLanguage')} ({allCount}+ Languages)
                  </h3>
                  <p className="text-[11px] text-slate-300 truncate">
                    {t(selectedLanguage, 'personalLanguageHint')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                aria-label={t(selectedLanguage, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t(selectedLanguage, 'searchLanguage')}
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

              {suggested.length > 0 && !query.trim() && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-black text-indigo-700 flex items-center gap-1 mr-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    {t(selectedLanguage, 'suggestedLanguages')}:
                  </span>
                  {suggested.map((item) => (
                    <button
                      key={`sug-${item.code}`}
                      type="button"
                      onMouseEnter={() => setHoveredCode(item.code)}
                      onClick={() => handleChoose(item.code)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                        selectedLanguage === item.code
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-50'
                      }`}
                    >
                      {item.nativeName} · {item.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-y-auto flex-1 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-2 p-3">
              {filteredLanguages.length === 0 ? (
                <div className="col-span-full p-8 text-center text-sm font-semibold text-slate-500">
                  {t(selectedLanguage, 'noRecords')}
                </div>
              ) : (
                filteredLanguages.map((langItem) => {
                  const isActive = selectedLanguage === langItem.code;
                  return (
                    <button
                      key={langItem.code}
                      type="button"
                      onMouseEnter={() => setHoveredCode(langItem.code)}
                      onFocus={() => setHoveredCode(langItem.code)}
                      onClick={() => handleChoose(langItem.code)}
                      className={`p-3 rounded-xl border text-left transition flex items-start justify-between gap-2 ${
                        isActive
                          ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-500'
                          : 'bg-white border-slate-200 hover:border-indigo-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-slate-900">
                            {langItem.nativeName}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                              langItem.dir === 'rtl'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {langItem.dir}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-600 truncate">
                          {langItem.name} ({langItem.code})
                        </p>
                        {langItem.countryAssociations.length > 0 && (
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">
                            {langItem.countryAssociations.slice(0, 3).join(', ')}
                          </p>
                        )}
                      </div>
                      {isActive && <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />}
                    </button>
                  );
                })
              )}
            </div>

            <div
              dir={previewMeta.dir}
              className="px-4 py-3 bg-slate-900 text-white border-t border-slate-800 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-black uppercase text-amber-400">
                <span>
                  {t(previewLangCode, 'translationPreview')}: {previewMeta.nativeName} (
                  {previewMeta.dir.toUpperCase()})
                </span>
              </div>
              <p className="text-xs text-slate-200 font-semibold">
                {t(previewLangCode, 'welcomeBack')} · {t(previewLangCode, 'navSales')} ·{' '}
                {t(previewLangCode, 'totalSales')} · {t(previewLangCode, 'whatsappNumber')}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
