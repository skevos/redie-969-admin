import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { claimAndRun, fillText, Sponsor, closeGameForms } from '../../../lib/lefkiRunner';
import { jsonError, requireAdmin } from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 📜 Πρόγραμμα Λευκής Νύχτας
// GET    → λίστα + αν είναι ανοιχτό το αυτόματο (owner, admin, χειριστής)
// POST   {action:'run', id}            → τρέξε τώρα (owner, admin, χειριστής)
// POST   {action:'auto', on}           → αυτόματο ON/OFF (μόνο owner)
// POST   {action:'pause'}              → κλείνει το αυτόματο (όλοι, και ο χειριστής)
// POST   {action:'preset_save'|'preset_delete'} → έτοιμες ειδοποιήσεις (owner, admin)
// POST   {action:'save', cue}          → νέα / αλλαγή γραμμής (owner, admin)
// POST   {action:'delete', id}         → σβήσιμο (owner, admin)
// POST   {action:'reset', id}          → ξανά «σε αναμονή» (owner, admin)

const KINDS = ['push', 'poll_start', 'poll_stop', 'fx_on', 'fx_off', 'announce_on', 'announce_off', 'note', 'chat_sponsor_on', 'chat_sponsor_off', 'moment_start', 'moment_stop', 'form_open', 'form_close', 'chat_open', 'chat_close'];

export async function GET(req: NextRequest) {
  const s = await requireAdmin(req);
  if (s instanceof NextResponse) return s;
  const db = getSupabaseAdmin();
  if (req.nextUrl.searchParams.get('stats')) return gameStats(db);
  const [{ data: cues, error }, { data: cfg }, { data: presets }, { data: sponsors }] = await Promise.all([
    db.from('lefki_cues').select('id, at, kind, label, payload, status, result, done_at, run_by, slot, sponsor_id').order('at', { ascending: true }).order('id', { ascending: true }),
    db.from('lefki_config').select('auto_enabled, updated_at, updated_by').eq('id', 1).maybeSingle(),
    db.from('lefki_presets').select('id, kind, label, title, body, sort').order('kind', { ascending: false }).order('sort', { ascending: true }).order('id', { ascending: true }),
    db.from('lefki_sponsors').select('*').order('id', { ascending: true }),
  ]);
  if (error) return jsonError(error.message, 500);
  const all = (sponsors || []) as Sponsor[];
  // Για εμφάνιση: τα κείμενα με το όνομα του χορηγού ήδη μέσα (ό,τι μένει [κενό] φαίνεται ως ⚠️)
  const shown = (cues || []).map((c: any) => {
    const sp = c.sponsor_id ? all.find((x) => x.id === c.sponsor_id) || null : null;
    const p = { ...(c.payload || {}) };
    for (const k of ['title', 'body', 'text', 'description', 'subtitle', 'done_text']) if (typeof p[k] === 'string') p[k] = fillText(p[k], sp, all);
    // Η φράση του χορηγού για τον αέρα μπαίνει στο «πες στον αέρα» της έναρξης
    if (c.kind === 'note' && sp?.air_line && /πες στον αέρα/i.test(c.label || '') && typeof p.text === 'string') p.text = `${p.text} ➕ Πες και: «${sp.air_line}»`;
    return { ...c, payload: p, raw_payload: c.payload, sponsor_name: sp?.name || null };
  });
  const isEditor = s.role === 'owner' || s.role === 'admin';
  return NextResponse.json({ cues: shown, presets: presets || [], sponsors: isEditor ? all : all.map((x) => ({ id: x.id, name: x.name, prize: x.prize, link_url: x.link_url ? 'yes' : null })), auto: !!cfg?.auto_enabled, autoBy: cfg?.updated_by || null, role: s.role, name: s.name });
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

  // ⏸ Παύση: όλοι μπορούν να ΚΛΕΙΣΟΥΝ το αυτόματο (να το ανοίξει ξανά μόνο ο owner)
  // 🏁 Κυνήγι θησαυρού: «Βρέθηκε!» → τα υπόλοιπα στοιχεία δεν θα βγουν (επιτρέπεται και στον χειριστή)
  if (b?.action === 'hunt_found') {
    const slot = Number(b.slot);
    if (!slot) return jsonError('Bad slot', 400);
    const { data: rows } = await db.from('lefki_cues').select('id, label, payload, status').eq('slot', slot);
    if (!(rows || []).some((r: any) => r.payload?.hunt)) return jsonError('Δεν είναι κυνήγι θησαυρού', 400);
    const skip = (rows || []).filter((r: any) => r.status === 'pending' && r.payload?.hunt && !r.payload?.hunt_keep).map((r: any) => r.id);
    if (skip.length) await db.from('lefki_cues').update({ status: 'skipped', result: `🏁 Βρέθηκε (${s.name || s.role})`, done_at: new Date().toISOString() }).in('id', skip);
    return NextResponse.json({ ok: true, skipped: skip.length });
  }

  if (b?.action === 'pause') {
    const { error } = await db.from('lefki_config').upsert({ id: 1, auto_enabled: false, updated_at: new Date().toISOString(), updated_by: (s.name || s.role) + ' (παύση)' });
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ auto: false });
  }

  // ⏹ Κλείνει τα παιχνίδια-φόρμες (ή ένα συγκεκριμένο). Επιτρέπεται και στον χειριστή.
  if (b?.action === 'stop_games') {
    const only = b.form_id ? [Number(b.form_id)] : undefined;
    const closed = await closeGameForms(only);
    return NextResponse.json({ closed });
  }

  if (!editor) return jsonError('Δεν επιτρέπεται στον χειριστή', 403);

  if (b?.action === 'preset_save') {
    const pr = b.preset || {};
    const row = {
      kind: pr.kind === 'emergency' ? 'emergency' : 'planned',
      label: String(pr.label || '').trim() || String(pr.title || '').trim().slice(0, 40),
      title: String(pr.title || '').trim(),
      body: String(pr.body || '').trim(),
      sort: Number(pr.sort) || 0,
    };
    if (!row.title || !row.body) return jsonError('Λείπει τίτλος ή μήνυμα', 400);
    const { error } = pr.id ? await db.from('lefki_presets').update(row).eq('id', pr.id) : await db.from('lefki_presets').insert(row);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  if (b?.action === 'sponsor_save') {
    const sp = b.sponsor || {};
    const clean = (v: any) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const link = clean(sp.link_url);
    if (link && !/^https?:\/\//i.test(link)) return jsonError('Ο σύνδεσμος πρέπει να ξεκινάει με https://', 400);
    const row = { name: String(sp.name || '').trim(), link_url: link, logo_url: clean(sp.logo_url), prize: clean(sp.prize), air_line: clean(sp.air_line), chat_text: clean(sp.chat_text) };
    if (!row.name) return jsonError('Λείπει το όνομα', 400);
    const { error } = sp.id ? await db.from('lefki_sponsors').update(row).eq('id', sp.id) : await db.from('lefki_sponsors').insert(row);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  if (b?.action === 'sponsor_delete') {
    const { error } = await db.from('lefki_sponsors').delete().eq('id', Number(b.id));
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  // Βάζει χορηγό σε μια ώρα παιχνιδιού: όλες οι γραμμές της ώρας παίρνουν αυτόν τον χορηγό
  if (b?.action === 'slot_assign') {
    const slot = Number(b.slot);
    if (!slot) return jsonError('Bad slot', 400);
    const sponsorId = b.sponsor_id ? Number(b.sponsor_id) : null;
    const { error } = await db.from('lefki_cues').update({ sponsor_id: sponsorId }).eq('slot', slot);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  if (b?.action === 'preset_delete') {
    const { error } = await db.from('lefki_presets').delete().eq('id', Number(b.id));
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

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
    const { error } = await db.from('lefki_cues').update({ status: 'pending', result: null, done_at: null, run_by: null, metric: {} }).eq('id', Number(b.id));
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  return jsonError('Unknown action', 400);
}

// 📊 Στατιστικά ανά παιχνίδι (tab «Παιχνίδια») + κατάσταση chat (tab «Push & Chat»). Μόνο ανάγνωση.
async function gameStats(db: any) {
  const since10 = new Date(Date.now() - 10 * 60000).toISOString();
  const [{ data: cues }, { data: chat }, { count: chat10 }, { data: clicks }] = await Promise.all([
    db.from('lefki_cues').select('id, kind, status, done_at, slot, sponsor_id, metric, payload').not('slot', 'is', null).eq('status', 'done'),
    db.from('chat_config').select('is_chat_open, auto_mode, slow_seconds').eq('id', 1).maybeSingle(),
    db.from('chat_messages').select('id', { count: 'exact', head: true }).gte('created_at', since10),
    db.from('lefki_clicks').select('sponsor_id').limit(20000),
  ]);
  const clicksBySp: Record<number, number> = {};
  for (const c of clicks || []) if (c.sponsor_id) clicksBySp[c.sponsor_id] = (clicksBySp[c.sponsor_id] || 0) + 1;
  const out: Record<number, { participants: number; pushSent: number; clicks: number; kind: string }> = {};
  for (const c of (cues || []) as any[]) {
    const o = (out[c.slot] ||= { participants: 0, pushSent: 0, clicks: 0, kind: '' });
    if (c.sponsor_id) o.clicks = clicksBySp[c.sponsor_id] || 0;
    const m = c.metric || {};
    if (c.kind === 'push') o.pushSent += Number(m.sent) || 0;
    try {
      if (c.kind === 'poll_start') {
        const pid = Number(m.poll_id || c.payload?.poll_id);
        if (pid) { const { count } = await db.from('poll_votes').select('id', { count: 'exact', head: true }).eq('poll_id', pid).gte('created_at', c.done_at); o.participants += count || 0; o.kind = 'votes'; }
      } else if (c.kind === 'form_open' && (m.form_id || c.payload?.form_id)) {
        const { data: rows } = await db.from('song_requests').select('device_id').eq('form_id', m.form_id || c.payload?.form_id).gte('created_at', m.opened_at || c.done_at).limit(5000);
        o.participants += new Set((rows || []).map((r: any) => r.device_id || Math.random())).size; o.kind = 'form';
      } else if (c.kind === 'moment_start' && m.moment_id) {
        const { data: mo } = await db.from('presence_moments').select('claims_count').eq('id', m.moment_id).maybeSingle();
        o.participants += Number(mo?.claims_count) || 0; o.kind = 'moment';
      }
    } catch {}
  }
  return NextResponse.json({ slots: out, chat: { open: !!chat?.is_chat_open, auto: chat?.auto_mode !== false, slow: Number(chat?.slow_seconds) || 0, last10: chat10 || 0 } });
}
