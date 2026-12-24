import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeftRight, RotateCcw, Search } from 'lucide-react';
import {
  fetchShopExchanges,
  fetchShopReturns,
  processExchangeInShop,
  processReturnInShop,
  subscribeShopProducts,
  subscribeShopSales,
} from '../lib/firebaseStoreOps';
import { isDateInRange, resolveKarachiDateRange } from '../lib/timePkt';
import { formatDateWithDay, getKarachiCurrentYear, getKarachiTodayISO } from '../lib/dateUtils';
import { formatPKR, t } from '../i18n';
import { DateFilterBar, DatePickerWithDay } from './DateControls';
import type { DatePreset, ExchangeRecord, Language, Product, ReturnRecord, Sale, User } from '../types';

interface ReturnsExchangesViewProps {
  lang: Language;
  user: User;
  defaultTab?: 'returns' | 'exchanges';
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function ReturnsExchangesView({
  lang,
  user,
  defaultTab = 'returns',
  onNotify,
}: ReturnsExchangesViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const [tab, setTab] = useState<'returns' | 'exchanges'>(defaultTab);
  const [returnsList, setReturnsList] = useState<ReturnRecord[]>([]);
  const [exchangesList, setExchangesList] = useState<ExchangeRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);

  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [foundSaleId, setFoundSaleId] = useState<string>('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [qty, setQty] = useState(1);
  const [condition, setCondition] = useState<'resalable' | 'damaged'>('resalable');
  const [reason, setReason] = useState('');

  // Exchange fields
  const [replProductId, setReplProductId] = useState('');
  const [replQty, setReplQty] = useState(1);
  const [payMethod, setPayMethod] = useState('Easypaisa');
  const [txDate, setTxDate] = useState(() => getKarachiTodayISO());

  // History filter
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState(() => getKarachiTodayISO());
  const [endDate, setEndDate] = useState(() => getKarachiTodayISO());
  const [selectedYear, setSelectedYear] = useState<number>(() => getKarachiCurrentYear());

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  const loadHistory = useCallback(async () => {
    try {
      const [rRows, eRows] = await Promise.all([
        fetchShopReturns(user.shopId),
        fetchShopExchanges(user.shopId),
      ]);
      setReturnsList(rRows);
      setExchangesList(eRows);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load returns/exchanges', 'error');
    }
  }, [user.shopId, onNotify]);

  useEffect(() => {
    void loadHistory();
    const unsubP = subscribeShopProducts(user.shopId, false, setProducts);
    const unsubS = subscribeShopSales(user.shopId, isOwner, setSales);
    return () => {
      unsubP();
      unsubS();
    };
  }, [user.shopId, isOwner, loadHistory]);

  const foundSale = useMemo(
    () => sales.find((s) => s.id === foundSaleId) || null,
    [sales, foundSaleId]
  );

  const searchInvoice = () => {
    const q = invoiceQuery.trim().toLowerCase();
    if (!q) return;
    if (!isOwner) {
      onNotify('Only Shop Owner can query financial invoices for returns/exchanges.', 'error');
      return;
    }
    const match = sales.find(
      (s) => s.invoice_number.toLowerCase() === q || s.id.toLowerCase() === q || s.tx_id.toLowerCase() === q
    );
    if (!match) {
      setFoundSaleId('');
      onNotify('Invoice not found in this shop', 'error');
      return;
    }
    setFoundSaleId(match.id);
    setSelectedItemId(match.items[0]?.id || '');
    setQty(1);
  };

  const selectedItem = foundSale?.items.find((i) => i.id === selectedItemId) || null;
  const maxEligibleQty = selectedItem
    ? Math.max(0, selectedItem.quantity - selectedItem.returned_quantity - selectedItem.exchanged_quantity)
    : 0;

  const replProduct = products.find((p) => p.id === replProductId) || null;
  const exchangePriceDiff =
    selectedItem && replProduct
      ? replProduct.final_selling_price * replQty - selectedItem.unit_final_price * qty
      : 0;

  const filteredReturns = useMemo(() => {
    const range = resolveKarachiDateRange(datePreset, startDate, endDate, datePreset === 'all' ? selectedYear : null);
    return returnsList.filter((r) => isDateInRange(r.tx_date, range));
  }, [returnsList, datePreset, startDate, endDate, selectedYear]);

  const filteredExchanges = useMemo(() => {
    const range = resolveKarachiDateRange(datePreset, startDate, endDate, datePreset === 'all' ? selectedYear : null);
    return exchangesList.filter((ex) => isDateInRange(ex.tx_date, range));
  }, [exchangesList, datePreset, startDate, endDate, selectedYear]);

  const handleReturnSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!foundSale || !selectedItem) return;
    try {
      const created = await processReturnInShop(user.shopId, user, {
        sale: foundSale,
        saleItem: selectedItem,
        quantity: qty,
        condition,
        reason,
        tx_date: txDate,
      });
      onNotify(`Return ${created.return_number} processed`);
      setReason('');
      await loadHistory();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Return failed', 'error');
    }
  };

  const handleExchangeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!foundSale || !selectedItem || !replProduct) return;
    try {
      const created = await processExchangeInShop(user.shopId, user, {
        sale: foundSale,
        saleItem: selectedItem,
        originalQty: qty,
        replacementProduct: replProduct,
        replacementQty: replQty,
        paymentMethod: payMethod,
        reason,
        tx_date: txDate,
      });
      onNotify(`Exchange ${created.exchange_number} processed`);
      setReason('');
      await loadHistory();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Exchange failed', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold text-[#090B10]">
          {tab === 'returns' ? t(lang, 'navReturns') : t(lang, 'navExchanges')}
        </h2>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('returns')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'returns' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
          >
            {t(lang, 'navReturns')} ({filteredReturns.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('exchanges')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'exchanges' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
          >
            {t(lang, 'navExchanges')} ({filteredExchanges.length})
          </button>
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
        showYearSelect
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {/* Form Panel */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs h-fit">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              value={invoiceQuery}
              onChange={(e) => setInvoiceQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && searchInvoice()}
              placeholder={`${t(lang, 'selectInvoice')} (e.g. MC-2026-...)`}
              className="flex-1 h-9 px-3 rounded-lg border border-slate-300"
            />
            <button type="button" onClick={searchInvoice} className="h-9 px-3 rounded-lg bg-[#0F172A] text-white cursor-pointer">
              {t(lang, 'search')}
            </button>
          </div>

          {!isOwner && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              Financial invoice lookup is restricted to the Shop Owner account.
            </p>
          )}

          {foundSale && (
            <form onSubmit={tab === 'returns' ? handleReturnSubmit : handleExchangeSubmit} className="space-y-3 pt-2 border-t border-slate-200">
              <div className="p-2.5 rounded-lg bg-slate-50 tabular-nums">
                <strong>{foundSale.invoice_number}</strong> · {foundSale.customer_name} · {formatDateWithDay(foundSale.tx_date, lang)}
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Original Item</label>
                <select
                  value={selectedItemId}
                  onChange={(e) => setSelectedItemId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  {foundSale.items.map((it) => {
                    const rem = it.quantity - it.returned_quantity - it.exchanged_quantity;
                    return (
                      <option key={it.id} value={it.id}>
                        {it.product_name} (Bought: {it.quantity}, Eligible: {rem}, Price: {formatPKR(it.unit_final_price)})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">{t(lang, 'quantity')}</label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, maxEligibleQty)}
                    value={qty}
                    onChange={(e) => setQty(Math.max(1, Number(e.target.value)))}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                {tab === 'returns' ? (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Condition</label>
                    <select
                      value={condition}
                      onChange={(e) => setCondition(e.target.value as 'resalable' | 'damaged')}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="resalable">{t(lang, 'resalable')}</option>
                      <option value="damaged">{t(lang, 'damaged')}</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Replacement Qty</label>
                    <input
                      type="number"
                      min={1}
                      value={replQty}
                      onChange={(e) => setReplQty(Math.max(1, Number(e.target.value)))}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                )}
              </div>

              {tab === 'exchanges' && (
                <>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t(lang, 'replacementProduct')}</label>
                    <select
                      required
                      value={replProductId}
                      onChange={(e) => setReplProductId(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="">Select Replacement</option>
                      {products.filter((p) => p.quantity > 0).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.color}/{p.size}) · Stock: {p.quantity} · {formatPKR(p.final_selling_price)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 flex justify-between tabular-nums">
                    <span>{t(lang, 'priceDifference')}:</span>
                    <strong className={exchangePriceDiff > 0 ? 'text-emerald-700' : exchangePriceDiff < 0 ? 'text-red-600' : ''}>
                      {exchangePriceDiff > 0 ? `Collect ${formatPKR(exchangePriceDiff)}` : exchangePriceDiff < 0 ? `Refund ${formatPKR(Math.abs(exchangePriceDiff))}` : '0 PKR'}
                    </strong>
                  </div>
                  <select
                    value="Easypaisa"
                    onChange={() => setPayMethod('Easypaisa')}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="Easypaisa">Easypaisa (03028808901 · Hassan Ayoub)</option>
                  </select>
                </>
              )}

              <DatePickerWithDay
                lang={lang}
                label={t(lang, 'date')}
                required
                value={txDate}
                onChange={setTxDate}
              />

              <input
                required
                placeholder={`${t(lang, 'returnReason')} *`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />

              <button
                type="submit"
                disabled={maxEligibleQty <= 0}
                className="w-full h-10 rounded-lg bg-[#0F172A] text-[#D4AF37] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {tab === 'returns' ? <RotateCcw className="w-4 h-4" /> : <ArrowLeftRight className="w-4 h-4" />}
                {tab === 'returns' ? t(lang, 'processReturn') : t(lang, 'processExchange')}
              </button>
            </form>
          )}
        </div>

        {/* History List */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {tab === 'returns' ? (
            filteredReturns.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {filteredReturns.map((r) => (
                  <div key={r.id} className="p-4 flex justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#090B10]">{r.return_number} · {r.product_name} (×{r.quantity})</div>
                      <div className="text-slate-500">
                        Invoice {r.invoice_number} · {r.condition === 'resalable' ? 'Restocked' : 'Damaged'} · {r.reason}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">{formatDateWithDay(r.tx_date, lang)} {r.tx_time} · {r.employee_name}</div>
                    </div>
                    {isOwner && (
                      <div className="font-bold text-red-600 tabular-nums shrink-0">{formatPKR(r.refund_amount)}</div>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : filteredExchanges.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {filteredExchanges.map((ex) => (
                <div key={ex.id} className="p-4 flex justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#090B10]">
                      {ex.exchange_number} · {ex.original_product_name} (×{ex.original_quantity}) → {ex.replacement_product_name} (×{ex.replacement_quantity})
                    </div>
                    <div className="text-slate-500">Invoice {ex.invoice_number} · {ex.reason}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">{formatDateWithDay(ex.tx_date, lang)} {ex.tx_time} · {ex.employee_name}</div>
                  </div>
                  {isOwner && (
                    <div className="text-end tabular-nums shrink-0">
                      {ex.payment_collected > 0 && <div className="font-bold text-emerald-700">+{formatPKR(ex.payment_collected)}</div>}
                      {ex.refund_issued > 0 && <div className="font-bold text-red-600">-{formatPKR(ex.refund_issued)}</div>}
                      {ex.price_difference === 0 && <div className="text-slate-500">Even Exchange</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
