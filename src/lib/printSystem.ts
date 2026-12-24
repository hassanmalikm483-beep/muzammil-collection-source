import type { InvoiceCopyType, PaperSize } from '../types';

export type NormalizedPaperSize = '58mm' | '80mm' | 'a5' | 'a4' | 'a3' | 'a2' | 'a1' | 'a0';

export const PAPER_SIZE_OPTIONS: Array<{
  value: NormalizedPaperSize;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { value: '58mm', label: '58mm Thermal', shortLabel: '58mm', description: 'Compact SpeedX / POS thermal roll (B&W)' },
  { value: '80mm', label: '80mm Thermal', shortLabel: '80mm', description: 'Standard POS thermal roll (B&W)' },
  { value: 'a5', label: 'A5 Half Page', shortLabel: 'A5', description: 'Compact wholesale/retail invoice' },
  { value: 'a4', label: 'A4 Full Page', shortLabel: 'A4', description: 'Wholesale full-page invoice' },
  { value: 'a3', label: 'A3 Large Sheet', shortLabel: 'A3', description: 'Large-format wholesale ledger invoice' },
  { value: 'a2', label: 'A2 Poster Sheet', shortLabel: 'A2', description: '420×594mm showroom/ledger document' },
  { value: 'a1', label: 'A1 Display Sheet', shortLabel: 'A1', description: '594×841mm display/manifest document' },
  { value: 'a0', label: 'A0 Banner Sheet', shortLabel: 'A0', description: '841×1189mm master display document' },
];

export const INVOICE_COPY_OPTIONS: InvoiceCopyType[] = [
  'ORIGINAL SALE',
  'DUPLICATE',
  'CUSTOMER COPY',
  'OFFICE COPY',
];

export function normalizePaperSize(size?: PaperSize | string | null): NormalizedPaperSize {
  if (size === '58mm') return '58mm';
  if (size === '80mm' || size === 'thermal') return '80mm';
  if (size === 'a5') return 'a5';
  if (size === 'a3') return 'a3';
  if (size === 'a2') return 'a2';
  if (size === 'a1') return 'a1';
  if (size === 'a0') return 'a0';
  return 'a4';
}

export function getPageRuleForPaperSize(paperSize: PaperSize, colorMode: 'monochrome' | 'color' = 'monochrome'): string {
  const norm = normalizePaperSize(paperSize);
  const bwRule =
    colorMode === 'monochrome'
      ? ' @media print { .print-receipt-root { filter: grayscale(1) contrast(1.18); -webkit-print-color-adjust: economy; print-color-adjust: economy; } }'
      : ' @media print { .print-receipt-root { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }';
  switch (norm) {
    case '58mm':
      return `@page { size: 58mm auto; margin: 2mm; }${bwRule}`;
    case '80mm':
      return `@page { size: 80mm auto; margin: 3mm; }${bwRule}`;
    case 'a5':
      return `@page { size: A5 portrait; margin: 6mm; }${bwRule}`;
    case 'a3':
      return `@page { size: A3 portrait; margin: 10mm; }${bwRule}`;
    case 'a2':
      return `@page { size: A2 portrait; margin: 14mm; }${bwRule}`;
    case 'a1':
      return `@page { size: A1 portrait; margin: 18mm; }${bwRule}`;
    case 'a0':
      return `@page { size: A0 portrait; margin: 22mm; }${bwRule}`;
    case 'a4':
    default:
      return `@page { size: A4 portrait; margin: 8mm; }${bwRule}`;
  }
}

export interface WholesaleInvoiceComputationInput {
  items: Array<{
    quantity: number;
    rate: number;
    discountPerUnit?: number;
  }>;
  customerDiscount?: number;
  extraBillDiscount?: number;
  taxPct?: number;
  deliveryCharges?: number;
  amountReceived?: number;
  previousBalance?: number;
  isCreditDefaultZero?: boolean;
}

export interface WholesaleInvoiceComputation {
  totalProducts: number;
  totalQuantity: number;
  subtotal: number;
  lineDiscountTotal: number;
  totalDiscount: number;
  taxable: number;
  taxAmount: number;
  deliveryCharges: number;
  grandTotal: number;
  amountReceived: number;
  remainingBalance: number;
  previousBalance: number;
  totalOutstandingBeforePayment: number;
  totalCustomerBalanceAfterInvoice: number;
}

export function computeWholesaleInvoiceTotals(
  input: WholesaleInvoiceComputationInput
): WholesaleInvoiceComputation {
  let subtotal = 0;
  let lineDiscountTotal = 0;
  let totalQuantity = 0;

  for (const item of input.items) {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const rate = Math.max(0, Number(item.rate) || 0);
    const discPerUnit = Math.min(rate, Math.max(0, Number(item.discountPerUnit) || 0));
    totalQuantity += qty;
    subtotal += rate * qty;
    lineDiscountTotal += discPerUnit * qty;
  }

  subtotal = Number(subtotal.toFixed(2));
  lineDiscountTotal = Number(lineDiscountTotal.toFixed(2));

  const custDisc = Math.max(0, Number(input.customerDiscount) || 0);
  const extraDisc = Math.max(0, Number(input.extraBillDiscount) || 0);
  const totalDiscount = Number(Math.min(subtotal, lineDiscountTotal + custDisc + extraDisc).toFixed(2));
  const taxable = Math.max(0, Number((subtotal - totalDiscount).toFixed(2)));
  const taxPct = Math.max(0, Math.min(100, Number(input.taxPct) || 0));
  const taxAmount = taxPct > 0 ? Number(((taxable * taxPct) / 100).toFixed(2)) : 0;
  const deliveryCharges = Math.max(0, Number(input.deliveryCharges) || 0);
  const grandTotal = Number((taxable + taxAmount + deliveryCharges).toFixed(2));

  const rawReceived =
    input.amountReceived !== undefined
      ? Math.max(0, Number(input.amountReceived) || 0)
      : input.isCreditDefaultZero
        ? 0
        : grandTotal;
  const amountReceived = Number(Math.min(grandTotal, rawReceived).toFixed(2));
  const remainingBalance = Math.max(0, Number((grandTotal - amountReceived).toFixed(2)));

  const previousBalance = Math.max(0, Number(input.previousBalance) || 0);
  const totalOutstandingBeforePayment = Number((previousBalance + grandTotal).toFixed(2));
  const totalCustomerBalanceAfterInvoice = Math.max(
    0,
    Number((previousBalance + remainingBalance).toFixed(2))
  );

  return {
    totalProducts: input.items.length,
    totalQuantity,
    subtotal,
    lineDiscountTotal,
    totalDiscount,
    taxable,
    taxAmount,
    deliveryCharges: Number(deliveryCharges.toFixed(2)),
    grandTotal,
    amountReceived,
    remainingBalance,
    previousBalance: Number(previousBalance.toFixed(2)),
    totalOutstandingBeforePayment,
    totalCustomerBalanceAfterInvoice,
  };
}

export type PrintStatusState =
  | { state: 'idle'; message?: string }
  | { state: 'printing'; message: string }
  | { state: 'completed'; message: string }
  | { state: 'unavailable'; message: string };

export function injectDynamicPageStyle(
  paperSize: PaperSize,
  colorMode: 'monochrome' | 'color' = 'monochrome'
): () => void {
  if (typeof document === 'undefined') return () => {};
  const styleId = 'mc-dynamic-page-style';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = getPageRuleForPaperSize(paperSize, colorMode);
  return () => {
    const existing = document.getElementById(styleId);
    if (existing) existing.remove();
  };
}

export function triggerRealPrint(
  paperSize: PaperSize,
  onStatusChange?: (status: PrintStatusState) => void,
  colorMode: 'monochrome' | 'color' = 'monochrome'
): void {
  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    onStatusChange?.({
      state: 'unavailable',
      message: 'Browser printing is unavailable here. Use Download PDF or Share PDF instead.',
    });
    return;
  }

  const norm = normalizePaperSize(paperSize);
  const cleanupStyle = injectDynamicPageStyle(norm, colorMode);
  let finished = false;
  let dialogOpened = false;

  const finalize = (nextStatus: PrintStatusState) => {
    if (finished) return;
    finished = true;
    window.removeEventListener('beforeprint', handleBeforePrint);
    window.removeEventListener('afterprint', handleAfterPrint);
    cleanupStyle();
    onStatusChange?.(nextStatus);
  };

  const handleBeforePrint = () => {
    dialogOpened = true;
    onStatusChange?.({
      state: 'printing',
      message: `Print dialog open for ${norm.toUpperCase()} — select your USB, Bluetooth, or Wi-Fi printer.`,
    });
  };

  const handleAfterPrint = () => {
    finalize({
      state: 'completed',
      message: `Print job sent to system spooler (${norm.toUpperCase()}). Confirm output on your printer.`,
    });
  };

  window.addEventListener('beforeprint', handleBeforePrint);
  window.addEventListener('afterprint', handleAfterPrint);

  onStatusChange?.({
    state: 'printing',
    message: `Opening printer dialog for ${norm.toUpperCase()}...`,
  });

  window.requestAnimationFrame(() => {
    try {
      window.print();
      // Fallback check if browser suppresses print dialog inside sandboxed iframe
      window.setTimeout(() => {
        if (!finished && !dialogOpened) {
          finalize({
            state: 'unavailable',
            message:
              'If the system print dialog did not appear (iframe restriction or no printer connected), use Download PDF or connect a USB/Bluetooth/Wi-Fi printer in OS settings.',
          });
        }
      }, 900);
    } catch {
      finalize({
        state: 'unavailable',
        message: 'Could not open system print dialog. Use Download PDF to print from your device viewer.',
      });
    }
  });
}

export function formatMoneyWithCurrency(amount: number, currency = 'PKR'): string {
  const num = Number(amount || 0);
  const cur = (currency || 'PKR').trim() || 'PKR';
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${cur}`;
}
