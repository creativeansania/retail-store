import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round2, round3 } from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletParam = searchParams.get('outlet_id');
  const outletId = auth.user.role === 'super_admin' && outletParam === 'all'
    ? null
    : resolveOutletId(auth.user, outletParam);

  const now = new Date();
  const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const defaultTo = now.toISOString().slice(0, 10);
  const fromDate = searchParams.get('from') || defaultFrom;
  const toDate = searchParams.get('to') || defaultTo;
  const fromIso = `${fromDate}T00:00:00+07:00`;
  const toIso = `${toDate}T23:59:59+07:00`;
  const showCost = canViewCost(auth.user);

  const scope = (q) => (outletId ? q.eq('outlet_id', outletId) : q);

  const [ordersRes, linesRes, paymentsRes, cashRes, returnsRes, writeoffRes, rollsRes, bulkRes, arRes, apRes] =
    await Promise.all([
      scope(supabaseServer.from('sales_orders').select('grand_total, tax_amount, total_cost').gte('created_at', fromIso).lte('created_at', toIso).neq('status', 'voided')),
      supabaseServer.from('sales_order_lines').select('product_name, sold_qty, sold_uom, subtotal, total_cost, order:sales_orders!inner(outlet_id, created_at, status)').gte('order.created_at', fromIso).lte('order.created_at', toIso).neq('order.status', 'voided'),
      scope(supabaseServer.from('sales_payments').select('payment_method, amount').gte('paid_at', fromIso).lte('paid_at', toIso)),
      scope(supabaseServer.from('cash_transactions').select('tx_type, funding_source, category, amount').gte('created_at', fromIso).lte('created_at', toIso)),
      scope(supabaseServer.from('sales_returns').select('refund_amount, refund_method, return_type, items').gte('created_at', fromIso).lte('created_at', toIso)),
      scope(supabaseServer.from('stock_movements').select('qty_change, cost_impact, uom').eq('movement_type', 'roll_writeoff').gte('created_at', fromIso).lte('created_at', toIso)),
      scope(supabaseServer.from('fabric_rolls').select('outlet_id, variant_id, status, remaining_qty, uom, cost_per_unit').in('status', ['sealed', 'opened', 'remnant'])),
      scope(supabaseServer.from('outlet_variant_prices').select('outlet_id, variant_id, qty_bulk, avg_cost')),
      scope(supabaseServer.from('sales_orders').select('id, order_number, customer_name, customer_phone, grand_total, paid_amount, due_amount, due_date, created_at').in('payment_status', ['unpaid', 'partial']).order('due_date', { ascending: true })),
      showCost
        ? scope(supabaseServer.from('purchases').select('id, purchase_number, supplier_name, invoice_ref, total_amount, paid_amount, due_amount, due_date, created_at').in('payment_status', ['unpaid', 'partial']).order('due_date', { ascending: true }))
        : Promise.resolve({ data: [] })
    ]);

  const orders = ordersRes.data || [];
  const totalRevenue = round2(orders.reduce((s, o) => s + Number(o.grand_total || 0), 0));
  const totalTax = round2(orders.reduce((s, o) => s + Number(o.tax_amount || 0), 0));
  const totalRefunds = round2((returnsRes.data || []).reduce((s, r) => s + Number(r.refund_amount || 0), 0));
  const netRevenue = round2(totalRevenue - totalRefunds);

  const grossHpp = round2(orders.reduce((s, o) => s + Number(o.total_cost || 0), 0));
  const returnedHpp = round2(
    (returnsRes.data || []).reduce((sum, r) => {
      if (r.return_type === 'downgrade_bs') return sum;
      const itemsCost = Array.isArray(r.items)
        ? r.items.reduce((acc, it) => acc + Number(it.returned_cost || 0), 0)
        : 0;
      return sum + itemsCost;
    }, 0)
  );
  const totalHpp = Math.max(0, round2(grossHpp - returnedHpp));
  const writeoffCost = round2((writeoffRes.data || []).reduce((s, m) => s + Math.abs(Number(m.cost_impact || 0)), 0));
  const writeoffQty = round3((writeoffRes.data || []).reduce((s, m) => s + Math.abs(Number(m.qty_change || 0)), 0));

  const allCashTx = cashRes.data || [];
  const storeExpenses = allCashTx.filter((c) => c.tx_type === 'expense' && c.funding_source !== 'main_cash');
  const mainCashExpenses = allCashTx.filter((c) => c.tx_type === 'expense' && c.funding_source === 'main_cash');
  const visibleExpenses = showCost ? [...storeExpenses, ...mainCashExpenses] : storeExpenses;
  const deposits = allCashTx.filter((c) => c.tx_type === 'deposit_bank');

  const totalStoreExpenses = round2(storeExpenses.reduce((s, e) => s + Number(e.amount || 0), 0));
  const totalMainCashExpenses = round2(mainCashExpenses.reduce((s, e) => s + Number(e.amount || 0), 0));
  const totalExpenses = showCost ? round2(totalStoreExpenses + totalMainCashExpenses) : totalStoreExpenses;
  const totalDeposits = round2(deposits.reduce((s, d) => s + Number(d.amount || 0), 0));

  const grossProfit = round2(netRevenue - totalHpp);
  const netProfit = round2(grossProfit - writeoffCost - totalExpenses);

  // Payment breakdown
  const paymentBreakdown = { cash: 0, qris: 0, transfer: 0, edc: 0 };
  for (const p of paymentsRes.data || []) {
    paymentBreakdown[p.payment_method] = round2((paymentBreakdown[p.payment_method] || 0) + Number(p.amount || 0));
  }

  // Expense by category (Kas Besar only included for super_admin)
  const expenseByCat = {};
  for (const e of visibleExpenses) {
    const label = e.funding_source === 'main_cash' ? `[Kas Besar] ${e.category}` : e.category;
    expenseByCat[label] = round2((expenseByCat[label] || 0) + Number(e.amount || 0));
  }

  // Top fabrics
  const fabricMap = new Map();
  for (const l of linesRes.data || []) {
    if (outletId && l.order?.outlet_id !== outletId) continue;
    const key = l.product_name;
    const prev = fabricMap.get(key) || { name: key, qty: 0, uom: l.sold_uom, revenue: 0, cost: 0 };
    prev.qty = round3(prev.qty + Number(l.sold_qty || 0));
    prev.revenue = round2(prev.revenue + Number(l.subtotal || 0));
    prev.cost = round2(prev.cost + Number(l.total_cost || 0));
    fabricMap.set(key, prev);
  }
  const topFabrics = [...fabricMap.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 15)
    .map((f) => (showCost ? { ...f, profit: round2(f.revenue - f.cost) } : { name: f.name, qty: f.qty, uom: f.uom, revenue: f.revenue }));

  // Inventory asset snapshot (using Average HPP from outlet_variant_prices!)
  const avgCostMap = new Map();
  let totalBulkKg = 0;
  let bulkAssetValue = 0;
  for (const b of bulkRes.data || []) {
    avgCostMap.set(`${b.outlet_id}:${b.variant_id}`, Number(b.avg_cost || 0));
    if (Number(b.qty_bulk || 0) > 0) {
      totalBulkKg += Number(b.qty_bulk || 0);
      bulkAssetValue += Number(b.qty_bulk || 0) * Number(b.avg_cost || 0);
    }
  }

  const rolls = rollsRes.data || [];
  let sealedCount = 0;
  let openedCount = 0;
  let remnantCount = 0;
  let totalRollQty = 0;
  let rollAssetValue = 0;
  for (const r of rolls) {
    if (r.status === 'sealed') sealedCount++;
    else if (r.status === 'opened') openedCount++;
    else if (r.status === 'remnant') remnantCount++;
    totalRollQty += Number(r.remaining_qty || 0);
    const avgCost = avgCostMap.get(`${r.outlet_id}:${r.variant_id}`) || Number(r.cost_per_unit || 0);
    rollAssetValue += Number(r.remaining_qty || 0) * avgCost;
  }

  const openAr = arRes.data || [];
  const totalAr = round2(openAr.reduce((s, a) => s + Number(a.due_amount || 0), 0));
  const openAp = apRes.data || [];
  const totalAp = round2(openAp.reduce((s, a) => s + Number(a.due_amount || 0), 0));

  return NextResponse.json({
    period: { from: fromDate, to: toDate },
    can_view_cost: showCost,
    summary: {
      order_count: orders.length,
      total_revenue: totalRevenue,
      total_refunds: totalRefunds,
      net_revenue: netRevenue,
      total_tax: totalTax,
      total_expenses: totalExpenses,
      store_expenses: totalStoreExpenses,
      ...(showCost ? { main_cash_expenses: totalMainCashExpenses } : {}),
      total_deposits: totalDeposits,
      writeoff_qty: writeoffQty,
      ...(showCost
        ? {
            total_hpp: totalHpp,
            gross_profit: grossProfit,
            writeoff_cost: writeoffCost,
            net_profit: netProfit,
            inventory_asset_value: round2(rollAssetValue + bulkAssetValue),
            total_ap: totalAp
          }
        : {}),
      total_ar: totalAr
    },
    inventory: {
      sealed_rolls: sealedCount,
      opened_rolls: openedCount,
      remnant_rolls: remnantCount,
      total_rolls: rolls.length,
      total_roll_qty: round3(totalRollQty),
      total_bulk_kg: round3(totalBulkKg)
    },
    payment_breakdown: paymentBreakdown,
    expense_by_category: expenseByCat,
    top_fabrics: topFabrics,
    open_ar: openAr,
    open_ap: showCost ? openAp : []
  });
}
