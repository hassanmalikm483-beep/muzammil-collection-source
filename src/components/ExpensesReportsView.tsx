import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, FileSpreadsheet, Plus, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  computeShopPnLData,
  createExpenseInShop,
  deleteExpenseInShop,
  fetchShopExpenses,
  fetchShopPurchases,
  fetchShopReturns,
  subscribeShopProducts,
  subscribeShopSales,
} from '../lib/firebaseStoreOps';
import { isDateInRange, resolveKarachiDateRange } from '../lib/timePkt';
import { downloadTablePDF, exportToExcel } from '../lib/exportUtils';
import { formatDateWithDay, getKarachiCurrentYear, getKarachiTodayISO } from '../lib/dateUtils';
import { formatPKR, t } from '../i18n';
import { DateFilterBar, DatePickerWithDay, YearSelect } from './DateControls';
import { FabricReportsPanel } from './FabricReportsPanel';
import type { DatePreset, Expense, Language, Product, Purchase, ReturnRecord, Sale, User } from '../types';

interface ExpensesReportsViewProps {
  lang: Language;
  user: User;
  defaultTab?: 'expenses' | 'reports';
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function ExpensesReportsView({
  lang,
  user,
  defaultTab = 'expenses',
  onNotify,
}: ExpensesReportsViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const [tab, setTab] = useState<'expenses' | 'reports' | 'fabric'>(!isOwner ? 'expenses' : defaultTab);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [returnsList, setReturnsList] = useState<ReturnRecord[]>([]);

  const [year, setYear] = useState<number>(() => getKarachiCurrentYear());
  const [month, setMonth] = useState('');
  const [date, setDate] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState<string>(() => getKarachiTodayISO());
  const [endDate, setEndDate] = useState<string>(() => getKarachiTodayISO());

  const [compareYearA, setCompareYearA] = useState<number>(() => getKarachiCurrentYear());
  const [compareYearB, setCompareYearB] = useState<number>(() => Math.min(3000, getKarachiCurrentYear() + 1));

  const [expForm, setExpForm] = useState({
    category: 'Shop Rent',
    amount: 0,
    description: '',
    notes: '',
    tx_date: getKarachiTodayISO(),
  });

  useEffect(() => {
    setTab(!isOwner ? 'expenses' : defaultTab);
  }, [defaultTab, isOwner]);

  const loadData = useCallback(async () => {
    try {
      const expPromise = fetchShopExpenses(user.shopId);
      const purchPromise = isOwner ? fetchShopPurchases(user.shopId) : Promise.resolve([] as Purchase[]);
      const retPromise = isOwner ? fetchShopReturns(user.shopId) : Promise.resolve([] as ReturnRecord[]);
      const [expRows, purchRows, retRows] = await Promise.all([expPromise, purchPromise, retPromise]);
      setExpenses(expRows);
      setPurchases(purchRows);
      setReturnsList(retRows);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load expenses', 'error');
    }
  }, [user.shopId, isOwner, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const unsubS = subscribeShopSales(user.shopId, isOwner, setSales);
    const unsubP = subscribeShopProducts(user.shopId, isOwner, setProducts);
    return () => {
      unsubS();
      unsubP();
    };
  }, [user.shopId, isOwner]);

  const filteredExpenses = useMemo(() => {
    const range = date
      ? { startDate: date, endDate: date }
      : resolveKarachiDateRange(datePreset, startDate, endDate, datePreset === 'all' ? year : null);
    return expenses.filter((ex) => isDateInRange(ex.tx_date, range));
  }, [expenses, date, datePreset, startDate, endDate, year]);

  const pnl = useMemo(() => {
    if (!isOwner) return null;
    return computeShopPnLData({
      sales,
      purchases,
      returns: returnsList,
      expenses,
      datePreset,
      startDate,
      endDate,
      year,
      month,
      specificDate: date,
      compareYearA,
      compareYearB,
    });
  }, [isOwner, sales, purchases, returnsList, expenses, datePreset, startDate, endDate, year, month, date, compareYearA, compareYearB]);

  const handleAddExpense = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createExpenseInShop(user.shopId, user, expForm);
      onNotify('Expense recorded & net profit updated');
      setExpForm({ ...expForm, amount: 0, description: '', notes: '' });
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to record expense', 'error');
    }
  };

  const handleDeleteExpense = async (id: string) => {
    if (!isOwner) return;
    try {
      await deleteExpenseInShop(user.shopId, id, user);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete expense', 'error');
    }
  };

  const cmpA = pnl?.twoYearComparison?.yearA;
  const cmpB = pnl?.twoYearComparison?.yearB;
  const comparisonChartData =
    cmpA && cmpB
      ? [
          { metric: t(lang, 'totalSales'), [String(cmpA.year)]: cmpA.sales, [String(cmpB.year)]: cmpB.sales },
          { metric: t(lang, 'totalPurchases'), [String(cmpA.year)]: cmpA.purchases, [String(cmpB.year)]: cmpB.purchases },
          { metric: t(lang, 'grossProfit'), [String(cmpA.year)]: cmpA.grossProfit, [String(cmpB.year)]: cmpB.grossProfit },
          { metric: t(lang, 'totalExpenses'), [String(cmpA.year)]: cmpA.expenses, [String(cmpB.year)]: cmpB.expenses },
          { metric: t(lang, 'netProfit'), [String(cmpA.year)]: cmpA.netProfit, [String(cmpB.year)]: cmpB.netProfit },
        ]
      : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold text-[#090B10]">
          {tab === 'expenses' ? t(lang, 'navExpenses') : t(lang, 'navReports')}
        </h2>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('expenses')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'expenses' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
          >
            {t(lang, 'navExpenses')} ({filteredExpenses.length})
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setTab('reports')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'reports' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
            >
              {t(lang, 'pnlTitle')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('fabric')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'fabric' ? 'bg-[#0B1A33] text-white' : 'text-slate-600'}`}
          >
            {lang === 'ur' ? 'کپڑا و تھان رپورٹس' : 'Fabric & Thaan Reports'}
          </button>
        </div>
      </div>

      <DateFilterBar
        lang={lang}
        preset={datePreset}
        onPresetChange={(p) => {
          setDatePreset(p);
          if (p !== 'all') setDate('');
        }}
        startDate={startDate}
        endDate={endDate}
        onStartDateChange={setStartDate}
        onEndDateChange={setEndDate}
        selectedYear={year}
        onYearChange={setYear}
        showYearSelect
      />

      {tab === 'fabric' ? (
        <FabricReportsPanel shopId={user.shopId} user={user} products={products} isUrdu={lang === 'ur'} />
      ) : tab === 'expenses' || !isOwner ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleAddExpense} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs h-fit">
            <h3 className="font-semibold text-sm flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#A8821A]" /> {t(lang, 'addExpense')}
            </h3>
            <select
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
            >
              <option value="Shop Rent">Shop Rent</option>
              <option value="Electricity & Bills">Electricity &amp; Bills</option>
              <option value="Staff Salary">Staff Salary</option>
              <option value="Packaging & Bags">Packaging &amp; Bags</option>
              <option value="Transport & Freight">Transport &amp; Freight</option>
              <option value="Maintenance">Maintenance</option>
              <option value="Other">Other</option>
            </select>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              placeholder={t(lang, 'amount')}
              value={expForm.amount || ''}
              onChange={(e) => setExpForm({ ...expForm, amount: Math.max(0, Number(e.target.value)) })}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
            />
            <DatePickerWithDay
              lang={lang}
              label={t(lang, 'date')}
              required
              value={expForm.tx_date}
              onChange={(v) => setExpForm({ ...expForm, tx_date: v })}
            />
            <input
              required
              placeholder={`${t(lang, 'description')} *`}
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-slate-300"
            />
            <input
              placeholder={t(lang, 'notes')}
              value={expForm.notes}
              onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-slate-300"
            />
            <button type="submit" className="w-full h-10 rounded-lg bg-[#0F172A] text-[#D4AF37] font-semibold cursor-pointer">
              {t(lang, 'save')}
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredExpenses.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {filteredExpenses.map((ex) => (
                  <div key={ex.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#090B10]">{ex.category} · {ex.description}</div>
                      <div className="text-slate-500 tabular-nums">
                        {formatDateWithDay(ex.tx_date, lang)} {ex.tx_time} · {ex.employee_name}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <strong className="text-red-600">{formatPKR(ex.amount)}</strong>
                      {isOwner && (
                        <button type="button" onClick={() => void handleDeleteExpense(ex.id)} className="text-red-500 cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Month, Specific Date & Export */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 px-3 rounded-lg border border-slate-200 bg-white">
                <option value="">All Months</option>
                {Array.from({ length: 12 }).map((_, i) => (
                  <option key={i + 1} value={i + 1}>Month {i + 1}</option>
                ))}
              </select>
              <DatePickerWithDay
                lang={lang}
                value={date}
                onChange={(v) => {
                  setDate(v);
                  if (v) setDatePreset('all');
                }}
              />
              {date && (
                <button type="button" onClick={() => setDate('')} className="px-2 py-1 text-slate-500 underline cursor-pointer">
                  Clear Date
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!pnl) return;
                  downloadTablePDF(
                    'Profit & Loss Report',
                    `Year: ${year}${month ? ` / Month: ${month}` : ''}${date ? ` / Date: ${formatDateWithDay(date, lang)}` : ''}`,
                    ['Metric', 'Amount (PKR)'],
                    [
                      ['Total Purchase Cost', pnl.summary.totalPurchaseCost],
                      ['Total Sales', pnl.summary.totalSales],
                      ['Cost of Goods Sold (COGS)', pnl.summary.costOfGoodsSold],
                      ['Gross Profit', pnl.summary.grossProfit],
                      ['Discounts Given', pnl.summary.discounts],
                      ['Returns / Refunds', pnl.summary.refunds],
                      ['Operating Expenses', pnl.summary.expenses],
                      ['Net Profit', pnl.summary.netProfit],
                    ],
                    'muzammil-profit-loss'
                  );
                }}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t(lang, 'downloadPdf')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!pnl) return;
                  exportToExcel(
                    [
                      { name: 'Summary', data: [pnl.summary] },
                      { name: 'ProductWiseProfit', data: pnl.productWiseProfit },
                      {
                        name: 'EmployeePerformance',
                        data: pnl.employeePerformance.map((e) => ({
                          Seller: e.employee_name,
                          Invoices: e.total_invoices,
                          CashSalesPKR: e.cash_sales,
                          OnlineSalesPKR: e.online_sales,
                          CreditUdhaarPKR: e.credit_sales,
                          TotalSalesPKR: e.total_sales,
                          DiscountsPKR: e.total_discounts,
                          GrossProfitPKR: e.total_profit,
                        })),
                      },
                      { name: 'YearComparison', data: pnl.yearComparison },
                      ...(cmpA && cmpB ? [{ name: 'TwoYearComparison', data: [{ ...cmpA }, { ...cmpB }] }] : []),
                    ],
                    'muzammil-pnl-reports'
                  );
                }}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> {t(lang, 'exportExcel')}
              </button>
            </div>
          </div>

          {/* P&L Summary Cards */}
          {pnl && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{t(lang, 'totalSales')}</div>
                <div className="mt-1 text-lg font-bold">{formatPKR(pnl.summary.totalSales)}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{t(lang, 'costOfGoodsSold')}</div>
                <div className="mt-1 text-lg font-bold">{formatPKR(pnl.summary.costOfGoodsSold)}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{t(lang, 'grossProfit')}</div>
                <div className="mt-1 text-lg font-bold text-emerald-700">{formatPKR(pnl.summary.grossProfit)}</div>
              </div>
              <div className="bg-[#0F172A] text-white rounded-xl p-4">
                <div className="text-xs text-slate-300">{t(lang, 'netProfit')}</div>
                <div className="mt-1 text-lg font-bold text-[#D4AF37]">{formatPKR(pnl.summary.netProfit)}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{t(lang, 'totalPurchases')}</div>
                <div className="mt-1 text-base font-semibold">{formatPKR(pnl.summary.totalPurchaseCost)}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{t(lang, 'totalDiscounts')}</div>
                <div className="mt-1 text-base font-semibold">{formatPKR(pnl.summary.discounts)}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{t(lang, 'totalReturns')} / Refunds</div>
                <div className="mt-1 text-base font-semibold">{formatPKR(pnl.summary.refunds)} ({pnl.summary.returnsCount})</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{t(lang, 'totalExpenses')}</div>
                <div className="mt-1 text-base font-semibold text-red-600">{formatPKR(pnl.summary.expenses)}</div>
              </div>
            </div>
          )}

          {/* Two-Year Comparison (Any Year 2026 to 3000) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-sm text-[#090B10]">{t(lang, 'compareTwoYears')}</h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-500">Year A:</span>
                <YearSelect value={compareYearA} onChange={setCompareYearA} ariaLabel="Compare Year A" />
                <span className="font-semibold text-slate-500">vs Year B:</span>
                <YearSelect value={compareYearB} onChange={setCompareYearB} ariaLabel="Compare Year B" />
              </div>
            </div>

            {cmpA && cmpB && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-center">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3 text-start">Metric</th>
                        <th className="py-2.5 px-3 text-end tabular-nums">{cmpA.year}</th>
                        <th className="py-2.5 px-3 text-end tabular-nums">{cmpB.year}</th>
                        <th className="py-2.5 px-3 text-end tabular-nums">Difference</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {(
                        [
                          { label: t(lang, 'totalSales'), a: cmpA.sales, b: cmpB.sales },
                          { label: t(lang, 'totalPurchases'), a: cmpA.purchases, b: cmpB.purchases },
                          { label: t(lang, 'costOfGoodsSold'), a: cmpA.cogs, b: cmpB.cogs },
                          { label: t(lang, 'grossProfit'), a: cmpA.grossProfit, b: cmpB.grossProfit },
                          { label: t(lang, 'totalDiscounts'), a: cmpA.discounts, b: cmpB.discounts },
                          { label: `${t(lang, 'totalReturns')} / Refunds`, a: cmpA.refunds, b: cmpB.refunds },
                          { label: t(lang, 'totalExpenses'), a: cmpA.expenses, b: cmpB.expenses },
                          { label: t(lang, 'netProfit'), a: cmpA.netProfit, b: cmpB.netProfit },
                          { label: t(lang, 'navInvoices'), a: cmpA.invoiceCount, b: cmpB.invoiceCount, isCount: true },
                        ] as Array<{ label: string; a: number; b: number; isCount?: boolean }>
                      ).map((row, idx) => {
                        const diff = row.b - row.a;
                        return (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-medium text-slate-700">{row.label}</td>
                            <td className="py-2 px-3 text-end">{row.isCount ? row.a : formatPKR(row.a)}</td>
                            <td className="py-2 px-3 text-end">{row.isCount ? row.b : formatPKR(row.b)}</td>
                            <td
                              className={`py-2 px-3 text-end font-semibold ${
                                diff > 0 ? 'text-emerald-700' : diff < 0 ? 'text-rose-600' : 'text-slate-500'
                              }`}
                            >
                              {diff > 0 ? '+' : ''}
                              {row.isCount ? diff : formatPKR(diff)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparisonChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="metric" tick={{ fontSize: 10, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748B' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey={String(cmpA.year)} fill="#0F172A" radius={[4, 4, 0, 0]} />
                      <Bar dataKey={String(cmpB.year)} fill="#C59B27" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>

          {/* Product-wise & Employee Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="font-semibold text-sm mb-3">{t(lang, 'productWiseProfit')}</h3>
              {!pnl || pnl.productWiseProfit.length === 0 ? (
                <p className="text-slate-400 py-4">{t(lang, 'noRecords')}</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {pnl.productWiseProfit.map((p, i) => (
                    <div key={i} className="py-2.5 flex justify-between tabular-nums">
                      <div>
                        <div className="font-semibold">
                          {p.product_name}
                          {p.brand_name ? <span className="text-amber-700 ms-1.5">[{p.brand_name}]</span> : null}
                        </div>
                        <div className="text-slate-500">{p.sold_qty} sold · Rev: {formatPKR(p.revenue)}</div>
                      </div>
                      <strong className="text-emerald-700">{formatPKR(p.profit)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="font-semibold text-sm">{t(lang, 'employeePerformance')}</h3>
                {pnl && pnl.employeePerformance.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadTablePDF(
                        'Employee-Wise Sales Breakdown',
                        `Year: ${year}${month ? ` / Month: ${month}` : ''}${date ? ` / Date: ${formatDateWithDay(date, lang)}` : ''}`,
                        ['Seller', 'Bills', 'Cash (PKR)', 'Online (PKR)', 'Credit (PKR)', 'Total Sales (PKR)', 'Profit (PKR)'],
                        pnl.employeePerformance.map((e) => [
                          e.employee_name,
                          e.total_invoices,
                          e.cash_sales,
                          e.online_sales,
                          e.credit_sales,
                          e.total_sales,
                          e.total_profit,
                        ]),
                        'muzammil-employee-sales'
                      )
                    }
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> PDF
                  </button>
                )}
              </div>
              {!pnl || pnl.employeePerformance.length === 0 ? (
                <p className="text-slate-400 py-4">{t(lang, 'noRecords')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="py-2 px-2.5 text-start">Seller</th>
                        <th className="py-2 px-2.5 text-end tabular-nums">Bills</th>
                        <th className="py-2 px-2.5 text-end tabular-nums">Cash</th>
                        <th className="py-2 px-2.5 text-end tabular-nums">Online</th>
                        <th className="py-2 px-2.5 text-end tabular-nums">Credit</th>
                        <th className="py-2 px-2.5 text-end tabular-nums">Total Sales</th>
                        <th className="py-2 px-2.5 text-end tabular-nums">Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {pnl.employeePerformance.map((e, i) => (
                        <tr key={i} className="hover:bg-slate-50/70">
                          <td className="py-2 px-2.5 font-semibold text-[#090B10]">{e.employee_name}</td>
                          <td className="py-2 px-2.5 text-end text-slate-600">{e.total_invoices}</td>
                          <td className="py-2 px-2.5 text-end text-emerald-700 font-medium">{formatPKR(e.cash_sales)}</td>
                          <td className="py-2 px-2.5 text-end text-sky-700 font-medium">{formatPKR(e.online_sales)}</td>
                          <td className="py-2 px-2.5 text-end text-amber-700 font-medium">{formatPKR(e.credit_sales)}</td>
                          <td className="py-2 px-2.5 text-end font-bold text-[#090B10]">{formatPKR(e.total_sales)}</td>
                          <td className="py-2 px-2.5 text-end font-semibold text-emerald-700">{formatPKR(e.total_profit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
