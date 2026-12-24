import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getKarachiNow } from './time.ts';

const DATA_DIR = process.env.MC_DATA_DIR
  ? path.resolve(process.env.MC_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'muzammil_collection.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT 'MUZAMMIL COLLECTION',
      designer_name TEXT NOT NULL DEFAULT 'Malik Hassan Ayub',
      shop_address TEXT NOT NULL DEFAULT '',
      shop_phone TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'PKR',
      timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
      default_language TEXT NOT NULL DEFAULT 'en',
      invoice_header TEXT NOT NULL DEFAULT 'Premium Clothing & Tailoring',
      invoice_footer TEXT NOT NULL DEFAULT 'Thank you for shopping at MUZAMMIL COLLECTION.',
      default_invoice_layout TEXT NOT NULL DEFAULT 'a4',
      allow_employee_bill_discount INTEGER NOT NULL DEFAULT 1,
      max_global_discount_pct REAL NOT NULL DEFAULT 50,
      auto_backup_enabled INTEGER NOT NULL DEFAULT 1,
      logo_url TEXT NOT NULL DEFAULT '/src/assets/images/muzammil_brand_emblem_1796542935875.jpg',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'employee')),
      is_active INTEGER NOT NULL DEFAULT 1,
      max_discount_pct REAL NOT NULL DEFAULT 10,
      max_discount_fixed REAL NOT NULL DEFAULT 1000,
      permissions_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      total_supplied REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      serial_number TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quality TEXT NOT NULL DEFAULT '',
      product_code TEXT NOT NULL UNIQUE,
      barcode TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '',
      size TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
      min_stock_level INTEGER NOT NULL DEFAULT 5 CHECK (min_stock_level >= 0),
      purchase_price REAL NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
      regular_selling_price REAL NOT NULL DEFAULT 0 CHECK (regular_selling_price >= 0),
      discount_type TEXT NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none', 'percentage', 'fixed')),
      discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      discounted_selling_price REAL NOT NULL DEFAULT 0 CHECK (discounted_selling_price >= 0),
      final_selling_price REAL NOT NULL DEFAULT 0 CHECK (final_selling_price >= 0),
      total_purchase_value REAL NOT NULL DEFAULT 0 CHECK (total_purchase_value >= 0),
      image_url TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      purchase_number TEXT NOT NULL UNIQUE,
      tx_id TEXT NOT NULL UNIQUE,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      total_quantity INTEGER NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      purchase_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      tx_day INTEGER NOT NULL,
      tx_month INTEGER NOT NULL,
      tx_year INTEGER NOT NULL,
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id TEXT PRIMARY KEY,
      purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      category TEXT NOT NULL,
      quality TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '',
      size TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      purchase_price REAL NOT NULL CHECK (purchase_price >= 0),
      regular_selling_price REAL NOT NULL CHECK (regular_selling_price >= 0),
      discount_type TEXT NOT NULL DEFAULT 'none',
      discount_amount REAL NOT NULL DEFAULT 0,
      discounted_selling_price REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      offer_status TEXT NOT NULL DEFAULT 'active' CHECK (offer_status IN ('active', 'inactive', 'scheduled')),
      offer_start_date TEXT NOT NULL DEFAULT '',
      offer_end_date TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS discounts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      scope TEXT NOT NULL CHECK (scope IN ('product', 'category', 'variant', 'customer', 'bill')),
      target_product_id TEXT NOT NULL DEFAULT '',
      target_category TEXT NOT NULL DEFAULT '',
      target_color TEXT NOT NULL DEFAULT '',
      target_size TEXT NOT NULL DEFAULT '',
      target_customer_id TEXT NOT NULL DEFAULT '',
      discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
      discount_value REAL NOT NULL CHECK (discount_value >= 0),
      start_date TEXT NOT NULL DEFAULT '',
      end_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'scheduled', 'expired')),
      reason TEXT NOT NULL DEFAULT '',
      requires_admin_approval INTEGER NOT NULL DEFAULT 0,
      created_by_id TEXT NOT NULL,
      created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      customer_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      total_purchases REAL NOT NULL DEFAULT 0,
      total_payments REAL NOT NULL DEFAULT 0,
      outstanding_dues REAL NOT NULL DEFAULT 0,
      default_discount_type TEXT NOT NULL DEFAULT 'none' CHECK (default_discount_type IN ('none', 'percentage', 'fixed')),
      default_discount_value REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      invoice_number TEXT NOT NULL UNIQUE,
      tx_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      customer_id TEXT,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      customer_phone TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      original_subtotal REAL NOT NULL DEFAULT 0,
      product_discount_total REAL NOT NULL DEFAULT 0,
      customer_discount_total REAL NOT NULL DEFAULT 0,
      extra_bill_discount_type TEXT NOT NULL DEFAULT 'none',
      extra_bill_discount_value REAL NOT NULL DEFAULT 0,
      extra_bill_discount_amount REAL NOT NULL DEFAULT 0,
      discount_reason TEXT NOT NULL DEFAULT '',
      admin_approved_by TEXT NOT NULL DEFAULT '',
      total_discount REAL NOT NULL DEFAULT 0,
      final_payable REAL NOT NULL DEFAULT 0,
      amount_received REAL NOT NULL DEFAULT 0,
      remaining_balance REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL,
      total_cogs REAL NOT NULL DEFAULT 0,
      gross_profit REAL NOT NULL DEFAULT 0,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      tx_day INTEGER NOT NULL,
      tx_month INTEGER NOT NULL,
      tx_year INTEGER NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id TEXT PRIMARY KEY,
      sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id),
      product_code TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quality TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '',
      size TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      returned_quantity INTEGER NOT NULL DEFAULT 0,
      exchanged_quantity INTEGER NOT NULL DEFAULT 0,
      purchase_price REAL NOT NULL DEFAULT 0,
      regular_price REAL NOT NULL DEFAULT 0,
      product_discount REAL NOT NULL DEFAULT 0,
      customer_discount REAL NOT NULL DEFAULT 0,
      unit_final_price REAL NOT NULL DEFAULT 0,
      line_subtotal REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      line_cogs REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      receipt_number TEXT NOT NULL UNIQUE,
      tx_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      customer_id TEXT NOT NULL REFERENCES customers(id),
      customer_name TEXT NOT NULL,
      sale_id TEXT,
      invoice_number TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL CHECK (amount > 0),
      payment_method TEXT NOT NULL,
      previous_balance REAL NOT NULL DEFAULT 0,
      new_balance REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      tx_day INTEGER NOT NULL,
      tx_month INTEGER NOT NULL,
      tx_year INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS returns (
      id TEXT PRIMARY KEY,
      return_number TEXT NOT NULL UNIQUE,
      tx_id TEXT NOT NULL UNIQUE,
      sale_id TEXT NOT NULL REFERENCES sales(id),
      invoice_number TEXT NOT NULL,
      sale_item_id TEXT NOT NULL REFERENCES sale_items(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '',
      size TEXT NOT NULL DEFAULT '',
      customer_id TEXT,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      condition TEXT NOT NULL CHECK (condition IN ('resalable', 'damaged')),
      refund_amount REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      restocked INTEGER NOT NULL DEFAULT 0,
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      tx_day INTEGER NOT NULL,
      tx_month INTEGER NOT NULL,
      tx_year INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exchanges (
      id TEXT PRIMARY KEY,
      exchange_number TEXT NOT NULL UNIQUE,
      tx_id TEXT NOT NULL UNIQUE,
      sale_id TEXT NOT NULL REFERENCES sales(id),
      invoice_number TEXT NOT NULL,
      sale_item_id TEXT NOT NULL REFERENCES sale_items(id),
      original_product_id TEXT NOT NULL REFERENCES products(id),
      original_product_name TEXT NOT NULL,
      original_quantity INTEGER NOT NULL CHECK (original_quantity > 0),
      original_unit_price REAL NOT NULL DEFAULT 0,
      replacement_product_id TEXT NOT NULL REFERENCES products(id),
      replacement_product_name TEXT NOT NULL,
      replacement_quantity INTEGER NOT NULL CHECK (replacement_quantity > 0),
      replacement_unit_price REAL NOT NULL DEFAULT 0,
      price_difference REAL NOT NULL DEFAULT 0,
      payment_collected REAL NOT NULL DEFAULT 0,
      refund_issued REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      customer_id TEXT,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      reason TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      tx_day INTEGER NOT NULL,
      tx_month INTEGER NOT NULL,
      tx_year INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      tx_id TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      description TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      tx_day INTEGER NOT NULL,
      tx_month INTEGER NOT NULL,
      tx_year INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      quantity_delta INTEGER NOT NULL,
      previous_qty INTEGER NOT NULL,
      new_qty INTEGER NOT NULL,
      reference_id TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS discount_logs (
      id TEXT PRIMARY KEY,
      tx_id TEXT NOT NULL,
      sale_id TEXT,
      invoice_number TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL,
      discount_type TEXT NOT NULL,
      discount_value REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      product_id TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      customer_id TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      approved_by TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      tx_day INTEGER NOT NULL,
      tx_month INTEGER NOT NULL,
      tx_year INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS brands (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const ensureColumn = (table: string, col: string, definition: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition};`);
    }
  };

  ensureColumn('settings', 'invoice_config_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('products', 'brand_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'brand_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('purchase_items', 'brand_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('purchase_items', 'brand_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('purchases', 'tx_day_name', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('sales', 'tx_day_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('sales', 'tax_pct', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('sales', 'tax_amount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('sales', 'invoice_title', "TEXT NOT NULL DEFAULT 'INVOICE'");
  ensureColumn('sales', 'terms', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('sales', 'custom_company_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('sales', 'custom_company_phone', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('sales', 'custom_company_address', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('sales', 'custom_logo_url', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('sale_items', 'brand_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('sale_items', 'item_discount_type', "TEXT NOT NULL DEFAULT 'none'");
  ensureColumn('sale_items', 'item_discount_value', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('sale_items', 'is_custom', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('payments', 'tx_day_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('returns', 'tx_day_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('exchanges', 'tx_day_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('expenses', 'tx_day_name', "TEXT NOT NULL DEFAULT ''");

  // Allow nullable product_id on sale_items for custom/ad-hoc bill line items while preserving existing rows
  const saleItemsInfo = db.prepare('PRAGMA table_info(sale_items)').all() as Array<{ name: string; notnull: number }>;
  const pidCol = saleItemsInfo.find((c) => c.name === 'product_id');
  if (pidCol && pidCol.notnull === 1) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE sale_items_new (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        product_id TEXT,
        product_code TEXT NOT NULL,
        product_name TEXT NOT NULL,
        brand_name TEXT NOT NULL DEFAULT '',
        quality TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '',
        size TEXT NOT NULL DEFAULT '',
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        returned_quantity INTEGER NOT NULL DEFAULT 0,
        exchanged_quantity INTEGER NOT NULL DEFAULT 0,
        purchase_price REAL NOT NULL DEFAULT 0,
        regular_price REAL NOT NULL DEFAULT 0,
        product_discount REAL NOT NULL DEFAULT 0,
        customer_discount REAL NOT NULL DEFAULT 0,
        item_discount_type TEXT NOT NULL DEFAULT 'none',
        item_discount_value REAL NOT NULL DEFAULT 0,
        unit_final_price REAL NOT NULL DEFAULT 0,
        line_subtotal REAL NOT NULL DEFAULT 0,
        line_total REAL NOT NULL DEFAULT 0,
        line_cogs REAL NOT NULL DEFAULT 0,
        is_custom INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO sale_items_new (
        id, sale_id, product_id, product_code, product_name, brand_name, quality, color, size,
        quantity, returned_quantity, exchanged_quantity, purchase_price, regular_price,
        product_discount, customer_discount, item_discount_type, item_discount_value,
        unit_final_price, line_subtotal, line_total, line_cogs, is_custom
      )
      SELECT
        id, sale_id, product_id, product_code, product_name, brand_name, quality, color, size,
        quantity, returned_quantity, exchanged_quantity, purchase_price, regular_price,
        product_discount, customer_discount, item_discount_type, item_discount_value,
        unit_final_price, line_subtotal, line_total, line_cogs, is_custom
      FROM sale_items;
      DROP TABLE sale_items;
      ALTER TABLE sale_items_new RENAME TO sale_items;
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Non-destructive authentication columns & token store (preserving all existing records)
  ensureColumn('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'email_verification_sent_at', "TEXT NOT NULL DEFAULT ''");

  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      used_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_tokens_hash ON auth_tokens(token_hash);
    CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);

    CREATE TABLE IF NOT EXISTS login_attempts (
      attempt_key TEXT PRIMARY KEY,
      key_type TEXT NOT NULL CHECK (key_type IN ('identifier', 'ip')),
      identifier TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      failure_count INTEGER NOT NULL DEFAULT 0,
      window_start_ms INTEGER NOT NULL DEFAULT 0,
      blocked_until_ms INTEGER NOT NULL DEFAULT 0,
      lockout_level INTEGER NOT NULL DEFAULT 0,
      last_attempt_ms INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_login_attempts_blocked ON login_attempts(blocked_until_ms);

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      actor_uid TEXT NOT NULL DEFAULT '',
      actor_role TEXT NOT NULL DEFAULT '',
      identifier TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      severity TEXT NOT NULL DEFAULT 'info',
      details TEXT NOT NULL DEFAULT '',
      created_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_security_audit_created ON security_audit_logs(created_at_utc);

    CREATE TABLE IF NOT EXISTS delivery_otp_challenges (
      order_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      customer_uid TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      otp_encrypted TEXT NOT NULL DEFAULT '',
      otp_last2 TEXT NOT NULL DEFAULT '',
      expires_at_ms INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      locked_until_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'verified', 'expired', 'locked', 'overridden')),
      verified_by_uid TEXT NOT NULL DEFAULT '',
      override_reason TEXT NOT NULL DEFAULT '',
      override_by_uid TEXT NOT NULL DEFAULT '',
      verified_at_utc TEXT NOT NULL DEFAULT '',
      created_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_delivery_otp_shop ON delivery_otp_challenges(shop_id);
    CREATE INDEX IF NOT EXISTS idx_delivery_otp_customer ON delivery_otp_challenges(customer_uid);

    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      shop_id TEXT NOT NULL DEFAULT '',
      endpoint TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      status TEXT NOT NULL DEFAULT 'success',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      details TEXT NOT NULL DEFAULT '',
      created_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage_logs(created_at_utc);
    CREATE INDEX IF NOT EXISTS idx_ai_usage_uid ON ai_usage_logs(uid, created_at_utc);

    CREATE TABLE IF NOT EXISTS storage_files (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL CHECK (provider IN ('firebase', 'cloudflare_r2', 'backblaze_b2', 'supabase')),
      object_key TEXT NOT NULL,
      shop_id TEXT NOT NULL DEFAULT 'PLATFORM',
      owner_uid TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general',
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
      sha256 TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
      public_url TEXT NOT NULL DEFAULT '',
      backup_status TEXT NOT NULL DEFAULT 'none' CHECK (backup_status IN ('none', 'pending', 'verified', 'failed')),
      backup_provider TEXT NOT NULL DEFAULT '',
      backup_object_key TEXT NOT NULL DEFAULT '',
      backup_verified_at_utc TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'migrating', 'deleted')),
      created_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_storage_files_shop ON storage_files(shop_id, status);
    CREATE INDEX IF NOT EXISTS idx_storage_files_sha ON storage_files(shop_id, sha256, status);
    CREATE INDEX IF NOT EXISTS idx_storage_files_provider ON storage_files(provider, status);

    CREATE TABLE IF NOT EXISTS storage_usage_monthly (
      month_key TEXT NOT NULL,
      provider TEXT NOT NULL CHECK (provider IN ('firebase', 'cloudflare_r2', 'backblaze_b2', 'supabase')),
      bytes_uploaded INTEGER NOT NULL DEFAULT 0,
      bytes_downloaded INTEGER NOT NULL DEFAULT 0,
      uploads_count INTEGER NOT NULL DEFAULT 0,
      downloads_count INTEGER NOT NULL DEFAULT 0,
      failed_uploads_count INTEGER NOT NULL DEFAULT 0,
      dedup_saved_bytes INTEGER NOT NULL DEFAULT 0,
      updated_at_utc TEXT NOT NULL,
      PRIMARY KEY (month_key, provider)
    );

    CREATE TABLE IF NOT EXISTS storage_provider_configs (
      provider TEXT PRIMARY KEY CHECK (provider IN ('firebase', 'cloudflare_r2', 'backblaze_b2', 'supabase')),
      enabled INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 10,
      max_storage_bytes INTEGER NOT NULL DEFAULT 1073741824,
      max_monthly_upload_bytes INTEGER NOT NULL DEFAULT 2147483648,
      max_monthly_download_bytes INTEGER NOT NULL DEFAULT 2147483648,
      paid_upgrade_approved INTEGER NOT NULL DEFAULT 0,
      billing_warning_sent_at TEXT NOT NULL DEFAULT '',
      updated_by_uid TEXT NOT NULL DEFAULT '',
      updated_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS storage_audit_logs (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT '',
      file_id TEXT NOT NULL DEFAULT '',
      shop_id TEXT NOT NULL DEFAULT '',
      actor_uid TEXT NOT NULL DEFAULT '',
      severity TEXT NOT NULL DEFAULT 'info',
      title_en TEXT NOT NULL DEFAULT '',
      title_ur TEXT NOT NULL DEFAULT '',
      message_en TEXT NOT NULL DEFAULT '',
      message_ur TEXT NOT NULL DEFAULT '',
      created_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_storage_audit_created ON storage_audit_logs(created_at_utc);

    CREATE TABLE IF NOT EXISTS invoice_verifications (
      verification_id TEXT PRIMARY KEY,
      invoice_number TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      shop_code TEXT NOT NULL DEFAULT '',
      customer_label TEXT NOT NULL DEFAULT 'Customer',
      items_json TEXT NOT NULL DEFAULT '[]',
      final_payable REAL NOT NULL DEFAULT 0,
      amount_received REAL NOT NULL DEFAULT 0,
      remaining_balance REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'PKR',
      tx_date TEXT NOT NULL DEFAULT '',
      tx_time TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'valid',
      integrity_code TEXT NOT NULL DEFAULT '',
      registered_by_uid TEXT NOT NULL DEFAULT '',
      updated_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_inv_verify_shop ON invoice_verifications(shop_id, invoice_number);

    CREATE TABLE IF NOT EXISTS employee_print_audit (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      sale_id TEXT NOT NULL DEFAULT '',
      invoice_number TEXT NOT NULL,
      employee_uid TEXT NOT NULL,
      employee_code TEXT NOT NULL DEFAULT '',
      employee_name TEXT NOT NULL,
      employee_email TEXT NOT NULL DEFAULT '',
      customer_ref TEXT NOT NULL DEFAULT '',
      products_summary TEXT NOT NULL DEFAULT '',
      total_qty INTEGER NOT NULL DEFAULT 0,
      sale_amount REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      amount_received REAL NOT NULL DEFAULT 0,
      remaining_balance REAL NOT NULL DEFAULT 0,
      printer_name TEXT NOT NULL DEFAULT 'System Print',
      connection_type TEXT NOT NULL DEFAULT 'system_print',
      paper_size TEXT NOT NULL DEFAULT '80mm',
      color_mode TEXT NOT NULL DEFAULT 'monochrome',
      print_status TEXT NOT NULL DEFAULT 'sent',
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      copy_type TEXT NOT NULL DEFAULT 'ORIGINAL SALE',
      copies INTEGER NOT NULL DEFAULT 1,
      failure_reason TEXT NOT NULL DEFAULT '',
      server_timestamp_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_emp_print_shop_ts ON employee_print_audit(shop_id, server_timestamp_utc);
    CREATE INDEX IF NOT EXISTS idx_emp_print_emp ON employee_print_audit(shop_id, employee_uid);

    CREATE TABLE IF NOT EXISTS invoice_status_history (
      id TEXT PRIMARY KEY,
      verification_id TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      invoice_number TEXT NOT NULL,
      prev_status TEXT NOT NULL DEFAULT '',
      new_status TEXT NOT NULL,
      prev_total REAL NOT NULL DEFAULT 0,
      new_total REAL NOT NULL DEFAULT 0,
      actor_uid TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      server_timestamp_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_inv_hist_ver ON invoice_status_history(verification_id, server_timestamp_utc);

    CREATE TABLE IF NOT EXISTS app_metadata (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      app_name TEXT NOT NULL DEFAULT 'Muzammil Collection',
      original_creation_iso TEXT NOT NULL DEFAULT '',
      creation_verified INTEGER NOT NULL DEFAULT 0,
      creation_source TEXT NOT NULL DEFAULT '',
      locked_by_uid TEXT NOT NULL DEFAULT '',
      locked_by_email TEXT NOT NULL DEFAULT '',
      locked_at_utc TEXT NOT NULL DEFAULT '',
      last_major_upgrade_date TEXT NOT NULL DEFAULT '2026-12-20',
      last_code_update_date TEXT NOT NULL DEFAULT '2026-12-20',
      current_version TEXT NOT NULL DEFAULT '2.5.0',
      updated_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS source_zip_history (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      filename TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      file_count INTEGER NOT NULL DEFAULT 0,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT NOT NULL DEFAULT '',
      actor_uid TEXT NOT NULL DEFAULT '',
      actor_email TEXT NOT NULL DEFAULT '',
      created_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_zip_hist_created ON source_zip_history(created_at_utc);
  `);

  const now = getKarachiNow().isoKarachi;
  const nowUtc = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO settings (id, updated_at) VALUES (1, ?)
  `).run(now);
  db.prepare(`
    UPDATE settings SET designer_name = 'Malik Hassan Ayub'
    WHERE id = 1 AND (designer_name = '' OR designer_name = 'HASSAN AYUB')
  `).run();
  db.prepare(`
    INSERT OR IGNORE INTO app_metadata (
      id, app_name, original_creation_iso, creation_verified, creation_source,
      last_major_upgrade_date, last_code_update_date, current_version, updated_at_utc
    ) VALUES (1, 'Muzammil Collection', '', 0, '', '2026-12-20', '2026-12-20', '2.5.0', ?)
  `).run(nowUtc);
}

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function logAudit(
  action: string,
  entityType: string,
  entityId: string,
  details: string,
  employeeId: string,
  employeeName: string
): void {
  const stamp = getKarachiNow();
  db.prepare(`
    INSERT INTO audit_logs (id, action, entity_type, entity_id, details, employee_id, employee_name, tx_date, tx_time, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    action,
    entityType,
    entityId,
    details,
    employeeId,
    employeeName,
    stamp.txDate,
    stamp.txTime,
    stamp.isoKarachi
  );
}
