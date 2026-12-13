'use client';
// 📄 Αναφορά χορηγού Λευκής Νύχτας: μία σελίδα για εκτύπωση / PDF, με τα πραγματικά νούμερα της βραδιάς.
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

export default function SponsorReport() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`/api/lefki/report?id=${id}`, { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j?.error || 'Σφάλμα'); setD(j); })
      .catch((e) => setErr(e.message));
  }, [id]);

  if (err) return <div style={{ padding: 40, fontFamily: 'system-ui' }}>❌ {err}</div>;
  if (!d) return <div style={{ padding: 40, fontFamily: 'system-ui' }}>Φόρτωση…</div>;

  const t = d.gameTime ? new Date(d.gameTime).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false }) : null;
  const Stat = ({ n, label }: { n: any; label: string }) => (
    <div style={{ border: '1px solid #e5e7eb', borderRadius: 14, padding: '18px 16px', textAlign: 'center' }}>
      <div style={{ fontSize: 34, fontWeight: 900, color: '#e53935' }}>{n}</div>
      <div style={{ fontSize: 13, color: '#4b5563', marginTop: 4 }}>{label}</div>
    </div>
  );

  return (
    <div style={{ background: '#f3f4f6', minHeight: '100vh', padding: 24, fontFamily: 'var(--font-inter), system-ui, sans-serif', color: '#111827' }}>
      <style>{'@media print { .noprint { display: none !important } body { background: white } }'}</style>
      <div className="noprint" style={{ maxWidth: 800, margin: '0 auto 12px', display: 'flex', gap: 10 }}>
        <a href="/lefki" style={{ color: '#374151' }}>← Πίσω</a>
        <div style={{ flex: 1 }} />
        <button onClick={() => window.print()} style={{ padding: '10px 16px', borderRadius: 10, border: 'none', background: '#e53935', color: 'white', fontWeight: 800, cursor: 'pointer' }}>🖨 Εκτύπωση / PDF</button>
      </div>
      <div style={{ maxWidth: 800, margin: '0 auto', background: 'white', borderRadius: 18, padding: 36, boxShadow: '0 4px 24px #0001' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, borderBottom: '3px solid #e53935', paddingBottom: 18 }}>
          {d.sponsor.logo_url && <img src={d.sponsor.logo_url} alt="" style={{ height: 70, maxWidth: 180, objectFit: 'contain' }} />}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, color: '#6b7280', fontWeight: 700, letterSpacing: 1 }}>ΑΝΑΦΟΡΑ ΧΟΡΗΓΟΥ</div>
            <div style={{ fontSize: 28, fontWeight: 900 }}>{d.sponsor.name}</div>
            <div style={{ color: '#4b5563' }}>Λευκή Νύχτα Καλύμνου · 18 Δεκεμβρίου 2026{t ? ` · Παιχνίδι στις ${t}` : ''}</div>
          </div>
          <div style={{ textAlign: 'right', fontWeight: 900, fontSize: 20 }}>REDIE <span style={{ color: '#e53935' }}>969</span></div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, margin: '24px 0' }}>
          <Stat n={d.pushTotal.toLocaleString('el-GR')} label="κινητά πήραν ειδοποίηση με το όνομά σας" />
          <Stat n={d.votesTotal.toLocaleString('el-GR')} label="συμμετοχές στο παιχνίδι σας" />
          <Stat n={d.mentions} label="αναφορές του ονόματός σας στον αέρα, σε όλα τα ηχεία" />
          <Stat n={d.clicks.toLocaleString('el-GR')} label="πάτησαν το κουμπί προς το μαγαζί σας" />
          {d.listeners > 0 && <Stat n={d.listeners.toLocaleString('el-GR')} label="άκουγαν από την εφαρμογή εκείνη την ώρα" />}
          {d.chatShown && <Stat n={d.chatMinutes !== null ? `${d.chatMinutes}′` : '✓'} label="το μήνυμά σας πάνω-πάνω στο chat" />}
        </div>

        {d.games.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontWeight: 800, marginBottom: 6 }}>🎮 Το παιχνίδι σας</div>
            {d.games.map((g: any, i: number) => <div key={i} style={{ color: '#374151' }}>«{g.question}» · {g.votes} {g.moment ? 'πήραν το δώρο' : g.form ? 'έπαιξαν (με όνομα και τηλέφωνο)' : 'συμμετοχές'}</div>)}
          </div>
        )}
        {d.pushes.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontWeight: 800, marginBottom: 6 }}>🔔 Ειδοποιήσεις με το όνομά σας</div>
            {d.pushes.map((p: any, i: number) => (
              <div key={i} style={{ color: '#374151' }}>{new Date(p.at).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false })} · {p.title} · {p.sent} κινητά</div>
            ))}
          </div>
        )}
        {d.sponsor.prize && <div style={{ marginBottom: 18, color: '#374151' }}>🎁 Δώρο: {d.sponsor.prize}</div>}

        <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 14, fontSize: 12, color: '#6b7280' }}>
          Τα νούμερα βγαίνουν αυτόματα από το σύστημα του REDIE 969: αποστολές ειδοποιήσεων, ψήφοι στην εφαρμογή και κλικ στον σύνδεσμό σας.
          REDIE 969 · Ρέντι εννιά εξήντα εννιά · Κάλυμνος
        </div>
      </div>
    </div>
  );
}
