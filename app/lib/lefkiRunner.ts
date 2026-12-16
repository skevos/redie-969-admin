// 📜 Λευκή Νύχτα — εκτέλεση μιας γραμμής του προγράμματος (server only).
// Το χρησιμοποιούν: /api/lefki/cues (κουμπί) και /api/lefki/tick (αυτόματο, κάθε 30″).
import { getSupabaseAdmin } from './supabaseAdmin';

export type Cue = {
  id: number;
  at: string;
  kind: 'push' | 'poll_start' | 'poll_stop' | 'fx_on' | 'fx_off' | 'announce_on' | 'announce_off' | 'note' | 'chat_sponsor_on' | 'chat_sponsor_off' | 'moment_start' | 'moment_stop' | 'form_open' | 'form_close' | 'chat_open' | 'chat_close';
  label: string | null;
  payload: any;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
  slot?: number | null;
  sponsor_id?: number | null;
  metric?: any;
};

export type Sponsor = { id: number; name: string; link_url: string | null; logo_url: string | null; prize: string | null; air_line: string | null; chat_text: string | null };

// Κείμενα με [κενό] (π.χ. «[χορηγός]») δεν φεύγουν ποτέ: προστασία από πρόχειρο κείμενο στον αέρα
export function hasBlank(...texts: (string | undefined | null)[]): boolean {
  return texts.some((t) => typeof t === 'string' && /\[[^\]]+\]/.test(t));
}

/** Βάζει το όνομα/δώρο του χορηγού στη θέση των [χορηγός], [δώρο], [χορηγοί]. */
export function fillText(text: string, sponsor: Sponsor | null, all: Sponsor[]): string {
  let t = String(text || '');
  if (sponsor) {
    t = t.replace(/\[χορηγός\]/gi, sponsor.name);
    if (sponsor.prize) t = t.replace(/\[δώρο\]/gi, sponsor.prize);
  }
  if (all.length) t = t.replace(/\[χορηγοί\]/gi, all.map((s) => s.name).join(', '));
  return t;
}

/** Ο σύνδεσμος που μετράει τα κλικ και μετά πάει στο μαγαζί. */
export function goLink(origin: string, sponsor: Sponsor | null): string | null {
  if (!sponsor?.link_url) return null;
  return new URL(`/go/${sponsor.id}`, origin).toString();
}

export async function sendPushToAll(origin: string, title: string, body: string, dryRun = false) {
  const r = await fetch(new URL('/api/send-notification', origin), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.SESSION_SECRET || '' },
    body: JSON.stringify({ toAll: true, title, body, dryRun }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `push HTTP ${r.status}`);
  return j;
}

async function listenersNow(): Promise<number | null> {
  try {
    const { count } = await getSupabaseAdmin().from('active_listeners').select('id', { count: 'exact', head: true });
    return typeof count === 'number' ? count : null;
  } catch { return null; }
}

/** Τρέχει τη γραμμή. Επιστρέφει κείμενο αποτελέσματος + νούμερα για την αναφορά χορηγού. */
export async function executeCue(cue: Cue, origin: string): Promise<{ result: string; metric: any }> {
  const db = getSupabaseAdmin();
  const p = cue.payload || {};
  const { data: allSp } = await db.from('lefki_sponsors').select('*').order('id');
  const all = (allSp || []) as Sponsor[];
  const sponsor = cue.sponsor_id ? all.find((s) => s.id === cue.sponsor_id) || null : null;
  const metric: any = { listeners: await listenersNow(), sponsor_id: sponsor?.id ?? null };

  switch (cue.kind) {
    case 'note':
      return { result: 'Υπενθύμιση', metric: { ...metric, mention: !!sponsor && /\[χορηγός\]/i.test(String(p.text || '')) } };

    case 'push': {
      const title = fillText(p.title, sponsor, all).trim();
      const body = fillText(p.body, sponsor, all).trim();
      if (!title || !body) throw new Error('Λείπει τίτλος ή μήνυμα');
      if (hasBlank(title, body)) throw new Error('Έχει ακόμα [κενό] στο κείμενο (λείπει χορηγός;). Συμπλήρωσέ το.');
      const j = await sendPushToAll(origin, title, body);
      await db.from('app_notifications').insert({ title, body, type: 'general' });
      return { result: `Στάλθηκε σε ${j?.sent ?? '?'} κινητά (${Math.round((j?.elapsedMs || 0) / 1000)}″)`, metric: { ...metric, sent: j?.sent ?? 0, title, body } };
    }

    case 'poll_start': {
      const pollId = Number(p.poll_id);
      if (!pollId) throw new Error('Δεν έχει διαλεχτεί παιχνίδι');
      const { data: poll } = await db.from('polls').select('id, question').eq('id', pollId).maybeSingle();
      if (!poll) throw new Error('Το παιχνίδι δεν υπάρχει πια');
      const { data: full } = await db.from('polls').select('question, option_1, option_2, option_3, option_4').eq('id', pollId).maybeSingle();
      if (full && hasBlank(full.question, full.option_1, full.option_2, full.option_3, full.option_4)) throw new Error('Η ψηφοφορία έχει ακόμα [κενό] (π.χ. [τραγούδι 1]). Συμπλήρωσέ τη.');
      await db.from('polls').update({ is_active: false, countdown_end: null }).neq('id', pollId);
      const minutes = Number(p.minutes) || 0;
      const countdown_end = minutes > 0 ? new Date(Date.now() + minutes * 60000).toISOString() : null;
      const update: any = { is_active: true, countdown_end, show_results: true };
      if (sponsor) {
        const link = goLink(origin, sponsor);
        update.sponsor_name = sponsor.name;
        update.sponsor_url = link;
        update.sponsor_url_active = !!link;
      }
      const { error } = await db.from('polls').update(update).eq('id', pollId);
      if (error) throw new Error(error.message);
      return { result: `Ξεκίνησε «${poll.question}»${minutes ? ` για ${minutes}′` : ''}`, metric: { ...metric, poll_id: pollId } };
    }

    case 'moment_start': {
      // 🎁 Moment: δώρο στην οθόνη, το παίρνουν οι πρώτοι (η βάση δίνει ένα ανά κινητό)
      const title = fillText(p.title || '🎁 Δώρο από [χορηγός]!', sponsor, all).trim();
      const description = fillText(p.description || 'Πάτα «Το θέλω!»: οι πρώτοι κερδίζουν [δώρο]', sponsor, all).trim();
      if (hasBlank(title, description)) throw new Error('Έχει ακόμα [κενό] (λείπει χορηγός ή δώρο;). Συμπλήρωσέ το.');
      const minutes = Math.max(1, Number(p.minutes) || 3);
      const max_claims = Math.max(1, Number(p.max_claims) || 10);
      await db.from('presence_moments').update({ is_active: false }).eq('is_active', true);
      const nowIso = new Date().toISOString();
      const { data: ins, error } = await db.from('presence_moments').insert({
        title, description, start_at: nowIso, end_at: new Date(Date.now() + minutes * 60000).toISOString(),
        sponsor_name: sponsor?.name || null, sponsor_url: goLink(origin, sponsor), sponsor_logo_url: sponsor?.logo_url || null, max_claims, is_active: true,
      }).select('id').single();
      if (error) throw new Error(error.message);
      return { result: `Έπεσε το δώρο «${title}» για ${minutes}′ (${max_claims} νικητές)`, metric: { ...metric, moment_id: ins?.id } };
    }

    case 'moment_stop': {
      const { error } = await db.from('presence_moments').update({ is_active: false }).eq('is_active', true);
      if (error) throw new Error(error.message);
      return { result: 'Σταμάτησε το δώρο (Moment)', metric };
    }

    case 'form_open': {
      // 📝 Φόρμα παιχνιδιού (λέξη / αριθμός / κλήρωση): παίρνει το κουμπί της εφαρμογής όσο είναι ανοιχτή
      const formId = Number(p.form_id);
      if (!formId) throw new Error('Δεν έχει οριστεί φόρμα');
      const title = fillText(p.title || '', sponsor, all).trim();
      const subtitle = fillText(p.subtitle || '', sponsor, all).trim();
      const done_text = fillText(p.done_text || '', sponsor, all).trim();
      if (hasBlank(title, subtitle, done_text)) throw new Error('Έχει ακόμα [κενό] (λείπει χορηγός ή δώρο;). Συμπλήρωσέ το.');
      const { data: prev } = await db.from('app_forms').select('id').eq('is_active', true).neq('id', formId);
      const prevIds = (prev || []).map((r: any) => r.id);
      if (prevIds.length) await db.from('app_forms').update({ is_active: false }).in('id', prevIds);
      const upd: any = { is_active: true };
      if (title) upd.title = title;
      if (subtitle) upd.subtitle = subtitle;
      if (done_text) upd.done_text = done_text;
      const { error } = await db.from('app_forms').update(upd).eq('id', formId);
      if (error) throw new Error(error.message);
      return { result: `Άνοιξε η φόρμα «${title || formId}»`, metric: { ...metric, form_id: formId, mode: p.mode || 'raffle', opened_at: new Date().toISOString(), restore: prevIds } };
    }

    case 'form_close': {
      const { data: on } = await db.from('lefki_cues').select('metric').eq('kind', 'form_open').eq('slot', cue.slot ?? -1).eq('status', 'done').order('done_at', { ascending: false }).limit(1).maybeSingle();
      const m = (on as any)?.metric || {};
      const formId = Number(p.form_id) || Number(m.form_id);
      if (formId) await db.from('app_forms').update({ is_active: false }).eq('id', formId);
      if (Array.isArray(m.restore) && m.restore.length) await db.from('app_forms').update({ is_active: true }).in('id', m.restore);
      let entries: number | null = null;
      if (formId && m.opened_at) {
        const { count } = await db.from('song_requests').select('id', { count: 'exact', head: true }).eq('form_id', formId).gte('created_at', m.opened_at);
        entries = count ?? null;
      }
      return { result: `Έκλεισε η φόρμα${entries !== null ? ` · ${entries} συμμετοχές` : ''}`, metric: { ...metric, form_id: formId, entries } };
    }

    case 'poll_stop': {
      const { error } = await db.from('polls').update({ is_active: false, countdown_end: null }).eq('is_active', true);
      if (error) throw new Error(error.message);
      return { result: 'Σταμάτησαν τα παιχνίδια', metric };
    }

    case 'chat_sponsor_on': {
      if (!sponsor) throw new Error('Δεν έχει μπει χορηγός σε αυτό το παιχνίδι');
      // Κρύβω προσωρινά τα μηνύματα χορηγών του σταθμού και τα ξαναβάζω στο «τέλος χορηγού»
      const { data: prev } = await db.from('chat_sponsored_messages').select('id').eq('is_active', true);
      const prevIds = (prev || []).map((r: any) => r.id);
      if (prevIds.length) await db.from('chat_sponsored_messages').update({ is_active: false }).in('id', prevIds);
      const link = goLink(origin, sponsor);
      const message = (sponsor.chat_text || '').trim() || `🎁 Το παιχνίδι είναι προσφορά του ${sponsor.name}!`;
      const { data: ins, error } = await db.from('chat_sponsored_messages')
        .insert({ message, sponsor_name: sponsor.name, sponsor_url: link, sponsor_url_active: !!link, is_active: true })
        .select('id').single();
      if (error) throw new Error(error.message);
      return { result: `Στο chat: ${sponsor.name}`, metric: { ...metric, inserted: ins?.id, restore: prevIds } };
    }

    case 'chat_open': {
      // 💬 Chat ανοιχτό όλη τη βραδιά (όχι μόνο στις ζωντανές εκπομπές), με slow mode: ένα μήνυμα ανά Χ″ ανά κινητό
      const slow = Math.max(0, Math.min(300, Number(p.slow_seconds ?? 30)));
      const { data: prev } = await db.from('chat_config').select('auto_mode, is_chat_open, slow_seconds').eq('id', 1).maybeSingle();
      const { error } = await db.from('chat_config').update({ is_chat_open: true, auto_mode: false, slow_seconds: slow }).eq('id', 1);
      if (error) throw new Error(error.message);
      return { result: `Το chat άνοιξε για όλη τη βραδιά${slow ? ` · ένα μήνυμα ανά ${slow}″` : ''}`, metric: { ...metric, prev: prev || null } };
    }

    case 'chat_close': {
      // Πίσω στην κανονική λειτουργία: το chat ανοίγει/κλείνει μόνο του με τις εκπομπές, χωρίς slow mode
      const { data: on } = await db.from('lefki_cues').select('metric').eq('kind', 'chat_open').eq('status', 'done').order('done_at', { ascending: false }).limit(1).maybeSingle();
      const prev: any = (on as any)?.metric?.prev || {};
      const { error } = await db.from('chat_config').update({ auto_mode: prev.auto_mode ?? true, is_chat_open: !!prev.is_chat_open && prev.auto_mode === false, slow_seconds: Number(prev.slow_seconds) || 0 }).eq('id', 1);
      if (error) throw new Error(error.message);
      return { result: 'Το chat γύρισε στην κανονική του λειτουργία', metric };
    }

    case 'chat_sponsor_off': {
      // Βρίσκω το «χορηγός στο chat» της ίδιας ώρας για να σβήσω το δικό μας και να επαναφέρω τα παλιά
      const { data: on } = await db.from('lefki_cues').select('metric').eq('kind', 'chat_sponsor_on').eq('slot', cue.slot ?? -1).eq('status', 'done').order('done_at', { ascending: false }).limit(1).maybeSingle();
      const m = (on as any)?.metric || {};
      if (m.inserted) await db.from('chat_sponsored_messages').update({ is_active: false }).eq('id', m.inserted);
      // Επαναφέρω μόνο τα μηνύματα του σταθμού (όχι άλλων παιχνιδιών) και μόνο αν δεν τρέχει άλλος χορηγός παιχνιδιού
      const { data: ons } = await db.from('lefki_cues').select('metric, status').eq('kind', 'chat_sponsor_on');
      const gameMsgIds = new Set((ons || []).map((o: any) => Number(o.metric?.inserted)).filter(Boolean));
      const { data: stillOn } = await db.from('chat_sponsored_messages').select('id').eq('is_active', true);
      const otherGameRunning = (stillOn || []).some((r: any) => gameMsgIds.has(Number(r.id)));
      const back = (Array.isArray(m.restore) ? m.restore : []).map(Number).filter((id: number) => !gameMsgIds.has(id));
      if (!otherGameRunning && back.length) await db.from('chat_sponsored_messages').update({ is_active: true }).in('id', back);
      return { result: m.inserted ? 'Έφυγε ο χορηγός από το chat' : 'Δεν υπήρχε χορηγός στο chat', metric };
    }

    case 'fx_on': {
      const { data: a } = await db.from('app_animations').select('id, name, type, settings').eq('id', p.anim_id).maybeSingle();
      if (!a) throw new Error('Το εφέ δεν υπάρχει');
      if (a.type === 'dedication') throw new Error('Η αφιέρωση δεν μπαίνει από εδώ');
      const settings = { ...(a.settings || {}), started_at: new Date().toISOString() };
      const { error } = await db.from('app_animations').update({ is_active: true, settings }).eq('id', a.id);
      if (error) throw new Error(error.message);
      return { result: `Άναψε: ${a.name}`, metric };
    }

    case 'fx_off': {
      let q = db.from('app_animations').update({ is_active: false }).eq('is_active', true).neq('type', 'dedication');
      if (p.anim_id) q = q.eq('id', p.anim_id);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return { result: p.anim_id ? 'Έσβησε το εφέ' : 'Έσβησαν όλα τα εφέ', metric };
    }

    case 'announce_on': {
      const text = fillText(p.text, sponsor, all).trim();
      if (!text) throw new Error('Λείπει το κείμενο');
      if (hasBlank(text)) throw new Error('Έχει ακόμα [κενό] στο κείμενο. Συμπλήρωσέ το.');
      // Το φουσκαλάκι της ανακοίνωσης πάει στο μαγαζί του χορηγού (αν έχει χορηγό), αλλιώς δεν έχει link
      const link = goLink(origin, sponsor);
      const { error } = await db.from('settings').update({ announcement: text, announcement_active: true, announcement_url: link, announcement_url_active: !!link }).eq('id', 1);
      if (error) throw new Error(error.message);
      // 🃏 Κάρτα σε όλα τα κινητά (π.χ. Κυνήγι θησαυρού): φαίνεται για λίγα δευτερόλεπτα πάνω από την εφαρμογή
      if (p.card && typeof p.card === 'object') {
        const c: any = {};
        for (const k of ['label', 'title', 'subtitle', 'message', 'footer']) c[k] = fillText(String(p.card[k] || ''), sponsor, all).trim();
        if (hasBlank(c.label, c.title, c.subtitle, c.message, c.footer)) throw new Error('Η κάρτα έχει ακόμα [κενό]');
        const settings = { ...c, colors: Array.isArray(p.card.colors) ? p.card.colors : ['#8a6d00', '#f5c400'], text: p.card.text || '#ffffff', duration: Number(p.card.duration) || 30, started_at: new Date().toISOString() };
        await db.from('app_animations').update({ is_active: true, settings }).eq('type', 'form_card');
        return { result: 'Η ανακοίνωση φαίνεται + κάρτα στα κινητά', metric };
      }
      return { result: 'Η ανακοίνωση φαίνεται', metric };
    }

    case 'announce_off': {
      const { error } = await db.from('settings').update({ announcement_active: false }).eq('id', 1);
      if (error) throw new Error(error.message);
      return { result: 'Η ανακοίνωση κρύφτηκε', metric };
    }
  }
  throw new Error('Άγνωστη ενέργεια');
}

/** Κλειδώνει τη γραμμή (μόνο ένας την τρέχει), την εκτελεί και γράφει το αποτέλεσμα. */
export async function claimAndRun(id: number, origin: string, by: string, allowAgain = false): Promise<{ ok: boolean; result: string }> {
  const db = getSupabaseAdmin();
  const from = allowAgain ? ['pending', 'failed', 'skipped', 'done'] : ['pending', 'failed', 'skipped'];
  const { data: claimed } = await db
    .from('lefki_cues')
    .update({ status: 'running', run_by: by })
    .eq('id', id)
    .in('status', from)
    .select('id, at, kind, label, payload, status, slot, sponsor_id')
    .maybeSingle();
  if (!claimed) return { ok: false, result: 'Τρέχει ήδη ή έχει γίνει' };
  try {
    const { result, metric } = await executeCue(claimed as Cue, origin);
    await db.from('lefki_cues').update({ status: 'done', done_at: new Date().toISOString(), result, metric }).eq('id', id);
    return { ok: true, result };
  } catch (e: any) {
    const result = e?.message || 'Σφάλμα';
    await db.from('lefki_cues').update({ status: 'failed', done_at: new Date().toISOString(), result }).eq('id', id);
    return { ok: false, result };
  }
}


/** 🧹 Κλείνει τις φόρμες-παιχνίδια της Λευκής Νύχτας (όλες ή όσες δοθούν) και ξαναβάζει όποια φόρμα είχε κρύψει το παιχνίδι (π.χ. τα αιτήματα). */
export async function closeGameForms(only?: number[]): Promise<number[]> {
  const db = getSupabaseAdmin();
  const { data: open } = await db.from('app_forms').select('id, card').eq('is_active', true);
  const ids = (open || []).filter((f: any) => f?.card && f.card.lefki).map((f: any) => Number(f.id)).filter((id: number) => !only || only.includes(id));
  if (!ids.length) return [];
  await db.from('app_forms').update({ is_active: false }).in('id', ids);
  const { data: opens } = await db.from('lefki_cues').select('metric').eq('kind', 'form_open').eq('status', 'done').order('done_at', { ascending: false }).limit(30);
  const seen = new Set<number>();
  const restore = new Set<number>();
  for (const o of opens || []) {
    const m: any = (o as any).metric || {};
    const fid = Number(m.form_id);
    if (!ids.includes(fid) || seen.has(fid)) continue;
    seen.add(fid);
    if (Array.isArray(m.restore)) m.restore.forEach((x: any) => restore.add(Number(x)));
  }
  const lefkiIds = new Set((open || []).filter((f: any) => f?.card && f.card.lefki).map((f: any) => Number(f.id)));
  const back = [...restore].filter((x) => !ids.includes(x) && !lefkiIds.has(x));
  if (back.length) await db.from('app_forms').update({ is_active: true }).in('id', back);
  return ids;
}

/** ⏱ Πόσα λεπτά μένει ανοιχτό ένα παιχνίδι-φόρμα: όσο λέει το πρόγραμμα (άνοιγμα → κλείσιμο), αλλιώς 10′. */
export function formMinutes(open: any, cues: any[]): number {
  const close = cues.find((c) => c.kind === 'form_close' && c.slot != null && c.slot === open.slot);
  const planned = close ? Math.round((new Date(close.at).getTime() - new Date(open.at).getTime()) / 60000) : Number(open?.payload?.minutes) || 10;
  return Math.min(30, Math.max(3, planned || 10));
}
export const FORM_GRACE_MIN = 5;

/**
 * 🛡 Δίχτυ ασφαλείας (τρέχει κάθε 30″, ΑΚΟΜΑ ΚΑΙ με κλειστό αυτόματο):
 * - παιχνίδι-φόρμα που ξεχάστηκε ανοιχτό κλείνει μόνο του (διάρκεια προγράμματος + 5′)
 * - ψηφοφορία με χρόνο που έληξε πάνω από 10′ πριν φεύγει από την εφαρμογή
 * Φόρμες που άνοιξαν με το χέρι από τη σελίδα «Φόρμες» (χωρίς γραμμή προγράμματος) δεν τις αγγίζει.
 */
export async function sweepStaleGames(): Promise<{ forms: number[]; polls: number[] }> {
  const db = getSupabaseAdmin();
  const out = { forms: [] as number[], polls: [] as number[] };
  const { data: open } = await db.from('app_forms').select('id, card').eq('is_active', true);
  const gameIds = (open || []).filter((f: any) => f?.card && f.card.lefki).map((f: any) => Number(f.id));
  if (gameIds.length) {
    const { data: cues } = await db.from('lefki_cues').select('id, kind, slot, at, done_at, status, payload, metric').in('kind', ['form_open', 'form_close']);
    for (const id of gameIds) {
      const opened = (cues || [])
        .filter((c: any) => c.kind === 'form_open' && c.status === 'done' && c.done_at && Number(c.metric?.form_id ?? c.payload?.form_id) === id)
        .sort((a: any, b: any) => +new Date(b.done_at) - +new Date(a.done_at))[0];
      if (!opened) continue;
      const limit = (formMinutes(opened, cues || []) + FORM_GRACE_MIN) * 60000;
      if (Date.now() - new Date(opened.done_at).getTime() > limit) out.forms.push(...(await closeGameForms([id])));
    }
  }
  const cutoff = new Date(Date.now() - 10 * 60000).toISOString();
  const { data: stale } = await db.from('polls').select('id').eq('is_active', true).not('countdown_end', 'is', null).lt('countdown_end', cutoff);
  const pids = (stale || []).map((r: any) => r.id);
  if (pids.length) { await db.from('polls').update({ is_active: false, countdown_end: null }).in('id', pids); out.polls = pids; }
  return out;
}
