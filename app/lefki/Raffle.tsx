'use client';
// 🎟 Κλήρωση για τα παιχνίδια-φόρμες (Βρες τη λέξη, Μάντεψε τον αριθμό, Τελικός).
// Μία συμμετοχή ανά κινητό (κρατάμε την πρώτη). Λέξη: χωρίς τόνους/κεφαλαία. Αριθμός: ο πιο κοντινός, σε ισοπαλία ο πιο γρήγορος.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminDb } from '../lib/adminDb';

type Entry = { id: number; created_at: string; device_id: string | null; answers: { label: string; value: string }[] | null };
const C = { card: '#141a2a', line: '#24304a', text: '#f3f5fb', dim: '#8d97b0', red: '#e53935', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6' };
const btn = (bg: string, extra?: React.CSSProperties): React.CSSProperties => ({ padding: '12px 16px', borderRadius: 12, border: 'none', background: bg, color: 'white', fontWeight: 800, fontSize: 15, cursor: 'pointer', ...extra });
const input: React.CSSProperties = { width: '100%', padding: '12px 14px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#0e1424', color: C.text, fontSize: 18, boxSizing: 'border-box' };
const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const pick = (e: Entry, re: RegExp) => (e.answers || []).find((a) => re.test(a.label || ''))?.value || '';

export type RaffleGame = { formId: number; openedAt: string; mode: 'word' | 'number' | 'raffle'; game: string; sponsor: string | null; prize: string | null };

export default function Raffle({ g, say }: { g: RaffleGame; say: (m: string, bad?: boolean) => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [target, setTarget] = useState('');
  const [winner, setWinner] = useState<Entry | null>(null);

  const load = useCallback(async () => {
    const { data } = await adminDb.from('song_requests').select('id, created_at, device_id, answers').eq('form_id', g.formId).gte('created_at', g.openedAt).order('created_at', { ascending: true }).limit(1000);
    setEntries((data as Entry[]) || []);
  }, [g.formId, g.openedAt]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  // Μία συμμετοχή ανά κινητό
  const uniq = useMemo(() => {
    const seen = new Set<string>(); const out: Entry[] = [];
    for (const e of entries) { const k = e.device_id || `x${e.id}`; if (seen.has(k)) continue; seen.add(k); out.push(e); }
    return out;
  }, [entries]);

  const valid = useMemo(() => {
    if (g.mode === 'word') { const t = norm(target); return t ? uniq.filter((e) => norm(pick(e, /λέξη/i)) === t) : []; }
    return uniq;
  }, [uniq, target, g.mode]);

  function draw() {
    if (g.mode === 'number') {
      const t = Number(String(target).replace(',', '.'));
      if (!target || isNaN(t)) { say('Γράψε πρώτα τον σωστό αριθμό', true); return; }
      let best: Entry | null = null, bestD = Infinity;
      for (const e of uniq) { const v = Number(String(pick(e, /αριθμ/i)).replace(',', '.')); if (isNaN(v)) continue; const d = Math.abs(v - t); if (d < bestD) { bestD = d; best = e; } }
      if (!best) { say('Δεν βρέθηκε αριθμός στις συμμετοχές', true); return; }
      setWinner(best); return;
    }
    if (g.mode === 'word' && !norm(target)) { say('Γράψε πρώτα τη σωστή λέξη', true); return; }
    if (!valid.length) { say('Δεν υπάρχει σωστή συμμετοχή', true); return; }
    const arr = new Uint32Array(1); crypto.getRandomValues(arr);
    setWinner(valid[arr[0] % valid.length]);
  }

  return (
    <div style={{ background: C.card, border: `2px solid ${C.amber}`, borderRadius: 16, padding: 18, minWidth: 0 }}>
      <div style={{ color: C.dim, fontSize: 13, fontWeight: 700 }}>🎟 ΚΛΗΡΩΣΗ · {g.game}{g.sponsor ? ` · από ${g.sponsor}` : ''}</div>
      <div style={{ fontSize: 26, fontWeight: 900, margin: '4px 0 10px' }}>{uniq.length} συμμετοχές{g.mode === 'word' && norm(target) ? ` · ${valid.length} σωστές` : ''}</div>
      {g.mode !== 'raffle' && (
        <input style={{ ...input, marginBottom: 10 }} placeholder={g.mode === 'word' ? 'Η σωστή λέξη' : 'Ο σωστός αριθμός'} inputMode={g.mode === 'number' ? 'decimal' : 'text'} value={target} onChange={(e) => { setTarget(e.target.value); setWinner(null); }} />
      )}
      <button onClick={draw} style={btn(C.green, { width: '100%', fontSize: 19, padding: '16px' })}>{winner ? '🎲 Ξανά κλήρωση' : g.mode === 'number' ? '🏆 Βρες τον πιο κοντινό' : '🎲 Τράβα νικητή'}</button>
      {winner && (
        <div style={{ marginTop: 12, padding: 16, borderRadius: 14, background: '#0f2a1a', border: `2px solid ${C.green}`, textAlign: 'center' }}>
          <div style={{ color: C.dim, fontSize: 13, fontWeight: 800 }}>🏆 ΝΙΚΗΤΗΣ{g.prize ? ` · ${g.prize}` : ''}</div>
          <div style={{ fontSize: 28, fontWeight: 900 }}>{pick(winner, /όνομα/i) || '—'}</div>
          <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1 }}>📞 {pick(winner, /τηλ/i) || '—'}</div>
          {g.mode !== 'raffle' && <div style={{ color: C.dim, marginTop: 4 }}>Απάντηση: {pick(winner, g.mode === 'word' ? /λέξη/i : /αριθμ/i)}</div>}
          <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>Στον αέρα πες μόνο το όνομα. Το τηλέφωνο είναι για να τον πάρουμε.</div>
        </div>
      )}
    </div>
  );
}
