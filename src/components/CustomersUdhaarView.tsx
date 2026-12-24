import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CreditCard,
  Download,
  Edit3,
  Eye,
  Plus,
  Printer,
  Search,
  Share2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  fetchCustomerProfileInShop,
  fetchShopPayments,
  receiveUdhaarPaymentInShop,
  subscribeShopCustomers,
  upsertCustomerInShop,
} from '../lib/firebaseStoreOps';
import { downloadUdhaarReceiptPDF } from '../lib/exportUtils';
import { formatMoneyWithCurrency, triggerRealPrint } from '../lib/printSystem';
import { isDateInRange, resolveKarachiDateRange } from '../lib/timePkt';
import { formatDateWithDay, getKarachiCurrentYear, getKarachiTodayISO } from '../lib/dateUtils';
import { formatPKR, t } from '../i18n';
import { DateFilterBar, DatePickerWithDay } from './DateControls';
import { OFFICIAL_LOGO_WEBP } from './BrandMark';
import type {
  Customer,
  DatePreset,
  ExchangeRecord,
  Language,
  Payment,
  ReturnRecord,
  Sale,
  ShopSettings,
  User,
} from '../types';

interface CustomersUdhaarViewProps {
  lang: Language;
  user: User;
  settings?: ShopSettings | null;
  defaultTab?: 'customers' | 'udhaar' | 'payments';
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface CustomerProfileData {
  customer: Customer;
  purchases: Sale[];
  payments: Payment[];
  returns: ReturnRecord[];
  exchanges: ExchangeRecord[];
}

export function CustomersUdhaarView({
  lang,
  user,
  settings = null,
  defaultTab = 'customers',
  onNotify,
}: CustomersUdhaarViewProps) {
  const canViewLedgers = user.role === 'owner' || user.role === 'super_admin' || user.permissions.canManageCustomers;
  const isOwner = user.role === 'owner' || user.role === 'super_admin';

  const [tab, setTab] = useState<'customers' | 'udhaar' | 'payments'>(
    !canViewLedgers && defaultTab !== 'customers' ? 'customers' : defaultTab
  );
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({
    name: '',
    shop_name: '',
    customer_code: '',
    city: '',
    phone: '',
    whatsapp: '',
    address: '',
    default_discount_type: 'none' as 'none' | 'percentage' | 'fixed',
    default_discount_value: 0,
    notes: '',
  });

  const [profile, setProfile] = useState<CustomerProfileData | null>(null);

  const [payModalCustomer, setPayModalCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState('Easypaisa');
  const [payDate, setPayDate] = useState(() => getKarachiTodayISO());
  const [payNotes, setPayNotes] = useState('');
  const [lastReceipt, setLastReceipt] = useState<Payment | null>(null);
  const [receiptPaper, setReceiptPaper] = useState<'thermal' | 'a4'>('thermal');

  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState(() => getKarachiTodayISO());
  const [endDate, setEndDate] = useState(() => getKarachiTodayISO());
  const [selectedYear, setSelectedYear] = useState<number>(() => getKarachiCurrentYear());

  useEffect(() => {
    setTab(!canViewLedgers && defaultTab !== 'customers' ? 'customers' : defaultTab);
  }, [defaultTab, canViewLedgers]);

  useEffect(() => {
    const unsub = subscribeShopCustomers(user.shopId, canViewLedgers, setCustomers);
    return () => unsub();
  }, [user.shopId, canViewLedgers]);

  const loadPayments = useCallback(async () => {
    if (!canViewLedgers) {
      setPayments([]);
      return;
    }
    try {
      const pRows = await fetchShopPayments(user.shopId);
      setPayments(pRows);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load payments', 'error');
    }
  }, [user.shopId, canViewLedgers, onNotify]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const handleSaveCustomer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await upsertCustomerInShop(user.shopId, form, editing?.id);
      onNotify(editing ? 'Customer updated' : 'Customer added');
      setModalOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save customer', 'error');
    }
  };

  const openProfile = async (c: Customer) => {
    if (!isOwner) {
      setProfile({ customer: c, purchases: [], payments: [], returns: [], exchanges: [] });
      return;
    }
    try {
      const data = await fetchCustomerProfileInShop(user.shopId, c);
      setProfile(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load profile', 'error');
    }
  };

  const handleReceivePayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payModalCustomer || !canViewLedgers) return;
    try {
      const receipt = await receiveUdhaarPaymentInShop(user.shopId, user, {
        customer: payModalCustomer,
        amount: payAmount,
        payment_method: payMethod,
        tx_date: payDate,
        notes: payNotes,
      });
      setPayModalCustomer(null);
      setPayNotes('');
      setLastReceipt(receipt);
      onNotify(`Payment ${receipt.receipt_number} recorded`);
      await loadPayments();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Payment failed', 'error');
    }
  };

  const handleShareReceipt = async (receipt: Payment) => {
    const resolvedShopName = settings?.shop_name || user.shopName || 'CLOTHING SHOP';
    const cur = settings?.currency || 'PKR';
    const thankYou = settings?.thank_you_message || settings?.invoice_footer || 'THANK YOU FOR SHOPPING!';
    const text = [
      `*${resolvedShopName}*`,
      `CREDIT / RECOVERY PAYMENT RECEIPT`,
      `Receipt #: ${receipt.receipt_number}`,
      `Date: ${formatDateWithDay(receipt.tx_date, lang)} ${receipt.tx_time}`,
      `Customer: ${receipt.customer_name}`,
      `Previous Balance: ${formatMoneyWithCurrency(receipt.previous_balance, cur)}`,
      `Paid (${receipt.payment_method}): ${formatMoneyWithCurrency(receipt.amount, cur)}`,
      `Remaining Balance: ${formatMoneyWithCurrency(receipt.new_balance, cur)}`,
      thankYou,
    ].join('\n');
    if (navigator.share) {
      await navigator.share({ title: receipt.receipt_number, text }).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      onNotify('Credit receipt copied to clipboard');
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.shop_name || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.whatsapp || '').toLowerCase().includes(q) ||
        c.customer_code.toLowerCase().includes(q)
      );
    });
  }, [customers, search]);

  const filteredPayments = useMemo(() => {
    const range = resolveKarachiDateRange(datePreset, startDate, endDate, datePreset === 'all' ? selectedYear : null);
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (!isDateInRange(p.tx_date, range)) return false;
      if (!q) return true;
      return (
        p.customer_name.toLowerCase().includes(q) ||
        p.receipt_number.toLowerCase().includes(q) ||
        p.payment_method.toLowerCase().includes(q)
      );
    });
  }, [payments, datePreset, startDate, endDate, selectedYear, search]);

  const udhaarList = filteredCustomers.filter((c) => c.outstanding_dues > 0);
  const displayedCustomers = tab === 'udhaar' ? udhaarList : filteredCustomers;

  const shopName = settings?.shop_name || user.shopName || 'CLOTHING SHOP';
  const ownerName = settings?.owner_name || '';
  const shopLogo = settings?.logo_url || OFFICIAL_LOGO_WEBP;
  const shopCurrency = settings?.currency || 'PKR';
  const thankYouFooter = settings?.thank_you_message || settings?.invoice_footer || 'THANK YOU FOR SHOPPING!';

  return (
    <>
      <div className={lastReceipt ? 'space-y-5 no-print' : 'space-y-5'}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-semibold text-[#090B10]">
            {tab === 'udhaar' ? t(lang, 'navUdhaar') : tab === 'payments' ? t(lang, 'navPayments') : t(lang, 'navCustomers')}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
              <button
                type="button"
                onClick={() => setTab('customers')}
                className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'customers' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
              >
                {t(lang, 'navCustomers')} ({filteredCustomers.length})
              </button>
              {canViewLedgers && (
                <>
                  <button
                    type="button"
                    onClick={() => setTab('udhaar')}
                    className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'udhaar' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
                  >
                    {t(lang, 'navUdhaar')} ({udhaarList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('payments')}
                    className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'payments' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
                  >
                    {t(lang, 'navPayments')} ({filteredPayments.length})
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setForm({
                  name: '',
                  shop_name: '',
                  customer_code: '',
                  city: '',
                  phone: '',
                  whatsapp: '',
                  address: '',
                  default_discount_type: 'none',
                  default_discount_value: 0,
                  notes: '',
                });
                setModalOpen(true);
              }}
              className="h-9 px-3.5 rounded-lg bg-[#0F172A] text-[#D4AF37] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t(lang, 'addCustomer')}
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(lang, 'search')}
            className="flex-1 text-sm focus:outline-none"
          />
        </div>

        {tab === 'payments' && canViewLedgers && (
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
        )}

        {tab === 'payments' && canViewLedgers ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredPayments.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3 px-4 text-start">Receipt</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'customerName')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'paymentMethod')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'amount')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'newBalance')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                      <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums">{p.receipt_number}</td>
                        <td className="py-3 px-4 font-medium">{p.customer_name}</td>
                        <td className="py-3 px-4">{p.payment_method}</td>
                        <td className="py-3 px-4 text-end font-semibold text-emerald-700 tabular-nums">{formatPKR(p.amount)}</td>
                        <td className="py-3 px-4 text-end tabular-nums">{formatPKR(p.new_balance)}</td>
                        <td className="py-3 px-4 text-slate-500 tabular-nums">
                          {formatDateWithDay(p.tx_date, lang)} {p.tx_time} · {p.employee_name}
                        </td>
                        <td className="py-3 px-4 text-end">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setLastReceipt(p)}
                              className="p-1.5 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                              title="Print / View Credit Receipt"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void downloadUdhaarReceiptPDF(p, settings, 'thermal')}
                              className="p-1.5 rounded hover:bg-slate-100 text-[#A8821A] cursor-pointer"
                              title="Download Credit Receipt PDF"
                            >
                              <Download className="w-4 h-4" />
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
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {displayedCustomers.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3 px-4 text-start">{t(lang, 'customerId')}</th>
                      <th className="py-3 px-4 text-start">{t(lang, 'customerName')}</th>
                      {canViewLedgers && (
                        <>
                          <th className="py-3 px-4 text-end">{t(lang, 'totalPurchases')}</th>
                          <th className="py-3 px-4 text-end">{t(lang, 'totalCustomerPayments')}</th>
                          <th className="py-3 px-4 text-end">{t(lang, 'outstandingUdhaar')}</th>
                        </>
                      )}
                      <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedCustomers.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums">{c.customer_code}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#090B10]">
                            {c.name}
                            {c.shop_name ? <span className="text-slate-500 font-normal"> · {c.shop_name}</span> : null}
                          </div>
                          <div className="text-slate-500">
                            {c.city ? `${c.city} · ` : ''}
                            {c.phone || '-'}
                            {c.whatsapp && c.whatsapp !== c.phone ? ` · WA: ${c.whatsapp}` : ''}
                            {c.address ? ` · ${c.address}` : ''}
                          </div>
                        </td>
                        {canViewLedgers && (
                          <>
                            <td className="py-3 px-4 text-end tabular-nums">{formatPKR(c.total_purchases)}</td>
                            <td className="py-3 px-4 text-end tabular-nums text-emerald-700">{formatPKR(c.total_payments)}</td>
                            <td className="py-3 px-4 text-end tabular-nums font-bold text-red-600">
                              {formatPKR(c.outstanding_dues)}
                            </td>
                          </>
                        )}
                        <td className="py-3 px-4 text-end">
                          <div className="inline-flex items-center gap-1.5">
                            {canViewLedgers && c.outstanding_dues > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayModalCustomer(c);
                                  setPayAmount(c.outstanding_dues);
                                }}
                                className="px-2.5 py-1.5 rounded bg-[#0F172A] text-[#D4AF37] font-medium flex items-center gap-1 cursor-pointer"
                              >
                                <CreditCard className="w-3.5 h-3.5" /> Pay
                              </button>
                            )}
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => openProfile(c)}
                                className="p-1.5 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(c);
                                setForm({
                                  name: c.name,
                                  shop_name: c.shop_name || '',
                                  customer_code: c.customer_code || '',
                                  city: c.city || '',
                                  phone: c.phone,
                                  whatsapp: c.whatsapp || '',
                                  address: c.address,
                                  default_discount_type: c.default_discount_type,
                                  default_discount_value: c.default_discount_value,
                                  notes: c.notes,
                                });
                                setModalOpen(true);
                              }}
                              className="p-1.5 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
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
        )}

        {/* Add/Edit Customer Modal */}
        {modalOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-6 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="font-semibold text-sm">{editing ? t(lang, 'edit') : t(lang, 'addCustomer')} / Retailer</h3>
                <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveCustomer} className="mt-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    required
                    placeholder={`${t(lang, 'customerName')} *`}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                  <input
                    placeholder="Customer Shop Name (optional)"
                    value={form.shop_name}
                    onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                  <input
                    placeholder="Customer Shop Code (auto if empty)"
                    value={form.customer_code}
                    onChange={(e) => setForm({ ...form, customer_code: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono"
                  />
                  <input
                    placeholder="Customer City (independent)"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                  <input
                    placeholder={t(lang, 'mobileNumber')}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                  <input
                    placeholder="WhatsApp Number"
                    value={form.whatsapp}
                    onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                <input
                  placeholder={t(lang, 'address')}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={form.default_discount_type}
                    onChange={(e) =>
                      setForm({ ...form, default_discount_type: e.target.value as 'none' | 'percentage' | 'fixed' })
                    }
                    className="h-10 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="none">{t(lang, 'customerDiscount')}: {t(lang, 'none')}</option>
                    <option value="percentage">{t(lang, 'percentage')}</option>
                    <option value="fixed">{t(lang, 'fixedPkr')}</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    disabled={form.default_discount_type === 'none'}
                    value={form.default_discount_value}
                    onChange={(e) => setForm({ ...form, default_discount_value: Math.max(0, Number(e.target.value)) })}
                    className="h-10 px-3 rounded-lg border border-slate-300 tabular-nums disabled:bg-slate-100"
                  />
                </div>
                <input
                  placeholder={t(lang, 'notes')}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setModalOpen(false)} className="h-9 px-3 rounded border border-slate-300 cursor-pointer">
                    {t(lang, 'cancel')}
                  </button>
                  <button type="submit" className="h-9 px-4 rounded bg-[#0F172A] text-[#D4AF37] font-semibold cursor-pointer">
                    {t(lang, 'save')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Receive Udhaar Payment Modal */}
        {payModalCustomer && canViewLedgers && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="font-semibold text-sm">{t(lang, 'receivePayment')}</h3>
                <button type="button" onClick={() => setPayModalCustomer(null)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleReceivePayment} className="mt-4 space-y-3">
                <div className="p-3 rounded-lg bg-slate-50 flex justify-between tabular-nums">
                  <span>{payModalCustomer.name}</span>
                  <strong className="text-red-600">{formatPKR(payModalCustomer.outstanding_dues)}</strong>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPayAmount(payModalCustomer.outstanding_dues)}
                    className="flex-1 h-8 rounded-lg border border-slate-300 hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
                  >
                    Full Payment ({formatPKR(payModalCustomer.outstanding_dues)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayAmount(Math.max(1, Math.round(payModalCustomer.outstanding_dues / 2)))}
                    className="flex-1 h-8 rounded-lg border border-slate-300 hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
                  >
                    50% Partial
                  </button>
                </div>
                <input
                  type="number"
                  min={1}
                  max={payModalCustomer.outstanding_dues}
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
                <select
                  value="Easypaisa"
                  onChange={() => setPayMethod('Easypaisa')}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="Easypaisa">Easypaisa (03028808901 · Hassan Ayoub)</option>
                </select>
                <DatePickerWithDay
                  lang={lang}
                  label={t(lang, 'date')}
                  required
                  value={payDate}
                  onChange={setPayDate}
                />
                <input
                  placeholder={t(lang, 'notes')}
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <button type="submit" className="w-full h-10 rounded-lg bg-[#0F172A] text-[#D4AF37] font-semibold cursor-pointer">
                  {t(lang, 'confirm')}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Customer Full Profile Drawer (Shop Owner Only) */}
        {profile && isOwner && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 text-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#090B10]">
                    {profile.customer.name}
                    {profile.customer.shop_name ? ` — ${profile.customer.shop_name}` : ''}
                  </h3>
                  <p className="text-slate-500">
                    {profile.customer.customer_code}
                    {profile.customer.city ? ` · ${profile.customer.city}` : ''}
                    {profile.customer.phone ? ` · ${profile.customer.phone}` : ''}
                    {profile.customer.whatsapp && profile.customer.whatsapp !== profile.customer.phone
                      ? ` · WA: ${profile.customer.whatsapp}`
                      : ''}
                  </p>
                </div>
                <button type="button" onClick={() => setProfile(null)} className="cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-3 tabular-nums">
                <div className="p-3 rounded-lg bg-slate-50">
                  <div className="text-slate-500">{t(lang, 'totalPurchases')}</div>
                  <div className="font-bold text-sm">{formatPKR(profile.customer.total_purchases)}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50">
                  <div className="text-slate-500">{t(lang, 'totalCustomerPayments')}</div>
                  <div className="font-bold text-sm text-emerald-700">{formatPKR(profile.customer.total_payments)}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50">
                  <div className="text-slate-500">{t(lang, 'outstandingUdhaar')}</div>
                  <div className="font-bold text-sm text-red-600">{formatPKR(profile.customer.outstanding_dues)}</div>
                </div>
              </div>
              <div>
                <h4 className="font-semibold mb-2">Purchases ({profile.purchases.length})</h4>
                {profile.purchases.length === 0 ? (
                  <p className="text-slate-400">{t(lang, 'noRecords')}</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-40 overflow-y-auto">
                    {profile.purchases.map((s) => (
                      <div key={s.id} className="p-2.5 flex justify-between tabular-nums">
                        <span>{s.invoice_number} · {formatDateWithDay(s.tx_date, lang)}</span>
                        <strong>{formatPKR(s.final_payable)}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <h4 className="font-semibold mb-2">Payments ({profile.payments.length}) · Returns ({profile.returns.length}) · Exchanges ({profile.exchanges.length})</h4>
                {profile.payments.length === 0 && profile.returns.length === 0 && profile.exchanges.length === 0 ? (
                  <p className="text-slate-400">{t(lang, 'noRecords')}</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-40 overflow-y-auto">
                    {profile.payments.map((p) => (
                      <div key={p.id} className="p-2.5 flex justify-between items-center tabular-nums">
                        <span>Payment {p.receipt_number} ({p.payment_method})</span>
                        <div className="flex items-center gap-2">
                          <strong className="text-emerald-700">+{formatPKR(p.amount)}</strong>
                          <button
                            type="button"
                            onClick={() => {
                              setProfile(null);
                              setLastReceipt(p);
                            }}
                            className="p-1 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Print Receipt"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {profile.returns.map((r) => (
                      <div key={r.id} className="p-2.5 flex justify-between tabular-nums">
                        <span>Return {r.return_number} ({r.product_name})</span>
                        <strong className="text-amber-700">{formatPKR(r.refund_amount)}</strong>
                      </div>
                    ))}
                    {profile.exchanges.map((ex) => (
                      <div key={ex.id} className="p-2.5 flex justify-between tabular-nums">
                        <span>Exchange {ex.exchange_number} ({ex.original_product_name} → {ex.replacement_product_name})</span>
                        <strong>Diff: {formatPKR(ex.price_difference)}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Printable & Downloadable Credit / Udhaar Payment Receipt Modal */}
      {lastReceipt && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="bg-slate-100 rounded-2xl border border-slate-300 w-full max-w-md overflow-hidden text-xs shadow-2xl print:border-0 print:shadow-none print:bg-white">
            <div className="bg-[#090B10] px-4 py-3 flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold">
                <UserCheck className="w-4 h-4" />
                <span>Credit Receipt</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReceiptPaper((p) => (p === 'thermal' ? 'a4' : 'thermal'))}
                  className="px-2 py-1 rounded bg-white/10 text-[#D4AF37] font-semibold uppercase text-[11px] cursor-pointer"
                >
                  {receiptPaper === 'thermal' ? '80mm' : 'A4'}
                </button>
                <button
                  type="button"
                  onClick={() => triggerRealPrint(receiptPaper === 'thermal' ? '80mm' : 'a4')}
                  className="h-8 px-2.5 rounded bg-white text-[#090B10] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => void downloadUdhaarReceiptPDF(lastReceipt, settings, receiptPaper)}
                  className="h-8 px-2.5 rounded bg-[#D4AF37] text-[#090B10] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareReceipt(lastReceipt)}
                  className="h-8 px-2.5 rounded bg-white/15 text-white font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLastReceipt(null)}
                  className="p-1 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 print:p-0">
              <div
                className={`print-receipt-root bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs print:border-0 print:shadow-none ${
                  receiptPaper === 'thermal' ? 'receipt-paper-80mm max-w-[320px] mx-auto' : 'receipt-paper-a4'
                }`}
              >
                <div className="bg-[#090B10] text-white p-4 text-center space-y-1">
                  <img
                    src={shopLogo}
                    alt={shopName}
                    className="w-12 h-12 rounded-lg object-contain mx-auto border border-[#D4AF37]/50 bg-[#090B10]"
                  />
                  <div className="font-display font-bold text-base text-[#D4AF37] tracking-wide">
                    {shopName}
                  </div>
                  {ownerName && <div className="text-[11px] text-slate-300">Shop Owner: {ownerName}</div>}
                  <div className="text-[10px] uppercase tracking-widest text-[#F6E27A] font-bold pt-1">
                    Credit / Udhaar Payment Receipt
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div className="space-y-1 text-[11px] border-b border-slate-200 pb-2.5 tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Receipt #:</span>
                      <strong className="font-mono text-[#090B10]">{lastReceipt.receipt_number}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Customer:</span>
                      <strong className="text-[#090B10]">{lastReceipt.customer_name}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Date &amp; Time:</span>
                      <span>{formatDateWithDay(lastReceipt.tx_date, lang)} {lastReceipt.tx_time}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Received By:</span>
                      <span>{lastReceipt.employee_name || 'Staff'}</span>
                    </div>
                  </div>

                  <div className="space-y-1.5 tabular-nums">
                    <div className="flex justify-between text-slate-600">
                      <span>Previous Balance:</span>
                      <span>{formatMoneyWithCurrency(lastReceipt.previous_balance, shopCurrency)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-emerald-700 text-sm">
                      <span>Paid ({lastReceipt.payment_method}):</span>
                      <span>{formatMoneyWithCurrency(lastReceipt.amount, shopCurrency)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-[#090B10] text-sm pt-1.5 border-t border-slate-200">
                      <span>Remaining Balance:</span>
                      <span className={lastReceipt.new_balance > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                        {formatMoneyWithCurrency(lastReceipt.new_balance, shopCurrency)}
                      </span>
                    </div>
                  </div>

                  {lastReceipt.notes && (
                    <div className="text-[11px] text-slate-500 bg-slate-50 p-2 rounded">
                      Note: {lastReceipt.notes}
                    </div>
                  )}

                  <div className="text-center border-t border-slate-200 pt-2.5 space-y-0.5 text-[10px]">
                    <div className="font-bold text-slate-900">{thankYouFooter}</div>
                    <div className="font-bold text-[#A8821A]">{shopName}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
