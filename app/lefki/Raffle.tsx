'use client';
// 🎟 Κλήρωση για τα παιχνίδια-φόρμες (Βρες τη λέξη, Μάντεψε τον αριθμό, Τελικός).
// Μία συμμετοχή ανά κινητό (κρατάμε την πρώτη). Λέξη: χωρίς τόνους/κεφαλαία. Αριθμός: ο πιο κοντινός, σε ισοπαλία ο πιο γρήγορος.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminDb } from '../lib/adminDb';

type Entry = { id: number; created_at: string; device_id: string | null; answers: { label: string; value: string }[] | null };
const C = { card: '#ffffff', line: '#e5e7eb', text: '#111827', dim: '#6b7280', red: '#dc2626', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6' };
const btn = (bg: string, extra?: React.CSSProperties): React.CSSProperties => ({ padding: '12px 16px', borderRadius: 12, border: 'none', background: bg, color: (({'#f3f4f6':'#374151','#e5e7eb':'#374151','#fef3c7':'#92400e','#fee2e2':'#b91c1c','#dcfce7':'#166534'} as Record<string,string>)[bg] || 'white'), fontWeight: 800, fontSize: 15, cursor: 'pointer', ...extra });
const input: React.CSSProperties = { width: '100%', padding: '12px 14px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#f9fafb', color: C.text, fontSize: 18, boxSizing: 'border-box' };
const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ς/g, 'σ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Σωστή απάντηση: στο κουίζ ίδια με την επιλογή· στη λέξη αρκεί να ΠΕΡΙΕΧΕΙ τη λέξη-κλειδί
// (π.χ. σωστή «μασκα» → περνάνε «μάσκα», «η μάσκα θαλάσσης», «ΜΑΣΚΑ»)
const isRight = (ans: string, t: string, mode: string) => { const a = norm(ans); return !!t && (mode === 'word' ? a.includes(t) : a === t); };
const pick = (e: Entry, re: RegExp) => (e.answers || []).find((a) => re.test(a.label || ''))?.value || '';

export type RaffleGame = { formId: number; openedAt: string; mode: 'word' | 'quiz' | 'number' | 'raffle'; game: string; sponsor: string | null; prize: string | null; options?: string[]; sponsorId?: number | null; sponsorHasLink?: boolean; answer?: string | null; winnerText?: string | null };

export default function Raffle({ g, say, ask }: { g: RaffleGame; say: (m: string, bad?: boolean) => void; ask: (m: string) => Promise<boolean> }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  // Η σωστή απάντηση μπαίνει από πριν, αν τη γράψαμε όταν φτιάξαμε το παιχνίδι
  const [target, setTarget] = useState(g.mode === 'word' || g.mode === 'number' ? String(g.answer || '') : '');
  const [winner, setWinner] = useState<Entry | null>(null);
  // Πού είναι η απάντηση: «Η μυστική λέξη» ή «Η απάντησή σου»
  const ansRe = g.mode === 'quiz' ? /απάντ/i : /λέξη/i;

  // Όλες οι συμμετοχές, σε σελίδες των 1.000 (ο server δίνει μέχρι 1.000 τη φορά): χωράνε άνετα 3.000+ (έως 20.000)
  const load = useCallback(async () => {
    const all: Entry[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await adminDb.from('song_requests').select('id, created_at, device_id, answers').eq('form_id', g.formId).gte('created_at', g.openedAt).order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, from + 999);
      if (error || !data) break;
      all.push(...(data as Entry[]));
      if (data.length < 1000) break;
    }
    setEntries(all);
  }, [g.formId, g.openedAt]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  // 📥 Όλη η λίστα σε αρχείο (ανοίγει στο Excel): ώρα, όνομα, τηλέφωνο, απάντηση, σωστή ή όχι
  function downloadCsv() {
    const t = norm(target);
    const rows = [['Ώρα', 'Όνομα', 'Τηλέφωνο', 'Απάντηση', 'Σωστή']];
    for (const e of uniq) {
      const ans = pick(e, g.mode === 'number' ? /αριθμ/i : ansRe);
      rows.push([new Date(e.created_at).toLocaleTimeString('el-GR', { hour12: false }), pick(e, /όνομα/i), pick(e, /τηλ/i), ans, t && (g.mode === 'word' || g.mode === 'quiz') ? (isRight(ans, t, g.mode) ? 'ΝΑΙ' : 'όχι') : '']);
    }
    const csv = '\ufeff' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `klirosi-${g.game.replace(/\s+/g, '-')}.csv`;
    a.click();
  }

  // Μία συμμετοχή ανά κινητό
  const uniq = useMemo(() => {
    const seen = new Set<string>(); const out: Entry[] = [];
    for (const e of entries) { const k = e.device_id || `x${e.id}`; if (seen.has(k)) continue; seen.add(k); out.push(e); }
    return out;
  }, [entries]);

  const valid = useMemo(() => {
    if (g.mode === 'word' || g.mode === 'quiz') { const t = norm(target); return t ? uniq.filter((e) => isRight(pick(e, ansRe), t, g.mode)) : []; }
    return uniq;
  }, [uniq, target, g.mode]);

  // 📢 Ο νικητής σε όλους, μέσα στην εφαρμογή: μικρό όνομα + 2 τελευταία ψηφία τηλεφώνου (για screenshot)
  async function announceWinner(w: Entry) {
    const first = (pick(w, /όνομα/i) || '').trim().split(/\s+/)[0] || 'Νικητής';
    const digits = (pick(w, /τηλ/i) || '').replace(/\D/g, '');
    const tail = digits.length >= 2 ? ` ···${digits.slice(-2)}` : '';
    const custom = String(g.winnerText || '').trim();
    const text = custom
      ? custom.replace(/\{όνομα\}/g, `${first}${tail}`).replace(/\{δώρο\}/g, g.prize || '').replace(/\{χορηγός\}/g, g.sponsor || '').replace(/\{παιχνίδι\}/g, g.game)
      : `🏆 Νικητής ${g.game}: ${first}${tail}${g.prize ? ` · κερδίζει ${g.prize}` : ''}${g.sponsor ? ` από ${g.sponsor}` : ''}! Κάνε screenshot και δείξ’ το στο μαγαζί.`;
    if (!(await ask(`Δείχνω σε ΟΛΟΥΣ στην εφαρμογή:\n\n${text}`))) return;
    // Πατώντας το φουσκαλάκι → σελίδα του χορηγού (μετράει και το κλικ)
    const link = g.sponsorId && g.sponsorHasLink ? `${window.location.origin}/go/${g.sponsorId}` : null;
    const { error } = await adminDb.from('settings').update({ announcement: text, announcement_active: true, announcement_url: link, announcement_url_active: !!link }).eq('id', 1);
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    say('📢 Ο νικητής φαίνεται στην εφαρμογή');
  }

  function draw() {
    if (g.mode === 'number') {
      const t = Number(String(target).replace(',', '.'));
      if (!target || isNaN(t)) { say('Γράψε πρώτα τον σωστό αριθμό', true); return; }
      let best: Entry | null = null, bestD = Infinity;
      for (const e of uniq) { const v = Number(String(pick(e, /αριθμ/i)).replace(',', '.')); if (isNaN(v)) continue; const d = Math.abs(v - t); if (d < bestD) { bestD = d; best = e; } }
      if (!best) { say('Δεν βρέθηκε αριθμός στις συμμετοχές', true); return; }
      setWinner(best); return;
    }
    if ((g.mode === 'word' || g.mode === 'quiz') && !norm(target)) { say(g.mode === 'quiz' ? 'Διάλεξε πρώτα τη σωστή απάντηση' : 'Γράψε πρώτα τη σωστή λέξη', true); return; }
    if (!valid.length) { say('Δεν υπάρχει σωστή συμμετοχή', true); return; }
    const arr = new Uint32Array(1); crypto.getRandomValues(arr);
    setWinner(valid[arr[0] % valid.length]);
  }

  return (
    <div style={{ background: C.card, border: `2px solid ${C.amber}`, borderRadius: 16, padding: 18, minWidth: 0 }}>
      <div style={{ color: C.dim, fontSize: 13, fontWeight: 700 }}>🎟 ΚΛΗΡΩΣΗ · {g.game}{g.sponsor ? ` · από ${g.sponsor}` : ''}</div>
      <div style={{ fontSize: 26, fontWeight: 900, margin: '4px 0 10px' }}>{uniq.length} συμμετοχές{(g.mode === 'word' || g.mode === 'quiz') && norm(target) ? ` · ${valid.length} σωστές` : ''}</div>
      {g.mode === 'quiz' && (g.options || []).length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ color: C.dim, fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Πάτα τη ΣΩΣΤΗ απάντηση:</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(g.options || []).map((o) => {
              const n = uniq.filter((e) => norm(pick(e, ansRe)) === norm(o)).length;
              const on = norm(target) === norm(o);
              return <button key={o} onClick={() => { setTarget(o); setWinner(null); }} style={btn(on ? C.green : '#f3f4f6', { fontSize: 14, padding: '10px 12px', border: on ? `2px solid ${C.green}` : '2px solid transparent' })}>{on ? '✅ ' : ''}{o} · {n}</button>;
            })}
          </div>
        </div>
      )}
      {(g.mode === 'word' || g.mode === 'number') && (
        <input style={{ ...input, marginBottom: 10 }} placeholder={g.mode === 'word' ? 'Η σωστή λέξη (αρκεί η λέξη-κλειδί, π.χ. μασκα)' : 'Ο σωστός αριθμός'} inputMode={g.mode === 'number' ? 'decimal' : 'text'} value={target} onChange={(e) => { setTarget(e.target.value); setWinner(null); }} />
      )}
      <button onClick={downloadCsv} style={btn('#f3f4f6', { width: '100%', fontSize: 14, marginBottom: 8 })}>📥 Κατέβασε τη λίστα (Excel)</button>
      <button onClick={draw} style={btn(C.green, { width: '100%', fontSize: 19, padding: '16px' })}>{winner ? '🎲 Ξανά κλήρωση' : g.mode === 'number' ? '🏆 Βρες τον πιο κοντινό' : '🎲 Τράβα νικητή'}</button>
      {winner && (
        <div style={{ marginTop: 12, padding: 16, borderRadius: 14, background: '#ecfdf5', border: `2px solid ${C.green}`, textAlign: 'center' }}>
          <div style={{ color: C.dim, fontSize: 13, fontWeight: 800 }}>🏆 ΝΙΚΗΤΗΣ{g.prize ? ` · ${g.prize}` : ''}</div>
          <div style={{ fontSize: 28, fontWeight: 900 }}>{pick(winner, /όνομα/i) || '—'}</div>
          <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1 }}>📞 {pick(winner, /τηλ/i) || '—'}</div>
          {g.mode !== 'raffle' && <div style={{ color: C.dim, marginTop: 4 }}>Απάντηση: {pick(winner, g.mode === 'number' ? /αριθμ/i : ansRe)}</div>}
          <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>Στον αέρα πες μόνο το όνομα. Το τηλέφωνο είναι για να τον πάρουμε.</div>
          <button onClick={() => announceWinner(winner)} style={btn(C.blue, { width: '100%', marginTop: 12, fontSize: 16 })}>📢 Δείξε τον νικητή στην εφαρμογή</button>
        </div>
      )}
    </div>
  );
}
