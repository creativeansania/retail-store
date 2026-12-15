-- ============================================================================
-- KSS RETAIL STORE (STANDALONE FABRIC POS & INVENTORY) — SUPABASE POSTGRESQL
-- 100% Standalone (Zero Odoo dependency). Multi-store ready, RSBT first.
-- ============================================================================

-- 1. OUTLETS / TOKO / GUDANG
CREATE TABLE IF NOT EXISTS outlets (
  id SERIAL PRIMARY KEY,
  code VARCHAR(24) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  address TEXT DEFAULT '',
  phone VARCHAR(40) DEFAULT '',
  receipt_header TEXT DEFAULT 'KSS RETAIL STORE',
  receipt_footer TEXT DEFAULT 'Terima kasih telah berbelanja!',
  tax_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 11.00,
  tax_mode VARCHAR(20) NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive')),
  petty_cash_balance NUMERIC(16,2) NOT NULL DEFAULT 0,
  main_cash_balance NUMERIC(16,2) NOT NULL DEFAULT 0,
  max_cashier_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00,
  allow_cashier_price_edit BOOLEAN NOT NULL DEFAULT FALSE,
  is_main_warehouse BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. USERS (1 User = 1 Toko untuk store_manager & cashier)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('super_admin', 'store_manager', 'cashier')),
  outlet_id INT REFERENCES outlets(id) ON DELETE SET NULL,
  token_version INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_outlet ON users(outlet_id);

-- 3. ARTIKEL KAIN (Parent Template: misal Voal Ultrafine, Ceruty Babydoll, Kain BS)
CREATE TABLE IF NOT EXISTS fabric_articles (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Kain Roll',
  tracking_type VARCHAR(20) NOT NULL DEFAULT 'roll' CHECK (tracking_type IN ('roll', 'bulk')),
  base_uom VARCHAR(16) NOT NULL DEFAULT 'yard' CHECK (base_uom IN ('yard', 'meter', 'kg')),
  description TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. VARIAN WARNA / MOTIF KAIN (Child SKU per warna)
CREATE TABLE IF NOT EXISTS fabric_variants (
  id SERIAL PRIMARY KEY,
  article_id INT NOT NULL REFERENCES fabric_articles(id) ON DELETE CASCADE,
  sku VARCHAR(80) NOT NULL UNIQUE,
  barcode VARCHAR(80) DEFAULT '',
  color_name VARCHAR(100) NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  tracking_type VARCHAR(20) NOT NULL DEFAULT 'roll' CHECK (tracking_type IN ('roll', 'bulk')),
  base_uom VARCHAR(16) NOT NULL DEFAULT 'yard' CHECK (base_uom IN ('yard', 'meter', 'kg')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_variants_article ON fabric_variants(article_id);
CREATE INDEX IF NOT EXISTS idx_variants_barcode ON fabric_variants(barcode);

-- 5. HARGA PER TOKO (Yard & Meter, Ecer / Grosir / Full Roll) + Stok Bulk BS (Kg)
CREATE TABLE IF NOT EXISTS outlet_variant_prices (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
  variant_id INT NOT NULL REFERENCES fabric_variants(id) ON DELETE CASCADE,
  retail_price_yard NUMERIC(16,2) NOT NULL DEFAULT 0,
  retail_price_meter NUMERIC(16,2) NOT NULL DEFAULT 0,
  wholesale_min_qty NUMERIC(12,3) NOT NULL DEFAULT 10,
  wholesale_price_yard NUMERIC(16,2) NOT NULL DEFAULT 0,
  wholesale_price_meter NUMERIC(16,2) NOT NULL DEFAULT 0,
  roll_price_yard NUMERIC(16,2) NOT NULL DEFAULT 0,
  roll_price_meter NUMERIC(16,2) NOT NULL DEFAULT 0,
  bulk_price_kg NUMERIC(16,2) NOT NULL DEFAULT 0,
  qty_bulk NUMERIC(14,3) NOT NULL DEFAULT 0,
  avg_cost NUMERIC(16,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_outlet_variant UNIQUE (outlet_id, variant_id)
);
CREATE INDEX IF NOT EXISTS idx_ovp_outlet ON outlet_variant_prices(outlet_id);

-- 6. SUPPLIERS & CUSTOMERS
CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(40) DEFAULT '',
  address TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(40) DEFAULT '',
  address TEXT DEFAULT '',
  customer_type VARCHAR(24) NOT NULL DEFAULT 'retail' CHECK (customer_type IN ('retail', 'wholesale', 'tailor')),
  credit_limit NUMERIC(16,2) NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. PEMBELIAN SUPPLIER / BARANG MASUK (AP)
CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  purchase_number VARCHAR(60) NOT NULL UNIQUE,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  supplier_id INT REFERENCES suppliers(id) ON DELETE SET NULL,
  supplier_name VARCHAR(150) NOT NULL DEFAULT 'Supplier Umum',
  invoice_ref VARCHAR(100) DEFAULT '',
  total_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  due_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
  due_date DATE NULL,
  receive_status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (receive_status IN ('pending', 'partial', 'received')),
  received_at TIMESTAMPTZ NULL,
  received_by INT REFERENCES users(id) ON DELETE SET NULL,
  received_by_name VARCHAR(100) DEFAULT '',
  notes TEXT DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_purchases_outlet ON purchases(outlet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_status ON purchases(payment_status);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id SERIAL PRIMARY KEY,
  purchase_id INT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  variant_id INT NOT NULL REFERENCES fabric_variants(id) ON DELETE RESTRICT,
  variant_name VARCHAR(255) NOT NULL,
  uom VARCHAR(16) NOT NULL DEFAULT 'yard',
  roll_count INT NOT NULL DEFAULT 0,
  total_qty NUMERIC(14,3) NOT NULL DEFAULT 0,
  cost_per_unit NUMERIC(16,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(16,2) NOT NULL DEFAULT 0,
  dye_lot VARCHAR(80) DEFAULT '',
  planned_roll_lengths JSONB NOT NULL DEFAULT '[]'::jsonb,
  received_qty NUMERIC(14,3) NOT NULL DEFAULT 0,
  received_roll_count INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS purchase_payments (
  id SERIAL PRIMARY KEY,
  purchase_id INT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  amount NUMERIC(16,2) NOT NULL,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'transfer' CHECK (payment_method IN ('cash', 'transfer', 'qris', 'edc')),
  payment_ref VARCHAR(100) DEFAULT '',
  notes TEXT DEFAULT '',
  paid_by INT REFERENCES users(id) ON DELETE SET NULL,
  paid_by_name VARCHAR(100) DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. ROLL FISIK KAIN (Inventory Roll / Lot dengan Batch Costing & Barcode Roll)
CREATE TABLE IF NOT EXISTS fabric_rolls (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
  variant_id INT NOT NULL REFERENCES fabric_variants(id) ON DELETE RESTRICT,
  roll_code VARCHAR(60) NOT NULL UNIQUE,
  barcode VARCHAR(60) NOT NULL UNIQUE,
  dye_lot VARCHAR(80) DEFAULT '',
  uom VARCHAR(16) NOT NULL DEFAULT 'yard' CHECK (uom IN ('yard', 'meter')),
  initial_qty NUMERIC(14,3) NOT NULL DEFAULT 0,
  remaining_qty NUMERIC(14,3) NOT NULL DEFAULT 0,
  cost_per_unit NUMERIC(16,2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'sealed' CHECK (
    status IN ('sealed', 'opened', 'remnant', 'empty', 'returned_supplier', 'downgraded_bs', 'in_transit')
  ),
  purchase_id INT REFERENCES purchases(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rolls_outlet_variant ON fabric_rolls(outlet_id, variant_id, status);
CREATE INDEX IF NOT EXISTS idx_rolls_barcode ON fabric_rolls(barcode);

-- 9. SHIFT KASIR
CREATE TABLE IF NOT EXISTS shifts (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  user_name VARCHAR(100) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_cash NUMERIC(16,2) NOT NULL DEFAULT 0,
  expected_cash NUMERIC(16,2) NOT NULL DEFAULT 0,
  counted_cash NUMERIC(16,2) NULL,
  cash_difference NUMERIC(16,2) NULL,
  total_sales NUMERIC(16,2) NOT NULL DEFAULT 0,
  total_orders INT NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_shifts_outlet_status ON shifts(outlet_id, status);

-- 10. TRANSAKSI PENJUALAN POS (Split Payment + DP/Piutang AR + PPN Toggle + HPP)
CREATE TABLE IF NOT EXISTS sales_orders (
  id SERIAL PRIMARY KEY,
  order_number VARCHAR(60) NOT NULL UNIQUE,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  shift_id INT REFERENCES shifts(id) ON DELETE SET NULL,
  cashier_id INT REFERENCES users(id) ON DELETE SET NULL,
  cashier_name VARCHAR(100) NOT NULL,
  customer_id INT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(150) NOT NULL DEFAULT 'Walk-in Customer',
  customer_phone VARCHAR(40) DEFAULT '',
  subtotal NUMERIC(16,2) NOT NULL DEFAULT 0,
  discount_total NUMERIC(16,2) NOT NULL DEFAULT 0,
  tax_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  tax_mode VARCHAR(20) NOT NULL DEFAULT 'exclusive',
  tax_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(16,2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(16,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  due_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  change_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
  due_date DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'returned', 'voided')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_orders_outlet_created ON sales_orders(outlet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON sales_orders(outlet_id, payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_shift ON sales_orders(shift_id);

CREATE TABLE IF NOT EXISTS sales_order_lines (
  id SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  variant_id INT NOT NULL REFERENCES fabric_variants(id) ON DELETE RESTRICT,
  roll_id INT REFERENCES fabric_rolls(id) ON DELETE SET NULL,
  roll_code VARCHAR(60) DEFAULT '',
  dye_lot VARCHAR(80) DEFAULT '',
  sku VARCHAR(80) DEFAULT '',
  product_name VARCHAR(255) NOT NULL,
  sale_mode VARCHAR(20) NOT NULL DEFAULT 'retail' CHECK (sale_mode IN ('full_roll', 'retail', 'wholesale', 'bulk')),
  sold_qty NUMERIC(14,3) NOT NULL DEFAULT 1,
  sold_uom VARCHAR(16) NOT NULL DEFAULT 'yard',
  base_qty_deducted NUMERIC(14,3) NOT NULL DEFAULT 1,
  base_uom VARCHAR(16) NOT NULL DEFAULT 'yard',
  unit_price NUMERIC(16,2) NOT NULL DEFAULT 0,
  discount_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(16,2) NOT NULL DEFAULT 0,
  cost_per_base_unit NUMERIC(16,2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(16,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_order_lines_order ON sales_order_lines(order_id);

CREATE TABLE IF NOT EXISTS sales_payments (
  id SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  shift_id INT REFERENCES shifts(id) ON DELETE SET NULL,
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'qris', 'transfer', 'edc')),
  amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  payment_ref VARCHAR(100) DEFAULT '',
  is_installment BOOLEAN NOT NULL DEFAULT FALSE,
  received_by INT REFERENCES users(id) ON DELETE SET NULL,
  received_by_name VARCHAR(100) DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sales_payments_order ON sales_payments(order_id);
CREATE INDEX IF NOT EXISTS idx_sales_payments_shift ON sales_payments(shift_id);

-- 11. RETUR PENJUALAN & RETUR SUPPLIER
CREATE TABLE IF NOT EXISTS sales_returns (
  id SERIAL PRIMARY KEY,
  return_number VARCHAR(60) NOT NULL UNIQUE,
  order_id INT NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  shift_id INT REFERENCES shifts(id) ON DELETE SET NULL,
  return_type VARCHAR(24) NOT NULL DEFAULT 'remnant_roll' CHECK (return_type IN ('full_roll', 'remnant_roll', 'downgrade_bs')),
  refund_method VARCHAR(24) NOT NULL DEFAULT 'cash' CHECK (refund_method IN ('cash', 'transfer', 'exchange', 'reduce_ar')),
  refund_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  reason TEXT DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_returns (
  id SERIAL PRIMARY KEY,
  return_number VARCHAR(60) NOT NULL UNIQUE,
  purchase_id INT REFERENCES purchases(id) ON DELETE SET NULL,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  supplier_id INT REFERENCES suppliers(id) ON DELETE SET NULL,
  supplier_name VARCHAR(150) DEFAULT '',
  roll_id INT REFERENCES fabric_rolls(id) ON DELETE SET NULL,
  roll_code VARCHAR(60) DEFAULT '',
  returned_qty NUMERIC(14,3) NOT NULL DEFAULT 0,
  uom VARCHAR(16) NOT NULL DEFAULT 'yard',
  credit_amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  reason TEXT DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. TRANSFER ANTAR TOKO / GUDANG
CREATE TABLE IF NOT EXISTS stock_transfers (
  id SERIAL PRIMARY KEY,
  transfer_number VARCHAR(60) NOT NULL UNIQUE,
  from_outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  to_outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit', 'received', 'cancelled')),
  notes TEXT DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(100) DEFAULT '',
  received_by INT REFERENCES users(id) ON DELETE SET NULL,
  received_by_name VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  received_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS stock_transfer_lines (
  id SERIAL PRIMARY KEY,
  transfer_id INT NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  variant_id INT NOT NULL REFERENCES fabric_variants(id) ON DELETE RESTRICT,
  variant_name VARCHAR(255) NOT NULL,
  roll_id INT REFERENCES fabric_rolls(id) ON DELETE SET NULL,
  roll_code VARCHAR(60) DEFAULT '',
  qty NUMERIC(14,3) NOT NULL DEFAULT 0,
  uom VARCHAR(16) NOT NULL DEFAULT 'yard',
  cost_per_unit NUMERIC(16,2) NOT NULL DEFAULT 0
);

-- 13. KARTU STOK / MUTASI STOK LENGKAP
CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
  variant_id INT NOT NULL REFERENCES fabric_variants(id) ON DELETE CASCADE,
  roll_id INT REFERENCES fabric_rolls(id) ON DELETE SET NULL,
  roll_code VARCHAR(60) DEFAULT '',
  movement_type VARCHAR(30) NOT NULL CHECK (
    movement_type IN (
      'opening_stock', 'purchase_in', 'sale_out', 'sale_return',
      'purchase_return', 'roll_writeoff', 'downgrade_bs', 'opname',
      'transfer_in', 'transfer_out'
    )
  ),
  qty_change NUMERIC(14,3) NOT NULL DEFAULT 0,
  qty_after NUMERIC(14,3) NOT NULL DEFAULT 0,
  uom VARCHAR(16) NOT NULL DEFAULT 'yard',
  cost_impact NUMERIC(16,2) NOT NULL DEFAULT 0,
  reference VARCHAR(120) DEFAULT '',
  notes TEXT DEFAULT '',
  created_by_name VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stock_mov_outlet ON stock_movements(outlet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_mov_variant ON stock_movements(variant_id);

-- 14. KAS KECIL, PENGELUARAN TOKO, SETORAN HARIAN & TOP-UP
CREATE TABLE IF NOT EXISTS cash_transactions (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  shift_id INT REFERENCES shifts(id) ON DELETE SET NULL,
  tx_type VARCHAR(24) NOT NULL CHECK (tx_type IN ('expense', 'deposit_bank', 'petty_topup', 'main_cash_topup')),
  funding_source VARCHAR(24) NOT NULL DEFAULT 'cash_drawer' CHECK (funding_source IN ('cash_drawer', 'petty_cash', 'bank', 'main_cash')),
  category VARCHAR(80) NOT NULL DEFAULT 'Operasional',
  amount NUMERIC(16,2) NOT NULL DEFAULT 0,
  description TEXT DEFAULT '',
  receipt_image TEXT NULL,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  user_name VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cash_tx_outlet ON cash_transactions(outlet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_tx_shift ON cash_transactions(shift_id);

-- Ensure Supabase service_role (sb_secret_*) has full server-side access to all tables & sequences
-- Idempotent upgrades for existing databases
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS main_cash_balance NUMERIC(16,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'purchases' AND column_name = 'receive_status'
  ) THEN
    ALTER TABLE purchases ADD COLUMN receive_status VARCHAR(24) NOT NULL DEFAULT 'received';
    ALTER TABLE purchases ALTER COLUMN receive_status SET DEFAULT 'pending';
    ALTER TABLE purchases ADD CONSTRAINT purchases_receive_status_check CHECK (receive_status IN ('pending', 'received'));
  END IF;
END $$;

ALTER TABLE purchases ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ NULL;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS received_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS received_by_name VARCHAR(100) DEFAULT '';

ALTER TABLE purchase_lines ADD COLUMN IF NOT EXISTS planned_roll_lengths JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE purchase_lines ADD COLUMN IF NOT EXISTS received_qty NUMERIC(14,3) NOT NULL DEFAULT 0;
ALTER TABLE purchase_lines ADD COLUMN IF NOT EXISTS received_roll_count INT NOT NULL DEFAULT 0;

ALTER TABLE cash_transactions DROP CONSTRAINT IF EXISTS cash_transactions_tx_type_check;
ALTER TABLE cash_transactions ADD CONSTRAINT cash_transactions_tx_type_check
  CHECK (tx_type IN ('expense', 'deposit_bank', 'petty_topup', 'main_cash_topup'));

ALTER TABLE cash_transactions DROP CONSTRAINT IF EXISTS cash_transactions_funding_source_check;
ALTER TABLE cash_transactions ADD CONSTRAINT cash_transactions_funding_source_check
  CHECK (funding_source IN ('cash_drawer', 'petty_cash', 'bank', 'main_cash'));

-- Lightweight flag so list/report queries never pull base64 receipt_image blobs (saves Supabase 5GB egress)
ALTER TABLE cash_transactions
  ADD COLUMN IF NOT EXISTS has_receipt BOOLEAN GENERATED ALWAYS AS (receipt_image IS NOT NULL AND receipt_image <> '') STORED;

-- Cashier discount limit, price edit lock, and partial PO receiving
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS max_cashier_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00;
ALTER TABLE outlets ADD COLUMN IF NOT EXISTS allow_cashier_price_edit BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_receive_status_check;
ALTER TABLE purchases ADD CONSTRAINT purchases_receive_status_check
  CHECK (receive_status IN ('pending', 'partial', 'received'));

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
