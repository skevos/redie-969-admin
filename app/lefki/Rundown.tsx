'use client';
// 📜 Πρόγραμμα βραδιάς: η Λευκή Νύχτα γραμμή-γραμμή.
// Χειριστής: βλέπει το επόμενο και πατάει «ΕΠΟΜΕΝΟ ▶». Owner/admin: επιπλέον φτιάχνει/αλλάζει γραμμές.
// Μόνο ο owner ανοίγει/κλείνει το «Αυτόματο» (τότε ο server τρέχει κάθε γραμμή στην ώρα της).

import { useState } from 'react';
import Portal from './Portal';

export type Cue = {
  id: number; at: string; kind: string; label: string | null; payload: any;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped'; result: string | null; done_at: string | null; run_by: string | null;
};
type PollLite = { id: number; question: string; sponsor_name: string | null };
type FxLite = { id: string; name: string; type: string };

export const KIND: Record<string, { icon: string; name: string }> = {
  push: { icon: '🔔', name: 'Ειδοποίηση σε όλους' },
  poll_start: { icon: '▶️', name: 'Ξεκίνα παιχνίδι' },
  poll_stop: { icon: '⏹', name: 'Τέλος παιχνιδιού' },
  fx_on: { icon: '✨', name: 'Άναψε εφέ' },
  fx_off: { icon: '🌑', name: 'Σβήσε εφέ' },
  announce_on: { icon: '📢', name: 'Δείξε ανακοίνωση' },
  announce_off: { icon: '🙈', name: 'Κρύψε ανακοίνωση' },
  note: { icon: '📝', name: 'Υπενθύμιση (δεν κάνει τίποτα)' },
  chat_sponsor_on: { icon: '💬', name: 'Χορηγός στο chat' },
  moment_start: { icon: '🎁', name: 'Πέφτει δώρο (Moment)' },
  form_open: { icon: '📝', name: 'Άνοιξε φόρμα παιχνιδιού' },
  form_close: { icon: '🔒', name: 'Κλείσε φόρμα παιχνιδιού' },
  moment_stop: { icon: '⏹', name: 'Τέλος δώρου (Moment)' },
  chat_sponsor_off: { icon: '💬', name: 'Τέλος χορηγού στο chat' },
  chat_open: { icon: '💬', name: 'Άνοιξε το chat (όλη τη βραδιά, slow mode)' },
  chat_close: { icon: '💬', name: 'Chat πίσω στο κανονικό' },
};

const C = { card: '#ffffff', line: '#e5e7eb', text: '#111827', dim: '#6b7280', red: '#dc2626', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6' };
const input: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#f9fafb', color: C.text, fontSize: 15, boxSizing: 'border-box' };
const btn = (bg: string, extra?: React.CSSProperties): React.CSSProperties => ({ padding: '10px 14px', borderRadius: 12, border: 'none', background: bg, color: (({'#f3f4f6':'#374151','#e5e7eb':'#374151','#fef3c7':'#92400e','#fee2e2':'#b91c1c','#dcfce7':'#166534'} as Record<string,string>)[bg] || 'white'), fontWeight: 800, fontSize: 14, cursor: 'pointer', ...extra });

export const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'numeric' });
// <input type="datetime-local"> θέλει τοπική ώρα χωρίς ζώνη
const toLocalInput = (iso: string) => { const d = new Date(iso); const off = d.getTimezoneOffset() * 60000; return new Date(d.getTime() - off).toISOString().slice(0, 16); };
const hasBlank = (s?: string) => !!s && /\[[^\]]+\]/.test(s);

export function describe(c: Cue, polls: PollLite[], fx: FxLite[]) {
  const p = c.payload || {};
  switch (c.kind) {
    case 'push': return `${p.title || ''} — ${p.body || ''}`;
    case 'poll_start': { const q = polls.find((x) => x.id === Number(p.poll_id)); return `${q ? q.question : '⚠️ δεν έχει διαλεχτεί παιχνίδι'}${p.minutes ? ` · ${p.minutes}′` : ''}`; }
    case 'fx_on': case 'fx_off': { const a = fx.find((x) => x.id === p.anim_id); return a ? a.name : c.kind === 'fx_off' ? 'όλα τα εφέ' : '⚠️ δεν έχει διαλεχτεί εφέ'; }
    case 'moment_start': return `${p.title || '🎁 Δώρο από [χορηγός]!'} · ${p.minutes || 3}′ · ${p.max_claims || 10} νικητές`;
    case 'form_open': return `${p.game || p.title || 'Φόρμα'} · ${p.minutes || 10}′`;
    case 'announce_on': return p.text || '';
    case 'note': return p.text || '';
    default: return '';
  }
}

export function needsFix(c: Cue) {
  const p = c.payload || {};
  if (c.kind === 'push') return hasBlank(p.title) || hasBlank(p.body) || !p.title || !p.body;
  if (c.kind === 'announce_on') return hasBlank(p.text) || !p.text;
  if (c.kind === 'poll_start') return !p.poll_id;
  if (c.kind === 'moment_start') return hasBlank(p.title) || hasBlank(p.description);
  if (c.kind === 'form_open') return hasBlank(p.title) || hasBlank(p.subtitle) || hasBlank(p.done_text);
  if (c.kind === 'fx_on') return !p.anim_id;
  return false;
}

const EMPTY = { id: 0, at: '2026-12-18T18:00', kind: 'push', label: '', title: '', body: '', text: '', poll_id: '', minutes: '5', anim_id: '', max_claims: '10', raw: {} as any };

export default function Rundown({ now, polls, fx, say, ask, cues, auto, owner, reload, editor = true, windowMin }: {
  now: number; polls: PollLite[]; fx: FxLite[]; say: (m: string, bad?: boolean) => void; ask: (m: string) => Promise<boolean>;
  cues: Cue[]; auto: boolean; owner: boolean; reload: () => void;
  editor?: boolean; windowMin?: number; // windowMin: δείχνει μόνο ό,τι γίνεται μέσα στα επόμενα Χ λεπτά (+ «Δες περισσότερα»)
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [edit, setEdit] = useState<typeof EMPTY | null>(null);
  const [showAll, setShowAll] = useState(false);
  const load = reload;

  async function post(body: any) {
    const r = await fetch('/api/lefki/cues', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j };
  }

  async function run(c: Cue) {
    setBusy(c.id);
    const { ok, j } = await post({ action: 'run', id: c.id, again: c.status === 'done' });
    say(ok ? `✅ ${j.result}` : `❌ ${j.result || j.error || 'Δεν έγινε'}`, !ok);
    setBusy(null); load();
  }

  async function toggleAuto() {
    if (!auto && !(await ask('Ανοίγω το ΑΥΤΟΜΑΤΟ: ο server θα τρέχει κάθε γραμμή μόνος του στην ώρα της. Σίγουρα;'))) return;
    const { ok, j } = await post({ action: 'auto', on: !auto });
    if (!ok) { say(j.error || 'Δεν έγινε', true); return; }
    say(j.auto ? '🤖 Αυτόματο ON' : '✋ Αυτόματο OFF (μόνο με κουμπί)'); load();
  }

  async function save() {
    if (!edit) return;
    const payload: any = { ...(edit.raw || {}) }; // κρατάω ό,τι άλλο έχει η γραμμή (π.χ. όνομα παιχνιδιού)
    if (edit.kind === 'push') { payload.title = edit.title.trim(); payload.body = edit.body.trim(); }
    if (edit.kind === 'announce_on' || edit.kind === 'note') payload.text = edit.text.trim();
    if (edit.kind === 'moment_start') { payload.title = edit.title.trim(); payload.description = edit.body.trim(); payload.minutes = Number(edit.minutes) || 3; payload.max_claims = Number(edit.max_claims) || 10; }
    if (edit.kind === 'poll_start') { payload.poll_id = Number(edit.poll_id) || null; payload.minutes = Number(edit.minutes) || 0; }
    if (edit.kind === 'fx_on' || edit.kind === 'fx_off') payload.anim_id = edit.anim_id || null;
    const { ok, j } = await post({ action: 'save', cue: { id: edit.id || undefined, at: new Date(edit.at).toISOString(), kind: edit.kind, label: edit.label, payload } });
    if (!ok) { say(j.error || 'Δεν αποθηκεύτηκε', true); return; }
    setEdit(null); say('💾 Αποθηκεύτηκε'); load();
  }

  function openEdit(c?: Cue) {
    if (!c) { setEdit({ ...EMPTY }); return; }
    const p = (c as any).raw_payload || c.payload || {};
    setEdit({ id: c.id, at: toLocalInput(c.at), kind: c.kind, label: c.label || '', title: p.title || '', body: p.body || '', text: p.text || '', poll_id: p.poll_id ? String(p.poll_id) : '', minutes: String(p.minutes ?? 5), anim_id: p.anim_id || '', max_claims: String(p.max_claims ?? 10), raw: p, ...(c.kind === 'moment_start' ? { body: p.description || '', minutes: String(p.minutes ?? 3) } : {}) });
  }

  const pending = cues.filter((c) => c.status === 'pending' || c.status === 'failed');
  const next = pending[0] || null;
  const nextIn = next ? Math.round((new Date(next.at).getTime() - now) / 1000) : null;
  const fmtIn = (s: number) => { const a = Math.abs(s); const h = Math.floor(a / 3600), m = Math.floor((a % 3600) / 60), x = a % 60; return `${h ? h + 'ω ' : ''}${m}′ ${String(x).padStart(2, '0')}″`; };
  const upcoming = cues.filter((c) => c.status !== 'done' && c.status !== 'skipped');
  const inWindow = windowMin ? upcoming.filter((c, i) => i === 0 || new Date(c.at).getTime() <= now + windowMin * 60000) : upcoming.slice(0, 12);
  const visible = showAll ? cues : inWindow;
  const more = upcoming.length - inWindow.length;
  const doneCount = cues.filter((c) => c.status === 'done').length;

  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 18, minWidth: 0, boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{windowMin ? `📜 Πρόγραμμα · ${showAll ? 'όλη η βραδιά' : windowMin === 60 ? 'επόμενη 1 ώρα' : `επόμενα ${windowMin}′`}` : '📜 Πρόγραμμα βραδιάς'}{editor && !windowMin ? ' (μόνο εσύ το αλλάζεις)' : ''}</h2>
        <span style={{ color: C.dim, fontSize: 13 }}>{doneCount}/{cues.length} έγιναν</span>
        <div style={{ flex: 1 }} />
        <div style={{ padding: '6px 12px', borderRadius: 999, fontWeight: 800, fontSize: 13, background: auto ? '#dcfce7' : '#e5e7eb' }}>
          {auto ? '🤖 ΑΥΤΟΜΑΤΟ: τρέχει μόνο του στην ώρα του' : '✋ ΧΕΙΡΟΚΙΝΗΤΟ: πατάς εσύ ΕΠΟΜΕΝΟ'}
        </div>
        {owner && <button onClick={toggleAuto} style={btn(auto ? C.red : C.green)}>{auto ? 'Κλείσε αυτόματο' : 'Άνοιξε αυτόματο'}</button>}
      </div>

      {/* Λίστα */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6 }}>
        {!visible.length && <div style={{ color: C.dim, padding: 10 }}>{cues.length ? '🏁 Τελείωσε το πρόγραμμα.' : 'Δεν υπάρχει ακόμα πρόγραμμα.'}</div>}
        {visible.map((c) => {
          const st = c.status;
          const color = st === 'done' ? C.green : st === 'failed' ? C.red : st === 'skipped' ? C.dim : st === 'running' ? C.amber : C.text;
          return (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, background: c.id === next?.id ? '#eff6ff' : 'transparent', border: `1px solid ${C.line}`, opacity: st === 'done' || st === 'skipped' ? 0.6 : 1 }}>
              <div style={{ width: 54, fontWeight: 800, color }}>{hhmm(c.at)}</div>
              <div style={{ fontSize: 18 }}>{KIND[c.kind]?.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {c.label || KIND[c.kind]?.name}{(c as any).sponsor_name ? ` · ${(c as any).sponsor_name}` : ''} {needsFix(c) && st === 'pending' && <span style={{ color: C.amber }}>⚠️</span>}
                </div>
                <div style={{ color: C.dim, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {st === 'pending' ? describe(c, polls, fx) : `${st === 'done' ? '✅' : st === 'failed' ? '❌' : st === 'skipped' ? '⏭' : '⏳'} ${c.result || ''}${c.done_at ? ` · ${hhmm(c.done_at)}` : ''}${c.run_by ? ` · ${c.run_by}` : ''}`}
                </div>
              </div>
              <div style={{ fontSize: 11, color: C.dim }}>{dayLabel(c.at)}</div>
              {editor && st !== 'running' && st !== 'done' && <button title="Τρέξε τώρα" onClick={async () => { if (c.kind !== 'push' || (await ask(`Στέλνω σε ΟΛΑ τα κινητά:\n${c.payload?.title}\n${c.payload?.body}`))) run(c); }} style={btn('#f3f4f6', { padding: '6px 10px' })}>▶</button>}
              {editor && <button title="Αλλαγή" onClick={() => openEdit(c)} style={btn('#f3f4f6', { padding: '6px 10px' })}>✏️</button>}
              {editor && st !== 'pending' && <button title="Ξανά σε αναμονή" onClick={async () => { await post({ action: 'reset', id: c.id }); load(); }} style={btn('#f3f4f6', { padding: '6px 10px' })}>↺</button>}
              {editor && <button title="Σβήσιμο" onClick={async () => { if (await ask('Σβήνω αυτή τη γραμμή;')) { await post({ action: 'delete', id: c.id }); load(); } }} style={btn('#f3f4f6', { padding: '6px 10px' })}>🗑</button>}
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
        <button onClick={() => setShowAll(!showAll)} style={btn('#f3f4f6')}>{showAll ? (windowMin ? '⬆ Μόνο η επόμενη ώρα' : 'Μόνο τα επόμενα') : windowMin ? `⬇ Δες περισσότερα${more > 0 ? ` (${more} ακόμα)` : ''} · όλο το πρόγραμμα` : `Όλο το πρόγραμμα (${cues.length})`}</button>
        {editor && <button onClick={() => openEdit()} style={btn(C.blue)}>➕ Νέα γραμμή</button>}
      </div>

      {/* Φόρμα γραμμής (owner/admin) */}
      {edit && (<Portal>
        <div style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => setEdit(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 18, width: 'min(560px, 100%)', display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>{edit.id ? '✏️ Αλλαγή γραμμής' : '➕ Νέα γραμμή'}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input type="datetime-local" style={input} value={edit.at} onChange={(e) => setEdit({ ...edit, at: e.target.value })} />
              <select style={input} value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>
                {Object.entries(KIND).filter(([k]) => !['fx_on', 'fx_off', 'form_open', 'form_close'].includes(k) || k === edit.kind).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.name}</option>)}
              </select>
            </div>
            <input style={input} placeholder="Τίτλος γραμμής (π.χ. Κουίζ Καλύμνου — Ερώτηση 1)" value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} />
            {edit.kind === 'push' && (<>
              <input style={input} placeholder="Τίτλος ειδοποίησης" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={60} />
              <textarea style={{ ...input, minHeight: 70 }} placeholder="Μήνυμα" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} maxLength={180} />
            </>)}
            {edit.kind === 'moment_start' && (<>
              <input style={input} placeholder="Τίτλος στην οθόνη (π.χ. 🎁 Δώρο από [χορηγός]!)" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              <input style={input} placeholder="Κείμενο (π.χ. Πάτα «Το θέλω!»: οι πρώτοι κερδίζουν [δώρο])" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <select style={input} value={edit.minutes} onChange={(e) => setEdit({ ...edit, minutes: e.target.value })}>
                  {['1', '2', '3', '5', '10'].map((m) => <option key={m} value={m}>{m}′ ανοιχτό</option>)}
                </select>
                <input style={input} type="number" min={1} placeholder="Πόσοι νικητές" value={edit.max_claims} onChange={(e) => setEdit({ ...edit, max_claims: e.target.value })} />
              </div>
            </>)}
            {(edit.kind === 'announce_on' || edit.kind === 'note') && (
              <textarea style={{ ...input, minHeight: 70 }} placeholder={edit.kind === 'note' ? 'Τι πρέπει να γίνει (π.χ. Παρουσιαστής: αναγγελία Κουίζ)' : 'Κείμενο ανακοίνωσης'} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
            )}
            {edit.kind === 'poll_start' && (
              <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr', gap: 8 }}>
                <select style={input} value={edit.poll_id} onChange={(e) => setEdit({ ...edit, poll_id: e.target.value })}>
                  <option value="">— Διάλεξε παιχνίδι —</option>
                  {polls.map((p) => <option key={p.id} value={p.id}>{p.question}{p.sponsor_name ? ` (${p.sponsor_name})` : ''}</option>)}
                </select>
                <select style={input} value={edit.minutes} onChange={(e) => setEdit({ ...edit, minutes: e.target.value })}>
                  {['2', '3', '5', '10', '15', '0'].map((m) => <option key={m} value={m}>{m === '0' ? 'χωρίς χρόνο' : `${m}′`}</option>)}
                </select>
              </div>
            )}
            {(edit.kind === 'fx_on' || edit.kind === 'fx_off') && (
              <select style={input} value={edit.anim_id} onChange={(e) => setEdit({ ...edit, anim_id: e.target.value })}>
                <option value="">{edit.kind === 'fx_off' ? '— Όλα τα εφέ —' : '— Διάλεξε εφέ —'}</option>
                {fx.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}
            <div style={{ color: C.dim, fontSize: 12 }}>Κείμενο με [αγκύλες], π.χ. [χορηγός], δεν φεύγει ποτέ στον αέρα μέχρι να συμπληρωθεί.</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={save} style={btn(C.blue, { flex: 1 })}>💾 Αποθήκευση</button>
              <button onClick={() => setEdit(null)} style={btn('#e5e7eb', { flex: 1 })}>Άκυρο</button>
            </div>
          </div>
        </div>
      </Portal>)}
    </div>
  );
}
