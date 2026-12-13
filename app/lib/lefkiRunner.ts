// 📜 Λευκή Νύχτα — εκτέλεση μιας γραμμής του προγράμματος (server only).
// Το χρησιμοποιούν: /api/lefki/run (κουμπί χειριστή) και /api/lefki/tick (αυτόματο, κάθε 30″).
import { getSupabaseAdmin } from './supabaseAdmin';

export type Cue = {
  id: number;
  at: string;
  kind: 'push' | 'poll_start' | 'poll_stop' | 'fx_on' | 'fx_off' | 'announce_on' | 'announce_off' | 'note';
  label: string | null;
  payload: any;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
};

// Κείμενα με [κενό] (π.χ. «[χορηγός]») δεν φεύγουν ποτέ: προστασία από πρόχειρο κείμενο στον αέρα
function placeholder(...texts: (string | undefined | null)[]): boolean {
  return texts.some((t) => typeof t === 'string' && /\[[^\]]+\]/.test(t));
}

async function sendPushToAll(origin: string, title: string, body: string) {
  const r = await fetch(new URL('/api/send-notification', origin), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.SESSION_SECRET || '' },
    body: JSON.stringify({ toAll: true, title, body }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `push HTTP ${r.status}`);
  return j;
}

/** Τρέχει τη γραμμή. Επιστρέφει σύντομο κείμενο αποτελέσματος (ή πετάει σφάλμα). */
export async function executeCue(cue: Cue, origin: string): Promise<string> {
  const db = getSupabaseAdmin();
  const p = cue.payload || {};

  switch (cue.kind) {
    case 'note':
      return 'Υπενθύμιση';

    case 'push': {
      const title = String(p.title || '').trim();
      const body = String(p.body || '').trim();
      if (!title || !body) throw new Error('Λείπει τίτλος ή μήνυμα');
      if (placeholder(title, body)) throw new Error('Έχει ακόμα [κενό] στο κείμενο. Συμπλήρωσέ το.');
      const j = await sendPushToAll(origin, title, body);
      await db.from('app_notifications').insert({ title, body, type: 'general' });
      return `Στάλθηκε σε ${j?.sent ?? '?'} κινητά (${Math.round((j?.elapsedMs || 0) / 1000)}″)`;
    }

    case 'poll_start': {
      const pollId = Number(p.poll_id);
      if (!pollId) throw new Error('Δεν έχει διαλεχτεί παιχνίδι');
      const { data: poll } = await db.from('polls').select('id, question').eq('id', pollId).maybeSingle();
      if (!poll) throw new Error('Το παιχνίδι δεν υπάρχει πια');
      await db.from('polls').update({ is_active: false, countdown_end: null }).neq('id', pollId);
      const minutes = Number(p.minutes) || 0;
      const countdown_end = minutes > 0 ? new Date(Date.now() + minutes * 60000).toISOString() : null;
      const { error } = await db.from('polls').update({ is_active: true, countdown_end, show_results: true }).eq('id', pollId);
      if (error) throw new Error(error.message);
      return `Ξεκίνησε «${poll.question}»${minutes ? ` για ${minutes}′` : ''}`;
    }

    case 'poll_stop': {
      const { error } = await db.from('polls').update({ is_active: false, countdown_end: null }).eq('is_active', true);
      if (error) throw new Error(error.message);
      return 'Σταμάτησαν τα παιχνίδια';
    }

    case 'fx_on': {
      const { data: a } = await db.from('app_animations').select('id, name, type, settings').eq('id', p.anim_id).maybeSingle();
      if (!a) throw new Error('Το εφέ δεν υπάρχει');
      if (a.type === 'dedication') throw new Error('Η αφιέρωση δεν μπαίνει από εδώ');
      const settings = { ...(a.settings || {}), started_at: new Date().toISOString() };
      const { error } = await db.from('app_animations').update({ is_active: true, settings }).eq('id', a.id);
      if (error) throw new Error(error.message);
      return `Άναψε: ${a.name}`;
    }

    case 'fx_off': {
      let q = db.from('app_animations').update({ is_active: false }).eq('is_active', true).neq('type', 'dedication');
      if (p.anim_id) q = q.eq('id', p.anim_id);
      const { error } = await q;
      if (error) throw new Error(error.message);
      return p.anim_id ? 'Έσβησε το εφέ' : 'Έσβησαν όλα τα εφέ';
    }

    case 'announce_on': {
      const text = String(p.text || '').trim();
      if (!text) throw new Error('Λείπει το κείμενο');
      if (placeholder(text)) throw new Error('Έχει ακόμα [κενό] στο κείμενο. Συμπλήρωσέ το.');
      const { error } = await db.from('settings').update({ announcement: text, announcement_active: true }).eq('id', 1);
      if (error) throw new Error(error.message);
      return 'Η ανακοίνωση φαίνεται';
    }

    case 'announce_off': {
      const { error } = await db.from('settings').update({ announcement_active: false }).eq('id', 1);
      if (error) throw new Error(error.message);
      return 'Η ανακοίνωση κρύφτηκε';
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
    .select('id, at, kind, label, payload, status')
    .maybeSingle();
  if (!claimed) return { ok: false, result: 'Τρέχει ήδη ή έχει γίνει' };
  try {
    const result = await executeCue(claimed as Cue, origin);
    await db.from('lefki_cues').update({ status: 'done', done_at: new Date().toISOString(), result }).eq('id', id);
    return { ok: true, result };
  } catch (e: any) {
    const result = e?.message || 'Σφάλμα';
    await db.from('lefki_cues').update({ status: 'failed', done_at: new Date().toISOString(), result }).eq('id', id);
    return { ok: false, result };
  }
}
