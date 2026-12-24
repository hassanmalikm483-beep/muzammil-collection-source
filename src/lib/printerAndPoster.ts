import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { renderQrCanvasDataUrl } from './qrCode';
import { formatUtcToKarachi } from './timePkt';
import type {
  CommissionEntry,
  MarketplaceOrder,
  MarketplaceProductRecord,
  MarketplaceReturnRequest,
  MarketplaceShopProfile,
} from '../types';

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return 'bluetooth' in navigator;
}

/**
 * Formats and sends a 58mm/80mm ESC/POS thermal receipt directly to a paired Bluetooth thermal printer.
 * Returns { ok, message } and cleanly recommends system print if unsupported or user cancels pairing.
 */
export async function printOrderViaBluetoothEscPos(
  order: MarketplaceOrder,
  paperWidth: '58mm' | '80mm' = '80mm'
): Promise<{ ok: boolean; message: string }> {
  if (!isWebBluetoothSupported()) {
    return {
      ok: false,
      message: 'Web Bluetooth is not supported on this browser. Please use Android System Print / Wi-Fi Print or PDF.',
    };
  }

  try {
    const bt = (navigator as unknown as {
      bluetooth: {
        requestDevice: (opts: Record<string, unknown>) => Promise<{
          gatt?: {
            connect: () => Promise<{
              getPrimaryServices: () => Promise<
                Array<{
                  getCharacteristics: () => Promise<
                    Array<{
                      properties: { write?: boolean; writeWithoutResponse?: boolean };
                      writeValue: (data: BufferSource) => Promise<void>;
                    }>
                  >;
                }>
              >;
            }>;
          };
        }>;
      };
    }).bluetooth;

    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: [
        '000018f0-0000-1000-8000-00805f9b34fb',
        'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
      ],
    });

    const server = await device.gatt?.connect();
    if (!server) {
      throw new Error('Could not connect to Bluetooth printer GATT server.');
    }

    const services = await server.getPrimaryServices();
    let writableChar: {
      properties: { write?: boolean; writeWithoutResponse?: boolean };
      writeValue: (data: BufferSource) => Promise<void>;
    } | null = null;

    for (const svc of services) {
      const chars = await svc.getCharacteristics();
      const found = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      if (found) {
        writableChar = found;
        break;
      }
    }

    if (!writableChar) {
      throw new Error('No writable ESC/POS characteristic found on selected Bluetooth device.');
    }

    const cols = paperWidth === '58mm' ? 32 : 42;
    const hr = '-'.repeat(cols);
    const pkt = formatUtcToKarachi(order.createdAtUtc);
    const lines = [
      '\x1B\x40', // ESC @ reset
      '\x1B\x61\x01', // center
      `${order.shopName.toUpperCase()}\n`,
      `MUZAMMIL COLLECTION MARKETPLACE\n`,
      `Order: ${order.orderNumber}\n`,
      `${pkt.pktDisplay}\n`,
      `${hr}\n`,
      '\x1B\x61\x00', // left
      `Customer: ${order.customerName}\n`,
      `Phone: ${order.customerPhone}\n`,
      `Mode: ${order.fulfillmentType.toUpperCase()} | ${order.paymentMethod}\n`,
      `${hr}\n`,
      ...order.items.map(
        (it) =>
          `${it.productName.slice(0, cols - 2)}\n  ${it.quantity} x ${it.discountedUnitPrice} = Rs ${Math.round(
            it.lineFinalTotal
          )}\n`
      ),
      `${hr}\n`,
      `Clothing Total: Rs ${Math.round(order.discountedClothingTotal)}\n`,
      `Delivery Fee:   Rs ${Math.round(order.deliveryChargePkr)}\n`,
      `GRAND TOTAL:    Rs ${Math.round(order.grandTotalPayable)}\n`,
      `${hr}\n`,
      '\x1B\x61\x01',
      'Thank you for shopping!\n',
      'Created by Malik Hassan Ayub\n\n\n\n',
    ];

    const payload = new TextEncoder().encode(lines.join(''));
    const chunkSize = 180;
    for (let i = 0; i < payload.length; i += chunkSize) {
      const slice = payload.slice(i, i + chunkSize);
      await writableChar.writeValue(slice);
    }

    return { ok: true, message: 'Receipt sent to Bluetooth thermal printer.' };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? `${err.message} (You can use System / Wi-Fi Print or PDF anytime.)`
          : 'Bluetooth printer unavailable. Use System Print / PDF.',
    };
  }
}

export function downloadMarketplaceOrderPdf(order: MarketplaceOrder): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pkt = formatUtcToKarachi(order.createdAtUtc);

  doc.setFillColor(8, 10, 15);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(214, 175, 55);
  doc.setFontSize(17);
  doc.setFont('helvetica', 'bold');
  doc.text(order.shopName.toUpperCase(), 14, 14);
  doc.setFontSize(9);
  doc.setTextColor(226, 232, 240);
  doc.text(`MUZAMMIL COLLECTION MARKETPLACE · SHOP ID: ${order.shopCode}`, 14, 21);
  doc.text(`ORDER INVOICE: ${order.orderNumber}`, 196, 14, { align: 'right' });
  doc.text(`Status: ${order.status}`, 196, 21, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`Customer: ${order.customerName}`, 14, 42);
  doc.text(`Phone: ${order.customerPhone}`, 14, 48);
  doc.text(`Date (PKT): ${pkt.pktDisplay}`, 14, 54);
  doc.text(
    `Fulfillment: ${order.fulfillmentType === 'pickup' ? 'Shop Pickup' : 'Home Delivery'}`,
    120,
    42
  );
  doc.text(`Payment: ${order.paymentMethod} (${order.paymentVerificationStatus})`, 120, 48);
  if (order.deliveryAddress?.streetAddress) {
    doc.text(
      `Address: ${order.deliveryAddress.streetAddress}, ${order.deliveryAddress.city}`.slice(0, 62),
      120,
      54
    );
  }

  autoTable(doc, {
    startY: 62,
    head: [['#', 'Item & Variant', 'Qty', 'Price', 'Total (PKR)']],
    body: order.items.map((it, i) => [
      String(i + 1),
      `${it.productName}${it.color || it.size ? ` (${[it.color, it.size].filter(Boolean).join(' / ')})` : ''}`,
      String(it.quantity),
      `Rs ${it.discountedUnitPrice.toLocaleString('en-PK')}`,
      `Rs ${it.lineFinalTotal.toLocaleString('en-PK')}`,
    ]),
    styles: { fontSize: 9 },
    headStyles: { fillColor: [16, 24, 45], textColor: [214, 175, 55] },
  });

  const endY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 110) + 8;
  doc.setFontSize(10);
  doc.text(`Subtotal Before Offers: Rs ${order.clothingSubtotalBeforeOffer.toLocaleString('en-PK')}`, 130, endY);
  doc.text(`Offer / Coupon Discount: -Rs ${order.offerDiscountAmount.toLocaleString('en-PK')}`, 130, endY + 6);
  doc.text(`Clothing Net Total: Rs ${order.discountedClothingTotal.toLocaleString('en-PK')}`, 130, endY + 12);
  doc.text(`Delivery Fee: Rs ${order.deliveryChargePkr.toLocaleString('en-PK')}`, 130, endY + 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`GRAND TOTAL: Rs ${order.grandTotalPayable.toLocaleString('en-PK')}`, 130, endY + 26);

  // Embedded verification QR
  const orderLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?shop=${encodeURIComponent(order.shopCode)}&order=${encodeURIComponent(order.orderNumber)}`
      : order.orderNumber;
  const qrDataUrl = renderQrCanvasDataUrl(orderLink, 140);
  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', 14, endY, 28, 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Scan to view shop & track order', 14, endY + 32);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('MUZAMMIL COLLECTION · Created by Malik Hassan Ayub', 105, 287, { align: 'center' });

  doc.save(`${order.orderNumber}.pdf`);
}

export function downloadReturnReceiptPdf(ret: MarketplaceReturnRequest): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  doc.setFillColor(16, 24, 45);
  doc.rect(0, 0, 148, 24, 'F');
  doc.setTextColor(214, 175, 55);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`${ret.shopName} — ${ret.type.toUpperCase()} SLIP`, 10, 12);
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text(`${ret.returnNumber} · Order ${ret.orderNumber} · Status: ${ret.status}`, 10, 18);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.text(`Customer: ${ret.customerName} (${ret.customerPhone})`, 10, 32);
  doc.text(`Reason: ${ret.reason}`, 10, 38);

  autoTable(doc, {
    startY: 44,
    head: [['Item', 'Qty', 'Value (PKR)']],
    body: ret.items.map((it) => [
      it.productName,
      String(it.quantity),
      `Rs ${Math.round(it.unitFinalPrice * it.quantity).toLocaleString('en-PK')}`,
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [16, 24, 45], textColor: [214, 175, 55] },
  });

  const endY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 80) + 8;
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Requested Refund: Rs ${ret.requestedRefundAmountPkr.toLocaleString('en-PK')} | Approved: Rs ${Number(
      ret.approvedRefundAmountPkr ?? 0
    ).toLocaleString('en-PK')}`,
    10,
    endY
  );
  doc.save(`${ret.returnNumber}.pdf`);
}

export function downloadCommissionReportPdf(
  entries: CommissionEntry[],
  title = 'MUZAMMIL COLLECTION — 2% Commission Report'
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFillColor(8, 10, 15);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(214, 175, 55);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 14, 12);
  doc.setFontSize(9);
  doc.setTextColor(226, 232, 240);
  doc.text(`Total Entries: ${entries.length} · Rate: Fixed 2% on Discounted Clothing Total (Excl. Delivery)`, 14, 19);

  autoTable(doc, {
    startY: 30,
    head: [['Order #', 'Shop', 'Delivered Date', 'Clothing Net', 'Delivery Excl.', '2% Gross', 'Refund Adj.', 'Net Payable', 'Status']],
    body: entries.map((e) => [
      e.orderNumber,
      `${e.shopName} (${e.shopCode})`,
      e.deliveredAtUtc.slice(0, 10),
      `Rs ${e.discountedClothingSubtotal.toLocaleString('en-PK')}`,
      `Rs ${e.deliveryChargeExcluded.toLocaleString('en-PK')}`,
      `Rs ${e.grossCommissionPkr.toLocaleString('en-PK')}`,
      `-Rs ${e.refundCommissionAdjustmentPkr.toLocaleString('en-PK')}`,
      `Rs ${e.netCommissionPayablePkr.toLocaleString('en-PK')}`,
      e.status.toUpperCase(),
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [16, 24, 45], textColor: [214, 175, 55] },
  });

  doc.save(`mc-commission-report-${new Date().toISOString().slice(0, 10)}.pdf`);
}

function loadImageCors(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates a high-resolution 1080x1350 PNG Promotional Poster for WhatsApp, Facebook, Instagram & TikTok sharing.
 */
export async function generatePromotionalPosterPng(input: {
  shop: Pick<MarketplaceShopProfile, 'name' | 'shopCode' | 'city' | 'phone' | 'logoUrl'>;
  product?: Pick<MarketplaceProductRecord, 'name' | 'category' | 'color' | 'size' | 'finalSellingPrice' | 'regularSellingPrice' | 'imageUrl' | 'photos'>;
  offerBadge?: string;
  headline?: string;
  shareUrl: string;
}): Promise<string> {
  if (typeof document === 'undefined') return '';
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Luxury Deep Navy-Black Background
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#080A0F');
  grad.addColorStop(0.5, '#10182D');
  grad.addColorStop(1, '#080A0F');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle Gold Border Frame
  ctx.strokeStyle = '#D6AF37';
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  // Top Header Banner
  ctx.fillStyle = '#D6AF37';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(input.shop.name.toUpperCase(), W / 2, 108);

  ctx.fillStyle = '#E8D595';
  ctx.font = '600 22px sans-serif';
  ctx.fillText(
    `${input.shop.city || 'Pakistan'}  ·  ${input.shop.shopCode}  ·  ${input.shop.phone || ''}`,
    W / 2,
    148
  );

  // Offer Badge if present
  if (input.offerBadge || input.headline) {
    ctx.fillStyle = '#D6AF37';
    ctx.fillRect(140, 178, W - 280, 56);
    ctx.fillStyle = '#080A0F';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText((input.offerBadge || input.headline || 'NEW ARRIVAL').slice(0, 40), W / 2, 215);
  }

  // Product / Shop Hero Photo Card
  const photoUrl =
    input.product?.photos?.find((p) => p.isCover)?.url ||
    input.product?.imageUrl ||
    input.shop.logoUrl ||
    '/logo-192.webp';
  const heroImg = await loadImageCors(photoUrl);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(90, 260, W - 180, 620);
  if (heroImg) {
    const scale = Math.min((W - 220) / heroImg.width, 580 / heroImg.height);
    const dw = heroImg.width * scale;
    const dh = heroImg.height * scale;
    ctx.drawImage(heroImg, (W - dw) / 2, 280 + (580 - dh) / 2, dw, dh);
  }

  // Bottom Details & Price
  ctx.textAlign = 'left';
  if (input.product) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText(input.product.name.slice(0, 34), 90, 955);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 24px sans-serif';
    const meta = [input.product.category, input.product.color, input.product.size].filter(Boolean).join(' · ');
    ctx.fillText(meta.slice(0, 48), 90, 998);

    ctx.fillStyle = '#D6AF37';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(`Rs. ${input.product.finalSellingPrice.toLocaleString('en-PK')}`, 90, 1072);

    if (input.product.regularSellingPrice > input.product.finalSellingPrice) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 26px sans-serif';
      ctx.fillText(`Was Rs. ${input.product.regularSellingPrice.toLocaleString('en-PK')}`, 90, 1112);
    }
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.fillText((input.headline || 'Explore Our Clothing Collection').slice(0, 34), 90, 975);
    ctx.fillStyle = '#D6AF37';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('Order Online · Home Delivery & Store Pickup', 90, 1030);
  }

  // Embedded Scannable QR Code bottom-right
  const qrUrl = renderQrCanvasDataUrl(input.shareUrl, 240);
  if (qrUrl) {
    const qrImg = await loadImageCors(qrUrl);
    if (qrImg) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(W - 310, 920, 220, 220);
      ctx.drawImage(qrImg, W - 300, 930, 200, 200);
      ctx.fillStyle = '#E8D595';
      ctx.font = '600 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SCAN TO ORDER', W - 200, 1168);
    }
  }

  // Footer Credit
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 20px sans-serif';
  ctx.fillText(input.shareUrl.slice(0, 72), W / 2, 1240);
  ctx.fillStyle = '#D6AF37';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('MUZAMMIL COLLECTION MARKETPLACE · Created by Malik Hassan Ayub', W / 2, 1288);

  return canvas.toDataURL('image/png');
}

export function buildWhatsAppShareUrl(text: string, phoneNumber?: string): string {
  const digits = String(phoneNumber || '').replace(/\D/g, '');
  const encoded = encodeURIComponent(text);
  if (digits.length >= 10) {
    const normalized = digits.startsWith('0') && digits.length === 11 ? `92${digits.slice(1)}` : digits;
    return `https://wa.me/${normalized}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
