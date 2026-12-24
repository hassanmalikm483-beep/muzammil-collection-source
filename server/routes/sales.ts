import { Router } from 'express';
import { db, logAudit, runInTransaction } from '../db.ts';
import {
  parseUserRow,
  requireAdmin,
  requireAuth,
  requirePermission,
  verifyPassword,
  type AuthenticatedRequest,
} from '../auth.ts';
import { generateId, generateTxId, getKarachiNow, getStampForDate, resolveDateFilter } from '../time.ts';

export const salesRouter = Router();

function nextSequence(prefix: string, table: string, year?: number): string {
  const row = db.prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get() as { cnt: number };
  const num = Number(row.cnt) + 1;
  if (year) {
    return `${prefix}-${year}-${String(num).padStart(5, '0')}`;
  }
  return `${prefix}-${String(num).padStart(5, '0')}`;
}

function uniqueInvoiceNumber(preferred: string | undefined, year: number): string {
  const clean = typeof preferred === 'string' ? preferred.trim() : '';
  if (clean) {
    const exists = db.prepare('SELECT id FROM sales WHERE lower(invoice_number) = lower(?)').get(clean);
    if (exists) throw new Error(`Invoice number "${clean}" already exists.`);
    return clean;
  }
  let candidate = nextSequence('MC', 'sales', year);
  let attempt = 1;
  while (db.prepare('SELECT id FROM sales WHERE lower(invoice_number) = lower(?)').get(candidate)) {
    const row = db.prepare('SELECT COUNT(*) as cnt FROM sales').get() as { cnt: number };
    candidate = `MC-${year}-${String(Number(row.cnt) + 1 + attempt).padStart(5, '0')}`;
    attempt++;
  }
  return candidate;
}

function validateSafeLogoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const v = raw.trim();
  if (!v) return '';
  if (v.startsWith('/src/') || v.startsWith('https://') || v.startsWith('http://')) {
    return v.slice(0, 1024);
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= 2_500_000) {
    return v;
  }
  throw new Error('Invalid logo format. Upload PNG, JPG, or WEBP image under 2MB.');
}

interface RawInvoiceLineInput {
  product_id?: string | null;
  is_custom?: boolean;
  product_name?: string;
  product_code?: string;
  brand_name?: string;
  quality?: string;
  color?: string;
  size?: string;
  quantity?: number;
  unit_price?: number;
  item_discount_type?: 'none' | 'percentage' | 'fixed';
  item_discount_value?: number;
}

// Customers
salesRouter.get('/customers', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const withUdhaar = req.query.udhaar === 'true';
  let sql = 'SELECT * FROM customers WHERE 1=1';
  const params: (string | number)[] = [];
  if (search) {
    sql += ' AND (lower(name) LIKE ? OR lower(phone) LIKE ? OR lower(customer_code) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (withUdhaar) {
    sql += ' AND outstanding_dues > 0';
  }
  sql += ' ORDER BY created_at DESC';
  res.json(db.prepare(sql).all(...params));
});

salesRouter.get('/customers/:id', requireAuth, (req, res) => {
  const id = String(req.params.id);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  const purchases = db.prepare('SELECT * FROM sales WHERE customer_id = ? ORDER BY tx_date DESC, created_at DESC').all(id);
  const payments = db.prepare('SELECT * FROM payments WHERE customer_id = ? ORDER BY tx_date DESC, created_at DESC').all(id);
  const returns = db.prepare('SELECT * FROM returns WHERE customer_id = ? ORDER BY tx_date DESC, created_at DESC').all(id);
  const exchanges = db.prepare('SELECT * FROM exchanges WHERE customer_id = ? ORDER BY tx_date DESC, created_at DESC').all(id);
  res.json({ customer, purchases, payments, returns, exchanges });
});

salesRouter.post('/customers', requireAuth, requirePermission('canManageCustomers'), (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Customer name is required.' });
    return;
  }
  const dType = ['none', 'percentage', 'fixed'].includes(String(b.default_discount_type))
    ? String(b.default_discount_type)
    : 'none';
  const dVal = Math.max(0, Number(b.default_discount_value ?? 0));
  if (dType === 'percentage' && dVal > 100) {
    res.status(400).json({ error: 'Customer percentage discount cannot exceed 100%.' });
    return;
  }

  const id = generateId();
  const stamp = getKarachiNow();
  const code = nextSequence('CUST', 'customers');

  db.prepare(`
    INSERT INTO customers (
      id, customer_code, name, phone, address, total_purchases, total_payments, outstanding_dues,
      default_discount_type, default_discount_value, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?)
  `).run(
    id,
    code,
    name,
    String(b.phone ?? '').trim(),
    String(b.address ?? '').trim(),
    dType,
    dVal,
    String(b.notes ?? '').trim(),
    stamp.isoKarachi,
    stamp.isoKarachi
  );

  logAudit('CREATE_CUSTOMER', 'customer', id, `Added customer ${name} (${code})`, req.user!.id, req.user!.name);
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id = ?').get(id));
});

salesRouter.put('/customers/:id', requireAuth, requirePermission('canManageCustomers'), (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  const b = req.body ?? {};
  const dType =
    b.default_discount_type && ['none', 'percentage', 'fixed'].includes(String(b.default_discount_type))
      ? String(b.default_discount_type)
      : String(existing.default_discount_type);
  const dVal = b.default_discount_value !== undefined ? Math.max(0, Number(b.default_discount_value)) : Number(existing.default_discount_value);
  if (dType === 'percentage' && dVal > 100) {
    res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' });
    return;
  }

  const stamp = getKarachiNow();
  db.prepare(`
    UPDATE customers SET name = ?, phone = ?, address = ?, default_discount_type = ?, default_discount_value = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    typeof b.name === 'string' && b.name.trim() ? b.name.trim() : String(existing.name),
    b.phone !== undefined ? String(b.phone).trim() : String(existing.phone || ''),
    b.address !== undefined ? String(b.address).trim() : String(existing.address || ''),
    dType,
    dVal,
    b.notes !== undefined ? String(b.notes).trim() : String(existing.notes || ''),
    stamp.isoKarachi,
    id
  );
  logAudit('UPDATE_CUSTOMER', 'customer', id, `Updated customer ${String(existing.name)}`, req.user!.id, req.user!.name);
  res.json(db.prepare('SELECT * FROM customers WHERE id = ?').get(id));
});

// Sales & Invoices
salesRouter.get('/sales', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const year = req.query.year ? Number(req.query.year) : undefined;
  const month = req.query.month ? Number(req.query.month) : undefined;
  const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';

  const range = resolveDateFilter(preset, startDate, endDate, year);

  let sql = 'SELECT * FROM sales WHERE 1=1';
  const params: (string | number)[] = [];
  if (search) {
    sql +=
      ' AND (lower(invoice_number) LIKE ? OR lower(customer_name) LIKE ? OR lower(customer_phone) LIKE ? OR lower(employee_name) LIKE ? OR lower(tx_id) LIKE ? OR tx_date LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like);
  }
  if (range.year) {
    sql += ' AND tx_year = ?';
    params.push(range.year);
  }
  if (month) {
    sql += ' AND tx_month = ?';
    params.push(month);
  }
  if (date) {
    sql += ' AND tx_date = ?';
    params.push(date);
  }
  if (range.startDate) {
    sql += ' AND tx_date >= ?';
    params.push(range.startDate);
  }
  if (range.endDate) {
    sql += ' AND tx_date <= ?';
    params.push(range.endDate);
  }
  sql += ' ORDER BY tx_date DESC, created_at DESC LIMIT 500';
  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  const itemStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');
  res.json(rows.map((s) => ({ ...s, items: itemStmt.all(String(s.id)) })));
});

salesRouter.get('/sales/:id', requireAuth, (req, res) => {
  const idOrInv = String(req.params.id);
  const sale = db
    .prepare('SELECT * FROM sales WHERE id = ? OR lower(invoice_number) = lower(?) LIMIT 1')
    .get(idOrInv, idOrInv) as Record<string, unknown> | undefined;
  if (!sale) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }
  const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(String(sale.id));
  const returns = db.prepare('SELECT * FROM returns WHERE sale_id = ? ORDER BY created_at DESC').all(String(sale.id));
  const exchanges = db.prepare('SELECT * FROM exchanges WHERE sale_id = ? ORDER BY created_at DESC').all(String(sale.id));
  res.json({ ...sale, items, returns, exchanges });
});

function buildAndComputeInvoiceLines(
  allItemsInput: RawInvoiceLineInput[],
  validRules: Record<string, unknown>[],
  customerRow: Record<string, unknown> | undefined,
  applyCustomerDiscount: boolean
) {
  let originalSubtotal = 0;
  let productDiscountTotal = 0;
  let totalCogs = 0;
  let subtotalAfterProductDisc = 0;

  // Separate catalog products (aggregate stock requirement per product_id) vs custom ad-hoc lines
  const catalogQtyCheck = new Map<string, number>();
  for (const raw of allItemsInput) {
    const qty = Math.floor(Number(raw.quantity));
    if (!qty || qty <= 0) throw new Error('Each item must have a positive quantity.');
    if (!raw.is_custom && raw.product_id) {
      const pid = String(raw.product_id);
      catalogQtyCheck.set(pid, (catalogQtyCheck.get(pid) ?? 0) + qty);
    } else {
      const name = String(raw.product_name ?? '').trim();
      if (!name) throw new Error('Custom bill items require a product/service name.');
      if (Number(raw.unit_price ?? 0) < 0) throw new Error('Unit price cannot be negative.');
    }
  }

  for (const [pid, reqQty] of catalogQtyCheck.entries()) {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(pid) as Record<string, unknown> | undefined;
    if (!product) throw new Error('One of the selected products no longer exists.');
    const available = Number(product.quantity);
    if (available < reqQty) {
      throw new Error(`Insufficient stock for ${String(product.name)} (Available: ${available}, Requested: ${reqQty}).`);
    }
  }

  // Customer-level discount
  let custDiscType = 'none';
  let custDiscVal = 0;
  if (customerRow) {
    const custRule = validRules.find((r) => r.scope === 'customer' && r.target_customer_id === String(customerRow.id));
    if (custRule) {
      custDiscType = String(custRule.discount_type);
      custDiscVal = Number(custRule.discount_value);
    } else if (customerRow.default_discount_type !== 'none' && Number(customerRow.default_discount_value) > 0) {
      custDiscType = String(customerRow.default_discount_type);
      custDiscVal = Number(customerRow.default_discount_value);
    }
  }

  interface TempLine {
    isCustom: boolean;
    product: Record<string, unknown> | null;
    productCode: string;
    productName: string;
    brandName: string;
    quality: string;
    color: string;
    size: string;
    qty: number;
    purchasePrice: number;
    regularPrice: number;
    prodDiscPerUnit: number;
    itemDiscType: string;
    itemDiscValue: number;
    afterProdPrice: number;
  }

  const lineTemp: TempLine[] = [];

  for (const raw of allItemsInput) {
    const qty = Math.floor(Number(raw.quantity));
    const hasManualPrice = raw.unit_price !== undefined && raw.unit_price !== null && Number(raw.unit_price) >= 0;
    const manualDiscType =
      raw.item_discount_type && ['none', 'percentage', 'fixed'].includes(String(raw.item_discount_type))
        ? String(raw.item_discount_type)
        : '';
    const manualDiscVal = Math.max(0, Number(raw.item_discount_value ?? 0));

    if (!raw.is_custom && raw.product_id) {
      const pid = String(raw.product_id);
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(pid) as Record<string, unknown>;
      const regularPrice = hasManualPrice ? Number(raw.unit_price) : Number(product.regular_selling_price);

      let bestProdDisc = 0;
      let usedType = 'none';
      let usedVal = 0;

      if (manualDiscType && manualDiscType !== 'none' && manualDiscVal > 0) {
        bestProdDisc =
          manualDiscType === 'percentage' ? (regularPrice * Math.min(100, manualDiscVal)) / 100 : manualDiscVal;
        usedType = manualDiscType;
        usedVal = manualDiscVal;
      } else if (!manualDiscType) {
        if (product.discount_type === 'percentage') {
          bestProdDisc = (regularPrice * Number(product.discount_amount)) / 100;
          usedType = 'percentage';
          usedVal = Number(product.discount_amount);
        } else if (product.discount_type === 'fixed') {
          bestProdDisc = Number(product.discount_amount);
          usedType = 'fixed';
          usedVal = Number(product.discount_amount);
        }

        for (const r of validRules) {
          let matches = false;
          if (r.scope === 'product' && r.target_product_id === pid) matches = true;
          if (r.scope === 'category' && String(r.target_category).toLowerCase() === String(product.category).toLowerCase()) matches = true;
          if (
            r.scope === 'variant' &&
            (!r.target_color || String(r.target_color).toLowerCase() === String(product.color).toLowerCase()) &&
            (!r.target_size || String(r.target_size).toLowerCase() === String(product.size).toLowerCase())
          ) {
            matches = true;
          }
          if (matches) {
            const candidate =
              r.discount_type === 'percentage' ? (regularPrice * Number(r.discount_value)) / 100 : Number(r.discount_value);
            if (candidate > bestProdDisc) {
              bestProdDisc = candidate;
              usedType = String(r.discount_type);
              usedVal = Number(r.discount_value);
            }
          }
        }
      }

      bestProdDisc = Math.min(regularPrice, Math.max(0, Number(bestProdDisc.toFixed(2))));
      const afterProdPrice = Math.max(0, Number((regularPrice - bestProdDisc).toFixed(2)));
      originalSubtotal += regularPrice * qty;
      productDiscountTotal += bestProdDisc * qty;
      subtotalAfterProductDisc += afterProdPrice * qty;

      lineTemp.push({
        isCustom: false,
        product,
        productCode: String(product.product_code),
        productName: String(product.name),
        brandName: String(raw.brand_name ?? product.brand_name ?? '').trim(),
        quality: String(raw.quality ?? product.quality ?? '').trim(),
        color: String(raw.color ?? product.color ?? '').trim(),
        size: String(raw.size ?? product.size ?? '').trim(),
        qty,
        purchasePrice: Number(product.purchase_price),
        regularPrice,
        prodDiscPerUnit: bestProdDisc,
        itemDiscType: usedType,
        itemDiscValue: usedVal,
        afterProdPrice,
      });
    } else {
      const regularPrice = Math.max(0, Number(raw.unit_price ?? 0));
      let prodDiscPerUnit = 0;
      if (manualDiscType === 'percentage' && manualDiscVal > 0) {
        prodDiscPerUnit = (regularPrice * Math.min(100, manualDiscVal)) / 100;
      } else if (manualDiscType === 'fixed' && manualDiscVal > 0) {
        prodDiscPerUnit = manualDiscVal;
      }
      prodDiscPerUnit = Math.min(regularPrice, Math.max(0, Number(prodDiscPerUnit.toFixed(2))));
      const afterProdPrice = Math.max(0, Number((regularPrice - prodDiscPerUnit).toFixed(2)));
      originalSubtotal += regularPrice * qty;
      productDiscountTotal += prodDiscPerUnit * qty;
      subtotalAfterProductDisc += afterProdPrice * qty;

      lineTemp.push({
        isCustom: true,
        product: null,
        productCode: String(raw.product_code ?? 'CUSTOM').trim() || 'CUSTOM',
        productName: String(raw.product_name ?? '').trim(),
        brandName: String(raw.brand_name ?? '').trim(),
        quality: String(raw.quality ?? '').trim(),
        color: String(raw.color ?? '').trim(),
        size: String(raw.size ?? '').trim(),
        qty,
        purchasePrice: 0,
        regularPrice,
        prodDiscPerUnit,
        itemDiscType: manualDiscType || 'none',
        itemDiscValue: manualDiscVal,
        afterProdPrice,
      });
    }
  }

  let totalCustDisc = 0;
  if (applyCustomerDiscount && customerRow && custDiscType !== 'none' && custDiscVal > 0 && subtotalAfterProductDisc > 0) {
    if (custDiscType === 'percentage') {
      totalCustDisc = Number(((subtotalAfterProductDisc * Math.min(100, custDiscVal)) / 100).toFixed(2));
    } else {
      totalCustDisc = Math.min(subtotalAfterProductDisc, Number(custDiscVal.toFixed(2)));
    }
  }

  const computedLines = lineTemp.map((lt) => {
    const lineAfterProd = lt.afterProdPrice * lt.qty;
    const lineCustDisc =
      subtotalAfterProductDisc > 0 ? Number(((lineAfterProd / subtotalAfterProductDisc) * totalCustDisc).toFixed(2)) : 0;
    const custDiscPerUnit = Number((lineCustDisc / lt.qty).toFixed(2));
    const unitFinalPrice = Math.max(0, Number((lt.afterProdPrice - custDiscPerUnit).toFixed(2)));
    const lineSubtotal = Number((lt.regularPrice * lt.qty).toFixed(2));
    const lineTotal = Math.max(0, Number((lineAfterProd - lineCustDisc).toFixed(2)));
    const lineCogs = Number((lt.purchasePrice * lt.qty).toFixed(2));
    totalCogs += lineCogs;

    return {
      ...lt,
      custDiscPerUnit,
      unitFinalPrice,
      lineSubtotal,
      lineTotal,
      lineCogs,
    };
  });

  return {
    computedLines,
    originalSubtotal: Number(originalSubtotal.toFixed(2)),
    productDiscountTotal: Number(productDiscountTotal.toFixed(2)),
    customerDiscountTotal: Number(totalCustDisc.toFixed(2)),
    subtotalAfterProductDisc: Number(subtotalAfterProductDisc.toFixed(2)),
    totalCogs: Number(totalCogs.toFixed(2)),
    custDiscType,
    custDiscVal,
  };
}

salesRouter.post('/sales', requireAuth, (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const itemsInput: RawInvoiceLineInput[] = Array.isArray(b.items) ? b.items : [];
  const customItemsInput: RawInvoiceLineInput[] = Array.isArray(b.custom_items)
    ? b.custom_items.map((c: RawInvoiceLineInput) => ({ ...c, is_custom: true }))
    : [];
  const combinedItems = [...itemsInput, ...customItemsInput];

  const paymentMethod = String(b.payment_method ?? 'Easypaisa');
  const validMethods = ['Easypaisa'];
  if (!validMethods.includes(paymentMethod)) {
    res.status(400).json({ error: 'Only Easypaisa (03028808901 · Hassan Ayoub) is supported.' });
    return;
  }
  if (combinedItems.length === 0) {
    res.status(400).json({ error: 'At least one product must be added to the invoice.' });
    return;
  }

  const idempotencyKey = typeof b.client_request_id === 'string' && b.client_request_id.trim() ? b.client_request_id.trim() : null;
  if (idempotencyKey) {
    const dup = db.prepare('SELECT * FROM sales WHERE idempotency_key = ?').get(idempotencyKey) as Record<string, unknown> | undefined;
    if (dup) {
      const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(String(dup.id));
      res.json({ ...dup, items });
      return;
    }
  }

  try {
    const saleResult = runInTransaction(() => {
      const stamp = getStampForDate(typeof b.tx_date === 'string' ? b.tx_date : undefined);
      const txDate = stamp.txDate;
      const customLogoUrl = validateSafeLogoUrl(b.custom_logo_url);

      const activeRules = db.prepare("SELECT * FROM discounts WHERE status != 'inactive'").all() as Record<string, unknown>[];
      const validRules = activeRules.filter((r) => {
        const start = String(r.start_date || '');
        const end = String(r.end_date || '');
        if (start && txDate < start) return false;
        if (end && txDate > end) return false;
        return true;
      });

      let customerRow: Record<string, unknown> | undefined;
      if (b.customer_id) {
        customerRow = db.prepare('SELECT * FROM customers WHERE id = ?').get(String(b.customer_id)) as
          | Record<string, unknown>
          | undefined;
        if (!customerRow) throw new Error('Selected customer does not exist.');
      } else if (
        (b.create_customer || paymentMethod === 'Credit / Udhaar') &&
        typeof b.customer_name === 'string' &&
        b.customer_name.trim() &&
        b.customer_name.trim().toLowerCase() !== 'walk-in customer'
      ) {
        const custName = b.customer_name.trim();
        const custPhone = String(b.customer_phone ?? '').trim();
        if (custPhone) {
          customerRow = db
            .prepare('SELECT * FROM customers WHERE lower(name) = lower(?) AND phone = ? LIMIT 1')
            .get(custName, custPhone) as Record<string, unknown> | undefined;
        }
        if (!customerRow) {
          const newCustId = generateId();
          const newCode = nextSequence('CUST', 'customers');
          db.prepare(`
            INSERT INTO customers (id, customer_code, name, phone, address, total_purchases, total_payments, outstanding_dues, default_discount_type, default_discount_value, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, '', 0, 0, 0, 'none', 0, 'Created from Bill & Invoice Management', ?, ?)
          `).run(newCustId, newCode, custName, custPhone, stamp.isoKarachi, stamp.isoKarachi);
          customerRow = db.prepare('SELECT * FROM customers WHERE id = ?').get(newCustId) as Record<string, unknown>;
        }
      }

      const applyCustomerDiscount = b.apply_customer_discount !== false;
      const {
        computedLines,
        originalSubtotal,
        productDiscountTotal,
        customerDiscountTotal,
        subtotalAfterProductDisc,
        totalCogs,
        custDiscType,
        custDiscVal,
      } = buildAndComputeInvoiceLines(combinedItems, validRules, customerRow, applyCustomerDiscount);

      const afterCustomerTotal = Math.max(0, Number((subtotalAfterProductDisc - customerDiscountTotal).toFixed(2)));

      const extraType = ['none', 'percentage', 'fixed'].includes(String(b.extra_bill_discount_type))
        ? String(b.extra_bill_discount_type)
        : 'none';
      const extraVal = Math.max(0, Number(b.extra_bill_discount_value ?? 0));
      let extraBillDiscountAmount = 0;
      if (extraType === 'percentage' && extraVal > 0) {
        extraBillDiscountAmount = Number(((afterCustomerTotal * Math.min(100, extraVal)) / 100).toFixed(2));
      } else if (extraType === 'fixed' && extraVal > 0) {
        extraBillDiscountAmount = Math.min(afterCustomerTotal, Number(extraVal.toFixed(2)));
      }

      const totalDiscount = Number((productDiscountTotal + customerDiscountTotal + extraBillDiscountAmount).toFixed(2));
      const taxableSubtotal = Math.max(0, Number((originalSubtotal - totalDiscount).toFixed(2)));
      const taxPct = Math.min(100, Math.max(0, Number(b.tax_pct ?? 0)));
      const taxAmount = taxPct > 0 ? Number(((taxableSubtotal * taxPct) / 100).toFixed(2)) : 0;
      const finalPayable = Number((taxableSubtotal + taxAmount).toFixed(2));

      let adminApprovedBy = '';
      const effectivePct = originalSubtotal > 0 ? (totalDiscount / originalSubtotal) * 100 : 0;
      if (req.user!.role !== 'admin' && extraBillDiscountAmount > 0) {
        const settingsRow = db.prepare('SELECT allow_employee_bill_discount FROM settings WHERE id = 1').get() as {
          allow_employee_bill_discount: number;
        };
        const exceedsLimit =
          Number(settingsRow?.allow_employee_bill_discount) !== 1 ||
          effectivePct > req.user!.maxDiscountPct ||
          totalDiscount > req.user!.maxDiscountFixed;

        if (exceedsLimit) {
          const approverUser = typeof b.admin_approval_username === 'string' ? b.admin_approval_username.trim().toLowerCase() : '';
          const approverPass = typeof b.admin_approval_password === 'string' ? b.admin_approval_password : '';
          if (!approverUser || !approverPass) {
            throw new Error(
              `ADMIN_APPROVAL_REQUIRED: Discount (${totalDiscount} PKR / ${effectivePct.toFixed(1)}%) exceeds your limit (${req.user!.maxDiscountPct}% / ${req.user!.maxDiscountFixed} PKR).`
            );
          }
          const adminRow = db
            .prepare("SELECT * FROM users WHERE (lower(username) = ? OR lower(email) = ?) AND role = 'admin' AND is_active = 1 LIMIT 1")
            .get(approverUser, approverUser) as Record<string, unknown> | undefined;
          if (!adminRow || !verifyPassword(approverPass, String(adminRow.password_hash))) {
            throw new Error('Invalid Admin approval credentials.');
          }
          adminApprovedBy = parseUserRow(adminRow).name;
        }
      }

      let amountReceived =
        b.amount_received !== undefined ? Math.max(0, Number(b.amount_received)) : paymentMethod === 'Credit / Udhaar' ? 0 : finalPayable;
      if (paymentMethod === 'Credit / Udhaar' && b.amount_received === undefined) {
        amountReceived = 0;
      }
      if (amountReceived > finalPayable) {
        amountReceived = finalPayable;
      }
      const remainingBalance = Math.max(0, Number((finalPayable - amountReceived).toFixed(2)));

      if ((paymentMethod === 'Credit / Udhaar' || remainingBalance > 0) && !customerRow) {
        throw new Error('Please select or provide Customer Name for Credit / Udhaar or Partial Payment invoices.');
      }

      const saleId = generateId();
      const invoiceNumber = uniqueInvoiceNumber(typeof b.invoice_number === 'string' ? b.invoice_number : undefined, stamp.txYear);
      const txId = generateTxId('SAL');
      const grossProfit = Number((taxableSubtotal - totalCogs).toFixed(2));

      db.prepare(`
        INSERT INTO sales (
          id, invoice_number, tx_id, idempotency_key, customer_id, customer_name, customer_phone,
          employee_id, employee_name, original_subtotal, product_discount_total, customer_discount_total,
          extra_bill_discount_type, extra_bill_discount_value, extra_bill_discount_amount, discount_reason,
          admin_approved_by, total_discount, tax_pct, tax_amount, final_payable, amount_received, remaining_balance,
          payment_method, total_cogs, gross_profit, tx_date, tx_time, tx_day, tx_month, tx_year, tx_day_name,
          invoice_title, terms, custom_company_name, custom_company_phone, custom_company_address, custom_logo_url,
          notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        saleId,
        invoiceNumber,
        txId,
        idempotencyKey,
        customerRow ? String(customerRow.id) : null,
        customerRow ? String(customerRow.name) : String(b.customer_name || 'Walk-in Customer').trim(),
        customerRow ? String(customerRow.phone) : String(b.customer_phone || '').trim(),
        req.user!.id,
        req.user!.name,
        originalSubtotal,
        productDiscountTotal,
        customerDiscountTotal,
        extraType,
        extraVal,
        extraBillDiscountAmount,
        String(b.discount_reason ?? '').trim(),
        adminApprovedBy,
        totalDiscount,
        taxPct,
        taxAmount,
        finalPayable,
        amountReceived,
        remainingBalance,
        paymentMethod,
        totalCogs,
        grossProfit,
        stamp.txDate,
        stamp.txTime,
        stamp.txDay,
        stamp.txMonth,
        stamp.txYear,
        stamp.txDayName,
        String(b.invoice_title ?? 'INVOICE').trim() || 'INVOICE',
        String(b.terms ?? '').trim(),
        String(b.custom_company_name ?? '').trim(),
        String(b.custom_company_phone ?? '').trim(),
        String(b.custom_company_address ?? '').trim(),
        customLogoUrl,
        String(b.notes ?? '').trim(),
        stamp.isoKarachi
      );

      for (const line of computedLines) {
        const pid = line.product ? String(line.product.id) : null;
        db.prepare(`
          INSERT INTO sale_items (
            id, sale_id, product_id, product_code, product_name, brand_name, quality, color, size,
            quantity, returned_quantity, exchanged_quantity, purchase_price, regular_price,
            product_discount, customer_discount, item_discount_type, item_discount_value,
            unit_final_price, line_subtotal, line_total, line_cogs, is_custom
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          saleId,
          pid,
          line.productCode,
          line.productName,
          line.brandName,
          line.quality,
          line.color,
          line.size,
          line.qty,
          line.purchasePrice,
          line.regularPrice,
          line.prodDiscPerUnit,
          line.custDiscPerUnit,
          line.itemDiscType,
          line.itemDiscValue,
          line.unitFinalPrice,
          line.lineSubtotal,
          line.lineTotal,
          line.lineCogs,
          line.isCustom ? 1 : 0
        );

        if (pid) {
          const freshProd = db.prepare('SELECT quantity, purchase_price, name FROM products WHERE id = ?').get(pid) as Record<
            string,
            unknown
          >;
          const prevQty = Number(freshProd.quantity);
          const newQty = prevQty - line.qty;
          const purchasePrice = Number(freshProd.purchase_price);

          db.prepare('UPDATE products SET quantity = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
            newQty,
            Number((newQty * purchasePrice).toFixed(2)),
            stamp.isoKarachi,
            pid
          );

          db.prepare(`
            INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
            VALUES (?, ?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            generateId(),
            pid,
            String(freshProd.name),
            -line.qty,
            prevQty,
            newQty,
            invoiceNumber,
            `Sold via ${invoiceNumber}`,
            req.user!.id,
            req.user!.name,
            stamp.txDate,
            stamp.txTime,
            stamp.isoKarachi
          );

          if (line.prodDiscPerUnit > 0) {
            db.prepare(`
              INSERT INTO discount_logs (id, tx_id, sale_id, invoice_number, scope, discount_type, discount_value, discount_amount, product_id, product_name, customer_id, customer_name, reason, approved_by, employee_id, employee_name, tx_date, tx_time, tx_day, tx_month, tx_year, created_at)
              VALUES (?, ?, ?, ?, 'product', 'fixed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              generateId(),
              txId,
              saleId,
              invoiceNumber,
              line.prodDiscPerUnit,
              Number((line.prodDiscPerUnit * line.qty).toFixed(2)),
              pid,
              line.productName,
              customerRow ? String(customerRow.id) : '',
              customerRow ? String(customerRow.name) : '',
              'Product offer discount',
              adminApprovedBy,
              req.user!.id,
              req.user!.name,
              stamp.txDate,
              stamp.txTime,
              stamp.txDay,
              stamp.txMonth,
              stamp.txYear,
              stamp.isoKarachi
            );
          }
        }
      }

      if (customerDiscountTotal > 0 && customerRow) {
        db.prepare(`
          INSERT INTO discount_logs (id, tx_id, sale_id, invoice_number, scope, discount_type, discount_value, discount_amount, product_id, product_name, customer_id, customer_name, reason, approved_by, employee_id, employee_name, tx_date, tx_time, tx_day, tx_month, tx_year, created_at)
          VALUES (?, ?, ?, ?, 'customer', ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          txId,
          saleId,
          invoiceNumber,
          custDiscType,
          custDiscVal,
          customerDiscountTotal,
          String(customerRow.id),
          String(customerRow.name),
          'Customer loyalty discount',
          adminApprovedBy,
          req.user!.id,
          req.user!.name,
          stamp.txDate,
          stamp.txTime,
          stamp.txDay,
          stamp.txMonth,
          stamp.txYear,
          stamp.isoKarachi
        );
      }

      if (extraBillDiscountAmount > 0) {
        db.prepare(`
          INSERT INTO discount_logs (id, tx_id, sale_id, invoice_number, scope, discount_type, discount_value, discount_amount, product_id, product_name, customer_id, customer_name, reason, approved_by, employee_id, employee_name, tx_date, tx_time, tx_day, tx_month, tx_year, created_at)
          VALUES (?, ?, ?, ?, 'bill', ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          txId,
          saleId,
          invoiceNumber,
          extraType,
          extraVal,
          extraBillDiscountAmount,
          customerRow ? String(customerRow.id) : '',
          customerRow ? String(customerRow.name) : '',
          String(b.discount_reason ?? 'Bill discount').trim(),
          adminApprovedBy,
          req.user!.id,
          req.user!.name,
          stamp.txDate,
          stamp.txTime,
          stamp.txDay,
          stamp.txMonth,
          stamp.txYear,
          stamp.isoKarachi
        );
      }

      if (customerRow) {
        const prevDues = Number(customerRow.outstanding_dues);
        const newDues = Number((prevDues + remainingBalance).toFixed(2));
        db.prepare(`
          UPDATE customers SET
            total_purchases = total_purchases + ?,
            total_payments = total_payments + ?,
            outstanding_dues = ?,
            updated_at = ?
          WHERE id = ?
        `).run(finalPayable, amountReceived, newDues, stamp.isoKarachi, String(customerRow.id));

        if (amountReceived > 0) {
          const receiptNo = nextSequence('RCPT', 'payments', stamp.txYear);
          db.prepare(`
            INSERT INTO payments (
              id, receipt_number, tx_id, customer_id, customer_name, sale_id, invoice_number,
              amount, payment_method, previous_balance, new_balance, notes, employee_id, employee_name,
              tx_date, tx_time, tx_day, tx_month, tx_year, tx_day_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            generateId(),
            receiptNo,
            generateTxId('PAY'),
            String(customerRow.id),
            String(customerRow.name),
            saleId,
            invoiceNumber,
            amountReceived,
            paymentMethod,
            prevDues + finalPayable,
            newDues,
            `Payment received for ${invoiceNumber}`,
            req.user!.id,
            req.user!.name,
            stamp.txDate,
            stamp.txTime,
            stamp.txDay,
            stamp.txMonth,
            stamp.txYear,
            stamp.txDayName,
            stamp.isoKarachi
          );
        }
      }

      logAudit(
        'CREATE_SALE',
        'sale',
        saleId,
        `Invoice ${invoiceNumber}: Payable ${finalPayable} PKR, Received ${amountReceived} PKR, Udhaar ${remainingBalance} PKR`,
        req.user!.id,
        req.user!.name
      );

      const createdSale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown>;
      const createdItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
      return { ...createdSale, items: createdItems };
    });

    res.status(201).json(saleResult);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to process sale.';
    if (msg.startsWith('ADMIN_APPROVAL_REQUIRED:')) {
      res.status(403).json({ error: msg, code: 'ADMIN_APPROVAL_REQUIRED' });
      return;
    }
    res.status(400).json({ error: msg });
  }
});

// Edit Invoice (Admin or permissioned manager)
salesRouter.put('/sales/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.user!.role !== 'admin' && !req.user!.permissions.canManageStock) {
    res.status(403).json({ error: 'Insufficient permissions to edit invoices.' });
    return;
  }

  const saleId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }

  const retCnt = (db.prepare('SELECT COUNT(*) as cnt FROM returns WHERE sale_id = ?').get(saleId) as { cnt: number }).cnt;
  const excCnt = (db.prepare('SELECT COUNT(*) as cnt FROM exchanges WHERE sale_id = ?').get(saleId) as { cnt: number }).cnt;
  if (Number(retCnt) > 0 || Number(excCnt) > 0) {
    res.status(409).json({ error: 'Cannot edit an invoice that already has returns or exchanges processed against it.' });
    return;
  }

  const b = req.body ?? {};
  const itemsInput: RawInvoiceLineInput[] = Array.isArray(b.items) ? b.items : [];
  const customItemsInput: RawInvoiceLineInput[] = Array.isArray(b.custom_items)
    ? b.custom_items.map((c: RawInvoiceLineInput) => ({ ...c, is_custom: true }))
    : [];
  const combinedItems = [...itemsInput, ...customItemsInput];
  if (combinedItems.length === 0) {
    res.status(400).json({ error: 'Invoice must contain at least one item.' });
    return;
  }

  const existingMethod = String(existing.payment_method ?? 'Easypaisa');
  const paymentMethod = String(b.payment_method ?? existingMethod);
  if (paymentMethod !== 'Easypaisa' && paymentMethod !== existingMethod) {
    res.status(400).json({ error: 'Only Easypaisa (03028808901 · Hassan Ayoub) is supported.' });
    return;
  }

  try {
    const updatedSale = runInTransaction(() => {
      const stamp = getStampForDate(typeof b.tx_date === 'string' ? b.tx_date : String(existing.tx_date));
      const customLogoUrl =
        b.custom_logo_url !== undefined ? validateSafeLogoUrl(b.custom_logo_url) : String(existing.custom_logo_url || '');

      // 1. Reverse old catalog item stock
      const oldItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId) as Record<string, unknown>[];
      for (const oldItem of oldItems) {
        if (oldItem.product_id && Number(oldItem.is_custom || 0) === 0) {
          const pid = String(oldItem.product_id);
          const prod = db.prepare('SELECT quantity, purchase_price FROM products WHERE id = ?').get(pid) as
            | Record<string, unknown>
            | undefined;
          if (prod) {
            const restored = Number(prod.quantity) + Number(oldItem.quantity);
            db.prepare('UPDATE products SET quantity = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
              restored,
              Number((restored * Number(prod.purchase_price)).toFixed(2)),
              stamp.isoKarachi,
              pid
            );
          }
        }
      }

      // 2. Reverse old customer balance & linked payments
      if (existing.customer_id) {
        const oldCust = db.prepare('SELECT * FROM customers WHERE id = ?').get(String(existing.customer_id)) as
          | Record<string, unknown>
          | undefined;
        if (oldCust) {
          const nextPurch = Math.max(0, Number(oldCust.total_purchases) - Number(existing.final_payable));
          const nextPay = Math.max(0, Number(oldCust.total_payments) - Number(existing.amount_received));
          const nextDues = Math.max(0, Number(oldCust.outstanding_dues) - Number(existing.remaining_balance));
          db.prepare(
            'UPDATE customers SET total_purchases = ?, total_payments = ?, outstanding_dues = ?, updated_at = ? WHERE id = ?'
          ).run(nextPurch, nextPay, nextDues, stamp.isoKarachi, String(oldCust.id));
        }
      }
      db.prepare('DELETE FROM payments WHERE sale_id = ?').run(saleId);
      db.prepare('DELETE FROM discount_logs WHERE sale_id = ?').run(saleId);
      db.prepare('DELETE FROM stock_movements WHERE reference_id = ? AND movement_type = ?').run(
        String(existing.invoice_number),
        'sale'
      );
      db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(saleId);

      // 3. Recompute new invoice with updated lines
      const activeRules = db.prepare("SELECT * FROM discounts WHERE status != 'inactive'").all() as Record<string, unknown>[];
      const validRules = activeRules.filter((r) => {
        const start = String(r.start_date || '');
        const end = String(r.end_date || '');
        if (start && stamp.txDate < start) return false;
        if (end && stamp.txDate > end) return false;
        return true;
      });

      let customerRow: Record<string, unknown> | undefined;
      const targetCustId = b.customer_id !== undefined ? b.customer_id : existing.customer_id;
      if (targetCustId) {
        customerRow = db.prepare('SELECT * FROM customers WHERE id = ?').get(String(targetCustId)) as
          | Record<string, unknown>
          | undefined;
        if (!customerRow) throw new Error('Selected customer does not exist.');
      } else if (
        (b.create_customer || paymentMethod === 'Credit / Udhaar') &&
        typeof b.customer_name === 'string' &&
        b.customer_name.trim() &&
        b.customer_name.trim().toLowerCase() !== 'walk-in customer'
      ) {
        const newCustId = generateId();
        const newCode = nextSequence('CUST', 'customers');
        db.prepare(`
          INSERT INTO customers (id, customer_code, name, phone, address, total_purchases, total_payments, outstanding_dues, default_discount_type, default_discount_value, notes, created_at, updated_at)
          VALUES (?, ?, ?, ?, '', 0, 0, 0, 'none', 0, 'Created from Bill & Invoice Management', ?, ?)
        `).run(newCustId, newCode, b.customer_name.trim(), String(b.customer_phone ?? '').trim(), stamp.isoKarachi, stamp.isoKarachi);
        customerRow = db.prepare('SELECT * FROM customers WHERE id = ?').get(newCustId) as Record<string, unknown>;
      }

      const {
        computedLines,
        originalSubtotal,
        productDiscountTotal,
        customerDiscountTotal,
        subtotalAfterProductDisc,
        totalCogs,
      } = buildAndComputeInvoiceLines(combinedItems, validRules, customerRow, b.apply_customer_discount !== false);

      const afterCustomerTotal = Math.max(0, Number((subtotalAfterProductDisc - customerDiscountTotal).toFixed(2)));
      const extraType = ['none', 'percentage', 'fixed'].includes(String(b.extra_bill_discount_type))
        ? String(b.extra_bill_discount_type)
        : 'none';
      const extraVal = Math.max(0, Number(b.extra_bill_discount_value ?? 0));
      let extraBillDiscountAmount = 0;
      if (extraType === 'percentage' && extraVal > 0) {
        extraBillDiscountAmount = Number(((afterCustomerTotal * Math.min(100, extraVal)) / 100).toFixed(2));
      } else if (extraType === 'fixed' && extraVal > 0) {
        extraBillDiscountAmount = Math.min(afterCustomerTotal, Number(extraVal.toFixed(2)));
      }

      const totalDiscount = Number((productDiscountTotal + customerDiscountTotal + extraBillDiscountAmount).toFixed(2));
      const taxableSubtotal = Math.max(0, Number((originalSubtotal - totalDiscount).toFixed(2)));
      const taxPct = Math.min(100, Math.max(0, Number(b.tax_pct ?? existing.tax_pct ?? 0)));
      const taxAmount = taxPct > 0 ? Number(((taxableSubtotal * taxPct) / 100).toFixed(2)) : 0;
      const finalPayable = Number((taxableSubtotal + taxAmount).toFixed(2));

      let amountReceived =
        b.amount_received !== undefined ? Math.max(0, Number(b.amount_received)) : paymentMethod === 'Credit / Udhaar' ? 0 : finalPayable;
      if (amountReceived > finalPayable) amountReceived = finalPayable;
      const remainingBalance = Math.max(0, Number((finalPayable - amountReceived).toFixed(2)));

      if ((paymentMethod === 'Credit / Udhaar' || remainingBalance > 0) && !customerRow) {
        throw new Error('Customer record is required for Credit / Udhaar or Partial Payment invoices.');
      }

      const invoiceNumber =
        typeof b.invoice_number === 'string' && b.invoice_number.trim() && b.invoice_number.trim() !== String(existing.invoice_number)
          ? uniqueInvoiceNumber(b.invoice_number, stamp.txYear)
          : String(existing.invoice_number);

      const grossProfit = Number((taxableSubtotal - totalCogs).toFixed(2));

      db.prepare(`
        UPDATE sales SET
          invoice_number = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
          original_subtotal = ?, product_discount_total = ?, customer_discount_total = ?,
          extra_bill_discount_type = ?, extra_bill_discount_value = ?, extra_bill_discount_amount = ?,
          discount_reason = ?, total_discount = ?, tax_pct = ?, tax_amount = ?, final_payable = ?,
          amount_received = ?, remaining_balance = ?, payment_method = ?, total_cogs = ?, gross_profit = ?,
          tx_date = ?, tx_day = ?, tx_month = ?, tx_year = ?, tx_day_name = ?,
          invoice_title = ?, terms = ?, custom_company_name = ?, custom_company_phone = ?,
          custom_company_address = ?, custom_logo_url = ?, notes = ?
        WHERE id = ?
      `).run(
        invoiceNumber,
        customerRow ? String(customerRow.id) : null,
        customerRow ? String(customerRow.name) : String(b.customer_name || existing.customer_name || 'Walk-in Customer').trim(),
        customerRow ? String(customerRow.phone) : String(b.customer_phone ?? existing.customer_phone ?? '').trim(),
        originalSubtotal,
        productDiscountTotal,
        customerDiscountTotal,
        extraType,
        extraVal,
        extraBillDiscountAmount,
        String(b.discount_reason ?? existing.discount_reason ?? '').trim(),
        totalDiscount,
        taxPct,
        taxAmount,
        finalPayable,
        amountReceived,
        remainingBalance,
        paymentMethod,
        totalCogs,
        grossProfit,
        stamp.txDate,
        stamp.txDay,
        stamp.txMonth,
        stamp.txYear,
        stamp.txDayName,
        String(b.invoice_title ?? existing.invoice_title ?? 'INVOICE').trim() || 'INVOICE',
        String(b.terms ?? existing.terms ?? '').trim(),
        String(b.custom_company_name ?? existing.custom_company_name ?? '').trim(),
        String(b.custom_company_phone ?? existing.custom_company_phone ?? '').trim(),
        String(b.custom_company_address ?? existing.custom_company_address ?? '').trim(),
        customLogoUrl,
        String(b.notes ?? existing.notes ?? '').trim(),
        saleId
      );

      for (const line of computedLines) {
        const pid = line.product ? String(line.product.id) : null;
        db.prepare(`
          INSERT INTO sale_items (
            id, sale_id, product_id, product_code, product_name, brand_name, quality, color, size,
            quantity, returned_quantity, exchanged_quantity, purchase_price, regular_price,
            product_discount, customer_discount, item_discount_type, item_discount_value,
            unit_final_price, line_subtotal, line_total, line_cogs, is_custom
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          saleId,
          pid,
          line.productCode,
          line.productName,
          line.brandName,
          line.quality,
          line.color,
          line.size,
          line.qty,
          line.purchasePrice,
          line.regularPrice,
          line.prodDiscPerUnit,
          line.custDiscPerUnit,
          line.itemDiscType,
          line.itemDiscValue,
          line.unitFinalPrice,
          line.lineSubtotal,
          line.lineTotal,
          line.lineCogs,
          line.isCustom ? 1 : 0
        );

        if (pid) {
          const freshProd = db.prepare('SELECT quantity, purchase_price, name FROM products WHERE id = ?').get(pid) as Record<
            string,
            unknown
          >;
          const prevQty = Number(freshProd.quantity);
          const newQty = prevQty - line.qty;
          const purchasePrice = Number(freshProd.purchase_price);

          db.prepare('UPDATE products SET quantity = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
            newQty,
            Number((newQty * purchasePrice).toFixed(2)),
            stamp.isoKarachi,
            pid
          );

          db.prepare(`
            INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
            VALUES (?, ?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            generateId(),
            pid,
            String(freshProd.name),
            -line.qty,
            prevQty,
            newQty,
            invoiceNumber,
            `Updated invoice ${invoiceNumber}`,
            req.user!.id,
            req.user!.name,
            stamp.txDate,
            stamp.txTime,
            stamp.isoKarachi
          );
        }
      }

      if (customerRow) {
        const freshCust = db.prepare('SELECT * FROM customers WHERE id = ?').get(String(customerRow.id)) as Record<string, unknown>;
        const prevDues = Number(freshCust.outstanding_dues);
        const newDues = Number((prevDues + remainingBalance).toFixed(2));
        db.prepare(`
          UPDATE customers SET
            total_purchases = total_purchases + ?,
            total_payments = total_payments + ?,
            outstanding_dues = ?,
            updated_at = ?
          WHERE id = ?
        `).run(finalPayable, amountReceived, newDues, stamp.isoKarachi, String(customerRow.id));

        if (amountReceived > 0) {
          const receiptNo = nextSequence('RCPT', 'payments', stamp.txYear);
          db.prepare(`
            INSERT INTO payments (
              id, receipt_number, tx_id, customer_id, customer_name, sale_id, invoice_number,
              amount, payment_method, previous_balance, new_balance, notes, employee_id, employee_name,
              tx_date, tx_time, tx_day, tx_month, tx_year, tx_day_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            generateId(),
            receiptNo,
            generateTxId('PAY'),
            String(customerRow.id),
            String(customerRow.name),
            saleId,
            invoiceNumber,
            amountReceived,
            paymentMethod === 'Partial Payment' ? 'Easypaisa' : paymentMethod,
            prevDues + finalPayable,
            newDues,
            `Updated invoice payment for ${invoiceNumber}`,
            req.user!.id,
            req.user!.name,
            stamp.txDate,
            stamp.txTime,
            stamp.txDay,
            stamp.txMonth,
            stamp.txYear,
            stamp.txDayName,
            stamp.isoKarachi
          );
        }
      }

      logAudit(
        'UPDATE_SALE',
        'sale',
        saleId,
        `Updated invoice ${invoiceNumber}: Payable ${finalPayable} PKR, Received ${amountReceived} PKR`,
        req.user!.id,
        req.user!.name
      );

      const sRow = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown>;
      const sItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
      return { ...sRow, items: sItems };
    });

    res.json(updatedSale);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update invoice.' });
  }
});

// Delete Invoice (Admin Only)
salesRouter.delete('/sales/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const saleId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }

  const retCnt = (db.prepare('SELECT COUNT(*) as cnt FROM returns WHERE sale_id = ?').get(saleId) as { cnt: number }).cnt;
  const excCnt = (db.prepare('SELECT COUNT(*) as cnt FROM exchanges WHERE sale_id = ?').get(saleId) as { cnt: number }).cnt;
  if (Number(retCnt) > 0 || Number(excCnt) > 0) {
    res.status(409).json({ error: 'Cannot delete an invoice that has linked returns or exchanges.' });
    return;
  }

  runInTransaction(() => {
    const stamp = getKarachiNow();
    const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId) as Record<string, unknown>[];
    for (const it of items) {
      if (it.product_id && Number(it.is_custom || 0) === 0) {
        const pid = String(it.product_id);
        const prod = db.prepare('SELECT quantity, purchase_price, name FROM products WHERE id = ?').get(pid) as
          | Record<string, unknown>
          | undefined;
        if (prod) {
          const prevQty = Number(prod.quantity);
          const nextQty = prevQty + Number(it.quantity);
          db.prepare('UPDATE products SET quantity = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
            nextQty,
            Number((nextQty * Number(prod.purchase_price)).toFixed(2)),
            stamp.isoKarachi,
            pid
          );
          db.prepare(`
            INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
            VALUES (?, ?, ?, 'adjustment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            generateId(),
            pid,
            String(prod.name),
            Number(it.quantity),
            prevQty,
            nextQty,
            String(existing.invoice_number),
            `Restored from deleted invoice ${String(existing.invoice_number)}`,
            req.user!.id,
            req.user!.name,
            stamp.txDate,
            stamp.txTime,
            stamp.isoKarachi
          );
        }
      }
    }

    if (existing.customer_id) {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(String(existing.customer_id)) as
        | Record<string, unknown>
        | undefined;
      if (cust) {
        db.prepare(`
          UPDATE customers SET
            total_purchases = MAX(0, total_purchases - ?),
            total_payments = MAX(0, total_payments - ?),
            outstanding_dues = MAX(0, outstanding_dues - ?),
            updated_at = ?
          WHERE id = ?
        `).run(
          Number(existing.final_payable),
          Number(existing.amount_received),
          Number(existing.remaining_balance),
          stamp.isoKarachi,
          String(cust.id)
        );
      }
    }

    db.prepare('DELETE FROM payments WHERE sale_id = ?').run(saleId);
    db.prepare('DELETE FROM discount_logs WHERE sale_id = ?').run(saleId);
    db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(saleId);
    db.prepare('DELETE FROM sales WHERE id = ?').run(saleId);

    logAudit(
      'DELETE_SALE',
      'sale',
      saleId,
      `Deleted invoice ${String(existing.invoice_number)} (${Number(existing.final_payable)} PKR)`,
      req.user!.id,
      req.user!.name
    );
  });

  res.json({ ok: true });
});

// Payments & Udhaar
salesRouter.get('/payments', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
  const year = req.query.year ? Number(req.query.year) : undefined;
  const range = resolveDateFilter(preset, startDate, endDate, year);

  let sql = 'SELECT * FROM payments WHERE 1=1';
  const params: (string | number)[] = [];
  if (search) {
    sql += ' AND (lower(receipt_number) LIKE ? OR lower(customer_name) LIKE ? OR lower(invoice_number) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (range.year) {
    sql += ' AND tx_year = ?';
    params.push(range.year);
  }
  if (range.startDate) {
    sql += ' AND tx_date >= ?';
    params.push(range.startDate);
  }
  if (range.endDate) {
    sql += ' AND tx_date <= ?';
    params.push(range.endDate);
  }
  sql += ' ORDER BY tx_date DESC, created_at DESC LIMIT 500';
  res.json(db.prepare(sql).all(...params));
});

salesRouter.post('/payments', requireAuth, (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const customerId = String(b.customer_id ?? '');
  const amount = Number(b.amount ?? 0);
  const paymentMethod = String(b.payment_method ?? 'Easypaisa');
  const idempotencyKey = typeof b.client_request_id === 'string' && b.client_request_id.trim() ? b.client_request_id.trim() : null;

  if (!customerId || amount <= 0) {
    res.status(400).json({ error: 'Customer and a positive payment amount are required.' });
    return;
  }
  if (paymentMethod !== 'Easypaisa') {
    res.status(400).json({ error: 'Only Easypaisa (03028808901 · Hassan Ayoub) is supported.' });
    return;
  }

  if (idempotencyKey) {
    const dup = db.prepare('SELECT * FROM payments WHERE idempotency_key = ?').get(idempotencyKey);
    if (dup) {
      res.json(dup);
      return;
    }
  }

  try {
    const receipt = runInTransaction(() => {
      const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as Record<string, unknown> | undefined;
      if (!customer) throw new Error('Customer not found.');

      const prevBalance = Number(customer.outstanding_dues);
      if (prevBalance <= 0) {
        throw new Error('This customer has zero outstanding Udhaar balance.');
      }
      if (amount > prevBalance) {
        throw new Error(`Payment (${amount} PKR) exceeds outstanding Udhaar (${prevBalance} PKR).`);
      }

      const newBalance = Math.max(0, Number((prevBalance - amount).toFixed(2)));
      const stamp = getStampForDate(typeof b.tx_date === 'string' ? b.tx_date : undefined);
      const paymentId = generateId();
      const receiptNumber = nextSequence('RCPT', 'payments', stamp.txYear);
      const txId = generateTxId('PAY');

      db.prepare('UPDATE customers SET total_payments = total_payments + ?, outstanding_dues = ?, updated_at = ? WHERE id = ?').run(
        amount,
        newBalance,
        stamp.isoKarachi,
        customerId
      );

      db.prepare(`
        INSERT INTO payments (
          id, receipt_number, tx_id, idempotency_key, customer_id, customer_name, sale_id, invoice_number,
          amount, payment_method, previous_balance, new_balance, notes, employee_id, employee_name,
          tx_date, tx_time, tx_day, tx_month, tx_year, tx_day_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        paymentId,
        receiptNumber,
        txId,
        idempotencyKey,
        customerId,
        String(customer.name),
        String(b.invoice_number ?? '').trim(),
        amount,
        paymentMethod,
        prevBalance,
        newBalance,
        String(b.notes ?? '').trim(),
        req.user!.id,
        req.user!.name,
        stamp.txDate,
        stamp.txTime,
        stamp.txDay,
        stamp.txMonth,
        stamp.txYear,
        stamp.txDayName,
        stamp.isoKarachi
      );

      logAudit(
        'RECEIVE_PAYMENT',
        'payment',
        paymentId,
        `Received ${amount} PKR from ${String(customer.name)} (${receiptNumber}), remaining Udhaar: ${newBalance} PKR`,
        req.user!.id,
        req.user!.name
      );

      return db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
    });

    res.status(201).json(receipt);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to record payment.' });
  }
});

// Returns
salesRouter.get('/returns', requireAuth, (req, res) => {
  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
  const year = req.query.year ? Number(req.query.year) : undefined;
  const range = resolveDateFilter(preset, startDate, endDate, year);

  let sql = 'SELECT * FROM returns WHERE 1=1';
  const params: (string | number)[] = [];
  if (range.year) {
    sql += ' AND tx_year = ?';
    params.push(range.year);
  }
  if (range.startDate) {
    sql += ' AND tx_date >= ?';
    params.push(range.startDate);
  }
  if (range.endDate) {
    sql += ' AND tx_date <= ?';
    params.push(range.endDate);
  }
  sql += ' ORDER BY tx_date DESC, created_at DESC LIMIT 500';
  res.json(db.prepare(sql).all(...params));
});

salesRouter.post('/returns', requireAuth, requirePermission('canProcessReturns'), (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const saleId = String(b.sale_id ?? '');
  const saleItemId = String(b.sale_item_id ?? '');
  const qty = Math.floor(Number(b.quantity ?? 0));
  const condition = b.condition === 'damaged' ? 'damaged' : 'resalable';
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';

  if (!saleId || !saleItemId || qty <= 0 || !reason) {
    res.status(400).json({ error: 'Original invoice, product item, positive quantity, and return reason are required.' });
    return;
  }

  try {
    const ret = runInTransaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown> | undefined;
      const item = db.prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?').get(saleItemId, saleId) as
        | Record<string, unknown>
        | undefined;
      if (!sale || !item) throw new Error('Original invoice or product line item not found.');
      if (!item.product_id) throw new Error('Custom non-inventory line items cannot be restocked through returns.');

      const availableToReturn =
        Number(item.quantity) - Number(item.returned_quantity) - Number(item.exchanged_quantity);
      if (qty > availableToReturn) {
        throw new Error(`Cannot return ${qty} units. Only ${availableToReturn} unit(s) remain eligible for return/exchange.`);
      }

      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(String(item.product_id)) as Record<string, unknown>;
      const stamp = getStampForDate(typeof b.tx_date === 'string' ? b.tx_date : undefined);
      const returnId = generateId();
      const returnNumber = nextSequence('RET', 'returns', stamp.txYear);
      const txId = generateTxId('RET');
      const refundAmount = Number((Number(item.unit_final_price) * qty).toFixed(2));
      const unitCost = Number(item.purchase_price);

      db.prepare('UPDATE sale_items SET returned_quantity = returned_quantity + ? WHERE id = ?').run(qty, saleItemId);

      let restocked = 0;
      const prevStock = Number(product.quantity);
      if (condition === 'resalable') {
        restocked = 1;
        const nextStock = prevStock + qty;
        db.prepare('UPDATE products SET quantity = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
          nextStock,
          Number((nextStock * Number(product.purchase_price)).toFixed(2)),
          stamp.isoKarachi,
          String(product.id)
        );
        db.prepare(`
          INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
          VALUES (?, ?, ?, 'return_restock', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          String(product.id),
          String(product.name),
          qty,
          prevStock,
          nextStock,
          returnNumber,
          `Resalable return from ${String(sale.invoice_number)}: ${reason}`,
          req.user!.id,
          req.user!.name,
          stamp.txDate,
          stamp.txTime,
          stamp.isoKarachi
        );
      } else {
        db.prepare(`
          INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
          VALUES (?, ?, ?, 'return_damaged', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          String(product.id),
          String(product.name),
          prevStock,
          prevStock,
          returnNumber,
          `Damaged return from ${String(sale.invoice_number)} (${qty} pcs not restocked): ${reason}`,
          req.user!.id,
          req.user!.name,
          stamp.txDate,
          stamp.txTime,
          stamp.isoKarachi
        );
      }

      if (sale.customer_id) {
        const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(String(sale.customer_id)) as
          | Record<string, unknown>
          | undefined;
        if (cust) {
          const dues = Number(cust.outstanding_dues);
          const duesReduction = Math.min(dues, refundAmount);
          const newDues = Number((dues - duesReduction).toFixed(2));
          db.prepare('UPDATE customers SET outstanding_dues = ?, updated_at = ? WHERE id = ?').run(
            newDues,
            stamp.isoKarachi,
            String(cust.id)
          );
        }
      }

      db.prepare(`
        INSERT INTO returns (
          id, return_number, tx_id, sale_id, invoice_number, sale_item_id, product_id, product_name,
          color, size, customer_id, customer_name, quantity, condition, refund_amount, unit_cost,
          reason, restocked, employee_id, employee_name, tx_date, tx_time, tx_day, tx_month, tx_year, tx_day_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        returnId,
        returnNumber,
        txId,
        saleId,
        String(sale.invoice_number),
        saleItemId,
        String(item.product_id),
        String(item.product_name),
        String(item.color ?? ''),
        String(item.size ?? ''),
        sale.customer_id ? String(sale.customer_id) : null,
        String(sale.customer_name),
        qty,
        condition,
        refundAmount,
        unitCost,
        reason,
        restocked,
        req.user!.id,
        req.user!.name,
        stamp.txDate,
        stamp.txTime,
        stamp.txDay,
        stamp.txMonth,
        stamp.txYear,
        stamp.txDayName,
        stamp.isoKarachi
      );

      logAudit(
        'CREATE_RETURN',
        'return',
        returnId,
        `Return ${returnNumber} for ${String(sale.invoice_number)}: ${qty}x ${String(item.product_name)} (${condition}), Refund ${refundAmount} PKR`,
        req.user!.id,
        req.user!.name
      );

      return db.prepare('SELECT * FROM returns WHERE id = ?').get(returnId);
    });

    res.status(201).json(ret);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to process return.' });
  }
});

// Exchanges
salesRouter.get('/exchanges', requireAuth, (req, res) => {
  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
  const year = req.query.year ? Number(req.query.year) : undefined;
  const range = resolveDateFilter(preset, startDate, endDate, year);

  let sql = 'SELECT * FROM exchanges WHERE 1=1';
  const params: (string | number)[] = [];
  if (range.year) {
    sql += ' AND tx_year = ?';
    params.push(range.year);
  }
  if (range.startDate) {
    sql += ' AND tx_date >= ?';
    params.push(range.startDate);
  }
  if (range.endDate) {
    sql += ' AND tx_date <= ?';
    params.push(range.endDate);
  }
  sql += ' ORDER BY tx_date DESC, created_at DESC LIMIT 500';
  res.json(db.prepare(sql).all(...params));
});

salesRouter.post('/exchanges', requireAuth, requirePermission('canProcessReturns'), (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const saleId = String(b.sale_id ?? '');
  const saleItemId = String(b.sale_item_id ?? '');
  const origQty = Math.floor(Number(b.original_quantity ?? 1));
  const replProductId = String(b.replacement_product_id ?? '');
  const replQty = Math.floor(Number(b.replacement_quantity ?? 1));
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  const paymentMethod = String(b.payment_method ?? 'Easypaisa');

  if (!saleId || !saleItemId || !replProductId || origQty <= 0 || replQty <= 0 || !reason) {
    res.status(400).json({ error: 'Original invoice item, replacement product, quantities, and reason are required.' });
    return;
  }
  if (paymentMethod !== 'Easypaisa') {
    res.status(400).json({ error: 'Only Easypaisa (03028808901 · Hassan Ayoub) is supported.' });
    return;
  }

  try {
    const exchange = runInTransaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown> | undefined;
      const item = db.prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?').get(saleItemId, saleId) as
        | Record<string, unknown>
        | undefined;
      if (!sale || !item) throw new Error('Original invoice or item not found.');
      if (!item.product_id) throw new Error('Custom non-inventory line items cannot be exchanged against inventory.');

      const availableToExchange =
        Number(item.quantity) - Number(item.returned_quantity) - Number(item.exchanged_quantity);
      if (origQty > availableToExchange) {
        throw new Error(`Only ${availableToExchange} unit(s) remain available to exchange on this invoice.`);
      }

      const origProduct = db.prepare('SELECT * FROM products WHERE id = ?').get(String(item.product_id)) as Record<string, unknown>;
      const replProduct = db.prepare('SELECT * FROM products WHERE id = ?').get(replProductId) as Record<string, unknown> | undefined;
      if (!replProduct) throw new Error('Replacement product not found.');

      if (String(origProduct.id) !== String(replProduct.id) && Number(replProduct.quantity) < replQty) {
        throw new Error(`Insufficient replacement stock for ${String(replProduct.name)} (Available: ${Number(replProduct.quantity)}).`);
      }

      const stamp = getStampForDate(typeof b.tx_date === 'string' ? b.tx_date : undefined);
      const origUnitPrice = Number(item.unit_final_price);
      const replUnitPrice = Number(replProduct.final_selling_price);
      const origTotal = Number((origUnitPrice * origQty).toFixed(2));
      const replTotal = Number((replUnitPrice * replQty).toFixed(2));
      const priceDiff = Number((replTotal - origTotal).toFixed(2));
      const paymentCollected = priceDiff > 0 ? priceDiff : 0;
      const refundIssued = priceDiff < 0 ? Math.abs(priceDiff) : 0;

      db.prepare('UPDATE sale_items SET exchanged_quantity = exchanged_quantity + ? WHERE id = ?').run(origQty, saleItemId);

      const origPrev = Number(origProduct.quantity);
      const origNext = origPrev + origQty;
      db.prepare('UPDATE products SET quantity = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
        origNext,
        Number((origNext * Number(origProduct.purchase_price)).toFixed(2)),
        stamp.isoKarachi,
        String(origProduct.id)
      );

      const replFresh = db.prepare('SELECT * FROM products WHERE id = ?').get(replProductId) as Record<string, unknown>;
      const replPrev = Number(replFresh.quantity);
      if (replPrev < replQty) throw new Error(`Insufficient stock for ${String(replFresh.name)}.`);
      const replNext = replPrev - replQty;
      db.prepare('UPDATE products SET quantity = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
        replNext,
        Number((replNext * Number(replFresh.purchase_price)).toFixed(2)),
        stamp.isoKarachi,
        replProductId
      );

      const exchangeId = generateId();
      const exchangeNumber = nextSequence('EXC', 'exchanges', stamp.txYear);
      const txId = generateTxId('EXC');

      db.prepare(`
        INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
        VALUES (?, ?, ?, 'exchange_in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateId(),
        String(origProduct.id),
        String(origProduct.name),
        origQty,
        origPrev,
        origNext,
        exchangeNumber,
        `Returned in exchange (${String(sale.invoice_number)})`,
        req.user!.id,
        req.user!.name,
        stamp.txDate,
        stamp.txTime,
        stamp.isoKarachi
      );

      db.prepare(`
        INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
        VALUES (?, ?, ?, 'exchange_out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateId(),
        replProductId,
        String(replFresh.name),
        -replQty,
        replPrev,
        replNext,
        exchangeNumber,
        `Issued as replacement (${String(sale.invoice_number)})`,
        req.user!.id,
        req.user!.name,
        stamp.txDate,
        stamp.txTime,
        stamp.isoKarachi
      );

      db.prepare(`
        INSERT INTO exchanges (
          id, exchange_number, tx_id, sale_id, invoice_number, sale_item_id,
          original_product_id, original_product_name, original_quantity, original_unit_price,
          replacement_product_id, replacement_product_name, replacement_quantity, replacement_unit_price,
          price_difference, payment_collected, refund_issued, payment_method, customer_id, customer_name,
          reason, employee_id, employee_name, tx_date, tx_time, tx_day, tx_month, tx_year, tx_day_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        exchangeId,
        exchangeNumber,
        txId,
        saleId,
        String(sale.invoice_number),
        saleItemId,
        String(origProduct.id),
        String(origProduct.name),
        origQty,
        origUnitPrice,
        replProductId,
        String(replFresh.name),
        replQty,
        replUnitPrice,
        priceDiff,
        paymentCollected,
        refundIssued,
        paymentMethod,
        sale.customer_id ? String(sale.customer_id) : null,
        String(sale.customer_name),
        reason,
        req.user!.id,
        req.user!.name,
        stamp.txDate,
        stamp.txTime,
        stamp.txDay,
        stamp.txMonth,
        stamp.txYear,
        stamp.txDayName,
        stamp.isoKarachi
      );

      logAudit(
        'CREATE_EXCHANGE',
        'exchange',
        exchangeId,
        `Exchange ${exchangeNumber}: ${origQty}x ${String(origProduct.name)} -> ${replQty}x ${String(replFresh.name)}, diff ${priceDiff} PKR`,
        req.user!.id,
        req.user!.name
      );

      return db.prepare('SELECT * FROM exchanges WHERE id = ?').get(exchangeId);
    });

    res.status(201).json(exchange);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to process exchange.' });
  }
});
