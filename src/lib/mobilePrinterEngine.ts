import { generateQrMatrix } from './qrCode';
import type { InvoiceCopyType, PaperSize, Sale, ShopSettings } from '../types';
import { formatDDMMYYYY } from './dateUtils';
import { formatProductColorSummary } from './colorMaster';

export type PrinterConnectionType =
  | 'bluetooth_ble'
  | 'web_usb'
  | 'android_print_service'
  | 'system_print'
  | 'pdf_fallback';

export type PrinterColorMode = 'monochrome' | 'color';

export type PrinterBrandAdapterId =
  | 'speedx_mobile'
  | 'generic_escpos_bt'
  | 'usb_escpos'
  | 'android_system_print';

export interface MobilePrinterAdapterProfile {
  id: PrinterBrandAdapterId;
  brand: string;
  modelLabel: string;
  description: string;
  supportedConnections: PrinterConnectionType[];
  supportedPaperWidths: PaperSize[];
  commandLanguage: 'ESC/POS' | 'OS Print Spooler';
  /** True only when the target device class can genuinely print color. Never true for thermal rolls. */
  supportsColor: boolean;
  defaultColorMode: PrinterColorMode;
  honestCapabilityNote: string;
}

export interface ConnectedPrinterState {
  adapterId: PrinterBrandAdapterId;
  deviceName: string;
  connectionType: PrinterConnectionType;
  paperWidth: PaperSize;
  colorMode: PrinterColorMode;
  connectedAtUtc: string;
  /** Real GATT or USB endpoint metadata discovered on connect (never fabricated). */
  transportDetail: string;
  isLiveHardware: boolean;
  disconnect?: () => void;
}

export interface PrinterEnvironmentCapabilities {
  webBluetoothAvailable: boolean;
  webUsbAvailable: boolean;
  systemPrintAvailable: boolean;
  sharePdfAvailable: boolean;
  isAndroid: boolean;
  isSecureContext: boolean;
  notes: string[];
}

export const PRINTER_ADAPTER_REGISTRY: MobilePrinterAdapterProfile[] = [
  {
    id: 'speedx_mobile',
    brand: 'SpeedX Technologies',
    modelLabel: 'SpeedX Mobile Printer (58mm / 80mm Thermal)',
    description:
      'Portable Bluetooth/USB thermal receipt printer profile compatible with standard ESC/POS text & QR commands. Monochrome black-and-white only.',
    supportedConnections: ['bluetooth_ble', 'web_usb', 'android_print_service', 'pdf_fallback'],
    supportedPaperWidths: ['58mm', '80mm'],
    commandLanguage: 'ESC/POS',
    supportsColor: false,
    defaultColorMode: 'monochrome',
    honestCapabilityNote:
      'Thermal printers print monochrome black & white only (color printing is disabled). Command language and BLE/USB endpoints are verified when the printer is actually paired; classic Bluetooth SPP requires an Android Print Service/bridge app (such as RawBT) if Web Bluetooth does not list the device.',
  },
  {
    id: 'generic_escpos_bt',
    brand: 'Generic ESC/POS',
    modelLabel: 'Bluetooth Thermal Printer (58mm / 80mm)',
    description:
      'Standard BLE GATT thermal receipt printers supporting ESC/POS formatting and raster/QR code printing.',
    supportedConnections: ['bluetooth_ble', 'android_print_service', 'pdf_fallback'],
    supportedPaperWidths: ['58mm', '80mm'],
    commandLanguage: 'ESC/POS',
    supportsColor: false,
    defaultColorMode: 'monochrome',
    honestCapabilityNote:
      'Supports monochrome black & white only. Actual writable GATT service/characteristic is probed on connection; if pairing is unavailable in this browser, use Android Print Service or PDF fallback.',
  },
  {
    id: 'usb_escpos',
    brand: 'USB Thermal / Mobile',
    modelLabel: 'USB ESC/POS Receipt Printer (58mm / 80mm)',
    description:
      'Direct WebUSB connection where permitted by browser/Android OS, otherwise routes through OS System Print or PDF.',
    supportedConnections: ['web_usb', 'system_print', 'pdf_fallback'],
    supportedPaperWidths: ['58mm', '80mm'],
    commandLanguage: 'ESC/POS',
    supportsColor: false,
    defaultColorMode: 'monochrome',
    honestCapabilityNote:
      'Monochrome black & white thermal printing only. WebUSB requires HTTPS and user permission (Chromium/Android). Windows/macOS USB drivers work best via System Print.',
  },
  {
    id: 'android_system_print',
    brand: 'System / Android Print',
    modelLabel: 'Android Print Service / Wi-Fi / Office Printer (58mm–A3)',
    description:
      'Uses the device OS print spooler to support SpeedX Android plugins, Wi-Fi/USB thermal rolls, and A5/A4/A3/A2/A1/A0 inkjet or laser printers.',
    supportedConnections: ['android_print_service', 'system_print', 'pdf_fallback'],
    supportedPaperWidths: ['58mm', '80mm', 'a5', 'a4', 'a3', 'a2', 'a1', 'a0'],
    commandLanguage: 'OS Print Spooler',
    supportsColor: true,
    defaultColorMode: 'monochrome',
    honestCapabilityNote:
      'Color printing is enabled ONLY when an A5/A4/A3 color-capable office/system printer is selected in the OS dialog. Do not select color mode for monochrome thermal printers.',
  },
];

export const SAVED_PRINTER_PREF_KEY = 'mc_selected_printer_pref_v1';

export interface SavedPrinterPreference {
  adapterId: PrinterBrandAdapterId;
  paperWidth: PaperSize;
  colorMode: PrinterColorMode;
  customLabel?: string;
}

export function getPrinterAdapter(id: PrinterBrandAdapterId): MobilePrinterAdapterProfile {
  return PRINTER_ADAPTER_REGISTRY.find((p) => p.id === id) || PRINTER_ADAPTER_REGISTRY[0];
}

export function enforceSupportedColorMode(
  adapterId: PrinterBrandAdapterId,
  paperWidth: PaperSize,
  requested: PrinterColorMode
): PrinterColorMode {
  const adapter = getPrinterAdapter(adapterId);
  const isThermalRoll = paperWidth === '58mm' || paperWidth === '80mm' || paperWidth === 'thermal';
  if (!adapter.supportsColor || isThermalRoll) {
    return 'monochrome';
  }
  return requested === 'color' ? 'color' : 'monochrome';
}

export function loadSavedPrinterPreference(): SavedPrinterPreference {
  if (typeof window === 'undefined') {
    return { adapterId: 'speedx_mobile', paperWidth: '58mm', colorMode: 'monochrome' };
  }
  try {
    const raw = window.localStorage.getItem(SAVED_PRINTER_PREF_KEY);
    if (!raw) return { adapterId: 'speedx_mobile', paperWidth: '58mm', colorMode: 'monochrome' };
    const parsed = JSON.parse(raw) as Partial<SavedPrinterPreference>;
    const adapter = getPrinterAdapter((parsed.adapterId as PrinterBrandAdapterId) || 'speedx_mobile');
    const paperWidth = (parsed.paperWidth && adapter.supportedPaperWidths.includes(parsed.paperWidth)
      ? parsed.paperWidth
      : adapter.supportedPaperWidths[0]) as PaperSize;
    const colorMode = enforceSupportedColorMode(
      adapter.id,
      paperWidth,
      parsed.colorMode === 'color' ? 'color' : 'monochrome'
    );
    return {
      adapterId: adapter.id,
      paperWidth,
      colorMode,
      customLabel: typeof parsed.customLabel === 'string' ? parsed.customLabel.slice(0, 60) : undefined,
    };
  } catch {
    return { adapterId: 'speedx_mobile', paperWidth: '58mm', colorMode: 'monochrome' };
  }
}

export function savePrinterPreference(pref: SavedPrinterPreference): void {
  if (typeof window === 'undefined') return;
  try {
    const safePref: SavedPrinterPreference = {
      ...pref,
      colorMode: enforceSupportedColorMode(pref.adapterId, pref.paperWidth, pref.colorMode),
    };
    window.localStorage.setItem(SAVED_PRINTER_PREF_KEY, JSON.stringify(safePref));
  } catch {
    // Ignore storage quota errors
  }
}

export function detectPrinterEnvironmentCapabilities(): PrinterEnvironmentCapabilities {
  const isBrowser = typeof window !== 'undefined' && typeof navigator !== 'undefined';
  const ua = isBrowser ? navigator.userAgent || '' : '';
  const isAndroid = /android/i.test(ua);
  const isSecureContext = isBrowser ? Boolean(window.isSecureContext) : false;
  const webBluetoothAvailable = isBrowser && isSecureContext && 'bluetooth' in navigator;
  const webUsbAvailable = isBrowser && isSecureContext && 'usb' in navigator;
  const systemPrintAvailable = isBrowser && typeof window.print === 'function';
  const sharePdfAvailable = isBrowser && typeof navigator.share === 'function';

  const notes: string[] = [];
  if (!isSecureContext && isBrowser) {
    notes.push('HTTPS is required for direct Web Bluetooth and WebUSB connections.');
  }
  if (!webBluetoothAvailable) {
    notes.push('Web Bluetooth is not available in this browser; use Android Print Service or PDF fallback.');
  } else {
    notes.push('Web Bluetooth (BLE GATT) is available. Note: classic Bluetooth SPP printers need an Android Print Service bridge.');
  }
  if (!webUsbAvailable) {
    notes.push('WebUSB is unavailable here; connect USB printers via OS/Android System Print or PDF.');
  }
  if (isAndroid) {
    notes.push('Android detected: you can pair SpeedX or any thermal printer with RawBT / manufacturer Print Service for Share PDF printing.');
  }
  return {
    webBluetoothAvailable,
    webUsbAvailable,
    systemPrintAvailable,
    sharePdfAvailable,
    isAndroid,
    isSecureContext,
    notes,
  };
}

// ── Real ESC/POS Binary Command Builder (Text + Scannable QR Code Raster / GS ( k) ──

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Encodes a scannable ESC/POS QR code using native GS ( k commands (supported by SpeedX & most 58/80mm ESC/POS models).
 */
export function buildEscPosQrBytes(dataText: string, moduleSize = 5): Uint8Array {
  const encoder = new TextEncoder();
  const data = encoder.encode((dataText || '').slice(0, 220));
  const storeLen = data.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;
  const clampedSize = Math.max(3, Math.min(8, Math.round(moduleSize)));

  // Model 2, Module Size, EC Level M, Store data, Print QR
  return concatBytes([
    new Uint8Array([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]),
    new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, clampedSize]),
    new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]),
    new Uint8Array([0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]),
    data,
    new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]),
  ]);
}

/**
 * Fallback GS v 0 raster bitmap QR for older thermal printers that ignore GS ( k QR commands.
 */
export function buildEscPosQrRasterBytes(dataText: string, scale = 4): Uint8Array | null {
  try {
    const { size, modules } = generateQrMatrix(dataText);
    const quiet = 2;
    const totalMods = size + quiet * 2;
    const px = totalMods * scale;
    const bytesPerRow = Math.ceil(px / 8);
    const bitmap = new Uint8Array(bytesPerRow * px);

    for (let y = 0; y < px; y++) {
      const mr = Math.floor(y / scale) - quiet;
      for (let x = 0; x < px; x++) {
        const mc = Math.floor(x / scale) - quiet;
        const dark = mr >= 0 && mr < size && mc >= 0 && mc < size && modules[mr][mc];
        if (dark) {
          bitmap[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }

    const xL = bytesPerRow & 0xff;
    const xH = (bytesPerRow >> 8) & 0xff;
    const yL = px & 0xff;
    const yH = (px >> 8) & 0xff;
    return concatBytes([new Uint8Array([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]), bitmap]);
  } catch {
    return null;
  }
}

function fitTwoCols(left: string, right: string, cols: number): string {
  const maxLeft = Math.max(4, cols - right.length - 1);
  const cleanLeft = left.slice(0, maxLeft);
  const gap = Math.max(1, cols - cleanLeft.length - right.length);
  return `${cleanLeft}${' '.repeat(gap)}${right}\n`;
}

export function buildEscPosSaleReceipt(params: {
  sale: Sale;
  settings: ShopSettings | null;
  paperWidth: '58mm' | '80mm';
  copyType: InvoiceCopyType;
  verificationUrl: string;
  verificationCode: string;
  useRasterQrFallback?: boolean;
}): Uint8Array {
  const { sale, settings, paperWidth, copyType, verificationUrl, verificationCode, useRasterQrFallback } = params;
  const cols = paperWidth === '58mm' ? 32 : 42;
  const hr = '-'.repeat(cols);
  const shopName = (sale.seller_shop_name || sale.custom_company_name || settings?.shop_name || 'MUZAMMIL COLLECTION').toUpperCase();
  const phone = sale.seller_phone || settings?.shop_phone || '';
  const address = sale.seller_address || settings?.shop_address || '';
  const cur = sale.currency || settings?.currency || 'PKR';
  const enc = new TextEncoder();

  const textLines: string[] = [
    `${shopName}\n`,
    sale.seller_shop_code ? `Shop Code: ${sale.seller_shop_code}\n` : '',
    address ? `${address.slice(0, cols)}\n` : '',
    phone ? `Tel: ${phone}\n` : '',
    `[ ${copyType} ]\n`,
    `${hr}\n`,
  ];

  const bodyLines: string[] = [
    `Invoice: ${sale.invoice_number}\n`,
    `Date: ${formatDDMMYYYY(sale.tx_date)} ${sale.tx_time} PKT\n`,
    `Customer: ${(sale.customer_name || 'Walk-in Customer').slice(0, cols - 10)}\n`,
    `Staff: ${(sale.employee_name || 'Staff').slice(0, cols - 7)}\n`,
    `${hr}\n`,
    fitTwoCols('Item', 'Amt', cols),
    `${hr}\n`,
  ];

  for (const it of sale.items) {
    const colorTxt = formatProductColorSummary(it.color, it.secondary_colors, it.color_shade, it.color_pattern);
    const meta = [it.size, colorTxt].filter(Boolean).join('/');
    bodyLines.push(`${(it.product_name || 'Item').slice(0, cols)}\n`);
    if (meta) bodyLines.push(`  ${meta.slice(0, cols - 2)}\n`);
    const qtyRate = `${it.quantity} x ${Math.round(it.regular_price)}`;
    const amtStr = `${Math.round(it.line_total)} ${cur}`;
    bodyLines.push(fitTwoCols(`  ${qtyRate}`, amtStr, cols));
  }

  bodyLines.push(`${hr}\n`);
  bodyLines.push(fitTwoCols('Subtotal:', `${Math.round(sale.original_subtotal)} ${cur}`, cols));
  if (sale.total_discount > 0) {
    bodyLines.push(fitTwoCols('Discount:', `-${Math.round(sale.total_discount)} ${cur}`, cols));
  }
  if (Number(sale.delivery_charges || 0) > 0) {
    bodyLines.push(fitTwoCols('Delivery:', `${Math.round(Number(sale.delivery_charges || 0))} ${cur}`, cols));
  }
  bodyLines.push(fitTwoCols('TOTAL:', `${Math.round(sale.final_payable)} ${cur}`, cols));
  bodyLines.push(fitTwoCols(`Paid (${sale.payment_method}):`, `${Math.round(sale.amount_received)} ${cur}`, cols));
  bodyLines.push(fitTwoCols('Balance:', `${Math.round(sale.remaining_balance)} ${cur}`, cols));
  bodyLines.push(`${hr}\n`);

  const qrBytes = useRasterQrFallback
    ? buildEscPosQrRasterBytes(verificationUrl, paperWidth === '58mm' ? 3 : 4)
    : buildEscPosQrBytes(verificationUrl, paperWidth === '58mm' ? 4 : 5);

  const chunks: Uint8Array[] = [
    new Uint8Array([0x1b, 0x40]), // ESC @ reset
    new Uint8Array([0x1b, 0x61, 0x01]), // center
    new Uint8Array([0x1b, 0x45, 0x01]), // bold on
    enc.encode(textLines[0]),
    new Uint8Array([0x1b, 0x45, 0x00]), // bold off
    enc.encode(textLines.slice(1).join('')),
    new Uint8Array([0x1b, 0x61, 0x00]), // left
    enc.encode(bodyLines.join('')),
    new Uint8Array([0x1b, 0x61, 0x01]), // center QR block
  ];

  if (qrBytes) {
    chunks.push(enc.encode('Scan to Verify Invoice\n'));
    chunks.push(qrBytes);
    chunks.push(enc.encode(`\nRef: ${verificationCode}\n`));
  } else {
    chunks.push(enc.encode(`Verify Ref: ${verificationCode}\n`));
  }

  chunks.push(
    enc.encode(
      `${hr}\nMUZAMMIL COLLECTION\nThank you for shopping!\n\n\n\n`
    )
  );
  chunks.push(new Uint8Array([0x1d, 0x56, 0x42, 0x00])); // partial feed/cut if supported

  return concatBytes(chunks);
}

// ── Live Hardware Connection & Dispatch (BLE GATT + WebUSB) ──

interface WritableBleHandle {
  deviceName: string;
  transportDetail: string;
  writeBytes: (data: Uint8Array) => Promise<void>;
  disconnect: () => void;
}

const KNOWN_PRINTER_GATT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
];

export async function connectBluetoothThermalPrinter(): Promise<WritableBleHandle> {
  if (typeof navigator === 'undefined' || !('bluetooth' in navigator)) {
    throw new Error(
      'Web Bluetooth is not supported in this browser. Use Android Print Service (e.g. RawBT) or Download/Share PDF.'
    );
  }
  const bt = (navigator as unknown as {
    bluetooth: {
      requestDevice: (opts: Record<string, unknown>) => Promise<{
        name?: string;
        gatt?: {
          connected?: boolean;
          disconnect?: () => void;
          connect: () => Promise<{
            getPrimaryServices: () => Promise<
              Array<{
                uuid: string;
                getCharacteristics: () => Promise<
                  Array<{
                    uuid: string;
                    properties: { write?: boolean; writeWithoutResponse?: boolean };
                    writeValue: (data: BufferSource) => Promise<void>;
                    writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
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
    optionalServices: KNOWN_PRINTER_GATT_SERVICES,
  });
  const server = await device.gatt?.connect();
  if (!server) {
    throw new Error('Could not connect to the selected Bluetooth printer GATT server.');
  }

  const services = await server.getPrimaryServices();
  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
    if (writable) {
      const deviceName = device.name?.trim() || 'Paired Bluetooth Thermal Printer';
      return {
        deviceName,
        transportDetail: `BLE GATT · Service ${svc.uuid.slice(0, 8)}… · Char ${writable.uuid.slice(0, 8)}…`,
        writeBytes: async (payload: Uint8Array) => {
          const chunkSize = 160;
          for (let i = 0; i < payload.length; i += chunkSize) {
            const slice = new Uint8Array(payload.slice(i, i + chunkSize));
            if (writable.properties.writeWithoutResponse && typeof writable.writeValueWithoutResponse === 'function') {
              await writable.writeValueWithoutResponse(slice);
            } else {
              await writable.writeValue(slice);
            }
          }
        },
        disconnect: () => {
          try {
            device.gatt?.disconnect?.();
          } catch {
            // Ignore disconnect errors
          }
        },
      };
    }
  }
  try {
    device.gatt?.disconnect?.();
  } catch {
    // Ignore
  }
  throw new Error(
    'Selected Bluetooth device has no writable BLE ESC/POS characteristic. If your SpeedX printer uses classic Bluetooth SPP, connect via Android Print Service / RawBT or Share PDF.'
  );
}

interface UsbDeviceLike {
  productName?: string;
  manufacturerName?: string;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (num: number) => Promise<void>;
  claimInterface: (num: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status?: string }>;
  configuration?: {
    configurationValue: number;
    interfaces: Array<{
      interfaceNumber: number;
      alternates: Array<{
        endpoints: Array<{ direction: string; endpointNumber: number; type: string }>;
      }>;
    }>;
  } | null;
}

export async function connectUsbThermalPrinter(): Promise<WritableBleHandle> {
  if (typeof navigator === 'undefined' || !('usb' in navigator)) {
    throw new Error(
      'WebUSB is not supported on this device/browser. Connect your USB printer in OS settings and use System Print or PDF.'
    );
  }
  const usb = (navigator as unknown as {
    usb: { requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike> };
  }).usb;

  const device = await usb.requestDevice({ filters: [] });
  await device.open();
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }
  const iface = device.configuration?.interfaces.find((i) =>
    i.alternates.some((a) => a.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk'))
  );
  if (!iface) {
    await device.close().catch(() => {});
    throw new Error('Selected USB device does not expose a bulk-out printing endpoint.');
  }
  await device.claimInterface(iface.interfaceNumber);
  const endpoint = iface.alternates
    .flatMap((a) => a.endpoints)
    .find((e) => e.direction === 'out' && e.type === 'bulk');
  if (!endpoint) {
    await device.close().catch(() => {});
    throw new Error('No writable USB bulk-out endpoint found.');
  }

  const label = [device.manufacturerName, device.productName].filter(Boolean).join(' ').trim() || 'USB Thermal Printer';
  return {
    deviceName: label,
    transportDetail: `WebUSB · Interface #${iface.interfaceNumber} · EP #${endpoint.endpointNumber}`,
    writeBytes: async (payload: Uint8Array) => {
      const chunkSize = 1024;
      for (let i = 0; i < payload.length; i += chunkSize) {
        const slice = new Uint8Array(payload.slice(i, i + chunkSize));
        await device.transferOut(endpoint.endpointNumber, slice);
      }
    },
    disconnect: () => {
      void device.close().catch(() => {});
    },
  };
}
