import React, { useEffect, useMemo, useState } from 'react';
import { Download, Layers, Lock, Printer, Search } from 'lucide-react';
import {
  exportFabricCsv,
  roundMoney,
  roundQty,
  subscribeFabricCutLogs,
  subscribeFabricThaanCosts,
  subscribeFabricThaans,
} from '../lib/fabricThaan';
import { formatUtcToKarachi } from '../lib/timePkt';
import type {
  FabricCutLogRecord,
  FabricThaanCostRecord,
  FabricThaanRecord,
  Product,
  User,
} from '../types';

interface Props {
  shopId: string;
  user: User;
  products: Product[];
  isUrdu: boolean;
}

export function FabricReportsPanel({ shopId, user, products, isUrdu }: Props) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const canViewPurchasePrice = isOwner || Boolean(user.permissions.canViewPurchasePrice);
  const canViewProfit = isOwner || Boolean(user.permissions.canViewProfit);

  const [thaans, setThaans] = useState<FabricThaanRecord[]>([]);
  const [costs, setCosts] = useState<Record<string, FabricThaanCostRecord>>({});
  const [logs, setLogs] = useState<FabricCutLogRecord[]>([]);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | 'A' | 'B' | 'C' | 'custom'>('all');

  useEffect(() => {
    const u1 = subscribeFabricThaans(shopId, setThaans);
    const u2 = subscribeFabricThaanCosts(shopId, canViewPurchasePrice, setCosts);
    const u3 = subscribeFabricCutLogs(shopId, setLogs, 500, !isOwner ? user.id : undefined);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [shopId, canViewPurchasePrice, isOwner, user.id]);

  const metrics = useMemo(() => {
    let totalPurchaseValue = 0;
    let totalOriginal = 0;
    let totalRemaining = 0;
    let whiteCottonRem = 0;
    let cottonRem = 0;
    let washWearRem = 0;
    const byColor = new Map<string, { hex: string; remaining: number; count: number }>();
    const byBrand = new Map<string, { remaining: number; count: number }>();

    for (const t of thaans) {
      totalOriginal += t.originalLength;
      totalRemaining += t.remainingLength;
      const c = costs[t.id];
      if (c && canViewPurchasePrice) {
        totalPurchaseValue += c.purchasePriceFullThaan || 0;
      }
      if (t.categoryGroup === 'A') {
        cottonRem += t.remainingLength;
        if (t.colorName.toLowerCase().includes('white') || t.categoryName.toLowerCase().includes('white')) {
          whiteCottonRem += t.remainingLength;
        }
      }
      if (t.categoryGroup === 'B') washWearRem += t.remainingLength;

      const cKey = t.colorName || 'Unknown';
      const prevC = byColor.get(cKey) || { hex: t.colorHex || '#64748B', remaining: 0, count: 0 };
      byColor.set(cKey, { hex: prevC.hex, remaining: roundQty(prevC.remaining + t.remainingLength), count: prevC.count + 1 });

      const bKey = t.brandName || (isUrdu ? 'بغیر برانڈ' : 'Unbranded');
      const prevB = byBrand.get(bKey) || { remaining: 0, count: 0 };
      byBrand.set(bKey, { remaining: roundQty(prevB.remaining + t.remainingLength), count: prevB.count + 1 });
    }

    // Sales & Unit breakdowns from immutable cut logs
    const soldByUnit: Record<string, number> = { meter: 0, yard: 0, gaz: 0, foot: 0, inch: 0, custom: 0 };
    let fullThaanSalesCount = 0;
    let fullThaanRevenue = 0;
    let cutSalesRevenue = 0;
    let returnsCount = 0;
    let adjustmentsCount = 0;
    let estimatedProfit = 0;

    for (const l of logs) {
      if (l.action === 'FULL_THAAN_SOLD') {
        fullThaanSalesCount += 1;
        fullThaanRevenue += l.totalSellingAmount || 0;
        if (canViewProfit && l.thaanId && costs[l.thaanId]) {
          estimatedProfit += (l.totalSellingAmount || 0) - (costs[l.thaanId].purchasePriceFullThaan || 0);
        }
      } else if (l.action === 'FABRIC_CUT_SOLD') {
        cutSalesRevenue += l.totalSellingAmount || 0;
        if (l.unit in soldByUnit) {
          soldByUnit[l.unit] = roundQty(soldByUnit[l.unit] + (l.quantitySold || 0));
        }
        if (canViewProfit && l.thaanId && costs[l.thaanId]) {
          const thaanObj = thaans.find((x) => x.id === l.thaanId);
          const cDoc = costs[l.thaanId];
          const unitCost =
            (thaanObj && cDoc.purchaseCostPerUnit?.[thaanObj.baseUnit]) ||
            (thaanObj && thaanObj.originalLength > 0 ? cDoc.purchasePriceFullThaan / thaanObj.originalLength : 0);
          estimatedProfit += (l.totalSellingAmount || 0) - unitCost * (l.deductedInBaseUnit || 0);
        }
      } else if (l.action === 'FABRIC_RETURN' || l.action === 'COLOR_EXCHANGE') {
        returnsCount += 1;
      } else if (l.action === 'MEASUREMENT_CORRECTION' || l.action === 'DAMAGED_FABRIC' || l.action === 'STOCK_ADJUSTMENT') {
        adjustmentsCount += 1;
      }
    }

    const unstitchedSuits = products.filter(
      (p) =>
        p.product_type === 'unstitched_suit' ||
        /unstitched|suit|سوٹ|3-piece|2-piece/i.test(`${p.name} ${p.category}`)
    );
    const totalCompleteSuits = unstitchedSuits.reduce((s, p) => s + Number(p.quantity || 0), 0);

    return {
      totalPurchaseValue: roundMoney(totalPurchaseValue),
      totalOriginal: roundQty(totalOriginal),
      totalRemaining: roundQty(totalRemaining),
      whiteCottonRem: roundQty(whiteCottonRem),
      cottonRem: roundQty(cottonRem),
      washWearRem: roundQty(washWearRem),
      soldByUnit,
      fullThaanSalesCount,
      fullThaanRevenue: roundMoney(fullThaanRevenue),
      cutSalesRevenue: roundMoney(cutSalesRevenue),
      returnsCount,
      adjustmentsCount,
      estimatedProfit: roundMoney(estimatedProfit),
      totalCompleteSuits,
      byColor: Array.from(byColor.entries()).sort((a, b) => b[1].remaining - a[1].remaining),
      byBrand: Array.from(byBrand.entries()).sort((a, b) => b[1].remaining - a[1].remaining),
    };
  }, [thaans, costs, logs, products, canViewPurchasePrice, canViewProfit, isUrdu]);

  const filteredThaans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return thaans.filter((t) => {
      if (groupFilter !== 'all' && t.categoryGroup !== groupFilter) return false;
      if (!q) return true;
      return `${t.thaanCode} ${t.fabricName} ${t.categoryName} ${t.brandName || ''} ${t.design || ''} ${t.colorName}`
        .toLowerCase()
        .includes(q);
    });
  }, [thaans, search, groupFilter]);

  function handleExportCsv() {
    const headers = [
      'Thaan Code',
      'Fabric Name',
      'Group',
      'Category',
      'Brand',
      'Design',
      'Color',
      'Base Unit',
      'Original',
      'Remaining',
      'Full Thaan Sell (PKR)',
      'Status',
      ...(canViewPurchasePrice ? ['Purchase Cost (PKR)'] : []),
    ];
    const rows = filteredThaans.map((t) => [
      t.thaanCode,
      t.fabricName,
      t.categoryGroup,
      t.categoryName,
      t.brandName || '',
      t.design || '',
      t.colorName,
      t.baseUnit,
      t.originalLength,
      t.remainingLength,
      t.sellingPriceFullThaan,
      t.status,
      ...(canViewPurchasePrice ? [costs[t.id]?.purchasePriceFullThaan || 0] : []),
    ]);
    exportFabricCsv(`fabric-report-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-[#1D4ED8]" />
          <h3 className="text-base font-bold text-[#0B1A33] dark:text-white">
            {isUrdu ? 'کپڑا، تھان، کٹنگ اور بغیر سلے سوٹ کی رپورٹس' : 'Fabric, Thaan, Cutting & Unstitched Suit Reports'}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 px-3 py-1.5 text-xs font-bold text-white"
          >
            <Download className="h-3.5 w-3.5" />
            {isUrdu ? 'Excel/CSV ایکسپورٹ' : 'Export CSV / Excel'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-semibold"
          >
            <Printer className="h-3.5 w-3.5" />
            {isUrdu ? 'پرنٹ / PDF' : 'Print / PDF'}
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">{isUrdu ? 'مکمل تھان اسٹاک' : 'Complete Thaan Stock'}</div>
          <div className="text-xl font-bold text-[#0B1A33] dark:text-white tabular-nums">{thaans.length}</div>
          <div className="text-[11px] text-slate-500">
            {isUrdu ? 'بقیہ' : 'Remaining'}: {metrics.totalRemaining} / {metrics.totalOriginal}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">{isUrdu ? 'سفید کاٹن / کاٹن' : 'White Cotton / Cotton (A)'}</div>
          <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {metrics.whiteCottonRem} / {metrics.cottonRem}
          </div>
          <div className="text-[11px] text-slate-500">{isUrdu ? 'بقیہ لمبائی' : 'remaining units'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">{isUrdu ? 'واش اینڈ ویئر (B)' : 'Wash & Wear (Group B)'}</div>
          <div className="text-xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">{metrics.washWearRem}</div>
          <div className="text-[11px] text-slate-500">
            {isUrdu ? 'مکمل بغیر سلے سوٹ:' : 'Unstitched Suits:'} {metrics.totalCompleteSuits}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">{isUrdu ? 'کل کٹنگ و تھان سیل' : 'Fabric Sales Revenue'}</div>
          <div className="text-xl font-bold text-[#0B1A33] dark:text-[#D6AF37] tabular-nums">
            Rs {(metrics.fullThaanRevenue + metrics.cutSalesRevenue).toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500">
            {metrics.fullThaanSalesCount} {isUrdu ? 'مکمل تھان فروخت' : 'full thaan sold'}
          </div>
        </div>
      </div>

      {/* Sold by Measurement Unit & Authorized Profit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-bold text-[#0B1A33] dark:text-white mb-2">
            {isUrdu ? 'پیمائش اکائی کے حساب سے فروخت' : 'Fabric Sold by Measurement Unit'}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
            {Object.entries(metrics.soldByUnit).map(([u, qty]) => (
              <div key={u} className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2">
                <div className="text-[10px] uppercase text-slate-500">{u}</div>
                <div className="font-bold tabular-nums">{qty}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-4 text-[11px] text-slate-500">
            <span>{isUrdu ? 'واپسی / تبدیلی:' : 'Returns / Exchanges:'} <b>{metrics.returnsCount}</b></span>
            <span>{isUrdu ? 'درستگی / خراب:' : 'Adjustments / Damaged:'} <b>{metrics.adjustmentsCount}</b></span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-bold text-[#0B1A33] dark:text-white mb-2 flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-amber-600" />
            {isUrdu ? 'خرید لاگت اور منافع (صرف مجاز افراد)' : 'Internal Fabric Cost & Profit (Authorized Only)'}
          </div>
          {canViewPurchasePrice ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 p-3">
                <div className="text-[10px] text-amber-700 dark:text-amber-300">
                  {isUrdu ? 'کل تھان خریداری' : 'Total Fabric Purchases'}
                </div>
                <div className="text-lg font-bold text-amber-900 dark:text-amber-200 tabular-nums">
                  Rs {metrics.totalPurchaseValue.toLocaleString()}
                </div>
              </div>
              {canViewProfit && (
                <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 p-3">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                    {isUrdu ? 'تخمینی کپڑا منافع' : 'Est. Fabric Profit'}
                  </div>
                  <div className="text-lg font-bold text-emerald-900 dark:text-emerald-200 tabular-nums">
                    Rs {metrics.estimatedProfit.toLocaleString()}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-3">
              {isUrdu
                ? 'آپ کے رول کو خرید قیمت یا منافع دیکھنے کی اجازت نہیں۔'
                : 'Restricted to Shop Owner or employees with View Purchase Price / View Profit permission.'}
            </div>
          )}
        </div>
      </div>

      {/* Colour-Wise & Brand-Wise Stock Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-bold mb-2">{isUrdu ? 'رنگ کے حساب سے اسٹاک' : 'Colour-Wise Remaining Stock'}</div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
            {metrics.byColor.length === 0 ? (
              <div className="text-slate-400">No fabric stock yet.</div>
            ) : (
              metrics.byColor.map(([col, info]) => (
                <div key={col} className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-3.5 w-3.5 rounded-full border border-slate-300" style={{ backgroundColor: info.hex }} />
                    {col} <span className="text-[10px] text-slate-400">({info.count} thaan)</span>
                  </span>
                  <span className="font-bold tabular-nums">{info.remaining}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-bold mb-2">{isUrdu ? 'برانڈ کے حساب سے اسٹاک' : 'Brand-Wise Remaining Stock'}</div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
            {metrics.byBrand.length === 0 ? (
              <div className="text-slate-400">No fabric brands yet.</div>
            ) : (
              metrics.byBrand.map(([brand, info]) => (
                <div key={brand} className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1">
                  <span>{brand} <span className="text-[10px] text-slate-400">({info.count} thaan)</span></span>
                  <span className="font-bold tabular-nums">{info.remaining}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Filterable Detailed Thaan Stock Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isUrdu ? 'تھان، کپڑا، رنگ تلاش کریں...' : 'Filter thaan, fabric, brand, colour...'}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value as typeof groupFilter)}
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
          >
            <option value="all">All Groups</option>
            <option value="A">Group A — Cotton</option>
            <option value="B">Group B — Wash & Wear</option>
            <option value="C">Group C — Other</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B1A33] text-white">
              <tr>
                <th className="px-2.5 py-2">Code</th>
                <th className="px-2.5 py-2">Fabric</th>
                <th className="px-2.5 py-2">Colour</th>
                <th className="px-2.5 py-2 text-right">Original</th>
                <th className="px-2.5 py-2 text-right">Remaining</th>
                <th className="px-2.5 py-2 text-right">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredThaans.map((t) => (
                <tr key={t.id}>
                  <td className="px-2.5 py-1.5 font-mono text-[10px]">{t.thaanCode}</td>
                  <td className="px-2.5 py-1.5 font-semibold">{t.fabricName}</td>
                  <td className="px-2.5 py-1.5">{t.colorName}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums">{t.originalLength} {t.baseUnit}</td>
                  <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">{t.remainingLength} {t.baseUnit}</td>
                  <td className="px-2.5 py-1.5 text-right text-[10px] text-slate-500">
                    {formatUtcToKarachi(t.updatedAtUtc).pktDisplay}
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
