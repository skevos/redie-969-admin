'use client';
// 📋 Όλο το πλάνο της βραδιάς (από το Excel): κάθε μαγαζί, τι παίζει, πότε, ποιος το λέει.
// Πατάς πάνω → όλες οι πληροφορίες. Αν το παιχνίδι έχει στηθεί, ανοίγει και η πλήρης αναφορά του.

import { useMemo, useState } from 'react';
import Portal from './Portal';
import { PLAN, PlanItem } from './plan';

const C = { card: '#ffffff', line: '#e5e7eb', text: '#111827', dim: '#6b7280', red: '#dc2626', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6' };
const norm = (s: string) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const CAT: Record<PlanItem['cat'], { icon: string; label: string; color: string }> = {
  app: { icon: '📱', label: 'ΣΤΗΝ ΕΦΑΡΜΟΓΗ', color: '#7c3aed' },
  street: { icon: '🎙️', label: 'ΚΟΥΙΖ ΔΡΟΜΟΥ', color: '#0891b2' },
  mention: { icon: '📣', label: 'ΑΝΑΦΟΡΑ', color: '#64748b' },
  open: { icon: '❓', label: 'ΕΚΚΡΕΜΕΙ', color: '#d97706' },
};
const tier = (a: number) => (a >= 400 ? { t: '💎 PLATINUM', bg: '#e0e7ff', fg: '#3730a3' } : a >= 100 ? { t: '🥇 GOLD', bg: '#fef3c7', fg: '#92400e' } : a >= 30 ? { t: '🥈 SILVER', bg: '#f1f5f9', fg: '#334155' } : { t: 'ΑΝΑΦΟΡΑ', bg: '#f9fafb', fg: '#6b7280' });
const startOf = (p: PlanItem) => p.at || (p.time ? p.time.slice(0, 5) : '99:99');

type Slot = { n: number; at: string; name: string; sponsorId: number | null };
type Sp = { id: number; name: string };

export default function PlanList({ slots, sponsors, editor, openSlot, hhmm }: { slots: Slot[]; sponsors: Sp[]; editor: boolean; openSlot: (n: number) => void; hhmm: (iso: string) => string }) {
  const [filter, setFilter] = useState<'all' | PlanItem['cat'] | 'wait'>('all');
  const [open, setOpen] = useState<PlanItem | null>(null);

  // Ποιο παιχνίδι του προγράμματος αντιστοιχεί σε κάθε μαγαζί (με το όνομα χορηγού)
  const built = (p: PlanItem): Slot | null => {
    if (!p.match) return null;
    const sp = sponsors.find((x) => norm(x.name).includes(norm(p.match)));
    return sp ? slots.find((s) => s.sponsorId === sp.id) || null : null;
  };
  const rows = useMemo(() => [...PLAN].sort((a, b) => startOf(a).localeCompare(startOf(b)) || a.store.localeCompare(b.store)), []);
  const status = (p: PlanItem) => {
    const b = built(p);
    if (b) return { ok: true, txt: `✅ Στήθηκε · ${hhmm(b.at)}` };
    if (p.cat === 'app') return { ok: false, txt: '⏳ Δεν έχει στηθεί ακόμα' };
    if (p.cat === 'open') return { ok: false, txt: '❓ Θέλει απόφαση' };
    if (p.cat === 'street') return { ok: true, txt: '🎙️ Στον δρόμο' };
    return { ok: true, txt: '📣 Αναφορά' };
  };
  const shown = rows.filter((p) => filter === 'all' || (filter === 'wait' ? !status(p).ok : p.cat === filter));
  const count = (f: typeof filter) => rows.filter((p) => f === 'all' || (f === 'wait' ? !status(p).ok : p.cat === f)).length;
  const chip = (f: typeof filter, label: string) => (
    <button key={f} onClick={() => setFilter(f)} style={{ padding: '6px 10px', borderRadius: 999, border: `1px solid ${filter === f ? C.text : C.line}`, background: filter === f ? C.text : C.card, color: filter === f ? 'white' : C.text, fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>
      {label} · {count(f)}
    </button>
  );

  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 14, minWidth: 0 }}>
      <div style={{ color: C.dim, fontSize: 13, fontWeight: 700, marginBottom: 8 }}>📋 ΟΛΟ ΤΟ ΠΛΑΝΟ ΤΗΣ ΒΡΑΔΙΑΣ (Excel) · πάτα πάνω για όλες τις πληροφορίες</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {chip('all', 'Όλα')}{chip('app', '📱 Εφαρμογή')}{chip('street', '🎙️ Δρόμος')}{chip('mention', '📣 Αναφορές')}{chip('wait', '⏳ Εκκρεμούν')}
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        {shown.map((p) => {
          const c = CAT[p.cat]; const st = status(p); const tr = tier(p.amount);
          return (
            <button key={p.store} onClick={() => setOpen(p)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: `1px solid ${st.ok ? C.line : C.amber}`, borderLeft: `5px solid ${c.color}`, background: 'transparent', color: C.text, cursor: 'pointer' }}>
              <span style={{ fontWeight: 900, width: 92, fontSize: 13 }}>{p.at || p.time || '—'}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontWeight: 800 }}>{p.store}</span>
                <span style={{ color: C.dim, fontSize: 13 }}> · {(p.game || (p.cat === 'street' ? p.question : p.prize)).slice(0, 70)}</span>
              </span>
              <span style={{ background: tr.bg, color: tr.fg, borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 900, whiteSpace: 'nowrap' }}>{tr.t}</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: st.ok ? C.dim : '#b45309', whiteSpace: 'nowrap' }}>{st.txt} ›</span>
            </button>
          );
        })}
      </div>

      {open && (() => {
        const p = open; const c = CAT[p.cat]; const b = built(p); const tr = tier(p.amount);
        const row = (k: string, v: any) => (v === '' || v === null || v === undefined || v === 0) ? null : (
          <div style={{ display: 'flex', gap: 10, padding: '8px 0', borderBottom: `1px solid ${C.line}` }}>
            <div style={{ width: 130, color: C.dim, fontSize: 12, fontWeight: 800, flexShrink: 0 }}>{k}</div>
            <div style={{ flex: 1, fontWeight: 600, overflowWrap: 'anywhere' }}>{v}</div>
          </div>
        );
        return (<Portal>
          <div onClick={() => setOpen(null)} style={{ position: 'fixed', inset: 0, background: '#000b', zIndex: 70, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 18, padding: 20, width: 'min(620px, 100%)', marginTop: 20, color: C.text }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ background: c.color, color: 'white', borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 900 }}>{c.icon} {c.label}</span>
                    <span style={{ background: tr.bg, color: tr.fg, borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 900 }}>{tr.t}</span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 900, marginTop: 6 }}>{p.store}</div>
                  {p.game && <div style={{ color: C.dim, fontWeight: 700 }}>{p.game}</div>}
                </div>
                <button onClick={() => setOpen(null)} style={{ background: '#e5e7eb', color: '#374151', border: 'none', borderRadius: 10, padding: '8px 12px', fontWeight: 800, cursor: 'pointer' }}>✕</button>
              </div>

              <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: b ? '#ecfdf5' : p.waiting ? '#fffbeb' : '#f9fafb', border: `1px solid ${b ? C.green : p.waiting ? C.amber : C.line}` }}>
                {b ? (
                  <>
                    <div style={{ fontWeight: 900 }}>✅ Έχει στηθεί στο πρόγραμμα · {hhmm(b.at)} · «{b.name}»</div>
                    <button onClick={() => { setOpen(null); openSlot(b.n); }} style={{ marginTop: 8, padding: '10px 14px', borderRadius: 12, border: 'none', background: C.blue, color: 'white', fontWeight: 800, cursor: 'pointer' }}>🎮 Άνοιξε την πλήρη αναφορά του παιχνιδιού</button>
                  </>
                ) : p.waiting ? (
                  <div style={{ fontWeight: 800, color: '#92400e' }}>⏳ {p.waiting}</div>
                ) : p.cat === 'street' ? (
                  <div style={{ fontWeight: 700 }}>🎙️ Γίνεται στον δρόμο από τους παρουσιαστές, όχι μέσα στην εφαρμογή.</div>
                ) : (
                  <div style={{ fontWeight: 700 }}>📣 Αναφορά στον αέρα μέσα στη βραδιά.</div>
                )}
              </div>

              <div style={{ marginTop: 10 }}>
                {row('ΩΡΑ', p.at ? `${p.at}${p.time && !p.time.startsWith(p.at) ? ` (Excel: ${p.time})` : ''}` : p.time)}
                {row('ΖΩΝΗ', p.zone)}
                {row('ΠΑΡΟΥΣΙΑΣΤΗΣ', p.presenter)}
                {row('ΠΑΙΧΝΙΔΙ (Excel)', p.type)}
                {row('ΕΡΩΤΗΣΗ / ΤΙ ΓΙΝΕΤΑΙ', p.question)}
                {row('ΔΩΡΟ', p.prize)}
                {row('ΝΙΚΗΤΕΣ', p.winners)}
                {row('ΥΠΕΥΘΥΝΟΣ', p.owner)}
                {row('INSTAGRAM', p.link ? <a href={p.link} target="_blank" rel="noreferrer" style={{ color: C.blue }}>{p.link.replace(/^https:\/\/(www\.)?/, '')}</a> : '')}
                {row('ΠΑΚΕΤΟ', tier(p.amount).t)}
                {editor && row('ΣΗΜΕΙΩΣΕΙΣ', p.notes)}
              </div>
            </div>
          </div>
        </Portal>);
      })()}
    </div>
  );
}
