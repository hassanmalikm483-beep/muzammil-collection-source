import React, { useEffect, useMemo, useState } from 'react';
import { Tag, Plus, Search, Edit2, Trash2, X, Package, Check } from 'lucide-react';
import { DEFAULT_CLOTHING_BRANDS } from '../lib/clothingCatalog';
import {
  deleteBrandFromShop,
  subscribeShopBrands,
  subscribeShopProducts,
  upsertBrandInShop,
} from '../lib/firebaseStoreOps';
import { t } from '../i18n';
import { formatDateWithDay } from '../lib/dateUtils';
import type { Brand, Language, Product, User } from '../types';

export const BrandManagementView: React.FC<{
  lang: Language;
  user: User;
  onSelectBrandForStock?: (brandName: string) => void;
}> = ({ lang, user, onSelectBrandForStock }) => {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Brand | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [addingSuggested, setAddingSuggested] = useState<string>('');

  const canManage = user.role === 'owner' || user.role === 'super_admin' || user.permissions.canManageStock;
  const isOwner = user.role === 'owner' || user.role === 'super_admin';

  useEffect(() => {
    setLoading(true);
    const unsubBrands = subscribeShopBrands(user.shopId, (rows) => {
      setBrands(rows);
      setLoading(false);
    });
    const unsubProds = subscribeShopProducts(user.shopId, false, (rows) => {
      setProducts(rows);
    });
    return () => {
      unsubBrands();
      unsubProds();
    };
  }, [user.shopId]);

  const productCountByBrand = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      const key = (p.brand_name || '').trim().toLowerCase();
      if (key) map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [products]);

  const existingBrandSet = useMemo(
    () => new Set(brands.map((b) => b.name.trim().toLowerCase())),
    [brands]
  );

  const filteredBrands = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter(
      (b) => b.name.toLowerCase().includes(q) || (b.description || '').toLowerCase().includes(q)
    );
  }, [brands, search]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setError('');
    setModalOpen(true);
  };

  const openEdit = (b: Brand) => {
    setEditing(b);
    setName(b.name);
    setDescription(b.description || '');
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError('');
    try {
      await upsertBrandInShop(user.shopId, user, name.trim(), description.trim(), editing?.id);
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save brand');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAddKnownBrand = async (brandName: string) => {
    if (!canManage || existingBrandSet.has(brandName.toLowerCase())) return;
    setAddingSuggested(brandName);
    setError('');
    try {
      await upsertBrandInShop(user.shopId, user, brandName, '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add brand');
    } finally {
      setAddingSuggested('');
    }
  };

  const handleAddAllKnownBrands = async () => {
    if (!canManage) return;
    const missing = DEFAULT_CLOTHING_BRANDS.filter((b) => !existingBrandSet.has(b.toLowerCase()));
    if (missing.length === 0) return;
    setAddingSuggested('__ALL__');
    setError('');
    try {
      for (const b of missing) {
        await upsertBrandInShop(user.shopId, user, b, '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import brands');
    } finally {
      setAddingSuggested('');
    }
  };

  const handleDelete = async (b: Brand) => {
    setError('');
    try {
      await deleteBrandFromShop(user.shopId, b.id, user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete brand');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Tag className="w-5 h-5 text-amber-600" />
            {t(lang, 'navBrands')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {lang === 'ur'
              ? 'اپنے کپڑوں کے برانڈز شامل کریں اور ہر پروڈکٹ کے ساتھ منسلک کریں (کسی پروڈکٹ پر خودکار برانڈ نہیں لگایا جاتا)'
              : 'Manage custom & Pakistani clothing brands. Brands are never auto-assigned to any product without selection.'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-amber-400 text-xs font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'addBrand')}
          </button>
        )}
      </div>

      {/* Built-in Ready Clothing Brands Directory (19 Brands) */}
      {canManage && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-[#10182D]">
                {lang === 'ur' ? 'مقبول پاکستانی و ریڈی میڈ برانڈز (فوری شامل کریں)' : 'Quick-Add Known Clothing Brands (19 Built-in)'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {lang === 'ur'
                  ? 'کسی بھی برانڈ پر کلک کر کے دکان کی لسٹ میں شامل کریں'
                  : 'Click any brand to add it to your shop directory, or add any custom brand above.'}
              </p>
            </div>
            <button
              type="button"
              disabled={addingSuggested === '__ALL__' || DEFAULT_CLOTHING_BRANDS.every((b) => existingBrandSet.has(b.toLowerCase()))}
              onClick={() => void handleAddAllKnownBrands()}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-[#10182D] cursor-pointer disabled:opacity-50"
            >
              {addingSuggested === '__ALL__' ? t(lang, 'loading') : 'Add All Built-in Brands'}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_CLOTHING_BRANDS.map((defBrand) => {
              const added = existingBrandSet.has(defBrand.toLowerCase());
              return (
                <button
                  key={defBrand}
                  type="button"
                  disabled={added || addingSuggested === defBrand}
                  onClick={() => void handleQuickAddKnownBrand(defBrand)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    added
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 cursor-default'
                      : 'bg-white border-slate-200 hover:border-[#10182D] text-[#10182D] cursor-pointer'
                  }`}
                >
                  {added ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 text-[#A8821A]" />}
                  <span>{defBrand}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-xs">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'ur' ? 'برانڈ کے نام سے تلاش کریں...' : 'Search brands by name or description...'}
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">{error}</div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          {t(lang, 'loading')}
        </div>
      ) : filteredBrands.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Tag className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-700">{t(lang, 'noRecords')}</p>
          <p className="text-xs text-slate-500 mt-1">
            {lang === 'ur'
              ? 'ابھی کوئی برانڈ شامل نہیں کیا گیا۔ اوپر بٹن سے نیا برانڈ بنائیں یا فوری فہرست سے منتخب کریں۔'
              : 'Zero brands configured yet. Click "Add Brand" or quick-add from the directory above.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredBrands.map((b) => {
            const count = productCountByBrand.get(b.name.trim().toLowerCase()) ?? b.product_count ?? 0;
            return (
              <div key={b.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-slate-900 text-base">{b.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{b.description || '-'}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-semibold tabular-nums">
                      <Package className="w-3.5 h-3.5 text-amber-600" />
                      {count}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-2 tabular-nums">
                    {formatDateWithDay(b.created_at.slice(0, 10), lang)}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                  {onSelectBrandForStock ? (
                    <button
                      type="button"
                      onClick={() => onSelectBrandForStock(b.name)}
                      className="text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
                    >
                      {lang === 'ur' ? 'اسٹاک دیکھیں ←' : 'View Brand Stock →'}
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-1.5">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openEdit(b)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                        title={t(lang, 'edit')}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(b)}
                        className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title={t(lang, 'delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-slate-900 px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-bold text-amber-400">
                {editing ? t(lang, 'editBrand') : t(lang, 'addBrand')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'brandName')} *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === 'ur' ? 'مثال: گولڈن تھریڈ / کسٹم برانڈ' : 'Enter any custom brand name...'}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'description')}</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-amber-400 text-xs font-semibold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? t(lang, 'loading') : t(lang, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
