import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { claimAndRun, sweepStaleGames } from '../../../lib/lefkiRunner';
import { safeEqual } from '../../../lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 🤖 Αυτόματο πρόγραμμα Λευκής Νύχτας. Το καλεί το pg_cron κάθε 30″ (Authorization: Bearer CRON_SECRET).
// Τρέχει μόνο όταν ο owner έχει ανοίξει το «Αυτόματο». Γραμμές που άργησαν πάνω από 10′ δεν τρέχουν ποτέ μόνες τους.
const LATE_LIMIT_MS = 10 * 60 * 1000;

export async function GET(req: NextRequest) {
  const cron = process.env.CRON_SECRET;
  if (!cron || !safeEqual(req.headers.get('authorization'), `Bearer ${cron}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const db = getSupabaseAdmin();
  // 🛡 Δίχτυ ασφαλείας: τρέχει πάντα, και με κλειστό αυτόματο (ξεχασμένα παιχνίδια κλείνουν μόνα τους)
  let swept: any = null;
  try { swept = await sweepStaleGames(); } catch (e: any) { swept = { error: String(e?.message || e) }; }
  const { data: cfg } = await db.from('lefki_config').select('auto_enabled').eq('id', 1).maybeSingle();
  if (!cfg?.auto_enabled) return NextResponse.json({ auto: false, swept });

  const now = Date.now();
  const { data: due } = await db
    .from('lefki_cues')
    .select('id, at')
    .eq('status', 'pending')
    .lte('at', new Date(now).toISOString())
    .order('at', { ascending: true })
    .order('id', { ascending: true })
    .limit(10);

  const ran: any[] = [];
  for (const c of due || []) {
    if (now - new Date(c.at).getTime() > LATE_LIMIT_MS) {
      await db.from('lefki_cues').update({ status: 'skipped', result: 'Πέρασε η ώρα του (πάνω από 10′)', done_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'pending');
      ran.push({ id: c.id, skipped: true });
      continue;
    }
    ran.push({ id: c.id, ...(await claimAndRun(c.id, req.url, 'αυτόματο')) });
  }
  return NextResponse.json({ auto: true, ran, swept });
}
