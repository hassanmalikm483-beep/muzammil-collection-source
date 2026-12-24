import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, FileSpreadsheet, Percent, Plus, Trash2 } from 'lucide-react';
import {
  computeDiscountReportData,
  createDiscountRuleInShop,
  deleteDiscountInShop,
  fetchShopDiscounts,
  subscribeShopCustomers,
  subscribeShopProducts,
  subscribeShopSales,
  updateDiscountStatusInShop,
} from '../lib/firebaseStoreOps';
import { downloadTablePDF, exportToExcel } from '../lib/exportUtils';
import { formatPKR, t } from '../i18n';
import type { Customer, DiscountRule, Language, Product, Sale, User } from '../types';

interface DiscountsViewProps {
  lang: Language;
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onOpenMarketplaceOffers?: () => void;
}

export function DiscountsView({ lang, user, onNotify, onOpenMarketplaceOffers }: DiscountsViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const canManage = isOwner || user.permissions.canManageDiscounts;

  const [tab, setTab] = useState<'rules' | 'reports'>('rules');
  const [statusFilter, setStatusFilter] = useState('');
  const [rules, setRules] = useState<DiscountRule[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);

  const [form, setForm] = useState({
    title: '',
    scope: 'product' as 'product' | 'category' | 'variant' | 'customer' | 'bill',
    target_product_id: '',
    target_category: '',
    target_color: '',
    target_size: '',
    target_customer_id: '',
    discount_type: 'percentage' as 'percentage' | 'fixed',
    discount_value: 10,
    start_date: '',
    end_date: '',
    status: 'active',
    reason: '',
  });

  const loadRules = useCallback(async () => {
    try {
      const dRows = await fetchShopDiscounts(user.shopId);
      setRules(dRows);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load discount rules', 'error');
    }
  }, [user.shopId, onNotify]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  useEffect(() => {
    const unsubP = subscribeShopProducts(user.shopId, false, setProducts);
    const unsubC = subscribeShopCustomers(user.shopId, false, setCustomers);
    const unsubS = subscribeShopSales(user.shopId, isOwner, setSales);
    return () => {
      unsubP();
      unsubC();
      unsubS();
    };
  }, [user.shopId, isOwner]);

  const filteredRules = useMemo(() => {
    if (!statusFilter) return rules;
    return rules.filter((r) => (r.effective_status || r.status).toLowerCase() === statusFilter);
  }, [rules, statusFilter]);

  const report = useMemo(() => (isOwner ? computeDiscountReportData(sales) : null), [isOwner, sales]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    try {
      await createDiscountRuleInShop(user.shopId, user, form);
      onNotify('Discount rule created');
      setForm({ ...form, title: '', reason: '' });
      await loadRules();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create discount', 'error');
    }
  };

  const toggleStatus = async (r: DiscountRule) => {
    if (!canManage) return;
    const next = r.status === 'active' ? 'inactive' : 'active';
    try {
      await updateDiscountStatusInShop(user.shopId, r.id, next);
      await loadRules();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status', 'error');
    }
  };

  const deleteRule = async (id: string) => {
    if (!isOwner) return;
    try {
      await deleteDiscountInShop(user.shopId, id);
      await loadRules();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete discount', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#090B10]">{t(lang, 'navDiscounts')}</h2>
          {onOpenMarketplaceOffers && isOwner && (
            <button
              type="button"
              onClick={onOpenMarketplaceOffers}
              className="mt-1 text-xs font-semibold text-[#A8821A] hover:underline cursor-pointer"
            >
              Manage Online B1G1 / B2G1 / Coupon Offers &amp; Promo Posters →
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'rules' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
          >
            Offers &amp; Rules ({filteredRules.length})
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setTab('reports')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'reports' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
            >
              Discount Reports
            </button>
          )}
        </div>
      </div>

      {tab === 'rules' || !isOwner ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {canManage && (
            <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs h-fit">
              <h3 className="font-semibold text-sm text-[#090B10] flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#A8821A]" /> Create Discount Offer
              </h3>
              <input
                required
                placeholder="Offer Title *"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
              <select
                value={form.scope}
                onChange={(e) =>
                  setForm({
                    ...form,
                    scope: e.target.value as 'product' | 'category' | 'variant' | 'customer' | 'bill',
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="product">Product-Specific Offer</option>
                <option value="category">Category-Specific Offer</option>
                <option value="variant">Color &amp; Size Offer</option>
                <option value="customer">Customer Discount</option>
                <option value="bill">Bill Discount Rule</option>
              </select>

              {form.scope === 'product' && (
                <select
                  value={form.target_product_id}
                  onChange={(e) => setForm({ ...form, target_product_id: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Select Product</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.product_code})
                    </option>
                  ))}
                </select>
              )}

              {form.scope === 'category' && (
                <input
                  placeholder="Category Name"
                  value={form.target_category}
                  onChange={(e) => setForm({ ...form, target_category: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              )}

              {form.scope === 'variant' && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    placeholder={t(lang, 'color')}
                    value={form.target_color}
                    onChange={(e) => setForm({ ...form, target_color: e.target.value })}
                    className="h-10 px-3 rounded-lg border border-slate-300"
                  />
                  <input
                    placeholder={t(lang, 'size')}
                    value={form.target_size}
                    onChange={(e) => setForm({ ...form, target_size: e.target.value })}
                    className="h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
              )}

              {form.scope === 'customer' && (
                <select
                  value={form.target_customer_id}
                  onChange={(e) => setForm({ ...form, target_customer_id: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Select Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone || c.customer_code})
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={form.discount_type}
                  onChange={(e) => setForm({ ...form, discount_type: e.target.value as 'percentage' | 'fixed' })}
                  className="h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="percentage">{t(lang, 'percentage')}</option>
                  <option value="fixed">{t(lang, 'fixedPkr')}</option>
                </select>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={form.discount_value}
                  onChange={(e) => setForm({ ...form, discount_value: Math.max(0, Number(e.target.value)) })}
                  className="h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-500">Start Date</label>
                  <input
                    type="date"
                    value={form.start_date}
                    onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">End Date</label>
                  <input
                    type="date"
                    value={form.end_date}
                    onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <input
                placeholder={t(lang, 'discountReason')}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />

              <button type="submit" className="w-full h-10 rounded-lg bg-[#0F172A] text-[#D4AF37] font-semibold cursor-pointer">
                {t(lang, 'save')}
              </button>
            </form>
          )}

          <div className={`${canManage ? 'lg:col-span-2' : 'lg:col-span-3'} space-y-3`}>
            <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-2 text-xs">
              {['', 'active', 'scheduled', 'inactive', 'expired'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                    statusFilter === st ? 'bg-[#0F172A] text-[#D4AF37]' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {st ? st.toUpperCase() : t(lang, 'all')}
                </button>
              ))}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {filteredRules.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredRules.map((r) => (
                    <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-semibold text-sm text-[#090B10] flex items-center gap-2">
                          <Percent className="w-3.5 h-3.5 text-[#A8821A]" />
                          {r.title}
                        </div>
                        <div className="text-slate-500 mt-0.5 tabular-nums">
                          {r.scope} · {r.discount_type === 'percentage' ? `${r.discount_value}%` : formatPKR(r.discount_value)}
                          {r.start_date || r.end_date ? ` · ${r.start_date || '...'} → ${r.end_date || '...'}` : ''}
                          {` · ${r.effective_status || r.status}`}
                        </div>
                      </div>

                      {canManage && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void toggleStatus(r)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                          >
                            {r.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                          {isOwner && (
                            <button type="button" onClick={() => void deleteRule(r.id)} className="p-1.5 text-red-600 cursor-pointer">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() =>
                downloadTablePDF(
                  'Discount Report',
                  `Logs: ${report?.logs.length || 0}`,
                  ['Date', 'Invoice', 'Scope', 'Product', 'Customer', 'Amount (PKR)', 'Employee', 'Reason'],
                  (report?.logs || []).map((l) => [
                    l.tx_date,
                    l.invoice_number,
                    l.scope,
                    l.product_name || '-',
                    l.customer_name || '-',
                    l.discount_amount,
                    l.employee_name,
                    l.reason,
                  ]),
                  'muzammil-discount-report'
                )
              }
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> {t(lang, 'downloadPdf')}
            </button>
            <button
              type="button"
              onClick={() =>
                exportToExcel(
                  [
                    { name: 'DiscountLogs', data: report?.logs || [] },
                    { name: 'ByProduct', data: report?.byProduct || [] },
                    { name: 'ByCustomer', data: report?.byCustomer || [] },
                    { name: 'ByEmployee', data: report?.byEmployee || [] },
                  ],
                  'muzammil-discount-reports'
                )
              }
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> {t(lang, 'exportExcel')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Daily Discounts</div>
              <div className="mt-1 text-xl font-bold">{formatPKR(report?.summary.daily.total)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Monthly Discounts</div>
              <div className="mt-1 text-xl font-bold">{formatPKR(report?.summary.monthly.total)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Yearly Discounts</div>
              <div className="mt-1 text-xl font-bold">{formatPKR(report?.summary.yearly.total)}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h4 className="font-semibold mb-3">Product-Wise Discounts</h4>
              {(report?.byProduct || []).length === 0 ? (
                <p className="text-slate-400">{t(lang, 'noRecords')}</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report!.byProduct.map((x, i) => (
                    <div key={i} className="py-2 flex justify-between tabular-nums">
                      <span>{x.product_name}</span>
                      <strong>{formatPKR(x.total_discount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h4 className="font-semibold mb-3">Customer-Wise Discounts</h4>
              {(report?.byCustomer || []).length === 0 ? (
                <p className="text-slate-400">{t(lang, 'noRecords')}</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report!.byCustomer.map((x, i) => (
                    <div key={i} className="py-2 flex justify-between tabular-nums">
                      <span>{x.customer_name}</span>
                      <strong>{formatPKR(x.total_discount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h4 className="font-semibold mb-3">Employee-Wise Discounts</h4>
              {(report?.byEmployee || []).length === 0 ? (
                <p className="text-slate-400">{t(lang, 'noRecords')}</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report!.byEmployee.map((x, i) => (
                    <div key={i} className="py-2 flex justify-between tabular-nums">
                      <span>{x.employee_name}</span>
                      <strong>{formatPKR(x.total_discount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
