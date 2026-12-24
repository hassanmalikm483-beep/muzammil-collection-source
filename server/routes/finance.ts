import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { db, logAudit, runInTransaction } from '../db.ts';
import {
  DEFAULT_EMPLOYEE_PERMISSIONS,
  hashPassword,
  parseUserRow,
  requireAdmin,
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../auth.ts';
import { generateId, generateTxId, getKarachiNow, getStampForDate, resolveDateFilter } from '../time.ts';

export const financeRouter = Router();

export interface InvoiceDesignConfig {
  template: 'classic' | 'modern' | 'royal' | 'compact';
  primaryColor: string;
  accentColor: string;
  fontStyle: 'helvetica' | 'times' | 'courier';
  invoiceTitle: string;
  paperSize: 'a4' | 'a5' | 'thermal';
  termsText: string;
  footerMessage: string;
  showLogo: boolean;
  showBrand: boolean;
  showQuality: boolean;
  showColorSize: boolean;
  showTax: boolean;
  showDiscountBreakdown: boolean;
  showCustomerPhone: boolean;
  showEmployeeName: boolean;
  showTerms: boolean;
  defaultTaxPct: number;
}

export const DEFAULT_INVOICE_DESIGN: InvoiceDesignConfig = {
  template: 'classic',
  primaryColor: '#0f172a',
  accentColor: '#d4af37',
  fontStyle: 'helvetica',
  invoiceTitle: 'INVOICE',
  paperSize: 'a4',
  termsText: 'Goods once sold can be exchanged within 7 days with original invoice and tags intact.',
  footerMessage: 'Thank you for shopping at MUZAMMIL COLLECTION.',
  showLogo: true,
  showBrand: true,
  showQuality: true,
  showColorSize: true,
  showTax: false,
  showDiscountBreakdown: true,
  showCustomerPhone: true,
  showEmployeeName: true,
  showTerms: true,
  defaultTaxPct: 0,
};

function parseInvoiceConfig(rawJson: unknown): InvoiceDesignConfig {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return { ...DEFAULT_INVOICE_DESIGN };
  try {
    const parsed = JSON.parse(rawJson);
    return {
      ...DEFAULT_INVOICE_DESIGN,
      ...(typeof parsed === 'object' && parsed !== null ? parsed : {}),
    };
  } catch {
    return { ...DEFAULT_INVOICE_DESIGN };
  }
}

function validateSafeLogo(raw: unknown, fallback: string): string {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string') return fallback;
  const v = raw.trim();
  if (!v) return '';
  if (v.startsWith('/src/') || v.startsWith('https://') || v.startsWith('http://')) {
    return v.slice(0, 1024);
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= 2_500_000) {
    return v;
  }
  throw new Error('Invalid logo format. Use PNG, JPG, or WEBP under 2MB.');
}

// Expenses
financeRouter.get('/expenses', requireAuth, (req, res) => {
  const year = req.query.year ? Number(req.query.year) : undefined;
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
  const range = resolveDateFilter(preset, startDate, endDate, year);

  let sql = 'SELECT * FROM expenses WHERE 1=1';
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
  if (category) {
    sql += ' AND category = ?';
    params.push(category);
  }
  sql += ' ORDER BY tx_date DESC, created_at DESC LIMIT 500';
  res.json(db.prepare(sql).all(...params));
});

financeRouter.post('/expenses', requireAuth, requirePermission('canManageExpenses'), (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const category = typeof b.category === 'string' ? b.category.trim() : '';
  const description = typeof b.description === 'string' ? b.description.trim() : '';
  const amount = Number(b.amount ?? 0);
  if (!category || !description || amount <= 0) {
    res.status(400).json({ error: 'Category, description, and positive amount are required.' });
    return;
  }

  try {
    const stamp = getStampForDate(typeof b.tx_date === 'string' ? b.tx_date : undefined);
    const id = generateId();
    const txId = generateTxId('EXP');

    db.prepare(`
      INSERT INTO expenses (id, tx_id, category, amount, description, notes, employee_id, employee_name, tx_date, tx_time, tx_day, tx_month, tx_year, tx_day_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      txId,
      category,
      Number(amount.toFixed(2)),
      description,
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

    logAudit('CREATE_EXPENSE', 'expense', id, `Expense ${category}: ${amount} PKR - ${description}`, req.user!.id, req.user!.name);
    res.status(201).json(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create expense.' });
  }
});

financeRouter.delete('/expenses/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Expense not found.' });
    return;
  }
  db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
  logAudit('DELETE_EXPENSE', 'expense', id, `Deleted expense ${String(row.description)}`, req.user!.id, req.user!.name);
  res.json({ ok: true });
});

// Live Dashboard Statistics (100% derived from database, strictly 0 when empty)
financeRouter.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const stamp = getKarachiNow();
  const parsedYear = req.query.year ? Number(req.query.year) : stamp.txYear;
  const selectedYear = parsedYear >= 2026 && parsedYear <= 3000 ? parsedYear : stamp.txYear;

  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const rawStart = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const rawEnd = typeof req.query.endDate === 'string' ? req.query.endDate : '';
  const range = resolveDateFilter(preset, rawStart, rawEnd, undefined);

  const salesAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(final_payable), 0) as total_sales,
        COALESCE(SUM(total_discount), 0) as total_discounts,
        COALESCE(SUM(total_cogs), 0) as total_cogs
      FROM sales
    `)
    .get() as { total_sales: number; total_discounts: number; total_cogs: number };

  const todaySalesRow = db
    .prepare('SELECT COALESCE(SUM(final_payable), 0) as total FROM sales WHERE tx_date = ?')
    .get(stamp.txDate) as { total: number };

  const monthlySalesRow = db
    .prepare('SELECT COALESCE(SUM(final_payable), 0) as total FROM sales WHERE tx_year = ? AND tx_month = ?')
    .get(selectedYear, stamp.txMonth) as { total: number };

  const yearlySalesRow = db
    .prepare('SELECT COALESCE(SUM(final_payable), 0) as total FROM sales WHERE tx_year = ?')
    .get(selectedYear) as { total: number };

  const returnsAgg = db
    .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(refund_amount), 0) as total_refunds, COALESCE(SUM(CASE WHEN restocked = 1 THEN unit_cost * quantity ELSE 0 END), 0) as restocked_cogs FROM returns')
    .get() as { cnt: number; total_refunds: number; restocked_cogs: number };

  const exchangesAgg = db
    .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(payment_collected), 0) as collected, COALESCE(SUM(refund_issued), 0) as refunded FROM exchanges')
    .get() as { cnt: number; collected: number; refunded: number };

  const expensesAgg = db
    .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses')
    .get() as { total: number };

  const inventoryAgg = db
    .prepare(`
      SELECT
        COUNT(*) as total_products,
        COALESCE(SUM(quantity), 0) as total_stock_qty,
        COALESCE(SUM(total_purchase_value), 0) as total_stock_purchase_value
      FROM products
    `)
    .get() as { total_products: number; total_stock_qty: number; total_stock_purchase_value: number };

  const customersAgg = db
    .prepare(`
      SELECT
        COUNT(*) as total_customers,
        COALESCE(SUM(total_payments), 0) as total_customer_payments,
        COALESCE(SUM(outstanding_dues), 0) as outstanding_udhaar
      FROM customers
    `)
    .get() as { total_customers: number; total_customer_payments: number; outstanding_udhaar: number };

  const suppliersAgg = db.prepare('SELECT COUNT(*) as total_suppliers FROM suppliers').get() as { total_suppliers: number };
  const purchasesAgg = db.prepare('SELECT COALESCE(SUM(total_amount), 0) as total_purchases FROM purchases').get() as {
    total_purchases: number;
  };

  const lowStockProducts = db
    .prepare(`
      SELECT id, name, product_code, brand_name, color, size, quantity, min_stock_level,
             MAX(0, min_stock_level - quantity + 5) as required_restock
      FROM products
      WHERE quantity <= min_stock_level
      ORDER BY quantity ASC
      LIMIT 50
    `)
    .all();

  const netSalesRevenue = Number(salesAgg.total_sales) - Number(returnsAgg.total_refunds) + Number(exchangesAgg.collected) - Number(exchangesAgg.refunded);
  const effectiveCogs = Math.max(0, Number(salesAgg.total_cogs) - Number(returnsAgg.restocked_cogs));
  const grossProfit = Number((netSalesRevenue - effectiveCogs).toFixed(2));
  const totalExpenses = Number(expensesAgg.total);
  const netProfit = Number((grossProfit - totalExpenses).toFixed(2));

  // Optional date range summary for dashboard date filter bar
  let periodWhere = 'WHERE tx_year = ?';
  const periodParams: (string | number)[] = [selectedYear];
  if (range.startDate || range.endDate) {
    periodWhere = 'WHERE 1=1';
    periodParams.length = 0;
    if (range.startDate) {
      periodWhere += ' AND tx_date >= ?';
      periodParams.push(range.startDate);
    }
    if (range.endDate) {
      periodWhere += ' AND tx_date <= ?';
      periodParams.push(range.endDate);
    }
  } else if (range.year) {
    periodParams[0] = range.year;
  }

  const periodSales = db
    .prepare(`SELECT COALESCE(SUM(final_payable), 0) as sales, COALESCE(SUM(gross_profit), 0) as profit, COUNT(*) as invoices FROM sales ${periodWhere}`)
    .get(...periodParams) as { sales: number; profit: number; invoices: number };
  const periodExp = db
    .prepare(`SELECT COALESCE(SUM(amount), 0) as expenses FROM expenses ${periodWhere}`)
    .get(...periodParams) as { expenses: number };

  // Charts
  const dailySalesChart = db
    .prepare(`
      SELECT tx_date as label, COALESCE(SUM(final_payable), 0) as sales, COALESCE(SUM(gross_profit), 0) as profit
      FROM sales
      ${periodWhere}
      GROUP BY tx_date
      ORDER BY tx_date DESC
      LIMIT 14
    `)
    .all(...periodParams)
    .reverse();

  const monthlySalesChart = db
    .prepare(`
      SELECT tx_month as month, COALESCE(SUM(final_payable), 0) as sales, COALESCE(SUM(gross_profit), 0) as profit
      FROM sales
      WHERE tx_year = ?
      GROUP BY tx_month
      ORDER BY tx_month ASC
    `)
    .all(selectedYear);

  const yearlySalesChart = db
    .prepare(`
      SELECT tx_year as year, COALESCE(SUM(final_payable), 0) as sales, COALESCE(SUM(gross_profit), 0) as profit
      FROM sales
      WHERE tx_year >= 2026 AND tx_year <= 3000
      GROUP BY tx_year
      ORDER BY tx_year ASC
    `)
    .all();

  const expensesByCategory = db
    .prepare('SELECT category, COALESCE(SUM(amount), 0) as total FROM expenses GROUP BY category ORDER BY total DESC')
    .all();

  const stockByCategory = db
    .prepare('SELECT category, COALESCE(SUM(quantity), 0) as quantity, COALESCE(SUM(total_purchase_value), 0) as value FROM products GROUP BY category ORDER BY quantity DESC')
    .all();

  const canViewProfit = req.user!.role === 'admin' || req.user!.permissions.canViewProfit;

  res.json({
    kpis: {
      totalSales: Number(salesAgg.total_sales),
      todaySales: Number(todaySalesRow.total),
      monthlySales: Number(monthlySalesRow.total),
      yearlySales: Number(yearlySalesRow.total),
      totalProfit: canViewProfit ? grossProfit : 0,
      grossProfit: canViewProfit ? grossProfit : 0,
      netProfit: canViewProfit ? netProfit : 0,
      totalExpenses,
      totalProducts: Number(inventoryAgg.total_products),
      totalStockQuantity: Number(inventoryAgg.total_stock_qty),
      totalStockPurchaseValue: Number(inventoryAgg.total_stock_purchase_value),
      totalCustomers: Number(customersAgg.total_customers),
      totalCustomerPayments: Number(customersAgg.total_customer_payments),
      outstandingUdhaar: Number(customersAgg.outstanding_udhaar),
      totalReturns: Number(returnsAgg.cnt),
      totalExchanges: Number(exchangesAgg.cnt),
      totalDiscounts: Number(salesAgg.total_discounts),
      totalSuppliers: Number(suppliersAgg.total_suppliers),
      totalPurchases: Number(purchasesAgg.total_purchases),
      lowStockCount: lowStockProducts.length,
    },
    filteredPeriod: {
      sales: Number(periodSales.sales),
      profit: canViewProfit ? Number(periodSales.profit) : 0,
      expenses: Number(periodExp.expenses),
      invoices: Number(periodSales.invoices),
    },
    canViewProfit,
    lowStockProducts,
    charts: {
      dailySalesChart,
      monthlySalesChart,
      yearlySalesChart,
      expensesByCategory,
      stockByCategory,
    },
    karachiToday: stamp.txDate,
    karachiDayName: stamp.txDayName,
    currentYear: stamp.txYear,
    selectedYear,
  });
});

function summarizeSingleYear(year: number, canViewProfit: boolean) {
  const s = db
    .prepare(`
      SELECT COALESCE(SUM(final_payable), 0) as sales,
             COALESCE(SUM(total_cogs), 0) as cogs,
             COALESCE(SUM(total_discount), 0) as discounts,
             COUNT(*) as invoiceCount
      FROM sales WHERE tx_year = ?
    `)
    .get(year) as { sales: number; cogs: number; discounts: number; invoiceCount: number };
  const ret = db
    .prepare(`
      SELECT COALESCE(SUM(refund_amount), 0) as refunds,
             COUNT(*) as returnsCount,
             COALESCE(SUM(CASE WHEN restocked = 1 THEN unit_cost * quantity ELSE 0 END), 0) as restocked_cogs
      FROM returns WHERE tx_year = ?
    `)
    .get(year) as { refunds: number; returnsCount: number; restocked_cogs: number };
  const exp = db
    .prepare('SELECT COALESCE(SUM(amount), 0) as expenses FROM expenses WHERE tx_year = ?')
    .get(year) as { expenses: number };
  const pur = db
    .prepare('SELECT COALESCE(SUM(total_amount), 0) as purchases FROM purchases WHERE tx_year = ?')
    .get(year) as { purchases: number };

  const netSales = Number(s.sales) - Number(ret.refunds);
  const cogs = Math.max(0, Number(s.cogs) - Number(ret.restocked_cogs));
  const grossProfit = Number((netSales - cogs).toFixed(2));
  const netProfit = Number((grossProfit - Number(exp.expenses)).toFixed(2));

  return {
    year,
    sales: Number(s.sales),
    purchases: Number(pur.purchases),
    cogs,
    grossProfit: canViewProfit ? grossProfit : 0,
    discounts: Number(s.discounts),
    refunds: Number(ret.refunds),
    returnsCount: Number(ret.returnsCount),
    expenses: Number(exp.expenses),
    netProfit: canViewProfit ? netProfit : 0,
    invoiceCount: Number(s.invoiceCount),
  };
}

// Profit & Loss + Advanced Reports (supports 2026-3000 + Two-Year Comparison + Date Filters)
financeRouter.get('/reports/pnl', requireAuth, requirePermission('canViewReports'), (req: AuthenticatedRequest, res) => {
  const stamp = getKarachiNow();
  const rawYear = req.query.year ? Number(req.query.year) : stamp.txYear;
  const year = rawYear >= 2026 && rawYear <= 3000 ? rawYear : stamp.txYear;
  const month = req.query.month ? Number(req.query.month) : null;
  const date = typeof req.query.date === 'string' && req.query.date.trim() ? req.query.date.trim() : null;
  const preset = typeof req.query.datePreset === 'string' ? req.query.datePreset : '';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
  const range = resolveDateFilter(preset, startDate, endDate, undefined);

  let salesWhere = 'WHERE tx_year = ?';
  const salesParams: (string | number)[] = [year];
  let expWhere = 'WHERE tx_year = ?';
  const expParams: (string | number)[] = [year];
  let purchWhere = 'WHERE tx_year = ?';
  const purchParams: (string | number)[] = [year];

  if (date) {
    salesWhere = 'WHERE tx_date = ?';
    salesParams.splice(0, salesParams.length, date);
    expWhere = 'WHERE tx_date = ?';
    expParams.splice(0, expParams.length, date);
    purchWhere = 'WHERE purchase_date = ?';
    purchParams.splice(0, purchParams.length, date);
  } else if (range.startDate || range.endDate) {
    salesWhere = 'WHERE 1=1';
    expWhere = 'WHERE 1=1';
    purchWhere = 'WHERE 1=1';
    salesParams.length = 0;
    expParams.length = 0;
    purchParams.length = 0;
    if (range.startDate) {
      salesWhere += ' AND tx_date >= ?';
      expWhere += ' AND tx_date >= ?';
      purchWhere += ' AND purchase_date >= ?';
      salesParams.push(range.startDate);
      expParams.push(range.startDate);
      purchParams.push(range.startDate);
    }
    if (range.endDate) {
      salesWhere += ' AND tx_date <= ?';
      expWhere += ' AND tx_date <= ?';
      purchWhere += ' AND purchase_date <= ?';
      salesParams.push(range.endDate);
      expParams.push(range.endDate);
      purchParams.push(range.endDate);
    }
  } else if (month) {
    salesWhere += ' AND tx_month = ?';
    salesParams.push(month);
    expWhere += ' AND tx_month = ?';
    expParams.push(month);
    purchWhere += ' AND tx_month = ?';
    purchParams.push(month);
  }

  const purchaseRow = db
    .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM purchases ${purchWhere}`)
    .get(...purchParams) as { total: number };

  const salesRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(final_payable), 0) as total_sales,
        COALESCE(SUM(total_cogs), 0) as cogs,
        COALESCE(SUM(total_discount), 0) as discounts,
        COUNT(*) as invoice_count
      FROM sales ${salesWhere}
    `)
    .get(...salesParams) as { total_sales: number; cogs: number; discounts: number; invoice_count: number };

  const returnsRow = db
    .prepare(`
      SELECT COALESCE(SUM(refund_amount), 0) as refunds, COUNT(*) as count,
             COALESCE(SUM(CASE WHEN restocked = 1 THEN unit_cost * quantity ELSE 0 END), 0) as restocked_cogs
      FROM returns ${salesWhere}
    `)
    .get(...salesParams) as { refunds: number; count: number; restocked_cogs: number };

  const expensesRow = db
    .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM expenses ${expWhere}`)
    .get(...expParams) as { total: number };

  const netSales = Number(salesRow.total_sales) - Number(returnsRow.refunds);
  const effectiveCogs = Math.max(0, Number(salesRow.cogs) - Number(returnsRow.restocked_cogs));
  const grossProfit = Number((netSales - effectiveCogs).toFixed(2));
  const netProfit = Number((grossProfit - Number(expensesRow.total)).toFixed(2));

  const productWiseProfit = db
    .prepare(`
      SELECT si.product_name, si.product_code, si.brand_name,
             SUM(si.quantity - si.returned_quantity) as sold_qty,
             COALESCE(SUM(si.line_total), 0) as revenue,
             COALESCE(SUM(si.line_cogs), 0) as cost,
             COALESCE(SUM(si.line_total - si.line_cogs), 0) as profit
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      ${salesWhere.replace(/tx_/g, 's.tx_')}
      GROUP BY si.product_id, si.product_name, si.product_code, si.brand_name
      ORDER BY profit DESC
    `)
    .all(...salesParams);

  const employeePerformance = db
    .prepare(`
      SELECT employee_id, employee_name,
             COUNT(*) as total_invoices,
             COALESCE(SUM(final_payable), 0) as total_sales,
             COALESCE(SUM(total_discount), 0) as total_discounts,
             COALESCE(SUM(gross_profit), 0) as total_profit
      FROM sales ${salesWhere}
      GROUP BY employee_id, employee_name
      ORDER BY total_sales DESC
    `)
    .all(...salesParams);

  const yearComparison = db
    .prepare(`
      SELECT tx_year as year,
             COALESCE(SUM(final_payable), 0) as sales,
             COALESCE(SUM(total_cogs), 0) as cogs,
             COALESCE(SUM(gross_profit), 0) as gross_profit,
             COALESCE(SUM(total_discount), 0) as discounts
      FROM sales
      WHERE tx_year >= 2026 AND tx_year <= 3000
      GROUP BY tx_year
      ORDER BY tx_year ASC
    `)
    .all();

  const canViewProfit = req.user!.role === 'admin' || req.user!.permissions.canViewProfit;

  const cmpA = req.query.compareYearA ? Number(req.query.compareYearA) : year;
  const cmpB = req.query.compareYearB ? Number(req.query.compareYearB) : Math.min(3000, year + 1);
  const validA = cmpA >= 2026 && cmpA <= 3000 ? cmpA : year;
  const validB = cmpB >= 2026 && cmpB <= 3000 ? cmpB : Math.min(3000, year + 1);

  res.json({
    summary: {
      totalPurchaseCost: Number(purchaseRow.total),
      totalSales: Number(salesRow.total_sales),
      costOfGoodsSold: effectiveCogs,
      grossProfit: canViewProfit ? grossProfit : 0,
      discounts: Number(salesRow.discounts),
      returnsCount: Number(returnsRow.count),
      refunds: Number(returnsRow.refunds),
      expenses: Number(expensesRow.total),
      netProfit: canViewProfit ? netProfit : 0,
      invoiceCount: Number(salesRow.invoice_count),
    },
    productWiseProfit: canViewProfit ? productWiseProfit : [],
    employeePerformance,
    yearComparison,
    twoYearComparison: {
      yearA: summarizeSingleYear(validA, canViewProfit),
      yearB: summarizeSingleYear(validB, canViewProfit),
    },
  });
});

// Employees Management (Admin Only)
financeRouter.get('/employees', requireAuth, requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Record<string, unknown>[];
  const salesAggStmt = db.prepare(
    'SELECT COUNT(*) as invoices, COALESCE(SUM(final_payable), 0) as sales, COALESCE(SUM(total_discount), 0) as discounts FROM sales WHERE employee_id = ?'
  );
  const returnsAggStmt = db.prepare('SELECT COUNT(*) as returns FROM returns WHERE employee_id = ?');

  res.json(
    rows.map((r) => {
      const user = parseUserRow(r);
      const s = salesAggStmt.get(user.id) as { invoices: number; sales: number; discounts: number };
      const ret = returnsAggStmt.get(user.id) as { returns: number };
      return {
        ...user,
        created_at: r.created_at,
        stats: {
          invoices: Number(s.invoices),
          sales: Number(s.sales),
          discounts: Number(s.discounts),
          returns: Number(ret.returns),
        },
      };
    })
  );
});

financeRouter.post('/employees', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const username = typeof b.username === 'string' ? b.username.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';

  if (!name || !username || !/^[a-z0-9._-]+$/.test(username) || password.length < 6) {
    res.status(400).json({ error: 'Name, valid username, and password (min 6 chars) are required.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username);
  if (existing) {
    res.status(409).json({ error: 'Username already exists.' });
    return;
  }

  const id = generateId();
  const stamp = getKarachiNow();
  const permissions = { ...DEFAULT_EMPLOYEE_PERMISSIONS, ...(b.permissions ?? {}) };
  const maxPct = Math.min(100, Math.max(0, Number(b.maxDiscountPct ?? 10)));
  const maxFixed = Math.max(0, Number(b.maxDiscountFixed ?? 1000));

  db.prepare(`
    INSERT INTO users (id, name, username, email, password_hash, role, is_active, max_discount_pct, max_discount_fixed, permissions_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'employee', 1, ?, ?, ?, ?, ?)
  `).run(
    id,
    name,
    username,
    email,
    hashPassword(password),
    maxPct,
    maxFixed,
    JSON.stringify(permissions),
    stamp.isoKarachi,
    stamp.isoKarachi
  );

  logAudit('CREATE_EMPLOYEE', 'user', id, `Created employee ${name} (${username})`, req.user!.id, req.user!.name);
  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json(parseUserRow(created));
});

financeRouter.put('/employees/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  const b = req.body ?? {};
  const stamp = getKarachiNow();
  const prevUser = parseUserRow(existing);
  const isActive = b.isActive !== undefined ? (b.isActive ? 1 : 0) : Number(existing.is_active);
  if (existing.role === 'admin' && isActive === 0) {
    res.status(400).json({ error: 'Cannot deactivate the primary admin account.' });
    return;
  }

  const nextPerms = b.permissions ? { ...prevUser.permissions, ...b.permissions } : prevUser.permissions;
  const maxPct = b.maxDiscountPct !== undefined ? Math.min(100, Math.max(0, Number(b.maxDiscountPct))) : prevUser.maxDiscountPct;
  const maxFixed = b.maxDiscountFixed !== undefined ? Math.max(0, Number(b.maxDiscountFixed)) : prevUser.maxDiscountFixed;

  db.prepare(`
    UPDATE users SET name = ?, email = ?, is_active = ?, max_discount_pct = ?, max_discount_fixed = ?, permissions_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    typeof b.name === 'string' && b.name.trim() ? b.name.trim() : String(existing.name),
    b.email !== undefined ? String(b.email).trim().toLowerCase() : String(existing.email || ''),
    isActive,
    maxPct,
    maxFixed,
    JSON.stringify(nextPerms),
    stamp.isoKarachi,
    id
  );

  logAudit('UPDATE_EMPLOYEE', 'user', id, `Updated employee ${String(existing.username)} (active: ${isActive === 1})`, req.user!.id, req.user!.name);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  res.json(parseUserRow(updated));
});

financeRouter.post('/employees/:id/reset-password', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(newPassword),
    getKarachiNow().isoKarachi,
    id
  );
  logAudit('RESET_EMPLOYEE_PASSWORD', 'user', id, `Admin reset password for ${String(existing.username)}`, req.user!.id, req.user!.name);
  res.json({ ok: true });
});

// Activity / Audit Logs
financeRouter.get('/audit-logs', requireAuth, (req: AuthenticatedRequest, res) => {
  const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId : '';
  if (req.user!.role !== 'admin') {
    res.json(db.prepare('SELECT * FROM audit_logs WHERE employee_id = ? ORDER BY created_at DESC LIMIT 200').all(req.user!.id));
    return;
  }
  if (employeeId) {
    res.json(db.prepare('SELECT * FROM audit_logs WHERE employee_id = ? ORDER BY created_at DESC LIMIT 300').all(employeeId));
    return;
  }
  res.json(db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 300').all());
});

// Settings
financeRouter.get('/settings', requireAuth, (_req, res) => {
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
  res.json({
    ...row,
    invoice_config: parseInvoiceConfig(row.invoice_config_json),
  });
});

financeRouter.put('/settings/language', requireAuth, (req, res) => {
  const lang = req.body?.language === 'ur' ? 'ur' : 'en';
  db.prepare('UPDATE settings SET default_language = ?, updated_at = ? WHERE id = 1').run(lang, getKarachiNow().isoKarachi);
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
  res.json({
    ...row,
    invoice_config: parseInvoiceConfig(row.invoice_config_json),
  });
});

financeRouter.put('/settings', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const b = req.body ?? {};
  const current = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
  const stamp = getKarachiNow();

  try {
    const safeLogo = validateSafeLogo(b.logo_url, String(current.logo_url || ''));
    const currentDesign = parseInvoiceConfig(current.invoice_config_json);
    const nextDesign: InvoiceDesignConfig = b.invoice_config
      ? {
          ...currentDesign,
          ...(typeof b.invoice_config === 'object' ? b.invoice_config : {}),
        }
      : currentDesign;

    const layoutVal = ['a4', 'a5', 'thermal'].includes(String(b.default_invoice_layout))
      ? String(b.default_invoice_layout)
      : ['a4', 'a5', 'thermal'].includes(String(nextDesign.paperSize))
        ? String(nextDesign.paperSize)
        : String(current.default_invoice_layout || 'a4');

    const footerToSave =
      b.invoice_footer !== undefined
        ? String(b.invoice_footer).trim()
        : b.invoice_config?.footerMessage !== undefined
          ? String(b.invoice_config.footerMessage).trim()
          : String(current.invoice_footer || '');

    nextDesign.paperSize = layoutVal as 'a4' | 'a5' | 'thermal';
    nextDesign.footerMessage = footerToSave || nextDesign.footerMessage;

    db.prepare(`
      UPDATE settings SET
        shop_name = ?, shop_address = ?, shop_phone = ?, default_language = ?,
        invoice_header = ?, invoice_footer = ?, default_invoice_layout = ?,
        allow_employee_bill_discount = ?, max_global_discount_pct = ?, auto_backup_enabled = ?,
        logo_url = ?, invoice_config_json = ?, updated_at = ?
      WHERE id = 1
    `).run(
      typeof b.shop_name === 'string' && b.shop_name.trim() ? b.shop_name.trim() : String(current.shop_name),
      b.shop_address !== undefined ? String(b.shop_address).trim() : String(current.shop_address || ''),
      b.shop_phone !== undefined ? String(b.shop_phone).trim() : String(current.shop_phone || ''),
      b.default_language !== undefined ? (b.default_language === 'ur' ? 'ur' : 'en') : String(current.default_language || 'en'),
      b.invoice_header !== undefined ? String(b.invoice_header).trim() : String(current.invoice_header || ''),
      footerToSave,
      layoutVal,
      b.allow_employee_bill_discount !== undefined ? (b.allow_employee_bill_discount ? 1 : 0) : Number(current.allow_employee_bill_discount),
      b.max_global_discount_pct !== undefined ? Math.min(100, Math.max(0, Number(b.max_global_discount_pct))) : Number(current.max_global_discount_pct),
      b.auto_backup_enabled !== undefined ? (b.auto_backup_enabled ? 1 : 0) : Number(current.auto_backup_enabled),
      safeLogo,
      JSON.stringify(nextDesign),
      stamp.isoKarachi
    );

    logAudit('UPDATE_SETTINGS', 'settings', '1', 'Updated shop and invoice customization settings', req.user!.id, req.user!.name);
    const updated = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
    res.json({
      ...updated,
      invoice_config: parseInvoiceConfig(updated.invoice_config_json),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update settings.' });
  }
});

// Backup & Restore (Admin Only)
const BACKUP_TABLES = [
  'categories',
  'brands',
  'suppliers',
  'products',
  'purchases',
  'purchase_items',
  'discounts',
  'customers',
  'sales',
  'sale_items',
  'payments',
  'returns',
  'exchanges',
  'expenses',
  'stock_movements',
  'discount_logs',
  'audit_logs',
] as const;

financeRouter.get('/backup/export', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const tables: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) {
    tables[t] = db.prepare(`SELECT * FROM ${t}`).all();
  }
  const settings = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  const stamp = getKarachiNow();
  logAudit('EXPORT_BACKUP', 'backup', stamp.txDate, 'Exported full database backup', req.user!.id, req.user!.name);

  res.json({
    app: 'MUZAMMIL COLLECTION',
    designer: 'Malik Hassan Ayub',
    exportedAt: stamp.isoKarachi,
    timezone: 'Asia/Karachi',
    settings,
    tables,
  });
});

financeRouter.post('/backup/restore', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const backup = req.body;
  if (!backup || typeof backup !== 'object' || !backup.tables || typeof backup.tables !== 'object') {
    res.status(400).json({ error: 'Invalid backup file format.' });
    return;
  }

  try {
    // Capture an automatic pre-restore safety snapshot before modifying any existing rows
    const snapshot: Record<string, unknown[]> = {};
    for (const t of BACKUP_TABLES) {
      snapshot[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
    const stamp = getKarachiNow();
    const safetyDir = path.resolve(process.cwd(), 'backups');
    if (!fs.existsSync(safetyDir)) {
      fs.mkdirSync(safetyDir, { recursive: true });
    }
    const safetyFile = path.join(safetyDir, `pre-restore-${stamp.txDate}-${Date.now()}.json`);
    fs.writeFileSync(safetyFile, JSON.stringify({ exportedAt: stamp.isoKarachi, tables: snapshot }, null, 2));

    runInTransaction(() => {
      const clearOrder = [...BACKUP_TABLES].reverse();
      for (const t of clearOrder) {
        db.prepare(`DELETE FROM ${t}`).run();
      }

      for (const t of BACKUP_TABLES) {
        const rows = backup.tables[t];
        if (!Array.isArray(rows) || rows.length === 0) continue;

        const validCols = (db.prepare(`PRAGMA table_info(${t})`).all() as Array<{ name: string }>).map((c) => c.name);
        for (const row of rows) {
          if (!row || typeof row !== 'object') continue;
          const cols = validCols.filter((c) => c in row);
          if (cols.length === 0) continue;
          const placeholders = cols.map(() => '?').join(', ');
          const values = cols.map((c) => (row as Record<string, unknown>)[c] ?? null) as (string | number | null)[];
          db.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${placeholders})`).run(...values);
        }
      }

      logAudit('RESTORE_BACKUP', 'backup', 'restore', `Restored database from backup file (safety snapshot: ${path.basename(safetyFile)})`, req.user!.id, req.user!.name);
    });

    res.json({ ok: true, safetySnapshot: path.basename(safetyFile) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to restore backup.' });
  }
});
