import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabaseServer';

/**
 * GET /api/health
 * Ultra-lightweight DB ping (~20 bytes) called once daily by Vercel Cron
 * (or Cloudflare Cron) so Supabase Free never auto-pauses after 7 days idle.
 */
export async function GET() {
  const { error } = await supabaseServer.from('outlets').select('id').limit(1);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, ts: new Date().toISOString() });
}
