import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError, handleSnapshotError } from './firebase';
import { formatUtcToKarachi, getUtcIsoNow, isDateInRange, resolveKarachiDateRange } from './timePkt';
import { removeProductFromMarketplace, syncProductToMarketplace } from './marketplaceOps';
import { deriveInvoiceVerificationId, syncInvoiceVerificationRecord } from './invoiceVerification';
import { sendBilingualOwnerAlert } from './employeePrintAudit';
import type {
  AuditLog,
  Brand,
  CatalogCategoryLevel,
  CatalogCategoryNode,
  CatalogColorItem,
  CatalogProductTemplate,
  ColorShadeTone,
  Customer,
  DashboardData,
  DatePreset,
  DiscountRule,
  EmployeeBillShell,
  ExchangeRecord,
  Expense,
  MarketplaceMediaFile,
  MarketplaceMediaPhoto,
  MarketplaceMediaVideo,
  Payment,
  Product,
  ProductSeason,
  ProductVariant,
  Purchase,
  ReturnRecord,
  ShopDocument,
  Sale,
  SaleItem,
  ShopCatalogPreferences,
  StockMovement,
  Supplier,
  User,
} from '../types';

export function computeFinalSellingPrice(
  regularSellingPrice: number,
  discountType: 'none' | 'percentage' | 'fixed',
  discountAmount: number
): number {
  const reg = Math.max(0, Number(regularSellingPrice) || 0);
  const amt = Math.max(0, Number(discountAmount) || 0);
  if (discountType === 'percentage') {
    return Math.max(0, Number((reg - (reg * Math.min(100, amt)) / 100).toFixed(2)));
  }
  if (discountType === 'fixed') {
    return Math.max(0, Number((reg - Math.min(reg, amt)).toFixed(2)));
  }
  return Number(reg.toFixed(2));
}

export function normalizePhone(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

// ── Real-Time Subscriptions (Scoped Strictly to shopId) ──

export function subscribeShopProducts(
  shopId: string,
  canViewPurchasePrice: boolean,
  onData: (products: Product[]) => void
): Unsubscribe {
  const prodPath = `shops/${shopId}/products`;
  const costPath = `shops/${shopId}/product_costs`;
  let rawProducts: Array<Record<string, unknown>> = [];
  let costMap = new Map<string, { purchasePrice: number; totalPurchaseValue: number }>();

  const emit = () => {
    const merged: Product[] = rawProducts.map((p) => {
      const id = String(p.id);
      const qty = Number(p.quantity || 0);
      const cost = costMap.get(id);
      const purchasePrice = canViewPurchasePrice ? Number(cost?.purchasePrice ?? 0) : 0;
      const totalPurchaseValue = canViewPurchasePrice
        ? Number(cost?.totalPurchaseValue ?? Number((purchasePrice * qty).toFixed(2)))
        : 0;
      return {
        id,
        shopId,
        serial_number: String(p.serialNumber || ''),
        name: String(p.name || ''),
        urdu_name: String(p.urduName || ''),
        catalog_id: String(p.catalogId || ''),
        category: String(p.category || ''),
        subcategory: String(p.subcategory || ''),
        sub_subcategory: String(p.subSubcategory || p.sub_subcategory || ''),
        material: String(p.material || ''),
        brand_name: String(p.brandName || ''),
        quality: String(p.quality || ''),
        product_code: String(p.productCode || ''),
        barcode: String(p.barcode || ''),
        color: String(p.color || ''),
        color_shade: String(p.colorShade || p.color_shade || ''),
        secondary_colors: Array.isArray(p.secondaryColors)
          ? p.secondaryColors.map(String)
          : Array.isArray(p.secondary_colors)
            ? p.secondary_colors.map(String)
            : [],
        color_pattern: String(p.colorPattern || p.color_pattern || ''),
        color_code: String(p.colorCode || p.color_code || ''),
        size: String(p.size || ''),
        design: String(p.design || ''),
        season: (String(p.season || '') || 'All Season') as ProductSeason,
        gender_audience: (p.genderAudience as Product['gender_audience']) || undefined,
        unit: String(p.unit || 'Piece'),
        description: String(p.description || ''),
        quantity: qty,
        reserved_quantity: Number(p.reservedQuantity ?? 0),
        min_stock_level: Number(p.minStockLevel ?? 5),
        per_meter_price: Number(p.perMeterPrice ?? p.per_meter_price ?? 0),
        total_meters: Number(p.totalMeters ?? p.total_meters ?? 0),
        remaining_meters: Number(p.remainingMeters ?? p.remaining_meters ?? 0),
        purchase_date: String(p.purchaseDate || p.purchase_date || ''),
        purchase_price: purchasePrice,
        regular_selling_price: Number(p.regularSellingPrice || 0),
        wholesale_price: Number(p.wholesalePrice || 0),
        discount_type: (p.discountType as 'none' | 'percentage' | 'fixed') || 'none',
        discount_amount: Number(p.discountAmount || 0),
        discounted_selling_price: Number(p.discountedSellingPrice || p.finalSellingPrice || 0),
        final_selling_price: Number(p.finalSellingPrice || 0),
        total_purchase_value: totalPurchaseValue,
        supplier_name: String(p.supplierName || p.supplier_name || ''),
        shop_name: String(p.shopName || p.shop_name || ''),
        image_url: String(p.imageUrl || ''),
        photos: Array.isArray(p.photos) ? (p.photos as MarketplaceMediaPhoto[]) : [],
        videos: Array.isArray(p.videos) ? (p.videos as MarketplaceMediaVideo[]) : [],
        files: Array.isArray(p.files) ? (p.files as MarketplaceMediaFile[]) : [],
        variants: Array.isArray(p.variants) ? (p.variants as ProductVariant[]) : [],
        marketplace_listed: p.marketplaceListed !== false,
        ...(p.business_type ? { business_type: String(p.business_type) } : {}),
        ...(p.sku ? { sku: String(p.sku) } : {}),
        ...(p.model ? { model: String(p.model) } : {}),
        ...(p.weight ? { weight: String(p.weight) } : {}),
        ...(p.volume ? { volume: String(p.volume) } : {}),
        ...(p.packing_type ? { packing_type: String(p.packing_type) } : {}),
        ...(p.packet_size ? { packet_size: String(p.packet_size) } : {}),
        ...(p.bottle_size ? { bottle_size: String(p.bottle_size) } : {}),
        ...(p.box_quantity !== undefined ? { box_quantity: Number(p.box_quantity) } : {}),
        ...(p.carton_quantity !== undefined ? { carton_quantity: Number(p.carton_quantity) } : {}),
        ...(p.pieces_per_pack !== undefined ? { pieces_per_pack: Number(p.pieces_per_pack) } : {}),
        ...(p.purchase_unit ? { purchase_unit: String(p.purchase_unit) } : {}),
        ...(p.selling_unit ? { selling_unit: String(p.selling_unit) } : {}),
        ...(p.batch_number ? { batch_number: String(p.batch_number) } : {}),
        ...(p.mfg_date ? { mfg_date: String(p.mfg_date) } : {}),
        ...(p.expiry_date ? { expiry_date: String(p.expiry_date) } : {}),
        ...(p.storage_notes ? { storage_notes: String(p.storage_notes) } : {}),
        ...(p.sole_type ? { sole_type: String(p.sole_type) } : {}),
        ...(p.manufacturer ? { manufacturer: String(p.manufacturer) } : {}),
        ...(p.origin_country ? { origin_country: String(p.origin_country) } : {}),
        ...(p.warranty ? { warranty: String(p.warranty) } : {}),
        ...(p.imei ? { imei: String(p.imei) } : {}),
        ...(p.specifications ? { specifications: String(p.specifications) } : {}),
        ...(p.compatibility ? { compatibility: String(p.compatibility) } : {}),
        ...(p.capacity ? { capacity: String(p.capacity) } : {}),
        ...(p.fragrance ? { fragrance: String(p.fragrance) } : {}),
        ...(p.author ? { author: String(p.author) } : {}),
        ...(p.publisher ? { publisher: String(p.publisher) } : {}),
        ...(p.edition ? { edition: String(p.edition) } : {}),
        ...(p.subject ? { subject: String(p.subject) } : {}),
        ...(p.isbn ? { isbn: String(p.isbn) } : {}),
        ...(p.paper_type ? { paper_type: String(p.paper_type) } : {}),
        ...(p.age_suitability ? { age_suitability: String(p.age_suitability) } : {}),
        ...(p.dimensions ? { dimensions: String(p.dimensions) } : {}),
        ...(p.assembly_info ? { assembly_info: String(p.assembly_info) } : {}),
        ...(p.sport_type ? { sport_type: String(p.sport_type) } : {}),
        ...(p.custom_fields && typeof p.custom_fields === 'object'
          ? { custom_fields: p.custom_fields as Record<string, string> }
          : {}),
        created_by: String(p.createdByName || ''),
        created_at: String(p.createdAtUtc || ''),
        updated_at: String(p.updatedAtUtc || ''),
      };
    });
    merged.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    onData(merged);
  };

  const unsubProds = onSnapshot(
    query(collection(db, prodPath), limit(1000)),
    (snap) => {
      rawProducts = snap.docs.map((d) => d.data() as Record<string, unknown>);
      emit();
    },
    (err) => handleSnapshotError(err, OperationType.LIST, prodPath)
  );

  let unsubCosts: Unsubscribe = () => {};
  if (canViewPurchasePrice) {
    unsubCosts = onSnapshot(
      query(collection(db, costPath), limit(1000)),
      (snap) => {
        const next = new Map<string, { purchasePrice: number; totalPurchaseValue: number }>();
        for (const d of snap.docs) {
          const c = d.data() as { productId: string; purchasePrice: number; totalPurchaseValue: number };
          next.set(c.productId || d.id, {
            purchasePrice: Number(c.purchasePrice || 0),
            totalPurchaseValue: Number(c.totalPurchaseValue || 0),
          });
        }
        costMap = next;
        emit();
      },
      (err) => handleSnapshotError(err, OperationType.LIST, costPath)
    );
  }

  return () => {
    unsubProds();
    unsubCosts();
  };
}

export function subscribeShopBrands(shopId: string, onData: (brands: Brand[]) => void): Unsubscribe {
  const path = `shops/${shopId}/brands`;
  return onSnapshot(
    query(collection(db, path), limit(250)),
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const b = d.data() as Record<string, unknown>;
          return {
            id: String(b.id || d.id),
            name: String(b.name || ''),
            description: String(b.description || ''),
            product_count: Number(b.productCount || 0),
            created_at: String(b.createdAtUtc || ''),
            updated_at: String(b.updatedAtUtc || ''),
          } as Brand;
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export function subscribeShopCustomers(
  shopId: string,
  canViewLedgers: boolean,
  onData: (customers: Customer[]) => void
): Unsubscribe {
  const cPath = `shops/${shopId}/customers`;
  const lPath = `shops/${shopId}/customer_ledgers`;
  let rawCustomers: Array<Record<string, unknown>> = [];
  let ledgerMap = new Map<
    string,
    {
      totalPurchases: number;
      totalPayments: number;
      outstandingDues: number;
      lastRecoveryAmount: number;
      lastRecoveryDate: string;
    }
  >();

  const emit = () => {
    const merged: Customer[] = rawCustomers.map((c) => {
      const id = String(c.id);
      const l = ledgerMap.get(id);
      return {
        id,
        customer_code: String(c.customerCode || ''),
        name: String(c.name || ''),
        shop_name: String(c.shopName || ''),
        city: String(c.city || ''),
        phone: String(c.phone || ''),
        whatsapp: String(c.whatsapp || ''),
        address: String(c.address || ''),
        total_purchases: canViewLedgers ? Number(l?.totalPurchases ?? 0) : 0,
        total_payments: canViewLedgers ? Number(l?.totalPayments ?? 0) : 0,
        outstanding_dues: canViewLedgers ? Number(l?.outstandingDues ?? 0) : 0,
        last_recovery_amount: canViewLedgers ? Number(l?.lastRecoveryAmount ?? 0) : 0,
        last_recovery_date: canViewLedgers ? String(l?.lastRecoveryDate || '') : '',
        default_discount_type: (c.defaultDiscountType as 'none' | 'percentage' | 'fixed') || 'none',
        default_discount_value: Number(c.defaultDiscountValue || 0),
        notes: String(c.notes || ''),
        created_at: String(c.createdAtUtc || ''),
      };
    });
    merged.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    onData(merged);
  };

  const unsubC = onSnapshot(
    query(collection(db, cPath), limit(1000)),
    (snap) => {
      rawCustomers = snap.docs.map((d) => d.data() as Record<string, unknown>);
      emit();
    },
    (err) => handleSnapshotError(err, OperationType.LIST, cPath)
  );

  let unsubL: Unsubscribe = () => {};
  if (canViewLedgers) {
    unsubL = onSnapshot(
      query(collection(db, lPath), limit(1000)),
      (snap) => {
        const next = new Map<
          string,
          {
            totalPurchases: number;
            totalPayments: number;
            outstandingDues: number;
            lastRecoveryAmount: number;
            lastRecoveryDate: string;
          }
        >();
        for (const d of snap.docs) {
          const l = d.data() as {
            customerId: string;
            totalPurchases: number;
            totalPayments: number;
            outstandingDues: number;
            lastRecoveryAmount?: number;
            lastRecoveryDate?: string;
          };
          next.set(l.customerId || d.id, {
            totalPurchases: Number(l.totalPurchases || 0),
            totalPayments: Number(l.totalPayments || 0),
            outstandingDues: Number(l.outstandingDues || 0),
            lastRecoveryAmount: Number(l.lastRecoveryAmount || 0),
            lastRecoveryDate: String(l.lastRecoveryDate || ''),
          });
        }
        ledgerMap = next;
        emit();
      },
      (err) => handleSnapshotError(err, OperationType.LIST, lPath)
    );
  }

  return () => {
    unsubC();
    unsubL();
  };
}

export function subscribeEmployeeBillShells(
  shopId: string,
  uid: string,
  isOwner: boolean,
  onData: (bills: EmployeeBillShell[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/bills_employee`;
  const q = isOwner
    ? query(collection(db, path), orderBy('createdAtUtc', 'desc'), limit(200))
    : query(collection(db, path), where('employeeUid', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as EmployeeBillShell)
        .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
      onData(rows);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export function subscribeShopSales(
  shopId: string,
  isOwner: boolean,
  onData: (sales: Sale[]) => void
): Unsubscribe {
  if (!isOwner) {
    onData([]);
    return () => {};
  }
  const path = `shops/${shopId}/sales`;
  return onSnapshot(
    query(collection(db, path), orderBy('createdAtUtc', 'desc'), limit(500)),
    (snap) => {
      const rows = snap.docs.map((d) => mapSaleDocToSale(d.data() as Record<string, unknown>));
      onData(rows);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export function mapSaleDocToSale(raw: Record<string, unknown>): Sale {
  const rawItems = Array.isArray(raw.items) ? (raw.items as Array<Record<string, unknown>>) : [];
  const items: SaleItem[] = rawItems.map((it, idx) => ({
    id: String(it.id || `item_${idx}`),
    sale_id: String(raw.id || ''),
    product_id: it.productId ? String(it.productId) : it.product_id ? String(it.product_id) : null,
    product_code: String(it.productCode || it.product_code || ''),
    product_name: String(it.productName || it.product_name || ''),
    category: String(it.category || ''),
    subcategory: String(it.subcategory || ''),
    brand_name: String(it.brandName || it.brand_name || ''),
    quality: String(it.quality || ''),
    color: String(it.color || ''),
    size: String(it.size || ''),
    unit: String(it.unit || 'Piece'),
    quantity: Number(it.quantity || 0),
    returned_quantity: Number(it.returnedQuantity ?? it.returned_quantity ?? 0),
    exchanged_quantity: Number(it.exchangedQuantity ?? it.exchanged_quantity ?? 0),
    purchase_price: Number(it.purchasePrice ?? it.purchase_price ?? 0),
    regular_price: Number(it.regularPrice ?? it.regular_price ?? 0),
    product_discount: Number(it.productDiscount ?? it.product_discount ?? 0),
    customer_discount: Number(it.customerDiscount ?? it.customer_discount ?? 0),
    item_discount_type: (it.itemDiscountType || it.item_discount_type || 'none') as 'none' | 'percentage' | 'fixed',
    item_discount_value: Number(it.itemDiscountValue ?? it.item_discount_value ?? 0),
    unit_final_price: Number(it.unitFinalPrice ?? it.unit_final_price ?? 0),
    line_subtotal: Number(it.lineSubtotal ?? it.line_subtotal ?? 0),
    line_total: Number(it.lineTotal ?? it.line_total ?? 0),
    line_cogs: Number(it.lineCogs ?? it.line_cogs ?? 0),
    is_custom: Number(it.isCustom ?? it.is_custom ?? 0),
  }));

  return {
    id: String(raw.id || ''),
    invoice_number: String(raw.invoiceNumber || raw.invoice_number || ''),
    tx_id: String(raw.txId || raw.tx_id || ''),
    customer_id: raw.customerId ? String(raw.customerId) : raw.customer_id ? String(raw.customer_id) : null,
    customer_name: String(raw.customerName || raw.customer_name || 'Walk-in Customer'),
    customer_phone: String(raw.customerPhone || raw.customer_phone || ''),
    customer_shop_name: raw.customerShopName ? String(raw.customerShopName) : undefined,
    customer_shop_code: raw.customerShopCode ? String(raw.customerShopCode) : undefined,
    customer_city: raw.customerCity ? String(raw.customerCity) : undefined,
    customer_address: raw.customerAddress ? String(raw.customerAddress) : undefined,
    customer_whatsapp: raw.customerWhatsapp ? String(raw.customerWhatsapp) : undefined,
    employee_id: String(raw.employeeUid || raw.employee_id || ''),
    employee_name: String(raw.employeeName || raw.employee_name || ''),
    original_subtotal: Number(raw.originalSubtotal ?? raw.original_subtotal ?? 0),
    product_discount_total: Number(raw.productDiscountTotal ?? raw.product_discount_total ?? 0),
    customer_discount_total: Number(raw.customerDiscountTotal ?? raw.customer_discount_total ?? 0),
    extra_bill_discount_type: String(raw.extraBillDiscountType || raw.extra_bill_discount_type || 'none'),
    extra_bill_discount_value: Number(raw.extraBillDiscountValue ?? raw.extra_bill_discount_value ?? 0),
    extra_bill_discount_amount: Number(raw.extraBillDiscountAmount ?? raw.extra_bill_discount_amount ?? 0),
    discount_reason: String(raw.discountReason || raw.discount_reason || ''),
    admin_approved_by: String(raw.adminApprovedBy || raw.admin_approved_by || ''),
    total_discount: Number(raw.totalDiscount ?? raw.total_discount ?? 0),
    tax_pct: Number(raw.taxPct ?? raw.tax_pct ?? 0),
    tax_amount: Number(raw.taxAmount ?? raw.tax_amount ?? 0),
    delivery_charges: Number(raw.deliveryCharges ?? raw.delivery_charges ?? 0),
    final_payable: Number(raw.finalPayable ?? raw.final_payable ?? 0),
    amount_received: Number(raw.amountReceived ?? raw.amount_received ?? 0),
    remaining_balance: Number(raw.remainingBalance ?? raw.remaining_balance ?? 0),
    previous_balance: Number(raw.previousBalance ?? raw.previous_balance ?? 0),
    last_recovery_amount: Number(raw.lastRecoveryAmount ?? raw.last_recovery_amount ?? 0),
    last_recovery_date: raw.lastRecoveryDate ? String(raw.lastRecoveryDate) : undefined,
    total_outstanding:
      raw.totalOutstanding !== undefined
        ? Number(raw.totalOutstanding)
        : Number(raw.previousBalance ?? 0) + Number(raw.finalPayable ?? 0),
    payment_method: String(raw.paymentMethod || raw.payment_method || 'Easypaisa'),
    currency: raw.currency ? String(raw.currency) : undefined,
    total_cogs: Number(raw.totalCogs ?? raw.total_cogs ?? 0),
    gross_profit: Number(raw.grossProfit ?? raw.gross_profit ?? 0),
    tx_date: String(raw.txDate || raw.tx_date || ''),
    tx_time: String(raw.txTime || raw.tx_time || ''),
    tx_day: Number(raw.txDay ?? raw.tx_day ?? 1),
    tx_month: Number(raw.txMonth ?? raw.tx_month ?? 1),
    tx_year: Number(raw.txYear ?? raw.tx_year ?? 2026),
    tx_day_name: String(raw.txDayName || raw.tx_day_name || ''),
    invoice_title: raw.invoiceTitle ? String(raw.invoiceTitle) : undefined,
    terms: raw.terms ? String(raw.terms) : undefined,
    custom_company_name: raw.customCompanyName ? String(raw.customCompanyName) : undefined,
    custom_company_phone: raw.customCompanyPhone ? String(raw.customCompanyPhone) : undefined,
    custom_company_address: raw.customCompanyAddress ? String(raw.customCompanyAddress) : undefined,
    custom_logo_url: raw.customLogoUrl ? String(raw.customLogoUrl) : undefined,
    seller_shop_name: raw.sellerShopName ? String(raw.sellerShopName) : undefined,
    seller_owner_name: raw.sellerOwnerName ? String(raw.sellerOwnerName) : undefined,
    seller_shop_code: raw.sellerShopCode ? String(raw.sellerShopCode) : undefined,
    seller_city: raw.sellerCity ? String(raw.sellerCity) : undefined,
    seller_area: raw.sellerArea ? String(raw.sellerArea) : undefined,
    seller_province: raw.sellerProvince ? String(raw.sellerProvince) : undefined,
    seller_country: raw.sellerCountry ? String(raw.sellerCountry) : undefined,
    seller_address: raw.sellerAddress ? String(raw.sellerAddress) : undefined,
    seller_phone: raw.sellerPhone ? String(raw.sellerPhone) : undefined,
    seller_whatsapp: raw.sellerWhatsapp ? String(raw.sellerWhatsapp) : undefined,
    seller_email: raw.sellerEmail ? String(raw.sellerEmail) : undefined,
    seller_logo_url: raw.sellerLogoUrl ? String(raw.sellerLogoUrl) : undefined,
    reprint_count: Number(raw.reprintCount ?? 0),
    last_printed_at: raw.lastPrintedAtUtc ? String(raw.lastPrintedAtUtc) : undefined,
    last_print_copy_type: raw.lastPrintCopyType
      ? (String(raw.lastPrintCopyType) as Sale['last_print_copy_type'])
      : undefined,
    default_copy_type: raw.defaultCopyType
      ? (String(raw.defaultCopyType) as Sale['default_copy_type'])
      : undefined,
    verification_id: raw.verificationId ? String(raw.verificationId) : undefined,
    invoice_status:
      raw.invoiceStatus === 'cancelled' || raw.invoiceStatus === 'corrected'
        ? raw.invoiceStatus
        : 'valid',
    employee_uid: raw.employeeUid ? String(raw.employeeUid) : undefined,
    employee_code: raw.employeeCode ? String(raw.employeeCode) : undefined,
    employee_email: raw.employeeEmail ? String(raw.employeeEmail) : undefined,
    notes: String(raw.notes || ''),
    created_at: String(raw.createdAtUtc || raw.created_at || ''),
    items,
  };
}

// ── Product & Cost Writes ──

export async function upsertProductInShop(
  shopId: string,
  user: User,
  input: {
    id?: string;
    serial_number?: string;
    name: string;
    urdu_name?: string;
    catalog_id?: string;
    category: string;
    subcategory?: string;
    sub_subcategory?: string;
    material?: string;
    brand_name?: string;
    quality?: string;
    product_code?: string;
    barcode?: string;
    color?: string;
    color_shade?: string;
    secondary_colors?: string[];
    color_pattern?: string;
    color_code?: string;
    size?: string;
    design?: string;
    season?: string;
    gender_audience?: Product['gender_audience'];
    unit?: string;
    description?: string;
    quantity: number;
    min_stock_level: number;
    per_meter_price?: number;
    total_meters?: number;
    remaining_meters?: number;
    purchase_date?: string;
    purchase_price?: number;
    regular_selling_price: number;
    wholesale_price?: number;
    discount_type: 'none' | 'percentage' | 'fixed';
    discount_amount: number;
    supplier_name?: string;
    shop_name?: string;
    image_url?: string;
    photos?: MarketplaceMediaPhoto[];
    videos?: MarketplaceMediaVideo[];
    files?: MarketplaceMediaFile[];
    variants?: ProductVariant[];
    marketplace_listed?: boolean;
    adjustment_note?: string;
    universal_fields?: Partial<
      Pick<
        Product,
        | 'business_type'
        | 'sku'
        | 'model'
        | 'weight'
        | 'volume'
        | 'packing_type'
        | 'packet_size'
        | 'bottle_size'
        | 'box_quantity'
        | 'carton_quantity'
        | 'pieces_per_pack'
        | 'purchase_unit'
        | 'selling_unit'
        | 'batch_number'
        | 'mfg_date'
        | 'expiry_date'
        | 'storage_notes'
        | 'sole_type'
        | 'manufacturer'
        | 'origin_country'
        | 'warranty'
        | 'imei'
        | 'specifications'
        | 'compatibility'
        | 'capacity'
        | 'fragrance'
        | 'author'
        | 'publisher'
        | 'edition'
        | 'subject'
        | 'isbn'
        | 'paper_type'
        | 'age_suitability'
        | 'dimensions'
        | 'assembly_info'
        | 'sport_type'
        | 'custom_fields'
      >
    >;
  },
  existing?: Product | null
): Promise<string> {
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canManageStock &&
    !user.permissions.canManagePurchases
  ) {
    throw new Error('You do not have permission to manage stock.');
  }
  const id = existing?.id || input.id || `prod_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const qty = Math.max(0, Math.floor(Number(input.quantity) || 0));
  const minQty = Math.max(0, Math.floor(Number(input.min_stock_level) || 0));
  const regPrice = Math.max(0, Number(input.regular_selling_price) || 0);
  const wholesalePrice = Math.max(0, Number(input.wholesale_price ?? existing?.wholesale_price ?? 0));
  const discAmt = Math.max(0, Number(input.discount_amount) || 0);
  const finalPrice = computeFinalSellingPrice(regPrice, input.discount_type, discAmt);

  // Enforce unique non-empty barcodes across distinct shop inventory products
  const cleanBarcodeInput = (input.barcode || '').trim();
  if (cleanBarcodeInput) {
    const dupSnap = await getDocs(
      query(collection(db, 'shops', shopId, 'products'), where('barcode', '==', cleanBarcodeInput), limit(5))
    );
    const conflict = dupSnap.docs.find((d) => d.id !== id);
    if (conflict) {
      const cName = String((conflict.data() as Record<string, unknown>).name || 'another product');
      throw new Error(`Duplicate Barcode: "${cleanBarcodeInput}" is already assigned to "${cName}".`);
    }
  }

  const canSetPurchasePrice =
    user.role === 'owner' || user.role === 'super_admin' || user.permissions.canViewPurchasePrice;
  const purchasePrice = canSetPurchasePrice
    ? Math.max(0, Number(input.purchase_price ?? existing?.purchase_price ?? 0))
    : Number(existing?.purchase_price ?? 0);

  const randCode = Math.floor(10000 + Math.random() * 90000);
  const totalMeters = Math.max(0, Number(input.total_meters ?? existing?.total_meters ?? 0));
  const remainingMeters = Math.max(
    0,
    Number(input.remaining_meters ?? existing?.remaining_meters ?? totalMeters)
  );
  const perMeterPrice = Math.max(0, Number(input.per_meter_price ?? existing?.per_meter_price ?? 0));

  const productDoc = {
    id,
    shopId,
    serialNumber: (input.serial_number || existing?.serial_number || `SR-${randCode}`).trim(),
    name: input.name.trim(),
    urduName: (input.urdu_name ?? existing?.urdu_name ?? '').trim(),
    catalogId: (input.catalog_id ?? existing?.catalog_id ?? '').trim(),
    category: input.category.trim(),
    subcategory: (input.subcategory ?? existing?.subcategory ?? '').trim(),
    subSubcategory: (input.sub_subcategory ?? existing?.sub_subcategory ?? '').trim(),
    material: (input.material ?? existing?.material ?? '').trim(),
    brandName: (input.brand_name ?? '').trim(),
    quality: (input.quality || '').trim(),
    productCode: (input.product_code || existing?.product_code || `MC-${randCode}`).trim(),
    barcode: (cleanBarcodeInput || existing?.barcode || `890${randCode}${Math.floor(100 + Math.random() * 900)}`).trim(),
    color: (input.color || '').trim(),
    colorShade: (input.color_shade ?? existing?.color_shade ?? '').trim(),
    secondaryColors: Array.isArray(input.secondary_colors)
      ? Array.from(new Set(input.secondary_colors.map((c) => c.trim()).filter(Boolean)))
      : existing?.secondary_colors || [],
    colorPattern: (input.color_pattern ?? existing?.color_pattern ?? '').trim(),
    colorCode: (input.color_code ?? existing?.color_code ?? '').trim(),
    size: (input.size || '').trim(),
    design: (input.design ?? existing?.design ?? '').trim(),
    season: (input.season ?? existing?.season ?? 'All Season').trim() || 'All Season',
    genderAudience: input.gender_audience ?? existing?.gender_audience ?? 'Unisex',
    unit: (input.unit ?? existing?.unit ?? 'Piece').trim() || 'Piece',
    description: (input.description || '').trim(),
    quantity: qty,
    minStockLevel: minQty,
    perMeterPrice,
    totalMeters,
    remainingMeters,
    purchaseDate: (input.purchase_date ?? existing?.purchase_date ?? pkt.isoDate).trim(),
    regularSellingPrice: regPrice,
    wholesalePrice,
    discountType: input.discount_type,
    discountAmount: discAmt,
    discountedSellingPrice: finalPrice,
    finalSellingPrice: finalPrice,
    supplierName: (input.supplier_name || existing?.supplier_name || '').trim(),
    shopName: (input.shop_name || existing?.shop_name || user.shopName || '').trim(),
    imageUrl: (input.image_url || existing?.image_url || '').trim(),
    photos: input.photos ?? existing?.photos ?? [],
    videos: input.videos ?? existing?.videos ?? [],
    files: input.files ?? existing?.files ?? [],
    variants: input.variants ?? existing?.variants ?? [],
    marketplaceListed: input.marketplace_listed ?? existing?.marketplace_listed ?? true,
    ...Object.fromEntries(
      Object.entries(input.universal_fields || {}).filter(
        ([, val]) => val !== undefined && val !== '' && (typeof val !== 'number' || Number.isFinite(val))
      )
    ),
    createdByUid: user.id,
    createdByName: user.name,
    createdAtUtc: existing?.created_at || nowUtc,
    updatedAtUtc: nowUtc,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', shopId, 'products', id), productDoc);

  if (canSetPurchasePrice) {
    batch.set(doc(db, 'shops', shopId, 'product_costs', id), {
      productId: id,
      shopId,
      purchasePrice,
      totalPurchaseValue: Number((purchasePrice * qty).toFixed(2)),
      updatedAtUtc: nowUtc,
    });
  }

  const prevQty = existing ? existing.quantity : 0;
  const delta = qty - prevQty;
  if (!existing || delta !== 0 || input.adjustment_note) {
    const movId = `mov_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    batch.set(doc(db, 'shops', shopId, 'stock_movements', movId), {
      id: movId,
      shopId,
      productId: id,
      productName: productDoc.name,
      movementType: existing ? 'ADJUSTMENT' : 'INITIAL_STOCK',
      quantityDelta: delta,
      previousQty: prevQty,
      newQty: qty,
      referenceId: productDoc.productCode,
      notes: input.adjustment_note?.trim() || (existing ? 'Stock updated' : 'Initial stock added'),
      employeeId: user.id,
      employeeName: user.name,
      txDate: pkt.isoDate,
      txTime: pkt.timeStr,
      createdAtUtc: nowUtc,
    });
  }

  // Immutable price-change audit log whenever purchase or selling prices change on edit
  if (existing) {
    const prevReg = Number(existing.regular_selling_price || 0);
    const prevFinal = Number(existing.final_selling_price || 0);
    const prevPurchase = Number(existing.purchase_price || 0);
    const priceChanged =
      prevReg !== regPrice ||
      prevFinal !== finalPrice ||
      (canSetPurchasePrice && prevPurchase !== purchasePrice);
    if (priceChanged) {
      const priceAuditId = `aud_price_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      batch.set(doc(db, 'shops', shopId, 'audit_logs', priceAuditId), {
        id: priceAuditId,
        shopId,
        action: 'PRODUCT_PRICE_CHANGED',
        actorUid: user.id,
        actorName: user.name,
        actorRole: user.role,
        productId: id,
        productName: productDoc.name,
        previousRegularSellingPrice: prevReg,
        newRegularSellingPrice: regPrice,
        previousFinalSellingPrice: prevFinal,
        newFinalSellingPrice: finalPrice,
        ...(canSetPurchasePrice
          ? {
              previousPurchasePrice: prevPurchase,
              newPurchasePrice: purchasePrice,
            }
          : {}),
        reason: input.adjustment_note?.trim() || 'Price updated in Stock Manager',
        txDate: pkt.isoDate,
        txTime: pkt.timeStr,
        createdAtUtc: nowUtc,
      });
    }
  }

  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/products/${id}`)
  );

  // Mirror public catalog snapshot (strictly excluding purchase cost)
  const mirroredProduct: Product = {
    id,
    shopId,
    serial_number: productDoc.serialNumber,
    name: productDoc.name,
    urdu_name: productDoc.urduName,
    catalog_id: productDoc.catalogId,
    category: productDoc.category,
    subcategory: productDoc.subcategory,
    sub_subcategory: productDoc.subSubcategory,
    material: productDoc.material,
    brand_name: productDoc.brandName,
    quality: productDoc.quality,
    product_code: productDoc.productCode,
    barcode: productDoc.barcode,
    color: productDoc.color,
    color_shade: productDoc.colorShade,
    secondary_colors: productDoc.secondaryColors,
    color_pattern: productDoc.colorPattern,
    color_code: productDoc.colorCode,
    size: productDoc.size,
    design: productDoc.design,
    season: productDoc.season,
    gender_audience: productDoc.genderAudience,
    unit: productDoc.unit,
    per_meter_price: productDoc.perMeterPrice,
    total_meters: productDoc.totalMeters,
    remaining_meters: productDoc.remainingMeters,
    purchase_date: productDoc.purchaseDate,
    description: productDoc.description,
    quantity: productDoc.quantity,
    min_stock_level: productDoc.minStockLevel,
    purchase_price: 0,
    regular_selling_price: productDoc.regularSellingPrice,
    wholesale_price: productDoc.wholesalePrice,
    discount_type: productDoc.discountType,
    discount_amount: productDoc.discountAmount,
    discounted_selling_price: productDoc.discountedSellingPrice,
    final_selling_price: productDoc.finalSellingPrice,
    total_purchase_value: 0,
    supplier_name: productDoc.supplierName,
    shop_name: productDoc.shopName,
    image_url: productDoc.imageUrl,
    photos: productDoc.photos,
    videos: productDoc.videos,
    files: productDoc.files,
    variants: productDoc.variants,
    marketplace_listed: productDoc.marketplaceListed,
    created_by: productDoc.createdByName,
    created_at: productDoc.createdAtUtc,
    updated_at: productDoc.updatedAtUtc,
  };
  void getDoc(doc(db, 'shops', shopId))
    .then((snap) =>
      syncProductToMarketplace(snap.exists() ? (snap.data() as ShopDocument) : null, mirroredProduct)
    )
    .catch(() => syncProductToMarketplace(null, mirroredProduct));

  return id;
}

export async function deleteProductFromShop(shopId: string, productId: string, user: User): Promise<void> {
  if (user.role !== 'owner' && user.role !== 'super_admin' && !user.permissions.canDeleteProduct) {
    throw new Error('Permission denied to delete product.');
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'shops', shopId, 'products', productId));
  if (user.role === 'owner' || user.role === 'super_admin') {
    batch.delete(doc(db, 'shops', shopId, 'product_costs', productId));
  }
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/products/${productId}`)
  );
  await removeProductFromMarketplace(productId).catch(() => {});
}

export async function fetchProductMovementsInShop(shopId: string, productId: string): Promise<StockMovement[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'stock_movements'), where('productId', '==', productId), limit(100))
    );
    return snap.docs
      .map((d) => {
        const m = d.data() as Record<string, unknown>;
        return {
          id: String(m.id || d.id),
          product_id: String(m.productId || ''),
          product_name: String(m.productName || ''),
          movement_type: String(m.movementType || ''),
          quantity_delta: Number(m.quantityDelta || 0),
          previous_qty: Number(m.previousQty || 0),
          new_qty: Number(m.newQty || 0),
          reference_id: String(m.referenceId || ''),
          notes: String(m.notes || ''),
          employee_id: String(m.employeeId || ''),
          employee_name: String(m.employeeName || ''),
          tx_date: String(m.txDate || ''),
          tx_time: String(m.txTime || ''),
          created_at: String(m.createdAtUtc || ''),
        } as StockMovement;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/stock_movements`);
  }
}

// ── Brands ──
export async function upsertBrandInShop(
  shopId: string,
  user: User,
  name: string,
  description: string,
  existingId?: string
): Promise<void> {
  if (user.role !== 'owner' && user.role !== 'super_admin' && !user.permissions.canManageStock) {
    throw new Error('Permission denied.');
  }
  const id = existingId || `brd_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const nowUtc = getUtcIsoNow();
  await setDoc(
    doc(db, 'shops', shopId, 'brands', id),
    {
      id,
      shopId,
      name: name.trim(),
      description: description.trim(),
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
    },
    { merge: true }
  ).catch((err) => handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/brands/${id}`));
}

export async function deleteBrandFromShop(shopId: string, brandId: string, user: User): Promise<void> {
  if (user.role !== 'owner' && user.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can delete brands.');
  }
  await deleteDoc(doc(db, 'shops', shopId, 'brands', brandId)).catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/brands/${brandId}`)
  );
}

// ── Shop-Scoped Custom Catalog Templates & Custom Categories/Qualities/Sizes/Designs ──
// Strictly separated from actual shop inventory (shops/{shopId}/products).

export function subscribeShopCatalogProducts(
  shopId: string,
  onData: (templates: CatalogProductTemplate[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/catalog_products`;
  return onSnapshot(
    query(collection(db, path), limit(1000)),
    (snap) => {
      const list: CatalogProductTemplate[] = snap.docs
        .map((d) => {
          const c = d.data() as Record<string, unknown>;
          const name = String(c.name || '');
          const urdu = String(c.urduName || '');
          const cat = String(c.category || '');
          const sub = String(c.subcategory || '');
          const subSub = String(c.subSubcategory || '');
          const mat = String(c.material || '');
          const season = (String(c.defaultSeason || 'All Season') as ProductSeason) || 'All Season';
          const unit = String(c.defaultUnit || 'Piece');
          return {
            id: String(c.id || d.id),
            shopId,
            name,
            urdu_name: urdu,
            category: cat,
            subcategory: sub,
            sub_subcategory: subSub,
            material: mat,
            default_brand: String(c.defaultBrand || ''),
            default_quality: String(c.defaultQuality || ''),
            default_size: String(c.defaultSize || ''),
            default_color: String(c.defaultColor || ''),
            default_color_shade: String(c.defaultColorShade || ''),
            default_color_pattern: String(c.defaultColorPattern || ''),
            default_design: String(c.defaultDesign || ''),
            default_unit: unit,
            default_season: season,
            default_purchase_price: Number(c.defaultPurchasePrice || 0),
            default_selling_price: Number(c.defaultSellingPrice || 0),
            default_wholesale_price: Number(c.defaultWholesalePrice || 0),
            barcode: String(c.barcode || ''),
            keywords: `${name} ${urdu} ${cat} ${sub} ${subSub} ${mat} ${season} ${unit} ${String(c.defaultColor || '')} ${String(c.defaultColorShade || '')} ${String(c.defaultColorPattern || '')} ${String(c.defaultDesign || '')}`.toLowerCase(),
            isCustom: true,
            createdAtUtc: String(c.createdAtUtc || ''),
          };
        })
        .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export async function upsertCatalogProductTemplateInShop(
  shopId: string,
  user: User,
  input: {
    id?: string;
    name: string;
    urdu_name?: string;
    category: string;
    subcategory?: string;
    sub_subcategory?: string;
    material?: string;
    default_brand?: string;
    default_quality?: string;
    default_size?: string;
    default_color?: string;
    default_color_shade?: string;
    default_color_pattern?: string;
    default_design?: string;
    default_unit?: string;
    default_season?: ProductSeason;
    default_purchase_price?: number;
    default_selling_price?: number;
    default_wholesale_price?: number;
    barcode?: string;
  }
): Promise<CatalogProductTemplate> {
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canManageStock &&
    !user.permissions.canManagePurchases
  ) {
    throw new Error('Permission denied to manage product catalog.');
  }
  const id = input.id || `cattpl_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const nowUtc = getUtcIsoNow();
  const name = input.name.trim();
  const urduName = (input.urdu_name || '').trim();
  const category = input.category.trim();
  const subcategory = (input.subcategory || '').trim();
  const subSubcategory = (input.sub_subcategory || '').trim();
  const material = (input.material || '').trim();
  const defaultBrand = (input.default_brand || '').trim();
  const defaultQuality = (input.default_quality || '').trim();
  const defaultSize = (input.default_size || '').trim();
  const defaultColor = (input.default_color || '').trim();
  const defaultColorShade = (input.default_color_shade || '').trim();
  const defaultColorPattern = (input.default_color_pattern || '').trim();
  const defaultDesign = (input.default_design || '').trim();
  const defaultUnit = (input.default_unit || 'Piece').trim() || 'Piece';
  const defaultSeason: ProductSeason = input.default_season || 'All Season';

  const payload = {
    id,
    shopId,
    name,
    urduName,
    category,
    subcategory,
    subSubcategory,
    material,
    defaultBrand,
    defaultQuality,
    defaultSize,
    defaultColor,
    defaultColorShade,
    defaultColorPattern,
    defaultDesign,
    defaultUnit,
    defaultSeason,
    defaultPurchasePrice: Math.max(0, Number(input.default_purchase_price || 0)),
    defaultSellingPrice: Math.max(0, Number(input.default_selling_price || 0)),
    defaultWholesalePrice: Math.max(0, Number(input.default_wholesale_price || 0)),
    barcode: (input.barcode || '').trim(),
    createdAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'shops', shopId, 'catalog_products', id), payload, { merge: true }).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/catalog_products/${id}`)
  );

  return {
    id,
    shopId,
    name,
    urdu_name: urduName,
    category,
    subcategory,
    sub_subcategory: subSubcategory,
    material,
    default_brand: defaultBrand,
    default_quality: defaultQuality,
    default_size: defaultSize,
    default_color: defaultColor,
    default_color_shade: defaultColorShade,
    default_color_pattern: defaultColorPattern,
    default_design: defaultDesign,
    default_unit: defaultUnit,
    default_season: defaultSeason,
    default_purchase_price: payload.defaultPurchasePrice,
    default_selling_price: payload.defaultSellingPrice,
    default_wholesale_price: payload.defaultWholesalePrice,
    barcode: payload.barcode,
    keywords: `${name} ${urduName} ${category} ${subcategory} ${subSubcategory} ${material} ${defaultSeason} ${defaultUnit} ${defaultColor} ${defaultColorShade} ${defaultColorPattern} ${defaultDesign}`.toLowerCase(),
    isCustom: true,
    createdAtUtc: nowUtc,
  };
}

export async function deleteCatalogProductTemplateInShop(
  shopId: string,
  templateId: string,
  user: User
): Promise<void> {
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canDeleteProduct &&
    !user.permissions.canManageStock
  ) {
    throw new Error('Permission denied.');
  }
  await deleteDoc(doc(db, 'shops', shopId, 'catalog_products', templateId)).catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/catalog_products/${templateId}`)
  );
}

const EMPTY_CATALOG_PREFS = (shopId: string): ShopCatalogPreferences => ({
  id: 'preferences',
  shopId,
  customCategories: [],
  customQualities: [],
  customSizes: [],
  customDesigns: [],
  customColors: [],
  updatedAtUtc: '',
});

export function subscribeShopCatalogPreferences(
  shopId: string,
  onData: (prefs: ShopCatalogPreferences) => void
): Unsubscribe {
  const path = `shops/${shopId}/catalog_meta/preferences`;
  return onSnapshot(
    doc(db, 'shops', shopId, 'catalog_meta', 'preferences'),
    (snap) => {
      if (!snap.exists()) {
        onData(EMPTY_CATALOG_PREFS(shopId));
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      const strArr = (v: unknown) =>
        Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean) : [];
      onData({
        id: 'preferences',
        shopId,
        customCategories: strArr(d.customCategories),
        customQualities: strArr(d.customQualities),
        customSizes: strArr(d.customSizes),
        customDesigns: strArr(d.customDesigns),
        customColors: strArr(d.customColors),
        updatedAtUtc: String(d.updatedAtUtc || ''),
      });
    },
    (err) => handleSnapshotError(err, OperationType.GET, path)
  );
}

export async function addCustomCatalogOptionInShop(
  shopId: string,
  user: User,
  field: 'customCategories' | 'customQualities' | 'customSizes' | 'customDesigns' | 'customColors',
  value: string
): Promise<void> {
  const clean = value.trim();
  if (!clean) return;
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canManageStock &&
    !user.permissions.canManagePurchases
  ) {
    throw new Error('Permission denied.');
  }
  const ref = doc(db, 'shops', shopId, 'catalog_meta', 'preferences');
  const snap = await getDoc(ref);
  const existing = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
  const prevList = Array.isArray(existing[field]) ? (existing[field] as unknown[]).map((x) => String(x)) : [];
  if (prevList.some((x) => x.trim().toLowerCase() === clean.toLowerCase())) {
    return;
  }
  const nextList = [...prevList, clean].slice(-200);
  await setDoc(
    ref,
    {
      id: 'preferences',
      shopId,
      customCategories: Array.isArray(existing.customCategories) ? existing.customCategories : [],
      customQualities: Array.isArray(existing.customQualities) ? existing.customQualities : [],
      customSizes: Array.isArray(existing.customSizes) ? existing.customSizes : [],
      customDesigns: Array.isArray(existing.customDesigns) ? existing.customDesigns : [],
      customColors: Array.isArray(existing.customColors) ? existing.customColors : [],
      [field]: nextList,
      updatedAtUtc: getUtcIsoNow(),
    },
    { merge: true }
  ).catch((err) => handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/catalog_meta/preferences`));
}

// ── Hierarchical Catalog Category Nodes (Unlimited Main -> Sub -> Sub-Sub -> Product Type CRUD) ──
export function subscribeShopCatalogCategories(
  shopId: string,
  onData: (nodes: CatalogCategoryNode[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/catalog_categories`;
  return onSnapshot(
    query(collection(db, path), limit(1000)),
    (snap) => {
      const list: CatalogCategoryNode[] = snap.docs
        .map((d) => {
          const n = d.data() as Record<string, unknown>;
          return {
            id: String(n.id || d.id),
            shopId,
            name: String(n.name || ''),
            urduName: String(n.urduName || ''),
            level: (n.level as CatalogCategoryLevel) || 'main',
            parentId: n.parentId ? String(n.parentId) : null,
            parentName: n.parentName ? String(n.parentName) : '',
            defaultUnit: String(n.defaultUnit || 'Piece'),
            defaultSeason: (String(n.defaultSeason || 'All Season') as ProductSeason) || 'All Season',
            disabled: Boolean(n.disabled),
            isCustom: true,
            createdAtUtc: String(n.createdAtUtc || ''),
            updatedAtUtc: String(n.updatedAtUtc || ''),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export async function upsertCatalogCategoryNodeInShop(
  shopId: string,
  user: User,
  input: {
    id?: string;
    name: string;
    urduName?: string;
    level: CatalogCategoryLevel;
    parentId?: string | null;
    parentName?: string;
    defaultUnit?: string;
    defaultSeason?: ProductSeason;
    disabled?: boolean;
  }
): Promise<CatalogCategoryNode> {
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canManageStock &&
    !user.permissions.canManagePurchases
  ) {
    throw new Error('Permission denied to manage categories.');
  }
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Category name is required.');
  }
  const cleanParentId = input.parentId || null;
  const cleanParentName = (input.parentName || '').trim();
  const nowUtc = getUtcIsoNow();
  const id = input.id || `catnode_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

  // Duplicate check within same level + parent
  const existingSnap = await getDocs(
    query(collection(db, 'shops', shopId, 'catalog_categories'), where('level', '==', input.level), limit(500))
  );
  const dup = existingSnap.docs.find((d) => {
    if (d.id === id) return false;
    const data = d.data() as Record<string, unknown>;
    const sameName = String(data.name || '').trim().toLowerCase() === cleanName.toLowerCase();
    const sameParent =
      (String(data.parentId || '') === String(cleanParentId || '')) &&
      (String(data.parentName || '').trim().toLowerCase() === cleanParentName.toLowerCase());
    return sameName && sameParent;
  });
  if (dup) {
    throw new Error(`Duplicate Category: "${cleanName}" already exists under this level.`);
  }

  const node: CatalogCategoryNode = {
    id,
    shopId,
    name: cleanName,
    urduName: (input.urduName || '').trim(),
    level: input.level,
    parentId: cleanParentId,
    parentName: cleanParentName,
    defaultUnit: (input.defaultUnit || 'Piece').trim() || 'Piece',
    defaultSeason: input.defaultSeason || 'All Season',
    disabled: Boolean(input.disabled),
    isCustom: true,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'shops', shopId, 'catalog_categories', id), node, { merge: true }).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/catalog_categories/${id}`)
  );

  return node;
}

export async function toggleCatalogCategoryDisabledInShop(
  shopId: string,
  user: User,
  nodeId: string,
  disabled: boolean
): Promise<void> {
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canManageStock &&
    !user.permissions.canManagePurchases
  ) {
    throw new Error('Permission denied.');
  }
  await updateDoc(doc(db, 'shops', shopId, 'catalog_categories', nodeId), {
    disabled,
    updatedAtUtc: getUtcIsoNow(),
  }).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/catalog_categories/${nodeId}`)
  );
}

export async function deleteCustomCatalogCategoryNodeInShop(
  shopId: string,
  user: User,
  nodeId: string
): Promise<void> {
  if (user.role !== 'owner' && user.role !== 'super_admin' && !user.permissions.canDeleteProduct) {
    throw new Error('Permission denied.');
  }
  await deleteDoc(doc(db, 'shops', shopId, 'catalog_categories', nodeId)).catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/catalog_categories/${nodeId}`)
  );
}

// ── Shop Universal Color & Shade Master CRUD (Expandable Unlimited Custom Colors) ──
export function subscribeShopCatalogColors(
  shopId: string,
  onData: (colors: CatalogColorItem[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/catalog_colors`;
  return onSnapshot(
    query(collection(db, path), limit(1000)),
    (snap) => {
      const list: CatalogColorItem[] = snap.docs
        .map((d) => {
          const c = d.data() as Record<string, unknown>;
          return {
            id: String(c.id || d.id),
            shopId,
            name: String(c.name || ''),
            urduName: String(c.urduName || ''),
            group: String(c.group || 'Custom Shop Shades'),
            shadeTone: (String(c.shadeTone || 'Custom') as ColorShadeTone) || 'Custom',
            hexCode: String(c.hexCode || '#D4AF37'),
            colorCode: String(c.colorCode || ''),
            disabled: Boolean(c.disabled),
            isCustom: c.isCustom !== false,
            isBuiltInOverride: Boolean(c.isBuiltInOverride),
            createdAtUtc: String(c.createdAtUtc || ''),
            updatedAtUtc: String(c.updatedAtUtc || ''),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export async function upsertCatalogColorInShop(
  shopId: string,
  user: User,
  input: {
    id?: string;
    name: string;
    urduName?: string;
    group?: string;
    shadeTone?: ColorShadeTone;
    hexCode?: string;
    colorCode?: string;
    disabled?: boolean;
    isCustom?: boolean;
    isBuiltInOverride?: boolean;
  }
): Promise<CatalogColorItem> {
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canManageStock &&
    !user.permissions.canManagePurchases
  ) {
    throw new Error('Permission denied to manage shop colors.');
  }
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Color name is required.');
  }
  const nowUtc = getUtcIsoNow();
  const id = input.id || `clr_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

  // Duplicate check within custom shop colors (case-insensitive)
  const existingSnap = await getDocs(
    query(collection(db, 'shops', shopId, 'catalog_colors'), limit(1000))
  );
  const dup = existingSnap.docs.find((d) => {
    if (d.id === id) return false;
    const data = d.data() as Record<string, unknown>;
    return String(data.name || '').trim().toLowerCase() === cleanName.toLowerCase();
  });
  if (dup) {
    throw new Error(`Duplicate Color: "${cleanName}" is already saved in your shop colors.`);
  }

  const item: CatalogColorItem = {
    id,
    shopId,
    name: cleanName,
    urduName: (input.urduName || '').trim(),
    group: (input.group || 'Custom Shop Shades').trim(),
    shadeTone: input.shadeTone || 'Custom',
    hexCode: (input.hexCode || '#D4AF37').trim(),
    colorCode: (input.colorCode || '').trim(),
    disabled: Boolean(input.disabled),
    isCustom: input.isCustom !== false,
    isBuiltInOverride: Boolean(input.isBuiltInOverride),
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'shops', shopId, 'catalog_colors', id), item, { merge: true }).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/catalog_colors/${id}`)
  );
  return item;
}

export async function toggleCatalogColorDisabledInShop(
  shopId: string,
  user: User,
  colorId: string,
  disabled: boolean,
  builtInMeta?: {
    name: string;
    urduName?: string;
    group?: string;
    shadeTone?: ColorShadeTone;
    hexCode?: string;
  }
): Promise<void> {
  if (
    user.role !== 'owner' &&
    user.role !== 'super_admin' &&
    !user.permissions.canManageStock &&
    !user.permissions.canManagePurchases
  ) {
    throw new Error('Permission denied.');
  }
  const ref = doc(db, 'shops', shopId, 'catalog_colors', colorId);
  const snap = await getDoc(ref);
  if (!snap.exists() && builtInMeta) {
    const nowUtc = getUtcIsoNow();
    const overrideDoc: CatalogColorItem = {
      id: colorId,
      shopId,
      name: builtInMeta.name,
      urduName: builtInMeta.urduName || '',
      group: builtInMeta.group || 'Master Color List',
      shadeTone: builtInMeta.shadeTone || 'Basic',
      hexCode: builtInMeta.hexCode || '#64748B',
      disabled,
      isCustom: false,
      isBuiltInOverride: true,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
    };
    await setDoc(ref, overrideDoc).catch((err) =>
      handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/catalog_colors/${colorId}`)
    );
    return;
  }
  await updateDoc(ref, {
    disabled,
    updatedAtUtc: getUtcIsoNow(),
  }).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/catalog_colors/${colorId}`)
  );
}

export async function deleteCustomCatalogColorInShop(
  shopId: string,
  user: User,
  colorId: string
): Promise<void> {
  if (user.role !== 'owner' && user.role !== 'super_admin' && !user.permissions.canDeleteProduct) {
    throw new Error('Permission denied.');
  }
  await deleteDoc(doc(db, 'shops', shopId, 'catalog_colors', colorId)).catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/catalog_colors/${colorId}`)
  );
}

// ── Customers (Unique Deduplication Per Shop) ──
export async function upsertCustomerInShop(
  shopId: string,
  input: {
    customer_code?: string;
    name: string;
    shop_name?: string;
    city?: string;
    phone?: string;
    whatsapp?: string;
    address?: string;
    default_discount_type?: 'none' | 'percentage' | 'fixed';
    default_discount_value?: number;
    notes?: string;
  },
  existingId?: string
): Promise<Customer> {
  const cleanName = input.name.trim();
  const cleanShopName = (input.shop_name || '').trim();
  const cleanCity = (input.city || '').trim();
  const cleanPhone = (input.phone || '').trim();
  const cleanWhatsapp = (input.whatsapp || '').trim();
  const normPhone = normalizePhone(cleanPhone);
  const nowUtc = getUtcIsoNow();

  // Deduplicate within this shop by normalizedPhone OR exact name+phone when creating
  if (!existingId && (normPhone.length >= 7 || cleanName)) {
    const cSnap = await getDocs(query(collection(db, 'shops', shopId, 'customers'), limit(1000)));
    const match = cSnap.docs.find((d) => {
      const c = d.data() as Record<string, unknown>;
      if (normPhone.length >= 7 && String(c.normalizedPhone || '') === normPhone) return true;
      return (
        String(c.name || '').trim().toLowerCase() === cleanName.toLowerCase() &&
        normalizePhone(String(c.phone || '')) === normPhone
      );
    });
    if (match) {
      const d = match.data() as Record<string, unknown>;
      const patchFields: Record<string, unknown> = {};
      if (cleanShopName && !d.shopName) patchFields.shopName = cleanShopName;
      if (cleanCity && !d.city) patchFields.city = cleanCity;
      if (cleanWhatsapp && !d.whatsapp) patchFields.whatsapp = cleanWhatsapp;
      if ((input.address || '').trim() && !d.address) patchFields.address = (input.address || '').trim();
      if (Object.keys(patchFields).length > 0) {
        patchFields.updatedAtUtc = nowUtc;
        await setDoc(doc(db, 'shops', shopId, 'customers', match.id), patchFields, { merge: true }).catch(
          () => {}
        );
      }
      return {
        id: match.id,
        customer_code: String(d.customerCode || ''),
        name: String(d.name || cleanName),
        shop_name: cleanShopName || String(d.shopName || ''),
        city: cleanCity || String(d.city || ''),
        phone: String(d.phone || cleanPhone),
        whatsapp: cleanWhatsapp || String(d.whatsapp || ''),
        address: (input.address || '').trim() || String(d.address || ''),
        total_purchases: 0,
        total_payments: 0,
        outstanding_dues: 0,
        default_discount_type: (d.defaultDiscountType as 'none' | 'percentage' | 'fixed') || 'none',
        default_discount_value: Number(d.defaultDiscountValue || 0),
        notes: String(d.notes || ''),
        created_at: String(d.createdAtUtc || nowUtc),
      };
    }
  }

  const id = existingId || `cust_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  let existingCreatedAt = nowUtc;
  let existingCode = '';
  if (existingId) {
    const prevSnap = await getDoc(doc(db, 'shops', shopId, 'customers', existingId)).catch(() => null);
    if (prevSnap?.exists()) {
      existingCreatedAt = String(prevSnap.data()?.createdAtUtc || nowUtc);
      existingCode = String(prevSnap.data()?.customerCode || '');
    }
  }
  const customerCode =
    (input.customer_code || '').trim().toUpperCase() ||
    existingCode ||
    `CUST-${Math.floor(1000 + Math.random() * 9000)}`;
  const cDoc = {
    id,
    shopId,
    customerCode,
    name: cleanName,
    shopName: cleanShopName,
    city: cleanCity,
    phone: cleanPhone,
    whatsapp: cleanWhatsapp,
    normalizedPhone: normPhone,
    address: (input.address || '').trim(),
    defaultDiscountType: input.default_discount_type || 'none',
    defaultDiscountValue: Math.max(0, Number(input.default_discount_value || 0)),
    notes: (input.notes || '').trim(),
    createdAtUtc: existingCreatedAt,
    updatedAtUtc: nowUtc,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', shopId, 'customers', id), cDoc, { merge: true });
  if (!existingId) {
    batch.set(doc(db, 'shops', shopId, 'customer_ledgers', id), {
      customerId: id,
      shopId,
      totalPurchases: 0,
      totalPayments: 0,
      outstandingDues: 0,
      lastRecoveryAmount: 0,
      lastRecoveryDate: '',
      billCount: 0,
      updatedAtUtc: nowUtc,
    });
  }
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/customers/${id}`)
  );

  return {
    id,
    customer_code: customerCode,
    name: cleanName,
    shop_name: cleanShopName,
    city: cleanCity,
    phone: cleanPhone,
    whatsapp: cleanWhatsapp,
    address: cDoc.address,
    total_purchases: 0,
    total_payments: 0,
    outstanding_dues: 0,
    default_discount_type: cDoc.defaultDiscountType,
    default_discount_value: cDoc.defaultDiscountValue,
    notes: cDoc.notes,
    created_at: existingCreatedAt,
  };
}

// ── Atomic POS & Bill Creation Transaction ──
export async function createBillAtomicInShop(
  shopId: string,
  shopName: string,
  ownerUid: string,
  user: User,
  payload: {
    client_request_id: string;
    tx_date?: string;
    customer_id?: string | null;
    customer_name?: string;
    customer_phone?: string;
    customer_shop_name?: string;
    customer_shop_code?: string;
    customer_city?: string;
    customer_address?: string;
    customer_whatsapp?: string;
    apply_customer_discount?: boolean;
    extra_bill_discount_type?: 'none' | 'percentage' | 'fixed';
    extra_bill_discount_value?: number;
    tax_pct?: number;
    delivery_charges?: number;
    discount_reason?: string;
    payment_method: string;
    amount_received: number;
    seller_name?: string;
    invoice_number?: string;
    invoice_title?: string;
    terms?: string;
    custom_company_name?: string;
    custom_company_phone?: string;
    custom_company_address?: string;
    custom_logo_url?: string;
    default_copy_type?: Sale['default_copy_type'];
    notes?: string;
    items: Array<{
      product_id: string | null;
      is_custom?: boolean;
      product_name?: string;
      brand_name?: string;
      quality?: string;
      color?: string;
      size?: string;
      quantity: number;
      unit_price?: number;
      item_discount_type?: 'none' | 'percentage' | 'fixed';
      item_discount_value?: number;
      // Optional Fabric / Thaan / Unstitched Suit Metadata (NEVER includes cost/profit!)
      sale_mode?: 'full_thaan' | 'fabric_cut' | 'complete_suit' | 'suit_piece' | 'standard';
      thaan_id?: string;
      thaan_code?: string;
      measurement_unit?: 'meter' | 'yard' | 'gaz' | 'foot' | 'inch' | 'custom';
      unit_label?: string;
      remaining_after_sale?: number;
      design?: string;
      suit_pieces_label?: string;
    }>;
  }
): Promise<{ sale: Sale | null; shell: EmployeeBillShell }> {
  const reqId = (payload.client_request_id || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, '');
  const saleId = `sale_${reqId}`;
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const txDate = payload.tx_date && /^\d{4}-\d{2}-\d{2}$/.test(payload.tx_date) ? payload.tx_date : pkt.isoDate;
  const txPktParts = formatUtcToKarachi(`${txDate}T12:00:00Z`);

  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const canReadCosts = isOwner || user.permissions.canViewPurchasePrice;

  const result = await runTransaction(db, async (tx) => {
    const shellRef = doc(db, 'shops', shopId, 'bills_employee', saleId);
    const existingShell = await tx.get(shellRef);
    if (existingShell.exists()) {
      const sShell = existingShell.data() as EmployeeBillShell;
      return { duplicate: true, sale: null as Sale | null, shell: sShell };
    }

    const shopSnap = await tx.get(doc(db, 'shops', shopId)).catch(() => null);
    const liveShopData = shopSnap && shopSnap.exists() ? (shopSnap.data() as Record<string, unknown>) : {};

    // Read catalog items + optional customer + optional cost docs BEFORE any write
    const catalogIds = Array.from(
      new Set(payload.items.map((it) => it.product_id).filter((x): x is string => Boolean(x)))
    );
    const prodSnaps = new Map<string, Record<string, unknown>>();
    const costSnaps = new Map<string, number>();

    for (const pid of catalogIds) {
      const pSnap = await tx.get(doc(db, 'shops', shopId, 'products', pid));
      if (!pSnap.exists()) {
        throw new Error(`Product ${pid} not found in this shop.`);
      }
      prodSnaps.set(pid, pSnap.data() as Record<string, unknown>);
      if (canReadCosts) {
        const cSnap = await tx.get(doc(db, 'shops', shopId, 'product_costs', pid));
        if (cSnap.exists()) {
          costSnaps.set(pid, Number(cSnap.data()?.purchasePrice || 0));
        }
      }
    }

    let custDocData: Record<string, unknown> | null = null;
    let custLedgerData: Record<string, unknown> | null = null;
    if (payload.customer_id) {
      const custSnap = await tx.get(doc(db, 'shops', shopId, 'customers', payload.customer_id));
      if (custSnap.exists()) {
        custDocData = custSnap.data() as Record<string, unknown>;
      }
      if (isOwner || user.permissions.canManageCustomers) {
        const legSnap = await tx.get(doc(db, 'shops', shopId, 'customer_ledgers', payload.customer_id));
        if (legSnap.exists()) {
          custLedgerData = legSnap.data() as Record<string, unknown>;
        }
      }
    }

    // Aggregate quantities per productId in case duplicate product rows exist
    // Preserves 3-decimal fractional quantities for fabric_cut while keeping standard items exact integers
    const normalizeItemQty = (it: { quantity: number; sale_mode?: string }) => {
      const raw = Number(it.quantity) || 0;
      if (it.sale_mode === 'fabric_cut' || it.sale_mode === 'full_thaan') {
        return Math.max(0.001, Math.round(raw * 1000) / 1000);
      }
      return Math.max(1, Math.floor(raw || 1));
    };
    const qtyByProd = new Map<string, number>();
    for (const it of payload.items) {
      const q = normalizeItemQty(it);
      if (it.product_id) {
        qtyByProd.set(it.product_id, Math.round(((qtyByProd.get(it.product_id) || 0) + q) * 1000) / 1000);
      }
    }

    for (const [pid, needQty] of qtyByProd.entries()) {
      const p = prodSnaps.get(pid)!;
      const avail = Number(p.quantity || 0);
      if (avail < needQty) {
        throw new Error(`Insufficient stock for "${String(p.name)}": available ${avail}, requested ${needQty}.`);
      }
    }

    // Calculate authoritative pricing
    let originalSubtotal = 0;
    let productDiscountTotal = 0;
    let totalCogs = 0;
    let totalUnits = 0;

    const lineItems: SaleItem[] = payload.items.map((it, idx) => {
      const qty = normalizeItemQty(it);
      totalUnits = Math.round((totalUnits + qty) * 1000) / 1000;
      if (it.product_id && prodSnaps.has(it.product_id)) {
        const p = prodSnaps.get(it.product_id)!;
        const regPrice = Number(p.regularSellingPrice || 0);
        const dbDiscType = (p.discountType as 'none' | 'percentage' | 'fixed') || 'none';
        const dbDiscAmt = Number(p.discountAmount || 0);
        const unitFinal = computeFinalSellingPrice(regPrice, dbDiscType, dbDiscAmt);
        const discPerUnit = Math.max(0, regPrice - unitFinal);
        const purchasePrice = costSnaps.get(it.product_id) || 0;
        const lineSub = Number((regPrice * qty).toFixed(2));
        const lineTot = Number((unitFinal * qty).toFixed(2));
        const lineCogs = Number((purchasePrice * qty).toFixed(2));
        originalSubtotal += lineSub;
        productDiscountTotal += Number((discPerUnit * qty).toFixed(2));
        totalCogs += lineCogs;

        return {
          id: `li_${idx}_${reqId.slice(0, 8)}`,
          sale_id: saleId,
          product_id: it.product_id,
          product_code: String(p.productCode || ''),
          product_name: String(p.name || ''),
          category: String(p.category || ''),
          subcategory: String(p.subcategory || ''),
          brand_name: String(p.brandName || ''),
          quality: String(p.quality || ''),
          color: String(p.color || ''),
          color_shade: String(p.colorShade || ''),
          secondary_colors: Array.isArray(p.secondaryColors) ? p.secondaryColors.map(String) : [],
          color_pattern: String(p.colorPattern || ''),
          size: String(p.size || ''),
          unit: String(p.unit || 'Piece'),
          quantity: qty,
          returned_quantity: 0,
          exchanged_quantity: 0,
          purchase_price: purchasePrice,
          regular_price: regPrice,
          product_discount: discPerUnit,
          customer_discount: 0,
          item_discount_type: dbDiscType,
          item_discount_value: dbDiscAmt,
          unit_final_price: unitFinal,
          line_subtotal: lineSub,
          line_total: lineTot,
          line_cogs: lineCogs,
          is_custom: 0,
          ...(it.sale_mode ? { sale_mode: it.sale_mode } : {}),
          ...(it.thaan_id ? { thaan_id: it.thaan_id } : {}),
          ...(it.thaan_code ? { thaan_code: it.thaan_code } : {}),
          ...(it.measurement_unit ? { measurement_unit: it.measurement_unit } : {}),
          ...(it.unit_label ? { unit_label: it.unit_label } : {}),
          ...(typeof it.remaining_after_sale === 'number' ? { remaining_after_sale: it.remaining_after_sale } : {}),
          ...(it.design ? { design: it.design } : {}),
          ...(it.suit_pieces_label ? { suit_pieces_label: it.suit_pieces_label } : {}),
        };
      }

      // Custom manual line item
      const regPrice = Math.max(0, Number(it.unit_price || 0));
      const dType = it.item_discount_type || 'none';
      const dVal = Math.max(0, Number(it.item_discount_value || 0));
      const unitFinal = computeFinalSellingPrice(regPrice, dType, dVal);
      const discPerUnit = Math.max(0, regPrice - unitFinal);
      const lineSub = Number((regPrice * qty).toFixed(2));
      const lineTot = Number((unitFinal * qty).toFixed(2));
      originalSubtotal += lineSub;
      productDiscountTotal += Number((discPerUnit * qty).toFixed(2));

      return {
        id: `li_${idx}_${reqId.slice(0, 8)}`,
        sale_id: saleId,
        product_id: null,
        product_code: 'CUSTOM',
        product_name: (it.product_name || 'Custom Garment').trim(),
        brand_name: (it.brand_name || '').trim(),
        quality: (it.quality || '').trim(),
        color: (it.color || '').trim(),
        size: (it.size || '').trim(),
        quantity: qty,
        returned_quantity: 0,
        exchanged_quantity: 0,
        purchase_price: 0,
        regular_price: regPrice,
        product_discount: discPerUnit,
        customer_discount: 0,
        item_discount_type: dType,
        item_discount_value: dVal,
        unit_final_price: unitFinal,
        line_subtotal: lineSub,
        line_total: lineTot,
        line_cogs: 0,
        is_custom: 1,
        ...(it.sale_mode ? { sale_mode: it.sale_mode } : {}),
        ...(it.thaan_id ? { thaan_id: it.thaan_id } : {}),
        ...(it.thaan_code ? { thaan_code: it.thaan_code } : {}),
        ...(it.measurement_unit ? { measurement_unit: it.measurement_unit } : {}),
        ...(it.unit_label ? { unit_label: it.unit_label } : {}),
        ...(typeof it.remaining_after_sale === 'number' ? { remaining_after_sale: it.remaining_after_sale } : {}),
        ...(it.design ? { design: it.design } : {}),
        ...(it.suit_pieces_label ? { suit_pieces_label: it.suit_pieces_label } : {}),
      };
    });

    const afterProd = Math.max(0, originalSubtotal - productDiscountTotal);
    let customerDiscountTotal = 0;
    if (
      payload.apply_customer_discount &&
      custDocData &&
      String(custDocData.defaultDiscountType || 'none') !== 'none'
    ) {
      const cType = String(custDocData.defaultDiscountType);
      const cVal = Number(custDocData.defaultDiscountValue || 0);
      customerDiscountTotal =
        cType === 'percentage'
          ? Number(((afterProd * Math.min(100, cVal)) / 100).toFixed(2))
          : Number(Math.min(afterProd, Math.max(0, cVal)).toFixed(2));
    }

    const afterCust = Math.max(0, afterProd - customerDiscountTotal);
    let extraDiscount = 0;
    const extraType = payload.extra_bill_discount_type || 'none';
    const extraVal = Math.max(0, Number(payload.extra_bill_discount_value || 0));
    if (extraType === 'percentage' && extraVal > 0) {
      if (user.role === 'employee' && extraVal > user.maxDiscountPct) {
        throw new Error(`Discount exceeds your employee cap (${user.maxDiscountPct}%).`);
      }
      extraDiscount = Number(((afterCust * Math.min(100, extraVal)) / 100).toFixed(2));
    } else if (extraType === 'fixed' && extraVal > 0) {
      if (user.role === 'employee' && extraVal > user.maxDiscountFixed) {
        throw new Error(`Discount exceeds your employee cap (${user.maxDiscountFixed} PKR).`);
      }
      extraDiscount = Number(Math.min(afterCust, extraVal).toFixed(2));
    }

    const totalDiscount = Number((productDiscountTotal + customerDiscountTotal + extraDiscount).toFixed(2));
    const taxable = Math.max(0, originalSubtotal - totalDiscount);
    const taxPct = Math.max(0, Math.min(100, Number(payload.tax_pct || 0)));
    const taxAmount = taxPct > 0 ? Number(((taxable * taxPct) / 100).toFixed(2)) : 0;
    const deliveryCharges = Math.max(0, Number(payload.delivery_charges || 0));
    const finalPayable = Number((taxable + taxAmount + deliveryCharges).toFixed(2));
    const amountReceived =
      payload.payment_method === 'Credit / Udhaar'
        ? Math.min(finalPayable, Math.max(0, Number(payload.amount_received || 0)))
        : Math.min(finalPayable, Math.max(0, Number(payload.amount_received ?? finalPayable)));
    const remainingBalance = Math.max(0, Number((finalPayable - amountReceived).toFixed(2)));
    const grossProfit = Number((taxable - totalCogs).toFixed(2));

    const previousBalance = Math.max(0, Number(custLedgerData?.outstandingDues || 0));
    const lastRecoveryAmount = Math.max(0, Number(custLedgerData?.lastRecoveryAmount || 0));
    const lastRecoveryDate = String(custLedgerData?.lastRecoveryDate || '');
    const totalOutstanding = Number((previousBalance + finalPayable).toFixed(2));

    const resolvedSellerShopName =
      payload.custom_company_name?.trim() || String(liveShopData.name || shopName || 'CLOTHING SHOP');
    const resolvedSellerCodePrefix = String(
      liveShopData.businessShopCode || liveShopData.shopCode || 'INV'
    )
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 6)
      .toUpperCase() || 'INV';
    const invoiceNum =
      payload.invoice_number?.trim() ||
      `${resolvedSellerCodePrefix}-${txDate.slice(0, 4)}-${Math.floor(10000 + Math.random() * 89999)}`;
    const txId = `TXN-${Date.now().toString(36).toUpperCase()}`;

    // 1. Deduct stock (including remainingMeters for fabric rolls/meters) & record stock movements
    for (const [pid, dedQty] of qtyByProd.entries()) {
      const p = prodSnaps.get(pid)!;
      const oldQty = Number(p.quantity || 0);
      const newQty = oldQty - dedQty;
      const oldRemMeters = Number(p.remainingMeters || 0);
      const nextRemMeters = oldRemMeters > 0 ? Math.max(0, Number((oldRemMeters - dedQty).toFixed(2))) : oldRemMeters;
      tx.update(doc(db, 'shops', shopId, 'products', pid), {
        quantity: newQty,
        remainingMeters: nextRemMeters,
        updatedAtUtc: nowUtc,
      });
      if (canReadCosts) {
        const unitCost = costSnaps.get(pid) || 0;
        tx.set(
          doc(db, 'shops', shopId, 'product_costs', pid),
          {
            productId: pid,
            shopId,
            purchasePrice: unitCost,
            totalPurchaseValue: Number((unitCost * newQty).toFixed(2)),
            updatedAtUtc: nowUtc,
          },
          { merge: true }
        );
      }
      const sellerDisplayName = (payload.seller_name || '').trim() || user.name || 'Staff';
      const movId = `mov_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      tx.set(doc(db, 'shops', shopId, 'stock_movements', movId), {
        id: movId,
        shopId,
        productId: pid,
        productName: String(p.name || ''),
        movementType: 'SALE',
        quantityDelta: -dedQty,
        previousQty: oldQty,
        newQty,
        referenceId: invoiceNum,
        notes: `Bill ${invoiceNum}`,
        employeeId: user.id,
        employeeName: sellerDisplayName,
        txDate,
        txTime: pkt.timeStr,
        createdAtUtc: nowUtc,
      });
    }

    const sellerDisplayName = (payload.seller_name || '').trim() || user.name || 'Staff';

    // 2. Customer ledger update if linked and permitted
    if (payload.customer_id && (isOwner || user.permissions.canManageCustomers)) {
      const prevPurchases = Number(custLedgerData?.totalPurchases || 0);
      const prevPayments = Number(custLedgerData?.totalPayments || 0);
      const prevDues = Number(custLedgerData?.outstandingDues || 0);
      const prevCount = Number(custLedgerData?.billCount || 0);
      tx.set(doc(db, 'shops', shopId, 'customer_ledgers', payload.customer_id), {
        customerId: payload.customer_id,
        shopId,
        totalPurchases: Number((prevPurchases + finalPayable).toFixed(2)),
        totalPayments: Number((prevPayments + amountReceived).toFixed(2)),
        outstandingDues: Number((prevDues + remainingBalance).toFixed(2)),
        lastRecoveryAmount,
        lastRecoveryDate,
        billCount: prevCount + 1,
        updatedAtUtc: nowUtc,
      });
    }

    const sellerEmailRaw = String(liveShopData.ownerEmail || '');
    const sellerEmailClean = sellerEmailRaw.includes('@muzammil.local') ? '' : sellerEmailRaw;
    const resolvedCurrency = String(liveShopData.currency || 'PKR');

    // 3. Full Financial Sale Doc (Owner & Super Admin ONLY)
    const saleRecord = {
      id: saleId,
      shopId,
      shopName: resolvedSellerShopName,
      ownerUid,
      invoiceNumber: invoiceNum,
      txId,
      clientRequestId: reqId,
      customerId: payload.customer_id || null,
      customerName: custDocData
        ? String(custDocData.name)
        : payload.customer_name?.trim() || 'Walk-in Customer',
      customerPhone: custDocData ? String(custDocData.phone || '') : payload.customer_phone || '',
      customerShopName: custDocData
        ? String(custDocData.shopName || '')
        : (payload.customer_shop_name || '').trim(),
      customerShopCode: custDocData
        ? String(custDocData.customerCode || '')
        : (payload.customer_shop_code || '').trim(),
      customerCity: custDocData ? String(custDocData.city || '') : (payload.customer_city || '').trim(),
      customerAddress: custDocData
        ? String(custDocData.address || '')
        : (payload.customer_address || '').trim(),
      customerWhatsapp: custDocData
        ? String(custDocData.whatsapp || '')
        : (payload.customer_whatsapp || '').trim(),
      employeeUid: user.id,
      employeeCode: user.employeeCode || '',
      employeeEmail: user.contactEmail || user.email || '',
      employeeName: sellerDisplayName,
      sellerName: sellerDisplayName,
      verificationId: deriveInvoiceVerificationId(shopId, saleId, invoiceNum),
      invoiceStatus: 'valid',
      originalSubtotal,
      productDiscountTotal,
      customerDiscountTotal,
      extraBillDiscountType: extraType,
      extraBillDiscountValue: extraVal,
      extraBillDiscountAmount: extraDiscount,
      discountReason: (payload.discount_reason || '').trim(),
      adminApprovedBy: '',
      totalDiscount,
      taxPct,
      taxAmount,
      deliveryCharges,
      finalPayable,
      amountReceived,
      remainingBalance,
      previousBalance,
      lastRecoveryAmount,
      lastRecoveryDate,
      totalOutstanding,
      paymentMethod: payload.payment_method,
      currency: resolvedCurrency,
      totalCogs,
      grossProfit,
      txDate,
      txTime: pkt.timeStr,
      txDay: Number(txDate.slice(8, 10)),
      txMonth: Number(txDate.slice(5, 7)),
      txYear: Number(txDate.slice(0, 4)),
      txDayName: txPktParts.dayName,
      invoiceTitle: payload.invoice_title || 'INVOICE',
      terms: payload.terms || '',
      customCompanyName: resolvedSellerShopName,
      customCompanyPhone:
        payload.custom_company_phone?.trim() ||
        String(liveShopData.phone || liveShopData.ownerPhone || ''),
      customCompanyAddress:
        payload.custom_company_address?.trim() || String(liveShopData.address || ''),
      customLogoUrl: payload.custom_logo_url || String(liveShopData.logoUrl || ''),
      sellerShopName: resolvedSellerShopName,
      sellerOwnerName: String(liveShopData.ownerName || ''),
      sellerShopCode: String(liveShopData.businessShopCode || liveShopData.shopCode || ''),
      sellerCity: String(liveShopData.city || ''),
      sellerArea: String(liveShopData.area || ''),
      sellerProvince: String(liveShopData.province || ''),
      sellerCountry: String(liveShopData.ownerCountryName || ''),
      sellerAddress: payload.custom_company_address?.trim() || String(liveShopData.address || ''),
      sellerPhone:
        payload.custom_company_phone?.trim() ||
        String(liveShopData.phone || liveShopData.ownerPhone || ''),
      sellerWhatsapp: String(liveShopData.ownerWhatsApp || ''),
      sellerEmail: sellerEmailClean,
      sellerLogoUrl: payload.custom_logo_url || String(liveShopData.logoUrl || ''),
      reprintCount: 0,
      defaultCopyType: payload.default_copy_type || 'ORIGINAL SALE',
      notes: (payload.notes || '').trim(),
      createdAtUtc: nowUtc,
      items: lineItems,
    };

    // 4. Strictly Non-Financial Employee Confirmation Shell (ZERO prices or totals!)
    const employeeShell: EmployeeBillShell = {
      id: saleId,
      shopId,
      invoiceNumber: invoiceNum,
      txId,
      clientRequestId: reqId,
      employeeUid: user.id,
      employeeName: sellerDisplayName,
      customerName: saleRecord.customerName,
      itemCount: lineItems.length,
      totalUnits,
      status: 'completed',
      txDate,
      txTime: pkt.timeStr,
      createdAtUtc: nowUtc,
    };

    tx.set(doc(db, 'shops', shopId, 'sales', saleId), saleRecord);
    tx.set(doc(db, 'platform_sales', saleId), saleRecord);
    tx.set(shellRef, employeeShell);

    return {
      duplicate: false,
      sale: isOwner ? mapSaleDocToSale(saleRecord as unknown as Record<string, unknown>) : null,
      shell: employeeShell,
    };
  }).catch((err) => handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/sales/${saleId}`));

  if (!result.duplicate) {
    // Sync privacy-safe invoice verification snapshot for QR scanning (non-fatal)
    if (result.sale) {
      void syncInvoiceVerificationRecord({
        shopId,
        sale: result.sale,
        settings: null,
        status: 'valid',
      });
    }
    // Automatic bilingual alert to Shop Owner when an employee finalizes a new sale
    if (user.role === 'employee' && user.ownerId && user.ownerId !== user.id) {
      void sendBilingualOwnerAlert({
        ownerUid: user.ownerId,
        shopId,
        actor: user,
        type: 'employee_activity',
        invoiceNumber: result.shell.invoiceNumber,
        titleEn: 'New Employee Sale Finalized',
        titleUr: 'ملازم کی نئی فروخت مکمل ہو گئی',
        messageEn: `${user.name} (${user.employeeCode || 'Staff'}) finalized invoice ${result.shell.invoiceNumber} (${result.shell.totalUnits} items).`,
        messageUr: `${user.name} (${user.employeeCode || 'اسٹاف'}) نے انوائس ${result.shell.invoiceNumber} (${result.shell.totalUnits} اشیاء) مکمل کی۔`,
      });
    }
  }

  return { sale: result.sale, shell: result.shell };
}

export async function deleteBillInShop(shopId: string, sale: Sale, owner: User): Promise<void> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can delete bills.');
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'shops', shopId, 'sales', sale.id));
  batch.delete(doc(db, 'platform_sales', sale.id));
  batch.delete(doc(db, 'shops', shopId, 'bills_employee', sale.id));
  const cancelAuditId = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const nowUtc = getUtcIsoNow();
  batch.set(doc(db, 'shops', shopId, 'audit_logs', cancelAuditId), {
    id: cancelAuditId,
    shopId,
    actorUid: owner.id,
    actorName: owner.name || 'Owner',
    action: 'BILL_CANCELLED',
    entityType: 'invoice',
    entityId: sale.id,
    invoiceNumber: sale.invoice_number,
    finalPayable: Number(sale.final_payable || 0),
    details: `Invoice ${sale.invoice_number} cancelled/removed by ${owner.name || 'Owner'}. Original verification record permanently marked CANCELLED.`,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/sales/${sale.id}`)
  );
  // Mark public verification record as cancelled so scanned QR codes show CANCELLED status permanently
  void syncInvoiceVerificationRecord({
    shopId,
    sale,
    settings: null,
    status: 'cancelled',
  });
}

// ── Expenses, Payments, Purchases, Suppliers, Discounts, Returns, Exchanges ──

export async function fetchShopExpenses(shopId: string): Promise<Expense[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'expenses'), orderBy('createdAtUtc', 'desc'), limit(500))
    );
    return snap.docs.map((d) => d.data() as Expense);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/expenses`);
  }
}

export async function createExpenseInShop(
  shopId: string,
  user: User,
  input: { category: string; amount: number; description: string; notes: string; tx_date: string }
): Promise<void> {
  const id = `exp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const exp = {
    id,
    shopId,
    tx_id: `EXP-${Date.now().toString(36).toUpperCase()}`,
    category: input.category,
    amount: Math.max(0, Number(input.amount)),
    description: input.description.trim(),
    notes: input.notes.trim(),
    employee_name: user.name,
    tx_date: input.tx_date || pkt.isoDate,
    tx_time: pkt.timeStr,
    createdAtUtc: nowUtc,
  };
  await setDoc(doc(db, 'shops', shopId, 'expenses', id), exp).catch((err) =>
    handleFirestoreError(err, OperationType.CREATE, `shops/${shopId}/expenses/${id}`)
  );
}

export async function deleteExpenseInShop(shopId: string, id: string, owner: User): Promise<void> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can delete expenses.');
  }
  await deleteDoc(doc(db, 'shops', shopId, 'expenses', id)).catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/expenses/${id}`)
  );
}

export async function fetchShopPayments(shopId: string): Promise<Payment[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'payments'), orderBy('createdAtUtc', 'desc'), limit(500))
    );
    return snap.docs.map((d) => d.data() as Payment);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/payments`);
  }
}

export async function receiveUdhaarPaymentInShop(
  shopId: string,
  user: User,
  input: { customer: Customer; amount: number; payment_method: string; tx_date: string; notes: string }
): Promise<Payment> {
  const id = `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const amt = Math.max(0, Number(input.amount));

  return runTransaction(db, async (tx) => {
    const legRef = doc(db, 'shops', shopId, 'customer_ledgers', input.customer.id);
    const legSnap = await tx.get(legRef);
    const prev = legSnap.exists()
      ? (legSnap.data() as { totalPurchases: number; totalPayments: number; outstandingDues: number; billCount: number })
      : { totalPurchases: 0, totalPayments: 0, outstandingDues: 0, billCount: 0 };
    const newDues = Math.max(0, Number((prev.outstandingDues - amt).toFixed(2)));
    const receipt: Payment & { shopId: string; createdAtUtc: string } = {
      id,
      shopId,
      receipt_number: `RCP-${Date.now().toString(36).toUpperCase()}`,
      tx_id: `PAY-${Date.now().toString(36).toUpperCase()}`,
      customer_id: input.customer.id,
      customer_name: input.customer.name,
      invoice_number: '',
      amount: amt,
      payment_method: input.payment_method,
      previous_balance: prev.outstandingDues,
      new_balance: newDues,
      notes: input.notes,
      employee_name: user.name,
      tx_date: input.tx_date || pkt.isoDate,
      tx_time: pkt.timeStr,
      createdAtUtc: nowUtc,
    };
    tx.set(doc(db, 'shops', shopId, 'payments', id), receipt);
    tx.set(legRef, {
      customerId: input.customer.id,
      shopId,
      totalPurchases: prev.totalPurchases,
      totalPayments: Number((prev.totalPayments + amt).toFixed(2)),
      outstandingDues: newDues,
      lastRecoveryAmount: amt,
      lastRecoveryDate: input.tx_date || pkt.isoDate,
      billCount: prev.billCount,
      updatedAtUtc: nowUtc,
    });
    return receipt;
  }).catch((err) => handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/payments/${id}`));
}

export async function fetchShopSuppliers(shopId: string): Promise<Supplier[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'suppliers'), limit(200)));
    return snap.docs.map((d) => d.data() as Supplier);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/suppliers`);
  }
}

export async function createSupplierInShop(
  shopId: string,
  input: { name: string; phone: string; address: string; notes: string }
): Promise<void> {
  const id = `sup_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const nowUtc = getUtcIsoNow();
  await setDoc(doc(db, 'shops', shopId, 'suppliers', id), {
    id,
    shopId,
    name: input.name.trim(),
    phone: input.phone.trim(),
    address: input.address.trim(),
    notes: input.notes.trim(),
    total_supplied: 0,
    created_at: nowUtc,
    updated_at: nowUtc,
  }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `shops/${shopId}/suppliers/${id}`));
}

export async function fetchShopPurchases(shopId: string): Promise<Purchase[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'purchases'), orderBy('createdAtUtc', 'desc'), limit(250))
    );
    return snap.docs.map((d) => {
      const p = d.data() as Purchase;
      const subtotal = Number(p.total_amount ?? 0);
      const disc = Number(p.discount_amount ?? 0);
      const extraExp = Number(p.additional_expenses ?? 0);
      const finalAmt = Number(p.final_amount ?? Math.max(0, subtotal - disc + extraExp));
      const paidAmt = Number(p.paid_amount ?? finalAmt);
      const remBal = Number(p.remaining_balance ?? Math.max(0, finalAmt - paidAmt));
      return {
        ...p,
        discount_amount: disc,
        additional_expenses: extraExp,
        final_amount: finalAmt,
        payment_method: p.payment_method || 'Easypaisa',
        payment_status: p.payment_status || (remBal <= 0 ? 'paid' : paidAmt > 0 ? 'partial' : 'unpaid'),
        paid_amount: paidAmt,
        remaining_balance: remBal,
        received_by: p.received_by || p.employee_name || '',
        authorized_by: p.authorized_by || p.employee_name || '',
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/purchases`);
  }
}

export async function createPurchaseAndRestockInShop(
  shopId: string,
  user: User,
  input: {
    supplier_name: string;
    supplier_phone: string;
    purchase_date: string;
    discount_amount?: number;
    additional_expenses?: number;
    payment_method?: string;
    payment_status?: 'paid' | 'partial' | 'unpaid';
    paid_amount?: number;
    received_by?: string;
    authorized_by?: string;
    shop_name?: string;
    notes: string;
    items: Array<{
      product_code?: string;
      barcode?: string;
      product_name: string;
      urdu_name?: string;
      catalog_id?: string;
      category: string;
      subcategory?: string;
      sub_subcategory?: string;
      material?: string;
      brand_name: string;
      quality: string;
      color: string;
      color_shade?: string;
      secondary_colors?: string[];
      color_pattern?: string;
      color_code?: string;
      size: string;
      design?: string;
      season?: string;
      unit?: string;
      quantity: number;
      min_stock_level?: number;
      per_meter_price?: number;
      total_meters?: number;
      purchase_price: number;
      regular_selling_price: number;
      wholesale_price?: number;
      discount_type: 'none' | 'percentage' | 'fixed';
      discount_amount: number;
      offer_status: 'active' | 'inactive' | 'scheduled';
      offer_start_date: string;
      offer_end_date: string;
    }>;
  }
): Promise<Purchase> {
  const purchaseId = `pur_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const purchaseDate = input.purchase_date || pkt.isoDate;
  const shopDisplayName = (input.shop_name || user.shopName || 'MUZAMMIL COLLECTION').trim();
  const cleanSupplierName = input.supplier_name.trim();
  const cleanSupplierPhone = (input.supplier_phone || '').trim();

  // Load current products & suppliers to prevent duplicate SKUs and restock cleanly
  const [prodSnap, supSnap] = await Promise.all([
    getDocs(query(collection(db, 'shops', shopId, 'products'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'suppliers'), limit(250))),
  ]);

  const existingProducts: Product[] = prodSnap.docs.map((d) => {
    const p = d.data() as Record<string, unknown>;
    return {
      id: String(p.id || d.id),
      shopId,
      serial_number: String(p.serialNumber || ''),
      name: String(p.name || ''),
      urdu_name: String(p.urduName || ''),
      catalog_id: String(p.catalogId || ''),
      category: String(p.category || ''),
      subcategory: String(p.subcategory || ''),
      sub_subcategory: String(p.subSubcategory || ''),
      material: String(p.material || ''),
      brand_name: String(p.brandName || ''),
      quality: String(p.quality || ''),
      product_code: String(p.productCode || ''),
      barcode: String(p.barcode || ''),
      color: String(p.color || ''),
      color_shade: String(p.colorShade || p.color_shade || ''),
      secondary_colors: Array.isArray(p.secondaryColors) ? p.secondaryColors.map(String) : [],
      color_pattern: String(p.colorPattern || p.color_pattern || ''),
      color_code: String(p.colorCode || p.color_code || ''),
      size: String(p.size || ''),
      design: String(p.design || ''),
      season: String(p.season || 'All Season'),
      unit: String(p.unit || 'Piece'),
      description: String(p.description || ''),
      quantity: Number(p.quantity || 0),
      min_stock_level: Number(p.minStockLevel ?? 5),
      per_meter_price: Number(p.perMeterPrice || 0),
      total_meters: Number(p.totalMeters || 0),
      remaining_meters: Number(p.remainingMeters || 0),
      purchase_date: String(p.purchaseDate || ''),
      purchase_price: 0,
      regular_selling_price: Number(p.regularSellingPrice || 0),
      wholesale_price: Number(p.wholesalePrice || 0),
      discount_type: (p.discountType as 'none' | 'percentage' | 'fixed') || 'none',
      discount_amount: Number(p.discountAmount || 0),
      discounted_selling_price: Number(p.discountedSellingPrice || p.finalSellingPrice || 0),
      final_selling_price: Number(p.finalSellingPrice || 0),
      total_purchase_value: 0,
      supplier_name: String(p.supplierName || ''),
      shop_name: String(p.shopName || ''),
      image_url: String(p.imageUrl || ''),
      created_by: String(p.createdByName || ''),
      created_at: String(p.createdAtUtc || ''),
      updated_at: String(p.updatedAtUtc || ''),
    };
  });

  let totalQty = 0;
  let totalAmount = 0;
  const purchaseItems = [];

  for (const it of input.items) {
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    const pPrice = Math.max(0, Number(it.purchase_price) || 0);
    const wPrice = Math.max(0, Number(it.wholesale_price || 0));
    const itemMeters = Math.max(0, Number(it.total_meters || 0));
    const itemPerMeterPrice = Math.max(0, Number(it.per_meter_price || 0));
    const cleanCode = (it.product_code || '').trim();
    const cleanBarcode = (it.barcode || '').trim();
    const cleanName = it.product_name.trim().toLowerCase();
    const cleanCat = it.category.trim().toLowerCase();
    const cleanBrand = (it.brand_name || '').trim().toLowerCase();
    const cleanQuality = (it.quality || '').trim().toLowerCase();
    const cleanColor = (it.color || '').trim().toLowerCase();
    const cleanSize = (it.size || '').trim().toLowerCase();
    const cleanDesign = (it.design || '').trim().toLowerCase();
    const cleanPattern = (it.color_pattern || '').trim().toLowerCase();
    const cleanSecKey = (it.secondary_colors || [])
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join('|');

    const matchedExisting = existingProducts.find((ep) => {
      if (cleanCode && ep.product_code.trim().toLowerCase() === cleanCode.toLowerCase()) {
        return true;
      }
      if (cleanBarcode && ep.barcode.trim().toLowerCase() === cleanBarcode.toLowerCase()) {
        return true;
      }
      const epSecKey = (ep.secondary_colors || [])
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean)
        .sort()
        .join('|');
      return (
        ep.name.trim().toLowerCase() === cleanName &&
        ep.category.trim().toLowerCase() === cleanCat &&
        (ep.brand_name || '').trim().toLowerCase() === cleanBrand &&
        (ep.quality || '').trim().toLowerCase() === cleanQuality &&
        (ep.color || '').trim().toLowerCase() === cleanColor &&
        epSecKey === cleanSecKey &&
        (ep.color_pattern || '').trim().toLowerCase() === cleanPattern &&
        (ep.size || '').trim().toLowerCase() === cleanSize &&
        (ep.design || '').trim().toLowerCase() === cleanDesign
      );
    });

    const nextQty = matchedExisting ? matchedExisting.quantity + qty : qty;
    const nextTotalMeters = matchedExisting
      ? Number(((matchedExisting.total_meters || 0) + itemMeters).toFixed(2))
      : itemMeters;
    const nextRemMeters = matchedExisting
      ? Number(((matchedExisting.remaining_meters || 0) + itemMeters).toFixed(2))
      : itemMeters;
    const assignedCode = cleanCode || matchedExisting?.product_code || `MC-${Math.floor(10000 + Math.random() * 90000)}`;

    const prodId = await upsertProductInShop(
      shopId,
      user,
      {
        product_code: assignedCode,
        barcode: cleanBarcode || matchedExisting?.barcode,
        name: it.product_name,
        urdu_name: it.urdu_name ?? matchedExisting?.urdu_name,
        catalog_id: it.catalog_id ?? matchedExisting?.catalog_id,
        category: it.category,
        subcategory: it.subcategory ?? matchedExisting?.subcategory,
        sub_subcategory: it.sub_subcategory ?? matchedExisting?.sub_subcategory,
        material: it.material ?? matchedExisting?.material,
        brand_name: it.brand_name,
        quality: it.quality,
        color: it.color,
        color_shade: it.color_shade ?? matchedExisting?.color_shade,
        secondary_colors: it.secondary_colors ?? matchedExisting?.secondary_colors,
        color_pattern: it.color_pattern ?? matchedExisting?.color_pattern,
        color_code: it.color_code ?? matchedExisting?.color_code,
        size: it.size,
        design: it.design ?? matchedExisting?.design,
        season: it.season ?? matchedExisting?.season,
        unit: it.unit ?? matchedExisting?.unit,
        quantity: nextQty,
        min_stock_level: it.min_stock_level ?? matchedExisting?.min_stock_level ?? 5,
        per_meter_price: itemPerMeterPrice || matchedExisting?.per_meter_price || 0,
        total_meters: nextTotalMeters,
        remaining_meters: nextRemMeters,
        purchase_date: purchaseDate,
        purchase_price: pPrice,
        regular_selling_price: it.regular_selling_price,
        wholesale_price: wPrice || matchedExisting?.wholesale_price || 0,
        discount_type: it.discount_type,
        discount_amount: it.discount_amount,
        supplier_name: cleanSupplierName || 'Direct Purchase',
        shop_name: shopDisplayName,
        adjustment_note: `Purchased +${qty} ${it.unit || 'pcs'}${itemMeters > 0 ? ` (+${itemMeters}m)` : ''}${cleanSupplierName ? ` from ${cleanSupplierName}` : ''}`,
      },
      matchedExisting || null
    );

    if (matchedExisting) {
      matchedExisting.quantity = nextQty;
      matchedExisting.total_meters = nextTotalMeters;
      matchedExisting.remaining_meters = nextRemMeters;
    }

    totalQty += qty;
    totalAmount += Number((qty * pPrice).toFixed(2));
    purchaseItems.push({
      id: `pi_${crypto.randomUUID().slice(0, 8)}`,
      purchase_id: purchaseId,
      product_id: prodId,
      product_code: assignedCode,
      barcode: cleanBarcode || matchedExisting?.barcode || '',
      product_name: it.product_name.trim(),
      category: it.category.trim(),
      brand_name: (it.brand_name || '').trim(),
      quality: (it.quality || '').trim(),
      color: (it.color || '').trim(),
      color_shade: (it.color_shade || '').trim(),
      secondary_colors: Array.isArray(it.secondary_colors) ? it.secondary_colors : [],
      color_pattern: (it.color_pattern || '').trim(),
      color_code: (it.color_code || '').trim(),
      size: (it.size || '').trim(),
      design: (it.design || '').trim(),
      season: (it.season || 'All Season').trim(),
      unit: (it.unit || 'Piece').trim(),
      wholesale_price: wPrice,
      quantity: qty,
      purchase_price: pPrice,
      regular_selling_price: it.regular_selling_price,
      discount_type: it.discount_type,
      discount_amount: it.discount_amount,
      discounted_selling_price: computeFinalSellingPrice(
        it.regular_selling_price,
        it.discount_type,
        it.discount_amount
      ),
      line_total: Number((qty * pPrice).toFixed(2)),
      offer_status: it.offer_status,
      offer_start_date: it.offer_start_date,
      offer_end_date: it.offer_end_date,
    });
  }

  const subtotal = Number(totalAmount.toFixed(2));
  const discountAmt = Math.max(0, Number(input.discount_amount || 0));
  const additionalExp = Math.max(0, Number(input.additional_expenses || 0));
  const finalAmount = Math.max(0, Number((subtotal - discountAmt + additionalExp).toFixed(2)));
  const payStatus = input.payment_status || 'paid';
  const paidAmount =
    payStatus === 'paid'
      ? finalAmount
      : payStatus === 'unpaid'
        ? 0
        : Math.min(finalAmount, Math.max(0, Number(input.paid_amount ?? 0)));
  const remainingBalance = Math.max(0, Number((finalAmount - paidAmount).toFixed(2)));
  const purchaseNumber = `PUR-${Date.now().toString(36).toUpperCase()}`;

  const purchaseRecord: Purchase & { createdAtUtc: string } = {
    id: purchaseId,
    shopId,
    shop_name: shopDisplayName,
    purchase_number: purchaseNumber,
    tx_id: purchaseNumber,
    supplier_id: cleanSupplierName,
    supplier_name: cleanSupplierName,
    supplier_phone: cleanSupplierPhone,
    total_quantity: totalQty,
    total_amount: subtotal,
    discount_amount: discountAmt,
    additional_expenses: additionalExp,
    final_amount: finalAmount,
    payment_method: (input.payment_method || 'Easypaisa').trim(),
    payment_status: payStatus,
    paid_amount: paidAmount,
    remaining_balance: remainingBalance,
    received_by: (input.received_by || user.name).trim(),
    authorized_by: (input.authorized_by || user.name).trim(),
    notes: input.notes.trim(),
    purchase_date: purchaseDate,
    tx_time: pkt.timeStr,
    tx_day: Number(purchaseDate.slice(8, 10)),
    tx_month: Number(purchaseDate.slice(5, 7)),
    tx_year: Number(purchaseDate.slice(0, 4)),
    tx_day_name: formatUtcToKarachi(`${purchaseDate}T12:00:00Z`).dayName,
    employee_id: user.id,
    employee_name: user.name,
    created_at: nowUtc,
    createdAtUtc: nowUtc,
    items: purchaseItems,
  };

  await setDoc(doc(db, 'shops', shopId, 'purchases', purchaseId), purchaseRecord).catch((err) =>
    handleFirestoreError(err, OperationType.CREATE, `shops/${shopId}/purchases/${purchaseId}`)
  );

  // Sync supplier directory cleanly
  if (cleanSupplierName) {
    const existingSupDoc = supSnap.docs.find(
      (d) => String(d.data()?.name || '').trim().toLowerCase() === cleanSupplierName.toLowerCase()
    );
    if (existingSupDoc) {
      const prevSup = existingSupDoc.data() as Supplier;
      await updateDoc(existingSupDoc.ref, {
        phone: cleanSupplierPhone || prevSup.phone || '',
        total_supplied: Number((Number(prevSup.total_supplied || 0) + finalAmount).toFixed(2)),
        updated_at: nowUtc,
      }).catch(() => {});
    } else {
      const supId = `sup_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'shops', shopId, 'suppliers', supId), {
        id: supId,
        shopId,
        name: cleanSupplierName,
        phone: cleanSupplierPhone,
        address: '',
        notes: 'Added via Stock Purchase',
        total_supplied: finalAmount,
        created_at: nowUtc,
        updated_at: nowUtc,
      }).catch(() => {});
    }
  }

  return purchaseRecord;
}

export async function fetchShopDiscounts(shopId: string): Promise<DiscountRule[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'discounts'), limit(200)));
    return snap.docs.map((d) => d.data() as DiscountRule);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/discounts`);
  }
}

export async function createDiscountRuleInShop(
  shopId: string,
  user: User,
  rule: Omit<DiscountRule, 'id' | 'requires_admin_approval' | 'created_by_name' | 'created_at'>
): Promise<void> {
  const id = `disc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const nowUtc = getUtcIsoNow();
  await setDoc(doc(db, 'shops', shopId, 'discounts', id), {
    ...rule,
    id,
    shopId,
    requires_admin_approval: 0,
    created_by_name: user.name,
    created_at: nowUtc,
  }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `shops/${shopId}/discounts/${id}`));
}

export async function updateDiscountStatusInShop(shopId: string, id: string, status: string): Promise<void> {
  await updateDoc(doc(db, 'shops', shopId, 'discounts', id), { status }).catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}/discounts/${id}`)
  );
}

export async function deleteDiscountInShop(shopId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'shops', shopId, 'discounts', id)).catch((err) =>
    handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/discounts/${id}`)
  );
}

export async function fetchShopReturns(shopId: string): Promise<ReturnRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'returns'), limit(250)));
    return snap.docs.map((d) => d.data() as ReturnRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/returns`);
  }
}

export async function fetchShopExchanges(shopId: string): Promise<ExchangeRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'exchanges'), limit(250)));
    return snap.docs.map((d) => d.data() as ExchangeRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/exchanges`);
  }
}

export async function fetchShopAuditLogs(shopId: string): Promise<AuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'audit_logs'), orderBy('createdAtUtc', 'desc'), limit(150))
    );
    return snap.docs.map((d) => {
      const a = d.data() as Record<string, unknown>;
      return {
        id: String(a.id || d.id),
        action: String(a.action || ''),
        entity_type: String(a.entityType || ''),
        entity_id: String(a.entityId || ''),
        details: String(a.details || ''),
        employee_name: String(a.actorName || ''),
        tx_date: String(a.txDate || ''),
        tx_time: String(a.txTime || ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/audit_logs`);
  }
}

// ── Dashboard & P&L Analytics Aggregators (Shop Owner Only) ──

export function buildShopDashboardData(params: {
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  expenses: Expense[];
  payments: Payment[];
  purchases: Purchase[];
  returns: ReturnRecord[];
  exchanges: ExchangeRecord[];
  suppliers: Supplier[];
  selectedYear: number;
  datePreset: DatePreset;
  startDate: string;
  endDate: string;
  canViewProfit: boolean;
  shopCount?: number;
}): DashboardData {
  const {
    products,
    customers,
    sales,
    expenses,
    payments,
    purchases,
    returns,
    exchanges,
    suppliers,
    selectedYear,
    datePreset,
    startDate,
    endDate,
    canViewProfit,
    shopCount = 1,
  } = params;

  const todayInfo = formatUtcToKarachi(new Date());
  const todayRange = resolveKarachiDateRange('today');
  const yesterdayRange = resolveKarachiDateRange('yesterday');
  const monthRange = resolveKarachiDateRange('this_month');
  const yearRange = resolveKarachiDateRange('all', '', '', selectedYear);
  const activeFilterRange = resolveKarachiDateRange(datePreset, startDate, endDate, selectedYear);

  let totalSales = 0;
  let todaySales = 0;
  let yesterdaySales = 0;
  let monthlySales = 0;
  let yearlySales = 0;
  let grossProfit = 0;
  let totalDiscounts = 0;

  let filteredSales = 0;
  let filteredProfit = 0;
  let filteredInvoices = 0;

  const monthlyMap = new Map<number, { sales: number; profit: number }>();
  const dailyMap = new Map<string, { sales: number; profit: number }>();

  for (const s of sales) {
    const amt = Number(s.final_payable || 0);
    const prof = canViewProfit ? Number(s.gross_profit || 0) : 0;
    const disc = Number(s.total_discount || 0);

    totalSales += amt;
    grossProfit += prof;
    totalDiscounts += disc;

    if (isDateInRange(s.tx_date, todayRange)) todaySales += amt;
    if (isDateInRange(s.tx_date, yesterdayRange)) yesterdaySales += amt;
    if (isDateInRange(s.tx_date, monthRange)) monthlySales += amt;
    if (isDateInRange(s.tx_date, yearRange)) {
      yearlySales += amt;
      const m = Number(s.tx_month || s.tx_date.slice(5, 7));
      const mEntry = monthlyMap.get(m) || { sales: 0, profit: 0 };
      mEntry.sales += amt;
      mEntry.profit += prof;
      monthlyMap.set(m, mEntry);
    }

    if (isDateInRange(s.tx_date, activeFilterRange)) {
      filteredSales += amt;
      filteredProfit += prof;
      filteredInvoices += 1;
      const dEntry = dailyMap.get(s.tx_date) || { sales: 0, profit: 0 };
      dEntry.sales += amt;
      dEntry.profit += prof;
      dailyMap.set(s.tx_date, dEntry);
    }
  }

  let totalExpenses = 0;
  let filteredExpenses = 0;
  const expByCat = new Map<string, number>();
  for (const e of expenses) {
    const amt = Number(e.amount || 0);
    totalExpenses += amt;
    expByCat.set(e.category, (expByCat.get(e.category) || 0) + amt);
    if (isDateInRange(e.tx_date, activeFilterRange)) {
      filteredExpenses += amt;
    }
  }

  const totalStockQty = products.reduce((sum, p) => sum + Number(p.quantity || 0), 0);
  const totalStockValue = products.reduce((sum, p) => sum + Number(p.total_purchase_value || 0), 0);
  const lowStockProducts = products
    .filter((p) => p.quantity <= p.min_stock_level)
    .map((p) => ({
      id: p.id,
      name: p.name,
      product_code: p.product_code,
      brand_name: p.brand_name,
      color: p.color,
      size: p.size,
      quantity: p.quantity,
      min_stock_level: p.min_stock_level,
      required_restock: Math.max(0, p.min_stock_level - p.quantity + 5),
    }));

  const stockCatMap = new Map<string, { quantity: number; value: number }>();
  for (const p of products) {
    const prev = stockCatMap.get(p.category) || { quantity: 0, value: 0 };
    prev.quantity += p.quantity;
    prev.value += p.total_purchase_value;
    stockCatMap.set(p.category, prev);
  }

  const totalCustomerPayments = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const outstandingUdhaar = customers.reduce((sum, c) => sum + Number(c.outstanding_dues || 0), 0);
  const totalPurchases = purchases.reduce((sum, p) => sum + Number(p.final_amount ?? p.total_amount ?? 0), 0);
  const netProfit = canViewProfit ? Number((grossProfit - totalExpenses).toFixed(2)) : 0;

  return {
    kpis: {
      totalSales: Number(totalSales.toFixed(2)),
      todaySales: Number(todaySales.toFixed(2)),
      yesterdaySales: Number(yesterdaySales.toFixed(2)),
      monthlySales: Number(monthlySales.toFixed(2)),
      yearlySales: Number(yearlySales.toFixed(2)),
      totalProfit: canViewProfit ? Number(grossProfit.toFixed(2)) : 0,
      grossProfit: canViewProfit ? Number(grossProfit.toFixed(2)) : 0,
      netProfit,
      totalExpenses: Number(totalExpenses.toFixed(2)),
      totalProducts: products.length,
      totalStockQuantity: totalStockQty,
      totalStockPurchaseValue: Number(totalStockValue.toFixed(2)),
      totalCustomers: customers.length,
      totalCustomerPayments: Number(totalCustomerPayments.toFixed(2)),
      outstandingUdhaar: Number(outstandingUdhaar.toFixed(2)),
      totalReturns: returns.length,
      totalExchanges: exchanges.length,
      totalDiscounts: Number(totalDiscounts.toFixed(2)),
      totalSuppliers: suppliers.length,
      totalPurchases: Number(totalPurchases.toFixed(2)),
      lowStockCount: lowStockProducts.length,
      shopCount,
    },
    filteredPeriod: {
      sales: Number(filteredSales.toFixed(2)),
      profit: canViewProfit ? Number(filteredProfit.toFixed(2)) : 0,
      expenses: Number(filteredExpenses.toFixed(2)),
      invoices: filteredInvoices,
    },
    canViewProfit,
    lowStockProducts,
    charts: {
      dailySalesChart: Array.from(dailyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-14)
        .map(([label, v]) => ({ label, sales: v.sales, profit: v.profit })),
      monthlySalesChart: Array.from(monthlyMap.entries()).map(([month, v]) => ({
        month,
        sales: v.sales,
        profit: v.profit,
      })),
      yearlySalesChart: [],
      expensesByCategory: Array.from(expByCat.entries()).map(([category, total]) => ({ category, total })),
      stockByCategory: Array.from(stockCatMap.entries()).map(([category, v]) => ({
        category,
        quantity: v.quantity,
        value: v.value,
      })),
    },
    karachiToday: todayInfo.isoDate,
    karachiDayName: todayInfo.dayName,
    currentYear: todayInfo.year,
    selectedYear,
  };
}

// ── Export Full Backup, Non-Destructive Restore & Legacy SQLite Migration ──
export async function exportShopBackupJson(shopId: string): Promise<Record<string, unknown>> {
  const [
    products,
    costs,
    brands,
    catalogProducts,
    catalogCategories,
    catalogColors,
    catalogMeta,
    customers,
    ledgers,
    sales,
    billsEmployee,
    payments,
    purchases,
    suppliers,
    expenses,
    discounts,
    returns,
    exchanges,
    stockMovements,
    attendance,
    employeeSalaries,
    members,
    auditLogs,
  ] = await Promise.all([
    getDocs(query(collection(db, 'shops', shopId, 'products'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'product_costs'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'brands'), limit(250))),
    getDocs(query(collection(db, 'shops', shopId, 'catalog_products'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'catalog_categories'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'catalog_colors'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'catalog_meta'), limit(20))),
    getDocs(query(collection(db, 'shops', shopId, 'customers'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'customer_ledgers'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'sales'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'bills_employee'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'payments'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'purchases'), limit(500))),
    getDocs(query(collection(db, 'shops', shopId, 'suppliers'), limit(250))),
    getDocs(query(collection(db, 'shops', shopId, 'expenses'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'discounts'), limit(250))),
    getDocs(query(collection(db, 'shops', shopId, 'returns'), limit(500))),
    getDocs(query(collection(db, 'shops', shopId, 'exchanges'), limit(500))),
    getDocs(query(collection(db, 'shops', shopId, 'stock_movements'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'attendance'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'employee_salaries'), limit(1000))),
    getDocs(query(collection(db, 'shops', shopId, 'members'), limit(250))),
    getDocs(query(collection(db, 'shops', shopId, 'audit_logs'), limit(500))),
  ]);

  return {
    backupVersion: '2.0-shop-complete',
    exportedAtUtc: getUtcIsoNow(),
    shopId,
    products: products.docs.map((d) => d.data()),
    product_costs: costs.docs.map((d) => d.data()),
    brands: brands.docs.map((d) => d.data()),
    catalog_products: catalogProducts.docs.map((d) => d.data()),
    catalog_categories: catalogCategories.docs.map((d) => d.data()),
    catalog_colors: catalogColors.docs.map((d) => d.data()),
    catalog_meta: catalogMeta.docs.map((d) => d.data()),
    customers: customers.docs.map((d) => d.data()),
    customer_ledgers: ledgers.docs.map((d) => d.data()),
    sales: sales.docs.map((d) => d.data()),
    bills_employee: billsEmployee.docs.map((d) => d.data()),
    payments: payments.docs.map((d) => d.data()),
    purchases: purchases.docs.map((d) => d.data()),
    suppliers: suppliers.docs.map((d) => d.data()),
    expenses: expenses.docs.map((d) => d.data()),
    discounts: discounts.docs.map((d) => d.data()),
    returns: returns.docs.map((d) => d.data()),
    exchanges: exchanges.docs.map((d) => d.data()),
    stock_movements: stockMovements.docs.map((d) => d.data()),
    attendance: attendance.docs.map((d) => d.data()),
    employee_salaries: employeeSalaries.docs.map((d) => d.data()),
    members: members.docs.map((d) => d.data()),
    audit_logs: auditLogs.docs.map((d) => d.data()),
  };
}

export async function restoreShopBackupInShop(
  shopId: string,
  actor: User,
  backup: Record<string, unknown>
): Promise<{ restoredCount: number }> {
  if (actor.role !== 'owner' && actor.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can restore shop backups.');
  }

  const collectionKeys = [
    'brands',
    'catalog_products',
    'catalog_categories',
    'catalog_colors',
    'catalog_meta',
    'products',
    'product_costs',
    'customers',
    'customer_ledgers',
    'suppliers',
    'discounts',
    'sales',
    'bills_employee',
    'payments',
    'purchases',
    'returns',
    'exchanges',
    'expenses',
    'stock_movements',
    'attendance',
    'employee_salaries',
  ] as const;

  let restoredCount = 0;
  let batch = writeBatch(db);
  let ops = 0;

  const flushIfNeeded = async () => {
    if (ops >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      ops = 0;
    }
  };

  for (const colName of collectionKeys) {
    const rows = Array.isArray(backup[colName]) ? (backup[colName] as Array<Record<string, unknown>>) : [];
    for (const row of rows) {
      const docId = String(row.id || row.productId || row.customerId || '').trim();
      if (!docId) continue;
      batch.set(
        doc(db, 'shops', shopId, colName, docId),
        { ...row, shopId },
        { merge: true }
      );
      ops++;
      restoredCount++;
      if (colName === 'sales') {
        batch.set(doc(db, 'platform_sales', docId), { ...row, shopId }, { merge: true });
        ops++;
      }
      await flushIfNeeded();
    }
  }

  if (ops > 0) {
    await batch.commit().catch((err) =>
      handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/restore`)
    );
  }

  return { restoredCount };
}

export async function migrateLegacyDataIntoShop(
  shopId: string,
  shopName: string,
  owner: User,
  legacy: Record<string, Array<Record<string, unknown>>>
): Promise<{ imported: Record<string, number> }> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can run migration.');
  }
  const nowUtc = getUtcIsoNow();
  const imported: Record<string, number> = {
    brands: 0,
    products: 0,
    customers: 0,
    sales: 0,
    expenses: 0,
  };

  // Safe chunked batch helper (deterministic legacy IDs for idempotency)
  const batch = writeBatch(db);
  for (const b of legacy.brands || []) {
    const id = `legacy_brd_${String(b.id || b.name)}`;
    batch.set(doc(db, 'shops', shopId, 'brands', id), {
      id,
      shopId,
      name: String(b.name || 'Brand'),
      description: String(b.description || ''),
      createdAtUtc: String(b.created_at || nowUtc),
      updatedAtUtc: String(b.updated_at || nowUtc),
    });
    imported.brands++;
  }

  for (const p of legacy.products || []) {
    const id = `legacy_prod_${String(p.id)}`;
    const qty = Number(p.quantity || 0);
    const pPrice = Number(p.purchase_price || 0);
    batch.set(doc(db, 'shops', shopId, 'products', id), {
      id,
      shopId,
      serialNumber: String(p.serial_number || ''),
      name: String(p.name || ''),
      category: String(p.category || 'Garments'),
      brandName: String(p.brand_name || ''),
      quality: String(p.quality || ''),
      productCode: String(p.product_code || ''),
      barcode: String(p.barcode || ''),
      color: String(p.color || ''),
      size: String(p.size || ''),
      quantity: qty,
      minStockLevel: Number(p.min_stock_level || 5),
      regularSellingPrice: Number(p.regular_selling_price || 0),
      discountType: String(p.discount_type || 'none'),
      discountAmount: Number(p.discount_amount || 0),
      discountedSellingPrice: Number(p.discounted_selling_price || p.final_selling_price || 0),
      finalSellingPrice: Number(p.final_selling_price || 0),
      imageUrl: String(p.image_url || ''),
      createdByUid: owner.id,
      createdByName: owner.name,
      createdAtUtc: String(p.created_at || nowUtc),
      updatedAtUtc: String(p.updated_at || nowUtc),
    });
    batch.set(doc(db, 'shops', shopId, 'product_costs', id), {
      productId: id,
      shopId,
      purchasePrice: pPrice,
      totalPurchaseValue: Number((pPrice * qty).toFixed(2)),
      updatedAtUtc: nowUtc,
    });
    imported.products++;
  }

  for (const c of legacy.customers || []) {
    const id = `legacy_cust_${String(c.id)}`;
    batch.set(doc(db, 'shops', shopId, 'customers', id), {
      id,
      shopId,
      customerCode: String(c.customer_code || ''),
      name: String(c.name || ''),
      phone: String(c.phone || ''),
      normalizedPhone: normalizePhone(String(c.phone || '')),
      address: String(c.address || ''),
      defaultDiscountType: String(c.default_discount_type || 'none'),
      defaultDiscountValue: Number(c.default_discount_value || 0),
      notes: String(c.notes || ''),
      createdAtUtc: String(c.created_at || nowUtc),
    });
    batch.set(doc(db, 'shops', shopId, 'customer_ledgers', id), {
      customerId: id,
      shopId,
      totalPurchases: Number(c.total_purchases || 0),
      totalPayments: Number(c.total_payments || 0),
      outstandingDues: Number(c.outstanding_dues || 0),
      billCount: 0,
      updatedAtUtc: nowUtc,
    });
    imported.customers++;
  }

  for (const s of legacy.sales || []) {
    const id = `legacy_sale_${String(s.id)}`;
    const salePayload = {
      id,
      shopId,
      shopName,
      ownerUid: owner.id,
      invoiceNumber: String(s.invoice_number || ''),
      txId: String(s.tx_id || ''),
      customerId: s.customer_id ? `legacy_cust_${String(s.customer_id)}` : null,
      customerName: String(s.customer_name || 'Walk-in Customer'),
      customerPhone: String(s.customer_phone || ''),
      employeeUid: owner.id,
      employeeName: String(s.employee_name || owner.name),
      originalSubtotal: Number(s.original_subtotal || 0),
      totalDiscount: Number(s.total_discount || 0),
      taxPct: Number(s.tax_pct || 0),
      taxAmount: Number(s.tax_amount || 0),
      finalPayable: Number(s.final_payable || 0),
      amountReceived: Number(s.amount_received || 0),
      remainingBalance: Number(s.remaining_balance || 0),
      paymentMethod: String(s.payment_method || 'Easypaisa'),
      totalCogs: Number(s.total_cogs || 0),
      grossProfit: Number(s.gross_profit || 0),
      txDate: String(s.tx_date || '2026-01-01'),
      txTime: String(s.tx_time || '12:00:00'),
      txDay: Number(s.tx_day || 1),
      txMonth: Number(s.tx_month || 1),
      txYear: Number(s.tx_year || 2026),
      items: Array.isArray(s.items) ? s.items : [],
      createdAtUtc: String(s.created_at || nowUtc),
    };
    batch.set(doc(db, 'shops', shopId, 'sales', id), salePayload);
    batch.set(doc(db, 'platform_sales', id), salePayload);
    imported.sales++;
  }

  for (const e of legacy.expenses || []) {
    const id = `legacy_exp_${String(e.id)}`;
    batch.set(doc(db, 'shops', shopId, 'expenses', id), {
      ...e,
      id,
      shopId,
      createdAtUtc: String(e.created_at || nowUtc),
    });
    imported.expenses++;
  }

  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/migration`)
  );
  return { imported };
}

export async function updateBillInShop(
  shopId: string,
  shopName: string,
  owner: User,
  saleId: string,
  payload: {
    tx_date?: string;
    customer_id?: string | null;
    customer_name?: string;
    customer_phone?: string;
    customer_shop_name?: string;
    customer_shop_code?: string;
    customer_city?: string;
    customer_address?: string;
    customer_whatsapp?: string;
    extra_bill_discount_type?: 'none' | 'percentage' | 'fixed';
    extra_bill_discount_value?: number;
    tax_pct?: number;
    delivery_charges?: number;
    payment_method: string;
    amount_received: number;
    seller_name?: string;
    invoice_number?: string;
    invoice_title?: string;
    terms?: string;
    custom_company_name?: string;
    custom_company_phone?: string;
    custom_company_address?: string;
    custom_logo_url?: string;
    notes?: string;
    items: Array<{
      product_id: string | null;
      is_custom?: boolean;
      product_name: string;
      brand_name?: string;
      quality?: string;
      color?: string;
      size?: string;
      quantity: number;
      unit_price: number;
      item_discount_type?: 'none' | 'percentage' | 'fixed';
      item_discount_value?: number;
    }>;
  }
): Promise<Sale> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can edit saved bills.');
  }
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const txDate = payload.tx_date && /^\d{4}-\d{2}-\d{2}$/.test(payload.tx_date) ? payload.tx_date : pkt.isoDate;
  const txPkt = formatUtcToKarachi(`${txDate}T12:00:00Z`);

  const saleRef = doc(db, 'shops', shopId, 'sales', saleId);
  const prevSnap = await getDoc(saleRef);
  if (!prevSnap.exists()) throw new Error('Invoice not found.');
  const prevData = prevSnap.data() as Record<string, unknown>;

  let originalSubtotal = 0;
  let productDiscountTotal = 0;
  let totalUnits = 0;

  const lineItems: SaleItem[] = payload.items.map((it, idx) => {
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    totalUnits += qty;
    const regPrice = Math.max(0, Number(it.unit_price) || 0);
    const dType = it.item_discount_type || 'none';
    const dVal = Math.max(0, Number(it.item_discount_value) || 0);
    const unitFinal = computeFinalSellingPrice(regPrice, dType, dVal);
    const discPerUnit = Math.max(0, regPrice - unitFinal);
    const lineSub = Number((regPrice * qty).toFixed(2));
    const lineTot = Number((unitFinal * qty).toFixed(2));
    originalSubtotal += lineSub;
    productDiscountTotal += Number((discPerUnit * qty).toFixed(2));

    return {
      id: `li_edit_${idx}_${Date.now()}`,
      sale_id: saleId,
      product_id: it.product_id || null,
      product_code: it.is_custom ? 'CUSTOM' : 'CAT',
      product_name: it.product_name.trim(),
      brand_name: (it.brand_name || '').trim(),
      quality: (it.quality || '').trim(),
      color: (it.color || '').trim(),
      size: (it.size || '').trim(),
      quantity: qty,
      returned_quantity: 0,
      exchanged_quantity: 0,
      purchase_price: 0,
      regular_price: regPrice,
      product_discount: discPerUnit,
      customer_discount: 0,
      item_discount_type: dType,
      item_discount_value: dVal,
      unit_final_price: unitFinal,
      line_subtotal: lineSub,
      line_total: lineTot,
      line_cogs: 0,
      is_custom: it.is_custom || !it.product_id ? 1 : 0,
    };
  });

  const afterProd = Math.max(0, originalSubtotal - productDiscountTotal);
  const extraType = payload.extra_bill_discount_type || 'none';
  const extraVal = Math.max(0, Number(payload.extra_bill_discount_value) || 0);
  let extraDiscount = 0;
  if (extraType === 'percentage') extraDiscount = Number(((afterProd * Math.min(100, extraVal)) / 100).toFixed(2));
  else if (extraType === 'fixed') extraDiscount = Number(Math.min(afterProd, extraVal).toFixed(2));

  const totalDiscount = Number((productDiscountTotal + extraDiscount).toFixed(2));
  const taxable = Math.max(0, originalSubtotal - totalDiscount);
  const taxPct = Math.max(0, Math.min(100, Number(payload.tax_pct || 0)));
  const taxAmount = taxPct > 0 ? Number(((taxable * taxPct) / 100).toFixed(2)) : 0;
  const deliveryCharges = Math.max(0, Number(payload.delivery_charges ?? prevData.deliveryCharges ?? 0));
  const finalPayable = Number((taxable + taxAmount + deliveryCharges).toFixed(2));
  const amountReceived = Math.min(finalPayable, Math.max(0, Number(payload.amount_received || 0)));
  const remainingBalance = Math.max(0, Number((finalPayable - amountReceived).toFixed(2)));
  const previousBalance = Math.max(0, Number(prevData.previousBalance || 0));
  const totalOutstanding = Number((previousBalance + finalPayable).toFixed(2));
  const totalCogs = Number(prevData.totalCogs ?? 0);
  const grossProfit = Number((taxable - totalCogs).toFixed(2));

  const sellerDisplay = payload.seller_name?.trim() || String(prevData.employeeName || owner.name);
  const updatedSaleDoc = {
    ...prevData,
    invoiceNumber: payload.invoice_number?.trim() || String(prevData.invoiceNumber || ''),
    customerId: payload.customer_id || null,
    customerName: (payload.customer_name || 'Walk-in Customer').trim(),
    customerPhone: (payload.customer_phone || '').trim(),
    customerShopName:
      payload.customer_shop_name !== undefined
        ? payload.customer_shop_name.trim()
        : String(prevData.customerShopName || ''),
    customerShopCode:
      payload.customer_shop_code !== undefined
        ? payload.customer_shop_code.trim()
        : String(prevData.customerShopCode || ''),
    customerCity:
      payload.customer_city !== undefined
        ? payload.customer_city.trim()
        : String(prevData.customerCity || ''),
    customerAddress:
      payload.customer_address !== undefined
        ? payload.customer_address.trim()
        : String(prevData.customerAddress || ''),
    customerWhatsapp:
      payload.customer_whatsapp !== undefined
        ? payload.customer_whatsapp.trim()
        : String(prevData.customerWhatsapp || ''),
    employeeName: sellerDisplay,
    sellerName: sellerDisplay,
    originalSubtotal,
    productDiscountTotal,
    extraBillDiscountType: extraType,
    extraBillDiscountValue: extraVal,
    extraBillDiscountAmount: extraDiscount,
    totalDiscount,
    taxPct,
    taxAmount,
    deliveryCharges,
    finalPayable,
    amountReceived,
    remainingBalance,
    totalOutstanding,
    paymentMethod: payload.payment_method,
    grossProfit,
    txDate,
    txDay: Number(txDate.slice(8, 10)),
    txMonth: Number(txDate.slice(5, 7)),
    txYear: Number(txDate.slice(0, 4)),
    txDayName: txPkt.dayName,
    invoiceTitle: payload.invoice_title || 'INVOICE',
    terms: payload.terms || '',
    customCompanyName: payload.custom_company_name || shopName,
    customCompanyPhone: payload.custom_company_phone || '',
    customCompanyAddress: payload.custom_company_address || '',
    customLogoUrl: payload.custom_logo_url || '',
    notes: (payload.notes || '').trim(),
    items: lineItems,
    updatedAtUtc: nowUtc,
  };

  const batch = writeBatch(db);
  batch.set(saleRef, updatedSaleDoc);
  batch.set(doc(db, 'platform_sales', saleId), updatedSaleDoc);
  batch.set(
    doc(db, 'shops', shopId, 'bills_employee', saleId),
    {
      invoiceNumber: updatedSaleDoc.invoiceNumber,
      customerName: updatedSaleDoc.customerName,
      itemCount: lineItems.length,
      totalUnits,
      txDate,
    },
    { merge: true }
  );
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}/sales/${saleId}`)
  );

  const updatedSale = mapSaleDocToSale(updatedSaleDoc);
  void syncInvoiceVerificationRecord({
    shopId,
    sale: updatedSale,
    settings: null,
    status: 'corrected',
  });
  return updatedSale;
}

/**
 * Records a safe invoice reprint timestamp & copy label without altering stock or duplicating sales.
 */
export async function recordInvoiceReprintInShop(
  shopId: string,
  saleId: string,
  copyType: NonNullable<Sale['last_print_copy_type']>,
  actor: User
): Promise<{ reprintCount: number; lastPrintedAt: string } | null> {
  if (!saleId || saleId === 'draft' || saleId === 'preview') return null;
  if (actor.role !== 'owner' && actor.role !== 'super_admin') return null;
  const nowUtc = getUtcIsoNow();
  const saleRef = doc(db, 'shops', shopId, 'sales', saleId);
  try {
    const snap = await getDoc(saleRef);
    if (!snap.exists()) return null;
    const prevCount = Number(snap.data()?.reprintCount || 0);
    const nextCount = prevCount + 1;
    await setDoc(
      saleRef,
      {
        reprintCount: nextCount,
        lastPrintedAtUtc: nowUtc,
        lastPrintCopyType: copyType,
        updatedAtUtc: nowUtc,
      },
      { merge: true }
    );
    return { reprintCount: nextCount, lastPrintedAt: nowUtc };
  } catch {
    return null;
  }
}

export async function processReturnInShop(
  shopId: string,
  user: User,
  input: {
    sale: Sale;
    saleItem: SaleItem;
    quantity: number;
    condition: 'resalable' | 'damaged';
    reason: string;
    tx_date: string;
  }
): Promise<ReturnRecord> {
  if (user.role !== 'owner' && user.role !== 'super_admin' && !user.permissions.canProcessReturns) {
    throw new Error('Permission denied to process returns.');
  }
  const qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const maxEligible = Math.max(
    0,
    input.saleItem.quantity - input.saleItem.returned_quantity - input.saleItem.exchanged_quantity
  );
  if (qty > maxEligible) {
    throw new Error(`Only ${maxEligible} item(s) eligible for return.`);
  }

  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const txDate = input.tx_date || pkt.isoDate;
  const retId = `ret_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const retNumber = `RET-${Date.now().toString(36).toUpperCase()}`;
  const refundAmount = Number((input.saleItem.unit_final_price * qty).toFixed(2));

  return runTransaction(db, async (tx) => {
    const saleRef = doc(db, 'shops', shopId, 'sales', input.sale.id);
    const saleSnap = await tx.get(saleRef);
    if (!saleSnap.exists()) throw new Error('Original sale not found.');

    let prodSnapData: Record<string, unknown> | null = null;
    if (input.condition === 'resalable' && input.saleItem.product_id) {
      const pSnap = await tx.get(doc(db, 'shops', shopId, 'products', input.saleItem.product_id));
      if (pSnap.exists()) prodSnapData = pSnap.data() as Record<string, unknown>;
    }

    const sData = saleSnap.data() as Record<string, unknown>;
    const rawItems = Array.isArray(sData.items) ? (sData.items as Array<Record<string, unknown>>) : [];
    const updatedItems = rawItems.map((it) => {
      if (String(it.id) === input.saleItem.id) {
        const prevRet = Number(it.returnedQuantity ?? it.returned_quantity ?? 0);
        return { ...it, returnedQuantity: prevRet + qty, returned_quantity: prevRet + qty };
      }
      return it;
    });

    tx.update(saleRef, { items: updatedItems, updatedAtUtc: nowUtc });
    tx.update(doc(db, 'platform_sales', input.sale.id), { items: updatedItems, updatedAtUtc: nowUtc });

    if (prodSnapData && input.saleItem.product_id) {
      const oldQty = Number(prodSnapData.quantity || 0);
      const newQty = oldQty + qty;
      tx.update(doc(db, 'shops', shopId, 'products', input.saleItem.product_id), {
        quantity: newQty,
        updatedAtUtc: nowUtc,
      });
      const movId = `mov_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      tx.set(doc(db, 'shops', shopId, 'stock_movements', movId), {
        id: movId,
        shopId,
        productId: input.saleItem.product_id,
        productName: input.saleItem.product_name,
        movementType: 'RETURN_RESTOCK',
        quantityDelta: qty,
        previousQty: oldQty,
        newQty,
        referenceId: retNumber,
        notes: `Return: ${input.reason}`,
        employeeId: user.id,
        employeeName: user.name,
        txDate,
        txTime: pkt.timeStr,
        createdAtUtc: nowUtc,
      });
    }

    const record: ReturnRecord & { shopId: string; createdAtUtc: string } = {
      id: retId,
      shopId,
      return_number: retNumber,
      tx_id: `RTX-${Date.now().toString(36).toUpperCase()}`,
      sale_id: input.sale.id,
      invoice_number: input.sale.invoice_number,
      product_id: input.saleItem.product_id || '',
      product_name: input.saleItem.product_name,
      color: input.saleItem.color,
      size: input.saleItem.size,
      customer_id: input.sale.customer_id,
      customer_name: input.sale.customer_name,
      quantity: qty,
      condition: input.condition,
      refund_amount: refundAmount,
      reason: input.reason.trim(),
      restocked: input.condition === 'resalable' ? 1 : 0,
      employee_name: user.name,
      tx_date: txDate,
      tx_time: pkt.timeStr,
      createdAtUtc: nowUtc,
    };

    tx.set(doc(db, 'shops', shopId, 'returns', retId), record);
    return record;
  }).catch((err) => handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/returns/${retId}`));
}

export async function processExchangeInShop(
  shopId: string,
  user: User,
  input: {
    sale: Sale;
    saleItem: SaleItem;
    originalQty: number;
    replacementProduct: Product;
    replacementQty: number;
    paymentMethod: string;
    reason: string;
    tx_date: string;
  }
): Promise<ExchangeRecord> {
  if (user.role !== 'owner' && user.role !== 'super_admin' && !user.permissions.canProcessReturns) {
    throw new Error('Permission denied to process exchanges.');
  }
  const origQty = Math.max(1, Math.floor(Number(input.originalQty) || 1));
  const replQty = Math.max(1, Math.floor(Number(input.replacementQty) || 1));
  const maxEligible = Math.max(
    0,
    input.saleItem.quantity - input.saleItem.returned_quantity - input.saleItem.exchanged_quantity
  );
  if (origQty > maxEligible) throw new Error(`Only ${maxEligible} item(s) eligible for exchange.`);

  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const txDate = input.tx_date || pkt.isoDate;
  const excId = `exc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const excNumber = `EXC-${Date.now().toString(36).toUpperCase()}`;

  const priceDiff = Number(
    (input.replacementProduct.final_selling_price * replQty - input.saleItem.unit_final_price * origQty).toFixed(2)
  );
  const paymentCollected = priceDiff > 0 ? priceDiff : 0;
  const refundIssued = priceDiff < 0 ? Math.abs(priceDiff) : 0;

  return runTransaction(db, async (tx) => {
    const saleRef = doc(db, 'shops', shopId, 'sales', input.sale.id);
    const replRef = doc(db, 'shops', shopId, 'products', input.replacementProduct.id);
    const [saleSnap, replSnap] = await Promise.all([tx.get(saleRef), tx.get(replRef)]);
    if (!saleSnap.exists()) throw new Error('Original invoice not found.');
    if (!replSnap.exists()) throw new Error('Replacement product not found.');
    const replData = replSnap.data() as Record<string, unknown>;
    const replAvail = Number(replData.quantity || 0);
    if (replAvail < replQty) throw new Error(`Insufficient stock for replacement item (${replAvail} left).`);

    let origProdData: Record<string, unknown> | null = null;
    if (input.saleItem.product_id && input.saleItem.product_id !== input.replacementProduct.id) {
      const oSnap = await tx.get(doc(db, 'shops', shopId, 'products', input.saleItem.product_id));
      if (oSnap.exists()) origProdData = oSnap.data() as Record<string, unknown>;
    }

    const sData = saleSnap.data() as Record<string, unknown>;
    const rawItems = Array.isArray(sData.items) ? (sData.items as Array<Record<string, unknown>>) : [];
    const updatedItems = rawItems.map((it) => {
      if (String(it.id) === input.saleItem.id) {
        const prevExc = Number(it.exchangedQuantity ?? it.exchanged_quantity ?? 0);
        return { ...it, exchangedQuantity: prevExc + origQty, exchanged_quantity: prevExc + origQty };
      }
      return it;
    });
    tx.update(saleRef, { items: updatedItems, updatedAtUtc: nowUtc });
    tx.update(doc(db, 'platform_sales', input.sale.id), { items: updatedItems, updatedAtUtc: nowUtc });

    // Restock original if catalog product, deduct replacement
    if (input.saleItem.product_id === input.replacementProduct.id) {
      tx.update(replRef, { quantity: replAvail - replQty + origQty, updatedAtUtc: nowUtc });
    } else {
      tx.update(replRef, { quantity: replAvail - replQty, updatedAtUtc: nowUtc });
      if (origProdData && input.saleItem.product_id) {
        tx.update(doc(db, 'shops', shopId, 'products', input.saleItem.product_id), {
          quantity: Number(origProdData.quantity || 0) + origQty,
          updatedAtUtc: nowUtc,
        });
      }
    }

    const record: ExchangeRecord & { shopId: string; createdAtUtc: string } = {
      id: excId,
      shopId,
      exchange_number: excNumber,
      tx_id: `ETX-${Date.now().toString(36).toUpperCase()}`,
      sale_id: input.sale.id,
      invoice_number: input.sale.invoice_number,
      original_product_name: input.saleItem.product_name,
      original_quantity: origQty,
      replacement_product_name: input.replacementProduct.name,
      replacement_quantity: replQty,
      price_difference: priceDiff,
      payment_collected: paymentCollected,
      refund_issued: refundIssued,
      payment_method: input.paymentMethod,
      customer_id: input.sale.customer_id,
      customer_name: input.sale.customer_name,
      reason: input.reason.trim(),
      employee_name: user.name,
      tx_date: txDate,
      tx_time: pkt.timeStr,
      createdAtUtc: nowUtc,
    };

    tx.set(doc(db, 'shops', shopId, 'exchanges', excId), record);
    return record;
  }).catch((err) => handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/exchanges/${excId}`));
}

export async function fetchCustomerProfileInShop(shopId: string, customer: Customer) {
  const [salesSnap, paySnap, retSnap, excSnap] = await Promise.all([
    getDocs(query(collection(db, 'shops', shopId, 'sales'), where('customerId', '==', customer.id), limit(200))),
    getDocs(query(collection(db, 'shops', shopId, 'payments'), where('customer_id', '==', customer.id), limit(200))),
    getDocs(query(collection(db, 'shops', shopId, 'returns'), where('customer_id', '==', customer.id), limit(200))),
    getDocs(query(collection(db, 'shops', shopId, 'exchanges'), where('customer_id', '==', customer.id), limit(200))),
  ]);

  return {
    customer,
    purchases: salesSnap.docs.map((d) => mapSaleDocToSale(d.data() as Record<string, unknown>)),
    payments: paySnap.docs.map((d) => d.data() as Payment),
    returns: retSnap.docs.map((d) => d.data() as ReturnRecord),
    exchanges: excSnap.docs.map((d) => d.data() as ExchangeRecord),
  };
}

export interface EmployeeSalesBreakdownRow {
  employee_name: string;
  total_invoices: number;
  total_sales: number;
  cash_sales: number;
  online_sales: number;
  credit_sales: number;
  total_discounts: number;
  total_profit: number;
}

export function computeEmployeeSalesBreakdown(sales: Sale[]): EmployeeSalesBreakdownRow[] {
  const empMap = new Map<string, EmployeeSalesBreakdownRow>();
  for (const s of sales) {
    const empKey = (s.employee_name || 'Staff').trim() || 'Staff';
    const prev = empMap.get(empKey) || {
      employee_name: empKey,
      total_invoices: 0,
      total_sales: 0,
      cash_sales: 0,
      online_sales: 0,
      credit_sales: 0,
      total_discounts: 0,
      total_profit: 0,
    };

    const finalPayable = Number(s.final_payable || 0);
    const received = Math.min(finalPayable, Math.max(0, Number(s.amount_received || 0)));
    const creditPart = Math.max(
      0,
      Number(s.remaining_balance ?? Math.max(0, finalPayable - received))
    );
    const method = (s.payment_method || 'Cash').toLowerCase();
    const isOnline =
      method.includes('easypaisa') ||
      method.includes('bank') ||
      method.includes('card') ||
      method.includes('online');

    const onlinePart = isOnline ? received : 0;
    const cashPart = isOnline ? 0 : received;

    prev.total_invoices += 1;
    prev.total_sales = Number((prev.total_sales + finalPayable).toFixed(2));
    prev.cash_sales = Number((prev.cash_sales + cashPart).toFixed(2));
    prev.online_sales = Number((prev.online_sales + onlinePart).toFixed(2));
    prev.credit_sales = Number((prev.credit_sales + creditPart).toFixed(2));
    prev.total_discounts = Number((prev.total_discounts + Number(s.total_discount || 0)).toFixed(2));
    prev.total_profit = Number((prev.total_profit + Number(s.gross_profit || 0)).toFixed(2));
    empMap.set(empKey, prev);
  }
  return Array.from(empMap.values()).sort((a, b) => b.total_sales - a.total_sales);
}

export function computeShopPnLData(params: {
  sales: Sale[];
  purchases: Purchase[];
  returns: ReturnRecord[];
  expenses: Expense[];
  datePreset: DatePreset;
  startDate: string;
  endDate: string;
  year: number;
  month: string;
  specificDate: string;
  compareYearA: number;
  compareYearB: number;
}) {
  const {
    sales,
    purchases,
    returns,
    expenses,
    datePreset,
    startDate,
    endDate,
    year,
    month,
    specificDate,
    compareYearA,
    compareYearB,
  } = params;

  const activeRange = specificDate
    ? { startDate: specificDate, endDate: specificDate }
    : resolveKarachiDateRange(datePreset, startDate, endDate, year);

  const monthNum = month ? Number(month) : null;
  const inPeriod = (isoDate: string) => {
    if (!isoDate) return false;
    if (!isDateInRange(isoDate, activeRange)) return false;
    if (monthNum && Number(isoDate.slice(5, 7)) !== monthNum) return false;
    return true;
  };

  const pSales = sales.filter((s) => inPeriod(s.tx_date));
  const pPurchases = purchases.filter((p) => inPeriod(p.purchase_date));
  const pReturns = returns.filter((r) => inPeriod(r.tx_date));
  const pExpenses = expenses.filter((e) => inPeriod(e.tx_date));

  const totalPurchaseCost = pPurchases.reduce((sum, p) => sum + Number(p.total_amount || 0), 0);
  const totalSales = pSales.reduce((sum, s) => sum + Number(s.final_payable || 0), 0);
  const costOfGoodsSold = pSales.reduce((sum, s) => sum + Number(s.total_cogs || 0), 0);
  const grossProfit = pSales.reduce((sum, s) => sum + Number(s.gross_profit || 0), 0);
  const discounts = pSales.reduce((sum, s) => sum + Number(s.total_discount || 0), 0);
  const refunds = pReturns.reduce((sum, r) => sum + Number(r.refund_amount || 0), 0);
  const totalExpenses = pExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const netProfit = Number((grossProfit - totalExpenses - refunds).toFixed(2));

  const prodMap = new Map<
    string,
    { product_name: string; product_code: string; brand_name?: string; sold_qty: number; revenue: number; cost: number; profit: number }
  >();
  const empPerfList = computeEmployeeSalesBreakdown(pSales);

  for (const s of pSales) {
    for (const it of s.items) {
      const pKey = it.product_id || it.product_name;
      const pPrev = prodMap.get(pKey) || {
        product_name: it.product_name,
        product_code: it.product_code,
        brand_name: it.brand_name,
        sold_qty: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      };
      pPrev.sold_qty += it.quantity;
      pPrev.revenue += it.line_total;
      pPrev.cost += it.line_cogs;
      pPrev.profit += it.line_total - it.line_cogs;
      prodMap.set(pKey, pPrev);
    }
  }

  const summarizeYear = (yr: number) => {
    const ySales = sales.filter((s) => Number(s.tx_year || s.tx_date.slice(0, 4)) === yr);
    const yPurchases = purchases.filter((p) => Number(p.purchase_date.slice(0, 4)) === yr);
    const yReturns = returns.filter((r) => Number(r.tx_date.slice(0, 4)) === yr);
    const yExpenses = expenses.filter((e) => Number(e.tx_date.slice(0, 4)) === yr);
    const salesSum = ySales.reduce((a, s) => a + s.final_payable, 0);
    const purchSum = yPurchases.reduce((a, p) => a + p.total_amount, 0);
    const cogsSum = ySales.reduce((a, s) => a + s.total_cogs, 0);
    const grossSum = ySales.reduce((a, s) => a + s.gross_profit, 0);
    const discSum = ySales.reduce((a, s) => a + s.total_discount, 0);
    const refSum = yReturns.reduce((a, r) => a + r.refund_amount, 0);
    const expSum = yExpenses.reduce((a, e) => a + e.amount, 0);
    return {
      year: yr,
      sales: Number(salesSum.toFixed(2)),
      purchases: Number(purchSum.toFixed(2)),
      cogs: Number(cogsSum.toFixed(2)),
      grossProfit: Number(grossSum.toFixed(2)),
      discounts: Number(discSum.toFixed(2)),
      refunds: Number(refSum.toFixed(2)),
      returnsCount: yReturns.length,
      expenses: Number(expSum.toFixed(2)),
      netProfit: Number((grossSum - expSum - refSum).toFixed(2)),
      invoiceCount: ySales.length,
    };
  };

  return {
    summary: {
      totalPurchaseCost: Number(totalPurchaseCost.toFixed(2)),
      totalSales: Number(totalSales.toFixed(2)),
      costOfGoodsSold: Number(costOfGoodsSold.toFixed(2)),
      grossProfit: Number(grossProfit.toFixed(2)),
      discounts: Number(discounts.toFixed(2)),
      returnsCount: pReturns.length,
      refunds: Number(refunds.toFixed(2)),
      expenses: Number(totalExpenses.toFixed(2)),
      netProfit,
      invoiceCount: pSales.length,
    },
    productWiseProfit: Array.from(prodMap.values()).sort((a, b) => b.profit - a.profit),
    employeePerformance: empPerfList,
    yearComparison: [summarizeYear(compareYearA), summarizeYear(compareYearB)].map((y) => ({
      year: y.year,
      sales: y.sales,
      cogs: y.cogs,
      gross_profit: y.grossProfit,
      discounts: y.discounts,
    })),
    twoYearComparison: {
      yearA: summarizeYear(compareYearA),
      yearB: summarizeYear(compareYearB),
    },
  };
}

export function computeDiscountReportData(sales: Sale[]) {
  const todayRange = resolveKarachiDateRange('today');
  const monthRange = resolveKarachiDateRange('this_month');
  const yearRange = resolveKarachiDateRange('this_year');

  const daily = { total: 0, count: 0 };
  const monthly = { total: 0, count: 0 };
  const yearly = { total: 0, count: 0 };

  const byProduct = new Map<string, { product_name: string; total_discount: number; uses: number }>();
  const byCustomer = new Map<string, { customer_name: string; total_discount: number; uses: number }>();
  const byEmployee = new Map<string, { employee_name: string; total_discount: number; uses: number }>();
  const logs: Array<{
    id: string;
    invoice_number: string;
    scope: string;
    discount_amount: number;
    product_name: string;
    customer_name: string;
    reason: string;
    employee_name: string;
    tx_date: string;
    tx_time: string;
  }> = [];

  for (const s of sales) {
    if (s.total_discount <= 0) continue;
    if (isDateInRange(s.tx_date, todayRange)) {
      daily.total += s.total_discount;
      daily.count++;
    }
    if (isDateInRange(s.tx_date, monthRange)) {
      monthly.total += s.total_discount;
      monthly.count++;
    }
    if (isDateInRange(s.tx_date, yearRange)) {
      yearly.total += s.total_discount;
      yearly.count++;
    }

    const cKey = s.customer_name || 'Walk-in';
    const cPrev = byCustomer.get(cKey) || { customer_name: cKey, total_discount: 0, uses: 0 };
    cPrev.total_discount += s.total_discount;
    cPrev.uses++;
    byCustomer.set(cKey, cPrev);

    const eKey = s.employee_name || 'Staff';
    const ePrev = byEmployee.get(eKey) || { employee_name: eKey, total_discount: 0, uses: 0 };
    ePrev.total_discount += s.total_discount;
    ePrev.uses++;
    byEmployee.set(eKey, ePrev);

    for (const it of s.items) {
      const d = (it.product_discount + it.customer_discount) * it.quantity;
      if (d > 0) {
        const pPrev = byProduct.get(it.product_name) || { product_name: it.product_name, total_discount: 0, uses: 0 };
        pPrev.total_discount += d;
        pPrev.uses++;
        byProduct.set(it.product_name, pPrev);
      }
    }

    logs.push({
      id: s.id,
      invoice_number: s.invoice_number,
      scope: s.extra_bill_discount_amount > 0 ? 'bill' : 'item',
      discount_amount: s.total_discount,
      product_name: s.items[0]?.product_name || '-',
      customer_name: s.customer_name,
      reason: s.discount_reason || '-',
      employee_name: s.employee_name,
      tx_date: s.tx_date,
      tx_time: s.tx_time,
    });
  }

  return {
    summary: { daily, monthly, yearly },
    byProduct: Array.from(byProduct.values()).sort((a, b) => b.total_discount - a.total_discount),
    byCustomer: Array.from(byCustomer.values()).sort((a, b) => b.total_discount - a.total_discount),
    byEmployee: Array.from(byEmployee.values()).sort((a, b) => b.total_discount - a.total_discount),
    logs,
  };
}

