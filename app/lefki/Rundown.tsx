'use client';
// 📜 Πρόγραμμα βραδιάς: η Λευκή Νύχτα γραμμή-γραμμή.
// Χειριστής: βλέπει το επόμενο και πατάει «ΕΠΟΜΕΝΟ ▶». Owner/admin: επιπλέον φτιάχνει/αλλάζει γραμμές.
// Μόνο ο owner ανοίγει/κλείνει το «Αυτόματο» (τότε ο server τρέχει κάθε γραμμή στην ώρα της).

import { useCallback, useEffect, useState } from 'react';

type Cue = {
  id: number; at: string; kind: string; label: string | null; payload: any;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped'; result: string | null; done_at: string | null; run_by: string | null;
};
type PollLite = { id: number; question: string; sponsor_name: string | null };
type FxLite = { id: string; name: string; type: string };

const KIND: Record<string, { icon: string; name: string }> = {
  push: { icon: '🔔', name: 'Ειδοποίηση σε όλους' },
  poll_start: { icon: '▶️', name: 'Ξεκίνα παιχνίδι' },
  poll_stop: { icon: '⏹', name: 'Τέλος παιχνιδιού' },
  fx_on: { icon: '✨', name: 'Άναψε εφέ' },
  fx_off: { icon: '🌑', name: 'Σβήσε εφέ' },
  announce_on: { icon: '📢', name: 'Δείξε ανακοίνωση' },
  announce_off: { icon: '🙈', name: 'Κρύψε ανακοίνωση' },
  note: { icon: '📝', name: 'Υπενθύμιση (δεν κάνει τίποτα)' },
};

const C = { card: '#141a2a', line: '#24304a', text: '#f3f5fb', dim: '#8d97b0', red: '#e53935', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6' };
const input: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#0e1424', color: C.text, fontSize: 15, boxSizing: 'border-box' };
const btn = (bg: string, extra?: React.CSSProperties): React.CSSProperties => ({ padding: '10px 14px', borderRadius: 12, border: 'none', background: bg, color: 'white', fontWeight: 800, fontSize: 14, cursor: 'pointer', ...extra });

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'numeric' });
// <input type="datetime-local"> θέλει τοπική ώρα χωρίς ζώνη
const toLocalInput = (iso: string) => { const d = new Date(iso); const off = d.getTimezoneOffset() * 60000; return new Date(d.getTime() - off).toISOString().slice(0, 16); };
const hasBlank = (s?: string) => !!s && /\[[^\]]+\]/.test(s);

function describe(c: Cue, polls: PollLite[], fx: FxLite[]) {
  const p = c.payload || {};
  switch (c.kind) {
    case 'push': return `${p.title || ''} — ${p.body || ''}`;
    case 'poll_start': { const q = polls.find((x) => x.id === Number(p.poll_id)); return `${q ? q.question : '⚠️ δεν έχει διαλεχτεί παιχνίδι'}${p.minutes ? ` · ${p.minutes}′` : ''}`; }
    case 'fx_on': case 'fx_off': { const a = fx.find((x) => x.id === p.anim_id); return a ? a.name : c.kind === 'fx_off' ? 'όλα τα εφέ' : '⚠️ δεν έχει διαλεχτεί εφέ'; }
    case 'announce_on': return p.text || '';
    case 'note': return p.text || '';
    default: return '';
  }
}

function needsFix(c: Cue) {
  const p = c.payload || {};
  if (c.kind === 'push') return hasBlank(p.title) || hasBlank(p.body) || !p.title || !p.body;
  if (c.kind === 'announce_on') return hasBlank(p.text) || !p.text;
  if (c.kind === 'poll_start') return !p.poll_id;
  if (c.kind === 'fx_on') return !p.anim_id;
  return false;
}

const EMPTY = { id: 0, at: '2026-12-18T18:00', kind: 'push', label: '', title: '', body: '', text: '', poll_id: '', minutes: '5', anim_id: '' };

export default function Rundown({ now, polls, fx, say }: { now: number; polls: PollLite[]; fx: FxLite[]; say: (m: string, bad?: boolean) => void }) {
  const [cues, setCues] = useState<Cue[]>([]);
  const [auto, setAuto] = useState(false);
  const [role, setRole] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [edit, setEdit] = useState<typeof EMPTY | null>(null);
  const [showAll, setShowAll] = useState(false);

  const editor = role === 'owner' || role === 'admin';
  const owner = role === 'owner';

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/lefki/cues', { credentials: 'same-origin', cache: 'no-store' });
      const j = await r.json();
      if (r.ok) { setCues(j.cues || []); setAuto(!!j.auto); setRole(j.role || ''); }
    } catch {}
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  async function post(body: any) {
    const r = await fetch('/api/lefki/cues', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j };
  }

  async function run(c: Cue) {
    setBusy(c.id); setConfirmId(null);
    const { ok, j } = await post({ action: 'run', id: c.id, again: c.status === 'done' });
    say(ok ? `✅ ${j.result}` : `❌ ${j.result || j.error || 'Δεν έγινε'}`, !ok);
    setBusy(null); load();
  }

  async function toggleAuto() {
    if (!auto && !confirm('Ανοίγω το ΑΥΤΟΜΑΤΟ: ο server θα τρέχει κάθε γραμμή μόνος του στην ώρα της. Σίγουρα;')) return;
    const { ok, j } = await post({ action: 'auto', on: !auto });
    if (!ok) { say(j.error || 'Δεν έγινε', true); return; }
    setAuto(!!j.auto); say(j.auto ? '🤖 Αυτόματο ON' : '✋ Αυτόματο OFF (μόνο με κουμπί)');
  }

  async function save() {
    if (!edit) return;
    const payload: any = {};
    if (edit.kind === 'push') { payload.title = edit.title.trim(); payload.body = edit.body.trim(); }
    if (edit.kind === 'announce_on' || edit.kind === 'note') payload.text = edit.text.trim();
    if (edit.kind === 'poll_start') { payload.poll_id = Number(edit.poll_id) || null; payload.minutes = Number(edit.minutes) || 0; }
    if (edit.kind === 'fx_on' || edit.kind === 'fx_off') payload.anim_id = edit.anim_id || null;
    const { ok, j } = await post({ action: 'save', cue: { id: edit.id || undefined, at: new Date(edit.at).toISOString(), kind: edit.kind, label: edit.label, payload } });
    if (!ok) { say(j.error || 'Δεν αποθηκεύτηκε', true); return; }
    setEdit(null); say('💾 Αποθηκεύτηκε'); load();
  }

  function openEdit(c?: Cue) {
    if (!c) { setEdit({ ...EMPTY }); return; }
    const p = c.payload || {};
    setEdit({ id: c.id, at: toLocalInput(c.at), kind: c.kind, label: c.label || '', title: p.title || '', body: p.body || '', text: p.text || '', poll_id: p.poll_id ? String(p.poll_id) : '', minutes: String(p.minutes ?? 5), anim_id: p.anim_id || '' });
  }

  const pending = cues.filter((c) => c.status === 'pending' || c.status === 'failed');
  const next = pending[0] || null;
  const nextIn = next ? Math.round((new Date(next.at).getTime() - now) / 1000) : null;
  const fmtIn = (s: number) => { const a = Math.abs(s); const h = Math.floor(a / 3600), m = Math.floor((a % 3600) / 60), x = a % 60; return `${h ? h + 'ω ' : ''}${m}′ ${String(x).padStart(2, '0')}″`; };
  const visible = showAll ? cues : cues.filter((c) => c.status !== 'done' && c.status !== 'skipped').slice(0, 12);
  const doneCount = cues.filter((c) => c.status === 'done').length;

  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 18, gridColumn: '1 / -1' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>📜 Πρόγραμμα βραδιάς</h2>
        <span style={{ color: C.dim, fontSize: 13 }}>{doneCount}/{cues.length} έγιναν</span>
        <div style={{ flex: 1 }} />
        <div style={{ padding: '6px 12px', borderRadius: 999, fontWeight: 800, fontSize: 13, background: auto ? '#14532d' : '#33405e' }}>
          {auto ? '🤖 ΑΥΤΟΜΑΤΟ: τρέχει μόνο του στην ώρα του' : '✋ ΧΕΙΡΟΚΙΝΗΤΟ: πατάς εσύ ΕΠΟΜΕΝΟ'}
        </div>
        {owner && <button onClick={toggleAuto} style={btn(auto ? C.red : C.green)}>{auto ? 'Κλείσε αυτόματο' : 'Άνοιξε αυτόματο'}</button>}
      </div>

      {/* Επόμενο */}
      {next ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: 14, borderRadius: 14, background: '#0e1424', border: `2px solid ${nextIn !== null && nextIn <= 0 ? C.amber : C.line}`, marginBottom: 14 }}>
          <div style={{ textAlign: 'center', minWidth: 90 }}>
            <div style={{ fontSize: 26, fontWeight: 900 }}>{hhmm(next.at)}</div>
            <div style={{ fontSize: 12, color: nextIn !== null && nextIn <= 0 ? C.amber : C.dim, fontWeight: 700 }}>
              {nextIn === null ? '' : nextIn > 0 ? `σε ${fmtIn(nextIn)}` : `ώρα του! (${fmtIn(nextIn)})`}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontWeight: 800, fontSize: 17 }}>{KIND[next.kind]?.icon} {next.label || KIND[next.kind]?.name}</div>
            <div style={{ color: C.dim, fontSize: 14 }}>{describe(next, polls, fx)}</div>
            {needsFix(next) && <div style={{ color: C.amber, fontSize: 13, fontWeight: 700 }}>⚠️ Θέλει συμπλήρωση πριν τρέξει</div>}
            {next.status === 'failed' && <div style={{ color: C.red, fontSize: 13, fontWeight: 700 }}>❌ {next.result}</div>}
          </div>
          {confirmId === next.id ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => run(next)} disabled={busy === next.id} style={btn(C.red, { fontSize: 16, padding: '14px 18px' })}>{busy === next.id ? '…' : '✅ ΝΑΙ, τρέξ’ το'}</button>
              <button onClick={() => setConfirmId(null)} style={btn('#33405e')}>Άκυρο</button>
            </div>
          ) : (
            <button onClick={() => (next.kind === 'push' ? setConfirmId(next.id) : run(next))} disabled={busy === next.id} style={btn(C.green, { fontSize: 18, padding: '16px 22px' })}>
              {busy === next.id ? 'Τρέχει…' : 'ΕΠΟΜΕΝΟ ▶'}
            </button>
          )}
        </div>
      ) : (
        <div style={{ color: C.dim, marginBottom: 14 }}>{cues.length ? '🏁 Όλο το πρόγραμμα έγινε.' : 'Δεν υπάρχει πρόγραμμα ακόμα.'}</div>
      )}

      {/* Λίστα */}
      <div style={{ display: 'grid', gap: 6 }}>
        {visible.map((c) => {
          const st = c.status;
          const color = st === 'done' ? C.green : st === 'failed' ? C.red : st === 'skipped' ? C.dim : st === 'running' ? C.amber : C.text;
          return (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, background: c.id === next?.id ? '#1b2540' : 'transparent', border: `1px solid ${C.line}`, opacity: st === 'done' || st === 'skipped' ? 0.6 : 1 }}>
              <div style={{ width: 54, fontWeight: 800, color }}>{hhmm(c.at)}</div>
              <div style={{ fontSize: 18 }}>{KIND[c.kind]?.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {c.label || KIND[c.kind]?.name} {needsFix(c) && st === 'pending' && <span style={{ color: C.amber }}>⚠️</span>}
                </div>
                <div style={{ color: C.dim, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {st === 'pending' ? describe(c, polls, fx) : `${st === 'done' ? '✅' : st === 'failed' ? '❌' : st === 'skipped' ? '⏭' : '⏳'} ${c.result || ''}${c.done_at ? ` · ${hhmm(c.done_at)}` : ''}${c.run_by ? ` · ${c.run_by}` : ''}`}
                </div>
              </div>
              <div style={{ fontSize: 11, color: C.dim }}>{dayLabel(c.at)}</div>
              {st !== 'running' && st !== 'done' && <button title="Τρέξε τώρα" onClick={() => (c.kind === 'push' ? (confirm(`Στέλνω σε ΟΛΑ τα κινητά:\n${c.payload?.title}\n${c.payload?.body}`) && run(c)) : run(c))} style={btn('#1f2a44', { padding: '6px 10px' })}>▶</button>}
              {editor && <button title="Αλλαγή" onClick={() => openEdit(c)} style={btn('#1f2a44', { padding: '6px 10px' })}>✏️</button>}
              {editor && st !== 'pending' && <button title="Ξανά σε αναμονή" onClick={async () => { await post({ action: 'reset', id: c.id }); load(); }} style={btn('#1f2a44', { padding: '6px 10px' })}>↺</button>}
              {editor && <button title="Σβήσιμο" onClick={async () => { if (confirm('Σβήνω αυτή τη γραμμή;')) { await post({ action: 'delete', id: c.id }); load(); } }} style={btn('#1f2a44', { padding: '6px 10px' })}>🗑</button>}
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
        <button onClick={() => setShowAll(!showAll)} style={btn('#1f2a44')}>{showAll ? 'Μόνο τα επόμενα' : `Όλο το πρόγραμμα (${cues.length})`}</button>
        {editor && <button onClick={() => openEdit()} style={btn(C.blue)}>➕ Νέα γραμμή</button>}
      </div>

      {/* Φόρμα γραμμής (owner/admin) */}
      {edit && (
        <div style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => setEdit(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 18, width: 'min(560px, 100%)', display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>{edit.id ? '✏️ Αλλαγή γραμμής' : '➕ Νέα γραμμή'}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input type="datetime-local" style={input} value={edit.at} onChange={(e) => setEdit({ ...edit, at: e.target.value })} />
              <select style={input} value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>
                {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.name}</option>)}
              </select>
            </div>
            <input style={input} placeholder="Τίτλος γραμμής (π.χ. Κουίζ Καλύμνου — Ερώτηση 1)" value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} />
            {edit.kind === 'push' && (<>
              <input style={input} placeholder="Τίτλος ειδοποίησης" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={60} />
              <textarea style={{ ...input, minHeight: 70 }} placeholder="Μήνυμα" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} maxLength={180} />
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
              <button onClick={() => setEdit(null)} style={btn('#33405e', { flex: 1 })}>Άκυρο</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
