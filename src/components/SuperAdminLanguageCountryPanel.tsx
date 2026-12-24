import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Globe2,
  Languages,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { WORLD_COUNTRIES, searchWorldCountries } from '../lib/worldCountries';
import {
  WORLD_LANGUAGES,
  getLanguageMeta,
} from '../lib/worldLanguages';
import {
  defaultPlatformLanguageSettings,
  savePlatformLanguageSettings,
  subscribePlatformLanguageSettings,
} from '../lib/firebaseAuthShop';
import { registerCustomLanguageTranslations } from '../i18n';
import type { Language, PlatformLanguageSettings, User, WorldLanguageMeta } from '../types';

interface SuperAdminLanguageCountryPanelProps {
  lang: Language;
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminLanguageCountryPanel({
  user,
  onNotify,
}: SuperAdminLanguageCountryPanelProps) {
  const [settings, setSettings] = useState<PlatformLanguageSettings>(defaultPlatformLanguageSettings);
  const [saving, setSaving] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [langSearch, setLangSearch] = useState('');

  // Custom language creator state
  const [customForm, setCustomForm] = useState({
    code: '',
    name: '',
    nativeName: '',
    dir: 'ltr' as 'ltr' | 'rtl',
    countries: '',
    sampleGreeting: '',
  });

  useEffect(() => {
    return subscribePlatformLanguageSettings((cfg) => {
      setSettings(cfg);
    });
  }, []);

  const filteredCountries = useMemo(
    () => searchWorldCountries(countrySearch, true),
    [countrySearch]
  );

  const allLanguages = useMemo(() => {
    const map = new Map<string, WorldLanguageMeta>();
    for (const item of WORLD_LANGUAGES) map.set(item.code, item);
    for (const c of settings.customLanguages || []) {
      map.set(c.code, {
        code: c.code,
        name: c.name,
        nativeName: c.nativeName,
        dir: c.dir,
        countryAssociations: c.countryAssociations || [],
        samplePreview: c.translations?.welcomeBack || c.nativeName,
        enabled: true,
        isCustom: true,
      });
    }
    const q = langSearch.trim().toLowerCase();
    const list = Array.from(map.values());
    if (!q) return list;
    return list.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q) ||
        l.countryAssociations.some((ca) => ca.toLowerCase().includes(q))
    );
  }, [settings.customLanguages, langSearch]);

  const enabledSet = useMemo(
    () => new Set(settings.enabledLanguages || []),
    [settings.enabledLanguages]
  );

  const persistSettings = async (next: PlatformLanguageSettings, msg: string) => {
    setSaving(true);
    try {
      const saved = await savePlatformLanguageSettings(user, next);
      setSettings(saved);
      onNotify(msg);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save language settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLanguageEnabled = async (code: string) => {
    if (code === 'en' || code === 'ur') {
      onNotify('Core languages English (en) and Urdu (ur) always remain enabled.', 'error');
      return;
    }
    const current = new Set(settings.enabledLanguages || []);
    if (current.has(code)) {
      current.delete(code);
    } else {
      current.add(code);
    }
    const nextEnabled = Array.from(current);
    await persistSettings(
      { ...settings, enabledLanguages: nextEnabled },
      `Language "${getLanguageMeta(code).name}" ${current.has(code) ? 'enabled' : 'disabled'} platform-wide.`
    );
  };

  const handleChangeDefaultLang = async (code: string) => {
    const nextEnabled = enabledSet.has(code)
      ? settings.enabledLanguages
      : [...settings.enabledLanguages, code];
    await persistSettings(
      {
        ...settings,
        defaultLanguage: code,
        enabledLanguages: nextEnabled,
      },
      `Platform default fallback language set to ${getLanguageMeta(code).name}.`
    );
  };

  const handleAddCustomLanguage = async (e: FormEvent) => {
    e.preventDefault();
    const code = customForm.code.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (!code || code.length < 2) {
      onNotify('Please enter a valid language code (e.g. sd, bal, uz).', 'error');
      return;
    }
    if (!customForm.name.trim() || !customForm.nativeName.trim()) {
      onNotify('Both English name and native script name are required.', 'error');
      return;
    }
    const assoc = customForm.countries
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const translations = customForm.sampleGreeting.trim()
      ? { welcomeBack: customForm.sampleGreeting.trim() }
      : undefined;
    if (translations) {
      registerCustomLanguageTranslations(code, translations);
    }

    const existingCustom = (settings.customLanguages || []).filter((c) => c.code !== code);
    const nextCustom = [
      ...existingCustom,
      {
        code,
        name: customForm.name.trim(),
        nativeName: customForm.nativeName.trim(),
        dir: customForm.dir,
        countryAssociations: assoc.length > 0 ? assoc : ['Global'],
        ...(translations ? { translations } : {}),
      },
    ];
    const nextEnabled = Array.from(new Set([...settings.enabledLanguages, code]));
    await persistSettings(
      {
        ...settings,
        customLanguages: nextCustom,
        enabledLanguages: nextEnabled,
      },
      `Custom language "${customForm.nativeName.trim()} (${code})" added and enabled.`
    );
    setCustomForm({
      code: '',
      name: '',
      nativeName: '',
      dir: 'ltr',
      countries: '',
      sampleGreeting: '',
    });
  };

  const handleRemoveCustomLanguage = async (code: string) => {
    const nextCustom = (settings.customLanguages || []).filter((c) => c.code !== code);
    const nextEnabled = (settings.enabledLanguages || []).filter((c: string) => c !== code);
    await persistSettings(
      {
        ...settings,
        customLanguages: nextCustom,
        enabledLanguages: nextEnabled,
        defaultLanguage:
          settings.defaultLanguage === code ? 'en' : settings.defaultLanguage,
      },
      `Removed custom language "${code}".`
    );
  };

  const blockedCountriesCount = WORLD_COUNTRIES.filter((c) => !c.policyAllowed).length;

  return (
    <div className="space-y-6 text-xs">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-slate-500 font-semibold flex items-center justify-between">
            <span>Worldwide Countries</span>
            <Globe2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-[#090B10] mt-1 tabular-nums">
            {WORLD_COUNTRIES.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            195 countries + territories ({blockedCountriesCount} policy restricted)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-slate-500 font-semibold flex items-center justify-between">
            <span>Active Languages</span>
            <Languages className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold text-[#090B10] mt-1 tabular-nums">
            {settings.enabledLanguages.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {WORLD_LANGUAGES.length} built-in + {(settings.customLanguages || []).length} custom
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-slate-500 font-semibold">Platform Default Language</div>
          <select
            value={settings.defaultLanguage || 'en'}
            disabled={saving}
            onChange={(e) => void handleChangeDefaultLang(e.target.value)}
            className="mt-2 w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-xs"
          >
            {allLanguages.map((l) => (
              <option key={`def_${l.code}`} value={l.code}>
                {l.nativeName} — {l.name} ({l.code})
              </option>
            ))}
          </select>
        </div>

        <div className="bg-[#090B10] border border-[#D4AF37]/40 rounded-xl p-4 text-white">
          <div className="text-[#D4AF37] font-bold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" />
            <span>Personal Language Isolation</span>
          </div>
          <p className="text-[11px] text-slate-300 mt-1.5 leading-relaxed">
            Each Owner, Employee, and Super Admin keeps their own isolated language preference without overwriting other accounts.
          </p>
        </div>
      </div>

      {/* Add Custom Language + Manage 40+ Built-in Languages */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <form
          onSubmit={handleAddCustomLanguage}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 h-fit"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <Plus className="w-4 h-4 text-[#A8821A]" />
            <h3 className="font-bold text-sm text-[#090B10]">Add Custom Language</h3>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Language Code *</label>
              <input
                required
                placeholder="e.g. sd or bal"
                value={customForm.code}
                onChange={(e) => setCustomForm({ ...customForm, code: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Text Direction *</label>
              <select
                value={customForm.dir}
                onChange={(e) =>
                  setCustomForm({ ...customForm, dir: e.target.value as 'ltr' | 'rtl' })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="ltr">LTR (Left-to-Right)</option>
                <option value="rtl">RTL (Right-to-Left)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">English Name *</label>
            <input
              required
              placeholder="e.g. Sindhi"
              value={customForm.name}
              onChange={(e) => setCustomForm({ ...customForm, name: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Native Script Name *</label>
            <input
              required
              placeholder="e.g. سنڌي"
              value={customForm.nativeName}
              onChange={(e) => setCustomForm({ ...customForm, nativeName: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Country Associations (Comma-separated)
            </label>
            <input
              placeholder="e.g. Pakistan, India"
              value={customForm.countries}
              onChange={(e) => setCustomForm({ ...customForm, countries: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Welcome Headline Override (Optional)
            </label>
            <input
              placeholder="Custom welcome greeting..."
              value={customForm.sampleGreeting}
              onChange={(e) => setCustomForm({ ...customForm, sampleGreeting: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full h-10 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Add & Enable Language'}
          </button>
        </form>

        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-[#090B10]">
                Platform Languages Catalog ({allLanguages.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Enable or disable languages shown to users worldwide. RTL/LTR direction switches automatically.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
              <input
                value={langSearch}
                onChange={(e) => setLangSearch(e.target.value)}
                placeholder="Search languages or countries..."
                className="w-full h-9 ps-8 pe-3 rounded-lg border border-slate-300 text-xs"
              />
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
            {allLanguages.map((l) => {
              const isEnabled = enabledSet.has(l.code);
              const isCore = l.code === 'en' || l.code === 'ur';
              return (
                <div
                  key={`adm_lang_${l.code}`}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 text-sm">{l.nativeName}</span>
                      <span className="text-slate-600 font-semibold">{l.name}</span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                        {l.code}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          l.dir === 'rtl'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-indigo-50 text-indigo-700'
                        }`}
                      >
                        {l.dir}
                      </span>
                      {l.isCustom && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Custom
                        </span>
                      )}
                    </div>
                    {l.countryAssociations.length > 0 && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Suggested for: {l.countryAssociations.join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {l.isCustom && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleRemoveCustomLanguage(l.code)}
                        className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Remove custom language"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving || isCore}
                      onClick={() => void handleToggleLanguageEnabled(l.code)}
                      className={`h-8 px-3 rounded-lg font-bold text-[11px] border cursor-pointer disabled:opacity-60 ${
                        isEnabled
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      {isCore ? 'Core Enabled' : isEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Global Countries & Calling Codes Directory */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm text-[#090B10]">
              Global Country &amp; Calling Code Directory ({filteredCountries.length} / {WORLD_COUNTRIES.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Official flags, ISO-3166 codes, international dialing prefixes, digit validation rules, and suggested languages.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
            <input
              value={countrySearch}
              onChange={(e) => setCountrySearch(e.target.value)}
              placeholder="Search country name, +code, or ISO..."
              className="w-full h-9 ps-8 pe-3 rounded-lg border border-slate-300 text-xs"
            />
          </div>
        </div>
        <div className="overflow-x-auto max-h-[380px]">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase sticky top-0">
              <tr>
                <th className="py-2.5 px-3">Country / Territory</th>
                <th className="py-2.5 px-3">ISO</th>
                <th className="py-2.5 px-3">Dialing Code</th>
                <th className="py-2.5 px-3">National Digits</th>
                <th className="py-2.5 px-3">Suggested Languages</th>
                <th className="py-2.5 px-3">Policy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCountries.map((c) => (
                <tr key={c.iso2} className="hover:bg-slate-50">
                  <td className="py-2 px-3 font-semibold text-slate-900">
                    <span className="me-2 text-base">{c.flag}</span>
                    <span>{c.name}</span>
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-600">{c.iso2}</td>
                  <td className="py-2 px-3 font-mono font-bold text-emerald-700">{c.callingCode}</td>
                  <td className="py-2 px-3 tabular-nums text-slate-600">
                    {c.nationalMinLen === c.nationalMaxLen
                      ? `${c.nationalMinLen} digits`
                      : `${c.nationalMinLen}–${c.nationalMaxLen} digits`}
                  </td>
                  <td className="py-2 px-3 text-slate-700">
                    {c.suggestedLanguages.map((code) => getLanguageMeta(code).nativeName).join(' · ')}
                  </td>
                  <td className="py-2 px-3">
                    {c.policyAllowed ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> Supported
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold">
                        <ShieldAlert className="w-3 h-3" /> Restricted
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
