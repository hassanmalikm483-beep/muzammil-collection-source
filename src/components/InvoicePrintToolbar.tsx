import React, { useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Copy,
  FileDown,
  HelpCircle,
  MessageCircle,
  Printer,
  RotateCcw,
  Share2,
  ShieldAlert,
  Usb,
  X,
} from 'lucide-react';
import type { InvoiceCopyType, PaperSize, Sale, ShopSettings, User } from '../types';
import {
  buildWhatsAppInvoiceText,
  downloadInvoicePDF,
  shareInvoicePDF,
} from '../lib/exportUtils';
import {
  INVOICE_COPY_OPTIONS,
  normalizePaperSize,
  PAPER_SIZE_OPTIONS,
  triggerRealPrint,
  type NormalizedPaperSize,
  type PrintStatusState,
} from '../lib/printSystem';
import { speakBilingualGuidance } from '../lib/voiceAssistant';
import {
  PRINTER_ADAPTER_REGISTRY,
  buildEscPosSaleReceipt,
  connectBluetoothThermalPrinter,
  connectUsbThermalPrinter,
  detectPrinterEnvironmentCapabilities,
  enforceSupportedColorMode,
  getPrinterAdapter,
  loadSavedPrinterPreference,
  savePrinterPreference,
  type PrinterBrandAdapterId,
  type PrinterColorMode,
} from '../lib/mobilePrinterEngine';
import {
  buildInvoiceVerificationUrl,
  deriveInvoiceVerificationId,
  syncInvoiceVerificationRecord,
} from '../lib/invoiceVerification';
import {
  canEmployeePrint,
  canEmployeeReprint,
  recordEmployeePrintEvent,
} from '../lib/employeePrintAudit';

interface InvoicePrintToolbarProps {
  sale: Sale;
  settings: ShopSettings | null;
  paperSize: NormalizedPaperSize;
  onPaperSizeChange: (size: NormalizedPaperSize) => void;
  copyType: InvoiceCopyType;
  onCopyTypeChange: (copy: InvoiceCopyType) => void;
  currentUser?: User | null;
  onReprintClick?: (copy: InvoiceCopyType) => Promise<void> | void;
  onPrintTriggered?: (copy: InvoiceCopyType) => Promise<void> | void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
  onClose?: () => void;
  showReprintButton?: boolean;
}

export const InvoicePrintToolbar: React.FC<InvoicePrintToolbarProps> = ({
  sale,
  settings,
  paperSize,
  onPaperSizeChange,
  copyType,
  onCopyTypeChange,
  currentUser,
  onReprintClick,
  onPrintTriggered,
  onNotify,
  onClose,
  showReprintButton = false,
}) => {
  const [printStatus, setPrintStatus] = useState<PrintStatusState>({ state: 'idle' });
  const [showPrinterGuide, setShowPrinterGuide] = useState(false);
  const [busyPdf, setBusyPdf] = useState(false);
  const [busyDirect, setBusyDirect] = useState(false);
  const [copiesCount, setCopiesCount] = useState(1);
  const [pref, setPref] = useState(() => loadSavedPrinterPreference());

  const activeNorm = normalizePaperSize(paperSize);
  const activeAdapter = getPrinterAdapter(pref.adapterId);
  const isThermalPaper = activeNorm === '58mm' || activeNorm === '80mm';
  const colorAllowed = activeAdapter.supportsColor && !isThermalPaper;
  const effectiveColorMode: PrinterColorMode = enforceSupportedColorMode(
    pref.adapterId,
    activeNorm,
    pref.colorMode
  );
  const envCaps = useMemo(() => detectPrinterEnvironmentCapabilities(), []);
  const allowPrint = currentUser ? canEmployeePrint(currentUser) : true;
  const allowReprint = currentUser ? canEmployeeReprint(currentUser) : true;

  const resolveVerification = async () => {
    const shopId = currentUser?.shopId || settings?.shop_code || sale.seller_shop_code || 'MC';
    const verifyId =
      sale.verification_id || deriveInvoiceVerificationId(shopId, sale.id, sale.invoice_number);
    const verifyUrl = buildInvoiceVerificationUrl(verifyId, sale.invoice_number);
    // Register verification snapshot asynchronously (non-fatal)
    void syncInvoiceVerificationRecord({
      shopId,
      sale: { ...sale, verification_id: verifyId },
      settings,
      status: sale.invoice_status || 'valid',
    });
    return { verifyId, verifyUrl, shopId };
  };

  const logAudit = async (params: {
    status: 'sent' | 'completed' | 'failed' | 'cancelled' | 'unauthorized';
    isDuplicate: boolean;
    copy: InvoiceCopyType;
    printerName: string;
    connectionType: string;
    failureReason?: string;
  }) => {
    const resolvedShopId = currentUser?.shopId || settings?.shop_code || sale.seller_shop_code || '';
    if (!currentUser || !resolvedShopId) return;
    await recordEmployeePrintEvent({
      shopId: resolvedShopId,
      ownerUid: currentUser.ownerId || (currentUser.role === 'owner' ? currentUser.id : undefined),
      sale,
      actor: currentUser,
      printerName: params.printerName,
      connectionType: params.connectionType,
      paperSize: activeNorm,
      colorMode: effectiveColorMode,
      printStatus: params.status,
      isDuplicate: params.isDuplicate,
      copyType: params.copy,
      copies: copiesCount,
      failureReason: params.failureReason,
    });
  };

  const handleAdapterSelect = (adapterId: PrinterBrandAdapterId) => {
    const nextAdapter = getPrinterAdapter(adapterId);
    const nextPaper = nextAdapter.supportedPaperWidths.includes(activeNorm)
      ? activeNorm
      : normalizePaperSize(nextAdapter.supportedPaperWidths[0]);
    const nextColor = enforceSupportedColorMode(adapterId, nextPaper, pref.colorMode);
    const next = { ...pref, adapterId, paperWidth: nextPaper, colorMode: nextColor };
    setPref(next);
    savePrinterPreference(next);
    onPaperSizeChange(nextPaper);
  };

  const handleColorSelect = (requested: PrinterColorMode) => {
    const nextColor = enforceSupportedColorMode(pref.adapterId, activeNorm, requested);
    const next = { ...pref, paperWidth: activeNorm, colorMode: nextColor };
    setPref(next);
    savePrinterPreference(next);
  };

  const handlePrint = async (selectedCopy: InvoiceCopyType, isReprint = false) => {
    if (!allowPrint || (isReprint && !allowReprint)) {
      const msg = isReprint
        ? 'Duplicate reprint permission is restricted for your account. Shop Owner has been notified.'
        : 'Your printing permission is currently suspended by the Shop Owner.';
      setPrintStatus({ state: 'unavailable', message: msg });
      onNotify?.(msg, 'error');
      await logAudit({
        status: 'unauthorized',
        isDuplicate: isReprint,
        copy: selectedCopy,
        printerName: activeAdapter.modelLabel,
        connectionType: 'system_print',
        failureReason: msg,
      });
      return;
    }

    await resolveVerification();
    speakBilingualGuidance('print_bill', { eventKey: 'toolbar:print', cooldownMs: 15000 });
    if (isReprint && onReprintClick) {
      await onReprintClick(selectedCopy);
    } else if (onPrintTriggered) {
      await onPrintTriggered(selectedCopy);
    }

    triggerRealPrint(
      paperSize as PaperSize,
      (st) => {
        setPrintStatus(st);
        if (st.state === 'completed') {
          void logAudit({
            status: 'completed',
            isDuplicate: isReprint,
            copy: selectedCopy,
            printerName: activeAdapter.modelLabel,
            connectionType: 'system_print',
          });
        } else if (st.state === 'unavailable') {
          void logAudit({
            status: 'failed',
            isDuplicate: isReprint,
            copy: selectedCopy,
            printerName: activeAdapter.modelLabel,
            connectionType: 'system_print',
            failureReason: st.message,
          });
        }
      },
      effectiveColorMode
    );
  };

  const handleDirectEscPosPrint = async (mode: 'bluetooth' | 'usb') => {
    const isReprint = copyType === 'DUPLICATE';
    if (!allowPrint || (isReprint && !allowReprint)) {
      const msg = 'Printing permission denied for this employee account.';
      setPrintStatus({ state: 'unavailable', message: msg });
      onNotify?.(msg, 'error');
      await logAudit({
        status: 'unauthorized',
        isDuplicate: isReprint,
        copy: copyType,
        printerName: activeAdapter.modelLabel,
        connectionType: mode === 'bluetooth' ? 'bluetooth_ble' : 'web_usb',
        failureReason: msg,
      });
      return;
    }

    setBusyDirect(true);
    const thermalPaper: '58mm' | '80mm' = activeNorm === '80mm' ? '80mm' : '58mm';
    const connType = mode === 'bluetooth' ? 'bluetooth_ble' : 'web_usb';
    let handle: Awaited<ReturnType<typeof connectBluetoothThermalPrinter>> | null = null;
    try {
      const { verifyId, verifyUrl } = await resolveVerification();
      handle =
        mode === 'bluetooth'
          ? await connectBluetoothThermalPrinter()
          : await connectUsbThermalPrinter();

      const payload = buildEscPosSaleReceipt({
        sale,
        settings,
        paperWidth: thermalPaper,
        copyType,
        verificationUrl: verifyUrl,
        verificationCode: verifyId,
      });
      for (let c = 0; c < copiesCount; c++) {
        await handle.writeBytes(payload);
      }

      setPrintStatus({
        state: 'completed',
        message: `Receipt & QR (${copiesCount} ${copiesCount === 1 ? 'copy' : 'copies'}) sent to ${handle.deviceName} (${thermalPaper.toUpperCase()} B&W). Sale & inventory were NOT duplicated.`,
      });
      onNotify?.(`Printed on ${handle.deviceName} (${thermalPaper.toUpperCase()}).`);
      await logAudit({
        status: 'completed',
        isDuplicate: isReprint,
        copy: copyType,
        printerName: handle.deviceName,
        connectionType: connType,
      });
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'Direct thermal print failed. Use System Print or PDF fallback.';
      setPrintStatus({ state: 'unavailable', message: reason });
      onNotify?.(reason, 'error');
      await logAudit({
        status: 'failed',
        isDuplicate: isReprint,
        copy: copyType,
        printerName: handle?.deviceName || activeAdapter.modelLabel,
        connectionType: connType,
        failureReason: reason,
      });
    } finally {
      handle?.disconnect();
      setBusyDirect(false);
    }
  };

  const handleDownloadPdf = async () => {
    setBusyPdf(true);
    try {
      await resolveVerification();
      await downloadInvoicePDF(sale, settings, paperSize, undefined, copyType);
      onNotify?.(`Downloaded ${sale.invoice_number} (${paperSize.toUpperCase()}) with verification QR.`);
    } catch {
      onNotify?.('Failed to generate invoice PDF.', 'error');
    } finally {
      setBusyPdf(false);
    }
  };

  const handleSharePdf = async () => {
    setBusyPdf(true);
    try {
      await resolveVerification();
      const outcome = await shareInvoicePDF(sale, settings, paperSize, undefined, copyType);
      if (outcome === 'downloaded') {
        onNotify?.('PDF downloaded — attach in WhatsApp or Android Print Service (e.g. RawBT).');
      } else {
        onNotify?.('Invoice PDF ready in share sheet.');
      }
    } catch {
      onNotify?.('Unable to share PDF directly; use Download PDF instead.', 'error');
    } finally {
      setBusyPdf(false);
    }
  };

  const handleCopySummary = async () => {
    const text = buildWhatsAppInvoiceText(sale, settings, copyType);
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      onNotify?.('Invoice summary copied to clipboard.');
    }
  };

  const handleWhatsAppShare = async () => {
    const { verifyUrl } = await resolveVerification();
    const text = `${buildWhatsAppInvoiceText(sale, settings, copyType)}\n\nVerify Invoice: ${verifyUrl}`;
    if (navigator.share) {
      await navigator.share({ title: `${sale.invoice_number} (${copyType})`, text }).catch(() => {});
      return;
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      onNotify?.('Invoice message & QR verify link copied — paste it into WhatsApp.');
    }
  };

  return (
    <div className="space-y-2.5 no-print">
      {!allowPrint && (
        <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 font-semibold">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>Printing permission is suspended for your employee account by the Shop Owner.</span>
        </div>
      )}

      {/* Printer Profile & B&W / Color Row */}
      <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-[11px]">
        <select
          aria-label="Printer Profile"
          value={pref.adapterId}
          onChange={(e) => handleAdapterSelect(e.target.value as PrinterBrandAdapterId)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 cursor-pointer"
        >
          {PRINTER_ADAPTER_REGISTRY.map((p) => (
            <option key={p.id} value={p.id}>
              {p.modelLabel}
            </option>
          ))}
        </select>

        <select
          aria-label="Color Mode"
          value={effectiveColorMode}
          disabled={!colorAllowed}
          onChange={(e) => handleColorSelect(e.target.value as PrinterColorMode)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 cursor-pointer"
        >
          <option value="monochrome">B&amp;W (Monochrome)</option>
          {colorAllowed && <option value="color">Color (Color Printers Only)</option>}
        </select>

        {!colorAllowed && (
          <span className="text-[10px] font-semibold text-slate-500">
            Thermal receipt = B&amp;W only
          </span>
        )}
        <select
          aria-label="Number of Copies"
          value={copiesCount}
          onChange={(e) => setCopiesCount(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
          className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 cursor-pointer"
          title="Select number of receipt copies to print"
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? 'Copy' : 'Copies'}
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={busyDirect || !allowPrint}
          onClick={() => void handleDirectEscPosPrint('bluetooth')}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-900 border border-sky-200 font-semibold hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
          title="Send ESC/POS + QR directly to paired Bluetooth thermal printer (e.g. SpeedX)"
        >
          <Bluetooth className="w-3.5 h-3.5" />
          BT Print
        </button>

        <button
          type="button"
          disabled={busyDirect || !allowPrint}
          onClick={() => void handleDirectEscPosPrint('usb')}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-800 border border-slate-300 font-semibold hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
          title="Send ESC/POS + QR directly via WebUSB where supported"
        >
          <Usb className="w-3.5 h-3.5" />
          USB Print
        </button>
      </div>

      {/* Main Actions Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!allowPrint}
            onClick={() => void handlePrint(copyType, false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10182D] text-[#D6AF37] text-xs font-bold shadow-xs hover:bg-[#182342] disabled:opacity-50 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            PRINT BILL
          </button>

          {showReprintButton && (
            <button
              type="button"
              disabled={!allowReprint}
              onClick={() => {
                onCopyTypeChange('DUPLICATE');
                void handlePrint('DUPLICATE', true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 text-amber-900 border border-amber-300 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              title="Reprint invoice as DUPLICATE without altering stock"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              REPRINT
            </button>
          )}

          {/* Paper Size Selector: 58mm | 80mm | A5 | A4 | A3 | A2 | A1 | A0 */}
          <div className="inline-flex rounded-lg border border-slate-300 bg-white overflow-hidden">
            {PAPER_SIZE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onPaperSizeChange(opt.value)}
                title={opt.description}
                className={`px-2 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                  activeNorm === opt.value
                    ? 'bg-[#D6AF37] text-[#10182D]'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>

          <select
            aria-label="Invoice Copy Type"
            value={copyType}
            onChange={(e) => onCopyTypeChange(e.target.value as InvoiceCopyType)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-800 cursor-pointer"
          >
            {INVOICE_COPY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busyPdf}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            disabled={busyPdf}
            onClick={() => void handleSharePdf()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 text-xs font-medium hover:bg-indigo-100 disabled:opacity-60 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            SHARE
          </button>
          <button
            type="button"
            onClick={() => void handleWhatsAppShare()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp
          </button>
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-100 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy
          </button>
          <button
            type="button"
            onClick={() => setShowPrinterGuide((p) => !p)}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 text-[11px] cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Guide
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Invoice Preview"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {printStatus.state !== 'idle' && (
        <div
          className={`px-3 py-2 rounded-lg text-xs border flex items-center justify-between gap-2 ${
            printStatus.state === 'completed'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : printStatus.state === 'unavailable'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-sky-50 border-sky-200 text-sky-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{printStatus.message}</span>
          </div>
          {printStatus.state === 'unavailable' && (
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              className="px-2.5 py-1 rounded bg-amber-800 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              Download PDF
            </button>
          )}
        </div>
      )}

      {showPrinterGuide && (
        <div className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[11px] space-y-1.5">
          <div className="font-bold text-[#D6AF37] flex items-center justify-between">
            <span>SpeedX &amp; Portable Mobile Printer Guide</span>
            <button
              type="button"
              onClick={() => setShowPrinterGuide(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <p className="text-slate-300">• {activeAdapter.honestCapabilityNote}</p>
          {envCaps.notes.map((n, idx) => (
            <p key={idx} className="text-slate-300">
              • {n}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};
