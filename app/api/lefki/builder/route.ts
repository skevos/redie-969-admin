import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { hasBlank, executeCue, fillText, sendPushToAll, closeGameForms, Sponsor } from '../../../lib/lefkiRunner';
import { jsonError, requireAdmin } from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 🧩 Φτιάξε παιχνίδι (μόνο owner/admin)
// POST {action:'create', game}  → χορηγός + φόρμα/ψηφοφορία + όλες οι γραμμές του προγράμματος, μαζί
// POST {action:'delete', slot}  → σβήνει ένα παιχνίδι που δεν έχει ξεκινήσει (γραμμές + φόρμα/ψηφοφορία του)

type Mode = 'quiz' | 'word' | 'number' | 'raffle' | 'poll' | 'moment' | 'hunt';
const MODES: Mode[] = ['quiz', 'word', 'number', 'raffle', 'poll', 'moment', 'hunt'];
const GAME_KINDS = ['form_open', 'poll_start', 'moment_start'];
const PERSON_FIELDS = [
  { id: 'n', type: 'text', label: 'Όνομα', required: true, placeholder: 'Το όνομά σου' },
  { id: 'p', type: 'number', label: 'Τηλέφωνο', required: true, placeholder: 'Για να σε πάρουμε αν κερδίσεις' },
];
const ATHENS = '+02:00'; // Δεκέμβριος: ώρα Ελλάδας = UTC+2

const t = (v: any) => String(v ?? '').trim();
const addMin = (iso: string, m: number) => new Date(new Date(iso).getTime() + m * 60000).toISOString();
const hm = (iso: string) => new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Athens' });

export async function POST(req: NextRequest) {
  const s = await requireAdmin(req);
  if (s instanceof NextResponse) return s;
  if (s.role !== 'owner' && s.role !== 'admin') return jsonError('Μόνο owner/admin φτιάχνουν παιχνίδια', 403);
  let b: any;
  try { b = await req.json(); } catch { return jsonError('Bad JSON', 400); }
  const db = getSupabaseAdmin();

  if (b?.action === 'delete') {
    const slot = Number(b.slot);
    if (!slot) return jsonError('Bad slot', 400);
    const { data: rows } = await db.from('lefki_cues').select('id, kind, status, payload').eq('slot', slot);
    if (!rows?.length) return jsonError('Δεν βρέθηκε το παιχνίδι', 404);
    if (rows.some((r: any) => r.status === 'done' || r.status === 'running')) return jsonError('Το παιχνίδι έχει ήδη ξεκινήσει: σβήσ’ το από το πρόγραμμα γραμμή-γραμμή ή κάνε ↺ πρώτα', 409);
    const start: any = rows.find((r: any) => GAME_KINDS.includes(r.kind) || r.payload?.hunt_start);
    await db.from('lefki_cues').delete().eq('slot', slot);
    if (start?.payload?.builder) {
      if (start.kind === 'form_open' && start.payload.form_id) await db.from('app_forms').delete().eq('id', Number(start.payload.form_id)).eq('is_active', false);
      if (start.kind === 'poll_start' && start.payload.poll_id) await db.from('polls').delete().eq('id', Number(start.payload.poll_id)).eq('is_active', false);
    }
    return NextResponse.json({ ok: true });
  }

  // 🧪 Δοκιμή ενός παιχνιδιού: τρέχει την έναρξη για λίγα δευτερόλεπτα, push ΜΟΝΟ έλεγχος (δεν στέλνεται), μετά επαναφέρει τα πάντα
  if (b?.action === 'test') {
    const slot = Number(b.slot);
    const hold = Math.max(10, Math.min(40, Number(b.seconds) || 30));
    const { data: cfg } = await db.from('lefki_config').select('auto_enabled').eq('id', 1).maybeSingle();
    if (cfg?.auto_enabled) return jsonError('Το αυτόματο είναι ανοιχτό: η δοκιμή γίνεται μόνο με κλειστό αυτόματο', 409);
    const { data: rows } = await db.from('lefki_cues').select('*').eq('slot', slot).order('at', { ascending: true }).order('id', { ascending: true });
    if (!rows?.length) return jsonError('Δεν βρέθηκε το παιχνίδι', 404);
    if (rows.some((r: any) => r.status !== 'pending')) return jsonError('Το παιχνίδι έχει ήδη τρέξει: κάνε ↺ πρώτα', 409);
    const [{ data: polls }, { data: moms }, { data: forms }] = await Promise.all([
      db.from('polls').select('id').eq('is_active', true),
      db.from('presence_moments').select('id, end_at').eq('is_active', true),
      db.from('app_forms').select('id, card').eq('is_active', true),
    ]);
    const liveGame = (polls || []).length || (moms || []).some((m: any) => new Date(m.end_at).getTime() > Date.now()) || (forms || []).some((f: any) => f.card?.lefki);
    if (liveGame) return jsonError('Τρέχει ήδη παιχνίδι στην εφαρμογή: η δοκιμή περιμένει να τελειώσει', 409);
    const origin = req.url;
    const { data: sps } = await db.from('lefki_sponsors').select('*');
    const all = (sps || []) as Sponsor[];
    // Φωτογραφία πριν τη δοκιμή, για να γυρίσουν όλα ακριβώς όπως ήταν
    const [{ data: set0 }, { data: chat0 }] = await Promise.all([
      db.from('settings').select('announcement, announcement_active, announcement_url, announcement_url_active').eq('id', 1).maybeSingle(),
      db.from('chat_sponsored_messages').select('id').eq('is_active', true),
    ]);
    const formsBefore = (forms || []).map((f: any) => f.id);
    const startedAt = new Date().toISOString();
    const startCue: any = rows.find((r: any) => ['form_open', 'poll_start', 'moment_start'].includes(r.kind) || r.payload?.hunt_start) || rows[0];
    const startT = new Date(startCue.at).getTime();
    const steps: { label: string; ok: boolean; result: string }[] = [];
    const made: { poll?: number; moment?: string; chat?: number } = {};
    for (const c of rows as any[]) {
      const sponsor = c.sponsor_id ? all.find((x) => x.id === c.sponsor_id) || null : null;
      const phase1 = new Date(c.at).getTime() <= startT;
      const label = String(c.label || c.kind).replace(/^[^:]*:\s*/, '');
      try {
        if (c.kind === 'note' || !phase1) {
          const texts = Object.values(c.payload || {}).filter((v) => typeof v === 'string').map((v: any) => fillText(v, sponsor, all));
          if (hasBlank(...texts)) throw new Error('Έχει ακόμα [κενό] στο κείμενο');
          steps.push({ label, ok: true, result: c.kind === 'note' ? 'Το κείμενο για τον αέρα είναι έτοιμο' : 'Έτοιμο (τρέχει στην ώρα του)' });
          continue;
        }
        if (c.kind === 'push') {
          const title = fillText(c.payload?.title, sponsor, all).trim(), body = fillText(c.payload?.body, sponsor, all).trim();
          if (!title || !body || hasBlank(title, body)) throw new Error('Το push έχει κενό ή [κενό]');
          const j = await sendPushToAll(origin, title, body, true);
          steps.push({ label, ok: true, result: `ΔΕΝ στάλθηκε (δοκιμή): θα πήγαινε σε ${j?.sent ?? '?'} κινητά · «${title}»` });
          continue;
        }
        const r = await executeCue(c, origin);
        if (c.kind === 'poll_start') made.poll = Number(c.payload?.poll_id);
        if (c.kind === 'moment_start') made.moment = r.metric?.moment_id;
        if (c.kind === 'chat_sponsor_on') made.chat = r.metric?.inserted;
        steps.push({ label, ok: true, result: r.result });
      } catch (e: any) {
        steps.push({ label, ok: false, result: String(e?.message || e) });
      }
    }
    await sleep(hold * 1000);
    // Επαναφορά
    try {
      await closeGameForms();
      const { data: nowOn } = await db.from('app_forms').select('id').eq('is_active', true);
      const keep = new Set(formsBefore);
      const extra = (nowOn || []).map((f: any) => f.id).filter((id: number) => !keep.has(id));
      if (extra.length) await db.from('app_forms').update({ is_active: false }).in('id', extra);
      if (formsBefore.length) await db.from('app_forms').update({ is_active: true }).in('id', formsBefore);
      if (made.poll) { await db.from('polls').update({ is_active: false, countdown_end: null }).eq('id', made.poll); await db.from('poll_votes').delete().eq('poll_id', made.poll).gte('created_at', startedAt); }
      if (made.moment) await db.from('presence_moments').update({ is_active: false }).eq('id', made.moment);
      if (made.chat) await db.from('chat_sponsored_messages').update({ is_active: false }).eq('id', made.chat);
      const ids = (chat0 || []).map((x: any) => x.id);
      if (ids.length) await db.from('chat_sponsored_messages').update({ is_active: true }).in('id', ids);
      if (set0) await db.from('settings').update(set0).eq('id', 1);
      await db.from('app_animations').update({ is_active: false }).eq('type', 'form_card');
      steps.push({ label: 'Επαναφορά', ok: true, result: 'Όλα γύρισαν όπως ήταν (παιχνίδι, chat, φουσκαλάκι, κάρτα)' });
    } catch (e: any) {
      steps.push({ label: 'Επαναφορά', ok: false, result: String(e?.message || e) + ' · πάτα «Σταμάτα τα όλα» στη σελίδα χειριστή' });
    }
    return NextResponse.json({ ok: steps.every((x) => x.ok), steps, seconds: hold });
  }

  if (b?.action !== 'create') return jsonError('Unknown action', 400);
  const g = b.game || {};
  const mode = g.mode as Mode;
  if (!MODES.includes(mode)) return jsonError('Διάλεξε είδος παιχνιδιού', 400);
  const name = t(g.name);
  if (!name) return jsonError('Γράψε όνομα παιχνιδιού', 400);
  const minutes = Math.max(2, Math.min(30, Number(g.minutes) || 10));
  const date = t(g.date) || '2026-12-18';
  const time = t(g.time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(time)) return jsonError('Βάλε σωστή ώρα (π.χ. 19:30)', 400);
  const startIso = new Date(`${date}T${time.padStart(5, '0')}:00${ATHENS}`).toISOString();
  if (isNaN(new Date(startIso).getTime())) return jsonError('Λάθος ώρα', 400);
  const ch = { pre: g.ch?.pre !== false, push: g.ch?.push !== false, air: g.ch?.air !== false, chat: g.ch?.chat !== false, bubble: g.ch?.bubble !== false };

  // Ό,τι γράφεις εσύ δεν πρέπει να έχει [αγκύλες]: τις αφήνουμε μόνο για [χορηγός] / [δώρο]
  const userTexts = [name, g.stickerLook, g.question, g.answer, ...(Array.isArray(g.options) ? g.options : []), g.pushTitle, g.pushBody, g.airStart, g.bubbleText, g.winnerText];
  if (userTexts.some((x) => typeof x === 'string' && /\[(?!χορηγός\]|δώρο\])[^\]]+\]/i.test(x))) return jsonError('Κάποιο κείμενο έχει ακόμα [κενό]. Συμπλήρωσέ το.', 400);

  const options: string[] = (Array.isArray(g.options) ? g.options : []).map(t).filter(Boolean).slice(0, 4);
  const question = t(g.question);
  const answer = t(g.answer);
  if ((mode === 'quiz' || mode === 'poll') && (!question || options.length < 2)) return jsonError('Γράψε την ερώτηση και τουλάχιστον 2 απαντήσεις', 400);
  if (mode === 'quiz' && (!answer || !options.includes(answer))) return jsonError('Διάλεξε ποια απάντηση είναι η σωστή', 400);
  if (mode === 'word' && !answer) return jsonError('Γράψε τη μυστική λέξη', 400);
  if (mode === 'number' && (!question || (answer && isNaN(Number(answer.replace(',', '.')))))) return jsonError('Γράψε την ερώτηση (ο σωστός αριθμός μπαίνει και αργότερα, στην κλήρωση)', 400);
  const winners = Math.max(1, Math.min(500, Number(g.winners) || 10));
  const clues: string[] = (Array.isArray(g.clues) ? g.clues : []).map(t).filter(Boolean).slice(0, 8);
  const every = Math.max(3, Math.min(60, Number(g.every) || 10));
  const place = t(g.place);
  const claimHow = t(g.claimHow);
  if (mode === 'hunt') {
    if (!clues.length) return jsonError('Γράψε τουλάχιστον ένα στοιχείο', 400);
    if (!place) return jsonError('Γράψε σε ποιο μαγαζί κρύβεται (το βλέπεις μόνο εσύ)', 400);
    if (!claimHow) return jsonError('Γράψε τι κάνει όποιος το βρει', 400);
    if ([...clues, place, claimHow].some((x) => /\[(?!χορηγός\]|δώρο\])[^\]]+\]/i.test(x))) return jsonError('Κάποιο κείμενο έχει ακόμα [κενό]. Συμπλήρωσέ το.', 400);
  }

  // Χορηγός: υπάρχων ή καινούριος
  let sponsorId: number | null = Number(g.sponsor_id) || null;
  if (!sponsorId) {
    const sp = g.sponsor || {};
    const spName = t(sp.name);
    if (!spName) return jsonError('Διάλεξε ή γράψε χορηγό', 400);
    const link = t(sp.link_url);
    if (link && !/^https:\/\//i.test(link)) return jsonError('Το link του χορηγού πρέπει να ξεκινά με https://', 400);
    if (!t(sp.prize)) return jsonError('Γράψε το δώρο του χορηγού', 400);
    const { data: ins, error } = await db.from('lefki_sponsors').insert({ name: spName, prize: t(sp.prize), link_url: link || null, logo_url: t(sp.logo_url) || null, chat_text: t(sp.chat_text) || null, air_line: t(sp.air_line) || null }).select('id').single();
    if (error) return jsonError(error.message, 500);
    sponsorId = ins.id;
  } else {
    const { data: sp } = await db.from('lefki_sponsors').select('id, prize').eq('id', sponsorId).maybeSingle();
    if (!sp) return jsonError('Ο χορηγός δεν βρέθηκε', 404);
    if (!sp.prize && mode !== 'poll') return jsonError('Ο χορηγός δεν έχει δώρο: βάλ’ του δώρο πρώτα', 400);
  }

  // Δεν αφήνουμε δύο παιχνίδια να πέσουν το ένα πάνω στο άλλο (η εφαρμογή δείχνει ένα τη φορά)
  const endIso = addMin(startIso, minutes);
  const { data: all } = await db.from('lefki_cues').select('slot, kind, at, payload').in('kind', GAME_KINDS);
  for (const c of mode === 'hunt' ? [] : all || []) {
    const cs = new Date(c.at).getTime();
    const ce = cs + (Number(c.payload?.minutes) || 10) * 60000;
    const s0 = new Date(startIso).getTime() - 2 * 60000;
    const e0 = new Date(endIso).getTime() + 2 * 60000;
    if (cs < e0 && ce > s0) return jsonError(`Πέφτει πάνω στο «${c.payload?.game || 'παιχνίδι'}» στις ${hm(c.at)}. Διάλεξε άλλη ώρα.`, 409);
  }

  // Νέος αριθμός παιχνιδιού
  const { data: mx } = await db.from('lefki_cues').select('slot').not('slot', 'is', null).order('slot', { ascending: false }).limit(1).maybeSingle();
  const slot = Math.max(6, Number(mx?.slot) || 0) + 1;

  // 🔍 Κυνήγι θησαυρού: στοιχεία στον αέρα / φουσκαλάκι / push, το βρίσκουν στα μαγαζιά
  if (mode === 'hunt') {
    const { data: spRow } = await db.from('lefki_sponsors').select('name, prize').eq('id', sponsorId!).maybeSingle();
    const hidden = !!spRow?.name && place.toLowerCase().includes(String(spRow.name).toLowerCase());
    const giver = hidden ? '' : ' από [χορηγός]';
    // Αν το μαγαζί που το κρύβει είναι ο χορηγός, δεν λέμε το όνομά του πριν βρεθεί: το δώρο μπαίνει ως κείμενο
    const D = hidden ? String(spRow?.prize || 'δώρο') : '[δώρο]';
    const { data: gen } = await db.from('lefki_cues').select('payload').eq('kind', 'announce_on').is('slot', null).order('at', { ascending: true }).limit(1).maybeSingle();
    const generalText = t((gen as any)?.payload?.text);
    const total = every * clues.length + every;
    const hrows: any[] = [];
    const hadd = (at: string, kind: string, label: string, payload: any, withSponsor = true) => hrows.push({ at, kind, label: `${name}: ${label}`, payload: { ...payload, hunt: true }, status: 'pending', slot, sponsor_id: withSponsor && !hidden ? sponsorId : null, metric: {} });
    const pushEach = g.ch?.pushEach === true;
    if (ch.pre) hadd(addMin(startIso, -5), 'note', 'προαναγγελία', { game: name, text: `🎙️ Πες στον αέρα: «Σε 5 λεπτά ξεκινάει το ${name}! Ετοιμαστείτε να ψάξετε στα μαγαζιά της Καλύμνου. Δώρο: ${D}${giver}!»` });
    hadd(startIso, 'note', 'ΞΕΚΙΝΑ', { game: name, hunt_start: true, clues: clues.length, minutes: total, text: `🎙️ Πες στον αέρα: «Ξεκινάει το ${name}! Σε ένα μαγαζί της Καλύμνου κρύβεται το Golden Sticker. Κάθε ${every} λεπτά λέμε ένα στοιχείο. ${claimHow} Δώρο: ${D}${giver}!»` });
    if (ch.push) hadd(startIso, 'push', 'ειδοποίηση', { title: t(g.pushTitle) || `🔍 ${name}!`, body: t(g.pushBody) || `Το Golden Sticker κρύβεται σε μαγαζί της Καλύμνου! Άκου τα στοιχεία στον REDIE 969 και τρέξε να το βρεις. Δώρο: ${D}${giver}!` });
    const look = t(g.stickerLook) || 'χρυσό αυτοκόλλητο με το logo του REDIE 969';
    const wantCard = g.ch?.card !== false;
    const card = (subtitle: string) => wantCard ? { label: '🔍 ΚΥΝΗΓΙ ΘΗΣΑΥΡΟΥ', title: 'Βρες το Golden Sticker!', subtitle, message: `Ψάξε στα μαγαζιά της Καλύμνου: ${look}. Ο πρώτος που θα το βρει κερδίζει ${String(spRow?.prize || 'δώρο')}!`, footer: claimHow, duration: 30 } : undefined;
    if (ch.bubble) hadd(startIso, 'announce_on', 'φουσκαλάκι', { text: `🔍 Κυνήγι θησαυρού! Το Golden Sticker κρύβεται σε μαγαζί της Καλύμνου. Τα στοιχεία στον αέρα.`, card: card('Ξεκινάει τώρα: άκου τα στοιχεία στον REDIE 969') }, false);
    clues.forEach((c, i) => {
      const at = addMin(startIso, every * (i + 1));
      hadd(at, 'note', `στοιχείο ${i + 1}`, { text: `🎙️ Πες στον αέρα: «${name}, στοιχείο ${i + 1}: ${c}»` });
      if (ch.bubble) hadd(at, 'announce_on', `φουσκαλάκι στοιχείο ${i + 1}`, { text: `🔍 Στοιχείο ${i + 1}: ${c}`, card: card(`Στοιχείο ${i + 1}: ${c}`) }, false);
      if (ch.push && pushEach) hadd(at, 'push', `ειδοποίηση στοιχείο ${i + 1}`, { title: `🔍 Στοιχείο ${i + 1}!`, body: c });
    });
    const endAt = addMin(startIso, total);
    hadd(endAt, 'note', 'αποκάλυψη', { text: `🎙️ Αν ΔΕΝ βρέθηκε ακόμα, πες στον αέρα: «Το Golden Sticker ήταν στο ${place}! Τρέξτε, όποιος το πάρει πρώτος κερδίζει ${D}!» (το βλέπεις μόνο εσύ)` });
    if (ch.bubble) hrows.push({ at: addMin(endAt, 10), kind: generalText ? 'announce_on' : 'announce_off', label: `${name}: πίσω η γενική ανακοίνωση`, payload: generalText ? { text: generalText, hunt: true, hunt_keep: true } : { hunt: true, hunt_keep: true }, status: 'pending', slot, sponsor_id: null, metric: {} });
    if (hidden) hrows.push({ at: addMin(endAt, 1), kind: 'note', label: `${name}: ευχαριστούμε`, payload: { hunt: true, hunt_keep: true, text: `🏆 Πες στον αέρα: «Το Golden Sticker ήταν στο [χορηγός]! Ευχαριστούμε τον [χορηγός] για το δώρο!»` }, status: 'pending', slot, sponsor_id: sponsorId, metric: {} });
    const { error } = await db.from('lefki_cues').insert(hrows);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true, slot, sponsor_id: sponsorId, cues: hrows.length });
  }

  // Φόρμα ή ψηφοφορία του παιχνιδιού
  let formId: number | null = null;
  let pollId: number | null = null;
  const lefki = mode === 'quiz' ? 'quiz' : mode === 'word' ? 'word' : mode === 'number' ? 'number' : 'raffle';
  if (['quiz', 'word', 'number', 'raffle'].includes(mode)) {
    const first =
      mode === 'quiz' ? { id: 'q', type: 'choice', label: `${question} (Η απάντησή σου)`, options, required: true }
      : mode === 'word' ? { id: 'w', type: 'text', label: 'Η μυστική λέξη', required: true, placeholder: 'Γράψε τη λέξη που άκουσες' }
      : mode === 'number' ? { id: 'x', type: 'number', label: 'Ο αριθμός σου', required: true, placeholder: question.slice(0, 60) }
      : null;
    const fields = first ? [first, ...PERSON_FIELDS] : PERSON_FIELDS;
    const { data: f, error } = await db.from('app_forms').insert({
      title: name, subtitle: 'Κερδίζεις [δώρο]'.replace('[δώρο]', '…'), emoji: '🎮', button_text: 'Στείλε', done_text: 'Ευχαριστούμε!',
      fields, card: { lefki }, route: 'review', is_active: false, sort_order: 90 + slot,
    }).select('id').single();
    if (error) return jsonError(error.message, 500);
    formId = f.id;
  } else if (mode === 'poll') {
    const { data: p, error } = await db.from('polls').insert({ question, option_1: options[0], option_2: options[1], option_3: options[2] || null, option_4: options[3] || null, is_active: false, show_results: true }).select('id').single();
    if (error) return jsonError(error.message, 500);
    pollId = p.id;
  }

  // Κείμενα (οι [χορηγός] / [δώρο] γεμίζουν μόνα τους την ώρα που τρέχει η γραμμή)
  const howTo = mode === 'poll' ? 'ψήφισε στην εφαρμογή REDIE 969'
    : mode === 'moment' ? `άνοιξε την εφαρμογή REDIE 969: οι ${winners} πιο γρήγοροι κερδίζουν [δώρο]`
    : mode === 'quiz' ? 'απάντησε σωστά στην εφαρμογή REDIE 969 και κέρδισε [δώρο]'
    : mode === 'word' ? 'άκου τη μυστική λέξη στον αέρα, γράψ’ τη στην εφαρμογή REDIE 969 και κέρδισε [δώρο]'
    : mode === 'number' ? 'μάντεψε τον αριθμό στην εφαρμογή REDIE 969: ο πιο κοντινός κερδίζει [δώρο]'
    : 'δήλωσε συμμετοχή στην εφαρμογή REDIE 969 και κέρδισε [δώρο]';
  const pushTitle = t(g.pushTitle) || `🎮 Νέο παιχνίδι από [χορηγός]!`;
  const pushBody = t(g.pushBody) || `${name}: ${howTo}!`;
  const airStart = t(g.airStart) || (
    mode === 'word' ? `🎙️ Πες στον αέρα: «${name} από [χορηγός]! Η μυστική λέξη είναι: ${answer}! Γράψτε τη στην εφαρμογή REDIE 969, στο κουμπί κάτω από το logo.» (πες τη 2 φορές)`
    : mode === 'number' ? `🎙️ Πες στον αέρα: «${name} από [χορηγός]! ${question} Γράψτε τον αριθμό σας στην εφαρμογή REDIE 969 και ο πιο κοντινός κερδίζει [δώρο]!»`
    : mode === 'quiz' ? `🎙️ Πες στον αέρα: «${name} από [χορηγός]! ${question} Απαντήστε στην εφαρμογή REDIE 969, στο κουμπί κάτω από το logo, και κερδίστε [δώρο]!»`
    : mode === 'poll' ? `🎙️ Πες στον αέρα: «Ψηφίστε τώρα στην εφαρμογή REDIE 969: ${question} Προσφορά του [χορηγός]!»`
    : mode === 'moment' ? `🎙️ Πες στον αέρα: «Έπεσε δώρο από [χορηγός]! Ανοίξτε τώρα την εφαρμογή REDIE 969, οι ${winners} πιο γρήγοροι κερδίζουν [δώρο]!»`
    : `🎙️ Πες στον αέρα: «${name} από [χορηγός]! Δηλώστε συμμετοχή στην εφαρμογή REDIE 969, στο κουμπί κάτω από το logo, και κερδίστε [δώρο]!»`);
  const bubbleText = t(g.bubbleText) || `🎮 Τώρα: ${name} από [χορηγός]! Πάτα εδώ να δεις το μαγαζί.`;
  const winnerText = t(g.winnerText) || '';
  const winnerNote =
    mode === 'quiz' ? `🎟 Στην ΚΛΗΡΩΣΗ πάνω-πάνω πάτα τη σωστή απάντηση (${answer}), μετά «Τράβα νικητή» και πες στον αέρα: «Κερδίζει ο/η … ! Ευχαριστούμε τον [χορηγός]!»`
    : mode === 'word' ? `🎟 Στην ΚΛΗΡΩΣΗ γράψε τη λέξη «${answer}», πάτα «Τράβα νικητή» και πες στον αέρα: «Κερδίζει ο/η … ! Ευχαριστούμε τον [χορηγός]!»`
    : mode === 'number' ? `🎟 Στην ΚΛΗΡΩΣΗ γράψε τον ${answer ? `αριθμό ${answer}` : 'σωστό αριθμό (ρώτα το μαγαζί)'}, πάτα «Βρες τον πιο κοντινό» και πες στον αέρα το όνομα: «Ευχαριστούμε τον [χορηγός]!»`
    : mode === 'poll' ? `🏆 Δες ποιο κέρδισε (Τώρα γίνεται) και πες το στον αέρα: «Ευχαριστούμε τον [χορηγός]!»`
    : mode === 'moment' ? `🏆 Πες στον αέρα: «Οι ${winners} νικητές δείχνουν τον κωδικό τους στο [χορηγός] και παίρνουν το δώρο!»`
    : `🎟 Πάτα «Τράβα νικητή» στην ΚΛΗΡΩΣΗ και πες στον αέρα το όνομα: «Ευχαριστούμε τον [χορηγός]!»`;

  // Η γενική ανακοίνωση της βραδιάς: γυρίζει πίσω όταν τελειώνει το φουσκαλάκι του χορηγού
  const { data: gen } = await db.from('lefki_cues').select('payload').eq('kind', 'announce_on').is('slot', null).order('at', { ascending: true }).limit(1).maybeSingle();
  const generalText = t((gen as any)?.payload?.text);

  const P = `${name}:`;
  const rows: any[] = [];
  const add = (at: string, kind: string, label: string, payload: any, withSponsor = true) => rows.push({ at, kind, label: `${P} ${label}`, payload, status: 'pending', slot, sponsor_id: withSponsor ? sponsorId : null, metric: {} });
  const start = startIso;
  const end = endIso;
  if (ch.pre) add(addMin(start, -5), 'note', 'προαναγγελία', { game: name, text: `🎙️ Πες στον αέρα: «Σε 5 λεπτά ${name} από [χορηγός]! Κρατήστε την εφαρμογή REDIE 969 ανοιχτή και κερδίστε [δώρο].»` });
  if (ch.push) add(start, 'push', 'ειδοποίηση', { title: pushTitle, body: pushBody });
  const base = { game: name, minutes, builder: true, winner_text: winnerText || undefined };
  if (mode === 'poll') add(start, 'poll_start', 'ΞΕΚΙΝΑ', { ...base, poll_id: pollId });
  else if (mode === 'moment') add(start, 'moment_start', 'ΞΕΚΙΝΑ', { ...base, title: '🎁 Δώρο από [χορηγός]!', description: `Πάτα «Το θέλω!»: οι ${winners} πρώτοι κερδίζουν [δώρο]`, max_claims: winners });
  else add(start, 'form_open', 'ΞΕΚΙΝΑ', {
    ...base, mode: lefki, form_id: formId, form_lefki: lefki,
    title: `${name} · από [χορηγός]`,
    subtitle: mode === 'number' ? `${question} Ο πιο κοντινός κερδίζει [δώρο]` : 'Κερδίζεις [δώρο]',
    done_text: mode === 'quiz' || mode === 'word' ? 'Ευχαριστούμε! Αν απάντησες σωστά μπαίνεις στην κλήρωση για [δώρο]. Προσφορά: [χορηγός]'
      : mode === 'number' ? 'Ευχαριστούμε! Ο πιο κοντινός κερδίζει [δώρο]. Προσφορά: [χορηγός]'
      : 'Ευχαριστούμε! Η κλήρωση γίνεται ζωντανά στον αέρα. Προσφορά: [χορηγός]',
    options: mode === 'quiz' ? options : undefined, answer: answer || undefined, question: question || undefined,
  });
  if (ch.air) add(start, 'note', 'πες στον αέρα', { text: airStart });
  if (ch.chat) add(start, 'chat_sponsor_on', 'χορηγός στο chat', {});
  if (ch.bubble) add(start, 'announce_on', 'φουσκαλάκι χορηγού', { text: bubbleText });
  if (['quiz', 'word', 'number', 'raffle'].includes(mode)) add(end, 'form_close', 'κλείνει το παιχνίδι', {});
  add(addMin(end, 1), 'note', mode === 'moment' || mode === 'poll' ? 'νικητές' : 'κλήρωση', { text: winnerNote });
  if (ch.bubble) add(addMin(end, 3), 'announce_on', generalText ? 'πίσω η γενική ανακοίνωση' : 'τέλος φουσκαλάκι', { text: generalText || ' ' }, false);
  if (ch.chat) add(addMin(end, 3), 'chat_sponsor_off', 'τέλος χορηγού στο chat', {});

  // Αν η γενική ανακοίνωση δεν υπάρχει, κλείνουμε το φουσκαλάκι αντί να βάλουμε κενό
  for (const r of rows) if (r.kind === 'announce_on' && !t(r.payload.text)) { r.kind = 'announce_off'; r.payload = {}; }
  for (const r of rows) if (hasBlank(...Object.values(r.payload).filter((v) => typeof v === 'string').map((v: any) => v.replace(/\[(χορηγός|δώρο)\]/gi, '')))) return jsonError('Κάποιο κείμενο έχει ακόμα [κενό]', 400);

  const { error } = await db.from('lefki_cues').insert(rows);
  if (error) {
    if (formId) await db.from('app_forms').delete().eq('id', formId);
    if (pollId) await db.from('polls').delete().eq('id', pollId);
    return jsonError(error.message, 500);
  }
  return NextResponse.json({ ok: true, slot, sponsor_id: sponsorId, cues: rows.length, form_id: formId, poll_id: pollId });
}
