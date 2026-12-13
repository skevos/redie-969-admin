import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { claimAndRun } from '../../../lib/lefkiRunner';
import { jsonError, requireAdmin } from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 📜 Πρόγραμμα Λευκής Νύχτας
// GET    → λίστα + αν είναι ανοιχτό το αυτόματο (owner, admin, χειριστής)
// POST   {action:'run', id}            → τρέξε τώρα (owner, admin, χειριστής)
// POST   {action:'auto', on}           → αυτόματο ON/OFF (μόνο owner)
// POST   {action:'save', cue}          → νέα / αλλαγή γραμμής (owner, admin)
// POST   {action:'delete', id}         → σβήσιμο (owner, admin)
// POST   {action:'reset', id}          → ξανά «σε αναμονή» (owner, admin)

const KINDS = ['push', 'poll_start', 'poll_stop', 'fx_on', 'fx_off', 'announce_on', 'announce_off', 'note'];

export async function GET(req: NextRequest) {
  const s = await requireAdmin(req);
  if (s instanceof NextResponse) return s;
  const db = getSupabaseAdmin();
  const [{ data: cues, error }, { data: cfg }] = await Promise.all([
    db.from('lefki_cues').select('id, at, kind, label, payload, status, result, done_at, run_by').order('at', { ascending: true }).order('id', { ascending: true }),
    db.from('lefki_config').select('auto_enabled, updated_at, updated_by').eq('id', 1).maybeSingle(),
  ]);
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ cues: cues || [], auto: !!cfg?.auto_enabled, autoBy: cfg?.updated_by || null, role: s.role });
}

export async function POST(req: NextRequest) {
  const s = await requireAdmin(req);
  if (s instanceof NextResponse) return s;
  let b: any;
  try { b = await req.json(); } catch { return jsonError('Bad JSON', 400); }
  const db = getSupabaseAdmin();
  const editor = s.role === 'owner' || s.role === 'admin';

  if (b?.action === 'run') {
    const id = Number(b.id);
    if (!id) return jsonError('Bad id', 400);
    const r = await claimAndRun(id, req.url, s.name || s.role, editor && !!b.again);
    return NextResponse.json(r, { status: r.ok ? 200 : 409 });
  }

  if (b?.action === 'auto') {
    if (s.role !== 'owner') return jsonError('Μόνο ο ιδιοκτήτης ανοίγει/κλείνει το αυτόματο', 403);
    const on = !!b.on;
    const { error } = await db.from('lefki_config').upsert({ id: 1, auto_enabled: on, updated_at: new Date().toISOString(), updated_by: s.name || 'owner' });
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ auto: on });
  }

  if (!editor) return jsonError('Δεν επιτρέπεται στον χειριστή', 403);

  if (b?.action === 'save') {
    const c = b.cue || {};
    if (!KINDS.includes(c.kind)) return jsonError('Άγνωστη ενέργεια', 400);
    const at = new Date(c.at);
    if (isNaN(at.getTime())) return jsonError('Λάθος ώρα', 400);
    const row = { at: at.toISOString(), kind: c.kind, label: (c.label || '').trim() || null, payload: c.payload || {} };
    if (c.id) {
      const { error } = await db.from('lefki_cues').update(row).eq('id', c.id);
      if (error) return jsonError(error.message, 500);
    } else {
      const { error } = await db.from('lefki_cues').insert({ ...row, status: 'pending' });
      if (error) return jsonError(error.message, 500);
    }
    return NextResponse.json({ ok: true });
  }

  if (b?.action === 'delete') {
    const { error } = await db.from('lefki_cues').delete().eq('id', Number(b.id));
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  if (b?.action === 'reset') {
    const { error } = await db.from('lefki_cues').update({ status: 'pending', result: null, done_at: null, run_by: null }).eq('id', Number(b.id));
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  return jsonError('Unknown action', 400);
}
