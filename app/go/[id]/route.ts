import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 🔗 Κουμπί χορηγού στην εφαρμογή → μετράμε το κλικ → πάμε στο μαγαζί (Instagram, χάρτης κ.λπ.)
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const sid = Number(id);
  const fallback = 'https://www.redie.gr';
  if (!sid) return NextResponse.redirect(fallback, 302);
  try {
    const db = getSupabaseAdmin();
    const { data: sp } = await db.from('lefki_sponsors').select('id, link_url').eq('id', sid).maybeSingle();
    const to = sp?.link_url && /^https?:\/\//i.test(sp.link_url) ? sp.link_url : fallback;
    if (sp) await db.from('lefki_clicks').insert({ sponsor_id: sp.id });
    return NextResponse.redirect(to, 302);
  } catch {
    return NextResponse.redirect(fallback, 302);
  }
}
