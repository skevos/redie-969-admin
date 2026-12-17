'use client';
// 🔎 Πλήρης αναφορά ενός παιχνιδιού: ποιος χορηγός, πού εμφανίζεται, τι έγινε ήδη (τικάρει ζωντανά).
import { useCallback, useEffect, useState } from 'react';
import Portal from './Portal';
import { supabase } from '../lib/supabase';

type Cue = { id: number; at: string; kind: string; label: string | null; payload: any; status: string; result: string | null; done_at: string | null; slot?: number | null; sponsor_id?: number | null; sponsor_name?: string | null };
type Sp = { id: number; name: string; prize?: string | null; link_url?: string | null };

const C = { card: '#ffffff', line: '#e5e7eb', text: '#111827', dim: '#6b7280', red: '#dc2626', green: '#22c55e', amber: '#f59e0b', blue: '#3b82f6' };
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false });
const blank = (s?: string) => !!s && /\[[^\]]+\]/.test(s);

// Τι σημαίνει κάθε γραμμή για τον χορηγό: πού φαίνεται / ακούγεται
function channel(c: Cue): { icon: string; where: string } {
  const l = c.label || '';
  if (c.kind === 'push') return { icon: '🔔', where: 'Push σε όλα τα κινητά, με το όνομά του' };
  if (c.kind === 'poll_start') return { icon: '🎮', where: 'Το παιχνίδι στην εφαρμογή, με «Sponsored by» και κουμπί προς το μαγαζί' };
  if (c.kind === 'form_open') return { icon: '🎮', where: 'Το παιχνίδι στην εφαρμογή (κουμπί κάτω από το logo), με το όνομά του στον τίτλο και στο «Ευχαριστούμε»' };
  if (c.kind === 'moment_start') return { icon: '🎁', where: 'Το δώρο πέφτει στην οθόνη: «Δώρο από …», κωδικός νίκης για το μαγαζί' };
  if (c.kind === 'form_close') return { icon: '🔒', where: 'Κλείνει το παιχνίδι στην εφαρμογή' };
  if (c.kind === 'chat_sponsor_on') return { icon: '💬', where: 'Chat: το μήνυμά του πάνω-πάνω, με κουμπί προς το μαγαζί' };
  if (c.kind === 'chat_sponsor_off') return { icon: '💬', where: 'Chat: τέλος μηνύματος χορηγού' };
  if (c.kind === 'announce_on') return { icon: '📢', where: 'Ανακοίνωση στην εφαρμογή (το φουσκαλάκι πάει στο μαγαζί)' };
  if (/προαναγγελ/i.test(l)) return { icon: '🎙️', where: 'Ηχεία σε όλο το νησί: προαναγγελία με το όνομά του' };
  if (/νικητ|κλήρωσ|σωστή απάντηση|παίζει ο νικητής/i.test(l)) return { icon: '🏆', where: 'Ηχεία: νικητής + «Ευχαριστούμε τον …»' };
  return { icon: '🎙️', where: 'Ηχεία: ο παρουσιαστής λέει το όνομά του' };
}

export default function GameSheet({ slot, final, cues, sponsors, onClose }: { slot: number; final?: boolean; cues: Cue[]; sponsors: Sp[]; onClose: () => void }) {
  const rows = cues.filter((c) => c.slot === slot).sort((a, b) => +new Date(a.at) - +new Date(b.at) || a.id - b.id);
  const start = rows.find((c) => ['poll_start', 'form_open', 'moment_start'].includes(c.kind) || (c.kind === 'note' && c.payload?.hunt_start));
  const game = String(start?.payload?.game || rows.find((c) => c.payload?.game)?.payload?.game || 'Παιχνίδι');
  const sid = rows.find((c) => c.sponsor_id)?.sponsor_id ?? null;
  const sp = sid ? sponsors.find((x) => x.id === sid) || null : null;
  const isFinal = final ?? slot === 6;

  // 🔴 Ζωντανός έλεγχος: τι φαίνεται ΤΩΡΑ στην εφαρμογή για αυτό το παιχνίδι
  const [live, setLive] = useState<{ game: boolean | null; gameSponsor: boolean | null; link: boolean | null; chat: boolean | null }>({ game: null, gameSponsor: null, link: null, chat: null });
  const check = useCallback(async () => {
    try {
      const out = { game: null as boolean | null, gameSponsor: null as boolean | null, link: null as boolean | null, chat: null as boolean | null };
      if (start?.kind === 'poll_start') {
        const { data } = await supabase.from('polls').select('is_active, sponsor_name, sponsor_url, sponsor_url_active').eq('id', Number(start.payload?.poll_id)).maybeSingle();
        out.game = !!data?.is_active; out.gameSponsor = !!data?.is_active && (!sp || data?.sponsor_name === sp.name); out.link = !!data?.is_active && !!data?.sponsor_url_active && !!data?.sponsor_url;
      } else if (start?.kind === 'form_open') {
        const { data } = await supabase.from('app_forms').select('is_active, title').eq('id', Number(start.payload?.form_id)).maybeSingle();
        out.game = !!data?.is_active; out.gameSponsor = !!data?.is_active && (!sp || String(data?.title || '').includes(sp.name));
      } else if (start?.kind === 'moment_start') {
        const { data } = await supabase.from('presence_moments').select('is_active, sponsor_name, end_at').eq('is_active', true).order('start_at', { ascending: false }).limit(1).maybeSingle();
        const on = !!data?.is_active && new Date(data.end_at).getTime() > Date.now();
        out.game = on; out.gameSponsor = on && (!sp || data?.sponsor_name === sp.name);
      }
      if (sp) {
        const { data } = await supabase.from('chat_sponsored_messages').select('sponsor_name, sponsor_url').eq('is_active', true);
        const mine = (data || []).find((m: any) => m.sponsor_name === sp.name);
        out.chat = !!mine;
      }
      setLive(out);
    } catch {}
  }, [start?.kind, start?.payload?.poll_id, start?.payload?.form_id, sp?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { check(); const t = setInterval(check, 4000); return () => clearInterval(t); }, [check]);

  const doneCount = rows.filter((c) => c.status === 'done').length;
  // 🔍 Κυνήγι θησαυρού: «Βρέθηκε!» σταματάει τα υπόλοιπα στοιχεία
  const isHunt = !!start?.payload?.hunt_start;
  const [foundAsk, setFoundAsk] = useState(false);
  const [foundMsg, setFoundMsg] = useState('');
  async function found() {
    if (!foundAsk) { setFoundAsk(true); return; }
    setFoundAsk(false);
    const r = await fetch('/api/lefki/cues', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'hunt_found', slot }) });
    const j = await r.json().catch(() => ({}));
    setFoundMsg(r.ok ? `🏁 Σταμάτησαν ${j.skipped} επόμενα στοιχεία. Πες τον νικητή στον αέρα!` : j.error || 'Δεν έγινε');
  }
  const tick = (v: boolean | null, yes: string, no: string) => (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0' }}>
      <span style={{ fontSize: 18 }}>{v === null ? '⚪' : v ? '✅' : '⏸'}</span>
      <span style={{ color: v ? C.text : C.dim }}>{v ? yes : no}</span>
    </div>
  );

  return (<Portal>
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: '#000b', zIndex: 70, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 18, padding: 20, width: 'min(640px, 100%)', marginTop: 20, color: C.text }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ color: C.dim, fontSize: 13, fontWeight: 800 }}>ΠΑΙΧΝΙΔΙ {slot} · {start ? hhmm(start.at) : ''}</div>
            <div style={{ fontSize: 22, fontWeight: 900 }}>{game}</div>
          </div>
          <button onClick={onClose} style={{ background: '#e5e7eb', color: '#374151', border: 'none', borderRadius: 10, padding: '8px 12px', fontWeight: 800, cursor: 'pointer' }}>✕</button>
        </div>

        {/* Χορηγός */}
        <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#f9fafb', border: `1px solid ${!isFinal && !sp ? C.amber : C.line}` }}>
          <div style={{ color: C.dim, fontSize: 12, fontWeight: 800 }}>ΧΟΡΗΓΟΣ</div>
          {isFinal ? (
            <div style={{ fontWeight: 800 }}>Όλοι μαζί: {sponsors.map((x) => x.name).join(', ') || '⚠️ κανένας ακόμα'}</div>
          ) : sp ? (
            <>
              <div style={{ fontSize: 18, fontWeight: 900 }}>{sp.name}</div>
              <div style={{ color: C.dim, fontSize: 14 }}>
                {sp.prize ? `🎁 Δώρο: ${sp.prize}` : '⚠️ Χωρίς δώρο: τα push με [δώρο] δεν θα φύγουν'} · {sp.link_url ? '🔗 Έχει link: όλα τα κουμπιά πάνε στο μαγαζί του' : '⚠️ Χωρίς link: τα κουμπιά δεν πάνε πουθενά'}
              </div>
            </>
          ) : (
            <div style={{ color: C.amber, fontWeight: 800 }}>⚠️ Δεν έχει μπει χορηγός. Τα κείμενα με [χορηγός] δεν θα φύγουν.</div>
          )}
        </div>

        {isHunt && (
          <div style={{ marginTop: 12 }}>
            <button onClick={found} style={{ width: '100%', padding: '14px', borderRadius: 12, border: 'none', cursor: 'pointer', fontWeight: 900, fontSize: 17, background: foundAsk ? '#ca8a04' : '#fef3c7', color: foundAsk ? 'white' : '#92400e' }}>
              {foundAsk ? 'Σίγουρα; Πάτα ξανά: 🏁 Βρέθηκε!' : '🏁 Βρέθηκε το Golden Sticker!'}
            </button>
            {foundMsg && <div style={{ marginTop: 6, fontWeight: 800, color: '#166534' }}>{foundMsg}</div>}
          </div>
        )}

        {/* Ζωντανά στην εφαρμογή */}
        <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#f9fafb', border: `1px solid ${live.game ? C.green : C.line}` }}>
          <div style={{ color: C.dim, fontSize: 12, fontWeight: 800 }}>ΖΩΝΤΑΝΑ ΣΤΗΝ ΕΦΑΡΜΟΓΗ ΤΩΡΑ (έλεγχος κάθε 4″)</div>
          {tick(live.game, 'Το παιχνίδι φαίνεται στα κινητά', 'Το παιχνίδι δεν παίζει αυτή τη στιγμή')}
          {live.game && tick(live.gameSponsor, `Γράφει τον χορηγό${sp ? ` «${sp.name}»` : ''} μέσα στο παιχνίδι`, 'Δεν γράφει τον σωστό χορηγό')}
          {live.game && start?.kind === 'poll_start' && tick(live.link, 'Το κουμπί «Sponsored by» πάει στο μαγαζί', 'Το κουμπί δεν έχει link')}
          {sp && tick(live.chat, 'Το μήνυμα του χορηγού είναι πάνω-πάνω στο chat', 'Το chat δεν δείχνει τον χορηγό τώρα')}
        </div>

        {/* Πού εμφανίζεται, βήμα-βήμα */}
        <div style={{ marginTop: 12 }}>
          <div style={{ color: C.dim, fontSize: 12, fontWeight: 800, marginBottom: 6 }}>ΠΟΥ ΕΜΦΑΝΙΖΕΤΑΙ · {doneCount}/{rows.length} ΕΓΙΝΑΝ</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {rows.map((c) => {
              const ch = channel(c);
              const text = c.kind === 'push' ? `${c.payload?.title || ''} — ${c.payload?.body || ''}` : c.payload?.text || c.payload?.title || '';
              const st = c.status;
              const needs = blank(text) || (c.kind === 'form_open' && (blank(c.payload?.title) || blank(c.payload?.done_text)));
              return (
                <div key={c.id} style={{ display: 'flex', gap: 10, padding: 10, borderRadius: 10, border: `1px solid ${st === 'failed' ? C.red : C.line}`, background: st === 'done' ? '#ecfdf5' : 'transparent' }}>
                  <div style={{ fontSize: 20 }}>{st === 'done' ? '✅' : st === 'failed' ? '❌' : st === 'running' ? '⏳' : st === 'skipped' ? '⏭' : '⚪'}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800 }}>{ch.icon} {ch.where}</div>
                    {text && <div style={{ color: C.dim, fontSize: 13, overflowWrap: 'anywhere' }}>{text}</div>}
                    <div style={{ fontSize: 12, marginTop: 2, color: st === 'done' ? C.green : st === 'failed' ? C.red : needs ? C.amber : C.dim, fontWeight: 700 }}>
                      {st === 'done' ? `Έγινε ${c.done_at ? hhmm(c.done_at) : ''}${c.result ? ` · ${c.result}` : ''}` : st === 'failed' ? `Δεν έγινε: ${c.result || ''}` : needs ? `⚠️ Θέλει συμπλήρωση · ${hhmm(c.at)}` : `Θα γίνει ${hhmm(c.at)}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {!isFinal && sp && (
          <a href={`/lefki/report/${sp.id}`} style={{ display: 'block', textAlign: 'center', marginTop: 14, padding: '12px 16px', borderRadius: 12, background: C.blue, color: 'white', fontWeight: 800, textDecoration: 'none' }}>
            📄 Αναφορά για τον χορηγό (νούμερα)
          </a>
        )}
      </div>
    </div>
  </Portal>);
}
