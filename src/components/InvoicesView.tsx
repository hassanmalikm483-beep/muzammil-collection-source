import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteBillInShop,
  recordInvoiceReprintInShop,
  subscribeShopSales,
  updateBillInShop,
} from '../lib/firebaseStoreOps';
import { isDateInRange, resolveKarachiDateRange } from '../lib/timePkt';
import {
  downloadInvoicePDF,
  exportToExcel,
  getEffectiveInvoiceConfig,
} from '../lib/exportUtils';
import {
  formatMoneyWithCurrency,
  normalizePaperSize,
  type NormalizedPaperSize,
} from '../lib/printSystem';
import { formatDateWithDay, getKarachiCurrentYear, getKarachiTodayISO } from '../lib/dateUtils';
import { DateFilterBar } from './DateControls';
import { InvoiceVisualCard } from './BillManagementView';
import { InvoicePrintToolbar } from './InvoicePrintToolbar';
import { formatPKR, t } from '../i18n';
import type { DatePreset, InvoiceCopyType, Language, Sale, ShopSettings, User } from '../types';

interface InvoicesViewProps {
  lang: Language;
  user: User;
  settings: ShopSettings | null;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function InvoicesView({ lang, user, settings, onNotify }: InvoicesViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const [sales, setSales] = useState<Sale[]>([]);
  const [search, setSearch] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState(getKarachiTodayISO());
  const [endDate, setEndDate] = useState(getKarachiTodayISO());
  const [selectedYear, setSelectedYear] = useState<number>(getKarachiCurrentYear());
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [editForm, setEditForm] = useState<{
    customer_name: string;
    customer_shop_name: string;
    customer_city: string;
    customer_shop_code: string;
    customer_address: string;
    customer_phone: string;
    customer_whatsapp: string;
    payment_method: string;
    amount_received: string;
    delivery_charges: string;
    extra_bill_discount_type: 'none' | 'percentage' | 'fixed';
    extra_bill_discount_value: string;
    notes: string;
    items: Array<{
      product_id: string | null;
      is_custom: boolean;
      product_name: string;
      brand_name?: string;
      quality?: string;
      color?: string;
      size?: string;
      quantity: number;
      unit_price: number;
      item_discount_type?: 'none' | 'percentage' | 'fixed';
      item_discount_value?: number;
    }>;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingSale, setDeletingSale] = useState<Sale | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [layout, setLayout] = useState<NormalizedPaperSize>(() =>
    normalizePaperSize(settings?.default_invoice_layout || 'a4')
  );
  const [previewCopyType, setPreviewCopyType] = useState<InvoiceCopyType>('ORIGINAL SALE');

  const cfg = getEffectiveInvoiceConfig(settings);
  const shopCurrency = settings?.currency || 'PKR';

  useEffect(() => {
    if (!isOwner) return;
    const unsub = subscribeShopSales(user.shopId, true, setSales);
    return () => unsub();
  }, [user.shopId, isOwner]);

  const filteredSales = useMemo(() => {
    const range = resolveKarachiDateRange(datePreset, startDate, endDate, datePreset === 'all' ? selectedYear : null);
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (!isDateInRange(s.tx_date, range)) return false;
      if (!q) return true;
      return (
        s.invoice_number.toLowerCase().includes(q) ||
        s.customer_name.toLowerCase().includes(q) ||
        (s.customer_shop_name || '').toLowerCase().includes(q) ||
        (s.customer_city || '').toLowerCase().includes(q) ||
        (s.customer_shop_code || '').toLowerCase().includes(q) ||
        (s.seller_shop_code || '').toLowerCase().includes(q) ||
        s.customer_phone.toLowerCase().includes(q) ||
        (s.customer_whatsapp || '').toLowerCase().includes(q) ||
        s.employee_name.toLowerCase().includes(q) ||
        s.tx_date.includes(q)
      );
    });
  }, [sales, datePreset, startDate, endDate, selectedYear, search]);

  if (!isOwner) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto" />
        <h3 className="font-semibold text-base text-[#090B10]">Shop Owner Access Only</h3>
        <p className="text-xs text-slate-500">
          Saved invoices and financial totals are restricted to the Shop Owner account.
        </p>
      </div>
    );
  }

  const openEditBill = (sale: Sale) => {
    setEditingSale(sale);
    setEditForm({
      customer_name: sale.customer_name || 'Walk-in Customer',
      customer_shop_name: sale.customer_shop_name || '',
      customer_city: sale.customer_city || '',
      customer_shop_code: sale.customer_shop_code || '',
      customer_address: sale.customer_address || '',
      customer_phone: sale.customer_phone || '',
      customer_whatsapp: sale.customer_whatsapp || '',
      payment_method: sale.payment_method || 'Easypaisa',
      amount_received: String(sale.amount_received ?? sale.final_payable ?? 0),
      delivery_charges: String(sale.delivery_charges ?? 0),
      extra_bill_discount_type:
        sale.extra_bill_discount_type === 'percentage' || sale.extra_bill_discount_type === 'fixed'
          ? sale.extra_bill_discount_type
          : 'none',
      extra_bill_discount_value: String(sale.extra_bill_discount_value ?? 0),
      notes: sale.notes || '',
      items: (sale.items || []).map((it) => ({
        product_id: it.product_id,
        is_custom: Boolean(it.is_custom) || !it.product_id,
        product_name: it.product_name,
        brand_name: it.brand_name,
        quality: it.quality,
        color: it.color,
        size: it.size,
        quantity: Number(it.quantity || 1),
        unit_price: Number(it.regular_price ?? it.unit_final_price ?? 0),
        item_discount_type:
          it.item_discount_type === 'percentage' || it.item_discount_type === 'fixed'
            ? it.item_discount_type
            : 'none',
        item_discount_value: Number(it.item_discount_value || 0),
      })),
    });
  };

  const handleSaveEditBill = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSale || !editForm) return;
    setSavingEdit(true);
    try {
      await updateBillInShop(
        user.shopId,
        settings?.shop_name || user.shopName || 'CLOTHING SHOP',
        user,
        editingSale.id,
        {
          tx_date: editingSale.tx_date,
          customer_id: editingSale.customer_id,
          customer_name: editForm.customer_name,
          customer_shop_name: editForm.customer_shop_name,
          customer_city: editForm.customer_city,
          customer_shop_code: editForm.customer_shop_code,
          customer_address: editForm.customer_address,
          customer_phone: editForm.customer_phone,
          customer_whatsapp: editForm.customer_whatsapp,
          payment_method: editForm.payment_method,
          amount_received: Number(editForm.amount_received || 0),
          delivery_charges: Number(editForm.delivery_charges || 0),
          extra_bill_discount_type: editForm.extra_bill_discount_type,
          extra_bill_discount_value: Number(editForm.extra_bill_discount_value || 0),
          notes: editForm.notes,
          invoice_number: editingSale.invoice_number,
          items: editForm.items,
        }
      );
      onNotify(`Invoice ${editingSale.invoice_number} updated successfully.`);
      setEditingSale(null);
      setEditForm(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update bill.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDeleteBill = async () => {
    if (!deletingSale) return;
    setDeletingBusy(true);
    try {
      await deleteBillInShop(user.shopId, deletingSale, user);
      onNotify(`Invoice ${deletingSale.invoice_number} deleted.`);
      setDeletingSale(null);
      if (selectedSale?.id === deletingSale.id) setSelectedSale(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete invoice.', 'error');
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <>
    <div className={selectedSale ? 'space-y-5 no-print' : 'space-y-5'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold text-[#090B10]">{t(lang, 'navInvoices')}</h2>
        <button
          type="button"
          onClick={() =>
            exportToExcel(
              [
                {
                  name: 'Invoices',
                  data: filteredSales.map((s) => ({
                    Invoice: s.invoice_number,
                    TXN: s.tx_id,
                    Date: formatDateWithDay(s.tx_date, lang),
                    Time: s.tx_time,
                    Customer: s.customer_name,
                    CustomerShop: s.customer_shop_name || '',
                    CustomerCity: s.customer_city || '',
                    Phone: s.customer_phone,
                    Employee: s.employee_name,
                    Subtotal: s.original_subtotal,
                    TotalDiscount: s.total_discount,
                    Tax: s.tax_amount ?? 0,
                    Delivery: s.delivery_charges ?? 0,
                    FinalPayable: s.final_payable,
                    Received: s.amount_received,
                    RemainingUdhaar: s.remaining_balance,
                    Method: s.payment_method,
                  })),
                },
              ],
              `${(settings?.shop_name || 'shop').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-sales-invoices`
            )
          }
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" /> {t(lang, 'exportExcel')}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice #, customer name, shop, city, code, phone, employee, date..."
            className="w-full h-9 ps-9 pe-3 rounded-lg border border-slate-200 text-xs"
          />
        </div>
      </div>

      <DateFilterBar
        lang={lang}
        preset={datePreset}
        onPresetChange={setDatePreset}
        startDate={startDate}
        endDate={endDate}
        onStartDateChange={setStartDate}
        onEndDateChange={setEndDate}
        selectedYear={selectedYear}
        onYearChange={setSelectedYear}
      />

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredSales.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 text-start">{t(lang, 'invoiceNumber')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'customerName')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'employee')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'totalDiscount')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'finalPayable')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'remainingBalance')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <div className="font-semibold text-[#090B10] flex items-center gap-1.5">
                        <span>{s.invoice_number}</span>
                        {Number(s.reprint_count || 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-sans font-semibold">
                            Reprinted ×{s.reprint_count}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatDateWithDay(s.tx_date, lang)} {s.tx_time}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium">
                        {s.customer_name}
                        {s.customer_shop_name ? (
                          <span className="text-slate-500 font-normal"> · {s.customer_shop_name}</span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {s.customer_city ? `${s.customer_city} · ` : ''}
                        {s.customer_phone ? `${s.customer_phone} · ` : ''}
                        {s.payment_method}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{s.employee_name}</td>
                    <td className="py-3 px-4 text-end tabular-nums text-emerald-700">
                      {formatMoneyWithCurrency(s.total_discount, shopCurrency)}
                    </td>
                    <td className="py-3 px-4 text-end tabular-nums font-bold text-[#090B10]">
                      {formatMoneyWithCurrency(s.final_payable, shopCurrency)}
                    </td>
                    <td className="py-3 px-4 text-end tabular-nums text-red-600">
                      {formatMoneyWithCurrency(s.remaining_balance, shopCurrency)}
                    </td>
                    <td className="py-3 px-4 text-end">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewCopyType(s.default_copy_type || 'ORIGINAL SALE');
                            setSelectedSale(s);
                          }}
                          className="p-1.5 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                          title="View & Print Invoice"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewCopyType('DUPLICATE');
                            setSelectedSale(s);
                          }}
                          className="p-1.5 rounded hover:bg-amber-50 text-amber-700 cursor-pointer"
                          title="Reprint Old Invoice (DUPLICATE)"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadInvoicePDF(s, settings, layout, undefined, previewCopyType)}
                          className="p-1.5 rounded hover:bg-slate-100 text-[#A8821A] cursor-pointer"
                          title={t(lang, 'downloadPdf')}
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditBill(s)}
                          className="p-1.5 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                          title="Edit Bill"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingSale(s)}
                          className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                          title="Delete Bill"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editingSale && editForm && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditBill}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 text-xs space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#090B10]">
                  Edit Invoice · {editingSale.invoice_number}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Update customer details, payment received, discounts, or line item quantities/prices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingSale(null);
                  setEditForm(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Customer Name</label>
                <input
                  required
                  value={editForm.customer_name}
                  onChange={(e) => setEditForm({ ...editForm, customer_name: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Customer Shop Name</label>
                <input
                  value={editForm.customer_shop_name}
                  onChange={(e) => setEditForm({ ...editForm, customer_shop_name: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Customer City</label>
                <input
                  value={editForm.customer_city}
                  onChange={(e) => setEditForm({ ...editForm, customer_city: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Customer Phone</label>
                <input
                  value={editForm.customer_phone}
                  onChange={(e) => setEditForm({ ...editForm, customer_phone: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Payment Method</label>
                <select
                  value="Easypaisa"
                  onChange={() => setEditForm({ ...editForm, payment_method: 'Easypaisa' })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="Easypaisa">Easypaisa (03028808901 · Hassan Ayoub)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Received ({shopCurrency})</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={editForm.amount_received}
                    onChange={(e) => setEditForm({ ...editForm, amount_received: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Delivery ({shopCurrency})</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={editForm.delivery_charges}
                    onChange={(e) => setEditForm({ ...editForm, delivery_charges: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Bill Discount Type</label>
                <select
                  value={editForm.extra_bill_discount_type}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      extra_bill_discount_type: e.target.value as 'none' | 'percentage' | 'fixed',
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="none">None</option>
                  <option value="fixed">Fixed PKR</option>
                  <option value="percentage">Percentage %</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Discount Value</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={editForm.extra_bill_discount_value}
                  onChange={(e) => setEditForm({ ...editForm, extra_bill_discount_value: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-slate-700">Bill Line Items</div>
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {editForm.items.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg border border-slate-200">
                    <input
                      value={it.product_name}
                      onChange={(e) => {
                        const next = [...editForm.items];
                        next[idx] = { ...next[idx], product_name: e.target.value };
                        setEditForm({ ...editForm, items: next });
                      }}
                      className="col-span-6 h-8 px-2 rounded border border-slate-300 bg-white"
                      placeholder="Item Name"
                    />
                    <input
                      type="number"
                      min={1}
                      value={it.quantity}
                      onChange={(e) => {
                        const next = [...editForm.items];
                        next[idx] = { ...next[idx], quantity: Math.max(1, Number(e.target.value) || 1) };
                        setEditForm({ ...editForm, items: next });
                      }}
                      className="col-span-2 h-8 px-2 rounded border border-slate-300 bg-white tabular-nums"
                      placeholder="Qty"
                    />
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={it.unit_price}
                      onChange={(e) => {
                        const next = [...editForm.items];
                        next[idx] = { ...next[idx], unit_price: Math.max(0, Number(e.target.value) || 0) };
                        setEditForm({ ...editForm, items: next });
                      }}
                      className="col-span-4 h-8 px-2 rounded border border-slate-300 bg-white tabular-nums"
                      placeholder="Unit Price"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">Notes</label>
              <input
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setEditingSale(null);
                  setEditForm(null);
                }}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-9 px-5 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
              >
                {savingEdit ? 'Saving...' : 'Save Bill Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingSale && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 max-w-md w-full p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold text-red-900">
              Delete Invoice {deletingSale.invoice_number}?
            </h3>
            <p className="text-slate-600 leading-relaxed">
              This removes invoice <strong>{deletingSale.invoice_number}</strong> ({formatPKR(deletingSale.final_payable)}) from shop sales and cross-shop sales ledgers and records an audit trail entry.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSale(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDeleteBill()}
                className="h-9 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {deletingBusy ? 'Deleting...' : 'Confirm Delete Bill'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>

      {selectedSale && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 print:static print:bg-white print:p-0">
          <div className="bg-slate-100 rounded-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-5 text-xs space-y-4 print:max-h-none print:border-0 print:bg-white print:p-0 print:overflow-visible">
            <InvoicePrintToolbar
              sale={selectedSale}
              settings={settings}
              currentUser={user}
              paperSize={layout}
              onPaperSizeChange={setLayout}
              copyType={previewCopyType}
              onCopyTypeChange={setPreviewCopyType}
              onNotify={onNotify}
              onClose={() => setSelectedSale(null)}
              showReprintButton
              onReprintClick={async (copy) => {
                await recordInvoiceReprintInShop(user.shopId, selectedSale.id, copy, user).catch(() => {});
                setSelectedSale((prev) =>
                  prev
                    ? {
                        ...prev,
                        reprint_count: Number(prev.reprint_count || 0) + 1,
                        last_print_copy_type: copy,
                      }
                    : prev
                );
              }}
            />

            <div className={`print-receipt-root receipt-paper-${layout}`}>
              <InvoiceVisualCard
                sale={selectedSale}
                settings={settings}
                config={cfg}
                lang={lang}
                paperSize={layout}
                copyType={previewCopyType}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
