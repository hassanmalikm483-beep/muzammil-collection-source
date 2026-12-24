import { Router, type Request, type Response } from 'express';
import { db, logAudit } from '../db.ts';
import { isVerifiedPrimaryAdminToken, verifyFirebaseIdToken } from './security.ts';

export const migrationRouter = Router();

migrationRouter.get('/sqlite-export', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentication Bearer token required.' });
      return;
    }

    const decoded = await verifyFirebaseIdToken(token);
    if (!isVerifiedPrimaryAdminToken(decoded)) {
      res.status(403).json({ error: 'Restricted strictly to verified Primary Super Admin.' });
      return;
    }

    const brands = db.prepare('SELECT * FROM brands ORDER BY name ASC').all() as Array<Record<string, unknown>>;
    const products = db.prepare('SELECT * FROM products ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    const customers = db.prepare('SELECT * FROM customers ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    const rawSales = db.prepare('SELECT * FROM sales ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    const saleItemsStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');

    const sales = rawSales.map((s) => ({
      ...s,
      items: saleItemsStmt.all(String(s.id || '')) as Array<Record<string, unknown>>,
    }));

    const expenses = db.prepare('SELECT * FROM expenses ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;

    logAudit(
      'SQLITE_MIGRATION_EXPORT',
      'migration',
      decoded.uid,
      `Primary Super Admin exported legacy SQLite data (${products.length} products, ${customers.length} customers, ${sales.length} sales)`,
      decoded.uid,
      decoded.email || 'Primary Super Admin'
    );

    res.json({
      ok: true,
      exportedByUid: decoded.uid,
      legacy: {
        brands,
        products,
        customers,
        sales,
        expenses,
      },
    });
  } catch (err) {
    console.error('Migration export error:', err);
    res.status(403).json({
      error: err instanceof Error ? err.message : 'Unable to verify Super Admin session for SQLite export.',
    });
  }
});
