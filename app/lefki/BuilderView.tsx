'use client';
// 🧩 Φτιάξε παιχνίδι: χορηγός + παιχνίδι + πού θα φαίνεται → όλες οι γραμμές του προγράμματος μαζί.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

type Sp = { id: number; name: string; prize: string | null; link_url: string | null; chat_text?: string | null; air_line?: string | null; logo_url?: string | null };
type Cue = { id: number; at: string; kind: string; label: string | null; payload: any; raw_payload?: any; status: string; slot: number | null; sponsor_id: number | null; sponsor_name?: string | null };
type Mode = 'quiz' | 'word' | 'number' | 'raffle' | 'poll' | 'moment' | 'hunt';

const C = { bg: '#f8fafc', card: '#ffffff', line: '#e5e7eb', text: '#111827', dim: '#6b7280', red: '#dc2626', green: '#16a34a', amber: '#f59e0b', blue: '#3b82f6', purple: '#a855f7' };
const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 16, boxSizing: 'border-box', minWidth: 0 };
const input: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#f9fafb', color: C.text, fontSize: 15, boxSizing: 'border-box' };
const lab: React.CSSProperties = { color: C.dim, fontSize: 12, fontWeight: 800, margin: '10px 0 4px', display: 'block' };
const h2: React.CSSProperties = { fontSize: 17, fontWeight: 900, margin: '0 0 6px' };
const btn = (bg: string, fg = 'white', extra?: React.CSSProperties): React.CSSProperties => ({ padding: '10px 14px', borderRadius: 12, border: 'none', background: bg, color: fg, fontWeight: 800, fontSize: 14, cursor: 'pointer', ...extra });
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Athens' });

const MODES: { m: Mode; icon: string; label: string; how: string; name: string; color: string }[] = [
  { m: 'quiz', icon: '❓', label: 'Κουίζ', how: 'διαλέγουν απάντηση → κλήρωση στους σωστούς', name: 'Κουίζ', color: C.purple },
  { m: 'word', icon: '🔤', label: 'Βρες τη λέξη', how: 'ακούνε λέξη στον αέρα, τη γράφουν → κλήρωση', name: 'Βρες τη λέξη', color: C.purple },
  { m: 'number', icon: '🔢', label: 'Μάντεψε τον αριθμό', how: 'γράφουν αριθμό → κερδίζει ο πιο κοντινός', name: 'Μάντεψε τον αριθμό', color: C.purple },
  { m: 'raffle', icon: '🎟', label: 'Κλήρωση', how: 'δηλώνουν όνομα & τηλέφωνο → κλήρωση', name: 'Κλήρωση', color: C.purple },
  { m: 'poll', icon: '🗳', label: 'Ψηφοφορία', how: 'ψηφίζουν (π.χ. ποιο τραγούδι θα παίξει)', name: 'Διάλεξε το τραγούδι', color: C.blue },
  { m: 'moment', icon: '🎁', label: 'Πέφτει δώρο', how: 'οι πρώτοι Χ που πατάνε κερδίζουν', name: 'Πέφτει δώρο', color: C.amber },
  { m: 'hunt', icon: '🔍', label: 'Κυνήγι θησαυρού', how: 'στοιχεία στον αέρα → ψάχνουν το Golden Sticker στα μαγαζιά', name: 'Κυνήγι θησαυρού: Golden Sticker', color: '#ca8a04' },
];

export default function BuilderView({ embedded = false }: { embedded?: boolean }) {
  const [role, setRole] = useState<string>('');
  const [cues, setCues] = useState<Cue[]>([]);
  const [sponsors, setSponsors] = useState<Sp[]>([]);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [delAsk, setDelAsk] = useState<number | null>(null);

  // φόρμα
  const [spId, setSpId] = useState<string>('new');
  const EMPTY = { name: '', prize: '', link_url: '', chat_text: '', air_line: '' };
  const [sp, setSp] = useState(EMPTY);
  const [spDelAsk, setSpDelAsk] = useState(false);
  const [mode, setMode] = useState<Mode>('quiz');
  const [name, setName] = useState('Κουίζ');
  const [time, setTime] = useState('19:00');
  const [minutes, setMinutes] = useState(10);
  const [question, setQuestion] = useState('');
  const [opts, setOpts] = useState(['', '', '', '']);
  const [answer, setAnswer] = useState('');
  const [winners, setWinners] = useState(10);
  const [clues, setClues] = useState(['', '', '']);
  const [every, setEvery] = useState(10);
  const [place, setPlace] = useState('');
  const [claimHow, setClaimHow] = useState('Όποιος το βρει, πάρει τηλέφωνο στο studio του REDIE 969!');
  const [pushEach, setPushEach] = useState(false);
  const [stickerLook, setStickerLook] = useState('χρυσό στρογγυλό αυτοκόλλητο με το logo του REDIE 969');
  const [huntCard, setHuntCard] = useState(true);
  // 🧪 Δοκιμή παιχνιδιού
  const [testAsk, setTestAsk] = useState<number | null>(null);
  const [askName, setAskName] = useState('');
  const [testing, setTesting] = useState<{ slot: number; name: string; until: number } | null>(null);
  const [testRes, setTestRes] = useState<{ name: string; ok: boolean; steps: { label: string; ok: boolean; result: string }[] } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { if (!testing) return; const t = setInterval(() => setTick((x) => x + 1), 500); return () => clearInterval(t); }, [testing]);
  async function runTest(slot: number, gname: string) {
    if (testing) return;
    if (testAsk !== slot) { setTestAsk(slot); setAskName(gname); setDelAsk(null); return; }
    setTestAsk(null); setTestRes(null);
    const seconds = 30;
    setTesting({ slot, name: gname, until: Date.now() + seconds * 1000 + 4000 });
    try {
      const r = await fetch('/api/lefki/builder', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test', slot, seconds }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setTestRes({ name: gname, ok: false, steps: [{ label: 'Δοκιμή', ok: false, result: j.error || 'Δεν έγινε' }] });
      else setTestRes({ name: gname, ok: j.ok, steps: j.steps || [] });
    } catch { setTestRes({ name: gname, ok: false, steps: [{ label: 'Δοκιμή', ok: false, result: 'Χάθηκε η σύνδεση: πάτα «Σταμάτα τα όλα» για σιγουριά' }] }); }
    finally { setTesting(null); load(); }
  }
  const [ch, setCh] = useState({ pre: true, push: true, air: true, chat: true, bubble: true });
  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [bubbleText, setBubbleText] = useState('');
  const [winnerText, setWinnerText] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/lefki/cues', { cache: 'no-store', credentials: 'same-origin' });
      const j = await r.json();
      if (!r.ok) { setMsg({ t: j.error || 'Δεν φορτώθηκε', bad: true }); return; }
      setRole(j.role); setCues(j.cues || []); setSponsors(j.sponsors || []);
    } catch { setMsg({ t: 'Δεν φορτώθηκε', bad: true }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const chosen = spId !== 'new' ? sponsors.find((x) => String(x.id) === spId) || null : null;
  function chooseSponsor(id: string) {
    setSpId(id); setSpDelAsk(false);
    const x = sponsors.find((y) => String(y.id) === id);
    setSp(x ? { name: x.name || '', prize: x.prize || '', link_url: x.link_url || '', chat_text: x.chat_text || '', air_line: x.air_line || '' } : EMPTY);
  }
  const spDirty = !!chosen && (sp.name !== (chosen.name || '') || sp.prize !== (chosen.prize || '') || sp.link_url !== (chosen.link_url || '') || sp.chat_text !== (chosen.chat_text || '') || sp.air_line !== (chosen.air_line || ''));
  async function saveSponsor(quiet = false): Promise<number | null> {
    if (!sp.name.trim()) { setMsg({ t: 'Γράψε το όνομα του χορηγού', bad: true }); return null; }
    const body = { action: 'sponsor_save', sponsor: { ...(chosen ? { id: chosen.id, logo_url: chosen.logo_url || null } : {}), ...sp } };
    const r = await fetch('/api/lefki/cues', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg({ t: j.error || 'Δεν αποθηκεύτηκε ο χορηγός', bad: true }); return null; }
    const rr = await fetch('/api/lefki/cues', { cache: 'no-store', credentials: 'same-origin' });
    const jj = await rr.json(); setCues(jj.cues || []); setSponsors(jj.sponsors || []);
    const found = (jj.sponsors || []).find((x: Sp) => chosen ? x.id === chosen.id : x.name === sp.name.trim());
    if (found) setSpId(String(found.id));
    if (!quiet) setMsg({ t: chosen ? `💾 Αποθηκεύτηκαν οι αλλαγές του «${sp.name.trim()}». Ισχύουν και για τα παιχνίδια του που έχουν ήδη φτιαχτεί.` : `💾 Νέος χορηγός «${sp.name.trim()}»` });
    return found?.id ?? null;
  }
  async function deleteSponsor() {
    if (!chosen) return;
    if (!spDelAsk) { setSpDelAsk(true); return; }
    setSpDelAsk(false);
    const r = await fetch('/api/lefki/cues', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sponsor_delete', id: chosen.id }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? { t: `🗑 Σβήστηκε ο χορηγός «${chosen.name}». Τα παιχνίδια του έμειναν χωρίς χορηγό.` } : { t: j.error || 'Δεν έγινε', bad: true });
    setSpId('new'); setSp(EMPTY); load();
  }
  const spName = sp.name.trim() || '[χορηγός]';
  const spPrize = sp.prize.trim() || '[δώρο]';
  const spLink = !!sp.link_url.trim();
  const M = MODES.find((x) => x.m === mode)!;
  const fill = (s: string) => s.replace(/\[χορηγός\]/g, spName).replace(/\[δώρο\]/g, spPrize);

  function pickMode(m: Mode) {
    const old = MODES.find((x) => x.m === mode)!;
    setMode(m);
    if (!name.trim() || name === old.name) setName(MODES.find((x) => x.m === m)!.name);
    if (m === 'poll' || m === 'moment') setMinutes(m === 'moment' ? 3 : 5);
    if (m === 'hunt') setCh((c) => ({ ...c, chat: false }));
    setAnswer('');
  }

  // Παιχνίδια της βραδιάς
  const games = useMemo(() => {
    const out: { slot: number; at: string; cue: Cue; rows: Cue[] }[] = [];
    const bySlot = new Map<number, Cue[]>();
    for (const c of cues) if (c.slot) bySlot.set(c.slot, [...(bySlot.get(c.slot) || []), c]);
    for (const [slot, rows] of bySlot) {
      const g = rows.find((c) => ['form_open', 'poll_start', 'moment_start'].includes(c.kind) || (c.kind === 'note' && c.payload?.hunt_start));
      if (g) out.push({ slot, at: g.at, cue: g, rows });
    }
    return out.sort((a, b) => +new Date(a.at) - +new Date(b.at));
  }, [cues]);
  const pushCount = cues.filter((c) => c.kind === 'push').length;

  // Τι θα δημιουργηθεί (προεπισκόπηση)
  const startMs = (() => { const [h, m] = time.split(':').map(Number); return isNaN(h) ? NaN : new Date(`2026-12-18T${String(h).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}:00+02:00`).getTime(); })();
  const at = (min: number) => isNaN(startMs) ? '--:--' : hhmm(new Date(startMs + min * 60000).toISOString());
  const clash = games.find((g) => {
    if (isNaN(startMs) || mode === 'hunt' || g.cue.payload?.hunt_start) return false;
    const cs = new Date(g.at).getTime(); const ce = cs + (Number(g.cue.raw_payload?.minutes ?? g.cue.payload?.minutes) || 10) * 60000;
    return cs < startMs + (minutes + 2) * 60000 && ce > startMs - 2 * 60000;
  });
  const preview: { t: string; icon: string; what: string }[] = [];
  const cl = clues.map((c) => c.trim()).filter(Boolean);
  if (mode === 'hunt') {
    if (ch.pre) preview.push({ t: at(-5), icon: '🎙️', what: `Ηχεία: «Σε 5 λεπτά ξεκινάει το ${name}!»` });
    preview.push({ t: at(0), icon: '🔍', what: `Ηχεία: «Ξεκινάει! Σε ένα μαγαζί κρύβεται το Golden Sticker… ${claimHow}»` });
    if (ch.push) preview.push({ t: at(0), icon: '🔔', what: `Push σε όλα τα κινητά: «🔍 ${name}!»` });
    if (ch.bubble) preview.push({ t: at(0), icon: '📢', what: `Φουσκαλάκι: «το Golden Sticker κρύβεται σε μαγαζί…»${huntCard ? ' + 🃏 χρυσή κάρτα «Βρες το Golden Sticker!»' : ''}` });
    cl.forEach((c, i) => preview.push({ t: at(every * (i + 1)), icon: '🧩', what: `Στοιχείο ${i + 1} στον αέρα${ch.bubble ? ' + φουσκαλάκι' : ''}${ch.push && pushEach ? ' + push' : ''}: «${c}»` }));
    preview.push({ t: at(every * (cl.length + 1)), icon: '🏁', what: `Αν δεν βρέθηκε: ο χειριστής λέει ότι ήταν στο «${place || '…'}» (το βλέπει μόνο αυτός)` });
    if (ch.bubble) preview.push({ t: at(every * (cl.length + 1) + 10), icon: '📢', what: 'Φουσκαλάκι: πίσω η γενική ανακοίνωση' });
    preview.push({ t: '—', icon: '🏆', what: 'Μόλις βρεθεί, ο χειριστής πατάει «🏁 Βρέθηκε!» στην αναφορά του παιχνιδιού και τα υπόλοιπα στοιχεία σταματάνε.' });
  } else {
    if (ch.pre) preview.push({ t: at(-5), icon: '🎙️', what: `Ηχεία: «Σε 5 λεπτά ${name} από ${spName}!»` });
    if (ch.push) preview.push({ t: at(0), icon: '🔔', what: `Push σε όλα τα κινητά: «${fill(pushTitle || '🎮 Νέο παιχνίδι από [χορηγός]!')}»` });
    preview.push({ t: at(0), icon: M.icon, what: mode === 'moment' ? `Πέφτει το δώρο στην οθόνη: «Δώρο από ${spName}», ${winners} νικητές` : mode === 'poll' ? `Η ψηφοφορία στην εφαρμογή με «Sponsored by ${spName}»${spLink ? ' + κουμπί προς το μαγαζί' : ''}` : `Το παιχνίδι στην εφαρμογή: «${name} · από ${spName}», «Κερδίζεις ${spPrize}»` });
    if (ch.air) preview.push({ t: at(0), icon: '🎙️', what: `Ηχεία: ο παρουσιαστής λέει «${name} από ${spName}…»${mode === 'word' && answer ? ` και τη λέξη «${answer}»` : ''}` });
    if (ch.chat) preview.push({ t: at(0), icon: '💬', what: `Chat: μήνυμα χορηγού πάνω-πάνω${spLink ? ' με κουμπί προς το μαγαζί' : ''}` });
    if (ch.bubble) preview.push({ t: at(0), icon: '📢', what: `Φουσκαλάκι: «${fill(bubbleText || `🎮 Τώρα: ${name} από [χορηγός]! Πάτα εδώ να δεις το μαγαζί.`)}»${spLink ? ' → πάει στο μαγαζί' : ''}` });
    if (['quiz', 'word', 'number', 'raffle'].includes(mode)) preview.push({ t: at(minutes), icon: '🔒', what: 'Κλείνει το παιχνίδι στην εφαρμογή' });
    preview.push({ t: at(minutes + 1), icon: '🏆', what: mode === 'moment' ? 'Ηχεία: «οι νικητές δείχνουν τον κωδικό στο μαγαζί»' : mode === 'poll' ? 'Ηχεία: ποιο κέρδισε + «Ευχαριστούμε τον χορηγό»' : `Κλήρωση νικητή${['quiz', 'word', 'number'].includes(mode) && answer ? ` (σωστό: ${answer})` : ''} + «Ευχαριστούμε τον χορηγό»` });
    if (ch.bubble) preview.push({ t: at(minutes + 3), icon: '📢', what: 'Φουσκαλάκι: πίσω η γενική ανακοίνωση της βραδιάς' });
    if (ch.chat) preview.push({ t: at(minutes + 3), icon: '💬', what: 'Chat: τέλος μηνύματος χορηγού' });
  }

  async function create() {
    setMsg(null);
    const options = opts.map((o) => o.trim()).filter(Boolean);
    const game: any = { mode, name: name.trim(), time, minutes, question: question.trim(), options, answer: answer.trim(), winners, ch, pushTitle: pushTitle.trim(), pushBody: pushBody.trim(), bubbleText: bubbleText.trim(), winnerText: winnerText.trim(), clues: clues.map((c) => c.trim()).filter(Boolean), every, place: place.trim(), claimHow: claimHow.trim(), stickerLook: stickerLook.trim() };
    if (mode === 'hunt') game.ch = { ...ch, pushEach, card: huntCard };
    setBusy(true);
    try {
      if (spId === 'new') game.sponsor = sp;
      else {
        if (spDirty) { const id = await saveSponsor(true); if (!id) return; }
        game.sponsor_id = Number(spId);
      }
      const r = await fetch('/api/lefki/builder', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', game }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ t: j.error || 'Δεν έγινε', bad: true }); return; }
      setMsg({ t: `✅ Έτοιμο: «${name}» στις ${time} από ${spName} (${j.cues} γραμμές στο πρόγραμμα).` });
      if (spId === 'new' && j.sponsor_id) setSpId(String(j.sponsor_id));
      setQuestion(''); setOpts(['', '', '', '']); setAnswer(''); setPushTitle(''); setPushBody(''); setBubbleText(''); setWinnerText('');
      await load();
    } finally { setBusy(false); }
  }
  async function remove(slot: number, label: string) {
    if (delAsk !== slot) { setDelAsk(slot); setAskName(label); setTestAsk(null); return; }
    setDelAsk(null);
    const r = await fetch('/api/lefki/builder', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', slot }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? { t: '🗑 Σβήστηκε' } : { t: j.error || 'Δεν έγινε', bad: true });
    load();
  }

  if (role && role !== 'owner' && role !== 'admin') return <div style={{ padding: 30, fontFamily: 'system-ui' }}>Μόνο ο Σκεύος φτιάχνει παιχνίδια. <a href="/lefki">Πίσω</a></div>;

  const check = (k: keyof typeof ch, title: string, sub: string) => (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 10, border: `1px solid ${ch[k] ? C.green : C.line}`, background: ch[k] ? '#ecfdf5' : 'white', cursor: 'pointer' }}>
      <input type="checkbox" checked={ch[k]} onChange={(e) => setCh({ ...ch, [k]: e.target.checked })} style={{ marginTop: 3, width: 18, height: 18 }} />
      <span><b>{title}</b><br /><span style={{ color: C.dim, fontSize: 13 }}>{sub}</span></span>
    </label>
  );

  return (
    <main style={{ minHeight: embedded ? undefined : '100vh', background: C.bg, color: C.text, fontFamily: 'var(--font-inter), system-ui, sans-serif' }}>
      {!embedded && <div style={{ position: 'sticky', top: 0, zIndex: 10, background: 'rgba(248,250,252,0.94)', backdropFilter: 'blur(8px)', borderBottom: `1px solid ${C.line}`, padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontWeight: 900, fontSize: 20 }}>🧩 Φτιάξε παιχνίδι <span style={{ color: C.red }}>· Λευκή Νύχτα</span></div>
        <div style={{ flex: 1 }} />
        <a href="/lefki" style={{ ...btn('#f3f4f6', '#374151'), textDecoration: 'none' }}>← Σελίδα χειριστή</a>
      </div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 14, padding: 14, alignItems: 'start' }}>
        {/* ── Φόρμα ── */}
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={card}>
            <h2 style={h2}>1. 🤝 Χορηγός</h2>
            <select value={spId} onChange={(e) => chooseSponsor(e.target.value)} style={input}>
              <option value="new">➕ Νέος χορηγός</option>
              {sponsors.map((x) => <option key={x.id} value={x.id}>{x.name}{x.prize ? ` · ${x.prize}` : ''}</option>)}
            </select>
            <span style={lab}>ΟΝΟΜΑ ΜΑΓΑΖΙΟΥ</span>
            <input style={input} value={sp.name} onChange={(e) => setSp({ ...sp, name: e.target.value })} placeholder="π.χ. Κάβα Αιγαίον" />
            <span style={lab}>ΔΩΡΟ</span>
            <input style={input} value={sp.prize} onChange={(e) => setSp({ ...sp, prize: e.target.value })} placeholder="π.χ. 2 κοκτέιλ" />
            <span style={lab}>LINK (Facebook / Instagram / site)</span>
            <input style={input} value={sp.link_url} onChange={(e) => setSp({ ...sp, link_url: e.target.value })} placeholder="https://instagram.com/..." />
            <span style={lab}>ΜΗΝΥΜΑ ΣΤΟ CHAT (προαιρετικό)</span>
            <input style={input} value={sp.chat_text} onChange={(e) => setSp({ ...sp, chat_text: e.target.value })} placeholder="π.χ. 🍸 Κάβα Αιγαίον: 2+1 σε όλα τα κοκτέιλ απόψε!" />
            <span style={lab}>ΦΡΑΣΗ ΓΙΑ ΤΟΝ ΑΕΡΑ (προαιρετικό)</span>
            <input style={input} value={sp.air_line} onChange={(e) => setSp({ ...sp, air_line: e.target.value })} placeholder="π.χ. Κάβα Αιγαίον, στο λιμάνι, ανοιχτά ως αργά!" />
            <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>Σβήνεις ένα πεδίο για να φύγει η πληροφορία. Οι αλλαγές ισχύουν και στα παιχνίδια του που υπάρχουν ήδη.</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button onClick={() => saveSponsor()} disabled={!!chosen && !spDirty} style={btn(chosen && !spDirty ? '#f3f4f6' : C.blue, chosen && !spDirty ? '#9ca3af' : 'white')}>{chosen ? (spDirty ? '💾 Αποθήκευση αλλαγών' : '✓ Αποθηκευμένος') : '💾 Αποθήκευση χορηγού'}</button>
              {chosen && <button onClick={deleteSponsor} style={btn(spDelAsk ? C.red : '#fee2e2', spDelAsk ? 'white' : '#b91c1c')}>{spDelAsk ? 'Σίγουρα; 🗑 Σβήσιμο' : '🗑 Σβήσιμο χορηγού'}</button>}
              {chosen && <a href={`/lefki/report/${chosen.id}`} style={{ ...btn('#f3f4f6', '#374151'), textDecoration: 'none' }}>📄 Αναφορά</a>}
            </div>
          </div>

          <div style={card}>
            <h2 style={h2}>2. 🎮 Παιχνίδι</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
              {MODES.map((x) => (
                <button key={x.m} onClick={() => pickMode(x.m)} style={{ padding: '10px 8px', borderRadius: 12, cursor: 'pointer', textAlign: 'left', border: `2px solid ${mode === x.m ? x.color : C.line}`, background: mode === x.m ? '#faf5ff' : 'white', color: C.text }}>
                  <div style={{ fontSize: 20 }}>{x.icon}</div>
                  <div style={{ fontWeight: 900, fontSize: 14 }}>{x.label}</div>
                  <div style={{ color: C.dim, fontSize: 11 }}>{x.how}</div>
                </button>
              ))}
            </div>
            <span style={lab}>ΟΝΟΜΑ ΠΑΙΧΝΙΔΙΟΥ (έτσι φαίνεται στην εφαρμογή)</span>
            <input style={input} value={name} onChange={(e) => setName(e.target.value)} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <span style={lab}>ΩΡΑ (Παρασκευή 18/12)</span>
                <input type="time" style={input} value={time} onChange={(e) => setTime(e.target.value)} />
              </div>
              {mode !== 'hunt' && <div>
                <span style={lab}>ΔΙΑΡΚΕΙΑ</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[2, 3, 5, 10, 15, 20, 25].map((m) => <button key={m} onClick={() => setMinutes(m)} style={btn(minutes === m ? C.blue : '#f3f4f6', minutes === m ? 'white' : '#374151', { padding: '8px 10px' })}>{m}′</button>)}
                  <input aria-label="Λεπτά" type="number" min={2} max={30} value={minutes} onChange={(e) => setMinutes(Math.max(2, Math.min(30, Number(e.target.value) || 2)))} style={{ ...input, width: 64, padding: '8px 6px' }} />
                </div>
              </div>}
            </div>
            {clash && <div style={{ marginTop: 8, color: '#92400e', background: '#fffbeb', borderRadius: 10, padding: 8, fontSize: 13, fontWeight: 700 }}>⚠️ Πέφτει πάνω στο «{clash.cue.payload?.game}» στις {hhmm(clash.at)}. Διάλεξε άλλη ώρα.</div>}

            {(mode === 'quiz' || mode === 'poll' || mode === 'number') && (
              <>
                <span style={lab}>{mode === 'number' ? 'ΕΡΩΤΗΣΗ ΜΕ ΑΡΙΘΜΟ' : 'ΕΡΩΤΗΣΗ'}</span>
                <input style={input} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={mode === 'number' ? 'π.χ. Πόσα μπουκάλια έχει η βιτρίνα μας;' : mode === 'poll' ? 'π.χ. Ποιο τραγούδι θα παίξει μετά σε όλη την Κάλυμνο;' : 'π.χ. Πόσα χρόνια λειτουργεί το μαγαζί μας;'} />
              </>
            )}
            {(mode === 'quiz' || mode === 'poll') && (
              <>
                <span style={lab}>{mode === 'quiz' ? 'ΑΠΑΝΤΗΣΕΙΣ (πάτα ● στη σωστή)' : 'ΕΠΙΛΟΓΕΣ'}</span>
                <div style={{ display: 'grid', gap: 6 }}>
                  {opts.map((o, i) => (
                    <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {mode === 'quiz' && <input type="radio" name="correct" checked={!!o.trim() && answer === o.trim()} onChange={() => setAnswer(o.trim())} style={{ width: 18, height: 18 }} />}
                      <input style={input} value={o} onChange={(e) => { const n = [...opts]; n[i] = e.target.value; setOpts(n); if (answer && answer === o.trim()) setAnswer(e.target.value.trim()); }} placeholder={`${mode === 'quiz' ? 'Απάντηση' : 'Επιλογή'} ${i + 1}${i >= 2 ? ' (προαιρ.)' : ''}`} />
                    </div>
                  ))}
                </div>
              </>
            )}
            {mode === 'word' && (<><span style={lab}>Η ΜΥΣΤΙΚΗ ΛΕΞΗ (τη λέει ο παρουσιαστής)</span><input style={input} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="π.χ. σφουγγάρι" /></>)}
            {mode === 'number' && (<><span style={lab}>Ο ΣΩΣΤΟΣ ΑΡΙΘΜΟΣ</span><input style={input} inputMode="decimal" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="π.χ. 128" /></>)}
            {mode === 'hunt' && (
              <>
                <span style={lab}>🔒 ΣΕ ΠΟΙΟ ΜΑΓΑΖΙ ΚΡΥΒΕΤΑΙ (το βλέπεις μόνο εσύ και ο χειριστής)</span>
                <input style={input} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="π.χ. Κάβα Αιγαίον, στο ψυγείο δίπλα στο ταμείο" />
                <span style={lab}>🧩 ΣΤΟΙΧΕΙΑ (λέγονται ένα-ένα στον αέρα, από το πιο δύσκολο στο πιο εύκολο)</span>
                <div style={{ display: 'grid', gap: 6 }}>
                  {clues.map((c, i) => <input key={i} style={input} value={c} onChange={(e) => { const n = [...clues]; n[i] = e.target.value; setClues(n); }} placeholder={`Στοιχείο ${i + 1}${i === 0 ? ' (π.χ. Είναι κοντά στη θάλασσα)' : ''}`} />)}
                </div>
                {clues.length < 8 && <button onClick={() => setClues([...clues, ''])} style={btn('#f3f4f6', '#374151', { marginTop: 6, padding: '6px 10px' })}>➕ Κι άλλο στοιχείο</button>}
                <span style={lab}>ΚΑΘΕ ΠΟΣΑ ΛΕΠΤΑ ΕΝΑ ΣΤΟΙΧΕΙΟ</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[5, 10, 15, 20, 30].map((m) => <button key={m} onClick={() => setEvery(m)} style={btn(every === m ? C.blue : '#f3f4f6', every === m ? 'white' : '#374151', { padding: '8px 10px' })}>{m}′</button>)}
                </div>
                <span style={lab}>ΤΙ ΚΑΝΕΙ ΟΠΟΙΟΣ ΤΟ ΒΡΕΙ</span>
                <input style={input} value={claimHow} onChange={(e) => setClaimHow(e.target.value)} />
                <span style={lab}>✨ ΠΩΣ ΕΙΝΑΙ ΤΟ GOLDEN STICKER (το γράφει η κάρτα)</span>
                <input style={input} value={stickerLook} onChange={(e) => setStickerLook(e.target.value)} />
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, fontWeight: 700 }}>
                  <input type="checkbox" checked={huntCard} onChange={(e) => setHuntCard(e.target.checked)} style={{ width: 18, height: 18 }} />
                  🃏 Χρυσή κάρτα στην εφαρμογή στην αρχή και σε κάθε στοιχείο (30″)
                </label>
                <div style={{ color: C.dim, fontSize: 12, marginTop: 4 }}>Το κυνήγι τρέχει παράλληλα με τα άλλα παιχνίδια. Αν το μαγαζί που το κρύβει είναι και ο χορηγός, το όνομά του δεν λέγεται πριν βρεθεί.</div>
              </>
            )}
            {mode === 'moment' && (<><span style={lab}>ΠΟΣΟΙ ΚΕΡΔΙΖΟΥΝ</span><input type="number" min={1} style={input} value={winners} onChange={(e) => setWinners(Number(e.target.value) || 1)} /></>)}
          </div>

          <div style={card}>
            <h2 style={h2}>3. 📣 Πού θα φαίνεται ο χορηγός</h2>
            <div style={{ color: C.dim, fontSize: 13, marginBottom: 8 }}>Μέσα στο παιχνίδι φαίνεται πάντα. Διάλεξε τι άλλο θα γίνει:</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {check('pre', '🎙️ Προαναγγελία στον αέρα', '5′ πριν: «Σε 5 λεπτά … από [χορηγός]!»')}
              {check('push', '🔔 Push σε όλα τα κινητά', `Τη στιγμή που ξεκινάει · απόψε ήδη ${pushCount} push${pushCount >= 14 ? ' ⚠️ πολλά, θα ενοχλήσουν' : ''}`)}
              {ch.push && (
                <div style={{ display: 'grid', gap: 6, paddingLeft: 30 }}>
                  <input style={input} value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} placeholder="Τίτλος (κενό = «🎮 Νέο παιχνίδι από [χορηγός]!»)" />
                  <input style={input} value={pushBody} onChange={(e) => setPushBody(e.target.value)} placeholder="Μήνυμα (κενό = αυτόματο με το δώρο)" />
                </div>
              )}
              {ch.push && mode === 'hunt' && <label style={{ paddingLeft: 30, fontSize: 14 }}><input type="checkbox" checked={pushEach} onChange={(e) => setPushEach(e.target.checked)} /> Push και σε κάθε στοιχείο</label>}
              {check('air', '🎙️ «Πες στον αέρα» στην έναρξη', 'Ο χειριστής βλέπει τι να πει, με το όνομα και το δώρο')}
              {check('chat', '💬 Χορηγός στο chat', 'Το μήνυμά του πάνω-πάνω στο chat, με κουμπί προς το μαγαζί')}
              {check('bubble', '📢 Φουσκαλάκι πάνω στην εφαρμογή', 'Πατώντας το πάει στο μαγαζί (μετράει κλικ)')}
              {ch.bubble && <input style={{ ...input, marginLeft: 30, width: 'calc(100% - 30px)' }} value={bubbleText} onChange={(e) => setBubbleText(e.target.value)} placeholder="Κείμενο (κενό = «🎮 Τώρα: … από [χορηγός]! Πάτα εδώ…»)" />}
            </div>
            {['quiz', 'word', 'number', 'raffle'].includes(mode) && (
              <>
                <span style={lab}>🏆 ΦΟΥΣΚΑΛΑΚΙ ΝΙΚΗΤΗ (προαιρετικό)</span>
                <input style={input} value={winnerText} onChange={(e) => setWinnerText(e.target.value)} placeholder="π.χ. 🏆 {όνομα} κερδίζει {δώρο} από {χορηγός}! Δείξ’ το στο μαγαζί." />
                <div style={{ color: C.dim, fontSize: 12, marginTop: 4 }}>Γράψε {'{όνομα}'}, {'{δώρο}'}, {'{χορηγός}'} και μπαίνουν μόνα τους. Κενό = το κανονικό κείμενο.</div>
              </>
            )}
          </div>
        </div>

        {/* ── Προεπισκόπηση + λίστα ── */}
        <div style={{ display: 'grid', gap: 14, position: 'sticky', top: 70 }}>
          <div style={card}>
            <h2 style={h2}>👀 Τι θα γίνει</h2>
            <div style={{ display: 'grid', gap: 6 }}>
              {preview.map((p, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.line}` }}>
                  <span style={{ fontWeight: 900, width: 44 }}>{p.t}</span><span>{p.icon}</span><span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{p.what}</span>
                </div>
              ))}
            </div>
            {msg && <div style={{ marginTop: 10, padding: 10, borderRadius: 10, fontWeight: 800, background: msg.bad ? '#fef2f2' : '#ecfdf5', color: msg.bad ? '#b91c1c' : '#166534' }}>{msg.t}</div>}
            <button disabled={busy || !!clash} onClick={create} style={btn(clash ? '#e5e7eb' : C.green, clash ? '#6b7280' : 'white', { width: '100%', marginTop: 12, fontSize: 18, padding: 16 })}>{busy ? '…' : '✅ Φτιάξε το παιχνίδι'}</button>
          </div>

          {/* 🪟 Επιβεβαίωση / δοκιμή / αποτέλεσμα: πάντα ΜΠΡΟΣΤΑ στην οθόνη, όπου κι αν είσαι στη σελίδα */}
          {(testing || testRes || testAsk !== null || delAsk !== null) && typeof document !== 'undefined' && createPortal(
            <div onClick={() => { if (!testing) { setTestAsk(null); setDelAsk(null); setTestRes(null); } }} style={{ position: 'fixed', inset: 0, background: '#000b', zIndex: 90, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
              <div onClick={(e) => e.stopPropagation()} style={{ background: 'white', borderRadius: 18, padding: 20, width: 'min(560px, 100%)', maxHeight: '88vh', overflowY: 'auto', border: `3px solid ${delAsk !== null ? C.red : testing ? '#7c3aed' : testRes ? (testRes.ok ? C.green : C.red) : '#7c3aed'}`, color: C.text }}>
                {delAsk !== null && (
                  <>
                    <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 8 }}>🗑 Σβήνω το παιχνίδι;</div>
                    <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>«{askName}»</div>
                    <div style={{ color: C.dim, marginBottom: 16 }}>Φεύγουν όλες οι γραμμές του από το πρόγραμμα. Δεν γυρίζει πίσω.</div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button onClick={() => remove(delAsk, askName)} style={btn(C.red, 'white', { flex: 1, fontSize: 18, padding: 16 })}>🗑 ΝΑΙ, σβήσ’ το</button>
                      <button onClick={() => setDelAsk(null)} style={btn('#e5e7eb', '#374151', { flex: 1, fontSize: 18, padding: 16 })}>Άκυρο</button>
                    </div>
                  </>
                )}
                {testAsk !== null && !testing && delAsk === null && (
                  <>
                    <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 8 }}>🧪 Δοκιμή παιχνιδιού</div>
                    <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>«{askName}»</div>
                    <div style={{ color: C.dim, marginBottom: 16 }}>Το παιχνίδι θα φανεί <b>30″</b> στην εφαρμογή (σε όσους την έχουν ανοιχτή), <b>push δεν στέλνεται</b> (μόνο έλεγχος) και μετά όλα γυρίζουν όπως ήταν. Άνοιξε την εφαρμογή στο κινητό σου!</div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button onClick={() => runTest(testAsk, askName)} style={btn('#7c3aed', 'white', { flex: 1, fontSize: 18, padding: 16 })}>🧪 ΞΕΚΙΝΑ τη δοκιμή</button>
                      <button onClick={() => setTestAsk(null)} style={btn('#e5e7eb', '#374151', { flex: 1, fontSize: 18, padding: 16 })}>Άκυρο</button>
                    </div>
                  </>
                )}
                {testing && (
                  <div style={{ textAlign: 'center', padding: '10px 0' }}>
                    <div style={{ fontSize: 44 }}>⏳</div>
                    <div style={{ fontSize: 20, fontWeight: 900 }}>Τρέχει η δοκιμή</div>
                    <div style={{ fontWeight: 700, margin: '6px 0' }}>{testing.name}</div>
                    <div style={{ fontSize: 34, fontWeight: 900, color: '#7c3aed' }}>{Math.max(0, Math.ceil((testing.until - Date.now()) / 1000))}″<span style={{ display: 'none' }}>{tick}</span></div>
                    <div style={{ color: C.dim }}>Δες το στο κινητό σου. Μην κλείσεις τη σελίδα.</div>
                  </div>
                )}
                {testRes && !testing && testAsk === null && delAsk === null && (
                  <>
                    <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 8, color: testRes.ok ? '#166534' : '#b91c1c' }}>{testRes.ok ? '✅ Όλα δούλεψαν' : '⚠️ Κάτι θέλει διόρθωση'}</div>
                    <div style={{ fontWeight: 700, marginBottom: 8 }}>{testRes.name}</div>
                    <div style={{ display: 'grid', gap: 4 }}>
                      {testRes.steps.map((x, i) => <div key={i} style={{ fontSize: 14, padding: '8px 10px', borderRadius: 8, background: x.ok ? '#ecfdf5' : '#fef2f2' }}>{x.ok ? '✅' : '❌'} <b>{x.label}</b> · {x.result}</div>)}
                    </div>
                    <button onClick={() => setTestRes(null)} style={btn('#e5e7eb', '#374151', { width: '100%', marginTop: 14, fontSize: 17, padding: 14 })}>Κλείσιμο</button>
                  </>
                )}
              </div>
            </div>,
            document.body
          )}

          <div style={card}>
            <h2 style={h2}>📅 Τα παιχνίδια της βραδιάς ({games.length})</h2>
            <div style={{ display: 'grid', gap: 6 }}>
              {games.map((g) => {
                const icon = g.cue.payload?.hunt_start ? '🔍' : g.cue.kind === 'poll_start' ? '🗳' : g.cue.kind === 'moment_start' ? '🎁' : '📝';
                const started = g.rows.some((r) => r.status === 'done' || r.status === 'running');
                return (
                  <div key={g.slot} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.line}` }}>
                    <span style={{ fontWeight: 900, width: 44 }}>{hhmm(g.at)}</span>
                    <span>{icon}</span>
                    <span style={{ flex: 1, minWidth: 0 }}><b>{g.cue.payload?.game}</b> <span style={{ color: C.dim, fontSize: 13 }}>· {g.cue.sponsor_name || (g.slot === 6 ? 'όλοι οι χορηγοί' : '⚠️ χωρίς χορηγό')}</span></span>
                    {!started && <button disabled={!!testing} onClick={() => runTest(g.slot, `${hhmm(g.at)} ${g.cue.payload?.game}`)} title="Δοκιμή" style={btn(testAsk === g.slot ? '#7c3aed' : '#f5f3ff', testAsk === g.slot ? 'white' : '#6d28d9', { padding: '6px 10px' })}>🧪</button>}
                    {!started && <button onClick={() => remove(g.slot, `${hhmm(g.at)} ${g.cue.payload?.game}`)} title="Σβήσιμο" style={btn(delAsk === g.slot ? C.red : '#fee2e2', delAsk === g.slot ? 'white' : '#b91c1c', { padding: '6px 10px' })}>🗑</button>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
