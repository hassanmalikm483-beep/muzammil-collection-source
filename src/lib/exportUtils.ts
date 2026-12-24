import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  InvoiceCopyType,
  InvoiceDesignConfig,
  PaperSize,
  Payment,
  Purchase,
  Sale,
  ShopSettings,
} from '../types';
import { formatDDMMYYYY, getWeekdayName } from './dateUtils';
import { formatProductColorSummary } from './colorMaster';
import { normalizePaperSize } from './printSystem';
import { renderQrCanvasDataUrl } from './qrCode';
import { buildInvoiceVerificationUrl, deriveInvoiceVerificationId } from './invoiceVerification';

export const DEFAULT_INVOICE_DESIGN_CLIENT: InvoiceDesignConfig = {
  template: 'classic',
  primaryColor: '#0f172a',
  accentColor: '#d4af37',
  fontStyle: 'helvetica',
  invoiceTitle: 'INVOICE',
  paperSize: 'a4',
  termsText: 'Goods once sold can be exchanged within 7 days with original invoice and tags intact.',
  footerMessage: 'THANK YOU FOR SHOPPING!',
  thankYouMessage: 'THANK YOU FOR SHOPPING!',
  showLogo: true,
  showBrand: true,
  showQuality: true,
  showColorSize: true,
  showTax: false,
  showDiscountBreakdown: true,
  showCustomerPhone: true,
  showEmployeeName: true,
  showTerms: true,
  showBalanceSummary: true,
  showSignatures: true,
  showDeliveryCharges: true,
  showCityAndCodes: true,
  defaultTaxPct: 0,
};

const logoPngCache = new Map<string, string>();

async function urlToPngDataUrl(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || !url) return null;
  if (logoPngCache.has(url)) return logoPngCache.get(url) || null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 192;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#090B10';
        ctx.fillRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        const dataUrl = canvas.toDataURL('image/png');
        logoPngCache.set(url, dataUrl);
        resolve(dataUrl);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function getOfficialLogoPngDataUrl(preferredUrl?: string): Promise<string | null> {
  const candidates = Array.from(
    new Set([preferredUrl, '/logo-192.webp', '/pwa-192x192.png'].filter((u): u is string => Boolean(u)))
  );
  for (const url of candidates) {
    const dataUrl = await urlToPngDataUrl(url);
    if (dataUrl) return dataUrl;
  }
  return null;
}

function hexToRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return fallback;
}

export function getEffectiveInvoiceConfig(
  settings: ShopSettings | null,
  override?: Partial<InvoiceDesignConfig>
): InvoiceDesignConfig {
  const baseFooter =
    settings?.thank_you_message ||
    settings?.invoice_config?.thankYouMessage ||
    settings?.invoice_footer ||
    DEFAULT_INVOICE_DESIGN_CLIENT.footerMessage;
  return {
    ...DEFAULT_INVOICE_DESIGN_CLIENT,
    ...(settings?.invoice_config ?? {}),
    footerMessage: settings?.invoice_config?.footerMessage || baseFooter,
    thankYouMessage: settings?.invoice_config?.thankYouMessage || baseFooter,
    ...(override ?? {}),
  };
}

export interface ResolvedInvoiceContext {
  shopName: string;
  ownerName: string;
  shopCode: string;
  city: string;
  area: string;
  province: string;
  country: string;
  address: string;
  phone: string;
  whatsapp: string;
  email: string;
  logoUrl: string;
  currency: string;
  thankYouMessage: string;
  customerName: string;
  customerShopName: string;
  customerShopCode: string;
  customerCity: string;
  customerAddress: string;
  customerPhone: string;
  customerWhatsapp: string;
  previousBalance: number;
  lastRecoveryAmount: number;
  lastRecoveryDate: string;
  totalOutstanding: number;
  deliveryCharges: number;
  totalProducts: number;
  totalQuantity: number;
}

export function resolveInvoiceContext(
  sale: Sale,
  settings: ShopSettings | null,
  cfg?: InvoiceDesignConfig
): ResolvedInvoiceContext {
  const sellerShopName =
    (sale.seller_shop_name || sale.custom_company_name || settings?.shop_name || '').trim() ||
    'CLOTHING SHOP';
  const ownerName = (sale.seller_owner_name || settings?.owner_name || '').trim();
  const shopCode = (
    sale.seller_shop_code ||
    settings?.business_shop_code ||
    settings?.shop_code ||
    ''
  ).trim();
  const city = (sale.seller_city || settings?.city || '').trim();
  const area = (sale.seller_area || settings?.area || '').trim();
  const province = (sale.seller_province || settings?.province || '').trim();
  const country = (sale.seller_country || settings?.country_name || '').trim();
  const address = (sale.seller_address || sale.custom_company_address || settings?.shop_address || '').trim();
  const phone = (sale.seller_phone || sale.custom_company_phone || settings?.shop_phone || '').trim();
  const whatsapp = (sale.seller_whatsapp || settings?.owner_whatsapp || '').trim();
  const email = (sale.seller_email || settings?.owner_email || '').trim();
  const logoUrl = (sale.seller_logo_url || sale.custom_logo_url || settings?.logo_url || '').trim();
  const currency = (sale.currency || settings?.currency || 'PKR').trim() || 'PKR';
  const rawThankYou =
    (cfg?.thankYouMessage || cfg?.footerMessage || settings?.thank_you_message || settings?.invoice_footer || '').trim();
  const thankYouMessage = rawThankYou || 'THANK YOU FOR SHOPPING!';

  const previousBalance = Math.max(0, Number(sale.previous_balance ?? 0));
  const lastRecoveryAmount = Math.max(0, Number(sale.last_recovery_amount ?? 0));
  const lastRecoveryDate = (sale.last_recovery_date || '').trim();
  const totalOutstanding =
    sale.total_outstanding !== undefined
      ? Number(sale.total_outstanding)
      : Number((previousBalance + Number(sale.final_payable || 0)).toFixed(2));
  const deliveryCharges = Math.max(0, Number(sale.delivery_charges ?? 0));
  const totalProducts = sale.items.length;
  const totalQuantity = sale.items.reduce((sum, it) => sum + Math.max(0, Number(it.quantity || 0)), 0);

  return {
    shopName: sellerShopName,
    ownerName,
    shopCode,
    city,
    area,
    province,
    country,
    address,
    phone,
    whatsapp,
    email,
    logoUrl,
    currency,
    thankYouMessage,
    customerName: sale.customer_name || 'Walk-in Customer',
    customerShopName: (sale.customer_shop_name || '').trim(),
    customerShopCode: (sale.customer_shop_code || '').trim(),
    customerCity: (sale.customer_city || '').trim(),
    customerAddress: (sale.customer_address || '').trim(),
    customerPhone: (sale.customer_phone || '').trim(),
    customerWhatsapp: (sale.customer_whatsapp || '').trim(),
    previousBalance,
    lastRecoveryAmount,
    lastRecoveryDate,
    totalOutstanding,
    deliveryCharges,
    totalProducts,
    totalQuantity,
  };
}

export function buildWhatsAppInvoiceText(
  sale: Sale,
  settings: ShopSettings | null,
  copyType: InvoiceCopyType = 'ORIGINAL SALE'
): string {
  const cfg = getEffectiveInvoiceConfig(settings);
  const ctx = resolveInvoiceContext(sale, settings, cfg);
  const dateDisplay = formatDDMMYYYY(sale.tx_date);
  const dayName = sale.tx_day_name || getWeekdayName(sale.tx_date, 'en');
  const cur = ctx.currency;

  const sellerLocation = [ctx.area, ctx.city, ctx.province, ctx.country].filter(Boolean).join(', ');
  const lines: string[] = [
    `*${ctx.shopName}*${ctx.shopCode ? ` (${ctx.shopCode})` : ''}`,
    ...(ctx.ownerName ? [`Owner: ${ctx.ownerName}`] : []),
    ...(sellerLocation ? [`Location: ${sellerLocation}`] : []),
    ...(ctx.address ? [`Address: ${ctx.address}`] : []),
    ...(ctx.phone || ctx.whatsapp ? [`Contact: ${[ctx.phone, ctx.whatsapp].filter(Boolean).join(' / WA: ')}`] : []),
    `--------------------------------`,
    `*[${copyType}] ${sale.invoice_title || 'INVOICE'}:* ${sale.invoice_number}`,
    `*Date:* ${dateDisplay} (${dayName}) ${sale.tx_time} PKT`,
    `*Customer:* ${ctx.customerName}${ctx.customerShopName ? ` — ${ctx.customerShopName}` : ''}`,
    ...(ctx.customerShopCode ? [`*Customer Code:* ${ctx.customerShopCode}`] : []),
    ...(ctx.customerCity ? [`*Customer City:* ${ctx.customerCity}`] : []),
    ...(ctx.customerPhone ? [`*Mobile:* ${ctx.customerPhone}`] : []),
    `*Salesperson:* ${sale.employee_name || 'Staff'}`,
    `--------------------------------`,
    `*Items (${ctx.totalProducts} products / ${ctx.totalQuantity} qty):*`,
    ...sale.items.map((it) => {
      const codePart = it.product_code ? `[${it.product_code}] ` : '';
      const brandPart = it.brand_name ? ` • ${it.brand_name}` : '';
      const colorFull = formatProductColorSummary(it.color, it.secondary_colors, it.color_shade, it.color_pattern);
      const metaPart = [it.size, colorFull].filter(Boolean).join(' / ');
      const lineDisc = ((Number(it.product_discount) || 0) + (Number(it.customer_discount) || 0)) * (Number(it.quantity) || 0);
      const discText = lineDisc > 0 ? ` (Disc: -${lineDisc.toFixed(0)})` : '';
      return `• ${codePart}${it.product_name}${brandPart}${metaPart ? ` (${metaPart})` : ''} — ${Number(it.quantity) || 0} x ${(Number(it.regular_price) || 0).toFixed(0)}${discText} = ${(Number(it.line_total) || 0).toFixed(0)} ${cur}`;
    }),
    `--------------------------------`,
    `Subtotal: ${Number(sale.original_subtotal ?? sale.final_payable ?? 0).toFixed(0)} ${cur}`,
  ];

  if (Number(sale.total_discount ?? 0) > 0) {
    lines.push(`Total Discount: -${Number(sale.total_discount ?? 0).toFixed(0)} ${cur}`);
  }
  if (Number(sale.tax_amount ?? 0) > 0) {
    lines.push(`Tax (${Number(sale.tax_pct ?? 0)}%): ${Number(sale.tax_amount).toFixed(0)} ${cur}`);
  }
  if (ctx.deliveryCharges > 0) {
    lines.push(`Delivery Charges: ${ctx.deliveryCharges.toFixed(0)} ${cur}`);
  }
  lines.push(`*Grand Total: ${Number(sale.final_payable ?? 0).toFixed(0)} ${cur}*`);

  if (ctx.previousBalance > 0 || ctx.lastRecoveryAmount > 0) {
    lines.push(`Previous Balance: ${ctx.previousBalance.toFixed(0)} ${cur}`);
    if (ctx.lastRecoveryAmount > 0) {
      lines.push(
        `Last Recovery: ${ctx.lastRecoveryAmount.toFixed(0)} ${cur}${ctx.lastRecoveryDate ? ` (${ctx.lastRecoveryDate})` : ''}`
      );
    }
    lines.push(`Total Outstanding: ${ctx.totalOutstanding.toFixed(0)} ${cur}`);
  }

  lines.push(`Amount Received (${sale.payment_method}): ${sale.amount_received.toFixed(0)} ${cur}`);
  if (sale.remaining_balance > 0) {
    lines.push(`*Remaining Balance: ${sale.remaining_balance.toFixed(0)} ${cur}*`);
  }
  lines.push(`--------------------------------`);
  lines.push(ctx.thankYouMessage);
  return lines.join('\n');
}

export function buildWhatsAppInvoiceUrl(
  sale: Sale,
  settings: ShopSettings | null,
  copyType: InvoiceCopyType = 'ORIGINAL SALE'
): string {
  const msg = encodeURIComponent(buildWhatsAppInvoiceText(sale, settings, copyType));
  const rawPhone = (sale.customer_whatsapp || sale.customer_phone || '').replace(/[^0-9]/g, '');
  let waPhone = '';
  if (rawPhone) {
    waPhone = rawPhone.startsWith('0') ? `92${rawPhone.slice(1)}` : rawPhone;
  }
  return waPhone ? `https://wa.me/${waPhone}?text=${msg}` : `https://wa.me/?text=${msg}`;
}

export async function buildInvoicePdfDocument(
  sale: Sale,
  settings: ShopSettings | null,
  layoutOverride?: PaperSize,
  configOverride?: Partial<InvoiceDesignConfig>,
  copyLabel: InvoiceCopyType = sale.default_copy_type || 'ORIGINAL SALE'
): Promise<{ doc: jsPDF; filename: string }> {
  const cfg = getEffectiveInvoiceConfig(settings, configOverride);
  const normLayout = normalizePaperSize(layoutOverride || cfg.paperSize || settings?.default_invoice_layout || 'a4');
  const ctx = resolveInvoiceContext(sale, settings, cfg);
  const cur = ctx.currency;
  const invoiceTitle = sale.invoice_title || cfg.invoiceTitle || 'INVOICE';
  const termsText = sale.terms || cfg.termsText || '';
  const dateDisplay = formatDDMMYYYY(sale.tx_date);
  const dayName = sale.tx_day_name || getWeekdayName(sale.tx_date, 'en');
  const font = cfg.fontStyle || 'helvetica';
  const primaryRgb = hexToRgb(cfg.primaryColor, [15, 23, 42]);
  const accentRgb = hexToRgb(cfg.accentColor, [212, 175, 55]);
  const logoPng = cfg.showLogo ? await getOfficialLogoPngDataUrl(ctx.logoUrl) : null;

  if (normLayout === '58mm' || normLayout === '80mm') {
    const is58 = normLayout === '58mm';
    const widthMm = is58 ? 58 : 80;
    const margin = is58 ? 2.5 : 4;
    const centerX = widthMm / 2;
    const rightX = widthMm - margin;
    const contentW = widthMm - margin * 2;
    const estimatedHeight = Math.max(255, 208 + sale.items.length * 18);
    const doc = new jsPDF({ unit: 'mm', format: [widthMm, estimatedHeight] });
    let y = 6;

    if (logoPng) {
      const dim = is58 ? 12 : 15;
      doc.addImage(logoPng, 'PNG', centerX - dim / 2, y, dim, dim);
      y += dim + 3;
    }

    doc.setFont(font, 'bold');
    doc.setFontSize(is58 ? 9.5 : 11.5);
    doc.text(ctx.shopName, centerX, y, { align: 'center', maxWidth: contentW });
    y += is58 ? 4 : 4.5;

    doc.setFont(font, 'normal');
    doc.setFontSize(is58 ? 6.5 : 7.5);
    if (ctx.shopCode) {
      doc.text(`Shop Code: ${ctx.shopCode}`, centerX, y, { align: 'center', maxWidth: contentW });
      y += 3.3;
    }
    const cityLine = [ctx.area, ctx.city, ctx.province, ctx.country].filter(Boolean).join(', ');
    if (cityLine) {
      doc.text(cityLine, centerX, y, { align: 'center', maxWidth: contentW });
      y += 3.5;
    }
    if (ctx.ownerName) {
      doc.text(`Owner: ${ctx.ownerName}`, centerX, y, { align: 'center', maxWidth: contentW });
      y += 3.4;
    }
    if (ctx.address) {
      doc.text(ctx.address, centerX, y, { align: 'center', maxWidth: contentW });
      y += 3.6;
    }
    if (ctx.phone || ctx.whatsapp) {
      doc.text([ctx.phone ? `Tel: ${ctx.phone}` : '', ctx.whatsapp ? `WA: ${ctx.whatsapp}` : ''].filter(Boolean).join(' | '), centerX, y, {
        align: 'center',
        maxWidth: contentW,
      });
      y += 3.5;
    }
    if (ctx.email) {
      doc.text(ctx.email, centerX, y, { align: 'center', maxWidth: contentW });
      y += 3.3;
    }

    doc.setFont(font, 'bold');
    doc.setFontSize(is58 ? 7 : 7.8);
    doc.text(`[ ${copyLabel} ]`, centerX, y, { align: 'center' });
    y += 3.5;

    doc.line(margin, y, rightX, y);
    y += 3.5;

    doc.setFont(font, 'bold');
    doc.setFontSize(is58 ? 7.4 : 8.5);
    doc.text(`${invoiceTitle}: ${sale.invoice_number}`, margin, y);
    y += 3.6;
    doc.setFont(font, 'normal');
    doc.setFontSize(is58 ? 6.6 : 7.6);
    doc.text(`Date: ${dateDisplay} (${dayName}) ${sale.tx_time} PKT`, margin, y, { maxWidth: contentW });
    y += 3.6;
    doc.text(`Customer: ${ctx.customerName}`, margin, y, { maxWidth: contentW });
    y += 3.4;
    if (ctx.customerShopName || ctx.customerShopCode) {
      doc.text(
        [ctx.customerShopName, ctx.customerShopCode ? `(${ctx.customerShopCode})` : ''].filter(Boolean).join(' '),
        margin,
        y,
        { maxWidth: contentW }
      );
      y += 3.4;
    }
    if (ctx.customerCity || ctx.customerAddress) {
      doc.text(
        [ctx.customerCity ? `City: ${ctx.customerCity}` : '', ctx.customerAddress].filter(Boolean).join(' | '),
        margin,
        y,
        { maxWidth: contentW }
      );
      y += 3.4;
    }
    if (cfg.showCustomerPhone && (ctx.customerPhone || ctx.customerWhatsapp)) {
      doc.text(
        [ctx.customerPhone ? `Mob: ${ctx.customerPhone}` : '', ctx.customerWhatsapp ? `WA: ${ctx.customerWhatsapp}` : '']
          .filter(Boolean)
          .join(' '),
        margin,
        y,
        { maxWidth: contentW }
      );
      y += 3.4;
    }
    if (cfg.showEmployeeName) {
      doc.text(`Salesperson: ${sale.employee_name || 'Staff'}`, margin, y);
      y += 3.4;
    }

    doc.line(margin, y, rightX, y);
    y += 3.5;

    doc.setFont(font, 'bold');
    doc.setFontSize(is58 ? 6.2 : 7);
    doc.text('Product (Code / Size / Color)', margin, y);
    doc.text('Rate x Qty = Amt', rightX, y, { align: 'right' });
    y += 3.5;

    for (const item of sale.items) {
      doc.setFont(font, 'bold');
      doc.setFontSize(is58 ? 6.7 : 7.8);
      const itemColor = formatProductColorSummary(item.color, item.secondary_colors, item.color_shade, item.color_pattern);
      const meta = [
        item.product_code ? `#${item.product_code}` : '',
        cfg.showBrand && item.brand_name ? item.brand_name : '',
        cfg.showColorSize && (item.size || itemColor) ? `${item.size || '-'} / ${itemColor || '-'}` : '',
      ]
        .filter(Boolean)
        .join(' • ');
      doc.text(`${item.product_name}${meta ? ` (${meta})` : ''}`, margin, y, { maxWidth: contentW });
      y += is58 ? 3.5 : 4;
      doc.setFont(font, 'normal');
      const lineDisc = Number((((Number(item.product_discount) || 0) + (Number(item.customer_discount) || 0)) * (Number(item.quantity) || 0)).toFixed(0));
      const discPart = lineDisc > 0 ? ` -${lineDisc}` : '';
      doc.text(
        `${Number(item.quantity) || 0} x ${(Number(item.regular_price) || 0).toFixed(0)}${discPart} = ${(Number(item.line_total) || 0).toFixed(0)} ${cur}`,
        rightX,
        y,
        { align: 'right' }
      );
      y += 4;
    }

    doc.line(margin, y, rightX, y);
    y += 3.8;

    const origSubtotal = Number(sale.original_subtotal ?? sale.final_payable ?? 0);
    const totalDisc = Number(sale.total_discount ?? 0);
    const prodDisc = Number(sale.product_discount_total ?? 0);
    const custDisc = Number(sale.customer_discount_total ?? 0);
    const billDisc = Number(sale.extra_bill_discount_amount ?? 0);

    doc.setFontSize(is58 ? 6.6 : 7.6);
    const summaryRows: Array<[string, string]> = [
      ['Total Products / Qty:', `${ctx.totalProducts} / ${ctx.totalQuantity}`],
      ['Subtotal:', `${origSubtotal.toFixed(0)} ${cur}`],
    ];
    if (cfg.showDiscountBreakdown && totalDisc > 0) {
      if (prodDisc > 0) summaryRows.push(['Product Disc:', `-${prodDisc.toFixed(0)} ${cur}`]);
      if (custDisc > 0) summaryRows.push(['Customer Disc:', `-${custDisc.toFixed(0)} ${cur}`]);
      if (billDisc > 0) summaryRows.push(['Bill Disc:', `-${billDisc.toFixed(0)} ${cur}`]);
    } else if (totalDisc > 0) {
      summaryRows.push(['Discount:', `-${totalDisc.toFixed(0)} ${cur}`]);
    }
    if (cfg.showTax || Number(sale.tax_amount ?? 0) > 0) {
      summaryRows.push([`Tax (${Number(sale.tax_pct ?? 0)}%):`, `${Number(sale.tax_amount ?? 0).toFixed(0)} ${cur}`]);
    }
    if (ctx.deliveryCharges > 0) {
      summaryRows.push(['Delivery Charges:', `${ctx.deliveryCharges.toFixed(0)} ${cur}`]);
    }

    for (const [label, val] of summaryRows) {
      doc.text(label, margin, y);
      doc.text(val, rightX, y, { align: 'right' });
      y += 3.6;
    }

    doc.setFont(font, 'bold');
    doc.setFontSize(is58 ? 8 : 9.2);
    doc.text('GRAND TOTAL:', margin, y);
    doc.text(`${sale.final_payable.toFixed(0)} ${cur}`, rightX, y, { align: 'right' });
    y += 4;

    doc.setFont(font, 'normal');
    doc.setFontSize(is58 ? 6.6 : 7.6);
    if (ctx.previousBalance > 0 || ctx.lastRecoveryAmount > 0) {
      doc.text('Previous Balance:', margin, y);
      doc.text(`${ctx.previousBalance.toFixed(0)} ${cur}`, rightX, y, { align: 'right' });
      y += 3.5;
      if (ctx.lastRecoveryAmount > 0) {
        doc.text(`Last Recovery${ctx.lastRecoveryDate ? ` (${ctx.lastRecoveryDate})` : ''}:`, margin, y);
        doc.text(`${ctx.lastRecoveryAmount.toFixed(0)} ${cur}`, rightX, y, { align: 'right' });
        y += 3.5;
      }
      doc.text('Total Outstanding:', margin, y);
      doc.text(`${ctx.totalOutstanding.toFixed(0)} ${cur}`, rightX, y, { align: 'right' });
      y += 3.5;
    }
    doc.text(`Amount Received (${sale.payment_method}):`, margin, y);
    doc.text(`${sale.amount_received.toFixed(0)} ${cur}`, rightX, y, { align: 'right' });
    y += 3.6;
    doc.setFont(font, 'bold');
    doc.text('Remaining Balance:', margin, y);
    doc.text(`${sale.remaining_balance.toFixed(0)} ${cur}`, rightX, y, { align: 'right' });
    y += 5;

    doc.line(margin, y, rightX, y);
    y += 3.5;
    doc.setFont(font, 'normal');
    doc.setFontSize(is58 ? 6 : 6.8);
    if (cfg.showTerms && termsText) {
      doc.text(termsText, centerX, y, { align: 'center', maxWidth: contentW });
      y += 6.5;
    }
    doc.setFont(font, 'bold');
    doc.setFontSize(is58 ? 6.8 : 7.5);
    doc.text(ctx.thankYouMessage, centerX, y, { align: 'center', maxWidth: contentW });
    y += 4;
    doc.setFont(font, 'normal');
    doc.setFontSize(is58 ? 6 : 6.6);
    doc.text('Customer Sign: _________   Auth Sign: _________', centerX, y + 3, { align: 'center', maxWidth: contentW });
    y += 8;

    // Mandatory QR code above official Muzammil Collection branding
    const verifyId =
      sale.verification_id || deriveInvoiceVerificationId(settings?.shop_code || sale.seller_shop_code || 'MC', sale.id, sale.invoice_number);
    const verifyUrl = buildInvoiceVerificationUrl(verifyId, sale.invoice_number);
    try {
      const qrPng = renderQrCanvasDataUrl(verifyUrl, 180, { fg: '#000000', bg: '#FFFFFF' });
      if (qrPng) {
        const qrDim = is58 ? 20 : 24;
        doc.addImage(qrPng, 'PNG', centerX - qrDim / 2, y, qrDim, qrDim);
        y += qrDim + 3;
      } else {
        doc.setFontSize(5.8);
        doc.text('QR unavailable — verify using ref below:', centerX, y, { align: 'center', maxWidth: contentW });
        y += 3;
      }
    } catch {
      doc.setFontSize(5.8);
      doc.text('QR unavailable — verify using ref below:', centerX, y, { align: 'center', maxWidth: contentW });
      y += 3;
    }
    doc.setFont(font, 'normal');
    doc.setFontSize(is58 ? 5.6 : 6.4);
    doc.text(`Scan to Verify (${(sale.invoice_status || 'valid').toUpperCase()})`, centerX, y, { align: 'center' });
    y += 2.8;
    doc.text(verifyId, centerX, y, { align: 'center', maxWidth: contentW });
    y += 3.5;
    doc.setFont(font, 'bold');
    doc.setFontSize(is58 ? 6.5 : 7.2);
    doc.text('MUZAMMIL COLLECTION', centerX, y, { align: 'center' });

    return { doc, filename: `${sale.invoice_number}-${normLayout}.pdf` };
  }

  // A5, A4, A3, A2, A1, or A0 Professional Wholesale & Retail Clothing Invoice
  const isA5 = normLayout === 'a5';
  const isA3 = normLayout === 'a3';
  const isA2 = normLayout === 'a2';
  const isA1 = normLayout === 'a1';
  const isA0 = normLayout === 'a0';
  const doc = new jsPDF({ unit: 'mm', format: normLayout });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = isA5 ? 9 : isA0 ? 28 : isA1 ? 22 : isA2 ? 19 : isA3 ? 16 : 13;
  const headerH = isA5 ? 32 : isA0 ? 70 : isA1 ? 60 : isA2 ? 52 : isA3 ? 46 : 40;

  if (cfg.template === 'modern') {
    doc.setFillColor(248, 250, 252);
    doc.rect(0, 0, pageW, headerH, 'F');
    doc.setFillColor(...accentRgb);
    doc.rect(0, headerH - 1.5, pageW, 1.5, 'F');
  } else {
    doc.setFillColor(...primaryRgb);
    doc.rect(0, 0, pageW, headerH, 'F');
  }

  const textOffsetX = logoPng ? margin + (isA5 ? 16 : 23) : margin;
  if (logoPng) {
    const logoDim = isA5 ? 13 : 19;
    doc.addImage(logoPng, 'PNG', margin, isA5 ? 8 : 9, logoDim, logoDim);
  }

  const isLightHeader = cfg.template === 'modern';
  doc.setTextColor(...(isLightHeader ? primaryRgb : accentRgb));
  doc.setFont(font, 'bold');
  doc.setFontSize(isA5 ? 12.5 : 17);
  doc.text(ctx.shopName, textOffsetX, isA5 ? 11.5 : 15);

  if (isLightHeader) doc.setTextColor(71, 85, 105);
  else doc.setTextColor(255, 255, 255);
  doc.setFont(font, 'normal');
  doc.setFontSize(isA5 ? 7 : 8.5);
  const sellerLocation = [ctx.area, ctx.city, ctx.province, ctx.country].filter(Boolean).join(', ');
  const sellerSubLine1 = [ctx.ownerName ? `Owner: ${ctx.ownerName}` : '', ctx.shopCode ? `Code: ${ctx.shopCode}` : '']
    .filter(Boolean)
    .join('  |  ');
  const sellerSubLine2 = [sellerLocation, ctx.address].filter(Boolean).join(' — ');
  const sellerSubLine3 = [ctx.phone ? `Tel: ${ctx.phone}` : '', ctx.whatsapp ? `WA: ${ctx.whatsapp}` : '', ctx.email]
    .filter(Boolean)
    .join('  |  ');

  let headerTextY = isA5 ? 16.5 : 20.5;
  for (const line of [sellerSubLine1, sellerSubLine2, sellerSubLine3].filter(Boolean)) {
    doc.text(line, textOffsetX, headerTextY, { maxWidth: pageW - textOffsetX - margin - (isA5 ? 36 : 48) });
    headerTextY += isA5 ? 4 : 4.8;
  }

  if (isLightHeader) doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  else doc.setTextColor(255, 255, 255);
  doc.setFont(font, 'bold');
  doc.setFontSize(isA5 ? 10 : 12.5);
  doc.text(invoiceTitle, pageW - margin, isA5 ? 10.5 : 14, { align: 'right' });
  doc.setFontSize(isA5 ? 7 : 8.2);
  doc.text(`[ ${copyLabel} ]`, pageW - margin, isA5 ? 15 : 19.5, { align: 'right' });
  doc.setFont(font, 'normal');
  doc.setFontSize(isA5 ? 7.2 : 8.5);
  doc.text(sale.invoice_number, pageW - margin, isA5 ? 19.5 : 24.5, { align: 'right' });
  doc.text(`${dateDisplay} (${dayName})`, pageW - margin, isA5 ? 23.5 : 29, { align: 'right' });
  doc.text(`${sale.tx_time} PKT`, pageW - margin, isA5 ? 27.5 : 33.5, { align: 'right' });

  // Customer & Seller/Account Boxes
  const infoY = headerH + (isA5 ? 5.5 : 7.5);
  const colMid = pageW * 0.52;
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(isA5 ? 7.8 : 9);
  doc.setFont(font, 'bold');
  doc.text('CUSTOMER / RETAILER DETAILS', margin, infoY);
  doc.text('ACCOUNT BALANCE & RECOVERY', colMid, infoY);

  doc.setFont(font, 'normal');
  doc.setFontSize(isA5 ? 7.2 : 8.3);
  const custLines = [
    `Name: ${ctx.customerName}`,
    ctx.customerShopName ? `Shop: ${ctx.customerShopName}${ctx.customerShopCode ? ` (${ctx.customerShopCode})` : ''}` : ctx.customerShopCode ? `Code: ${ctx.customerShopCode}` : '',
    ctx.customerCity ? `City: ${ctx.customerCity}` : '',
    ctx.customerAddress ? `Address: ${ctx.customerAddress}` : '',
    cfg.showCustomerPhone && (ctx.customerPhone || ctx.customerWhatsapp)
      ? [ctx.customerPhone ? `Mob: ${ctx.customerPhone}` : '', ctx.customerWhatsapp ? `WA: ${ctx.customerWhatsapp}` : '']
          .filter(Boolean)
          .join(' | ')
      : '',
    cfg.showEmployeeName ? `Salesperson: ${sale.employee_name || 'Staff'}` : '',
  ].filter(Boolean);

  let cy = infoY + 4.5;
  for (const cl of custLines) {
    doc.text(cl, margin, cy, { maxWidth: colMid - margin - 4 });
    cy += isA5 ? 3.8 : 4.4;
  }

  const acctLines = [
    `Previous Balance: ${ctx.previousBalance.toFixed(0)} ${cur}`,
    `Current Invoice: ${sale.final_payable.toFixed(0)} ${cur}`,
    `Last Recovery: ${ctx.lastRecoveryAmount.toFixed(0)} ${cur}${ctx.lastRecoveryDate ? ` (${ctx.lastRecoveryDate})` : ''}`,
    `Total Outstanding: ${ctx.totalOutstanding.toFixed(0)} ${cur}`,
    `Amount Received (${sale.payment_method}): ${sale.amount_received.toFixed(0)} ${cur}`,
    `Remaining Balance: ${sale.remaining_balance.toFixed(0)} ${cur}`,
  ];
  let ay = infoY + 4.5;
  for (const al of acctLines) {
    doc.text(al, colMid, ay, { maxWidth: pageW - colMid - margin });
    ay += isA5 ? 3.8 : 4.4;
  }

  const tableStartY = Math.max(cy, ay) + 3;
  const headCols = ['Code', 'Product Name', 'Size', 'Color', 'Rate', 'Qty', 'Discount', 'Amount'];
  const tableRows = sale.items.map((it) => {
    const colorSummary = formatProductColorSummary(it.color, it.secondary_colors, it.color_shade, it.color_pattern);
    const metaExtras = [cfg.showBrand && it.brand_name ? it.brand_name : '', cfg.showQuality && it.quality ? it.quality : '']
      .filter(Boolean)
      .join(' · ');
    const lineDisc = (it.product_discount + it.customer_discount) * it.quantity;
    return [
      it.product_code || (it.is_custom ? 'CUSTOM' : '-'),
      `${it.product_name}${metaExtras ? ` (${metaExtras})` : ''}`,
      it.size || '-',
      colorSummary || '-',
      it.regular_price.toFixed(0),
      String(it.quantity),
      lineDisc > 0 ? lineDisc.toFixed(0) : '0',
      `${it.line_total.toFixed(0)} ${cur}`,
    ];
  });

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: margin, right: margin },
    head: [headCols],
    body: tableRows,
    headStyles: { fillColor: primaryRgb, textColor: accentRgb, fontSize: isA5 ? 6.8 : 8, font },
    bodyStyles: { fontSize: isA5 ? 6.8 : 8, textColor: [15, 23, 42], font },
    theme: cfg.template === 'royal' ? 'striped' : 'grid',
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableStartY + 30) + 5;

  const origSubtotalSheet = Number(sale.original_subtotal ?? sale.final_payable ?? 0);
  const totalDiscSheet = Number(sale.total_discount ?? 0);
  const prodDiscSheet = Number(sale.product_discount_total ?? 0);
  const custDiscSheet = Number(sale.customer_discount_total ?? 0);
  const billDiscSheet = Number(sale.extra_bill_discount_amount ?? 0);

  const totals: Array<[string, string]> = [
    ['Total Products / Total Qty', `${ctx.totalProducts} / ${ctx.totalQuantity}`],
    ['Subtotal', `${origSubtotalSheet.toFixed(2)} ${cur}`],
  ];
  if (cfg.showDiscountBreakdown && totalDiscSheet > 0) {
    if (prodDiscSheet > 0) totals.push(['Product Discounts', `-${prodDiscSheet.toFixed(2)} ${cur}`]);
    if (custDiscSheet > 0) totals.push(['Customer Discounts', `-${custDiscSheet.toFixed(2)} ${cur}`]);
    if (billDiscSheet > 0) totals.push(['Extra Bill Discount', `-${billDiscSheet.toFixed(2)} ${cur}`]);
  } else if (totalDiscSheet > 0) {
    totals.push(['Discount', `-${totalDiscSheet.toFixed(2)} ${cur}`]);
  }
  if (cfg.showTax || Number(sale.tax_amount ?? 0) > 0) {
    totals.push([`Tax (${Number(sale.tax_pct ?? 0)}%)`, `${Number(sale.tax_amount ?? 0).toFixed(2)} ${cur}`]);
  }
  if (ctx.deliveryCharges > 0 || cfg.showDeliveryCharges) {
    totals.push(['Delivery Charges', `${ctx.deliveryCharges.toFixed(2)} ${cur}`]);
  }
  totals.push(
    ['Grand Total', `${Number(sale.final_payable ?? 0).toFixed(2)} ${cur}`],
    [`Paid (${sale.payment_method})`, `${Number(sale.amount_received ?? 0).toFixed(2)} ${cur}`],
    ['Remaining Balance', `${Number(sale.remaining_balance ?? 0).toFixed(2)} ${cur}`]
  );

  autoTable(doc, {
    startY: finalY,
    margin: { left: isA5 ? pageW * 0.42 : 108, right: margin },
    body: totals,
    theme: 'plain',
    styles: { fontSize: isA5 ? 7.4 : 8.8, cellPadding: 1.3, font },
    columnStyles: {
      0: { fontStyle: 'bold', halign: 'left' },
      1: { halign: 'right' },
    },
  });

  const afterTotalsY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? finalY + 34) + 4;
  if (cfg.showTerms && termsText && afterTotalsY < pageH - 36) {
    doc.setFontSize(isA5 ? 6.6 : 7.6);
    doc.setFont(font, 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text('Terms & Conditions:', margin, afterTotalsY);
    doc.setFont(font, 'normal');
    doc.text(termsText, margin, afterTotalsY + 3.6, { maxWidth: pageW - margin * 2 });
  }

  const footerY = pageH - (isA5 ? 8 : isA0 ? 18 : isA1 ? 16 : 11);
  const qrDim = isA5 ? 16 : isA0 ? 58 : isA1 ? 46 : isA2 ? 36 : isA3 ? 28 : 21;
  const qrBlockY = footerY - 6 - qrDim;
  const sigY = qrBlockY - (isA5 ? 8 : isA0 ? 16 : 11);

  // Signature lines positioned cleanly above the QR block
  if (cfg.showSignatures !== false) {
    const sigWidth = isA5 ? 34 : isA0 ? 96 : isA1 ? 76 : isA2 ? 64 : 52;
    doc.setDrawColor(148, 163, 184);
    doc.line(margin, sigY, margin + sigWidth, sigY);
    doc.line(pageW - margin - sigWidth, sigY, pageW - margin, sigY);
    doc.setFont(font, 'normal');
    doc.setFontSize(isA5 ? 6.6 : isA0 ? 13 : isA1 ? 11 : isA2 ? 9.5 : 8);
    doc.setTextColor(71, 85, 105);
    doc.text('Customer Signature', margin, sigY + (isA0 ? 6 : 4));
    doc.text('Authorized Signature', pageW - margin - sigWidth, sigY + (isA0 ? 6 : 4));
  }

  // Mandatory Verification QR Code positioned clearly near bottom ABOVE Muzammil Collection branding
  const verifyId =
    sale.verification_id || deriveInvoiceVerificationId(settings?.shop_code || sale.seller_shop_code || 'MC', sale.id, sale.invoice_number);
  const verifyUrl = buildInvoiceVerificationUrl(verifyId, sale.invoice_number);
  const qrPx = isA0 || isA1 || isA2 ? 420 : 240;
  try {
    const qrPng = renderQrCanvasDataUrl(verifyUrl, qrPx, { fg: '#000000', bg: '#FFFFFF' });
    if (qrPng) {
      doc.addImage(qrPng, 'PNG', margin, qrBlockY, qrDim, qrDim);
      const labelX = margin + qrDim + (isA0 ? 7 : 3.5);
      const titleSize = isA5 ? 6.5 : isA0 ? 15 : isA1 ? 12 : isA2 ? 10 : isA3 ? 8.5 : 7.5;
      const bodySize = isA5 ? 5.8 : isA0 ? 12 : isA1 ? 9.8 : isA2 ? 8.4 : isA3 ? 7.4 : 6.8;
      doc.setFont(font, 'bold');
      doc.setFontSize(titleSize);
      doc.setTextColor(15, 23, 42);
      doc.text('SCAN TO VERIFY INVOICE', labelX, qrBlockY + qrDim * 0.28);
      doc.setFont(font, 'normal');
      doc.setFontSize(bodySize);
      doc.setTextColor(71, 85, 105);
      doc.text(`Status: ${(sale.invoice_status || 'valid').toUpperCase()}`, labelX, qrBlockY + qrDim * 0.52);
      doc.text(`Ref: ${verifyId}`, labelX, qrBlockY + qrDim * 0.74);
    } else {
      doc.setFont(font, 'normal');
      doc.setFontSize(6.5);
      doc.text(`QR unavailable — Verify Ref: ${verifyId}`, margin, qrBlockY + qrDim / 2);
    }
  } catch {
    doc.setFont(font, 'normal');
    doc.setFontSize(6.5);
    doc.text(`QR unavailable — Verify Ref: ${verifyId}`, margin, qrBlockY + qrDim / 2);
  }

  doc.setDrawColor(210, 214, 220);
  doc.line(margin, footerY - (isA0 ? 7 : 4.5), pageW - margin, footerY - (isA0 ? 7 : 4.5));
  doc.setFont(font, 'bold');
  doc.setFontSize(isA5 ? 7.4 : isA0 ? 16 : isA1 ? 13 : isA2 ? 11 : 8.8);
  doc.setTextColor(15, 23, 42);
  doc.text(`${ctx.thankYouMessage} · MUZAMMIL COLLECTION`, pageW / 2, footerY, {
    align: 'center',
    maxWidth: pageW - margin * 2,
  });

  return { doc, filename: `${sale.invoice_number}-${normLayout.toUpperCase()}.pdf` };
}

export async function downloadInvoicePDF(
  sale: Sale,
  settings: ShopSettings | null,
  layoutOverride?: PaperSize,
  configOverride?: Partial<InvoiceDesignConfig>,
  copyLabel?: InvoiceCopyType
): Promise<void> {
  const { doc, filename } = await buildInvoicePdfDocument(sale, settings, layoutOverride, configOverride, copyLabel);
  doc.save(filename);
}

export async function shareInvoicePDF(
  sale: Sale,
  settings: ShopSettings | null,
  layoutOverride?: PaperSize,
  configOverride?: Partial<InvoiceDesignConfig>,
  copyLabel?: InvoiceCopyType
): Promise<'shared' | 'downloaded'> {
  const { doc, filename } = await buildInvoicePdfDocument(sale, settings, layoutOverride, configOverride, copyLabel);
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav && typeof nav.share === 'function') {
    try {
      const canShareFiles = typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : true;
      if (canShareFiles) {
        await nav.share({
          title: `${sale.invoice_number} Invoice`,
          text: buildWhatsAppInvoiceText(sale, settings, copyLabel),
          files: [file],
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }
  doc.save(filename);
  return 'downloaded';
}

export async function downloadUdhaarReceiptPDF(
  payment: Payment,
  settings: ShopSettings | null,
  layout: 'a4' | 'thermal' = 'thermal'
): Promise<void> {
  const shopName = settings?.shop_name || 'CLOTHING SHOP';
  const ownerName = settings?.owner_name || '';
  const phone = settings?.shop_phone || '';
  const address = settings?.shop_address || '';
  const currency = settings?.currency || 'PKR';
  const thankYou = settings?.thank_you_message || settings?.invoice_footer || 'THANK YOU FOR SHOPPING!';
  const dateDisplay = formatDDMMYYYY(payment.tx_date);
  const dayName = payment.tx_day_name || getWeekdayName(payment.tx_date, 'en');
  const logoPng = await getOfficialLogoPngDataUrl(settings?.logo_url);

  if (layout === 'thermal') {
    const doc = new jsPDF({ unit: 'mm', format: [80, 165] });
    let y = 7;
    if (logoPng) {
      doc.addImage(logoPng, 'PNG', 32, y, 16, 16);
      y += 19;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(shopName, 40, y, { align: 'center', maxWidth: 72 });
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    if (ownerName) {
      doc.text(`Shop Owner: ${ownerName}`, 40, y, { align: 'center' });
      y += 3.8;
    }
    if (phone || address) {
      doc.text([address, phone ? `Tel: ${phone}` : ''].filter(Boolean).join(' • '), 40, y, {
        align: 'center',
        maxWidth: 72,
      });
      y += 4;
    }
    doc.line(4, y, 76, y);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('CREDIT / RECOVERY RECEIPT', 40, y, { align: 'center' });
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Receipt #: ${payment.receipt_number}`, 4, y);
    y += 4;
    doc.text(`Date: ${dateDisplay} (${dayName}) ${payment.tx_time}`, 4, y);
    y += 4;
    doc.text(`Customer: ${payment.customer_name}`, 4, y);
    y += 4;
    doc.text(`Recorded By: ${payment.employee_name || 'Staff'}`, 4, y);
    y += 4;

    doc.line(4, y, 76, y);
    y += 5;

    doc.text('Previous Balance:', 4, y);
    doc.text(`${Number(payment.previous_balance).toFixed(0)} ${currency}`, 76, y, { align: 'right' });
    y += 4.5;
    doc.setFont('helvetica', 'bold');
    doc.text(`Paid (${payment.payment_method}):`, 4, y);
    doc.text(`${Number(payment.amount).toFixed(0)} ${currency}`, 76, y, { align: 'right' });
    y += 4.5;
    doc.text('Remaining Balance:', 4, y);
    doc.text(`${Number(payment.new_balance).toFixed(0)} ${currency}`, 76, y, { align: 'right' });
    y += 6;

    if (payment.notes) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text(`Note: ${payment.notes}`, 4, y, { maxWidth: 72 });
      y += 5;
    }

    doc.line(4, y, 76, y);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(thankYou, 40, y, { align: 'center', maxWidth: 72 });

    doc.save(`${payment.receipt_number}-credit-receipt.pdf`);
    return;
  }

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 38, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 36.5, pageW, 1.5, 'F');

  const textX = logoPng ? margin + 24 : margin;
  if (logoPng) {
    doc.addImage(logoPng, 'PNG', margin, 9, 20, 20);
  }
  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(shopName, textX, 16);
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (ownerName) doc.text(`Shop Owner: ${ownerName}`, textX, 22);
  if (address || phone) {
    doc.text([address, phone ? `Tel: ${phone}` : ''].filter(Boolean).join('  |  '), textX, ownerName ? 27.5 : 22);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('CREDIT PAYMENT RECEIPT', pageW - margin, 15, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(payment.receipt_number, pageW - margin, 21, { align: 'right' });
  doc.text(`${dateDisplay} (${dayName}) ${payment.tx_time}`, pageW - margin, 26.5, { align: 'right' });

  autoTable(doc, {
    startY: 50,
    margin: { left: margin, right: margin },
    body: [
      ['Customer Name', payment.customer_name],
      ['Receipt Number', payment.receipt_number],
      ['Payment Method', payment.payment_method],
      ['Received By', payment.employee_name || 'Staff'],
      ['Previous Balance', `${Number(payment.previous_balance).toFixed(2)} ${currency}`],
      ['Paid Amount', `${Number(payment.amount).toFixed(2)} ${currency}`],
      ['Remaining Balance', `${Number(payment.new_balance).toFixed(2)} ${currency}`],
      ...(payment.notes ? [['Notes', payment.notes]] : []),
    ],
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 3 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 65 } },
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(thankYou, pageW / 2, pageH - 14, { align: 'center', maxWidth: pageW - margin * 2 });

  doc.save(`${payment.receipt_number}-credit-A4.pdf`);
}

export function downloadTablePDF(
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number)[][],
  filename: string
): void {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 28, 'F');
  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(title, 14, 13);
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(subtitle, 14, 21);

  autoTable(doc, {
    startY: 34,
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c))),
    headStyles: { fillColor: [15, 23, 42], textColor: [212, 175, 55], fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [15, 23, 42] },
    theme: 'striped',
  });

  doc.save(`${filename}.pdf`);
}

export function exportToExcel(
  sheets: Array<{ name: string; data: Record<string, unknown>[] }>,
  filename: string
): void {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const safeName = s.name.slice(0, 31).replace(/[\\/?*[\]]/g, '_');
    const ws = XLSX.utils.json_to_sheet(s.data.length > 0 ? s.data : [{ Notice: 'No Records Found' }]);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  XLSX.writeFile(wb, `${filename}.xlsx`);
}

export function downloadPurchaseReceiptPDF(
  purchase: Purchase,
  settings: ShopSettings | null,
  paperSize: '58mm' | '80mm' | 'a4' = '80mm'
): void {
  const shopName = purchase.shop_name || settings?.shop_name || 'CLOTHING SHOP';
  const shopAddress = settings?.shop_address || '';
  const shopPhone = settings?.shop_phone || '';
  const currency = settings?.currency || 'PKR';
  const dateDisplay = formatDDMMYYYY(purchase.purchase_date);
  const dayName = purchase.tx_day_name || getWeekdayName(purchase.purchase_date, 'en');

  const subtotal = Number(purchase.total_amount ?? 0);
  const discount = Number(purchase.discount_amount ?? 0);
  const extraExp = Number(purchase.additional_expenses ?? 0);
  const grandTotal = Number(purchase.final_amount ?? Math.max(0, subtotal - discount + extraExp));
  const paidAmt = Number(purchase.paid_amount ?? grandTotal);
  const remBal = Number(purchase.remaining_balance ?? Math.max(0, grandTotal - paidAmt));
  const receivedBy = purchase.received_by || purchase.employee_name || '-';
  const authorizedBy = purchase.authorized_by || purchase.employee_name || '-';

  if (paperSize === '58mm' || paperSize === '80mm') {
    const widthMm = paperSize === '58mm' ? 58 : 80;
    const margin = paperSize === '58mm' ? 3 : 4;
    const rightX = widthMm - margin;
    const centerX = widthMm / 2;
    const estimatedHeight = Math.max(175, 130 + purchase.items.length * 16);
    const doc = new jsPDF({ unit: 'mm', format: [widthMm, estimatedHeight] });
    let y = 7;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(paperSize === '58mm' ? 9 : 10.5);
    doc.text(shopName, centerX, y, { align: 'center', maxWidth: widthMm - margin * 2 });
    y += 4.2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(paperSize === '58mm' ? 6.5 : 7.5);
    if (shopAddress) {
      doc.text(shopAddress, centerX, y, { align: 'center', maxWidth: widthMm - margin * 2 });
      y += 3.5;
    }
    if (shopPhone) {
      doc.text(`Tel: ${shopPhone}`, centerX, y, { align: 'center' });
      y += 3.5;
    }
    doc.text('PURCHASE RECEIPT (CONFIDENTIAL)', centerX, y, { align: 'center' });
    y += 3.2;

    doc.line(margin, y, rightX, y);
    y += 3.8;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(paperSize === '58mm' ? 7 : 8);
    doc.text(`Receipt #: ${purchase.purchase_number}`, margin, y);
    y += 3.6;
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${dateDisplay} (${dayName}) ${purchase.tx_time} PKT`, margin, y, {
      maxWidth: widthMm - margin * 2,
    });
    y += 4;
    doc.text(`Supplier: ${purchase.supplier_name}`, margin, y, { maxWidth: widthMm - margin * 2 });
    y += 3.6;
    if (purchase.supplier_phone) {
      doc.text(`Supplier Tel: ${purchase.supplier_phone}`, margin, y);
      y += 3.6;
    }
    doc.line(margin, y, rightX, y);
    y += 3.8;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(paperSize === '58mm' ? 6.2 : 7);
    doc.text('No. Item (Code)', margin, y);
    doc.text('Qty x Price = Total', rightX, y, { align: 'right' });
    y += 3.5;

    purchase.items.forEach((it, idx) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(paperSize === '58mm' ? 6.5 : 7.5);
      doc.text(`${idx + 1}. ${it.product_name}${it.product_code ? ` [${it.product_code}]` : ''}`, margin, y, {
        maxWidth: widthMm - margin * 2,
      });
      y += 3.6;
      doc.setFont('helvetica', 'normal');
      doc.text(
        `${it.quantity} x ${Number(it.purchase_price).toFixed(0)} = ${Number(it.line_total).toFixed(0)} ${currency}`,
        rightX,
        y,
        { align: 'right' }
      );
      y += 4;
    });

    doc.line(margin, y, rightX, y);
    y += 4;

    const totals: Array<[string, string]> = [
      ['Subtotal:', `${subtotal.toFixed(0)} ${currency}`],
      ['Discount:', `-${discount.toFixed(0)} ${currency}`],
      ['Additional Expenses:', `${extraExp.toFixed(0)} ${currency}`],
    ];
    doc.setFontSize(paperSize === '58mm' ? 6.8 : 7.8);
    for (const [lbl, val] of totals) {
      doc.text(lbl, margin, y);
      doc.text(val, rightX, y, { align: 'right' });
      y += 3.6;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(paperSize === '58mm' ? 8 : 9);
    doc.text('GRAND TOTAL:', margin, y);
    doc.text(`${grandTotal.toFixed(0)} ${currency}`, rightX, y, { align: 'right' });
    y += 4;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(paperSize === '58mm' ? 6.8 : 7.8);
    doc.text(`Paid (${purchase.payment_method || 'Easypaisa'}):`, margin, y);
    doc.text(`${paidAmt.toFixed(0)} ${currency}`, rightX, y, { align: 'right' });
    y += 3.6;
    doc.text('Remaining Balance:', margin, y);
    doc.text(`${remBal.toFixed(0)} ${currency}`, rightX, y, { align: 'right' });
    y += 5;

    doc.text(`Received by: ${receivedBy}`, margin, y);
    y += 3.6;
    doc.text(`Authorized by: ${authorizedBy}`, margin, y);
    y += 6;
    doc.line(margin, y, margin + 24, y);
    doc.text('Signature', margin, y + 3);
    y += 7;

    doc.setFontSize(paperSize === '58mm' ? 6.2 : 7);
    doc.text(`Thank you for supplying ${shopName}.`, centerX, y, {
      align: 'center',
      maxWidth: widthMm - margin * 2,
    });

    doc.save(`${purchase.purchase_number}-${paperSize}.pdf`);
    return;
  }

  // A4 Purchase Receipt
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;

  doc.setFillColor(16, 24, 45);
  doc.rect(0, 0, pageW, 36, 'F');
  doc.setFillColor(214, 175, 55);
  doc.rect(0, 34.5, pageW, 1.5, 'F');

  doc.setTextColor(214, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(shopName, margin, 16);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  if (shopAddress || shopPhone) {
    doc.text(`${shopAddress}${shopAddress && shopPhone ? '  |  ' : ''}${shopPhone ? `Tel: ${shopPhone}` : ''}`, margin, 25);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('PURCHASE RECEIPT', pageW - margin, 14, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(purchase.purchase_number, pageW - margin, 20, { align: 'right' });
  doc.text(`${dateDisplay} (${dayName})`, pageW - margin, 25.5, { align: 'right' });
  doc.text(`${purchase.tx_time} PKT`, pageW - margin, 30.5, { align: 'right' });

  const infoY = 46;
  doc.setTextColor(16, 24, 45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Supplier Details:', margin, infoY);
  doc.setFont('helvetica', 'normal');
  doc.text(`Supplier: ${purchase.supplier_name}`, margin, infoY + 5.5);
  doc.text(`Contact: ${purchase.supplier_phone || '-'}`, margin, infoY + 10.5);

  const rightCol = 122;
  doc.setFont('helvetica', 'bold');
  doc.text('Receipt & Payment Info:', rightCol, infoY);
  doc.setFont('helvetica', 'normal');
  doc.text(`Method: ${purchase.payment_method || 'Easypaisa'} (${(purchase.payment_status || 'paid').toUpperCase()})`, rightCol, infoY + 5.5);
  doc.text(`Received By: ${receivedBy}`, rightCol, infoY + 10.5);
  doc.text(`Authorized By: ${authorizedBy}`, rightCol, infoY + 15.5);

  autoTable(doc, {
    startY: infoY + 22,
    margin: { left: margin, right: margin },
    head: [['No.', 'Product Name', 'Code', 'Quantity', 'Purchase Price', 'Total']],
    body: purchase.items.map((it, idx) => {
      const colorTxt = formatProductColorSummary(it.color, it.secondary_colors, it.color_shade, it.color_pattern);
      return [
        String(idx + 1),
        `${it.product_name}${colorTxt || it.size ? ` (${[colorTxt, it.size].filter(Boolean).join(' / ')})` : ''}`,
        it.product_code || '-',
        String(it.quantity),
        `${Number(it.purchase_price).toFixed(2)} ${currency}`,
        `${Number(it.line_total).toFixed(2)} ${currency}`,
      ];
    }),
    headStyles: { fillColor: [16, 24, 45], textColor: [214, 175, 55], fontSize: 8.8 },
    bodyStyles: { fontSize: 8.5, textColor: [16, 24, 45] },
    theme: 'grid',
  });

  const afterTableY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120) + 8;

  autoTable(doc, {
    startY: afterTableY,
    margin: { left: 112, right: margin },
    body: [
      ['Subtotal', `${subtotal.toFixed(2)} ${currency}`],
      ['Discount', `-${discount.toFixed(2)} ${currency}`],
      ['Additional Expenses', `${extraExp.toFixed(2)} ${currency}`],
      ['Grand Total', `${grandTotal.toFixed(2)} ${currency}`],
      ['Paid Amount', `${paidAmt.toFixed(2)} ${currency}`],
      ['Remaining Balance', `${remBal.toFixed(2)} ${currency}`],
    ],
    theme: 'plain',
    styles: { fontSize: 9.2, cellPadding: 1.6 },
    columnStyles: {
      0: { fontStyle: 'bold', halign: 'left' },
      1: { halign: 'right' },
    },
  });

  const sigY = pageH - 34;
  doc.setDrawColor(180, 188, 200);
  doc.line(margin, sigY, margin + 52, sigY);
  doc.line(pageW - margin - 52, sigY, pageW - margin, sigY);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Received By: ${receivedBy}`, margin, sigY + 5);
  doc.text(`Authorized By: ${authorizedBy}`, pageW - margin - 52, sigY + 5);

  doc.setFontSize(8.5);
  doc.text(`Thank you for supplying ${shopName}.`, pageW / 2, pageH - 12, { align: 'center' });

  doc.save(`${purchase.purchase_number}-A4.pdf`);
}

export interface CatalogExportRow {
  level: string;
  mainCategory: string;
  subcategory: string;
  subSubcategory: string;
  name: string;
  urduName: string;
  unit: string;
  season: string;
  status: string;
}

export function exportCatalogHierarchyExcel(rows: CatalogExportRow[], shopName?: string) {
  const worksheet = XLSX.utils.json_to_sheet(
    rows.map((r, idx) => ({
      'No.': idx + 1,
      Level: r.level,
      'Main Category': r.mainCategory,
      Subcategory: r.subcategory,
      'Sub-subcategory': r.subSubcategory,
      Name: r.name,
      'Urdu Name': r.urduName,
      'Default Unit': r.unit,
      Season: r.season,
      Status: r.status,
    }))
  );
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Master Catalog');
  const safePrefix = (shopName || 'MuzammilCollection').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(workbook, `${safePrefix}-Catalog-Hierarchy.xlsx`);
}

export function exportCatalogHierarchyPDF(rows: CatalogExportRow[], shopName?: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 12;

  doc.setFillColor(16, 24, 45);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setFillColor(214, 175, 55);
  doc.rect(0, 22.8, pageW, 1.2, 'F');

  doc.setTextColor(214, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('MUZAMMIL COLLECTION — MASTER CATALOG & CATEGORIES', margin, 11);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${shopName || 'MUZAMMIL COLLECTION'} · Total Entries: ${rows.length}`, margin, 18);

  autoTable(doc, {
    startY: 28,
    margin: { left: margin, right: margin },
    head: [['#', 'Level', 'Main Category', 'Subcategory', 'Sub-Subcategory', 'Name', 'Unit', 'Season', 'Status']],
    body: rows.slice(0, 1200).map((r, i) => [
      String(i + 1),
      r.level,
      r.mainCategory,
      r.subcategory || '-',
      r.subSubcategory || '-',
      r.name,
      r.unit,
      r.season,
      r.status,
    ]),
    headStyles: { fillColor: [16, 24, 45], textColor: [214, 175, 55], fontSize: 8 },
    bodyStyles: { fontSize: 7.5, textColor: [16, 24, 45] },
    theme: 'grid',
  });

  const safePrefix = (shopName || 'MuzammilCollection').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${safePrefix}-Catalog-Hierarchy.pdf`);
}

