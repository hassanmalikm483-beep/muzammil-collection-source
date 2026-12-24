import { Router } from 'express';
import { db, logAudit, runInTransaction } from '../db.ts';
import { requireAdmin, requireAuth, requirePermission, type AuthenticatedRequest } from '../auth.ts';
import { generateId, generateTxId, getKarachiNow, getStampForDate, resolveDateFilter } from '../time.ts';

export const inventoryRouter = Router();

function resolveBrand(brandId?: unknown, brandName?: unknown, now?: string): { brandId: string; brandName: string } {
  const cleanId = typeof brandId === 'string' ? brandId.trim() : '';
  const cleanName = typeof brandName === 'string' ? brandName.trim() : '';
  if (cleanId) {
    const byId = db.prepare('SELECT id, name FROM brands WHERE id = ?').get(cleanId) as { id: string; name: string } | undefined;
    if (byId) return { brandId: byId.id, brandName: byId.name };
  }
  if (cleanName) {
    const byName = db.prepare('SELECT id, name FROM brands WHERE lower(name) = lower(?)').get(cleanName) as
      | { id: string; name: string }
      | undefined;
    if (byName) return { brandId: byName.id, brandName: byName.name };
    const newId = generateId();
    const ts = now || getKarachiNow().isoKarachi;
    db.prepare('INSERT INTO brands (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      newId,
      cleanName,
      '',
      ts,
      ts
    );
    return { brandId: newId, brandName: cleanName };
  }
  return { brandId: '', brandName: '' };
}

export function computeSellingPrices(
  regularPrice: number,
  discountType: string,
  discountAmount: number
): { discountType: 'none' | 'percentage' | 'fixed'; discountAmount: number; finalPrice: number } {
  const reg = Math.max(0, Number(regularPrice) || 0);
  const amt = Math.max(0, Number(discountAmount) || 0);
  if (discountType === 'percentage') {
    const pct = Math.min(100, amt);
    const finalPrice = Math.max(0, Number((reg - (reg * pct) / 100).toFixed(2)));
    return { discountType: 'percentage', discountAmount: pct, finalPrice };
  }
  if (discountType === 'fixed') {
    const fixed = Math.min(reg, amt);
    const finalPrice = Math.max(0, Number((reg - fixed).toFixed(2)));
    return { discountType: 'fixed', discountAmount: fixed, finalPrice };
  }
  return { discountType: 'none', discountAmount: 0, finalPrice: reg };
}

function nextCode(prefix: string, table: string, col: string): string {
  const row = db.prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get() as { cnt: number };
  const num = Number(row.cnt) + 1;
  return `${prefix}-${String(num).padStart(5, '0')}`;
}

// Categories
inventoryRouter.get('/categories', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM categories ORDER BY name ASC').all();
  res.json(rows);
});

inventoryRouter.post('/categories', requireAuth, requirePermission('canManageStock'), (req: AuthenticatedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Category name is required.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM categories WHERE lower(name) = lower(?)').get(name);
  if (existing) {
    res.status(409).json({ error: 'Category already exists.' });
    return;
  }
  const id = generateId();
  const now = getKarachiNow().isoKarachi;
  db.prepare('INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)').run(
    id,
    name,
    description,
    now
  );
  logAudit('CREATE_CATEGORY', 'category', id, `Created category ${name}`, req.user!.id, req.user!.name);
  res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
});

// Brands
inventoryRouter.get('/brands', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  let sql = `
    SELECT b.*,
           (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id OR (b.name != '' AND lower(p.brand_name) = lower(b.name))) as product_count
    FROM brands b
    WHERE 1=1
  `;
  const params: string[] = [];
  if (search) {
    sql += ' AND (lower(b.name) LIKE ? OR lower(b.description) LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY b.name ASC';
  res.json(db.prepare(sql).all(...params));
});

inventoryRouter.post('/brands', requireAuth, requirePermission('canManageStock'), (req: AuthenticatedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Brand name is required.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM brands WHERE lower(name) = lower(?)').get(name);
  if (existing) {
    res.status(409).json({ error: 'Brand already exists.' });
    return;
  }
  const id = generateId();
  const now = getKarachiNow().isoKarachi;
  db.prepare('INSERT INTO brands (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    name,
    description,
    now,
    now
  );
  logAudit('CREATE_BRAND', 'brand', id, `Created brand ${name}`, req.user!.id, req.user!.name);
  res.status(201).json(db.prepare('SELECT * FROM brands WHERE id = ?').get(id));
});

inventoryRouter.put('/brands/:id', requireAuth, requirePermission('canManageStock'), (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM brands WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Brand not found.' });
    return;
  }
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name);
  const description = req.body?.description !== undefined ? String(req.body.description).trim() : String(existing.description || '');
  const conflict = db.prepare('SELECT id FROM brands WHERE lower(name) = lower(?) AND id != ?').get(name, id);
  if (conflict) {
    res.status(409).json({ error: 'Another brand with this name already exists.' });
    return;
  }
  const now = getKarachiNow().isoKarachi;
  runInTransaction(() => {
    db.prepare('UPDATE brands SET name = ?, description = ?, updated_at = ? WHERE id = ?').run(name, description, now, id);
    db.prepare('UPDATE products SET brand_name = ? WHERE brand_id = ? OR lower(brand_name) = lower(?)').run(
      name,
      id,
      String(existing.name)
    );
    logAudit('UPDATE_BRAND', 'brand', id, `Updated brand ${String(existing.name)} -> ${name}`, req.user!.id, req.user!.name);
  });
  res.json(db.prepare('SELECT * FROM brands WHERE id = ?').get(id));
});

inventoryRouter.delete('/brands/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM brands WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Brand not found.' });
    return;
  }
  runInTransaction(() => {
    db.prepare("UPDATE products SET brand_id = '', brand_name = '' WHERE brand_id = ? OR lower(brand_name) = lower(?)").run(
      id,
      String(existing.name)
    );
    db.prepare('DELETE FROM brands WHERE id = ?').run(id);
    logAudit('DELETE_BRAND', 'brand', id, `Deleted brand ${String(existing.name)}`, req.user!.id, req.user!.name);
  });
  res.json({ ok: true });
});

// Products
inventoryRouter.get('/products', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const brand = typeof req.query.brand === 'string' ? req.query.brand.trim() : '';
  const color = typeof req.query.color === 'string' ? req.query.color.trim() : '';
  const size = typeof req.query.size === 'string' ? req.query.size.trim() : '';
  const lowStock = req.query.lowStock === 'true';

  let sql = 'SELECT * FROM products WHERE 1=1';
  const params: (string | number)[] = [];

  if (search) {
    sql += ` AND (lower(name) LIKE ? OR lower(product_code) LIKE ? OR lower(barcode) LIKE ? OR lower(serial_number) LIKE ? OR lower(quality) LIKE ? OR lower(brand_name) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like);
  }
  if (category) {
    sql += ' AND category = ?';
    params.push(category);
  }
  if (brand) {
    sql += ' AND lower(brand_name) = lower(?)';
    params.push(brand);
  }
  if (color) {
    sql += ' AND lower(color) = lower(?)';
    params.push(color);
  }
  if (size) {
    sql += ' AND lower(size) = lower(?)';
    params.push(size);
  }
  if (lowStock) {
    sql += ' AND quantity <= min_stock_level';
  }
  sql += ' ORDER BY created_at DESC';

  const rows = db.prepare(sql).all(...params);
  res.json(rows);
});

inventoryRouter.get('/products/:id', requireAuth, (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(String(req.params.id));
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  const movements = db
    .prepare('SELECT * FROM stock_movements WHERE product_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(String(req.params.id));
  res.json({ product, movements });
});

inventoryRouter.post('/products', requireAuth, requirePermission('canManageStock'), (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const category = typeof b.category === 'string' ? b.category.trim() : '';
  if (!name || !category) {
    res.status(400).json({ error: 'Product name and category are required.' });
    return;
  }
  const qty = Math.floor(Number(b.quantity ?? 0));
  const minStock = Math.floor(Number(b.min_stock_level ?? 5));
  const purchasePrice = Number(b.purchase_price ?? 0);
  const regularPrice = Number(b.regular_selling_price ?? 0);

  if (qty < 0 || minStock < 0 || purchasePrice < 0 || regularPrice < 0) {
    res.status(400).json({ error: 'Quantities and prices cannot be negative.' });
    return;
  }

  const pricing = computeSellingPrices(regularPrice, String(b.discount_type ?? 'none'), Number(b.discount_amount ?? 0));

  try {
    const product = runInTransaction(() => {
      const id = generateId();
      const stamp = getKarachiNow();
      const serial =
        typeof b.serial_number === 'string' && b.serial_number.trim()
          ? b.serial_number.trim()
          : nextCode('SN', 'products', 'serial_number');
      const productCode =
        typeof b.product_code === 'string' && b.product_code.trim()
          ? b.product_code.trim().toUpperCase()
          : nextCode('MC', 'products', 'product_code');
      const barcode =
        typeof b.barcode === 'string' && b.barcode.trim()
          ? b.barcode.trim()
          : `896${Date.now().toString().slice(-9)}`;

      const totalPurchaseVal = Number((qty * purchasePrice).toFixed(2));

      db.prepare('INSERT OR IGNORE INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)').run(
        generateId(),
        category,
        '',
        stamp.isoKarachi
      );

      const brand = resolveBrand(b.brand_id, b.brand_name, stamp.isoKarachi);

      db.prepare(`
        INSERT INTO products (
          id, serial_number, name, category, brand_id, brand_name, quality, product_code, barcode, color, size,
          quantity, min_stock_level, purchase_price, regular_selling_price,
          discount_type, discount_amount, discounted_selling_price, final_selling_price,
          total_purchase_value, image_url, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        serial,
        name,
        category,
        brand.brandId,
        brand.brandName,
        String(b.quality ?? '').trim(),
        productCode,
        barcode,
        String(b.color ?? '').trim(),
        String(b.size ?? '').trim(),
        qty,
        minStock,
        purchasePrice,
        regularPrice,
        pricing.discountType,
        pricing.discountAmount,
        pricing.finalPrice,
        pricing.finalPrice,
        totalPurchaseVal,
        String(b.image_url ?? '').trim(),
        req.user!.name,
        stamp.isoKarachi,
        stamp.isoKarachi
      );

      if (qty > 0) {
        db.prepare(`
          INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
          VALUES (?, ?, ?, 'initial', ?, 0, ?, ?, 'Initial stock added', ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          id,
          name,
          qty,
          qty,
          productCode,
          req.user!.id,
          req.user!.name,
          stamp.txDate,
          stamp.txTime,
          stamp.isoKarachi
        );
      }

      logAudit('CREATE_PRODUCT', 'product', id, `Added product ${name} (${productCode}), qty: ${qty}`, req.user!.id, req.user!.name);
      return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    });

    res.status(201).json(product);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create product.' });
  }
});

inventoryRouter.put('/products/:id', requireAuth, requirePermission('canManageStock'), (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const b = req.body ?? {};
  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim() : String(existing.name);
  const category = typeof b.category === 'string' && b.category.trim() ? b.category.trim() : String(existing.category);
  const qty = b.quantity !== undefined ? Math.floor(Number(b.quantity)) : Number(existing.quantity);
  const minStock = b.min_stock_level !== undefined ? Math.floor(Number(b.min_stock_level)) : Number(existing.min_stock_level);
  const purchasePrice = b.purchase_price !== undefined ? Number(b.purchase_price) : Number(existing.purchase_price);
  const regularPrice = b.regular_selling_price !== undefined ? Number(b.regular_selling_price) : Number(existing.regular_selling_price);

  if (qty < 0 || minStock < 0 || purchasePrice < 0 || regularPrice < 0) {
    res.status(400).json({ error: 'Negative stock or negative prices are not allowed.' });
    return;
  }

  const dType = b.discount_type !== undefined ? String(b.discount_type) : String(existing.discount_type);
  const dAmt = b.discount_amount !== undefined ? Number(b.discount_amount) : Number(existing.discount_amount);
  const pricing = computeSellingPrices(regularPrice, dType, dAmt);

  try {
    const updated = runInTransaction(() => {
      const stamp = getKarachiNow();
      const prevQty = Number(existing.quantity);
      const qtyDelta = qty - prevQty;
      const totalPurchaseVal = Number((qty * purchasePrice).toFixed(2));

      db.prepare('INSERT OR IGNORE INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)').run(
        generateId(),
        category,
        '',
        stamp.isoKarachi
      );

      const brand =
        b.brand_id !== undefined || b.brand_name !== undefined
          ? resolveBrand(b.brand_id, b.brand_name, stamp.isoKarachi)
          : { brandId: String(existing.brand_id || ''), brandName: String(existing.brand_name || '') };

      db.prepare(`
        UPDATE products SET
          serial_number = ?, name = ?, category = ?, brand_id = ?, brand_name = ?, quality = ?, product_code = ?, barcode = ?,
          color = ?, size = ?, quantity = ?, min_stock_level = ?, purchase_price = ?,
          regular_selling_price = ?, discount_type = ?, discount_amount = ?,
          discounted_selling_price = ?, final_selling_price = ?, total_purchase_value = ?,
          image_url = ?, updated_at = ?
        WHERE id = ?
      `).run(
        typeof b.serial_number === 'string' && b.serial_number.trim() ? b.serial_number.trim() : String(existing.serial_number),
        name,
        category,
        brand.brandId,
        brand.brandName,
        b.quality !== undefined ? String(b.quality).trim() : String(existing.quality || ''),
        typeof b.product_code === 'string' && b.product_code.trim() ? b.product_code.trim().toUpperCase() : String(existing.product_code),
        typeof b.barcode === 'string' && b.barcode.trim() ? b.barcode.trim() : String(existing.barcode),
        b.color !== undefined ? String(b.color).trim() : String(existing.color || ''),
        b.size !== undefined ? String(b.size).trim() : String(existing.size || ''),
        qty,
        minStock,
        purchasePrice,
        regularPrice,
        pricing.discountType,
        pricing.discountAmount,
        pricing.finalPrice,
        pricing.finalPrice,
        totalPurchaseVal,
        b.image_url !== undefined ? String(b.image_url).trim() : String(existing.image_url || ''),
        stamp.isoKarachi,
        id
      );

      if (qtyDelta !== 0) {
        db.prepare(`
          INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
          VALUES (?, ?, ?, 'adjustment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          id,
          name,
          qtyDelta,
          prevQty,
          qty,
          String(existing.product_code),
          typeof b.adjustment_note === 'string' && b.adjustment_note.trim() ? b.adjustment_note.trim() : 'Manual stock edit',
          req.user!.id,
          req.user!.name,
          stamp.txDate,
          stamp.txTime,
          stamp.isoKarachi
        );
      }

      logAudit('UPDATE_PRODUCT', 'product', id, `Updated product ${name}, qty ${prevQty} -> ${qty}`, req.user!.id, req.user!.name);
      return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    });

    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update product.' });
  }
});

inventoryRouter.delete('/products/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  const usedInSales = db.prepare('SELECT COUNT(*) as cnt FROM sale_items WHERE product_id = ?').get(id) as { cnt: number };
  const usedInPurchases = db.prepare('SELECT COUNT(*) as cnt FROM purchase_items WHERE product_id = ?').get(id) as { cnt: number };
  if (Number(usedInSales.cnt) > 0 || Number(usedInPurchases.cnt) > 0) {
    res.status(409).json({
      error: 'Cannot delete a product that has sales or purchase history. Adjust stock to 0 instead.',
    });
    return;
  }

  runInTransaction(() => {
    db.prepare('DELETE FROM stock_movements WHERE product_id = ?').run(id);
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    logAudit('DELETE_PRODUCT', 'product', id, `Deleted product ${String(existing.name)}`, req.user!.id, req.user!.name);
  });
  res.json({ ok: true });
});

// Suppliers
inventoryRouter.get('/suppliers', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  if (search) {
    const rows = db
      .prepare('SELECT * FROM suppliers WHERE lower(name) LIKE ? OR lower(phone) LIKE ? ORDER BY name ASC')
      .all(`%${search}%`, `%${search}%`);
    res.json(rows);
    return;
  }
  res.json(db.prepare('SELECT * FROM suppliers ORDER BY created_at DESC').all());
});

inventoryRouter.post('/suppliers', requireAuth, requirePermission('canManagePurchases'), (req: AuthenticatedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Supplier name is required.' });
    return;
  }
  const existing = db.prepare('SELECT * FROM suppliers WHERE lower(name) = lower(?)').get(name);
  if (existing) {
    res.status(409).json({ error: 'Supplier with this name already exists.' });
    return;
  }
  const id = generateId();
  const now = getKarachiNow().isoKarachi;
  db.prepare('INSERT INTO suppliers (id, name, phone, address, notes, total_supplied, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)').run(
    id,
    name,
    String(req.body?.phone ?? '').trim(),
    String(req.body?.address ?? '').trim(),
    String(req.body?.notes ?? '').trim(),
    now,
    now
  );
  logAudit('CREATE_SUPPLIER', 'supplier', id, `Added supplier ${name}`, req.user!.id, req.user!.name);
  res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
});

inventoryRouter.put('/suppliers/:id', requireAuth, requirePermission('canManagePurchases'), (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  const now = getKarachiNow().isoKarachi;
  db.prepare('UPDATE suppliers SET name = ?, phone = ?, address = ?, notes = ?, updated_at = ? WHERE id = ?').run(
    typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name),
    req.body?.phone !== undefined ? String(req.body.phone).trim() : String(existing.phone || ''),
    req.body?.address !== undefined ? String(req.body.address).trim() : String(existing.address || ''),
    req.body?.notes !== undefined ? String(req.body.notes).trim() : String(existing.notes || ''),
    now,
    id
  );
  logAudit('UPDATE_SUPPLIER', 'supplier', id, `Updated supplier ${String(existing.name)}`, req.user!.id, req.user!.name);
  res.json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
});

// Purchases (New Stock & Purchase Management)
inventoryRouter.get('/purchases', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const rawStart = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const rawEnd = typeof req.query.endDate === 'string' ? req.query.endDate : '';
  const rawYear = req.query.year ? Number(req.query.year) : undefined;
  const range = resolveDateFilter(preset, rawStart, rawEnd, rawYear);

  let sql = 'SELECT * FROM purchases WHERE 1=1';
  const params: (string | number)[] = [];
  if (search) {
    sql += ' AND (lower(purchase_number) LIKE ? OR lower(supplier_name) LIKE ? OR lower(employee_name) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (range.year) {
    sql += ' AND tx_year = ?';
    params.push(range.year);
  }
  if (range.startDate) {
    sql += ' AND purchase_date >= ?';
    params.push(range.startDate);
  }
  if (range.endDate) {
    sql += ' AND purchase_date <= ?';
    params.push(range.endDate);
  }
  sql += ' ORDER BY purchase_date DESC, created_at DESC';
  const purchases = db.prepare(sql).all(...params) as Record<string, unknown>[];
  const itemStmt = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?');
  const enriched = purchases.map((p) => ({
    ...p,
    items: itemStmt.all(String(p.id)),
  }));
  res.json(enriched);
});

inventoryRouter.post('/purchases', requireAuth, requirePermission('canManagePurchases'), (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const supplierName = typeof b.supplier_name === 'string' ? b.supplier_name.trim() : '';
  const items = Array.isArray(b.items) ? b.items : [];
  const requestedDate = typeof b.purchase_date === 'string' ? b.purchase_date.trim() : '';

  if (!supplierName || items.length === 0) {
    res.status(400).json({ error: 'Supplier name and at least one purchase item are required.' });
    return;
  }

  try {
    const created = runInTransaction(() => {
      const stamp = getStampForDate(requestedDate);
      const purchaseDate = stamp.txDate;

      let supplierRow = db
        .prepare('SELECT * FROM suppliers WHERE lower(name) = lower(?)')
        .get(supplierName) as Record<string, unknown> | undefined;
      let supplierId: string;
      if (!supplierRow) {
        supplierId = generateId();
        db.prepare('INSERT INTO suppliers (id, name, phone, address, notes, total_supplied, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)').run(
          supplierId,
          supplierName,
          String(b.supplier_phone ?? '').trim(),
          '',
          '',
          stamp.isoKarachi,
          stamp.isoKarachi
        );
      } else {
        supplierId = String(supplierRow.id);
      }

      const purchaseId = generateId();
      const purchaseNumber = nextCode('PUR', 'purchases', 'purchase_number');
      const txId = generateTxId('PUR');
      let totalQty = 0;
      let totalAmount = 0;

      db.prepare(`
        INSERT INTO purchases (id, purchase_number, tx_id, supplier_id, supplier_name, total_quantity, total_amount, notes, purchase_date, tx_time, tx_day, tx_month, tx_year, tx_day_name, employee_id, employee_name, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        purchaseId,
        purchaseNumber,
        txId,
        supplierId,
        supplierName,
        String(b.notes ?? '').trim(),
        purchaseDate,
        stamp.txTime,
        stamp.txDay,
        stamp.txMonth,
        stamp.txYear,
        stamp.txDayName,
        req.user!.id,
        req.user!.name,
        stamp.isoKarachi,
        stamp.isoKarachi
      );

      for (const rawItem of items) {
        const qty = Math.floor(Number(rawItem.quantity));
        const purchasePrice = Number(rawItem.purchase_price);
        const regularPrice = Number(rawItem.regular_selling_price);
        if (!qty || qty <= 0 || purchasePrice < 0 || regularPrice < 0) {
          throw new Error('Each purchase item must have positive quantity and non-negative prices.');
        }
        const productName = String(rawItem.product_name ?? '').trim();
        const category = String(rawItem.category ?? '').trim() || 'General';
        const quality = String(rawItem.quality ?? '').trim();
        const color = String(rawItem.color ?? '').trim();
        const size = String(rawItem.size ?? '').trim();
        const offerStatus = ['active', 'inactive', 'scheduled'].includes(String(rawItem.offer_status))
          ? String(rawItem.offer_status)
          : 'active';
        const pricing = computeSellingPrices(
          regularPrice,
          offerStatus === 'active' ? String(rawItem.discount_type ?? 'none') : 'none',
          offerStatus === 'active' ? Number(rawItem.discount_amount ?? 0) : 0
        );
        const scheduledPricing = computeSellingPrices(
          regularPrice,
          String(rawItem.discount_type ?? 'none'),
          Number(rawItem.discount_amount ?? 0)
        );

        db.prepare('INSERT OR IGNORE INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)').run(
          generateId(),
          category,
          '',
          stamp.isoKarachi
        );

        let productRow: Record<string, unknown> | undefined;
        if (rawItem.product_id) {
          productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(String(rawItem.product_id)) as
            | Record<string, unknown>
            | undefined;
        } else if (productName) {
          productRow = db
            .prepare(
              'SELECT * FROM products WHERE lower(name) = lower(?) AND lower(color) = lower(?) AND lower(size) = lower(?) AND lower(quality) = lower(?) LIMIT 1'
            )
            .get(productName, color, size, quality) as Record<string, unknown> | undefined;
        }

        const brand = resolveBrand(rawItem.brand_id, rawItem.brand_name, stamp.isoKarachi);

        let productId: string;
        let finalProductName: string;
        if (productRow) {
          productId = String(productRow.id);
          finalProductName = String(productRow.name);
          const prevQty = Number(productRow.quantity);
          const newQty = prevQty + qty;
          const newPurchaseVal = Number((newQty * purchasePrice).toFixed(2));
          const effBrandId = brand.brandId || String(productRow.brand_id || '');
          const effBrandName = brand.brandName || String(productRow.brand_name || '');
          db.prepare(`
            UPDATE products SET
              brand_id = ?, brand_name = ?,
              quantity = ?, purchase_price = ?, regular_selling_price = ?,
              discount_type = ?, discount_amount = ?, discounted_selling_price = ?, final_selling_price = ?,
              total_purchase_value = ?, updated_at = ?
            WHERE id = ?
          `).run(
            effBrandId,
            effBrandName,
            newQty,
            purchasePrice,
            regularPrice,
            pricing.discountType,
            pricing.discountAmount,
            pricing.finalPrice,
            pricing.finalPrice,
            newPurchaseVal,
            stamp.isoKarachi,
            productId
          );

          db.prepare(`
            INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
            VALUES (?, ?, ?, 'purchase', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            generateId(),
            productId,
            finalProductName,
            qty,
            prevQty,
            newQty,
            purchaseNumber,
            `Stock purchased from ${supplierName}`,
            req.user!.id,
            req.user!.name,
            stamp.txDate,
            stamp.txTime,
            stamp.isoKarachi
          );
        } else {
          if (!productName) throw new Error('Product name is required for new products.');
          productId = generateId();
          finalProductName = productName;
          const serial = nextCode('SN', 'products', 'serial_number');
          const productCode =
            typeof rawItem.product_code === 'string' && rawItem.product_code.trim()
              ? rawItem.product_code.trim().toUpperCase()
              : nextCode('MC', 'products', 'product_code');
          const barcode =
            typeof rawItem.barcode === 'string' && rawItem.barcode.trim()
              ? rawItem.barcode.trim()
              : `896${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 900 + 100)}`;
          const totalPurchaseVal = Number((qty * purchasePrice).toFixed(2));

          db.prepare(`
            INSERT INTO products (
              id, serial_number, name, category, brand_id, brand_name, quality, product_code, barcode, color, size,
              quantity, min_stock_level, purchase_price, regular_selling_price,
              discount_type, discount_amount, discounted_selling_price, final_selling_price,
              total_purchase_value, image_url, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)
          `).run(
            productId,
            serial,
            finalProductName,
            category,
            brand.brandId,
            brand.brandName,
            quality,
            productCode,
            barcode,
            color,
            size,
            qty,
            Math.max(0, Math.floor(Number(rawItem.min_stock_level ?? 5))),
            purchasePrice,
            regularPrice,
            pricing.discountType,
            pricing.discountAmount,
            pricing.finalPrice,
            pricing.finalPrice,
            totalPurchaseVal,
            req.user!.name,
            stamp.isoKarachi,
            stamp.isoKarachi
          );

          db.prepare(`
            INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
            VALUES (?, ?, ?, 'purchase', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            generateId(),
            productId,
            finalProductName,
            qty,
            qty,
            purchaseNumber,
            `Initial purchase from ${supplierName}`,
            req.user!.id,
            req.user!.name,
            stamp.txDate,
            stamp.txTime,
            stamp.isoKarachi
          );
        }

        // If scheduled or active product offer requested on purchase
        if (scheduledPricing.discountType !== 'none' && scheduledPricing.discountAmount > 0 && offerStatus === 'scheduled') {
          db.prepare(`
            INSERT INTO discounts (id, title, scope, target_product_id, discount_type, discount_value, start_date, end_date, status, reason, requires_admin_approval, created_by_id, created_by_name, created_at, updated_at)
            VALUES (?, ?, 'product', ?, ?, ?, ?, ?, 'scheduled', ?, 0, ?, ?, ?, ?)
          `).run(
            generateId(),
            `Purchase Offer: ${finalProductName}`,
            productId,
            scheduledPricing.discountType,
            scheduledPricing.discountAmount,
            String(rawItem.offer_start_date ?? ''),
            String(rawItem.offer_end_date ?? ''),
            `Scheduled from purchase ${purchaseNumber}`,
            req.user!.id,
            req.user!.name,
            stamp.isoKarachi,
            stamp.isoKarachi
          );
        }

        const lineTotal = Number((qty * purchasePrice).toFixed(2));
        totalQty += qty;
        totalAmount += lineTotal;

        db.prepare(`
          INSERT INTO purchase_items (
            id, purchase_id, product_id, product_name, category, brand_id, brand_name, quality, color, size,
            quantity, purchase_price, regular_selling_price, discount_type, discount_amount,
            discounted_selling_price, line_total, offer_status, offer_start_date, offer_end_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId(),
          purchaseId,
          productId,
          finalProductName,
          category,
          brand.brandId,
          brand.brandName,
          quality,
          color,
          size,
          qty,
          purchasePrice,
          regularPrice,
          scheduledPricing.discountType,
          scheduledPricing.discountAmount,
          scheduledPricing.finalPrice,
          lineTotal,
          offerStatus,
          String(rawItem.offer_start_date ?? ''),
          String(rawItem.offer_end_date ?? '')
        );
      }

      totalAmount = Number(totalAmount.toFixed(2));
      db.prepare('UPDATE purchases SET total_quantity = ?, total_amount = ? WHERE id = ?').run(totalQty, totalAmount, purchaseId);
      db.prepare('UPDATE suppliers SET total_supplied = total_supplied + ?, updated_at = ? WHERE id = ?').run(
        totalAmount,
        stamp.isoKarachi,
        supplierId
      );

      logAudit(
        'CREATE_PURCHASE',
        'purchase',
        purchaseId,
        `Purchase ${purchaseNumber} from ${supplierName}: ${totalQty} units, ${totalAmount} PKR`,
        req.user!.id,
        req.user!.name
      );

      const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as Record<string, unknown>;
      const purchaseItems = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(purchaseId);
      return { ...purchase, items: purchaseItems };
    });

    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save purchase.' });
  }
});

// Edit purchase item quantities with stock delta and audit history
inventoryRouter.put('/purchases/:id', requireAuth, requirePermission('canManagePurchases'), (req: AuthenticatedRequest, res) => {
  const purchaseId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Purchase record not found.' });
    return;
  }

  const b = req.body ?? {};
  const notes = typeof b.notes === 'string' ? b.notes.trim() : String(existing.notes);
  const updatedItems = Array.isArray(b.items) ? b.items : null;

  try {
    const result = runInTransaction(() => {
      const stamp = getKarachiNow();
      let newTotalQty = Number(existing.total_quantity);
      let newTotalAmt = Number(existing.total_amount);

      if (updatedItems && updatedItems.length > 0) {
        newTotalQty = 0;
        newTotalAmt = 0;
        for (const uItem of updatedItems) {
          const itemRow = db
            .prepare('SELECT * FROM purchase_items WHERE id = ? AND purchase_id = ?')
            .get(String(uItem.id), purchaseId) as Record<string, unknown> | undefined;
          if (!itemRow) continue;

          const newQty = Math.floor(Number(uItem.quantity));
          const newPrice = Number(uItem.purchase_price);
          if (newQty <= 0 || newPrice < 0) throw new Error('Quantity must be positive and price non-negative.');

          const oldQty = Number(itemRow.quantity);
          const delta = newQty - oldQty;

          const product = db.prepare('SELECT * FROM products WHERE id = ?').get(String(itemRow.product_id)) as Record<string, unknown>;
          const prevStock = Number(product.quantity);
          const nextStock = prevStock + delta;
          if (nextStock < 0) {
            throw new Error(`Cannot reduce purchase quantity below already sold stock for ${String(product.name)}.`);
          }

          db.prepare('UPDATE products SET quantity = ?, purchase_price = ?, total_purchase_value = ?, updated_at = ? WHERE id = ?').run(
            nextStock,
            newPrice,
            Number((nextStock * newPrice).toFixed(2)),
            stamp.isoKarachi,
            String(product.id)
          );

          if (delta !== 0) {
            db.prepare(`
              INSERT INTO stock_movements (id, product_id, product_name, movement_type, quantity_delta, previous_qty, new_qty, reference_id, notes, employee_id, employee_name, tx_date, tx_time, created_at)
              VALUES (?, ?, ?, 'adjustment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              generateId(),
              String(product.id),
              String(product.name),
              delta,
              prevStock,
              nextStock,
              String(existing.purchase_number),
              `Purchase edited (${oldQty} -> ${newQty})`,
              req.user!.id,
              req.user!.name,
              stamp.txDate,
              stamp.txTime,
              stamp.isoKarachi
            );
          }

          const lineTotal = Number((newQty * newPrice).toFixed(2));
          db.prepare('UPDATE purchase_items SET quantity = ?, purchase_price = ?, line_total = ? WHERE id = ?').run(
            newQty,
            newPrice,
            lineTotal,
            String(itemRow.id)
          );

          newTotalQty += newQty;
          newTotalAmt += lineTotal;
        }

        const oldAmt = Number(existing.total_amount);
        const amtDelta = Number((newTotalAmt - oldAmt).toFixed(2));
        if (existing.supplier_id && amtDelta !== 0) {
          db.prepare('UPDATE suppliers SET total_supplied = MAX(0, total_supplied + ?), updated_at = ? WHERE id = ?').run(
            amtDelta,
            stamp.isoKarachi,
            String(existing.supplier_id)
          );
        }
      }

      db.prepare('UPDATE purchases SET total_quantity = ?, total_amount = ?, notes = ?, updated_at = ? WHERE id = ?').run(
        newTotalQty,
        Number(newTotalAmt.toFixed(2)),
        notes,
        stamp.isoKarachi,
        purchaseId
      );

      logAudit(
        'UPDATE_PURCHASE',
        'purchase',
        purchaseId,
        `Edited purchase ${String(existing.purchase_number)} (new total: ${newTotalAmt} PKR)`,
        req.user!.id,
        req.user!.name
      );

      const updated = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as Record<string, unknown>;
      const pItems = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(purchaseId);
      return { ...updated, items: pItems };
    });

    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update purchase.' });
  }
});
