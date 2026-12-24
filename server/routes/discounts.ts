import { Router } from 'express';
import { db, logAudit } from '../db.ts';
import { requireAdmin, requireAuth, requirePermission, type AuthenticatedRequest } from '../auth.ts';
import { generateId, getKarachiNow } from '../time.ts';

export const discountsRouter = Router();

function resolveDiscountStatus(row: Record<string, unknown>, today: string): string {
  if (row.status === 'inactive') return 'inactive';
  const start = String(row.start_date || '');
  const end = String(row.end_date || '');
  if (end && today > end) return 'expired';
  if (start && today < start) return 'scheduled';
  return 'active';
}

discountsRouter.get('/', requireAuth, (req, res) => {
  const today = getKarachiNow().txDate;
  const rows = db.prepare('SELECT * FROM discounts ORDER BY created_at DESC').all() as Record<string, unknown>[];
  const scopeFilter = typeof req.query.scope === 'string' ? req.query.scope : '';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';

  const mapped = rows
    .map((r): Record<string, unknown> => ({ ...r, effective_status: resolveDiscountStatus(r, today) }))
    .filter((r) => {
      if (scopeFilter && String(r.scope) !== scopeFilter) return false;
      if (statusFilter && r.effective_status !== statusFilter) return false;
      return true;
    });

  res.json(mapped);
});

discountsRouter.post('/', requireAuth, requirePermission('canManageDiscounts'), (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const scope = String(b.scope ?? 'product');
  const discountType = String(b.discount_type ?? 'percentage');
  const discountValue = Number(b.discount_value ?? 0);

  if (!title || !['product', 'category', 'variant', 'customer', 'bill'].includes(scope)) {
    res.status(400).json({ error: 'Valid discount title and scope are required.' });
    return;
  }
  if (!['percentage', 'fixed'].includes(discountType) || discountValue <= 0) {
    res.status(400).json({ error: 'Discount value must be greater than zero.' });
    return;
  }
  if (discountType === 'percentage' && discountValue > 100) {
    res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' });
    return;
  }

  const stamp = getKarachiNow();
  const id = generateId();
  const startDate = typeof b.start_date === 'string' ? b.start_date.trim() : '';
  const endDate = typeof b.end_date === 'string' ? b.end_date.trim() : '';
  let status = ['active', 'inactive', 'scheduled'].includes(String(b.status)) ? String(b.status) : 'active';
  if (status !== 'inactive' && startDate && stamp.txDate < startDate) {
    status = 'scheduled';
  }

  db.prepare(`
    INSERT INTO discounts (
      id, title, scope, target_product_id, target_category, target_color, target_size, target_customer_id,
      discount_type, discount_value, start_date, end_date, status, reason, requires_admin_approval,
      created_by_id, created_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    title,
    scope,
    String(b.target_product_id ?? '').trim(),
    String(b.target_category ?? '').trim(),
    String(b.target_color ?? '').trim(),
    String(b.target_size ?? '').trim(),
    String(b.target_customer_id ?? '').trim(),
    discountType,
    discountValue,
    startDate,
    endDate,
    status,
    String(b.reason ?? '').trim(),
    b.requires_admin_approval ? 1 : 0,
    req.user!.id,
    req.user!.name,
    stamp.isoKarachi,
    stamp.isoKarachi
  );

  // If product-specific and currently active, optionally sync product's direct discount if requested
  if (scope === 'product' && b.target_product_id && status === 'active') {
    const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(String(b.target_product_id)) as
      | Record<string, unknown>
      | undefined;
    if (prod) {
      const reg = Number(prod.regular_selling_price);
      const finalPrice =
        discountType === 'percentage'
          ? Math.max(0, Number((reg - (reg * discountValue) / 100).toFixed(2)))
          : Math.max(0, Number((reg - discountValue).toFixed(2)));
      db.prepare(`
        UPDATE products SET discount_type = ?, discount_amount = ?, discounted_selling_price = ?, final_selling_price = ?, updated_at = ?
        WHERE id = ?
      `).run(discountType, discountValue, finalPrice, finalPrice, stamp.isoKarachi, String(prod.id));
    }
  }

  logAudit('CREATE_DISCOUNT', 'discount', id, `Created ${scope} discount: ${title}`, req.user!.id, req.user!.name);
  res.status(201).json(db.prepare('SELECT * FROM discounts WHERE id = ?').get(id));
});

discountsRouter.put('/:id', requireAuth, requirePermission('canManageDiscounts'), (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM discounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Discount rule not found.' });
    return;
  }
  const b = req.body ?? {};
  const stamp = getKarachiNow();
  const nextStatus = b.status && ['active', 'inactive', 'scheduled', 'expired'].includes(String(b.status))
    ? String(b.status)
    : String(existing.status);

  db.prepare(`
    UPDATE discounts SET
      title = ?, discount_type = ?, discount_value = ?, start_date = ?, end_date = ?, status = ?, reason = ?, updated_at = ?
    WHERE id = ?
  `).run(
    typeof b.title === 'string' && b.title.trim() ? b.title.trim() : String(existing.title),
    b.discount_type && ['percentage', 'fixed'].includes(String(b.discount_type)) ? String(b.discount_type) : String(existing.discount_type),
    b.discount_value !== undefined ? Math.max(0, Number(b.discount_value)) : Number(existing.discount_value),
    b.start_date !== undefined ? String(b.start_date).trim() : String(existing.start_date || ''),
    b.end_date !== undefined ? String(b.end_date).trim() : String(existing.end_date || ''),
    nextStatus,
    b.reason !== undefined ? String(b.reason).trim() : String(existing.reason || ''),
    stamp.isoKarachi,
    id
  );

  logAudit('UPDATE_DISCOUNT', 'discount', id, `Updated discount ${String(existing.title)} -> ${nextStatus}`, req.user!.id, req.user!.name);
  res.json(db.prepare('SELECT * FROM discounts WHERE id = ?').get(id));
});

discountsRouter.delete('/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM discounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Discount not found.' });
    return;
  }
  db.prepare('DELETE FROM discounts WHERE id = ?').run(id);
  logAudit('DELETE_DISCOUNT', 'discount', id, `Deleted discount ${String(existing.title)}`, req.user!.id, req.user!.name);
  res.json({ ok: true });
});

discountsRouter.get('/reports', requireAuth, (req, res) => {
  const stamp = getKarachiNow();
  const year = req.query.year ? Number(req.query.year) : stamp.txYear;
  const month = req.query.month ? Number(req.query.month) : stamp.txMonth;

  const logs = db.prepare('SELECT * FROM discount_logs ORDER BY created_at DESC LIMIT 500').all();
  const daily = db
    .prepare('SELECT COALESCE(SUM(discount_amount), 0) as total, COUNT(*) as count FROM discount_logs WHERE tx_date = ?')
    .get(stamp.txDate);
  const monthly = db
    .prepare('SELECT COALESCE(SUM(discount_amount), 0) as total, COUNT(*) as count FROM discount_logs WHERE tx_year = ? AND tx_month = ?')
    .get(year, month);
  const yearly = db
    .prepare('SELECT COALESCE(SUM(discount_amount), 0) as total, COUNT(*) as count FROM discount_logs WHERE tx_year = ?')
    .get(year);

  const byProduct = db
    .prepare(`
      SELECT product_name, COALESCE(SUM(discount_amount), 0) as total_discount, COUNT(*) as uses
      FROM discount_logs WHERE product_name != ''
      GROUP BY product_name ORDER BY total_discount DESC
    `)
    .all();

  const byCustomer = db
    .prepare(`
      SELECT customer_name, COALESCE(SUM(discount_amount), 0) as total_discount, COUNT(*) as uses
      FROM discount_logs WHERE customer_name != ''
      GROUP BY customer_name ORDER BY total_discount DESC
    `)
    .all();

  const byEmployee = db
    .prepare(`
      SELECT employee_name, COALESCE(SUM(discount_amount), 0) as total_discount, COUNT(*) as uses
      FROM discount_logs
      GROUP BY employee_id, employee_name ORDER BY total_discount DESC
    `)
    .all();

  res.json({
    summary: { daily, monthly, yearly },
    byProduct,
    byCustomer,
    byEmployee,
    logs,
  });
});
