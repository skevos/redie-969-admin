'use client';
// 🎛️ Λευκή Νύχτα — σελίδα χειριστή.
// Ο χειριστής (ρόλος 'operator') βλέπει ΜΟΝΟ αυτή τη σελίδα (proxy.ts).
// Όλα τα γράμματα περνάνε από /api/admin/db, που επιτρέπει στον χειριστή μόνο:
// polls, app_animations, app_notifications (νέα εγγραφή), settings (μόνο ανακοίνωση).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminDb } from '../lib/adminDb';
import { supabase } from '../lib/supabase';
import Rundown from './Rundown';

// countdown_end γράφεται σε UTC, η στήλη δεν έχει ζώνη ώρας → γυρνάει χωρίς "Z"
const utcDate = (s: string) => new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');

// Εφέ που θέλουν ρυθμίσεις ή που δεν αγγίζει ο χειριστής (η αφιέρωση είναι του studio)
const HIDDEN_FX = ['dedication', 'birthday', 'lucky_wheel', 'countdown', 'bass_drop', 'text_animation'];
const NEW_TYPES = ['live_reactions', 'glenti', 'kalymnos_sea', 'vinyl', 'disco_ball', 'lottie_sleigh', 'lottie_sleigh2', 'lottie_tree', 'lottie_tree2', 'lottie_snowglobe', 'lottie_gifts', 'lottie_gift_open', 'lottie_reindeer', 'lottie_snowman', 'lottie_santa', 'lottie_socks', 'lottie_confetti'];
const FX_EMOJI: Record<string, string> = {
  snow: '❄️', balloons: '🎈', bubbles: '🫧', fire: '🔥', fireflies: '✨', floating_3d: '⭐', hearts_3d: '💖', equalizer: '🎚️', live_reactions: '😍', glenti: '🍽️', kalymnos_sea: '🌊', vinyl: '💿', disco_ball: '🪩', fireworks: '🎆', confetti: '🎉', hearts: '💖',
  lottie_sleigh: '🛷', lottie_sleigh2: '🦌', lottie_tree: '🎄', lottie_tree2: '🎄', lottie_snowglobe: '🔮', lottie_gifts: '🎁',
  lottie_gift_open: '🎁', lottie_reindeer: '🦌', lottie_snowman: '⛄', lottie_santa: '🎅', lottie_socks: '🧦', lottie_confetti: '🎉',
};

const PUSH_TEMPLATES = [
  { label: '🎉 Ξεκινάμε', title: '🤍 Λευκή Νύχτα στην Κάλυμνο!', body: 'Ο REDIE 969 παίζει σε όλο το νησί. Άνοιξε την εφαρμογή και μπες στο πάρτι!' },
  { label: '🎮 Νέο παιχνίδι', title: '🎮 Νέο παιχνίδι τώρα!', body: 'Ψήφισε στην εφαρμογή του REDIE 969 και κέρδισε δώρα!' },
  { label: '🏆 Νικητές', title: '🏆 Βγήκαν τα αποτελέσματα!', body: 'Δες ποιος κέρδισε στην εφαρμογή του REDIE 969.' },
  { label: '🎁 Δώρο', title: '🎁 Δώρο για σένα!', body: 'Μπες τώρα στην εφαρμογή του REDIE 969 για να το κερδίσεις.' },
];

const MINUTES = [2, 5, 10, 15];

type Poll = {
  id: number; question: string; option_1: string; option_2: string; option_3: string | null; option_4: string | null;
  is_active: boolean; sponsor_name: string | null; countdown_end: string | null; show_results: boolean | null; created_at: string;
};
type Fx = { id: string; name: string; type: string; is_active: boolean; settings: any };

const C = {
  bg: '#0b0f1a', card: '#141a2a', line: '#24304a', text: '#f3f5fb', dim: '#8d97b0',
  red: '#e53935', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6',
};
const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 18 };
const h2: React.CSSProperties = { margin: '0 0 12px', fontSize: 18, fontWeight: 800, color: C.text };
const input: React.CSSProperties = { width: '100%', padding: '12px 14px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#0e1424', color: C.text, fontSize: 16, boxSizing: 'border-box' };
const btn = (bg: string, extra?: React.CSSProperties): React.CSSProperties => ({ padding: '12px 16px', borderRadius: 12, border: 'none', background: bg, color: 'white', fontWeight: 800, fontSize: 15, cursor: 'pointer', ...extra });

function optionsOf(p: Poll) {
  return [p.option_1, p.option_2, p.option_3, p.option_4].map((t, i) => ({ i: i + 1, t: (t || '').trim() })).filter((o) => o.t);
}

export default function LefkiPage() {
  const [me, setMe] = useState<string>('');
  const [now, setNow] = useState(Date.now());
  const [track, setTrack] = useState<{ title: string; source: string; ok: boolean } | null>(null);
  const [listeners, setListeners] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null);

  const say = (msg: string, bad = false) => { setToast({ msg, bad }); setTimeout(() => setToast(null), 4000); };

  // ── Κεφαλίδα: ποιος είναι μέσα, τι παίζει, πόσοι ακούνε
  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => setMe(j?.user?.display_name || j?.user?.username || '')).catch(() => {});
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const loadLive = useCallback(async () => {
    try {
      const r = await fetch('/api/now-playing', { credentials: 'same-origin', cache: 'no-store' });
      const j = await r.json();
      setTrack({ title: j?.title || '', source: j?.source || '', ok: r.ok });
    } catch { setTrack({ title: '', source: '', ok: false }); }
    try {
      const { count } = await supabase.from('active_listeners').select('id', { count: 'exact', head: true });
      setListeners(typeof count === 'number' ? count : null);
    } catch {}
  }, []);
  useEffect(() => { loadLive(); const t = setInterval(loadLive, 15000); return () => clearInterval(t); }, [loadLive]);

  // ── Παιχνίδια (ψηφοφορίες)
  const [polls, setPolls] = useState<Poll[]>([]);
  const [votes, setVotes] = useState<Record<number, number>>({});
  const loadPolls = useCallback(async () => {
    const { data } = await adminDb.from('polls').select('id, question, option_1, option_2, option_3, option_4, is_active, sponsor_name, countdown_end, show_results, created_at').order('created_at', { ascending: false }).limit(30);
    setPolls((data as Poll[]) || []);
  }, []);
  useEffect(() => { loadPolls(); const t = setInterval(loadPolls, 10000); return () => clearInterval(t); }, [loadPolls]);

  const active = polls.find((p) => p.is_active) || null;
  const activeEnd = active?.countdown_end ? utcDate(active.countdown_end).getTime() : null;
  const activeLeft = activeEnd ? Math.max(0, Math.round((activeEnd - now) / 1000)) : null;

  const loadVotes = useCallback(async (p: Poll | null) => {
    if (!p) { setVotes({}); return; }
    const out: Record<number, number> = {};
    await Promise.all(optionsOf(p).map(async (o) => {
      const { count } = await adminDb.from('poll_votes').select('id', { count: 'exact', head: true }).eq('poll_id', p.id).eq('selected_option', o.i);
      out[o.i] = count || 0;
    }));
    setVotes(out);
  }, []);
  useEffect(() => { loadVotes(active); const t = setInterval(() => loadVotes(active), 3000); return () => clearInterval(t); }, [active?.id, loadVotes]); // eslint-disable-line react-hooks/exhaustive-deps

  const [draft, setDraft] = useState({ question: '', o1: '', o2: '', o3: '', o4: '', sponsor: '' });
  const [minutes, setMinutes] = useState<number>(5);

  async function createPoll() {
    if (!draft.question.trim() || !draft.o1.trim() || !draft.o2.trim()) { say('Γράψε ερώτηση και τουλάχιστον 2 απαντήσεις', true); return; }
    const { error } = await adminDb.from('polls').insert({
      question: draft.question.trim(), option_1: draft.o1.trim(), option_2: draft.o2.trim(),
      option_3: draft.o3.trim() || null, option_4: draft.o4.trim() || null,
      sponsor_name: draft.sponsor.trim() || null, is_active: false, show_results: true,
    });
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    setDraft({ question: '', o1: '', o2: '', o3: '', o4: '', sponsor: '' });
    say('✅ Το παιχνίδι αποθηκεύτηκε. Πάτα ▶ για να ξεκινήσει.');
    loadPolls();
  }

  async function startPoll(p: Poll) {
    if (active && active.id !== p.id && !confirm(`Τρέχει ήδη το «${active.question}». Να σταματήσει και να ξεκινήσει το νέο;`)) return;
    await adminDb.from('polls').update({ is_active: false, countdown_end: null }).neq('id', p.id);
    const countdown_end = minutes > 0 ? new Date(Date.now() + minutes * 60000).toISOString() : null;
    const { error } = await adminDb.from('polls').update({ is_active: true, countdown_end, show_results: true }).eq('id', p.id);
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    say(`▶ Ξεκίνησε: «${p.question}»`);
    loadPolls();
  }

  async function stopPoll(p: Poll) {
    const { error } = await adminDb.from('polls').update({ is_active: false, countdown_end: null }).eq('id', p.id);
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    say('⏹ Το παιχνίδι σταμάτησε');
    loadPolls();
  }

  // ── Ειδοποιήσεις
  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushConfirm, setPushConfirm] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushLockUntil, setPushLockUntil] = useState(0);
  const lockLeft = Math.max(0, Math.ceil((pushLockUntil - now) / 1000));

  async function sendPush() {
    setPushBusy(true);
    try {
      const r = await fetch('/api/send-notification', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toAll: true, title: pushTitle.trim(), body: pushBody.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say('Δεν στάλθηκε: ' + (j?.error || r.status), true); return; }
      await adminDb.from('app_notifications').insert({ title: pushTitle.trim(), body: pushBody.trim(), type: 'general' });
      say(`✅ Στάλθηκε σε ${j?.sent ?? '?'} κινητά σε ${Math.round((j?.elapsedMs || 0) / 1000)} δευτ.`);
      setPushLockUntil(Date.now() + 60000);
      setPushTitle(''); setPushBody('');
    } catch (e: any) {
      say('Δεν στάλθηκε: ' + (e?.message || 'σφάλμα δικτύου'), true);
    } finally {
      setPushBusy(false); setPushConfirm(false);
    }
  }

  function pushForPoll(p: Poll) {
    setPushTitle(p.sponsor_name ? `🎮 Παιχνίδι από ${p.sponsor_name}!` : '🎮 Νέο παιχνίδι τώρα!');
    setPushBody(`${p.question} Ψήφισε τώρα στην εφαρμογή του REDIE 969!`);
    document.getElementById('push')?.scrollIntoView({ behavior: 'smooth' });
  }

  // ── Εφέ στην εφαρμογή
  const [fx, setFx] = useState<Fx[]>([]);
  const loadFx = useCallback(async () => {
    const { data } = await adminDb.from('app_animations').select('id, name, type, is_active, settings').order('name');
    // Χριστουγεννιάτικα πρώτα, μετά τα υπόλοιπα
    const list = ((data as Fx[]) || []).filter((a) => !HIDDEN_FX.includes(a.type));
    list.sort((a, b) => Number(b.type.startsWith('lottie_')) - Number(a.type.startsWith('lottie_')) || a.name.localeCompare(b.name));
    setFx(list);
  }, []);
  useEffect(() => { loadFx(); const t = setInterval(loadFx, 15000); return () => clearInterval(t); }, [loadFx]);

  async function toggleFx(a: Fx) {
    const update: any = { is_active: !a.is_active };
    if (!a.is_active && NEW_TYPES.includes(a.type)) update.settings = { ...(a.settings || {}), started_at: new Date().toISOString() };
    const { error } = await adminDb.from('app_animations').update(update).eq('id', a.id);
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    loadFx();
  }

  // ── Ανακοίνωση (μπάρα μέσα στην εφαρμογή)
  const [ann, setAnn] = useState('');
  const [annOn, setAnnOn] = useState(false);
  const loadAnn = useCallback(async () => {
    const { data } = await adminDb.from('settings').select('id, announcement, announcement_active').limit(1).maybeSingle();
    if (data) { setAnn((data as any).announcement || ''); setAnnOn(!!(data as any).announcement_active); }
  }, []);
  useEffect(() => { loadAnn(); }, [loadAnn]);

  async function saveAnn(on: boolean) {
    const { error } = await adminDb.from('settings').update({ announcement: ann.trim(), announcement_active: on }).eq('id', 1);
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    setAnnOn(on);
    say(on ? '📢 Η ανακοίνωση φαίνεται στην εφαρμογή' : '📢 Η ανακοίνωση κρύφτηκε');
  }

  // ── Παύση όλων
  async function stopEverything() {
    if (!confirm('Σταματάω ΟΛΑ: παιχνίδια, εφέ και ανακοίνωση. Σίγουρα;')) return;
    await adminDb.from('polls').update({ is_active: false, countdown_end: null }).eq('is_active', true);
    await adminDb.from('app_animations').update({ is_active: false }).eq('is_active', true).neq('type', 'dedication');
    await adminDb.from('settings').update({ announcement_active: false }).eq('id', 1);
    setAnnOn(false);
    say('⏸ Όλα σταμάτησαν');
    loadPolls(); loadFx();
  }

  const totalVotes = useMemo(() => Object.values(votes).reduce((a, b) => a + b, 0), [votes]);
  const live = track?.source === 'live';
  const clock = new Date(now).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const ready = polls.filter((p) => !p.is_active);

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: 'var(--font-inter), system-ui, sans-serif' }}>
      {/* Κεφαλίδα */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, background: '#0b0f1aee', backdropFilter: 'blur(8px)', borderBottom: `1px solid ${C.line}`, padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ fontWeight: 900, fontSize: 20 }}>🤍 Λευκή Νύχτα <span style={{ color: C.red }}>REDIE 969</span></div>
        <div style={{ fontSize: 22, fontWeight: 800, color: C.dim }}>{clock}</div>
        <div style={{ flex: 1 }} />
        <div style={{ padding: '6px 12px', borderRadius: 999, background: !track ? C.line : live ? '#14532d' : track.ok ? '#78350f' : '#7f1d1d', fontWeight: 800, fontSize: 13 }}>
          {!track ? '…' : live ? '🎙️ ΖΩΝΤΑΝΑ ΑΠΟ STUDIO' : track.ok ? '⚠️ ΑΥΤΟΜΑΤΟ (Radio.co)' : '❌ Δεν απαντά ο σταθμός'}
        </div>
        <div style={{ padding: '6px 12px', borderRadius: 999, background: C.line, fontWeight: 800, fontSize: 13 }}>🎧 {listeners ?? '…'} ακούνε</div>
        <div style={{ color: C.dim, fontSize: 13 }}>{me}</div>
        <a href="/logout" style={{ color: C.dim, fontSize: 13 }}>Έξοδος</a>
      </div>

      <div style={{ padding: 18, display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', alignItems: 'start', maxWidth: 1400, margin: '0 auto' }}>
        {/* Τι παίζει */}
        <div style={{ ...card, gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 28 }}>🎵</div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ color: C.dim, fontSize: 12, fontWeight: 700 }}>ΠΑΙΖΕΙ ΤΩΡΑ</div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{track?.title || '—'}</div>
          </div>
          <button onClick={stopEverything} style={btn('#7f1d1d', { border: `2px solid ${C.red}` })}>⏸ Παύση όλων</button>
        </div>

        {/* Πρόγραμμα βραδιάς */}
        <Rundown now={now} polls={polls} fx={fx} say={say} />

        {/* Παιχνίδι που τρέχει */}
        <div style={{ ...card, borderColor: active ? C.green : C.line }}>
          <h2 style={h2}>🎮 Παιχνίδι τώρα</h2>
          {!active ? (
            <div style={{ color: C.dim }}>Δεν τρέχει παιχνίδι. Διάλεξε ένα από τα «Έτοιμα παιχνίδια» και πάτα ▶.</div>
          ) : (
            <>
              <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>{active.question}</div>
              {active.sponsor_name && <div style={{ color: C.amber, fontWeight: 700, marginBottom: 8 }}>Χορηγός: {active.sponsor_name}</div>}
              <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                <div style={{ padding: '6px 12px', borderRadius: 999, background: C.line, fontWeight: 800 }}>🗳️ {totalVotes} ψήφοι</div>
                {activeLeft !== null && (
                  <div style={{ padding: '6px 12px', borderRadius: 999, background: activeLeft > 0 ? '#14532d' : '#7f1d1d', fontWeight: 800 }}>
                    {activeLeft > 0 ? `⏱ ${mmss(activeLeft)}` : '⏱ Έληξε ο χρόνος'}
                  </div>
                )}
              </div>
              {optionsOf(active).map((o) => {
                const v = votes[o.i] || 0;
                const pct = totalVotes ? Math.round((v / totalVotes) * 100) : 0;
                const lead = totalVotes > 0 && v === Math.max(...Object.values(votes));
                return (
                  <div key={o.i} style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: 4 }}>
                      <span>{lead ? '🏆 ' : ''}{o.t}</span><span>{v} · {pct}%</span>
                    </div>
                    <div style={{ height: 12, borderRadius: 999, background: '#0e1424', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: lead ? C.green : C.blue, transition: 'width .4s' }} />
                    </div>
                  </div>
                );
              })}
              <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
                <button onClick={() => stopPoll(active)} style={btn(C.red)}>⏹ Τέλος παιχνιδιού</button>
                <button onClick={() => pushForPoll(active)} style={btn(C.blue)}>📣 Ειδοποίηση για αυτό</button>
              </div>
            </>
          )}
        </div>

        {/* Ειδοποιήσεις */}
        <div id="push" style={card}>
          <h2 style={h2}>🔔 Ειδοποίηση σε όλα τα κινητά</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {PUSH_TEMPLATES.map((t) => (
              <button key={t.label} onClick={() => { setPushTitle(t.title); setPushBody(t.body); }} style={btn('#1f2a44', { fontSize: 13, padding: '8px 12px' })}>{t.label}</button>
            ))}
          </div>
          <input style={{ ...input, marginBottom: 8 }} placeholder="Τίτλος" value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} maxLength={60} />
          <textarea style={{ ...input, minHeight: 80, marginBottom: 10, resize: 'vertical' }} placeholder="Μήνυμα" value={pushBody} onChange={(e) => setPushBody(e.target.value)} maxLength={180} />
          {!pushConfirm ? (
            <button
              disabled={!pushTitle.trim() || !pushBody.trim() || lockLeft > 0}
              onClick={() => setPushConfirm(true)}
              style={btn(lockLeft > 0 || !pushTitle.trim() || !pushBody.trim() ? '#33405e' : C.red, { width: '100%' })}
            >
              {lockLeft > 0 ? `Περίμενε ${lockLeft}″ για την επόμενη` : '🚀 Αποστολή σε όλους'}
            </button>
          ) : (
            <div style={{ background: '#2a1010', border: `1px solid ${C.red}`, borderRadius: 12, padding: 12 }}>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>Σίγουρα; Θα το πάρουν ΟΛΑ τα κινητά:</div>
              <div style={{ fontWeight: 800 }}>{pushTitle}</div>
              <div style={{ color: C.dim, marginBottom: 10 }}>{pushBody}</div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button disabled={pushBusy} onClick={sendPush} style={btn(C.red, { flex: 1 })}>{pushBusy ? 'Στέλνω…' : '✅ ΝΑΙ, στείλε'}</button>
                <button disabled={pushBusy} onClick={() => setPushConfirm(false)} style={btn('#33405e', { flex: 1 })}>Άκυρο</button>
              </div>
            </div>
          )}
        </div>

        {/* Έτοιμα παιχνίδια */}
        <div style={card}>
          <h2 style={h2}>📋 Έτοιμα παιχνίδια</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            <span style={{ color: C.dim, fontSize: 13, fontWeight: 700 }}>Διάρκεια:</span>
            {MINUTES.map((m) => (
              <button key={m} onClick={() => setMinutes(m)} style={btn(minutes === m ? C.blue : '#1f2a44', { padding: '6px 12px', fontSize: 13 })}>{m}′</button>
            ))}
            <button onClick={() => setMinutes(0)} style={btn(minutes === 0 ? C.blue : '#1f2a44', { padding: '6px 12px', fontSize: 13 })}>χωρίς χρόνο</button>
          </div>
          {ready.length === 0 && <div style={{ color: C.dim }}>Δεν υπάρχουν έτοιμα παιχνίδια. Φτιάξε ένα παρακάτω.</div>}
          <div style={{ display: 'grid', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
            {ready.map((p) => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, background: '#0e1424', border: `1px solid ${C.line}` }}>
                <button onClick={() => startPoll(p)} style={btn(C.green, { padding: '10px 14px' })}>▶</button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.question}</div>
                  <div style={{ color: C.dim, fontSize: 12 }}>{optionsOf(p).map((o) => o.t).join(' · ')}{p.sponsor_name ? ` — ${p.sponsor_name}` : ''}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Νέο παιχνίδι */}
        <div style={card}>
          <h2 style={h2}>➕ Νέο παιχνίδι</h2>
          <input style={{ ...input, marginBottom: 8 }} placeholder="Ερώτηση (π.χ. Ποιο τραγούδι θέλετε μετά;)" value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
            <input style={input} placeholder="Απάντηση 1" value={draft.o1} onChange={(e) => setDraft({ ...draft, o1: e.target.value })} />
            <input style={input} placeholder="Απάντηση 2" value={draft.o2} onChange={(e) => setDraft({ ...draft, o2: e.target.value })} />
            <input style={input} placeholder="Απάντηση 3 (προαιρ.)" value={draft.o3} onChange={(e) => setDraft({ ...draft, o3: e.target.value })} />
            <input style={input} placeholder="Απάντηση 4 (προαιρ.)" value={draft.o4} onChange={(e) => setDraft({ ...draft, o4: e.target.value })} />
          </div>
          <input style={{ ...input, marginBottom: 10 }} placeholder="Χορηγός / μαγαζί (προαιρ.)" value={draft.sponsor} onChange={(e) => setDraft({ ...draft, sponsor: e.target.value })} />
          <button onClick={createPoll} style={btn(C.blue, { width: '100%' })}>💾 Αποθήκευση</button>
        </div>

        {/* Εφέ */}
        <div style={card}>
          <h2 style={h2}>✨ Εφέ στην εφαρμογή</h2>
          <div style={{ color: C.dim, fontSize: 13, marginBottom: 10 }}>Πάτα για να ανάψει / να σβήσει. Τα πράσινα παίζουν τώρα.</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
            {fx.map((a) => (
              <button key={a.id} onClick={() => toggleFx(a)} style={{ ...btn(a.is_active ? C.green : '#1f2a44', { padding: '14px 8px', fontSize: 13 }), border: a.is_active ? `2px solid ${C.green}` : '2px solid transparent' }}>
                <div style={{ fontSize: 26 }}>{FX_EMOJI[a.type] || '✨'}</div>
                <div>{a.name}</div>
                {a.is_active && <div style={{ fontSize: 11, marginTop: 2 }}>● ΠΑΙΖΕΙ</div>}
              </button>
            ))}
          </div>
        </div>

        {/* Ανακοίνωση */}
        <div style={card}>
          <h2 style={h2}>📢 Ανακοίνωση μέσα στην εφαρμογή</h2>
          <textarea style={{ ...input, minHeight: 70, marginBottom: 10, resize: 'vertical' }} placeholder="π.χ. 🤍 Λευκή Νύχτα: ο REDIE 969 παίζει σε όλη την Κάλυμνο!" value={ann} onChange={(e) => setAnn(e.target.value)} maxLength={160} />
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => saveAnn(true)} disabled={!ann.trim()} style={btn(ann.trim() ? C.green : '#33405e', { flex: 1 })}>{annOn ? '🔁 Ενημέρωση' : '👁 Εμφάνιση'}</button>
            <button onClick={() => saveAnn(false)} disabled={!annOn} style={btn(annOn ? C.red : '#33405e', { flex: 1 })}>🙈 Απόκρυψη</button>
          </div>
          <div style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>{annOn ? '● Φαίνεται τώρα στην εφαρμογή' : 'Κρυμμένη'}</div>
        </div>
      </div>

      {toast && (
        <div style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', background: toast.bad ? '#7f1d1d' : '#14532d', color: 'white', padding: '12px 18px', borderRadius: 12, fontWeight: 800, zIndex: 50, boxShadow: '0 8px 30px #0008', maxWidth: '90vw' }}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
