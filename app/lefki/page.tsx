'use client';
// 🎛️ Λευκή Νύχτα — σελίδα χειριστή.
// Πάνω: η απλή οθόνη (κατάσταση, τώρα, μετά, κόκκινο κουμπί) — φτιαγμένη για έναν παραγωγό που δεν είναι τεχνικός.
// Κάτω: χειροκίνητος έλεγχος (ειδοποιήσεις, παιχνίδια, ανακοίνωση). Ανοιχτός για owner/admin, κρυμμένος πίσω από κουμπί για τον χειριστή.
// Owner: επιπλέον το πρόγραμμα της βραδιάς (αλλαγές + Αυτόματο) και οι έτοιμες ειδοποιήσεις.
// Ο χειριστής (ρόλος 'operator') βλέπει ΜΟΝΟ αυτή τη σελίδα (proxy.ts).

import { useCallback, useEffect, useMemo, useState } from 'react';
import Portal from './Portal';
import { adminDb } from '../lib/adminDb';
import { supabase } from '../lib/supabase';
import Rundown, { Cue, KIND, describe, hhmm, needsFix } from './Rundown';
import Raffle, { RaffleGame } from './Raffle';
import GameSheet from './GameSheet';
import BuilderView from './BuilderView';
import PlanList from './PlanList';

type TabKey = 'live' | 'games' | 'push' | 'build';
const TABS: { k: TabKey; label: string }[] = [
  { k: 'live', label: '🔴 Live' },
  { k: 'games', label: '🎮 Παιχνίδια' },
  { k: 'push', label: '📣 Push & Chat' },
  { k: 'build', label: '🧩 Φτιάξε' },
];
const pill = (bg: string, fg: string): React.CSSProperties => ({ background: bg, color: fg, borderRadius: 999, padding: '2px 8px', fontSize: 12, fontWeight: 900, whiteSpace: 'nowrap' });

// countdown_end γράφεται σε UTC, η στήλη δεν έχει ζώνη ώρας → γυρνάει χωρίς "Z"
const utcDate = (s: string) => new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
const MINUTES = [2, 5, 10, 15];
// Το «Πάτα τώρα» ανοίγει μόνο λίγο πριν την ώρα, για να μη φύγει κάτι μέρες νωρίτερα
const EARLY_S = 10 * 60;

type Poll = {
  id: number; question: string; option_1: string; option_2: string; option_3: string | null; option_4: string | null;
  is_active: boolean; sponsor_name: string | null; countdown_end: string | null; show_results: boolean | null; created_at: string;
};
type SponsorRow = { id: number; name: string; link_url?: string | null; logo_url?: string | null; prize?: string | null; air_line?: string | null; chat_text?: string | null };
type Preset = { id: number; kind: 'planned' | 'emergency'; label: string; title: string; body: string; sort: number };

const C = {
  bg: '#f8fafc', card: '#ffffff', line: '#e5e7eb', text: '#111827', dim: '#6b7280',
  red: '#dc2626', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6',
};
const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 14, flexShrink: 0, minWidth: 0, overflowWrap: 'anywhere', boxSizing: 'border-box' };
const h2: React.CSSProperties = { margin: '0 0 12px', fontSize: 18, fontWeight: 800, color: C.text };
const input: React.CSSProperties = { width: '100%', padding: '12px 14px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#f9fafb', color: C.text, fontSize: 16, boxSizing: 'border-box' };
const btn = (bg: string, extra?: React.CSSProperties): React.CSSProperties => ({ padding: '12px 16px', borderRadius: 12, border: 'none', background: bg, color: (({'#f3f4f6':'#374151','#e5e7eb':'#374151','#fef3c7':'#92400e','#fee2e2':'#b91c1c','#dcfce7':'#166534'} as Record<string,string>)[bg] || 'white'), fontWeight: 800, fontSize: 15, cursor: 'pointer', ...extra });
const hasBlank = (s?: string) => !!s && /\[[^\]]+\]/.test(s);
// Βάζει όνομα/δώρο χορηγού στα [χορηγός] / [δώρο] / [χορηγοί] (ίδιο με τον server)
const fillSp = (t: string, sp: { name: string; prize?: string | null } | null, all: { name: string }[]) => {
  let x = String(t || '');
  if (sp) { x = x.replace(/\[χορηγός\]/gi, sp.name); if (sp.prize) x = x.replace(/\[δώρο\]/gi, sp.prize); }
  if (all.length) x = x.replace(/\[χορηγοί\]/gi, all.map((s) => s.name).join(', '));
  return x;
};
// «Απόψε» αν είναι σήμερα, αλλιώς η μέρα (π.χ. «Παρ 18/12»)
const dayLabelShort = (iso: string, now: number) => {
  const d = new Date(iso), n = new Date(now);
  if (d.toDateString() === n.toDateString()) return 'Απόψε';
  return d.toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'numeric' });
};

function optionsOf(p: Poll) {
  return [p.option_1, p.option_2, p.option_3, p.option_4].map((t, i) => ({ i: i + 1, t: (t || '').trim() })).filter((o) => o.t);
}

export default function LefkiPage() {
  const [now, setNow] = useState(Date.now());
  const [track, setTrack] = useState<{ title: string; source: string; ok: boolean } | null>(null);
  const [listeners, setListeners] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null);
  const say = (msg: string, bad = false) => { setToast({ msg, bad }); setTimeout(() => setToast(null), 4500); };
  // «Σίγουρα;» μέσα στη σελίδα (το confirm() του browser δεν εμφανίζεται σε κάποια παράθυρα, π.χ. μέσα στο Claude)
  const [dlg, setDlg] = useState<{ msg: string; resolve: (v: boolean) => void } | null>(null);
  const ask = (msg: string) => new Promise<boolean>((resolve) => setDlg({ msg, resolve }));
  const answer = (v: boolean) => { dlg?.resolve(v); setDlg(null); };

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // ── Σταθμός: ζωντανά ή όχι, πόσοι ακούνε
  const loadLive = useCallback(async () => {
    try {
      const r = await fetch('/api/now-playing', { credentials: 'same-origin', cache: 'no-store' });
      const j = await r.json();
      setTrack({ title: j?.title || '', source: j?.source || '', ok: r.ok });
    } catch { setTrack({ title: '', source: '', ok: false }); }
    try {
      // Ίδιος αριθμός με το chat της εφαρμογής και το Studio Chat: «Βάση» (Content) + ακροατές τώρα
      const [{ count }, { data: st }] = await Promise.all([
        supabase.from('active_listeners').select('id', { count: 'exact', head: true }),
        supabase.from('settings').select('listener_count_base').eq('id', 1).maybeSingle(),
      ]);
      setListeners(typeof count === 'number' ? count + (Number((st as any)?.listener_count_base) || 0) : null);
    } catch {}
  }, []);
  useEffect(() => { loadLive(); const t = setInterval(loadLive, 15000); return () => clearInterval(t); }, [loadLive]);

  // ── Πρόγραμμα βραδιάς + έτοιμες ειδοποιήσεις + ρόλος
  const [cues, setCues] = useState<Cue[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [sponsors, setSponsors] = useState<SponsorRow[]>([]);
  const [auto, setAuto] = useState(false);
  const [role, setRole] = useState('');
  const [me, setMe] = useState('');
  const loadCues = useCallback(async () => {
    try {
      const r = await fetch('/api/lefki/cues', { credentials: 'same-origin', cache: 'no-store' });
      const j = await r.json();
      if (r.ok) { setCues(j.cues || []); setPresets(j.presets || []); setSponsors(j.sponsors || []); setAuto(!!j.auto); setRole(j.role || ''); setMe(j.name || ''); }
    } catch {}
  }, []);
  useEffect(() => { loadCues(); const t = setInterval(loadCues, 5000); return () => clearInterval(t); }, [loadCues]);
  const owner = role === 'owner';
  const editor = role === 'owner' || role === 'admin';

  async function postCue(body: any) {
    const r = await fetch('/api/lefki/cues', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j };
  }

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
  const totalVotes = useMemo(() => Object.values(votes).reduce((a, b) => a + b, 0), [votes]);

  // ── 🎁 Moment (δώρο στην οθόνη) που τρέχει
  type Moment = { id: string; title: string; sponsor_name: string | null; start_at: string; end_at: string; claims_count: number | null; max_claims: number | null };
  const [moment, setMoment] = useState<Moment | null>(null);
  const loadMoment = useCallback(async () => {
    try {
      const { data } = await supabase.from('presence_moments').select('id, title, sponsor_name, start_at, end_at, claims_count, max_claims, is_active').eq('is_active', true).order('start_at', { ascending: false }).limit(1).maybeSingle();
      const m = data as any;
      setMoment(m && new Date(m.end_at).getTime() > Date.now() && new Date(m.start_at).getTime() <= Date.now() + 60000 ? m : null);
    } catch {}
  }, []);
  useEffect(() => { loadMoment(); const t = setInterval(loadMoment, 3000); return () => clearInterval(t); }, [loadMoment]);
  // ── 📝 Παιχνίδι-φόρμα που είναι ανοιχτό στην εφαρμογή ΤΩΡΑ (κουίζ, λέξη, αριθμός, τελικός)
  const [gameForms, setGameForms] = useState<{ id: number; title: string }[]>([]);
  const loadGameForms = useCallback(async () => {
    try {
      const { data } = await supabase.from('app_forms').select('id, title, card, is_active').eq('is_active', true);
      setGameForms(((data as any[]) || []).filter((f) => f?.card && f.card.lefki).map((f) => ({ id: Number(f.id), title: String(f.title || '') })));
    } catch {}
  }, []);
  useEffect(() => { loadGameForms(); const t = setInterval(loadGameForms, 4000); return () => clearInterval(t); }, [loadGameForms]);
  async function stopGameForm(id?: number) {
    const { ok, j } = await postCue({ action: 'stop_games', form_id: id });
    say(ok ? (j.closed?.length ? '⏹ Το παιχνίδι έκλεισε στην εφαρμογή' : 'Δεν ήταν ανοιχτό') : `❌ ${j.error || 'Δεν έγινε'}`, !ok);
    loadGameForms();
  }

  async function stopMoment() {
    const { error } = await adminDb.from('presence_moments').update({ is_active: false }).eq('is_active', true);
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    say('⏹ Το δώρο σταμάτησε'); loadMoment();
  }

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
    say('✅ Το παιχνίδι αποθηκεύτηκε στα έτοιμα');
    loadPolls();
  }

  async function startPoll(p: Poll) {
    if (active && active.id !== p.id && !(await ask(`Τρέχει ήδη το «${active.question}». Να σταματήσει και να ξεκινήσει το νέο;`))) return;
    await adminDb.from('polls').update({ is_active: false, countdown_end: null }).neq('id', p.id);
    const countdown_end = minutes > 0 ? new Date(Date.now() + minutes * 60000).toISOString() : null;
    // Αν η ψηφοφορία ανήκει σε παιχνίδι με χορηγό, μπαίνει ο χορηγός και το κουμπί του (όπως και στο αυτόματο)
    const slotCue: any = cues.find((c: any) => c.kind === 'poll_start' && Number(c.payload?.poll_id) === p.id && c.sponsor_id);
    const sp = slotCue ? sponsors.find((x) => x.id === slotCue.sponsor_id) : null;
    const extra: any = sp ? { sponsor_name: sp.name, sponsor_url: sp.link_url ? `${window.location.origin}/go/${sp.id}` : null, sponsor_url_active: !!sp.link_url } : {};
    const { error } = await adminDb.from('polls').update({ is_active: true, countdown_end, show_results: true, ...extra }).eq('id', p.id);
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
  // 📍 Σε ποιους πάει το push (προεπιλογή: Κάλυμνος + όσοι δεν ξέρουμε πού είναι)
  const [pushArea, setPushArea] = useState<'kalymnos' | 'kalymnos_only' | 'all'>('all');
  const [areaCounts, setAreaCounts] = useState<{ kalymnos: number; kalymnos_only: number; all: number } | null>(null);
  useEffect(() => { fetch('/api/send-notification?counts=1', { credentials: 'same-origin', cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((j) => j && setAreaCounts(j)).catch(() => {}); }, []);
  const AREAS: { k: 'kalymnos' | 'kalymnos_only' | 'all'; label: string }[] = [
    { k: 'all', label: '🌍 Όλοι' },
    { k: 'kalymnos', label: '📍 Κάλυμνος (+ άγνωστοι)' },
    { k: 'kalymnos_only', label: '🏝 Μόνο σίγουρα Κάλυμνος' },
  ];
  const lockLeft = Math.max(0, Math.ceil((pushLockUntil - now) / 1000));

  async function sendPush() {
    if (hasBlank(pushTitle) || hasBlank(pushBody)) { say('Συμπλήρωσε πρώτα ό,τι είναι σε [αγκύλες]', true); setPushConfirm(false); return; }
    setPushBusy(true);
    try {
      const r = await fetch('/api/send-notification', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toAll: true, area: pushArea, title: pushTitle.trim(), body: pushBody.trim() }),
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
  // Ο χορηγός «της ώρας»: του παιχνιδιού που τρέχει, αλλιώς του επόμενου
  function currentSponsor(): SponsorRow | null {
    if (active?.sponsor_name) { const f = sponsors.find((x) => x.name === active.sponsor_name); if (f) return f; }
    const sid = (nextGame as any)?.sponsor_id;
    return sid ? sponsors.find((x) => x.id === sid) || null : null;
  }
  function usePreset(p: Preset) {
    const sp = currentSponsor();
    const t = fillSp(p.title, sp, sponsors), b = fillSp(p.body, sp, sponsors);
    setPushTitle(t); setPushBody(b); setPushConfirm(false);
    if (hasBlank(t + b)) say(sp ? 'Ο χορηγός δεν έχει δώρο: συμπλήρωσε ό,τι είναι σε [αγκύλες]' : 'Δεν έχει χορηγό το παιχνίδι: γράψε το μαγαζί στη θέση του [χορηγός]', true);
  }
  function pushForPoll(p: Poll) {
    const sp = p.sponsor_name ? sponsors.find((x) => x.name === p.sponsor_name) : null;
    setPushTitle(p.sponsor_name ? `🎮 Νέο παιχνίδι από ${p.sponsor_name}!` : '🎮 Νέο παιχνίδι τώρα!');
    setPushBody(`${p.question} Ψήφισε τώρα στην εφαρμογή του REDIE 969${sp?.prize ? ` και κέρδισε ${sp.prize}` : ''}!`);
    setManualOpen(true); setTab('push');
  }

  // Έτοιμες ειδοποιήσεις: προσθήκη/σβήσιμο (owner/admin)
  const [newPreset, setNewPreset] = useState<{ kind: 'planned' | 'emergency'; title: string; body: string } | null>(null);
  async function savePreset() {
    if (!newPreset) return;
    const { ok, j } = await postCue({ action: 'preset_save', preset: newPreset });
    if (!ok) { say(j.error || 'Δεν αποθηκεύτηκε', true); return; }
    setNewPreset(null); say('💾 Η ειδοποίηση μπήκε στις έτοιμες'); loadCues();
  }
  async function deletePreset(p: Preset) {
    if (!(await ask(`Σβήνω την έτοιμη ειδοποίηση «${p.label}»;`))) return;
    await postCue({ action: 'preset_delete', id: p.id }); loadCues();
  }

  // ── Χορηγοί βραδιάς (owner/admin)
  const EMPTY_SP = { id: 0, name: '', link_url: '', logo_url: '', prize: '', air_line: '', chat_text: '' };
  const [spEdit, setSpEdit] = useState<typeof EMPTY_SP | null>(null);
  async function saveSponsor() {
    if (!spEdit) return;
    const { ok, j } = await postCue({ action: 'sponsor_save', sponsor: { ...spEdit, id: spEdit.id || undefined } });
    if (!ok) { say(j.error || 'Δεν αποθηκεύτηκε', true); return; }
    setSpEdit(null); say('💾 Ο χορηγός αποθηκεύτηκε'); loadCues();
  }
  async function deleteSponsor(sp: SponsorRow) {
    if (!(await ask(`Σβήνω τον χορηγό «${sp.name}»; Οι ώρες του θα μείνουν χωρίς χορηγό.`))) return;
    await postCue({ action: 'sponsor_delete', id: sp.id }); loadCues();
  }
  async function assignSlot(slot: number, sponsorId: string) {
    const { ok, j } = await postCue({ action: 'slot_assign', slot, sponsor_id: sponsorId ? Number(sponsorId) : null });
    if (!ok) { say(j.error || 'Δεν έγινε', true); return; }
    say(sponsorId ? '🤝 Ο χορηγός μπήκε στο παιχνίδι' : 'Το παιχνίδι έμεινε χωρίς χορηγό'); loadCues();
  }
  // Όλα τα παιχνίδια της βραδιάς (τα 6 αρχικά + όσα φτιάχνεις στο «Φτιάξε παιχνίδι»), με σειρά ώρας
  const slotNums = useMemo(() => {
    const first = new Map<number, number>();
    for (const c of cues as any[]) if (c.slot) { const t0 = new Date(c.at).getTime(); if (!first.has(c.slot) || t0 < first.get(c.slot)!) first.set(c.slot, t0); }
    const startOf = (n: number) => { const g: any = (cues as any[]).find((c) => c.slot === n && (['poll_start', 'form_open', 'moment_start'].includes(c.kind) || (c.kind === 'note' && c.payload?.hunt_start))); return g ? new Date(g.at).getTime() : first.get(n)!; };
    return [...first.keys()].sort((a, b) => startOf(a) - startOf(b));
  }, [cues]);
  const isFinalSlot = useCallback((n: number) => n === 6 || (cues as any[]).some((c) => c.slot === n && c.kind === 'form_open' && c.payload?.form_lefki === 'final'), [cues]);
  const slots = useMemo(() => {
    const out: { n: number; at: string; name: string; sponsorId: number | null }[] = [];
    for (const n of slotNums) {
      const inSlot = cues.filter((c: any) => c.slot === n);
      if (!inSlot.length) continue;
      const g = inSlot.find((c) => c.kind === 'poll_start' || c.kind === 'moment_start' || c.kind === 'form_open' || /ΞΕΚΙΝΑ/i.test(c.label || '')) || inSlot[0];
      const base = String(g.payload?.game || g.payload?.text || g.label || '').replace(/^▶\s*/, '').replace(/\s*\(.*\)\s*$/, '');
      out.push({ n, at: g.at, name: base, sponsorId: (inSlot.find((c: any) => c.sponsor_id) as any)?.sponsor_id ?? null });
    }
    return out;
  }, [cues, slotNums]);

  // 🔎 Πλήρης αναφορά παιχνιδιού (πατάς πάνω σε παιχνίδι)
  const [sheetSlot, setSheetSlot] = useState<number | null>(null);

  // ── Ανακοίνωση μέσα στην εφαρμογή
  const [ann, setAnn] = useState('');
  const [annOn, setAnnOn] = useState(false);
  const loadAnn = useCallback(async () => {
    const { data } = await adminDb.from('settings').select('id, announcement, announcement_active').limit(1).maybeSingle();
    if (data) { setAnn((data as any).announcement || ''); setAnnOn(!!(data as any).announcement_active); }
  }, []);
  useEffect(() => { loadAnn(); }, [loadAnn]);
  async function saveAnn(on: boolean) {
    if (on && hasBlank(ann)) { say('Συμπλήρωσε πρώτα ό,τι είναι σε [αγκύλες]', true); return; }
    // Γενική ανακοίνωση: χωρίς link χορηγού
    const { error } = await adminDb.from('settings').update(on ? { announcement: ann.trim(), announcement_active: true, announcement_url_active: false } : { announcement_active: false }).eq('id', 1);
    if (error) { say('Σφάλμα: ' + error.message, true); return; }
    setAnnOn(on);
    say(on ? '📢 Η ανακοίνωση φαίνεται στην εφαρμογή' : '📢 Η ανακοίνωση κρύφτηκε');
  }

  // ── Το κόκκινο κουμπί
  async function stopEverything() {
    if (!(await ask('ΣΤΑΜΑΤΑΩ ΤΑ ΟΛΑ:\n• παιχνίδια (ψηφοφορίες, κουίζ, φόρμες) και δώρα (Moments)\n• ανακοίνωση\n• αυτόματο πρόγραμμα\n\nΗ μουσική ΣΥΝΕΧΙΖΕΙ κανονικά. Σίγουρα;'))) return;
    await postCue({ action: 'pause' });
    await adminDb.from('polls').update({ is_active: false, countdown_end: null }).eq('is_active', true);
    await adminDb.from('presence_moments').update({ is_active: false }).eq('is_active', true);
    await adminDb.from('app_animations').update({ is_active: false }).eq('is_active', true).neq('type', 'dedication');
    await adminDb.from('settings').update({ announcement_active: false }).eq('id', 1);
    await postCue({ action: 'stop_games' });
    setAnnOn(false);
    say('⏸ Όλα σταμάτησαν. Η μουσική παίζει κανονικά. Πάρε τηλέφωνο τον Σκεύο.');
    loadPolls(); loadCues(); loadMoment(); loadGameForms();
  }

  // ── «Μετά» από το πρόγραμμα
  const next = cues.find((c) => c.status === 'pending' || c.status === 'failed') || null;
  const nextIn = next ? Math.round((new Date(next.at).getTime() - now) / 1000) : null;
  // Επόμενο παιχνίδι: γραμμή «ΞΕΚΙΝΑ» ή έναρξη ψηφοφορίας που δεν έχει γίνει
  const isGame = (c: Cue) => c.kind === 'poll_start' || c.kind === 'moment_start' || c.kind === 'form_open' || /ΞΕΚΙΝΑ/i.test(c.label || '');
  const gameName = (c: Cue) => {
    if (c.kind === 'poll_start' && !c.payload?.game) { const q = polls.find((x) => x.id === Number(c.payload?.poll_id)); return q ? `${q.question}${q.sponsor_name ? ` · ${q.sponsor_name}` : ''}` : 'Παιχνίδι'; }
    const base = String(c.payload?.game || c.payload?.text || c.label || 'Παιχνίδι').replace(/^▶\s*/, '').replace(/\s*\(.*\)\s*$/, '');
    const spn = (c as any).sponsor_name;
    return spn ? `${base} · από ${spn}` : base;
  };
  const nextGame = cues.find((c) => (c.status === 'pending' || c.status === 'failed') && isGame(c)) || null;
  const nextGameIn = nextGame ? Math.round((new Date(nextGame.at).getTime() - now) / 1000) : null;
  // 🎟 Κλήρωση: η τελευταία φόρμα παιχνιδιού που άνοιξε (για 60′ μετά)
  const raffle: RaffleGame | null = (() => {
    const f = [...cues].reverse().find((c: any) => c.kind === 'form_open' && c.status === 'done' && c.done_at && now - new Date(c.done_at).getTime() < 60 * 60000);
    if (!f) return null;
    const p = (f as any).payload || {};
    const sp = (f as any).sponsor_id ? sponsors.find((x) => x.id === (f as any).sponsor_id) : null;
    return { formId: Number(p.form_id), openedAt: (f as any).done_at, mode: p.mode || 'raffle', game: p.game || 'Παιχνίδι', sponsor: (f as any).sponsor_name || null, prize: sp?.prize || null, options: Array.isArray(p.options) ? p.options : [], sponsorId: sp?.id ?? null, sponsorHasLink: !!sp?.link_url, answer: p.answer ?? null, winnerText: p.winner_text ?? null };
  })();
  const [nextBusy, setNextBusy] = useState(false);
  async function runNext() {
    if (!next) return;
    if (next.kind === 'push' && !(await ask(`Στέλνω σε ΟΛΑ τα κινητά:\n\n${next.payload?.title}\n${next.payload?.body}`))) return;
    setNextBusy(true);
    const { ok, j } = await postCue({ action: 'run', id: next.id });
    say(ok ? `✅ ${j.result}` : `❌ ${j.result || j.error || 'Δεν έγινε'}`, !ok);
    setNextBusy(false); loadCues(); loadPolls(); loadAnn();
  }

  // 🏷 Τι είδους παιχνίδι είναι (για να ξεχωρίζουν)
  const gameType = (c: any) => {
    const mode = c?.payload?.mode;
    if (c?.payload?.hunt_start) return { icon: '🔍', label: 'ΚΥΝΗΓΙ ΘΗΣΑΥΡΟΥ', how: `${c.payload?.clues || ''} στοιχεία στον αέρα → ψάχνουν το Golden Sticker στα μαγαζιά`, color: '#ca8a04' };
    if (c?.kind === 'poll_start') return { icon: '🗳', label: 'ΨΗΦΟΦΟΡΙΑ', how: 'ψηφίζουν μέσα στην εφαρμογή', color: '#3b82f6' };
    if (c?.kind === 'moment_start') return { icon: '🎁', label: 'ΠΕΦΤΕΙ ΔΩΡΟ', how: `οι πρώτοι ${c.payload?.max_claims || ''} κερδίζουν σε ${c.payload?.minutes || 3}′`, color: '#f59e0b' };
    if (c?.kind === 'form_open') {
      const how = mode === 'quiz' ? 'διαλέγουν απάντηση → κλήρωση στους σωστούς' : mode === 'word' ? 'γράφουν τη λέξη → κλήρωση στους σωστούς' : mode === 'number' ? 'γράφουν αριθμό → κερδίζει ο πιο κοντινός' : 'γράφουν όνομα → κλήρωση';
      return { icon: '📝', label: mode === 'quiz' ? 'ΚΟΥΙΖ (ΦΟΡΜΑ)' : 'ΦΟΡΜΑ + ΚΛΗΡΩΣΗ', how, color: '#a855f7' };
    }
    return { icon: '🎮', label: 'ΠΑΙΧΝΙΔΙ', how: '', color: C.dim };
  };
  const slotGames = useMemo(() => {
    const out: { n: number; cue: any }[] = [];
    for (const n of slotNums) {
      const c = cues.find((x: any) => x.slot === n && (['poll_start', 'form_open', 'moment_start'].includes(x.kind) || (x.kind === 'note' && x.payload?.hunt_start)));
      if (c) out.push({ n, cue: c });
    }
    return out;
  }, [cues, slotNums]);
  const slotPollIds = new Set(slotGames.filter((g) => g.cue.kind === 'poll_start').map((g) => Number(g.cue.payload?.poll_id)));
  async function startSlotGame(c: any) {
    const t = gameType(c);
    if (c.status === 'done' && !editor) { say('Αυτό το παιχνίδι έχει ήδη παιχτεί.', true); return; }
    if (!(await ask(`⚠️ ΖΩΝΤΑΝΑ στην εφαρμογή (ΟΧΙ δοκιμή):\n\n${t.icon} ${t.label}\n${c.payload?.game || ''}${c.sponsor_name ? ` · από ${c.sponsor_name}` : ''}\n\nΓια δοκιμή: 🧩 Φτιάξε → 🧪`))) return;
    const { ok, j } = await postCue({ action: 'run', id: c.id, again: c.status !== 'pending' });
    say(ok ? `✅ ${j.result}` : `❌ ${j.result || j.error || 'Δεν έγινε'}`, !ok);
    loadCues(); loadPolls(); loadAnn();
  }

  const [manualOpen, setManualOpen] = useState(false);
  useEffect(() => { if (editor) setManualOpen(true); }, [editor]);

  // 🗂 Tabs: θυμάται πού ήσουν (και μετά από ανανέωση της σελίδας)
  const [tab, setTabS] = useState<TabKey>('live');
  useEffect(() => { const h = window.location.hash.replace('#', ''); if (TABS.some((x) => x.k === h)) setTabS(h as TabKey); }, []);
  const setTab = (t: TabKey) => { setTabS(t); try { window.history.replaceState(null, '', '#' + t); } catch {} window.scrollTo(0, 0); };
  // 📊 Στατιστικά παιχνιδιών + κατάσταση chat (μόνο ανάγνωση)
  const [gstats, setGstats] = useState<{ slots: Record<number, { participants: number; pushSent: number; clicks: number; kind: string }>; chat: { open: boolean; auto: boolean; slow: number; last10: number } } | null>(null);
  const loadStats = useCallback(async () => {
    try { const r = await fetch('/api/lefki/cues?stats=1', { credentials: 'same-origin', cache: 'no-store' }); if (r.ok) setGstats(await r.json()); } catch {}
  }, []);
  useEffect(() => { if (tab === 'live' || tab === 'build') return; loadStats(); const t = setInterval(loadStats, 20000); return () => clearInterval(t); }, [tab, loadStats]);

  const live = track?.source === 'live';
  const health = !track ? 'wait' : !track.ok ? 'bad' : live ? 'ok' : 'warn';
  const clock = new Date(now).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const fmtIn = (s: number) => { const a = Math.abs(s); const h = Math.floor(a / 3600), m = Math.floor((a % 3600) / 60), x = a % 60; return `${h ? h + 'ω ' : ''}${m}′ ${String(x).padStart(2, '0')}″`; };
  const ready = polls.filter((p) => !p.is_active);
  const planned = presets.filter((p) => p.kind === 'planned');
  const emergency = presets.filter((p) => p.kind === 'emergency');
  const sayOnAir = next?.kind === 'note' ? next.payload?.text : null;
  const liveGame = !!active || !!moment || gameForms.length > 0;
  const alertNow = !!next && nextIn !== null && ((!auto && nextIn <= 60) || (!!sayOnAir && nextIn <= 120));

  return (
    <>
    <main style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: 'var(--font-inter), system-ui, sans-serif', overflowX: 'hidden' }}>
      {/* Κεφαλίδα */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, background: 'rgba(248,250,252,0.92)', backdropFilter: 'blur(8px)', borderBottom: `1px solid ${C.line}`, padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ fontWeight: 900, fontSize: 20 }}>🤍 Λευκή Νύχτα <span style={{ color: C.red }}>REDIE 969</span></div>
        <div style={{ flex: 1 }} />
        <div style={{ fontSize: 26, fontWeight: 900 }}>{clock}</div>
        <div style={{ color: C.dim, fontSize: 13 }}>{me}</div>
        <a href="/logout" style={{ color: C.dim, fontSize: 13 }}>Έξοδος</a>
        <div style={{ flexBasis: '100%', display: 'flex', gap: 8, overflowX: 'auto' }}>
          {TABS.filter((x) => editor || x.k !== 'build').map((x) => {
            const on = tab === x.k;
            const dot = (x.k === 'live' && !on && alertNow) || (x.k === 'games' && liveGame);
            return (
              <button key={x.k} onClick={() => setTab(x.k)} style={{ padding: '10px 16px', borderRadius: 12, border: `2px solid ${on ? C.text : C.line}`, background: on ? C.text : C.card, color: on ? 'white' : C.text, fontWeight: 900, fontSize: 15, cursor: 'pointer', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 }}>
                {x.label}{dot && <span style={{ width: 10, height: 10, borderRadius: 99, background: C.red, animation: 'lkpulse 1s infinite' }} />}
              </button>
            );
          })}
        </div>
      </div>

      <style>{`
        .lk-tabgrid{display:grid;grid-template-columns:minmax(340px,1fr) minmax(0,1.35fr);gap:14px;padding:14px 14px 120px;align-items:start;box-sizing:border-box}
        .lk-stack{display:flex;flex-direction:column;gap:14px;min-width:0}
        @media (max-width:1100px){.lk-tabgrid{grid-template-columns:minmax(0,1fr)}}
        @keyframes lkpulse{0%,100%{opacity:1}50%{opacity:.35}}
      `}</style>

      {/* ⏰ Ειδοποίηση όταν ο χειριστής είναι σε άλλο tab και έρχεται η ώρα για κάτι */}
      {tab !== 'live' && alertNow && (
        <button onClick={() => setTab('live')} style={{ display: 'block', width: 'calc(100% - 28px)', margin: '14px 14px 0', padding: '14px 16px', borderRadius: 14, border: `2px solid ${C.amber}`, background: '#fffbeb', color: '#92400e', fontWeight: 900, fontSize: 17, textAlign: 'left', cursor: 'pointer', animation: 'lkpulse 1.4s infinite' }}>
          ⏰ {nextIn !== null && nextIn > 0 ? `Σε ${fmtIn(nextIn)}` : 'ΤΩΡΑ'}: {next ? (next.label || KIND[next.kind]?.name) : ''} · πάτα εδώ για το 🔴 Live
        </button>
      )}

      {tab === 'live' && (
        <div className="lk-tabgrid">
          <div className="lk-stack">
        {/* 1. Κατάσταση */}
        <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 14, background: health === 'ok' ? '#ecfdf5' : health === 'warn' ? '#fffbeb' : health === 'bad' ? '#fef2f2' : C.card, borderColor: health === 'ok' ? C.green : health === 'warn' ? C.amber : health === 'bad' ? C.red : C.line }}>
          <div style={{ fontSize: 34 }}>{health === 'ok' ? '✅' : health === 'warn' ? '⚠️' : health === 'bad' ? '❌' : '…'}</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 20, fontWeight: 900 }}>
              {health === 'ok' ? 'Όλα δουλεύουν' : health === 'warn' ? 'Παίζει, αλλά ΟΧΙ από το studio' : health === 'bad' ? 'Ο σταθμός δεν απαντά' : 'Έλεγχος…'}
            </div>
            <div style={{ color: C.dim, fontSize: 14 }}>
              {health === 'warn' ? 'Ακούγεται η αυτόματη λίστα του Radio.co. Πάρε τηλέφωνο τον Σκεύο. · ' : health === 'bad' ? 'Πάρε τηλέφωνο τον Σκεύο. · ' : ''}
              {listeners !== null ? `🎧 ${listeners} στην εφαρμογή · ` : ''}{auto ? '🤖 Όλα γίνονται αυτόματα' : '✋ Το πρόγραμμα το πατάς εσύ'}
            </div>
            {track?.title && <div style={{ color: C.dim, fontSize: 13, marginTop: 2 }}>🎵 {track.title}</div>}
          </div>
        </div>

        {/* 2. Τώρα γίνεται */}
        <div style={{ ...card, borderColor: active || moment || gameForms.length ? C.green : C.line }}>
          <div style={{ color: C.dim, fontSize: 13, fontWeight: 700 }}>ΤΩΡΑ ΓΙΝΕΤΑΙ</div>
          {gameForms.map((f) => {
            const open: any = cues.filter((c: any) => c.kind === 'form_open' && c.status === 'done' && c.done_at && Number(c.payload?.form_id) === f.id).sort((a: any, b: any) => +new Date(b.done_at) - +new Date(a.done_at))[0];
            const close: any = open ? cues.find((c: any) => c.kind === 'form_close' && c.slot === open.slot) : null;
            const planned = open && close ? Math.round((new Date(close.at).getTime() - new Date(open.at).getTime()) / 60000) : 10;
            const lim = open ? new Date(open.done_at).getTime() + (Math.min(30, Math.max(3, planned || 10)) + 5) * 60000 : null;
            return (
              <div key={f.id} style={{ marginTop: 4, marginBottom: 14 }}>
                <div style={{ fontSize: 20, fontWeight: 800 }}>📝 {f.title}</div>
                <div style={{ color: C.dim, marginTop: 4 }}>
                  Ανοιχτό στην εφαρμογή{open ? ` από ${hhmm(open.done_at)}` : ''}{lim ? ` · κλείνει μόνο του το αργότερο ${hhmm(new Date(lim).toISOString())}` : ' · άνοιξε από τη σελίδα Φόρμες'}
                </div>
                <button onClick={async () => { if (await ask(`Κλείνω ΜΟΝΟ το παιχνίδι «${f.title}» στην εφαρμογή;`)) stopGameForm(f.id); }} style={btn('#fee2e2', { width: '100%', marginTop: 10, fontSize: 17, padding: '14px', border: `2px solid ${C.red}` })}>
                  ⏹ Κλείσε αυτό το παιχνίδι
                </button>
              </div>
            );
          })}
          {moment && (
            <div style={{ marginTop: 4, marginBottom: active ? 14 : 0 }}>
              <div style={{ fontSize: 20, fontWeight: 800 }}>🎁 {moment.title}{moment.sponsor_name ? ` · από ${moment.sponsor_name}` : ''}</div>
              <div style={{ color: C.dim, marginTop: 4 }}>
                Λήγει σε {mmss(Math.max(0, Math.round((new Date(moment.end_at).getTime() - now) / 1000)))} · το πήραν {moment.claims_count || 0}{moment.max_claims ? ` από ${moment.max_claims}` : ''}
              </div>
              <button onClick={async () => { if (await ask(`Σταματάω ΜΟΝΟ το δώρο «${moment.title}»;`)) stopMoment(); }} style={btn('#fee2e2', { width: '100%', marginTop: 10, fontSize: 17, padding: '14px', border: `2px solid ${C.red}` })}>
                ⏹ Σταμάτα μόνο το δώρο
              </button>
            </div>
          )}
          {!active ? (
            !moment && !gameForms.length && <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>🎶 Μουσική</div>
          ) : (
            <>
              <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>🎮 {active.question}{active.sponsor_name ? ` · από ${active.sponsor_name}` : ''}</div>
              <div style={{ color: C.dim, marginTop: 4 }}>
                {activeLeft !== null ? (activeLeft > 0 ? `Τελειώνει σε ${mmss(activeLeft)}` : 'Έληξε ο χρόνος') : 'Χωρίς χρόνο'} · {totalVotes} ψήφοι
              </div>
              <div style={{ marginTop: 10 }}>
                {optionsOf(active).map((o) => {
                  const v = votes[o.i] || 0;
                  const pct = totalVotes ? Math.round((v / totalVotes) * 100) : 0;
                  const lead = totalVotes > 0 && v === Math.max(...Object.values(votes));
                  return (
                    <div key={o.i} style={{ marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: 3 }}>
                        <span>{lead ? '🏆 ' : ''}{o.t}</span><span>{v} · {pct}%</span>
                      </div>
                      <div style={{ height: 10, borderRadius: 999, background: '#f9fafb', overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: lead ? C.green : C.blue, transition: 'width .4s' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <button onClick={async () => { if (await ask(`Σταματάω ΜΟΝΟ το παιχνίδι «${active.question}»;\nΗ ανακοίνωση και το πρόγραμμα μένουν όπως είναι.`)) stopPoll(active); }} style={btn('#fee2e2', { width: '100%', marginTop: 10, fontSize: 17, padding: '14px', border: `2px solid ${C.red}` })}>
                ⏹ Σταμάτα μόνο το παιχνίδι
              </button>
            </>
          )}
        </div>

        {/* 🎟 Κλήρωση */}
        {raffle && raffle.formId > 0 && <Raffle key={raffle.formId + raffle.openedAt} g={raffle} say={say} ask={ask} />}

        {/* 2β. Επόμενο παιχνίδι (πατάς → πλήρης αναφορά) */}
        <div onClick={() => (nextGame as any)?.slot && setSheetSlot((nextGame as any).slot)} style={{ ...card, cursor: (nextGame as any)?.slot ? 'pointer' : 'default', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', borderColor: nextGameIn !== null && nextGameIn <= 15 * 60 ? C.amber : C.line }}>
          <div style={{ fontSize: 30 }}>🎮</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: C.dim, fontSize: 13, fontWeight: 700 }}>ΕΠΟΜΕΝΟ ΠΑΙΧΝΙΔΙ</div>
            {nextGame ? (
              <>
                <div style={{ fontSize: 19, fontWeight: 800 }}>{gameName(nextGame)}</div>
                <div style={{ color: C.dim }}>{dayLabelShort(nextGame.at, now)}</div>
              </>
            ) : (
              <div style={{ fontSize: 17, fontWeight: 700, color: C.dim }}>Δεν έχει άλλο παιχνίδι απόψε</div>
            )}
          </div>
          {nextGame && (
            <div style={{ textAlign: 'center', minWidth: 110 }}>
              <div style={{ fontSize: 30, fontWeight: 900 }}>{hhmm(nextGame.at)}</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: nextGameIn !== null && nextGameIn <= 15 * 60 ? C.amber : C.dim }}>
                {nextGameIn !== null && nextGameIn > 0 ? `σε ${fmtIn(nextGameIn)}` : 'ΤΩΡΑ'}
              </div>
            </div>
          )}
        </div>

        {/* 3. Μετά */}
        <div style={{ ...card, borderColor: next && nextIn !== null && nextIn <= 0 ? C.amber : C.line }}>
          {!next ? (
            <div style={{ color: C.dim }}>{cues.length ? '🏁 Το πρόγραμμα της βραδιάς τελείωσε.' : 'Δεν υπάρχει ακόμα πρόγραμμα βραδιάς.'}</div>
          ) : (
            <>
              <div style={{ color: C.dim, fontSize: 13, fontWeight: 700 }}>
                ΜΕΤΑ, ΣΤΙΣ {hhmm(next.at)} · {nextIn !== null && nextIn > 0 ? `σε ${fmtIn(nextIn)}` : 'ΤΩΡΑ'}
              </div>
              <div style={{ fontSize: 19, fontWeight: 800, marginTop: 2 }}>{KIND[next.kind]?.icon} {next.label || KIND[next.kind]?.name}</div>
              {sayOnAir ? (
                <div style={{ marginTop: 8, padding: 12, borderRadius: 12, background: '#fffbeb', color: '#92400e', fontWeight: 700, fontSize: 16 }}>🎙️ {sayOnAir}</div>
              ) : (
                <div style={{ color: C.dim, marginTop: 4 }}>{describe(next, polls, [])}</div>
              )}
              {next.status === 'failed' && <div style={{ color: C.red, fontWeight: 700, marginTop: 6 }}>❌ {next.result}</div>}
              {needsFix(next) && <div style={{ color: C.amber, fontWeight: 700, marginTop: 6 }}>⚠️ Δεν είναι έτοιμο ακόμα, το κανονίζει ο Σκεύος</div>}
              {!auto && (nextIn !== null && nextIn > EARLY_S ? (
                <div style={{ marginTop: 12, padding: 14, borderRadius: 12, background: '#f9fafb', color: C.dim, textAlign: 'center', fontWeight: 700 }}>
                  Το κουμπί ανοίγει 10′ πριν την ώρα του
                </div>
              ) : (
                <button onClick={runNext} disabled={nextBusy} style={btn(nextIn !== null && nextIn <= 0 ? C.green : '#16a34a', { width: '100%', marginTop: 12, fontSize: 20, padding: '18px' })}>
                  {nextBusy ? 'Γίνεται…' : '▶ Πάτα τώρα'}
                </button>
              ))}
              {auto && <div style={{ color: C.dim, fontSize: 13, marginTop: 8 }}>🤖 Θα γίνει μόνο του στην ώρα του. Δεν χρειάζεται να πατήσεις τίποτα.</div>}
            </>
          )}
        </div>

          </div>
          <div className="lk-stack">
            <Rundown now={now} polls={polls} fx={[]} say={say} ask={ask} cues={cues} auto={auto} owner={owner} reload={loadCues} editor={editor} windowMin={60} />
          </div>
        </div>
      )}

      {tab === 'games' && (
        <div className="lk-tabgrid">
          <div className="lk-stack">
            {gstats && (
              <div style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10, textAlign: 'center' }}>
                {[['👥', 'συμμετοχές', Object.values(gstats.slots).reduce((a, x) => a + x.participants, 0)], ['🔔', 'push στάλθηκαν', Object.values(gstats.slots).reduce((a, x) => a + x.pushSent, 0)], ['🔗', 'κλικ σε χορηγούς', Object.values(gstats.slots).reduce((a, x) => a + x.clicks, 0)]].map(([i, l, n]) => (
                  <div key={String(l)}><div style={{ fontSize: 26, fontWeight: 900 }}>{i} {Number(n).toLocaleString('el-GR')}</div><div style={{ color: C.dim, fontSize: 12, fontWeight: 700 }}>{l}</div></div>
                ))}
              </div>
            )}
        {/* 2γ. Όλα τα παιχνίδια: πατάς πάνω → ποιος χορηγός, πού φαίνεται, τι έγινε */}
        {slots.length === 0 ? <div style={card}><div style={{ color: C.dim }}>Δεν έχουν φτιαχτεί ακόμα παιχνίδια.</div></div> : (
          <div style={card}>
            <div style={{ color: C.dim, fontSize: 13, fontWeight: 700, marginBottom: 8 }}>🎮 ΤΑ ΠΑΙΧΝΙΔΙΑ ΤΗΣ ΒΡΑΔΙΑΣ · πάτα πάνω για πλήρη αναφορά · 👥 συμμετοχές · 🔔 push · 🔗 κλικ χορηγού</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {slots.map((g) => {
                const rows = cues.filter((c: any) => c.slot === g.n);
                const done = rows.filter((c) => c.status === 'done').length;
                const failed = rows.some((c) => c.status === 'failed');
                const sp = g.sponsorId ? sponsors.find((x) => x.id === g.sponsorId) : null;
                const icon = failed ? '❌' : done === rows.length ? '✅' : done > 0 ? '⏳' : '⚪';
                return (
                  <button key={g.n} onClick={() => setSheetSlot(g.n)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: `1px solid ${failed ? C.red : C.line}`, background: 'transparent', color: C.text, cursor: 'pointer' }}>
                    <span style={{ fontSize: 18 }}>{icon}</span>
                    <span style={{ fontWeight: 900, width: 48 }}>{hhmm(g.at)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontWeight: 800 }}>{g.name}</span>
                      <span style={{ color: isFinalSlot(g.n) ? C.dim : sp ? C.dim : C.amber, fontSize: 13 }}> · {isFinalSlot(g.n) ? 'όλοι οι χορηγοί' : sp ? sp.name : '⚠️ χωρίς χορηγό'}</span>
                    </span>
                    {(() => { const st = gstats?.slots?.[g.n]; return st ? (
                      <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <span style={pill('#ede9fe', '#5b21b6')}>👥 {st.participants}</span>
                        {st.pushSent > 0 && <span style={pill('#dbeafe', '#1e40af')}>🔔 {st.pushSent}</span>}
                        {st.clicks > 0 && <span style={pill('#dcfce7', '#166534')}>🔗 {st.clicks}</span>}
                      </span>) : null; })()}
                    <span style={{ color: C.dim, fontSize: 13, fontWeight: 800 }}>{done}/{rows.length} ›</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

            <PlanList slots={slots as any} sponsors={sponsors as any} editor={editor} openSlot={(n) => setSheetSlot(n)} hhmm={hhmm} />
          </div>
          <div className="lk-stack">
            {!manualOpen ? <button onClick={() => setManualOpen(true)} style={btn('#f3f4f6', { width: '100%' })}>🔧 Χειροκίνητος έλεγχος (μόνο αν σου το πει ο Σκεύος)</button> : (
              <>
            {/* Έτοιμα παιχνίδια */}
            <div style={card}>
              <h2 style={h2}>📋 Έτοιμα παιχνίδια</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                <span style={{ color: C.dim, fontSize: 13, fontWeight: 700 }}>Διάρκεια:</span>
                {MINUTES.map((m) => (
                  <button key={m} onClick={() => setMinutes(m)} style={btn(minutes === m ? C.blue : '#f3f4f6', { padding: '6px 12px', fontSize: 13 })}>{m}′</button>
                ))}
                <button onClick={() => setMinutes(0)} style={btn(minutes === 0 ? C.blue : '#f3f4f6', { padding: '6px 12px', fontSize: 13 })}>χωρίς χρόνο</button>
              </div>
              <div style={{ color: C.dim, fontSize: 12, marginTop: -6, marginBottom: 10 }}>Η διάρκεια ισχύει για τις 🗳 ψηφοφορίες. Οι 📝 φόρμες και το 🎁 δώρο έχουν τον δικό τους χρόνο.</div>
              {slotGames.length > 0 && (
                <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
                  {slotGames.map(({ n, cue: c }) => {
                    const t = gameType(c);
                    return (
                      <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, background: '#f9fafb', border: `1px solid ${C.line}`, borderLeft: `5px solid ${t.color}` }}>
                        <button onClick={() => startSlotGame(c)} style={btn(c.status === 'done' ? '#e5e7eb' : C.green, { padding: '10px 14px' })}>{c.status === 'done' ? '✓' : '▶'}</button>
                        <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setSheetSlot(n)}>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 11, fontWeight: 900, color: 'white', background: t.color, borderRadius: 999, padding: '2px 8px' }}>{t.icon} {t.label}</span>
                            <span style={{ color: C.dim, fontSize: 12, fontWeight: 800 }}>{hhmm(c.at)}</span>
                          </div>
                          <div style={{ fontWeight: 800, marginTop: 2 }}>{c.payload?.game || 'Παιχνίδι'}{c.sponsor_name ? <span style={{ color: C.dim, fontWeight: 600 }}> · από {c.sponsor_name}</span> : null}</div>
                          <div style={{ color: C.dim, fontSize: 12 }}>{t.how}{c.status === 'done' ? ' · ✅ παίχτηκε' : ''}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {ready.filter((p) => !slotPollIds.has(p.id)).length > 0 && <div style={{ color: C.dim, fontSize: 12, fontWeight: 800, margin: '4px 0 6px' }}>ΑΛΛΕΣ ΨΗΦΟΦΟΡΙΕΣ</div>}
              <div style={{ display: 'grid', gap: 8 }}>
                {ready.filter((p) => !slotPollIds.has(p.id)).map((p) => (
                  <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, background: '#f9fafb', border: `1px solid ${C.line}` }}>
                    <button onClick={() => startPoll(p)} style={btn(C.green, { padding: '10px 14px' })}>▶</button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: 11, fontWeight: 900, color: 'white', background: '#3b82f6', borderRadius: 999, padding: '2px 8px' }}>🗳 ΨΗΦΟΦΟΡΙΑ</span>
                      <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2 }}>{p.question}</div>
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
              <button onClick={createPoll} style={btn(C.blue, { width: '100%' })}>💾 Αποθήκευση στα έτοιμα</button>
            </div>

              </>
            )}
            {/* Χορηγοί βραδιάς: μόνο owner/admin */}
            {editor && (
              <div style={card}>
                <h2 style={h2}>🤝 Χορηγοί βραδιάς</h2>
                <div style={{ color: C.dim, fontSize: 13, marginBottom: 10 }}>
                  Βάλε χορηγό σε κάθε παιχνίδι: το όνομά του μπαίνει μόνο του στο push, στα λόγια του παρουσιαστή, στο κουμπί μέσα στο παιχνίδι και στο chat.
                </div>
                <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
                  {slots.map((sl) => (
                    <div key={sl.n} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: 10, borderRadius: 12, background: '#f9fafb', border: `1px solid ${!isFinalSlot(sl.n) && !sl.sponsorId ? C.amber : C.line}` }}>
                      <div style={{ fontWeight: 900, width: 54 }}>{hhmm(sl.at)}</div>
                      <div style={{ flex: 1, minWidth: 160, fontWeight: 700 }}>{sl.name}</div>
                      {isFinalSlot(sl.n) ? (
                        <div style={{ color: C.dim, fontWeight: 700 }}>Όλοι οι χορηγοί μαζί</div>
                      ) : (
                        <select value={sl.sponsorId ?? ''} onChange={(e) => assignSlot(sl.n, e.target.value)} style={{ ...input, width: 'auto', minWidth: 200, padding: '8px 10px' }}>
                          <option value="">⚠️ Χωρίς χορηγό</option>
                          {sponsors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
                <div style={{ color: C.dim, fontSize: 12, fontWeight: 800, marginBottom: 6 }}>ΛΙΣΤΑ ΧΟΡΗΓΩΝ</div>
                {sponsors.length === 0 && <div style={{ color: C.dim, marginBottom: 8 }}>Δεν έχεις βάλει ακόμα χορηγούς.</div>}
                <div style={{ display: 'grid', gap: 6 }}>
                  {sponsors.map((x) => (
                    <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.line}` }}>
                      <div style={{ flex: 1, minWidth: 160 }}>
                        <div style={{ fontWeight: 800 }}>{x.name}</div>
                        <div style={{ color: C.dim, fontSize: 12 }}>{[x.prize ? `🎁 ${x.prize}` : null, x.link_url ? '🔗 έχει σύνδεσμο' : '⚠️ χωρίς σύνδεσμο'].filter(Boolean).join(' · ')}</div>
                      </div>
                      <a href={`/lefki/report/${x.id}`} style={{ ...btn('#f3f4f6', { padding: '6px 10px', fontSize: 13 }), textDecoration: 'none' }}>📄 Αναφορά</a>
                      <button onClick={() => setSpEdit({ ...EMPTY_SP, ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v ?? ''])) } as any)} style={btn('#f3f4f6', { padding: '6px 10px' })}>✏️</button>
                      <button onClick={() => deleteSponsor(x)} style={btn('#f3f4f6', { padding: '6px 10px' })}>🗑</button>
                    </div>
                  ))}
                </div>
                {!spEdit ? (
                  <button onClick={() => setSpEdit({ ...EMPTY_SP })} style={btn(C.blue, { marginTop: 10 })}>➕ Νέος χορηγός</button>
                ) : (
                  <div style={{ marginTop: 10, padding: 12, borderRadius: 12, border: `1px solid ${C.line}`, display: 'grid', gap: 8 }}>
                    <div style={{ fontWeight: 800 }}>{spEdit.id ? '✏️ Αλλαγή χορηγού' : '➕ Νέος χορηγός'}</div>
                    <input style={input} placeholder="Όνομα όπως θα ακούγεται (π.χ. Κάβα Αιγαίον)" value={spEdit.name} onChange={(e) => setSpEdit({ ...spEdit, name: e.target.value })} />
                    <input style={input} placeholder="Δώρο (π.χ. 10 κουπόνια καφέ)" value={spEdit.prize} onChange={(e) => setSpEdit({ ...spEdit, prize: e.target.value })} />
                    <input style={input} placeholder="Σύνδεσμος μαγαζιού: Instagram ή χάρτης (https://…)" value={spEdit.link_url} onChange={(e) => setSpEdit({ ...spEdit, link_url: e.target.value })} />
                    <input style={input} placeholder="Λογότυπο: σύνδεσμος εικόνας (https://…) (προαιρ.)" value={spEdit.logo_url} onChange={(e) => setSpEdit({ ...spEdit, logo_url: e.target.value })} />
                    <input style={input} placeholder="Μήνυμα στο chat (προαιρ.) π.χ. 🎁 Το παιχνίδι είναι προσφορά της Κάβας Αιγαίον!" value={spEdit.chat_text} onChange={(e) => setSpEdit({ ...spEdit, chat_text: e.target.value })} />
                    <textarea style={{ ...input, minHeight: 60 }} placeholder="Φράση για τον παρουσιαστή (προαιρ.)" value={spEdit.air_line} onChange={(e) => setSpEdit({ ...spEdit, air_line: e.target.value })} />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={saveSponsor} style={btn(C.blue, { flex: 1 })}>💾 Αποθήκευση</button>
                      <button onClick={() => setSpEdit(null)} style={btn('#e5e7eb', { flex: 1 })}>Άκυρο</button>
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      )}

      {tab === 'push' && (
        <div className="lk-tabgrid">
          <div className="lk-stack">
            {!manualOpen ? <button onClick={() => setManualOpen(true)} style={btn('#f3f4f6', { width: '100%' })}>🔧 Χειροκίνητος έλεγχος (μόνο αν σου το πει ο Σκεύος)</button> : (
              <>
            {/* Ειδοποιήσεις */}
            <div id="push" style={card}>
              <h2 style={h2}>🔔 Ειδοποίηση σε όλα τα κινητά</h2>
              {planned.length > 0 && <div style={{ color: C.dim, fontSize: 12, fontWeight: 800, margin: '4px 0 6px' }}>ΕΤΟΙΜΕΣ</div>}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                {planned.map((p) => (
                  <span key={p.id} style={{ display: 'inline-flex', gap: 2 }}>
                    <button onClick={() => usePreset(p)} style={btn('#f3f4f6', { fontSize: 13, padding: '8px 12px' })}>{p.label}{hasBlank(fillSp(p.title + ' ' + p.body, currentSponsor(), sponsors)) ? ' ⚠️' : ''}</button>
                    {editor && <button onClick={() => deletePreset(p)} title="Σβήσιμο" style={btn('#f3f4f6', { fontSize: 12, padding: '8px 8px' })}>🗑</button>}
                  </span>
                ))}
              </div>
              {emergency.length > 0 && <div style={{ color: C.amber, fontSize: 12, fontWeight: 800, margin: '8px 0 6px' }}>ΕΚΤΑΚΤΕΣ</div>}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {emergency.map((p) => (
                  <span key={p.id} style={{ display: 'inline-flex', gap: 2 }}>
                    <button onClick={() => usePreset(p)} style={btn('#fef3c7', { fontSize: 13, padding: '8px 12px' })}>{p.label}</button>
                    {editor && <button onClick={() => deletePreset(p)} title="Σβήσιμο" style={btn('#fef3c7', { fontSize: 12, padding: '8px 8px' })}>🗑</button>}
                  </span>
                ))}
              </div>
              <input style={{ ...input, marginBottom: 8 }} placeholder="Τίτλος" value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} maxLength={60} />
              <textarea style={{ ...input, minHeight: 80, marginBottom: 10, resize: 'vertical' }} placeholder="Μήνυμα" value={pushBody} onChange={(e) => setPushBody(e.target.value)} maxLength={180} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                {AREAS.map((a) => (
                  <button key={a.k} onClick={() => setPushArea(a.k)} style={btn(pushArea === a.k ? C.blue : '#f3f4f6', { padding: '6px 10px', fontSize: 13 })}>
                    {a.label}{areaCounts ? ` · ${areaCounts[a.k]}` : ''}
                  </button>
                ))}
              </div>
              {!pushConfirm ? (
                <button
                  disabled={!pushTitle.trim() || !pushBody.trim() || lockLeft > 0}
                  onClick={() => setPushConfirm(true)}
                  style={btn(lockLeft > 0 || !pushTitle.trim() || !pushBody.trim() ? '#e5e7eb' : C.red, { width: '100%' })}
                >
                  {lockLeft > 0 ? `Περίμενε ${lockLeft}″ για την επόμενη` : `🚀 Αποστολή${areaCounts ? ` σε ${areaCounts[pushArea]} κινητά` : ''}`}
                </button>
              ) : (
                <div style={{ background: '#fef2f2', border: `1px solid ${C.red}`, borderRadius: 12, padding: 12 }}>
                  <div style={{ fontWeight: 800, marginBottom: 6 }}>Σίγουρα; Θα το πάρουν {pushArea === 'all' ? 'ΟΛΑ τα κινητά' : pushArea === 'kalymnos_only' ? 'μόνο τα κινητά της Καλύμνου' : 'τα κινητά της Καλύμνου (+ όσα δεν ξέρουμε πού είναι)'}{areaCounts ? ` (${areaCounts[pushArea]})` : ''}:</div>
                  <div style={{ fontWeight: 800 }}>{pushTitle}</div>
                  <div style={{ color: C.dim, marginBottom: 10 }}>{pushBody}</div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button disabled={pushBusy} onClick={sendPush} style={btn(C.red, { flex: 1 })}>{pushBusy ? 'Στέλνω…' : '✅ ΝΑΙ, στείλε'}</button>
                    <button disabled={pushBusy} onClick={() => setPushConfirm(false)} style={btn('#e5e7eb', { flex: 1 })}>Άκυρο</button>
                  </div>
                </div>
              )}
              {editor && (
                !newPreset ? (
                  <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                    <button onClick={() => setNewPreset({ kind: 'planned', title: pushTitle, body: pushBody })} style={btn('#f3f4f6', { fontSize: 13 })}>➕ Νέα έτοιμη</button>
                    <button onClick={() => setNewPreset({ kind: 'emergency', title: pushTitle, body: pushBody })} style={btn('#fef3c7', { fontSize: 13 })}>➕ Νέα έκτακτη</button>
                  </div>
                ) : (
                  <div style={{ marginTop: 10, padding: 12, borderRadius: 12, border: `1px solid ${C.line}`, display: 'grid', gap: 8 }}>
                    <div style={{ fontWeight: 800 }}>{newPreset.kind === 'emergency' ? '➕ Νέα έκτακτη ειδοποίηση' : '➕ Νέα έτοιμη ειδοποίηση'}</div>
                    <input style={input} placeholder="Τίτλος" value={newPreset.title} onChange={(e) => setNewPreset({ ...newPreset, title: e.target.value })} maxLength={60} />
                    <textarea style={{ ...input, minHeight: 70 }} placeholder="Μήνυμα" value={newPreset.body} onChange={(e) => setNewPreset({ ...newPreset, body: e.target.value })} maxLength={180} />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={savePreset} style={btn(C.blue, { flex: 1 })}>💾 Αποθήκευση</button>
                      <button onClick={() => setNewPreset(null)} style={btn('#e5e7eb', { flex: 1 })}>Άκυρο</button>
                    </div>
                  </div>
                )
              )}
            </div>

            {/* Παιχνίδι που τρέχει: κουμπιά */}
            {active && (
              <div style={{ ...card, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ flex: 1, fontWeight: 800 }}>🎮 Τρέχει: {active.question}</div>
                <button onClick={() => stopPoll(active)} style={btn(C.red)}>⏹ Τέλος παιχνιδιού</button>
                <button onClick={() => pushForPoll(active)} style={btn(C.blue)}>📣 Ειδοποίηση για αυτό</button>
              </div>
            )}

            {/* Ανακοίνωση */}
            <div style={card}>
              <h2 style={h2}>📢 Ανακοίνωση μέσα στην εφαρμογή</h2>
              <textarea style={{ ...input, minHeight: 70, marginBottom: 10, resize: 'vertical' }} placeholder="π.χ. 🤍 Λευκή Νύχτα: ο REDIE 969 παίζει σε όλη την Κάλυμνο!" value={ann} onChange={(e) => setAnn(e.target.value)} maxLength={160} />
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => saveAnn(true)} disabled={!ann.trim()} style={btn(ann.trim() ? C.green : '#e5e7eb', { flex: 1 })}>{annOn ? '🔁 Ενημέρωση' : '👁 Εμφάνιση'}</button>
                <button onClick={() => saveAnn(false)} disabled={!annOn} style={btn(annOn ? C.red : '#e5e7eb', { flex: 1 })}>🙈 Απόκρυψη</button>
              </div>
              <div style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>{annOn ? '● Φαίνεται τώρα στην εφαρμογή' : 'Κρυμμένη'}</div>
            </div>

              </>
            )}
          </div>
          <div className="lk-stack">
            <div style={card}>
              <h2 style={h2}>💬 Chat εφαρμογής</h2>
              {!gstats ? <div style={{ color: C.dim }}>Έλεγχος…</div> : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, background: gstats.chat.open ? '#ecfdf5' : '#f9fafb', border: `1px solid ${gstats.chat.open ? C.green : C.line}` }}>
                    <div style={{ fontSize: 30 }}>{gstats.chat.open ? '🟢' : '⚪'}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 18, fontWeight: 900 }}>{gstats.chat.open ? 'Ανοιχτό' : 'Κλειστό'}{gstats.chat.slow ? ` · ⏳ ένα μήνυμα ανά ${gstats.chat.slow}″` : ''}</div>
                      <div style={{ color: C.dim, fontSize: 14 }}>{gstats.chat.auto ? '🤖 Ανοίγει/κλείνει μόνο του με τις εκπομπές' : '📌 Μένει όπως είναι (πρόγραμμα βραδιάς)'} · ✍️ {gstats.chat.last10} μηνύματα τα τελευταία 10′</div>
                    </div>
                  </div>
                  <div style={{ color: C.dim, fontSize: 13, marginTop: 10 }}>
                    Το chat ανοίγει μόνο του για όλη τη βραδιά από το πρόγραμμα{(() => { const o = cues.find((c) => c.kind === 'chat_open'); const x = cues.find((c) => c.kind === 'chat_close'); return o ? ` (${hhmm(o.at)}${x ? ` – ${hhmm(x.at)}` : ''})` : ''; })()}. Αν δεις άσχημο μήνυμα, ο παραγωγός-φύλακας το κρύβει από το Studio Chat.
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'build' && editor && <BuilderView embedded />}

      {/* ⏸ Πάντα ορατό, σε όλα τα tabs */}
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20, padding: '10px 14px', background: 'rgba(248,250,252,0.95)', backdropFilter: 'blur(8px)', borderTop: `1px solid ${C.line}`, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <button onClick={stopEverything} style={btn(C.red, { flex: '1 1 320px', fontSize: 19, padding: '14px' })}>⏸ Σταμάτα τα όλα</button>
        <div style={{ color: C.dim, fontSize: 13, flex: '1 1 260px' }}>Μόνο αν δεις κάτι λάθος στην εφαρμογή. Η μουσική συνεχίζει. Μετά πάρε τηλέφωνο τον Σκεύο.</div>
      </div>

      {sheetSlot !== null && <GameSheet slot={sheetSlot} final={isFinalSlot(sheetSlot)} cues={cues as any} sponsors={sponsors} onClose={() => setSheetSlot(null)} />}

      {dlg && (<Portal>
        <div onClick={() => answer(false)} style={{ position: 'fixed', inset: 0, background: '#000b', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `2px solid ${C.red}`, borderRadius: 18, padding: 22, width: 'min(480px, 100%)' }}>
            <div style={{ whiteSpace: 'pre-line', fontSize: 18, fontWeight: 800, marginBottom: 18 }}>{dlg.msg}</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => answer(true)} style={btn(C.red, { flex: 1, fontSize: 18, padding: '16px' })}>✅ ΝΑΙ</button>
              <button onClick={() => answer(false)} style={btn('#e5e7eb', { flex: 1, fontSize: 18, padding: '16px' })}>Όχι</button>
            </div>
          </div>
        </div>
      </Portal>)}
      {toast && (<Portal>
        <div style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', background: toast.bad ? '#dc2626' : '#16a34a', color: 'white', padding: '12px 18px', borderRadius: 12, fontWeight: 800, zIndex: 50, boxShadow: '0 8px 30px #0008', maxWidth: '90vw' }}>
          {toast.msg}
        </div>
      </Portal>)}
    </main>
    </>
  );
}
