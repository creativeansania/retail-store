import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { createClient } from '@supabase/supabase-js';

function randomPassword(len = 14) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(0, chars.length)];
  return out;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq !== -1) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function main() {
  console.log('=== Seeding KSS Retail Store (RSBT — Toko Bukit Tinggi) ===\n');

  // 1. Seed initial store: RSBT (Toko Bukit Tinggi)
  const { data: outlet, error: outErr } = await supabase
    .from('outlets')
    .upsert(
      {
        code: 'RSBT',
        name: 'KSS Retail Store — Bukit Tinggi',
        address: 'Bukit Tinggi, Sumatera Barat',
        phone: '',
        receipt_header: 'KSS RETAIL STORE\nBUKIT TINGGI',
        receipt_footer: 'Terima kasih telah berbelanja di KSS Retail Store!',
        tax_enabled: false,
        tax_rate: 11,
        tax_mode: 'exclusive',
        is_main_warehouse: false,
        is_active: true
      },
      { onConflict: 'code' }
    )
    .select()
    .single();
  if (outErr) throw new Error('Gagal seed outlet RSBT: ' + outErr.message);
  console.log('Seeded Outlet:', outlet.code, '-', outlet.name, `(id=${outlet.id})`);

  // 2. Seed Default Accounts for all 3 Roles (super_admin, store_manager, cashier)
  const defaultUsers = [
    {
      name: 'Owner / Super Admin KSS',
      email: 'admin@kantiss.com',
      pass: process.env.SEED_ADMIN_PASSWORD || randomPassword(16),
      role: 'super_admin'
    },
    {
      name: 'Kepala Toko RSBT',
      email: 'manager@kantiss.com',
      pass: process.env.SEED_MANAGER_PASSWORD || randomPassword(14),
      role: 'store_manager'
    },
    {
      name: 'Kasir RSBT',
      email: 'kasir@kantiss.com',
      pass: process.env.SEED_CASHIER_PASSWORD || randomPassword(14),
      role: 'cashier'
    }
  ];

  for (const u of defaultUsers) {
    const { data: existingUser } = await supabase
      .from('users')
      .select('id, email, role')
      .eq('email', u.email)
      .maybeSingle();

    if (!existingUser) {
      const hash = await bcrypt.hash(u.pass, 10);
      const { data: created, error: uErr } = await supabase
        .from('users')
        .insert({
          name: u.name,
          email: u.email,
          password_hash: hash,
          role: u.role,
          outlet_id: outlet.id,
          is_active: true
        })
        .select('id, name, email, role')
        .single();
      if (uErr) throw new Error(`Gagal seed ${u.role}: ` + uErr.message);
      console.log(`Created ${u.role}:`, created, '| Default password:', u.pass);
    } else {
      console.log(`User (${existingUser.role}) already exists:`, existingUser.email);
    }
  }

  // 3. Seed Default Suppliers (PT. Kanti Sehati Sukses + Supplier Umum)
  await supabase.from('suppliers').upsert(
    [
      { code: 'SUP-KSS', name: 'PT. Kanti Sehati Sukses', notes: 'Supplier utama kain' },
      { code: 'SUP-LUAR', name: 'Supplier Luar / Umum', notes: 'Supplier eksternal' }
    ],
    { onConflict: 'code' }
  );
  console.log('Seeded Default Suppliers: SUP-KSS, SUP-LUAR');

  // 4. Seed Default Walk-in Customer
  await supabase.from('customers').upsert(
    [
      { code: 'CUST-WALKIN', name: 'Walk-in Customer', customer_type: 'retail', notes: 'Pelanggan umum langsung bayar' }
    ],
    { onConflict: 'code' }
  );
  console.log('Seeded Default Customer: Walk-in Customer');

  // 5. Seed Default BS Kiloan Article + Variant so "Downgrade ke BS (Kg)" works out of the box!
  const { data: bsArt } = await supabase
    .from('fabric_articles')
    .upsert(
      {
        code: 'KAIN-BS',
        name: 'Kain BS / Kiloan',
        category: 'BS Kiloan',
        tracking_type: 'bulk',
        base_uom: 'kg',
        description: 'Kain BS / potongan kiloan (Kg)'
      },
      { onConflict: 'code' }
    )
    .select()
    .single();

  if (bsArt) {
    const { data: bsVar } = await supabase
      .from('fabric_variants')
      .upsert(
        {
          article_id: bsArt.id,
          sku: 'BS-CAMPUR-KG',
          barcode: 'BS-CAMPUR-KG',
          color_name: 'Campur / BS',
          full_name: 'Kain BS / Kiloan — Campur',
          tracking_type: 'bulk',
          base_uom: 'kg'
        },
        { onConflict: 'sku' }
      )
      .select()
      .single();

    if (bsVar) {
      await supabase.from('outlet_variant_prices').upsert(
        {
          outlet_id: outlet.id,
          variant_id: bsVar.id,
          bulk_price_kg: 45000,
          qty_bulk: 0,
          avg_cost: 0
        },
        { onConflict: 'outlet_id,variant_id' }
      );
      console.log('Seeded Default BS Kiloan SKU: BS-CAMPUR-KG');
    }
  }

  console.log('\n=== SEED KSS RETAIL STORE COMPLETE ===');
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
