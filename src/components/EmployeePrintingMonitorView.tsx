import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  Download,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Usb,
  UserCheck,
  UserX,
} from 'lucide-react';
import { subscribeShopPrintRecords } from '../lib/employeePrintAudit';
import { fetchShopAuditLogs, subscribeShopSales } from '../lib/firebaseStoreOps';
import {
  PRINTER_ADAPTER_REGISTRY,
  connectBluetoothThermalPrinter,
  connectUsbThermalPrinter,
  detectPrinterEnvironmentCapabilities,
  enforceSupportedColorMode,
  getPrinterAdapter,
  loadSavedPrinterPreference,
  savePrinterPreference,
  type ConnectedPrinterState,
  type PrinterBrandAdapterId,
  type PrinterColorMode,
} from '../lib/mobilePrinterEngine';
import { exportToExcel } from '../lib/exportUtils';
import { formatUtcToKarachi } from '../lib/timePkt';
import { formatPKR } from '../i18n';
import type { AuditLog, EmployeePrintRecord, PaperSize, Sale, User } from '../types';

interface EmployeePrintingMonitorViewProps {
  user: User;
  members: User[];
  onToggleEmployeePermission?: (emp: User, key: 'canPrintReceipts' | 'canReprintReceipts') => Promise<void> | void;
  onToggleEmployeeSuspend?: (emp: User) => Promise<void> | void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type OwnerSubTab =
  | 'records'
  | 'daily'
  | 'products'
  | 'payments'
  | 'outstanding'
  | 'corrections'
  | 'cancelled'
  | 'failures'
  | 'duplicates'
  | 'audit'
  | 'printers';

export function EmployeePrintingMonitorView({
  user,
  members,
  onToggleEmployeePermission,
  onToggleEmployeeSuspend,
  onNotify,
}: EmployeePrintingMonitorViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const [printRecords, setPrintRecords] = useState<EmployeePrintRecord[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [search, setSearch] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [viewFilter, setViewFilter] = useState<'all' | 'duplicates' | 'unpaid' | 'alerts' | 'cancelled'>('all');
  const [subTab, setSubTab] = useState<OwnerSubTab>('records');

  // Modular Printer Setup state (SpeedX + BLE + USB + Android/System)
  const [pref, setPref] = useState(() => loadSavedPrinterPreference());
  const [connectedPrinter, setConnectedPrinter] = useState<ConnectedPrinterState | null>(null);
  const [connecting, setConnecting] = useState(false);
  const envCaps = useMemo(() => detectPrinterEnvironmentCapabilities(), []);
  const activeAdapter = getPrinterAdapter(pref.adapterId);

  useEffect(() => {
    if (!isOwner || !user.shopId) return;
    const unsubPrints = subscribeShopPrintRecords(user.shopId, setPrintRecords, 400);
    const unsubSales = subscribeShopSales(user.shopId, true, setSales);
    void fetchShopAuditLogs(user.shopId).then(setAuditLogs).catch(() => setAuditLogs([]));
    return () => {
      unsubPrints();
      unsubSales();
    };
  }, [isOwner, user.shopId]);

  const employees = useMemo(
    () => members.filter((m) => m.role === 'employee' || m.role === 'owner'),
    [members]
  );

  const inDateRange = (isoOrDate: string) => {
    const day = String(isoOrDate || '').slice(0, 10);
    if (!day) return true;
    if (dateFrom && day < dateFrom) return false;
    if (dateTo && day > dateTo) return false;
    return true;
  };

  const filteredSales = useMemo(
    () =>
      sales.filter((s) => {
        if (!inDateRange(s.tx_date || s.created_at)) return false;
        if (employeeFilter !== 'ALL') {
          const uid = s.employee_uid || s.employee_id || '';
          if (uid !== employeeFilter) return false;
        }
        return true;
      }),
    [sales, dateFrom, dateTo, employeeFilter]
  );

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return printRecords.filter((r) => {
      if (!inDateRange(r.createdAtUtc)) return false;
      if (employeeFilter !== 'ALL' && r.employeeUid !== employeeFilter && r.printedByUid !== employeeFilter) return false;
      if (viewFilter === 'duplicates' && !r.isDuplicate) return false;
      if (viewFilter === 'unpaid' && !(r.remainingBalance > 0)) return false;
      if (viewFilter === 'alerts' && r.printStatus !== 'unauthorized' && r.printStatus !== 'failed') return false;
      if (viewFilter === 'cancelled' && r.printStatus !== 'cancelled') return false;
      if (!q) return true;
      return (
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeEmail.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        r.productsSummary.toLowerCase().includes(q) ||
        r.printerName.toLowerCase().includes(q)
      );
    });
  }, [printRecords, employeeFilter, viewFilter, search, dateFrom, dateTo]);

  const salesStats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const monthPrefix = today.slice(0, 7);
    const byEmployee = new Map<
      string,
      { name: string; email: string; code: string; daily: number; monthly: number; total: number; invoices: number; unpaid: number; collected: number; discount: number }
    >();
    const byProduct = new Map<string, { name: string; qty: number; revenue: number }>();
    const byDay = new Map<string, { date: string; invoices: number; total: number; collected: number; unpaid: number }>();

    let cashTotal = 0;
    let onlineTotal = 0;
    let creditTotal = 0;

    for (const s of filteredSales) {
      if (s.invoice_status === 'cancelled') continue;
      const amt = Number(s.final_payable || 0);
      const recv = Number(s.amount_received || 0);
      const rem = Number(s.remaining_balance || 0);
      const mode = String(s.payment_method || '').toLowerCase();
      if (mode.includes('cash')) cashTotal += recv;
      else if (mode.includes('bank') || mode.includes('online') || mode.includes('easy') || mode.includes('jazz') || mode.includes('transfer')) onlineTotal += recv;
      else if (recv > 0) cashTotal += recv;
      if (rem > 0) creditTotal += rem;

      const empKey = s.employee_uid || s.employee_id || s.employee_name || 'unknown';
      const empRow = byEmployee.get(empKey) || {
        name: s.employee_name || 'Staff',
        email: s.employee_email || '',
        code: s.employee_code || '',
        daily: 0,
        monthly: 0,
        total: 0,
        invoices: 0,
        unpaid: 0,
        collected: 0,
        discount: 0,
      };
      empRow.total += amt;
      empRow.collected += recv;
      empRow.unpaid += rem;
      empRow.discount += Number(s.total_discount || 0);
      empRow.invoices += 1;
      if (s.tx_date === today) empRow.daily += amt;
      if ((s.tx_date || '').startsWith(monthPrefix)) empRow.monthly += amt;
      byEmployee.set(empKey, empRow);

      const dKey = (s.tx_date || s.created_at || '').slice(0, 10) || 'Unknown';
      const dRow = byDay.get(dKey) || { date: dKey, invoices: 0, total: 0, collected: 0, unpaid: 0 };
      dRow.invoices += 1;
      dRow.total += amt;
      dRow.collected += recv;
      dRow.unpaid += rem;
      byDay.set(dKey, dRow);

      for (const it of s.items || []) {
        const pk = it.product_name || 'Item';
        const pr = byProduct.get(pk) || { name: pk, qty: 0, revenue: 0 };
        pr.qty += Number(it.quantity || 0);
        pr.revenue += Number(it.line_total || 0);
        byProduct.set(pk, pr);
      }
    }

    const activeSales = filteredSales.filter((s) => s.invoice_status !== 'cancelled');
    return {
      totalSales: activeSales.reduce((a, b) => a + Number(b.final_payable || 0), 0),
      totalCollected: activeSales.reduce((a, b) => a + Number(b.amount_received || 0), 0),
      totalUnpaid: activeSales.reduce((a, b) => a + Number(b.remaining_balance || 0), 0),
      cashTotal,
      onlineTotal,
      creditTotal,
      duplicatePrints: printRecords.filter((r) => r.isDuplicate).length,
      failedPrints: printRecords.filter((r) => r.printStatus === 'failed').length,
      securityAlerts: printRecords.filter((r) => r.printStatus === 'unauthorized').length,
      correctedList: filteredSales.filter((s) => s.invoice_status === 'corrected'),
      cancelledList: filteredSales.filter((s) => s.invoice_status === 'cancelled'),
      outstandingList: activeSales.filter((s) => Number(s.remaining_balance || 0) > 0),
      byEmployee: Array.from(byEmployee.entries()).map(([id, v]) => ({ id, ...v })),
      byProduct: Array.from(byProduct.values()).sort((a, b) => b.revenue - a.revenue),
      byDay: Array.from(byDay.values()).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }, [filteredSales, printRecords]);

  const failureRecords = useMemo(
    () => filteredRecords.filter((r) => r.printStatus === 'failed' || r.printStatus === 'unauthorized'),
    [filteredRecords]
  );

  const duplicateRecords = useMemo(
    () => filteredRecords.filter((r) => r.isDuplicate),
    [filteredRecords]
  );

  const filteredAuditLogs = useMemo(
    () =>
      auditLogs.filter((a) =>
        inDateRange(a.tx_date || (a as { createdAtUtc?: string }).createdAtUtc || '')
      ),
    [auditLogs, dateFrom, dateTo]
  );

  // Flag suspicious patterns strictly as review flags — never accusing employees without evidence
  const reviewFlags = useMemo(() => {
    const flags: string[] = [];
    const reprintCounts = new Map<string, number>();
    for (const r of printRecords) {
      if (r.printStatus === 'unauthorized') {
        flags.push(`Unauthorized print attempt by ${r.employeeName} on ${r.invoiceNumber}`);
      }
      if (r.isDuplicate) {
        reprintCounts.set(r.invoiceNumber, (reprintCounts.get(r.invoiceNumber) || 0) + 1);
      }
    }
    for (const [inv, count] of reprintCounts.entries()) {
      if (count >= 3) {
        flags.push(`Invoice ${inv} has ${count} duplicate reprints — review transaction & payment proof.`);
      }
    }
    return flags;
  }, [printRecords]);

  const handleAdapterChange = (adapterId: PrinterBrandAdapterId) => {
    const ad = getPrinterAdapter(adapterId);
    const paperWidth = ad.supportedPaperWidths.includes(pref.paperWidth)
      ? pref.paperWidth
      : ad.supportedPaperWidths[0];
    const colorMode = enforceSupportedColorMode(adapterId, paperWidth, pref.colorMode);
    const next = { ...pref, adapterId, paperWidth, colorMode };
    setPref(next);
    savePrinterPreference(next);
  };

  const handlePaperChange = (paperWidth: PaperSize) => {
    const colorMode = enforceSupportedColorMode(pref.adapterId, paperWidth, pref.colorMode);
    const next = { ...pref, paperWidth, colorMode };
    setPref(next);
    savePrinterPreference(next);
  };

  const handleColorChange = (requested: PrinterColorMode) => {
    const colorMode = enforceSupportedColorMode(pref.adapterId, pref.paperWidth, requested);
    const next = { ...pref, colorMode };
    setPref(next);
    savePrinterPreference(next);
  };

  const handlePairBluetooth = async () => {
    setConnecting(true);
    try {
      const handle = await connectBluetoothThermalPrinter();
      connectedPrinter?.disconnect?.();
      setConnectedPrinter({
        adapterId: pref.adapterId,
        deviceName: handle.deviceName,
        connectionType: 'bluetooth_ble',
        paperWidth: pref.paperWidth === '80mm' ? '80mm' : '58mm',
        colorMode: 'monochrome',
        connectedAtUtc: new Date().toISOString(),
        transportDetail: handle.transportDetail,
        isLiveHardware: true,
        disconnect: handle.disconnect,
      });
      onNotify(`Connected Bluetooth printer: ${handle.deviceName}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bluetooth printer pairing failed.', 'error');
    } finally {
      setConnecting(false);
    }
  };

  const handlePairUsb = async () => {
    setConnecting(true);
    try {
      const handle = await connectUsbThermalPrinter();
      connectedPrinter?.disconnect?.();
      setConnectedPrinter({
        adapterId: pref.adapterId,
        deviceName: handle.deviceName,
        connectionType: 'web_usb',
        paperWidth: pref.paperWidth === '80mm' ? '80mm' : '58mm',
        colorMode: 'monochrome',
        connectedAtUtc: new Date().toISOString(),
        transportDetail: handle.transportDetail,
        isLiveHardware: true,
        disconnect: handle.disconnect,
      });
      onNotify(`Connected USB printer: ${handle.deviceName}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'USB printer connection failed.', 'error');
    } finally {
      setConnecting(false);
    }
  };

  const handleExport = () => {
    exportToExcel(
      [
        {
          name: 'Employee Print Records',
          data: filteredRecords.map((r) => ({
            'Printed By': r.printedByName || r.employeeName,
            'Created By': r.createdByName || r.employeeName,
            'Sold By': r.soldByName || r.employeeName,
            'Employee Email (Private)': r.employeeEmail,
            'Employee ID': r.employeeCode || r.employeeUid,
            'Invoice Number': r.invoiceNumber,
            'Products Sold': r.productsSummary,
            'Quantity Sold': r.totalQty,
            'Total Sale Amount': r.saleAmount,
            Discount: r.discountAmount,
            'Payment Mode': r.paymentMethod || '—',
            'Payment Received': r.amountReceived,
            'Remaining Balance': r.remainingBalance,
            'Printer Used': `${r.printerName} (${r.connectionType})`,
            'Paper Size': r.paperSize,
            'Color Mode': r.colorMode,
            Copies: r.copies,
            'Date & Time (PKT)': formatUtcToKarachi(r.createdAtUtc).pktDisplay,
            'Print Status': r.printStatus,
            'Copy Type': r.isDuplicate ? 'DUPLICATE' : 'ORIGINAL',
          })),
        },
        {
          name: 'Daily Sales',
          data: salesStats.byDay.map((d) => ({
            Date: d.date,
            Invoices: d.invoices,
            'Total Sales': d.total,
            Collected: d.collected,
            Unpaid: d.unpaid,
          })),
        },
        {
          name: 'Product Sales',
          data: salesStats.byProduct.map((p) => ({
            Product: p.name,
            Qty: p.qty,
            Revenue: p.revenue,
          })),
        },
      ],
      `owner-control-report-${new Date().toISOString().slice(0, 10)}.xlsx`
    );
    onNotify('Owner business control report exported.');
  };

  if (!isOwner) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto" />
        <h3 className="font-bold text-slate-900">Shop Owner Access Only</h3>
        <p className="text-xs text-slate-500">
          Employee sales, private emails, and printing audit records are strictly restricted to the Shop Owner.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-[#10182D] text-white rounded-2xl p-4 sm:p-5 border border-[#D4AF37]/40 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#F6E27A]">
              EMPLOYEE SALES &amp; PRINTING RECORDS
            </h2>
            <p className="text-[11px] text-[#F6E27A]/90" dir="rtl">
              ملازمین کی سیل، پرنٹنگ، آڈٹ اور اسپیڈ ایکس پرنٹر کنٹرول ڈیش بورڈ
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="px-3 py-2 rounded-lg bg-[#D6AF37] text-[#080A0F] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-[11px]">
          {[
            { label: 'Total Sales / کل سیل', value: formatPKR(salesStats.totalSales), cls: 'text-[#F6E27A]' },
            { label: 'Collected / وصولی', value: formatPKR(salesStats.totalCollected), cls: 'text-emerald-300' },
            { label: 'Unpaid / بقایا', value: formatPKR(salesStats.totalUnpaid), cls: 'text-rose-300' },
            { label: 'Print Logs / پرنٹس', value: String(printRecords.length), cls: 'text-white' },
            { label: 'Duplicates / ڈپلیکیٹ', value: String(salesStats.duplicatePrints), cls: 'text-amber-300' },
            { label: 'Failures / ناکامیاں', value: String(salesStats.failedPrints), cls: 'text-orange-300' },
            { label: 'Alerts / الرٹس', value: String(salesStats.securityAlerts), cls: 'text-rose-400' },
          ].map((k) => (
            <div key={k.label} className="rounded-xl bg-white/10 p-2.5 border border-white/10">
              <div className="text-[9.5px] text-slate-300 leading-tight">{k.label}</div>
              <div className={`font-bold tabular-nums text-xs sm:text-sm ${k.cls}`}>{k.value}</div>
            </div>
          ))}
        </div>

        {/* All 12 Owner Business Control Sections + Printer Hub */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'records', label: '1-2. Printing & Sales (13 Cols)' },
              { id: 'daily', label: '3 & 5. Daily & Employee Sales' },
              { id: 'products', label: '4. Product-Wise Sales' },
              { id: 'payments', label: '6. Cash & Online' },
              { id: 'outstanding', label: '7. Outstanding Balances' },
              { id: 'corrections', label: `8. Corrections (${salesStats.correctedList.length})` },
              { id: 'cancelled', label: `9. Cancelled (${salesStats.cancelledList.length})` },
              { id: 'failures', label: `10. Printer Failures (${failureRecords.length})` },
              { id: 'duplicates', label: `11. Duplicates (${duplicateRecords.length})` },
              { id: 'audit', label: `12. Security & Audit (${filteredAuditLogs.length})` },
              { id: 'printers', label: 'SpeedX & Mobile Printers' },
            ] as Array<{ id: OwnerSubTab; label: string }>
          ).map((tItem) => (
            <button
              key={tItem.id}
              type="button"
              onClick={() => setSubTab(tItem.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                subTab === tItem.id ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
              }`}
            >
              {tItem.label}
            </button>
          ))}
        </div>
      </div>

      {/* Shared Date & Employee Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[170px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice, employee, product, printer..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300"
          />
        </div>
        <select
          value={employeeFilter}
          onChange={(e) => setEmployeeFilter(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">All Employees</option>
          {employees.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.name} {emp.employeeCode ? `(${emp.employeeCode})` : ''}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="From date"
          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="To date"
          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
        />
        {(dateFrom || dateTo || employeeFilter !== 'ALL' || search) && (
          <button
            type="button"
            onClick={() => {
              setDateFrom('');
              setDateTo('');
              setEmployeeFilter('ALL');
              setSearch('');
              setViewFilter('all');
            }}
            className="h-9 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
          >
            Reset
          </button>
        )}
      </div>

      {/* Evidentiary Review Notice */}
      {reviewFlags.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1.5">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-700" />
            <span>Unusual Activity Flags for Owner Review ({reviewFlags.length})</span>
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
            {reviewFlags.slice(0, 5).map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
          <p className="text-[10px] text-amber-800">
            Note: A printed invoice or employee name alone is not proof of theft. Always review linked transaction, inventory, and payment records together.
          </p>
        </div>
      )}

      {subTab === 'printers' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-[#10182D] flex items-center gap-1.5">
                <Printer className="w-4 h-4 text-[#A8821A]" />
                Modular Mobile Printer Setup (SpeedX &amp; Future Brands)
              </h3>
              <p className="text-[11px] text-slate-500">
                Real hardware connections only — no fake printer status or false color claims on thermal rolls.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handlePairBluetooth()}
                className="px-3 py-1.5 rounded-lg bg-[#10182D] text-[#F6E27A] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                Connect Bluetooth
              </button>
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handlePairUsb()}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Usb className="w-3.5 h-3.5" />
                Connect USB
              </button>
            </div>
          </div>

          {connectedPrinter && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  Connected: {connectedPrinter.deviceName}
                </div>
                <div className="text-[11px]">{connectedPrinter.transportDetail}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  connectedPrinter.disconnect?.();
                  setConnectedPrinter(null);
                }}
                className="px-2.5 py-1 rounded bg-white border border-emerald-300 text-[11px] font-semibold cursor-pointer"
              >
                Disconnect
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {PRINTER_ADAPTER_REGISTRY.map((ad) => {
              const selected = pref.adapterId === ad.id;
              return (
                <button
                  key={ad.id}
                  type="button"
                  onClick={() => handleAdapterChange(ad.id)}
                  className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#D4AF37] bg-amber-50/50 ring-1 ring-[#D4AF37]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{ad.modelLabel}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        ad.supportsColor ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-200 text-slate-800'
                      }`}
                    >
                      {ad.supportsColor ? 'B&W / Color (if supported)' : 'B&W Only (Thermal)'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">{ad.description}</div>
                  <div className="text-[10px] text-slate-500 mt-1.5">
                    Paper: {ad.supportedPaperWidths.map((w) => w.toUpperCase()).join(', ')} · Command: {ad.commandLanguage}
                  </div>
                  <div className="text-[10px] text-amber-800 mt-1">{ad.honestCapabilityNote}</div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Default Paper Width</label>
              <select
                value={pref.paperWidth}
                onChange={(e) => handlePaperChange(e.target.value as PaperSize)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {activeAdapter.supportedPaperWidths.map((w) => (
                  <option key={w} value={w}>
                    {w.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Printing Color Mode</label>
              <select
                value={enforceSupportedColorMode(pref.adapterId, pref.paperWidth, pref.colorMode)}
                disabled={!activeAdapter.supportsColor || pref.paperWidth === '58mm' || pref.paperWidth === '80mm'}
                onChange={(e) => handleColorChange(e.target.value as PrinterColorMode)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="monochrome">Black &amp; White (Thermal / Economy)</option>
                {activeAdapter.supportsColor && pref.paperWidth !== '58mm' && pref.paperWidth !== '80mm' && (
                  <option value="color">Color Printing (Color Printers Only)</option>
                )}
              </select>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-900 text-slate-200 text-[11px] space-y-1">
            <div className="font-bold text-[#F6E27A]">Detected Browser / Device Capabilities</div>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
              {envCaps.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {(subTab === 'records' || subTab === 'failures' || subTab === 'duplicates') && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-[#10182D]">
                {subTab === 'failures'
                  ? 'Printer Failures & Unauthorized Attempts / پرنٹر ناکامیاں'
                  : subTab === 'duplicates'
                    ? 'Duplicate Reprint History / ڈپلیکیٹ پرنٹ ہسٹری'
                    : 'Employee Printing & Sales Records (13 Columns) / ملازمین کی پرنٹنگ رپورٹ'}
              </h3>
            </div>
            {subTab === 'records' && (
              <select
                value={viewFilter}
                onChange={(e) => setViewFilter(e.target.value as typeof viewFilter)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="all">All Records</option>
                <option value="duplicates">Duplicate Reprints</option>
                <option value="unpaid">Unpaid Invoices</option>
                <option value="alerts">Failed / Unauthorized</option>
                <option value="cancelled">Cancelled</option>
              </select>
            )}
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-[11px] min-w-[1140px]">
              <thead className="bg-[#10182D] text-[#F6E27A] uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-2.5">1. Employee (Roles)</th>
                  <th className="py-2.5 px-2.5">2. Email (Private)</th>
                  <th className="py-2.5 px-2">3. ID</th>
                  <th className="py-2.5 px-2.5">4. Invoice #</th>
                  <th className="py-2.5 px-2.5">5. Products</th>
                  <th className="py-2.5 px-2 text-right">6. Qty</th>
                  <th className="py-2.5 px-2 text-right">7. Total</th>
                  <th className="py-2.5 px-2 text-right">8. Paid</th>
                  <th className="py-2.5 px-2 text-right">9. Balance</th>
                  <th className="py-2.5 px-2.5">10. Printer / Copies</th>
                  <th className="py-2.5 px-2.5">11. Date/Time</th>
                  <th className="py-2.5 px-2">12. Status</th>
                  <th className="py-2.5 px-2">13. Copy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(subTab === 'failures' ? failureRecords : subTab === 'duplicates' ? duplicateRecords : filteredRecords).length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-8 text-center text-slate-500">
                      <RefreshCw className="w-4 h-4 mx-auto mb-1 opacity-40" />
                      No matching employee printing records found.
                    </td>
                  </tr>
                ) : (
                  (subTab === 'failures' ? failureRecords : subTab === 'duplicates' ? duplicateRecords : filteredRecords).map((r) => (
                    <tr key={r.id} className={r.printStatus === 'unauthorized' ? 'bg-rose-50' : ''}>
                      <td className="py-2 px-2.5">
                        <div className="font-semibold text-slate-900">{r.employeeName}</div>
                        <div className="text-[9px] text-slate-500">
                          Created: {r.createdByName || r.employeeName} · Sold: {r.soldByName || r.employeeName} · Printed: {r.printedByName || r.employeeName}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-slate-600 font-mono text-[10px]">{r.employeeEmail || '—'}</td>
                      <td className="py-2 px-2 font-mono text-[10px]">{r.employeeCode || r.employeeUid.slice(0, 8)}</td>
                      <td className="py-2 px-2.5 font-mono font-bold text-[#10182D]">{r.invoiceNumber}</td>
                      <td className="py-2 px-2.5 max-w-[180px] truncate" title={r.productsSummary}>
                        {r.productsSummary || '—'}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">{r.totalQty}</td>
                      <td className="py-2 px-2 text-right tabular-nums font-semibold">{formatPKR(r.saleAmount)}</td>
                      <td className="py-2 px-2 text-right tabular-nums text-emerald-700">{formatPKR(r.amountReceived)}</td>
                      <td className="py-2 px-2 text-right tabular-nums text-rose-700">{formatPKR(r.remainingBalance)}</td>
                      <td className="py-2 px-2.5">
                        <div className="font-medium">{r.printerName}</div>
                        <div className="text-[9.5px] text-slate-500">
                          {r.connectionType} · {r.paperSize} · {r.colorMode} · ×{r.copies || 1}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-[10px]">
                        {formatUtcToKarachi(r.createdAtUtc).pktDisplay}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                            r.printStatus === 'completed' || r.printStatus === 'sent'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.printStatus === 'unauthorized'
                                ? 'bg-rose-200 text-rose-900'
                                : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {r.printStatus}
                        </span>
                        {r.failureReason && (
                          <div className="text-[9px] text-rose-700 max-w-[120px] truncate" title={r.failureReason}>
                            {r.failureReason}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                            r.isDuplicate ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {r.isDuplicate ? 'DUPLICATE' : 'ORIGINAL'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'daily' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-sm text-[#10182D]">
              Employee-Wise Sales &amp; Print Permissions / ملازم کے لحاظ سے سیل
            </h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase">
                  <tr>
                    <th className="py-2 px-3">Employee</th>
                    <th className="py-2 px-2 text-right">Today</th>
                    <th className="py-2 px-2 text-right">This Month</th>
                    <th className="py-2 px-2 text-right">Total</th>
                    <th className="py-2 px-2 text-right">Discount</th>
                    <th className="py-2 px-2 text-right">Collected</th>
                    <th className="py-2 px-2 text-right">Unpaid</th>
                    <th className="py-2 px-3 text-center">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salesStats.byEmployee.map((row) => {
                    const empObj = members.find((m) => m.id === row.id);
                    return (
                      <tr key={row.id}>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900">{row.name}</div>
                          <div className="text-[10px] text-slate-500 font-mono">{row.code || row.id.slice(0, 8)}</div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">{formatPKR(row.daily)}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{formatPKR(row.monthly)}</td>
                        <td className="py-2 px-2 text-right tabular-nums font-bold">{formatPKR(row.total)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-600">{formatPKR(row.discount)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-emerald-700">{formatPKR(row.collected)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-rose-700">{formatPKR(row.unpaid)}</td>
                        <td className="py-2 px-3">
                          {empObj && empObj.role === 'employee' ? (
                            <div className="flex flex-wrap justify-center gap-1.5">
                              {onToggleEmployeePermission && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void onToggleEmployeePermission(empObj, 'canPrintReceipts')}
                                    className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                                      empObj.permissions?.canPrintReceipts !== false
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    Print: {empObj.permissions?.canPrintReceipts !== false ? 'ON' : 'OFF'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void onToggleEmployeePermission(empObj, 'canReprintReceipts')}
                                    className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                                      empObj.permissions?.canReprintReceipts === true
                                        ? 'bg-amber-100 text-amber-900'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    Reprint: {empObj.permissions?.canReprintReceipts === true ? 'ON' : 'OFF'}
                                  </button>
                                </>
                              )}
                              {onToggleEmployeeSuspend && (
                                <button
                                  type="button"
                                  onClick={() => void onToggleEmployeeSuspend(empObj)}
                                  className="px-2 py-1 rounded border border-slate-300 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {empObj.status === 'active' ? (
                                    <>
                                      <UserX className="w-3 h-3 text-rose-600" /> Suspend
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="w-3 h-3 text-emerald-600" /> Restore
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="text-center text-[10px] text-slate-400">Owner</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-sm text-[#10182D]">Daily Sales Summary / روزانہ سیل</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase">
                  <tr>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-2 text-right">Invoices</th>
                    <th className="py-2 px-2 text-right">Total Sales</th>
                    <th className="py-2 px-2 text-right">Collected</th>
                    <th className="py-2 px-2 text-right">Unpaid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salesStats.byDay.map((d) => (
                    <tr key={d.date}>
                      <td className="py-2 px-3 font-mono font-semibold">{d.date}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{d.invoices}</td>
                      <td className="py-2 px-2 text-right tabular-nums font-bold">{formatPKR(d.total)}</td>
                      <td className="py-2 px-2 text-right tabular-nums text-emerald-700">{formatPKR(d.collected)}</td>
                      <td className="py-2 px-2 text-right tabular-nums text-rose-700">{formatPKR(d.unpaid)}</td>
                    </tr>
                  ))}
                  {salesStats.byDay.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        No daily sales in selected range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'products' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <h3 className="font-bold text-sm text-[#10182D]">
            Product-Wise Finalized Sales / پروڈکٹ کے لحاظ سے سیل
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase">
                <tr>
                  <th className="py-2 px-3">Product</th>
                  <th className="py-2 px-3 text-right">Qty Sold</th>
                  <th className="py-2 px-3 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salesStats.byProduct.map((p) => (
                  <tr key={p.name}>
                    <td className="py-2 px-3 font-medium text-slate-900">{p.name}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{p.qty}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-bold">{formatPKR(p.revenue)}</td>
                  </tr>
                ))}
                {salesStats.byProduct.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-slate-500">
                      No product sales yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <h3 className="font-bold text-sm text-[#10182D]">
            Cash &amp; Online Payments / نقد اور آن لائن ادائیگیاں
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-emerald-800 font-semibold">Cash Collected / نقد وصولی</div>
              <div className="text-xl font-bold text-emerald-950 tabular-nums mt-1">{formatPKR(salesStats.cashTotal)}</div>
            </div>
            <div className="p-4 rounded-xl bg-sky-50 border border-sky-200">
              <div className="text-sky-800 font-semibold">Online / Bank / آن لائن</div>
              <div className="text-xl font-bold text-sky-950 tabular-nums mt-1">{formatPKR(salesStats.onlineTotal)}</div>
            </div>
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
              <div className="text-rose-800 font-semibold">Pending Balance / بقایا</div>
              <div className="text-xl font-bold text-rose-950 tabular-nums mt-1">{formatPKR(salesStats.creditTotal)}</div>
            </div>
          </div>
        </div>
      )}

      {(subTab === 'outstanding' || subTab === 'corrections' || subTab === 'cancelled') && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <h3 className="font-bold text-sm text-[#10182D]">
            {subTab === 'outstanding'
              ? 'Outstanding Balances / واجب الادا رقم'
              : subTab === 'corrections'
                ? 'Corrected Invoices / بل کی درستگیاں'
                : 'Cancelled Invoices / منسوخ شدہ بل'}
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase">
                <tr>
                  <th className="py-2 px-3">Invoice #</th>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Customer</th>
                  <th className="py-2 px-3">Employee</th>
                  <th className="py-2 px-3 text-right">Total</th>
                  <th className="py-2 px-3 text-right">Paid</th>
                  <th className="py-2 px-3 text-right">Balance</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(subTab === 'outstanding'
                  ? salesStats.outstandingList
                  : subTab === 'corrections'
                    ? salesStats.correctedList
                    : salesStats.cancelledList
                ).map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 px-3 font-mono font-bold">{s.invoice_number}</td>
                    <td className="py-2 px-3">{s.tx_date}</td>
                    <td className="py-2 px-3">{s.customer_shop_name || s.customer_name || 'Walk-in'}</td>
                    <td className="py-2 px-3">{s.employee_name || 'Staff'}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">{formatPKR(s.final_payable)}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-emerald-700">{formatPKR(s.amount_received)}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-rose-700 font-bold">{formatPKR(s.remaining_balance)}</td>
                    <td className="py-2 px-3 uppercase text-[10px] font-bold">{s.invoice_status || 'valid'}</td>
                  </tr>
                ))}
                {(subTab === 'outstanding'
                  ? salesStats.outstandingList
                  : subTab === 'corrections'
                    ? salesStats.correctedList
                    : salesStats.cancelledList
                ).length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-slate-500">
                      No records in this category for the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <h3 className="font-bold text-sm text-[#10182D]">
            Security &amp; Append-Only Audit History / سیکیورٹی اور آڈٹ ہسٹری
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase">
                <tr>
                  <th className="py-2 px-3">Date / Time (PKT)</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Actor</th>
                  <th className="py-2 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAuditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 px-3 whitespace-nowrap text-[10px]">
                      {(a as { createdAtUtc?: string }).createdAtUtc
                        ? formatUtcToKarachi((a as { createdAtUtc?: string }).createdAtUtc!).pktDisplay
                        : `${a.tx_date || ''} ${a.tx_time || ''}`}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-[#10182D]">{a.action}</td>
                    <td className="py-2 px-3">{a.employee_name || (a as { actorName?: string }).actorName || '—'}</td>
                    <td className="py-2 px-3 text-slate-700">{a.details}</td>
                  </tr>
                ))}
                {filteredAuditLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      No audit history records loaded for this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
