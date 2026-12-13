import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { jsonError, requireAdmin } from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 📄 Αναφορά χορηγού: πραγματικά νούμερα από τη βραδιά (owner/admin)
export async function GET(req: NextRequest) {
  const s = await requireAdmin(req);
  if (s instanceof NextResponse) return s;
  if (s.role !== 'owner' && s.role !== 'admin') return jsonError('Forbidden', 403);
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!id) return jsonError('Bad id', 400);
  const db = getSupabaseAdmin();

  const { data: sp } = await db.from('lefki_sponsors').select('*').eq('id', id).maybeSingle();
  if (!sp) return jsonError('Δεν βρέθηκε ο χορηγός', 404);

  // Γραμμές του χορηγού + ο τελικός (slot 6) που είναι κοινός για όλους
  const { data: cues } = await db
    .from('lefki_cues')
    .select('id, at, kind, label, status, done_at, slot, sponsor_id, metric, result, payload')
    .or(`sponsor_id.eq.${id},slot.eq.6`)
    .order('at', { ascending: true });
  const done = (cues || []).filter((c: any) => c.status === 'done');

  const pushes = done.filter((c: any) => c.kind === 'push').map((c: any) => ({ at: c.done_at, title: c.metric?.title || c.label, sent: Number(c.metric?.sent) || 0 }));
  const mentions = done.filter((c: any) => c.kind === 'note' && c.metric?.mention).length;
  const pollIds = Array.from(new Set(done.map((c: any) => Number(c.metric?.poll_id)).filter(Boolean)));
  const games: any[] = [];
  for (const pid of pollIds) {
    const [{ data: poll }, { count }] = await Promise.all([
      db.from('polls').select('id, question').eq('id', pid).maybeSingle(),
      db.from('poll_votes').select('id', { count: 'exact', head: true }).eq('poll_id', pid),
    ]);
    games.push({ question: poll?.question || 'Παιχνίδι', votes: count || 0 });
  }
  // 🎁 Moments του χορηγού: πόσοι πήραν το δώρο
  const momentIds = Array.from(new Set(done.map((c: any) => c.metric?.moment_id).filter(Boolean)));
  for (const mid of momentIds) {
    const { data: m } = await db.from('presence_moments').select('title, claims_count').eq('id', mid).maybeSingle();
    if (m) games.push({ question: m.title, votes: Number(m.claims_count) || 0, moment: true });
  }
  // 📝 Φόρμες του χορηγού: πόσοι έπαιξαν (μία συμμετοχή ανά κινητό)
  for (const c of done.filter((x: any) => x.kind === 'form_open' && x.metric?.form_id)) {
    const { data: rows } = await db.from('song_requests').select('device_id').eq('form_id', c.metric.form_id).gte('created_at', c.metric.opened_at || c.done_at).limit(5000);
    const uniq = new Set((rows || []).map((r: any) => r.device_id || Math.random()));
    games.push({ question: c.payload?.game || c.label?.replace(/:.*$/, '') || 'Φόρμα', votes: uniq.size, form: true });
  }
  const listeners = Math.max(0, ...done.map((c: any) => Number(c.metric?.listeners) || 0));
  const chatOn = done.find((c: any) => c.kind === 'chat_sponsor_on' && c.sponsor_id === id);
  const chatOff = done.find((c: any) => c.kind === 'chat_sponsor_off' && c.sponsor_id === id);
  const chatMinutes = chatOn && chatOff ? Math.max(0, Math.round((new Date(chatOff.done_at).getTime() - new Date(chatOn.done_at).getTime()) / 60000)) : null;
  const { count: clicks } = await db.from('lefki_clicks').select('id', { count: 'exact', head: true }).eq('sponsor_id', id);
  const slots = Array.from(new Set((cues || []).filter((c: any) => c.sponsor_id === id).map((c: any) => c.slot).filter(Boolean)));
  const gameTime = (cues || []).find((c: any) => c.sponsor_id === id && (c.kind === 'poll_start' || /ΞΕΚΙΝΑ/i.test(c.label || '')))?.at || null;

  return NextResponse.json({
    sponsor: { id: sp.id, name: sp.name, logo_url: sp.logo_url, prize: sp.prize, link_url: sp.link_url },
    gameTime, slots,
    pushes, pushTotal: pushes.reduce((a, p) => a + p.sent, 0),
    mentions, games, votesTotal: games.reduce((a, g) => a + g.votes, 0),
    listeners, chatMinutes, chatShown: !!chatOn, clicks: clicks || 0,
    done: done.length, planned: (cues || []).length,
  });
}
