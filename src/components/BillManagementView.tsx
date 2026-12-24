import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Plus,
  Search,
  Edit2,
  Trash2,
  Printer,
  Download,
  MessageCircle,
  Palette,
  Eye,
  Upload,
  X,
  Copy,
  Check,
  Sparkles,
  ShieldAlert,
} from 'lucide-react';
import {
  createBillAtomicInShop,
  deleteBillInShop,
  recordInvoiceReprintInShop,
  subscribeShopBrands,
  subscribeShopCustomers,
  subscribeShopProducts,
  subscribeShopSales,
  updateBillInShop,
  upsertCustomerInShop,
} from '../lib/firebaseStoreOps';
import {
  mapShopDocToSettings,
  updateShopSettingsDoc,
} from '../lib/firebaseAuthShop';
import { APP_TITLE } from '../lib/firebase';
import {
  MediaCompressionError,
  compressImageAdaptive,
  revokeCompressionPreview,
  type CompressedMediaResult,
  type CompressionProgressEvent,
} from '../lib/mediaCompression';
import { uploadMediaWithProgress } from '../lib/mediaUpload';
import { MediaCompressionPreviewModal } from './MediaCompressionPreviewModal';
import { isDateInRange, resolveKarachiDateRange } from '../lib/timePkt';
import { t } from '../i18n';
import {
  formatDDMMYYYY,
  formatDateWithDay,
  getKarachiCurrentYear,
  getKarachiTodayISO,
  getWeekdayName,
} from '../lib/dateUtils';
import { formatProductColorSummary } from '../lib/colorMaster';
import {
  DEFAULT_INVOICE_DESIGN_CLIENT,
  downloadInvoicePDF,
  getEffectiveInvoiceConfig,
  resolveInvoiceContext,
} from '../lib/exportUtils';
import {
  formatMoneyWithCurrency,
  normalizePaperSize,
  PAPER_SIZE_OPTIONS,
  type NormalizedPaperSize,
} from '../lib/printSystem';
import { InvoicePrintToolbar } from './InvoicePrintToolbar';
import { renderQrSvg } from '../lib/qrCode';
import { buildInvoiceVerificationUrl, deriveInvoiceVerificationId } from '../lib/invoiceVerification';
import { DateFilterBar, DatePickerWithDay } from './DateControls';
import type {
  Brand,
  Customer,
  DatePreset,
  InvoiceCopyType,
  InvoiceDesignConfig,
  Language,
  PaperSize,
  Product,
  Sale,
  ShopDocument,
  ShopSettings,
  User,
} from '../types';

interface DraftLine {
  key: string;
  is_custom: boolean;
  product_id: string;
  product_name: string;
  brand_name: string;
  quality: string;
  color: string;
  size: string;
  quantity: number;
  unit_price: number;
  item_discount_type: 'none' | 'percentage' | 'fixed';
  item_discount_value: number;
}

const TEMPLATES: Array<{ id: InvoiceDesignConfig['template']; label: string; desc: string }> = [
  { id: 'classic', label: 'Classic Tailored', desc: 'Deep navy banner with gold typography' },
  { id: 'modern', label: 'Modern Minimal', desc: 'Clean alabaster header with accent rule' },
  { id: 'royal', label: 'Executive Royal', desc: 'Structured striped table & gold accents' },
  { id: 'compact', label: 'Compact Thermal', desc: 'Dense counter receipt layout' },
];

export const InvoiceVisualCard: React.FC<{
  sale: Sale;
  settings: ShopSettings | null;
  config: InvoiceDesignConfig;
  lang: Language;
  paperSize?: PaperSize;
  copyType?: InvoiceCopyType;
}> = ({ sale, settings, config, lang, paperSize, copyType }) => {
  const effectivePaper = normalizePaperSize(paperSize || config.paperSize || settings?.default_invoice_layout || 'a4');
  const activeCopy: InvoiceCopyType = copyType || sale.default_copy_type || 'ORIGINAL SALE';
  const ctx = resolveInvoiceContext(sale, settings, config);
  const cur = ctx.currency;
  const isThermal = effectivePaper === '58mm' || effectivePaper === '80mm';
  const title = sale.invoice_title || config.invoiceTitle || 'INVOICE';
  const terms = sale.terms || config.termsText || '';
  const fontClass =
    config.fontStyle === 'times'
      ? 'font-serif'
      : config.fontStyle === 'courier'
        ? 'font-mono'
        : 'font-sans';
  const widthClass =
    effectivePaper === '58mm'
      ? 'max-w-[240px] mx-auto text-[10px]'
      : effectivePaper === '80mm'
        ? 'max-w-[330px] mx-auto text-[11px]'
        : effectivePaper === 'a5'
          ? 'max-w-[560px] mx-auto text-xs'
          : effectivePaper === 'a3'
            ? 'w-full max-w-[1120px] mx-auto text-sm'
            : effectivePaper === 'a2'
              ? 'w-full max-w-[1280px] mx-auto text-sm'
              : effectivePaper === 'a1' || effectivePaper === 'a0'
                ? 'w-full max-w-[1440px] mx-auto text-base'
                : 'w-full text-xs sm:text-sm';

  const verifyId =
    sale.verification_id ||
    deriveInvoiceVerificationId(settings?.shop_code || sale.seller_shop_code || 'MC', sale.id, sale.invoice_number);
  const verifyUrl = buildInvoiceVerificationUrl(verifyId, sale.invoice_number);
  let qrSvgMarkup = '';
  let qrFailed = false;
  try {
    qrSvgMarkup = renderQrSvg(verifyUrl, { fg: '#000000', bg: '#FFFFFF' });
  } catch {
    qrFailed = true;
  }

  const dateStr = formatDDMMYYYY(sale.tx_date);
  const dayStr = getWeekdayName(sale.tx_date, lang) || sale.tx_day_name || '';
  const sellerLocation = [ctx.area, ctx.city, ctx.province, ctx.country].filter(Boolean).join(', ');
  const showBalance = config.showBalanceSummary !== false;
  const showSignatures = config.showSignatures !== false;
  const showCityCodes = config.showCityAndCodes !== false;

  return (
    <div
      className={`bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden print:shadow-none print:border-0 ${widthClass} ${fontClass}`}
    >
      {/* Header: Dynamic Seller Shop Profile ONLY */}
      <div
        className={`${isThermal ? 'p-3' : 'p-4 sm:p-5'} flex ${isThermal ? 'flex-col items-center text-center' : 'flex-col sm:flex-row sm:items-start sm:justify-between'} gap-3`}
        style={
          config.template === 'modern'
            ? { backgroundColor: '#f8fafc', borderBottom: `3px solid ${config.accentColor}`, color: config.primaryColor }
            : { backgroundColor: config.primaryColor, color: '#ffffff' }
        }
      >
        <div className={`flex ${isThermal ? 'flex-col items-center' : 'items-start'} gap-3`}>
          {config.showLogo && ctx.logoUrl && (
            <img
              src={ctx.logoUrl}
              alt={ctx.shopName}
              className={`${isThermal ? 'w-11 h-11' : 'w-14 h-14'} rounded-lg object-contain border border-[#D4AF37]/50 bg-[#090B10] shrink-0`}
            />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2 justify-center sm:justify-start">
              <h3
                className={`font-bold tracking-wide ${isThermal ? 'text-sm' : 'text-base sm:text-lg'}`}
                style={{ color: config.template === 'modern' ? config.primaryColor : config.accentColor }}
              >
                {ctx.shopName}
              </h3>
              {showCityCodes && ctx.shopCode && (
                <span className="px-1.5 py-0.5 rounded bg-black/20 font-mono text-[10px] font-bold">
                  {ctx.shopCode}
                </span>
              )}
            </div>
            {ctx.ownerName && (
              <p className="text-[11px] font-semibold opacity-95">
                Owner: {ctx.ownerName}
              </p>
            )}
            {showCityCodes && sellerLocation && (
              <p className="text-[10.5px] opacity-90">{sellerLocation}</p>
            )}
            {ctx.address && (
              <p className="text-[10.5px] opacity-85">{ctx.address}</p>
            )}
            {(ctx.phone || ctx.whatsapp || ctx.email) && (
              <p className="text-[10px] opacity-85 mt-0.5">
                {[
                  ctx.phone ? `Mob: ${ctx.phone}` : '',
                  ctx.whatsapp ? `WA: ${ctx.whatsapp}` : '',
                  ctx.email,
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </p>
            )}
          </div>
        </div>
        <div className={isThermal ? 'text-center w-full border-t border-white/20 pt-2' : 'sm:text-right shrink-0'}>
          <div className="inline-block px-2 py-0.5 rounded text-[9.5px] font-extrabold tracking-widest uppercase border border-current/30 mb-1">
            {activeCopy}
          </div>
          <div
            className="text-sm sm:text-base font-extrabold tracking-widest uppercase"
            style={{ color: config.template === 'modern' ? config.primaryColor : config.accentColor }}
          >
            {title}
          </div>
          <div className="font-mono text-xs font-semibold">{sale.invoice_number}</div>
          <div className="text-[10.5px] opacity-90 tabular-nums">
            {dateStr} ({dayStr}) • {sale.tx_time} PKT
          </div>
          {Number(sale.reprint_count || 0) > 0 && (
            <div className="text-[9.5px] opacity-80">Reprint #{sale.reprint_count}</div>
          )}
        </div>
      </div>

      <div className={`${isThermal ? 'p-2.5 space-y-2.5' : 'p-4 sm:p-5 space-y-3.5'}`}>
        {/* Customer / Retailer Profile & Account Balance / Recovery Grid */}
        <div className={`grid ${isThermal ? 'grid-cols-1 gap-2' : 'grid-cols-1 sm:grid-cols-2 gap-3'} text-xs border-b border-slate-200 pb-3`}>
          <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg p-2.5 space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">
              Customer / Retailer
            </div>
            <div className="font-bold text-slate-900 text-xs sm:text-sm">
              {ctx.customerName}
              {showCityCodes && ctx.customerShopCode ? (
                <span className="ml-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-800">
                  {ctx.customerShopCode}
                </span>
              ) : null}
            </div>
            {ctx.customerShopName && (
              <div className="font-semibold text-slate-700 text-[11px]">{ctx.customerShopName}</div>
            )}
            {showCityCodes && (ctx.customerCity || ctx.customerAddress) && (
              <div className="text-slate-600 text-[11px]">
                {[ctx.customerCity ? `City: ${ctx.customerCity}` : '', ctx.customerAddress].filter(Boolean).join(' • ')}
              </div>
            )}
            {config.showCustomerPhone && (ctx.customerPhone || ctx.customerWhatsapp) && (
              <div className="text-slate-600 tabular-nums text-[11px]">
                {[ctx.customerPhone ? `Mob: ${ctx.customerPhone}` : '', ctx.customerWhatsapp ? `WA: ${ctx.customerWhatsapp}` : '']
                  .filter(Boolean)
                  .join(' • ')}
              </div>
            )}
            {config.showEmployeeName && (
              <div className="text-slate-500 text-[10.5px] pt-0.5">
                Salesperson: <span className="font-semibold text-slate-700">{sale.employee_name || 'Staff'}</span>
              </div>
            )}
          </div>

          {showBalance ? (
            <div className="bg-amber-50/40 border border-amber-200/70 rounded-lg p-2.5 space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider font-bold text-amber-800">
                Account Balance &amp; Recovery
              </div>
              <div className="flex justify-between text-[11px] text-slate-700">
                <span>Previous Balance</span>
                <span className="font-semibold tabular-nums">{formatMoneyWithCurrency(ctx.previousBalance, cur)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-700">
                <span>Current Invoice</span>
                <span className="font-semibold tabular-nums">{formatMoneyWithCurrency(sale.final_payable, cur)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-emerald-700">
                <span>
                  Last Recovery{ctx.lastRecoveryDate ? ` (${formatDDMMYYYY(ctx.lastRecoveryDate)})` : ''}
                </span>
                <span className="font-semibold tabular-nums">{formatMoneyWithCurrency(ctx.lastRecoveryAmount, cur)}</span>
              </div>
              <div className="flex justify-between text-[11px] font-bold text-slate-900 border-t border-amber-200/70 pt-0.5">
                <span>Total Outstanding</span>
                <span className="tabular-nums">{formatMoneyWithCurrency(ctx.totalOutstanding, cur)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-700">
                <span>Payment ({sale.payment_method})</span>
                <span className="font-semibold tabular-nums">{formatMoneyWithCurrency(sale.amount_received, cur)}</span>
              </div>
              <div className={`flex justify-between text-[11px] font-bold ${sale.remaining_balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                <span>Remaining Balance</span>
                <span className="tabular-nums">{formatMoneyWithCurrency(sale.remaining_balance, cur)}</span>
              </div>
            </div>
          ) : (
            <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg p-2.5 sm:text-right">
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Transaction</div>
              <div className="font-semibold text-slate-800">{sale.payment_method}</div>
              <div className="text-[11px] text-slate-600">TXN: {sale.tx_id}</div>
            </div>
          )}
        </div>

        {/* Clothing Items Table */}
        {isThermal ? (
          <div className="space-y-1.5 border-b border-slate-200 pb-2">
            <div className="flex justify-between font-bold text-[10px] uppercase border-b border-slate-300 pb-1">
              <span>Product (Code / Size / Color)</span>
              <span>Amount</span>
            </div>
            {sale.items.map((it, i) => {
              const colorTxt = formatProductColorSummary(it.color, it.secondary_colors, it.color_shade, it.color_pattern);
              const lineDisc = (it.product_discount + it.customer_discount) * it.quantity;
              return (
                <div key={it.id || i} className="border-b border-dashed border-slate-200 pb-1 last:border-0">
                  <div className="font-semibold text-slate-900 leading-tight">
                    {it.product_code ? `[${it.product_code}] ` : ''}
                    {it.product_name}
                  </div>
                  <div className="text-[9.5px] text-slate-600">
                    {[
                      config.showBrand && it.brand_name ? it.brand_name : '',
                      config.showQuality && it.quality ? it.quality : '',
                      it.design ? `Design: ${it.design}` : '',
                      it.thaan_code ? `Thaan: ${it.thaan_code}` : '',
                      it.suit_pieces_label ? it.suit_pieces_label : '',
                      config.showColorSize && it.size ? `Size: ${it.size}` : '',
                      config.showColorSize && colorTxt ? `Color: ${colorTxt}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <div className="flex justify-between text-[10px] tabular-nums mt-0.5">
                    <span>
                      {it.quantity} {it.unit_label || it.measurement_unit || ''} x {it.regular_price.toFixed(0)}
                      {lineDisc > 0 ? ` (-${lineDisc.toFixed(0)} disc)` : ''}
                    </span>
                    <span className="font-bold text-slate-900">{formatMoneyWithCurrency(it.line_total, cur)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="text-[10.5px] uppercase tracking-wider"
                  style={{ backgroundColor: config.primaryColor, color: config.accentColor }}
                >
                  <th className="py-2 px-2">Code</th>
                  <th className="py-2 px-2">Product Name</th>
                  <th className="py-2 px-2">Size</th>
                  <th className="py-2 px-2">Color</th>
                  <th className="py-2 px-2 text-right">Rate</th>
                  <th className="py-2 px-2 text-right">Qty</th>
                  <th className="py-2 px-2 text-right">Discount</th>
                  <th className="py-2 px-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sale.items.map((it, i) => {
                  const colorTxt = formatProductColorSummary(it.color, it.secondary_colors, it.color_shade, it.color_pattern);
                  const lineDisc = (it.product_discount + it.customer_discount) * it.quantity;
                  return (
                    <tr key={it.id || i} className={config.template === 'royal' && i % 2 === 1 ? 'bg-slate-50' : ''}>
                      <td className="py-2 px-2 font-mono text-[10.5px] text-slate-600">
                        {it.product_code || (it.is_custom ? 'CUSTOM' : '-')}
                      </td>
                      <td className="py-2 px-2 font-medium text-slate-900">
                        <div>{it.product_name}</div>
                        {(config.showBrand && it.brand_name) || (config.showQuality && it.quality) || it.thaan_code || it.design || it.suit_pieces_label ? (
                          <div className="text-[10px] text-slate-500">
                            {[
                              config.showBrand ? it.brand_name : '',
                              config.showQuality ? it.quality : '',
                              it.design ? `Design: ${it.design}` : '',
                              it.thaan_code ? `Thaan: ${it.thaan_code}` : '',
                              it.suit_pieces_label || '',
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2 px-2 text-slate-700">{it.size || '-'}</td>
                      <td className="py-2 px-2 text-slate-700">{colorTxt || '-'}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{it.regular_price.toFixed(0)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {it.quantity}
                        {it.unit_label || it.measurement_unit ? ` ${it.unit_label || it.measurement_unit}` : ''}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-emerald-700">
                        {lineDisc > 0 ? `-${lineDisc.toFixed(0)}` : '0'}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-slate-900 tabular-nums">
                        {formatMoneyWithCurrency(it.line_total, cur)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Automatic Calculation Summary */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1 print-avoid-break">
          <div className="text-[11px] text-slate-600 space-y-0.5">
            <div>
              Total Products: <strong className="text-slate-900 tabular-nums">{ctx.totalProducts}</strong> &nbsp;|&nbsp; Total Quantity:{' '}
              <strong className="text-slate-900 tabular-nums">{ctx.totalQuantity}</strong>
            </div>
            {sale.notes && (
              <div>
                <span className="font-semibold text-slate-700">Notes:</span> {sale.notes}
              </div>
            )}
          </div>

          <div className={`${isThermal ? 'w-full' : 'w-full sm:w-72'} space-y-1 text-xs`}>
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="tabular-nums font-medium">{formatMoneyWithCurrency(sale.original_subtotal, cur)}</span>
            </div>
            {config.showDiscountBreakdown ? (
              <>
                {sale.product_discount_total > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Product Discount</span>
                    <span className="tabular-nums">-{formatMoneyWithCurrency(sale.product_discount_total, cur)}</span>
                  </div>
                )}
                {sale.customer_discount_total > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Customer Discount</span>
                    <span className="tabular-nums">-{formatMoneyWithCurrency(sale.customer_discount_total, cur)}</span>
                  </div>
                )}
                {sale.extra_bill_discount_amount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Bill Discount</span>
                    <span className="tabular-nums">-{formatMoneyWithCurrency(sale.extra_bill_discount_amount, cur)}</span>
                  </div>
                )}
              </>
            ) : (
              sale.total_discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Total Discount</span>
                  <span className="tabular-nums">-{formatMoneyWithCurrency(sale.total_discount, cur)}</span>
                </div>
              )
            )}
            {(config.showTax || Number(sale.tax_amount ?? 0) > 0) && (
              <div className="flex justify-between text-slate-600">
                <span>Tax ({Number(sale.tax_pct ?? 0)}%)</span>
                <span className="tabular-nums">{formatMoneyWithCurrency(sale.tax_amount ?? 0, cur)}</span>
              </div>
            )}
            {(ctx.deliveryCharges > 0 || config.showDeliveryCharges) && (
              <div className="flex justify-between text-slate-600">
                <span>Delivery Charges</span>
                <span className="tabular-nums">{formatMoneyWithCurrency(ctx.deliveryCharges, cur)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-300 pt-1.5">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatMoneyWithCurrency(sale.final_payable, cur)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>Paid ({sale.payment_method})</span>
              <span className="tabular-nums">{formatMoneyWithCurrency(sale.amount_received, cur)}</span>
            </div>
            <div className={`flex justify-between ${sale.remaining_balance > 0 ? 'font-bold text-rose-700' : 'text-slate-600'}`}>
              <span>Remaining Balance</span>
              <span className="tabular-nums">{formatMoneyWithCurrency(sale.remaining_balance, cur)}</span>
            </div>
          </div>
        </div>

        {config.showTerms && terms && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-[10.5px] text-slate-600 print-avoid-break">
            <span className="font-bold text-slate-700">Terms &amp; Conditions: </span>
            {terms}
          </div>
        )}

        {/* Signature Lines & Dynamic Thank You Footer */}
        {showSignatures && (
          <div className="grid grid-cols-2 gap-6 pt-5 print-avoid-break text-[10.5px] text-slate-600">
            <div className="border-t border-slate-400 pt-1 text-center">Customer Signature</div>
            <div className="border-t border-slate-400 pt-1 text-center">Authorized Signature</div>
          </div>
        )}

        {/* Mandatory Invoice Verification QR Code above official platform branding */}
        <div className="border-t border-slate-200 pt-3 flex flex-col items-center gap-1.5 text-center print-avoid-break">
          {!qrFailed && qrSvgMarkup ? (
            <img
              src={`data:image/svg+xml;utf8,${encodeURIComponent(qrSvgMarkup)}`}
              alt={`Verify invoice ${sale.invoice_number}`}
              className={`${
                isThermal
                  ? 'w-20 h-20'
                  : effectivePaper === 'a0' || effectivePaper === 'a1'
                    ? 'w-36 h-36'
                    : effectivePaper === 'a2'
                      ? 'w-32 h-32'
                      : effectivePaper === 'a3'
                        ? 'w-28 h-28'
                        : 'w-24 h-24'
              } border border-slate-200 bg-white p-1 rounded`}
            />
          ) : (
            <div className="px-2 py-1 rounded border border-amber-300 bg-amber-50 text-[9.5px] text-amber-900">
              QR generation unavailable — invoice preserved.
            </div>
          )}
          <div className="text-[9.5px] font-bold tracking-wide text-slate-800 uppercase">
            Scan to Verify Invoice · {(sale.invoice_status || 'valid').toUpperCase()}
          </div>
          <div className="font-mono text-[9px] text-slate-500 break-all">{verifyId}</div>
        </div>

        <div className="text-center border-t border-slate-200 pt-2.5 space-y-0.5 text-[11px] print-avoid-break">
          <div className="font-bold text-slate-900 tracking-wide">{ctx.thankYouMessage}</div>
          <div className="text-[10px] font-extrabold text-[#10182D] tracking-wider">
            {ctx.shopName}
            {ctx.city ? ` · ${ctx.city}` : ''}
          </div>
          <div className="text-[9px] font-semibold text-slate-500 tracking-wide">
            {APP_TITLE}
          </div>
        </div>
      </div>
    </div>
  );
};

export const BillManagementView: React.FC<{
  lang: Language;
  user: User;
  shop?: ShopDocument | null;
  settings: ShopSettings | null;
  onShopUpdated?: (s: ShopDocument) => void;
  onSettingsUpdated: (s: ShopSettings) => void;
}> = ({ lang, user, shop, settings, onShopUpdated, onSettingsUpdated }) => {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';

  const [tab, setTab] = useState<'list' | 'editor' | 'customize'>('list');
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // List & Search & Filters
  const [search, setSearch] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState(getKarachiTodayISO());
  const [endDate, setEndDate] = useState(getKarachiTodayISO());
  const [selectedYear, setSelectedYear] = useState<number>(getKarachiCurrentYear());
  const [previewModalSale, setPreviewModalSale] = useState<Sale | null>(null);
  const [previewCopyType, setPreviewCopyType] = useState<InvoiceCopyType>('ORIGINAL SALE');

  // Bill Editor state
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [companyLogo, setCompanyLogo] = useState('');
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [compProgress, setCompProgress] = useState<CompressionProgressEvent | null>(null);
  const [compResult, setCompResult] = useState<CompressedMediaResult | null>(null);
  const [compErrorUr, setCompErrorUr] = useState('');
  const [compUploading, setCompUploading] = useState(false);
  const [compUploadPct, setCompUploadPct] = useState<number | null>(null);
  const [compTargetSetter, setCompTargetSetter] = useState<{ fn: (url: string) => void } | null>(null);
  const [invoiceTitle, setInvoiceTitle] = useState('INVOICE');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [txDate, setTxDate] = useState(getKarachiTodayISO());
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerShopName, setCustomerShopName] = useState('');
  const [customerShopCode, setCustomerShopCode] = useState('');
  const [customerCity, setCustomerCity] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [extraDiscType, setExtraDiscType] = useState<'none' | 'percentage' | 'fixed'>('none');
  const [extraDiscVal, setExtraDiscVal] = useState(0);
  const [taxPct, setTaxPct] = useState(0);
  const [deliveryCharges, setDeliveryCharges] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('Easypaisa');
  const [amountReceived, setAmountReceived] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');
  const [savingBill, setSavingBill] = useState(false);

  const [previewPaper, setPreviewPaper] = useState<NormalizedPaperSize>(
    normalizePaperSize(settings?.default_invoice_layout || 'a4')
  );

  // Design Customizer state
  const [designShopName, setDesignShopName] = useState(settings?.shop_name || 'CLOTHING SHOP');
  const [designBusinessCode, setDesignBusinessCode] = useState(
    shop?.businessShopCode || settings?.business_shop_code || ''
  );
  const [designOwnerName, setDesignOwnerName] = useState(shop?.ownerName || settings?.owner_name || user.name || '');
  const [designCity, setDesignCity] = useState(shop?.city || settings?.city || '');
  const [designArea, setDesignArea] = useState(shop?.area || settings?.area || '');
  const [designProvince, setDesignProvince] = useState(shop?.province || settings?.province || '');
  const [designAddress, setDesignAddress] = useState(settings?.shop_address || '');
  const [designPhone, setDesignPhone] = useState(settings?.shop_phone || '');
  const [designLogo, setDesignLogo] = useState(settings?.logo_url || '/logo-192.webp');
  const [designHeader, setDesignHeader] = useState(settings?.invoice_header || '');
  const [designCfg, setDesignCfg] = useState<InvoiceDesignConfig>(getEffectiveInvoiceConfig(settings));
  const [savingDesign, setSavingDesign] = useState(false);

  const canEdit = isOwner;
  const isAdmin = isOwner;

  useEffect(() => {
    if (settings) {
      const cfg = getEffectiveInvoiceConfig(settings);
      setDesignShopName(settings.shop_name);
      setDesignBusinessCode(shop?.businessShopCode || settings.business_shop_code || '');
      setDesignOwnerName(shop?.ownerName || settings.owner_name || user.name || '');
      setDesignCity(shop?.city || settings.city || '');
      setDesignArea(shop?.area || settings.area || '');
      setDesignProvince(shop?.province || settings.province || '');
      setDesignAddress(settings.shop_address);
      setDesignPhone(settings.shop_phone);
      setDesignLogo(settings.logo_url || '/logo-192.webp');
      setDesignHeader(settings.invoice_header);
      setDesignCfg(cfg);
      setPreviewPaper(normalizePaperSize(cfg.paperSize || settings.default_invoice_layout || 'a4'));
      if (!editingSaleId) {
        setCompanyName(settings.shop_name);
        setCompanyPhone(settings.shop_phone);
        setCompanyAddress(settings.shop_address);
        setCompanyLogo(settings.logo_url || '/logo-192.webp');
        setInvoiceTitle(cfg.invoiceTitle || 'INVOICE');
        setTerms(cfg.termsText || '');
        setTaxPct(cfg.defaultTaxPct || 0);
      }
    }
  }, [settings, shop, user.name, editingSaleId]);

  useEffect(() => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsubSales = subscribeShopSales(user.shopId, true, (rows) => {
      setSales(rows);
      setLoading(false);
    });
    const unsubProds = subscribeShopProducts(user.shopId, false, setProducts);
    const unsubCusts = subscribeShopCustomers(user.shopId, true, setCustomers);
    const unsubBrands = subscribeShopBrands(user.shopId, setBrands);

    return () => {
      unsubSales();
      unsubProds();
      unsubCusts();
      unsubBrands();
    };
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
        (s.customer_phone || '').toLowerCase().includes(q) ||
        (s.employee_name || '').toLowerCase().includes(q) ||
        s.tx_date.includes(q)
      );
    });
  }, [sales, datePreset, startDate, endDate, selectedYear, search]);

  const resetEditorToNew = () => {
    const cfg = getEffectiveInvoiceConfig(settings);
    setEditingSaleId(null);
    setCompanyName(settings?.shop_name || 'CLOTHING SHOP');
    setCompanyPhone(settings?.shop_phone || '');
    setCompanyAddress(settings?.shop_address || '');
    setCompanyLogo(settings?.logo_url || '');
    setInvoiceTitle(cfg.invoiceTitle || 'INVOICE');
    setInvoiceNumber('');
    setTxDate(getKarachiTodayISO());
    setCustomerId('');
    setCustomerName('Walk-in Customer');
    setCustomerShopName('');
    setCustomerShopCode('');
    setCustomerCity('');
    setCustomerAddress('');
    setCustomerPhone('');
    setCustomerWhatsapp('');
    setLines([]);
    setExtraDiscType('none');
    setExtraDiscVal(0);
    setTaxPct(cfg.defaultTaxPct || 0);
    setDeliveryCharges(0);
    setPaymentMethod('Easypaisa');
    setAmountReceived('');
    setNotes('');
    setTerms(cfg.termsText || '');
    setError('');
    setNotice('');
  };

  const openEditBill = (s: Sale) => {
    const cfg = getEffectiveInvoiceConfig(settings);
    setEditingSaleId(s.id);
    setCompanyName(s.seller_shop_name || s.custom_company_name || settings?.shop_name || 'CLOTHING SHOP');
    setCompanyPhone(s.seller_phone || s.custom_company_phone || settings?.shop_phone || '');
    setCompanyAddress(s.seller_address || s.custom_company_address || settings?.shop_address || '');
    setCompanyLogo(s.seller_logo_url || s.custom_logo_url || settings?.logo_url || '');
    setInvoiceTitle(s.invoice_title || cfg.invoiceTitle || 'INVOICE');
    setInvoiceNumber(s.invoice_number);
    setTxDate(s.tx_date);
    setCustomerId(s.customer_id || '');
    setCustomerName(s.customer_name);
    setCustomerShopName(s.customer_shop_name || '');
    setCustomerShopCode(s.customer_shop_code || '');
    setCustomerCity(s.customer_city || '');
    setCustomerAddress(s.customer_address || '');
    setCustomerPhone(s.customer_phone || '');
    setCustomerWhatsapp(s.customer_whatsapp || '');
    setLines(
      s.items.map((it) => ({
        key: it.id || crypto.randomUUID(),
        is_custom: Number(it.is_custom || 0) === 1 || !it.product_id,
        product_id: it.product_id || '',
        product_name: it.product_name,
        brand_name: it.brand_name || '',
        quality: it.quality || '',
        color: it.color || '',
        size: it.size || '',
        quantity: it.quantity,
        unit_price: it.regular_price,
        item_discount_type: (it.item_discount_type as 'none' | 'percentage' | 'fixed') || 'none',
        item_discount_value: Number(it.item_discount_value ?? 0),
      }))
    );
    setExtraDiscType((s.extra_bill_discount_type as 'none' | 'percentage' | 'fixed') || 'none');
    setExtraDiscVal(Number(s.extra_bill_discount_value ?? 0));
    setTaxPct(Number(s.tax_pct ?? 0));
    setDeliveryCharges(Number(s.delivery_charges ?? 0));
    setPaymentMethod(s.payment_method);
    setAmountReceived(String(s.amount_received));
    setNotes(s.notes || '');
    setTerms(s.terms || cfg.termsText || '');
    setError('');
    setNotice('');
    setTab('editor');
  };

  const closeCompModal = () => {
    setCompResult((prev) => {
      revokeCompressionPreview(prev);
      return null;
    });
    setCompErrorUr('');
    setCompProgress(null);
    setCompUploading(false);
    setCompUploadPct(null);
    setCompTargetSetter(null);
    setCompModalOpen(false);
  };

  const handleLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (url: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCompTargetSetter({ fn: setter });
    setCompModalOpen(true);
    setCompErrorUr('');
    setCompUploadPct(null);
    setCompResult((prev) => {
      revokeCompressionPreview(prev);
      return null;
    });
    setCompProgress({
      stage: 'preparing',
      percent: 5,
      messageUr: 'دکان کے لوگو کا سائز اور کوالٹی جانچی جا رہی ہے...',
    });
    try {
      const res = await compressImageAdaptive(file, setCompProgress);
      setCompResult(res);
    } catch (err) {
      setCompErrorUr(
        err instanceof MediaCompressionError
          ? err.message
          : 'لوگو تصویر کمپریس نہیں ہو سکی۔ آپ کی اصل فائل محفوظ ہے۔'
      );
      setCompProgress({ stage: 'error', percent: 0, messageUr: 'کمپریشن ناکام ہو گئی۔' });
    }
  };

  const handleConfirmBrandUpload = async (result: CompressedMediaResult) => {
    if (result.kind !== 'image' || !compTargetSetter) return;
    setCompUploading(true);
    setCompUploadPct(5);
    setCompErrorUr('');
    try {
      const safeBase = result.originalFile.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'logo';
      const uploaded = await uploadMediaWithProgress({
        fileOrBlob: result.compressedBlob,
        contentType: result.mimeType,
        storagePath: `shops/${user.shopId}/branding/${Date.now()}_${safeBase}.${result.extension}`,
        fallbackCompressedDataUrl: result.dataUrl || undefined,
        onProgress: (p) => setCompUploadPct(p.percent),
      });
      compTargetSetter.fn(uploaded.url);
      setNotice(`دکان کا لوگو کامیابی سے کمپریس اور اپ لوڈ ہو گیا ہے (${result.savingsPct}% بچت)۔`);
      closeCompModal();
    } catch (err) {
      setCompErrorUr(
        err instanceof Error
          ? err.message
          : 'لوگو اپ لوڈ ناکام ہو گیا۔ آپ کی اصل فائل محفوظ ہے، دوبارہ کوشش کریں۔'
      );
      setCompUploading(false);
    }
  };

  const addCatalogProduct = (p: Product) => {
    setLines((prev) => {
      const idx = prev.findIndex((l) => !l.is_custom && l.product_id === p.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          key: crypto.randomUUID(),
          is_custom: false,
          product_id: p.id,
          product_name: p.name,
          brand_name: p.brand_name || '',
          quality: p.quality || '',
          color: p.color || '',
          size: p.size || '',
          quantity: 1,
          unit_price: p.regular_selling_price,
          item_discount_type: p.discount_type || 'none',
          item_discount_value: p.discount_amount || 0,
        },
      ];
    });
  };

  const addCustomLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        is_custom: true,
        product_id: '',
        product_name: '',
        brand_name: '',
        quality: '',
        color: '',
        size: '',
        quantity: 1,
        unit_price: 0,
        item_discount_type: 'none',
        item_discount_value: 0,
      },
    ]);
  };

  const billCalculations = useMemo(() => {
    let subtotal = 0;
    let lineDiscounts = 0;
    const computedItems = lines.map((l) => {
      const qty = Math.max(1, Math.floor(Number(l.quantity) || 1));
      const price = Math.max(0, Number(l.unit_price) || 0);
      let discPerUnit = 0;
      if (l.item_discount_type === 'percentage') {
        discPerUnit = (price * Math.min(100, Math.max(0, Number(l.item_discount_value) || 0))) / 100;
      } else if (l.item_discount_type === 'fixed') {
        discPerUnit = Math.min(price, Math.max(0, Number(l.item_discount_value) || 0));
      }
      const finalUnit = Math.max(0, price - discPerUnit);
      const lSub = price * qty;
      const lTotal = finalUnit * qty;
      subtotal += lSub;
      lineDiscounts += discPerUnit * qty;
      return { ...l, qty, price, discPerUnit, finalUnit, lSub, lTotal };
    });

    const afterLineDisc = Math.max(0, subtotal - lineDiscounts);
    let extraDisc = 0;
    if (extraDiscType === 'percentage' && extraDiscVal > 0) {
      extraDisc = (afterLineDisc * Math.min(100, extraDiscVal)) / 100;
    } else if (extraDiscType === 'fixed' && extraDiscVal > 0) {
      extraDisc = Math.min(afterLineDisc, extraDiscVal);
    }

    const totalDiscount = lineDiscounts + extraDisc;
    const taxable = Math.max(0, subtotal - totalDiscount);
    const taxAmount = taxPct > 0 ? (taxable * Math.min(100, taxPct)) / 100 : 0;
    const cleanDelivery = Math.max(0, Number(deliveryCharges || 0));
    const finalPayable = Number((taxable + taxAmount + cleanDelivery).toFixed(2));
    const parsedPaid =
      amountReceived !== ''
        ? Math.min(finalPayable, Math.max(0, Number(amountReceived) || 0))
        : finalPayable;
    const remaining = Math.max(0, Number((finalPayable - parsedPaid).toFixed(2)));

    return {
      computedItems,
      subtotal: Number(subtotal.toFixed(2)),
      lineDiscounts: Number(lineDiscounts.toFixed(2)),
      extraDisc: Number(extraDisc.toFixed(2)),
      totalDiscount: Number(totalDiscount.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      deliveryCharges: Number(cleanDelivery.toFixed(2)),
      finalPayable,
      paid: parsedPaid,
      remaining,
    };
  }, [lines, extraDiscType, extraDiscVal, taxPct, deliveryCharges, amountReceived, paymentMethod]);

  const linkedCustomerObj = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const draftPreviewSale: Sale = useMemo(
    () => ({
      id: editingSaleId || 'draft',
      invoice_number: invoiceNumber || `INV-${txDate.slice(0, 4)}-AUTO`,
      tx_id: 'DRAFT-TXN',
      customer_id: customerId || null,
      customer_name: customerName || 'Walk-in Customer',
      customer_shop_name: customerShopName,
      customer_shop_code: customerShopCode,
      customer_city: customerCity,
      customer_address: customerAddress,
      customer_phone: customerPhone,
      customer_whatsapp: customerWhatsapp,
      employee_id: user.id,
      employee_name: user.name,
      original_subtotal: billCalculations.subtotal,
      product_discount_total: billCalculations.lineDiscounts,
      customer_discount_total: 0,
      extra_bill_discount_type: extraDiscType,
      extra_bill_discount_value: extraDiscVal,
      extra_bill_discount_amount: billCalculations.extraDisc,
      discount_reason: '',
      admin_approved_by: '',
      total_discount: billCalculations.totalDiscount,
      tax_pct: taxPct,
      tax_amount: billCalculations.taxAmount,
      delivery_charges: billCalculations.deliveryCharges,
      final_payable: billCalculations.finalPayable,
      amount_received: billCalculations.paid,
      remaining_balance: billCalculations.remaining,
      previous_balance: linkedCustomerObj?.outstanding_dues ?? 0,
      last_recovery_amount: linkedCustomerObj?.last_recovery_amount ?? 0,
      last_recovery_date: linkedCustomerObj?.last_recovery_date ?? '',
      total_outstanding: Number(
        ((linkedCustomerObj?.outstanding_dues ?? 0) + billCalculations.finalPayable).toFixed(2)
      ),
      payment_method: paymentMethod,
      currency: settings?.currency || 'PKR',
      total_cogs: 0,
      gross_profit: 0,
      tx_date: txDate,
      tx_time: 'PKT',
      tx_day: Number(txDate.slice(8, 10)),
      tx_month: Number(txDate.slice(5, 7)),
      tx_year: Number(txDate.slice(0, 4)),
      tx_day_name: getWeekdayName(txDate, 'en'),
      invoice_title: invoiceTitle,
      terms,
      custom_company_name: companyName,
      custom_company_phone: companyPhone,
      custom_company_address: companyAddress,
      custom_logo_url: companyLogo,
      seller_shop_name: companyName,
      seller_owner_name: shop?.ownerName || settings?.owner_name || '',
      seller_shop_code: shop?.businessShopCode || settings?.business_shop_code || settings?.shop_code || '',
      seller_city: shop?.city || settings?.city || '',
      seller_area: shop?.area || settings?.area || '',
      seller_province: shop?.province || settings?.province || '',
      seller_country: shop?.ownerCountryName || settings?.country_name || '',
      seller_address: companyAddress,
      seller_phone: companyPhone,
      seller_whatsapp: shop?.ownerWhatsApp || settings?.owner_whatsapp || '',
      seller_email: settings?.owner_email || '',
      seller_logo_url: companyLogo,
      notes,
      created_at: txDate,
      items: billCalculations.computedItems.map((c) => ({
        id: c.key,
        sale_id: 'draft',
        product_id: c.is_custom ? null : c.product_id,
        product_code: c.is_custom ? 'CUSTOM' : 'ITEM',
        product_name: c.product_name || 'Item Name',
        brand_name: c.brand_name,
        quality: c.quality,
        color: c.color,
        size: c.size,
        quantity: c.qty,
        returned_quantity: 0,
        exchanged_quantity: 0,
        purchase_price: 0,
        regular_price: c.price,
        product_discount: c.discPerUnit,
        customer_discount: 0,
        unit_final_price: c.finalUnit,
        line_subtotal: c.lSub,
        line_total: c.lTotal,
        line_cogs: 0,
        is_custom: c.is_custom ? 1 : 0,
      })),
    }),
    [
      editingSaleId,
      invoiceNumber,
      txDate,
      customerId,
      customerName,
      customerShopName,
      customerShopCode,
      customerCity,
      customerAddress,
      customerPhone,
      customerWhatsapp,
      linkedCustomerObj,
      user,
      billCalculations,
      extraDiscType,
      extraDiscVal,
      taxPct,
      paymentMethod,
      settings,
      shop,
      invoiceTitle,
      terms,
      companyName,
      companyPhone,
      companyAddress,
      companyLogo,
      notes,
    ]
  );

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (lines.length === 0) {
      setError('Add at least one catalog or custom item to save the invoice.');
      return;
    }
    setSavingBill(true);
    setError('');
    setNotice('');

    try {
      let resolvedCustomerId = customerId || null;
      const cleanCustName = customerName.trim() || 'Walk-in Customer';
      if (!resolvedCustomerId && cleanCustName.toLowerCase() !== 'walk-in customer') {
        const cust = await upsertCustomerInShop(user.shopId, {
          name: cleanCustName,
          shop_name: customerShopName.trim(),
          customer_code: customerShopCode.trim(),
          city: customerCity.trim(),
          address: customerAddress.trim(),
          phone: customerPhone.trim(),
          whatsapp: customerWhatsapp.trim(),
        });
        resolvedCustomerId = cust.id;
      }

      const itemsPayload = lines.map((l) => ({
        product_id: l.is_custom ? null : l.product_id,
        is_custom: l.is_custom,
        product_name: l.product_name,
        brand_name: l.brand_name,
        quality: l.quality,
        color: l.color,
        size: l.size,
        quantity: l.quantity,
        unit_price: l.unit_price,
        item_discount_type: l.item_discount_type,
        item_discount_value: l.item_discount_value,
      }));

      let savedSale: Sale | null = null;
      const shopTitle = user.shopName || settings?.shop_name || 'CLOTHING SHOP';
      if (editingSaleId) {
        savedSale = await updateBillInShop(user.shopId, shopTitle, user, editingSaleId, {
          invoice_number: invoiceNumber.trim() || undefined,
          tx_date: txDate,
          customer_id: resolvedCustomerId,
          customer_name: cleanCustName,
          customer_shop_name: customerShopName.trim(),
          customer_shop_code: customerShopCode.trim(),
          customer_city: customerCity.trim(),
          customer_address: customerAddress.trim(),
          customer_phone: customerPhone.trim(),
          customer_whatsapp: customerWhatsapp.trim(),
          items: itemsPayload,
          extra_bill_discount_type: extraDiscType,
          extra_bill_discount_value: extraDiscVal,
          tax_pct: taxPct,
          delivery_charges: billCalculations.deliveryCharges,
          payment_method: paymentMethod,
          amount_received: billCalculations.paid,
          invoice_title: invoiceTitle.trim() || 'INVOICE',
          terms: terms.trim(),
          custom_company_name: companyName.trim(),
          custom_company_phone: companyPhone.trim(),
          custom_company_address: companyAddress.trim(),
          custom_logo_url: companyLogo,
          notes: notes.trim(),
        });
      } else {
        const res = await createBillAtomicInShop(
          user.shopId,
          shopTitle,
          shop?.ownerUid || user.id,
          user,
          {
            client_request_id: crypto.randomUUID(),
            invoice_number: invoiceNumber.trim() || undefined,
            tx_date: txDate,
            customer_id: resolvedCustomerId,
            customer_name: cleanCustName,
            customer_shop_name: customerShopName.trim(),
            customer_shop_code: customerShopCode.trim(),
            customer_city: customerCity.trim(),
            customer_address: customerAddress.trim(),
            customer_phone: customerPhone.trim(),
            customer_whatsapp: customerWhatsapp.trim(),
            apply_customer_discount: false,
            items: itemsPayload,
            extra_bill_discount_type: extraDiscType,
            extra_bill_discount_value: extraDiscVal,
            tax_pct: taxPct,
            delivery_charges: billCalculations.deliveryCharges,
            payment_method: paymentMethod,
            amount_received: billCalculations.paid,
            invoice_title: invoiceTitle.trim() || 'INVOICE',
            terms: terms.trim(),
            custom_company_name: companyName.trim(),
            custom_company_phone: companyPhone.trim(),
            custom_company_address: companyAddress.trim(),
            custom_logo_url: companyLogo,
            default_copy_type: 'ORIGINAL SALE',
            notes: notes.trim(),
          }
        );
        savedSale = res.sale;
      }

      if (savedSale) {
        setPreviewCopyType('ORIGINAL SALE');
        setPreviewModalSale(savedSale);
        setNotice(`Invoice ${savedSale.invoice_number} saved cleanly.`);
      }
      resetEditorToNew();
      setTab('list');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save invoice.');
    } finally {
      setSavingBill(false);
    }
  };

  const handleDeleteBill = async (s: Sale) => {
    setError('');
    setNotice('');
    try {
      await deleteBillInShop(user.shopId, s, user);
      setNotice(`Invoice ${s.invoice_number} deleted.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete invoice.');
    }
  };

  const handleSaveDesignSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDesign(true);
    setError('');
    setNotice('');
    try {
      const footerMsg =
        (designCfg.thankYouMessage || designCfg.footerMessage || '').trim() || 'THANK YOU FOR SHOPPING!';
      const normalizedCfg: InvoiceDesignConfig = {
        ...designCfg,
        footerMessage: footerMsg,
        thankYouMessage: footerMsg,
      };
      const updatedShop = await updateShopSettingsDoc(
        user.shopId,
        {
          name: designShopName.trim() || 'CLOTHING SHOP',
          businessShopCode: designBusinessCode.trim().toUpperCase(),
          ownerName: designOwnerName.trim() || shop?.ownerName || user.name || '',
          city: designCity.trim(),
          area: designArea.trim(),
          province: designProvince.trim(),
          address: designAddress.trim(),
          phone: designPhone.trim(),
          logoUrl: designLogo,
          invoiceHeader: designHeader.trim() || designShopName.trim(),
          invoiceFooter: footerMsg,
          thankYouMessage: footerMsg,
          defaultInvoiceLayout: normalizedCfg.paperSize,
          invoiceConfig: normalizedCfg,
        },
        user
      );
      onShopUpdated?.(updatedShop);
      onSettingsUpdated(mapShopDocToSettings(updatedShop));
      setNotice('Business profile & invoice customization saved permanently.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customization settings.');
    } finally {
      setSavingDesign(false);
    }
  };

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return products
      .filter((p) => p.quantity > 0)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.product_code.toLowerCase().includes(q) ||
          (p.brand_name || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [products, catalogSearch]);

  const designPreviewSampleSale: Sale = useMemo(
    () => ({
      id: 'preview',
      invoice_number: `MC-${getKarachiCurrentYear()}-00001`,
      tx_id: 'SAL-PREVIEW',
      customer_id: null,
      customer_name: 'Sample Layout Preview',
      customer_phone: '0300-0000000',
      employee_id: user.id,
      employee_name: user.name,
      original_subtotal: 0,
      product_discount_total: 0,
      customer_discount_total: 0,
      extra_bill_discount_type: 'none',
      extra_bill_discount_value: 0,
      extra_bill_discount_amount: 0,
      discount_reason: '',
      admin_approved_by: '',
      total_discount: 0,
      tax_pct: designCfg.defaultTaxPct,
      tax_amount: 0,
      final_payable: 0,
      amount_received: 0,
      remaining_balance: 0,
      payment_method: 'Easypaisa',
      total_cogs: 0,
      gross_profit: 0,
      tx_date: getKarachiTodayISO(),
      tx_time: '12:00:00',
      tx_day: Number(getKarachiTodayISO().slice(8, 10)),
      tx_month: Number(getKarachiTodayISO().slice(5, 7)),
      tx_year: getKarachiCurrentYear(),
      tx_day_name: getWeekdayName(getKarachiTodayISO(), 'en'),
      invoice_title: designCfg.invoiceTitle,
      terms: designCfg.termsText,
      custom_company_name: designShopName,
      custom_company_phone: designPhone,
      custom_company_address: designAddress,
      custom_logo_url: designLogo,
      notes: '',
      created_at: getKarachiTodayISO(),
      items: [],
    }),
    [designCfg, designShopName, designPhone, designAddress, designLogo, user]
  );

  if (!isOwner) {
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto mb-3" />
        <h3 className="text-lg font-bold text-slate-900">Owner-Only Financial Bills</h3>
        <p className="text-xs text-slate-500 mt-1">
          Full financial invoices and company bill settings are restricted to the Shop Owner.
        </p>
      </div>
    );
  }

  return (
    <>
    <div className={previewModalSale ? 'space-y-4 no-print' : 'space-y-4'}>
      {/* Header & Tabs */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-amber-600" />
            {t(lang, 'navBillManagement')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {lang === 'ur'
              ? 'نیا بل بنائیں، ترمیم کریں، A4/A5/تھرمل پی ڈی ایف ڈاؤن لوڈ اور واٹس ایپ پر شیئر کریں'
              : 'Create, edit, search, customize, print, download (A4 / A5 / 80mm Thermal), and share invoices via WhatsApp.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'list' ? 'bg-slate-900 text-amber-400' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t(lang, 'navInvoices')} ({filteredSales.length})
          </button>
          <button
            type="button"
            onClick={() => {
              resetEditorToNew();
              setTab('editor');
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              tab === 'editor' ? 'bg-slate-900 text-amber-400' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            {editingSaleId ? t(lang, 'editBill') : t(lang, 'createNewBill')}
          </button>
          <button
            type="button"
            onClick={() => setTab('customize')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              tab === 'customize' ? 'bg-slate-900 text-amber-400' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            {t(lang, 'customizeBill')}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">{error}</div>
      )}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-700 font-medium">{notice}</div>
      )}

      {/* TAB 1: BILLS LIST */}
      {tab === 'list' && (
        <div className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-xs">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                    placeholder={
                  lang === 'ur'
                    ? 'انوائس نمبر، گاہک، دکان، شہر، کوڈ، فون یا تاریخ (YYYY-MM-DD) سے تلاش کریں...'
                    : 'Search by invoice #, customer, customer shop, city, customer/shop code, mobile, or date...'
                }
                className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-amber-500"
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

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              {t(lang, 'loading')}
            </div>
          ) : filteredSales.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">{t(lang, 'noRecords')}</p>
              <p className="text-xs text-slate-500 mt-1">
                {lang === 'ur'
                  ? 'کوئی بل موجود نہیں۔ نیا بل بنانے کے لیے اوپر بٹن پر کلک کریں۔'
                  : 'Zero bills recorded for this period. Create a real invoice to see records here.'}
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-3">{t(lang, 'invoiceNumber')}</th>
                      <th className="py-3 px-3">{t(lang, 'date')} &amp; {t(lang, 'day')}</th>
                      <th className="py-3 px-3">{t(lang, 'customerName')}</th>
                      <th className="py-3 px-3">{t(lang, 'paymentMethod')}</th>
                      <th className="py-3 px-3 text-right">{t(lang, 'finalPayable')}</th>
                      <th className="py-3 px-3 text-right">{t(lang, 'remainingBalance')}</th>
                      <th className="py-3 px-3 text-right">{t(lang, 'actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSales.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                          <div>{s.invoice_number}</div>
                          {Number(s.reprint_count || 0) > 0 && (
                            <span className="text-[10px] font-sans font-semibold text-amber-700">
                              Reprinted {s.reprint_count}x
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-700">
                          <div>{formatDateWithDay(s.tx_date, lang)}</div>
                          <div className="text-[10px] text-slate-400">{s.tx_time} PKT</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{s.customer_name}</div>
                          {(s.customer_shop_name || s.customer_city) && (
                            <div className="text-[11px] text-slate-600">
                              {[s.customer_shop_name, s.customer_city].filter(Boolean).join(' • ')}
                            </div>
                          )}
                          {s.customer_phone && <div className="text-[11px] text-slate-500 tabular-nums">{s.customer_phone}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{s.payment_method}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">
                          {formatMoneyWithCurrency(s.final_payable, s.currency || settings?.currency || 'PKR')}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <span className={s.remaining_balance > 0 ? 'font-bold text-rose-700' : 'text-emerald-700'}>
                            {formatMoneyWithCurrency(s.remaining_balance, s.currency || settings?.currency || 'PKR')}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewCopyType('ORIGINAL SALE');
                                setPreviewModalSale(s);
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                              title="View & Print Invoice"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewCopyType('DUPLICATE');
                                setPreviewModalSale(s);
                              }}
                              className="px-2 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 inline-flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer"
                              title="Reprint Old Invoice as Duplicate"
                            >
                              <Printer className="w-3 h-3" />
                              Reprint
                            </button>
                            <button
                              type="button"
                              onClick={() => void downloadInvoicePDF(s, settings, previewPaper)}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                              title={t(lang, 'downloadPdf')}
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditBill(s)}
                                className="p-1.5 rounded-lg border border-amber-200 text-amber-700 hover:bg-amber-50 cursor-pointer"
                                title={t(lang, 'edit')}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteBill(s)}
                                className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title={t(lang, 'delete')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CREATE / EDIT BILL */}
      {tab === 'editor' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleSaveBill} className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-base">
                {editingSaleId ? `${t(lang, 'editBill')}: ${invoiceNumber}` : t(lang, 'createNewBill')}
              </h3>
              {editingSaleId && (
                <button
                  type="button"
                  onClick={resetEditorToNew}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900"
                >
                  + Switch to New Bill
                </button>
              )}
            </div>

            {/* Company / Shop Details for this bill */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">Company &amp; Invoice Header</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Company / Shop Name</label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Invoice Title</label>
                  <input
                    type="text"
                    value={invoiceTitle}
                    onChange={(e) => setInvoiceTitle(e.target.value)}
                    placeholder="INVOICE"
                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Shop Phone</label>
                  <input
                    type="text"
                    value={companyPhone}
                    onChange={(e) => setCompanyPhone(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Shop Address</label>
                  <input
                    type="text"
                    value={companyAddress}
                    onChange={(e) => setCompanyAddress(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-sm bg-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer hover:bg-slate-100">
                  <Upload className="w-3.5 h-3.5 text-amber-600" />
                  {t(lang, 'uploadLogo')}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleLogoFileChange(e, setCompanyLogo)}
                  />
                </label>
                {companyLogo && (
                  <img src={companyLogo} alt="Logo" className="w-8 h-8 rounded object-cover border border-slate-200" />
                )}
              </div>
            </div>

            {/* Date, Day, Invoice #, Customer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <DatePickerWithDay
                lang={lang}
                label={`${t(lang, 'date')} & ${t(lang, 'day')} *`}
                value={txDate}
                onChange={setTxDate}
                required
              />
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {t(lang, 'invoiceNumber')} (Auto if blank)
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder={`MC-${txDate.slice(0, 4)}-00001`}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'selectCustomer')}</label>
                <select
                  value={customerId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    setCustomerId(cid);
                    const found = customers.find((c) => c.id === cid);
                    if (found) {
                      setCustomerName(found.name);
                      setCustomerShopName(found.shop_name || '');
                      setCustomerShopCode(found.customer_code || '');
                      setCustomerCity(found.city || '');
                      setCustomerAddress(found.address || '');
                      setCustomerPhone(found.phone || '');
                      setCustomerWhatsapp(found.whatsapp || '');
                    } else {
                      setCustomerName('Walk-in Customer');
                      setCustomerShopName('');
                      setCustomerShopCode('');
                      setCustomerCity('');
                      setCustomerAddress('');
                      setCustomerPhone('');
                      setCustomerWhatsapp('');
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="">Walk-in / Custom Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.shop_name ? `— ${c.shop_name}` : ''} {c.city ? `(${c.city})` : ''} ({c.phone || c.customer_code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'customerName')}</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => {
                    setCustomerId('');
                    setCustomerName(e.target.value);
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'mobileNumber')}</label>
                <input
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Customer Shop Name</label>
                <input
                  type="text"
                  value={customerShopName}
                  onChange={(e) => setCustomerShopName(e.target.value)}
                  placeholder="e.g. Madina Garments"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Customer City</label>
                <input
                  type="text"
                  value={customerCity}
                  onChange={(e) => setCustomerCity(e.target.value)}
                  placeholder="e.g. Multan / Lahore"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Customer Shop Code &amp; WhatsApp</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={customerShopCode}
                    onChange={(e) => setCustomerShopCode(e.target.value)}
                    placeholder="CUST-1001"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                  />
                  <input
                    type="text"
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="WA +92..."
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Product Picker + Custom Line Button */}
            <div className="border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Add stock product by name, brand, or code..."
                    className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={addCustomLine}
                  className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-semibold hover:bg-amber-200 whitespace-nowrap"
                >
                  + Custom Item
                </button>
              </div>

              {filteredCatalog.length > 0 && (
                <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {filteredCatalog.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addCatalogProduct(p)}
                      className="text-left p-2 rounded-lg border border-slate-100 hover:border-amber-400 hover:bg-amber-50/40 flex items-center justify-between text-xs"
                    >
                      <div className="truncate pr-2">
                        <div className="font-semibold text-slate-900 truncate">{p.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {p.brand_name ? `${p.brand_name} • ` : ''}
                          {p.size || '-'} / {p.color || '-'} • Qty: {p.quantity}
                        </div>
                      </div>
                      <span className="font-bold text-slate-900 tabular-nums shrink-0">{p.regular_selling_price} PKR</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">{t(lang, 'cartItems')} ({lines.length})</div>
              {lines.length === 0 ? (
                <div className="p-4 border border-dashed border-slate-300 rounded-lg text-center text-xs text-slate-500">
                  Select a product above or click &ldquo;+ Custom Item&rdquo; to build this invoice.
                </div>
              ) : (
                lines.map((l, idx) => (
                  <div key={l.key} className="p-3 border border-slate-200 rounded-xl bg-slate-50/70 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <div className="sm:col-span-4">
                        <label className="block text-[10px] text-slate-500">Item Name *</label>
                        <input
                          type="text"
                          required
                          disabled={!l.is_custom}
                          value={l.product_name}
                          onChange={(e) =>
                            setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, product_name: e.target.value } : x)))
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs bg-white disabled:bg-slate-100"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-500">{t(lang, 'brand')}</label>
                        <input
                          type="text"
                          list="mc-brands-list"
                          value={l.brand_name}
                          onChange={(e) =>
                            setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, brand_name: e.target.value } : x)))
                          }
                          className="w-full px-2 py-1.5 border border-slate-200 rounded text-xs bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-500">Qty</label>
                        <input
                          type="number"
                          min={1}
                          value={l.quantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, quantity: Math.max(1, Number(e.target.value)) } : x))
                            )
                          }
                          className="w-full px-2 py-1.5 border border-slate-200 rounded text-xs bg-white tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-500">Price (PKR)</label>
                        <input
                          type="number"
                          min={0}
                          value={l.unit_price}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, unit_price: Math.max(0, Number(e.target.value)) } : x))
                            )
                          }
                          className="w-full px-2 py-1.5 border border-slate-200 rounded text-xs bg-white tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-end justify-between gap-1 pt-3 sm:pt-0">
                        <select
                          value={l.item_discount_type}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, item_discount_type: e.target.value as 'none' | 'percentage' | 'fixed' } : x
                              )
                            )
                          }
                          className="w-full px-1.5 py-1.5 border border-slate-200 rounded text-[11px] bg-white"
                        >
                          <option value="none">No Disc</option>
                          <option value="percentage">% Off</option>
                          <option value="fixed">PKR Off</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {l.item_discount_type !== 'none' && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-slate-500">Discount Value:</span>
                        <input
                          type="number"
                          min={0}
                          value={l.item_discount_value}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, item_discount_value: Math.max(0, Number(e.target.value)) } : x))
                            )
                          }
                          className="w-28 px-2 py-1 border border-slate-200 rounded text-xs bg-white tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                ))
              )}
              <datalist id="mc-brands-list">
                {brands.map((b) => (
                  <option key={b.id} value={b.name} />
                ))}
              </datalist>
            </div>

            {/* Discount, Tax, Delivery, Payment */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'extraBillDiscount')}</label>
                <div className="flex gap-1.5">
                  <select
                    value={extraDiscType}
                    onChange={(e) => setExtraDiscType(e.target.value as 'none' | 'percentage' | 'fixed')}
                    className="px-2 py-2 border border-slate-200 rounded-lg text-xs bg-white"
                  >
                    <option value="none">{t(lang, 'none')}</option>
                    <option value="percentage">%</option>
                    <option value="fixed">{settings?.currency || 'PKR'}</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    disabled={extraDiscType === 'none'}
                    value={extraDiscVal}
                    onChange={(e) => setExtraDiscVal(Math.max(0, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-sm tabular-nums disabled:bg-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'taxPct')}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={taxPct}
                  onChange={(e) => setTaxPct(Math.max(0, Math.min(100, Number(e.target.value))))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Delivery Charges</label>
                <input
                  type="number"
                  min={0}
                  value={deliveryCharges}
                  onChange={(e) => setDeliveryCharges(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'paymentMethod')}</label>
                <select
                  value="Easypaisa"
                  onChange={() => setPaymentMethod('Easypaisa')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white font-semibold"
                >
                  <option value="Easypaisa">Easypaisa (03028808901 · Hassan Ayoub)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {t(lang, 'amountReceived')} (Auto full if blank)
                </label>
                <input
                  type="number"
                  min={0}
                  max={billCalculations.finalPayable}
                  value={amountReceived}
                  onChange={(e) => setAmountReceived(e.target.value)}
                  placeholder={String(billCalculations.finalPayable)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
                />
              </div>
              <div className="bg-slate-900 text-white rounded-xl p-3 flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400">{t(lang, 'finalPayable')}</div>
                  <div className="text-lg font-bold text-amber-400 tabular-nums">
                    {formatMoneyWithCurrency(billCalculations.finalPayable, settings?.currency || 'PKR')}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">Remaining Balance</div>
                  <div className="text-sm font-bold text-rose-300 tabular-nums">
                    {formatMoneyWithCurrency(billCalculations.remaining, settings?.currency || 'PKR')}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'notes')}</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'termsConditions')}</label>
                <textarea
                  rows={2}
                  value={terms}
                  onChange={(e) => setTerms(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => void downloadInvoicePDF(draftPreviewSale, settings, designCfg.paperSize, designCfg)}
                disabled={lines.length === 0}
                className="px-4 py-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Preview PDF ({designCfg.paperSize.toUpperCase()})
              </button>
              <button
                type="submit"
                disabled={savingBill}
                className="px-5 py-2.5 rounded-lg bg-slate-900 text-amber-400 text-xs font-bold hover:bg-slate-800 disabled:opacity-60"
              >
                {savingBill ? t(lang, 'loading') : editingSaleId ? 'Update Invoice & Sync Ledger' : 'Save Invoice & Generate Bill'}
              </button>
            </div>
          </form>

          {/* Live Invoice Preview Pane */}
          <div className="xl:col-span-5 space-y-2 sticky top-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                {t(lang, 'invoicePreview')} ({designCfg.paperSize.toUpperCase()})
              </span>
            </div>
            <InvoiceVisualCard sale={draftPreviewSale} settings={settings} config={designCfg} lang={lang} />
          </div>
        </div>
      )}

      {/* TAB 3: INVOICE DESIGN CUSTOMIZATION */}
      {tab === 'customize' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleSaveDesignSettings} className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-xs">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-base">{t(lang, 'customizeBill')}</h3>
              <p className="text-xs text-slate-500">
                Customize company branding, colors, fonts, templates, paper size (A4 / A5 / 80mm Thermal), and fields.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Business / Shop Name *</label>
                <input
                  type="text"
                  value={designShopName}
                  onChange={(e) => setDesignShopName(e.target.value)}
                  placeholder="e.g. Imran Garments"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Unique Business Shop Code</label>
                <input
                  type="text"
                  value={designBusinessCode}
                  onChange={(e) => setDesignBusinessCode(e.target.value)}
                  placeholder="e.g. IG-001 or ACH-002"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Shop Owner Name (Printed on Bills)</label>
                <input
                  type="text"
                  value={designOwnerName}
                  onChange={(e) => setDesignOwnerName(e.target.value)}
                  placeholder="Owner Full Name"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Invoice Title</label>
                <input
                  type="text"
                  value={designCfg.invoiceTitle}
                  onChange={(e) => setDesignCfg({ ...designCfg, invoiceTitle: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Seller City</label>
                <input
                  type="text"
                  value={designCity}
                  onChange={(e) => setDesignCity(e.target.value)}
                  placeholder="e.g. Mianwali / Lahore / Karachi"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Area &amp; Province / State</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={designArea}
                    onChange={(e) => setDesignArea(e.target.value)}
                    placeholder="Area / Bazaar"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    value={designProvince}
                    onChange={(e) => setDesignProvince(e.target.value)}
                    placeholder="Province"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Phone / Contact</label>
                <input
                  type="text"
                  value={designPhone}
                  onChange={(e) => setDesignPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Address</label>
                <input
                  type="text"
                  value={designAddress}
                  onChange={(e) => setDesignAddress(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer hover:bg-slate-200">
                <Upload className="w-3.5 h-3.5 text-amber-600" />
                {t(lang, 'uploadLogo')}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleLogoFileChange(e, setDesignLogo)} />
              </label>
              {designLogo && (
                <img src={designLogo} alt="Shop Logo" className="w-10 h-10 rounded-lg object-cover border border-slate-200" />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Invoice Template</label>
              <div className="grid grid-cols-2 gap-2">
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setDesignCfg({ ...designCfg, template: tpl.id })}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      designCfg.template === tpl.id
                        ? 'border-amber-500 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className={`text-xs font-bold ${designCfg.template === tpl.id ? 'text-amber-400' : ''}`}>
                      {tpl.label}
                    </div>
                    <div className="text-[10px] opacity-75 mt-0.5">{tpl.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'paperSize')}</label>
                <select
                  value={normalizePaperSize(designCfg.paperSize)}
                  onChange={(e) =>
                    setDesignCfg({ ...designCfg, paperSize: e.target.value as PaperSize })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  {PAPER_SIZE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Font Style</label>
                <select
                  value={designCfg.fontStyle}
                  onChange={(e) =>
                    setDesignCfg({ ...designCfg, fontStyle: e.target.value as 'helvetica' | 'times' | 'courier' })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="helvetica">Modern Sans (Helvetica)</option>
                  <option value="times">Classic Editorial (Times)</option>
                  <option value="courier">Receipt Mono (Courier)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Default Tax %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={designCfg.defaultTaxPct}
                  onChange={(e) => setDesignCfg({ ...designCfg, defaultTaxPct: Math.max(0, Number(e.target.value)) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Primary Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={designCfg.primaryColor}
                    onChange={(e) => setDesignCfg({ ...designCfg, primaryColor: e.target.value })}
                    className="w-10 h-9 rounded border border-slate-200 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-600">{designCfg.primaryColor}</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Accent Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={designCfg.accentColor}
                    onChange={(e) => setDesignCfg({ ...designCfg, accentColor: e.target.value })}
                    className="w-10 h-9 rounded border border-slate-200 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-600">{designCfg.accentColor}</span>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Visible Invoice Fields</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {(
                  [
                    ['showLogo', 'Company Logo'],
                    ['showBrand', 'Brand Column'],
                    ['showQuality', 'Fabric / Quality'],
                    ['showColorSize', 'Color & Size'],
                    ['showTax', 'Tax Row'],
                    ['showDiscountBreakdown', 'Discount Breakdown'],
                    ['showCustomerPhone', 'Customer Phone'],
                    ['showEmployeeName', 'Salesperson Name'],
                    ['showTerms', 'Terms & Conditions'],
                    ['showBalanceSummary', 'Balance & Recovery'],
                    ['showSignatures', 'Signature Lines'],
                    ['showDeliveryCharges', 'Delivery Charges'],
                    ['showCityAndCodes', 'City & Shop Codes'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={designCfg[key] !== false}
                      onChange={(e) => setDesignCfg({ ...designCfg, [key]: e.target.checked })}
                    />
                    <span className="text-slate-700 font-medium">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'termsConditions')}</label>
              <textarea
                rows={2}
                value={designCfg.termsText}
                onChange={(e) => setDesignCfg({ ...designCfg, termsText: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Thank You / Footer Message</label>
              <input
                type="text"
                value={designCfg.thankYouMessage ?? designCfg.footerMessage}
                onChange={(e) =>
                  setDesignCfg({
                    ...designCfg,
                    footerMessage: e.target.value,
                    thankYouMessage: e.target.value,
                  })
                }
                placeholder="THANK YOU FOR SHOPPING!"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDesignCfg({ ...DEFAULT_INVOICE_DESIGN_CLIENT })}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Reset Default
              </button>
              {isAdmin ? (
                <button
                  type="submit"
                  disabled={savingDesign}
                  className="px-5 py-2 rounded-lg bg-slate-900 text-amber-400 text-xs font-bold hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingDesign ? t(lang, 'loading') : 'Save Design Settings'}
                </button>
              ) : (
                <span className="text-xs text-slate-500 self-center">Only Admin can save global settings.</span>
              )}
            </div>
          </form>

          {/* Live Design Preview */}
          <div className="xl:col-span-6 space-y-2">
            <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Live Template &amp; Paper Preview ({designCfg.paperSize.toUpperCase()})
            </div>
            <InvoiceVisualCard
              sale={designPreviewSampleSale}
              settings={settings}
              config={designCfg}
              lang={lang}
              paperSize={designCfg.paperSize}
            />
          </div>
        </div>
      )}
    </div>

      {/* PREVIEW / PRINT / PDF / WHATSAPP MODAL */}
      {previewModalSale && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-3 sm:p-5 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="bg-slate-100 rounded-2xl border border-slate-300 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden print:max-h-none print:border-0 print:shadow-none print:bg-white">
            <div className="bg-white px-4 py-3 border-b border-slate-200 no-print">
              <InvoicePrintToolbar
                sale={previewModalSale}
                settings={settings}
                currentUser={user}
                paperSize={previewPaper}
                onPaperSizeChange={setPreviewPaper}
                copyType={previewCopyType}
                onCopyTypeChange={setPreviewCopyType}
                showReprintButton
                onReprintClick={async (copy) => {
                  const res = await recordInvoiceReprintInShop(user.shopId, previewModalSale.id, copy, user);
                  if (res) {
                    setPreviewModalSale((prev) =>
                      prev
                        ? {
                            ...prev,
                            reprint_count: res.reprintCount,
                            last_printed_at: res.lastPrintedAt,
                            last_print_copy_type: copy,
                          }
                        : null
                    );
                  }
                }}
                onNotify={(msg, type) => {
                  if (type === 'error') setError(msg);
                  else setNotice(msg);
                }}
                onClose={() => setPreviewModalSale(null)}
              />
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto print:p-0 print:overflow-visible">
              <div className={`print-receipt-root receipt-paper-${previewPaper}`}>
                <InvoiceVisualCard
                  sale={previewModalSale}
                  settings={settings}
                  config={designCfg}
                  lang={lang}
                  paperSize={previewPaper}
                  copyType={previewCopyType}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <MediaCompressionPreviewModal
        isOpen={compModalOpen}
        progress={compProgress}
        result={compResult}
        errorMessageUr={compErrorUr}
        uploadPercent={compUploadPct}
        isUploading={compUploading}
        onConfirmUpload={(res) => void handleConfirmBrandUpload(res)}
        onCancel={closeCompModal}
      />
    </>
  );
};
