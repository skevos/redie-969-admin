import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE, getSessionSecret, safeEqual, verifySessionToken } from '../../lib/session';
import { getSupabaseAdmin } from '../../lib/supabaseAdmin';

export const maxDuration = 60;

// 📍 Πού στέλνουμε: 'kalymnos' (προεπιλογή) = Κάλυμνος + κινητά χωρίς γνωστή τοποθεσία,
// 'kalymnos_only' = μόνο όσα ξέρουμε ότι είναι στην Κάλυμνο, 'all' = όλοι (και εξωτερικό)
type Area = 'kalymnos' | 'kalymnos_only' | 'all';
const norm = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const KAL = /καλυμν|kalymn|kalimn|χωριο|chorio|horio|πανορμ|panorm|μυρτι|myrti|mirti|ποθια|pothi|pothaia|βαθυ|vathy|vathi|μασουρ|masour|εμπορει|empori|τελενδ|telend|βοθυν|vothyn|vothin|σκαλια|skalia|καντουν|kantoun|βλυχαδ|vlychad|vlichad|αργινωντ|arginont|μελιτσαχ|melitsach|πλατυς γιαλος|platys gialos|ψερι|pserimos|ψεριμ|αγια μαρινα καλ/;
function tokenArea(city: any, region: any): 'kal' | 'unknown' | 'other' {
  const c = norm(city), r = norm(region);
  if (!c) return 'unknown';
  if (KAL.test(c)) return 'kal';
  // Το Άργος είναι και χωριό της Καλύμνου: μόνο αν είναι στο Νότιο Αιγαίο ή χωρίς περιοχή
  if (/^(αργος|argos)$/.test(c) && (!r || /αιγαι|aegean/.test(r))) return 'kal';
  return 'other';
}
function inArea(a: Area, city: any, region: any) {
  if (a === 'all') return true;
  const t = tokenArea(city, region);
  return a === 'kalymnos_only' ? t === 'kal' : t !== 'other';
}

export async function POST(request: NextRequest) {
  // Defensive auth (the proxy also enforces this): admin cookie or internal secret header.
  const secret = getSessionSecret();
  if (secret) {
    const session = await verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value);
    const internalOk = safeEqual(request.headers.get('x-internal-secret'), secret);
    if (!(session && session.kind === 'admin') && !internalOk) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }
  try {
    const { title, body, token, tokens, toAll, dryRun, area: areaIn } = await request.json();
    // Προεπιλογή: σε ΟΛΟΥΣ όσους έχουν την εφαρμογή (η Κάλυμνος μόνο αν ζητηθεί ρητά)
    const area: Area = areaIn === 'kalymnos' || areaIn === 'kalymnos_only' ? areaIn : 'all';
    // dryRun: η Google ελέγχει κάθε token χωρίς να φτάσει ειδοποίηση σε κανένα κινητό (δοκιμή ταχύτητας)

    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (!projectId || !clientEmail || !privateKey) {
      return NextResponse.json({ error: 'Firebase config missing (Vercel: FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)' }, { status: 500 });
    }

    let jwt: string;
    try {
      jwt = await createJWT(clientEmail, privateKey);
    } catch (e) {
      return NextResponse.json({ error: 'FIREBASE_PRIVATE_KEY invalid: ' + String(e) }, { status: 500 });
    }
    const accessToken = await getAccessToken(jwt);
    if (!accessToken) {
      return NextResponse.json({ error: 'Failed to obtain FCM access token' }, { status: 500 });
    }

    // toAll: the server loads every token itself (one request, cannot be cut off by leaving the page)
    let tokenList: string[] = tokens || (token ? [token] : []);
    if (toAll) {
      const admin = getSupabaseAdmin();
      tokenList = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await admin.from('fcm_tokens').select('token, city, region').range(from, from + 999);
        if (error) return NextResponse.json({ error: 'fcm_tokens: ' + error.message }, { status: 500 });
        tokenList.push(...(data || []).filter((r: any) => inArea(area, r.city, r.region)).map((r: any) => r.token));
        if (!data || data.length < 1000) break;
      }
    }
    const results: any[] = [];
    const invalidTokens: string[] = [];
    const seenTokens = new Set();

    const unique: string[] = [];
    for (const t of tokenList) {
      if (seenTokens.has(t)) continue;
      seenTokens.add(t);
      unique.push(t);
    }

    const t0 = Date.now();
    // Send in parallel (limited concurrency) so 3,000+ tokens finish in a few seconds
    let firstError = '';
    const CONCURRENCY = 100; // 3.000+ κινητά σε λίγα δευτερόλεπτα
    let next = 0;
    const sendOne = async (t: string) => {
      try {
        const response = await fetch(
          `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              validate_only: !!dryRun,
              message: {
                token: t,
                notification: { title, body },
                android: {
                  priority: 'high',
                  notification: {
                    sound: 'default',
                    channelId: 'redie969_notifications'
                  }
                },
                apns: {
                  payload: {
                    aps: {
                      alert: { title, body },
                      sound: 'default',
                      badge: 1,
                      'content-available': 1
                    }
                  },
                  headers: {
                    'apns-priority': '10'
                  }
                }
              },
            }),
          }
        );

        const result = await response.json().catch(() => null);
        if (!response.ok && isInvalidTokenError(result)) invalidTokens.push(t);
        if (!response.ok && !firstError) {
          firstError = `${result?.error?.status || response.status}: ${result?.error?.message || 'FCM error'}`;
        }
        results.push({ token: t.substring(0, 20) + '...', success: response.ok, result });
      } catch (e) {
        if (!firstError) firstError = String(e);
        results.push({ token: t.substring(0, 20) + '...', success: false, error: String(e) });
      }
    };
    const workers = Array.from({ length: Math.min(CONCURRENCY, unique.length) }, async () => {
      while (next < unique.length) {
        const t = unique[next++];
        await sendOne(t);
      }
    });
    await Promise.all(workers);

    // Remove dead tokens with the service role (the anon key cannot delete)
    if (invalidTokens.length > 0) {
      try {
        const admin = getSupabaseAdmin();
        // 40 ανά φορά: τα tokens είναι μεγάλα και με 200 το URL ξεπερνούσε το όριο (η διαγραφή αποτύγχανε σιωπηλά)
        const uniq = Array.from(new Set(invalidTokens));
        for (let i = 0; i < uniq.length; i += 40) {
          const chunk = uniq.slice(i, i + 40);
          // 📉 keep a trace (no token) so the dashboard can estimate uninstalls; table may not exist yet
          try {
            const { data: gone } = await admin.from('fcm_tokens').select('platform, country, city, created_at').in('token', chunk);
            if (gone && gone.length) {
              await admin.from('push_uninstalls').insert(gone.map((g: any) => ({ platform: g.platform, country: g.country, city: g.city, installed_at: g.created_at })));
            }
          } catch {}
          const { error: delErr } = await admin.from('fcm_tokens').delete().in('token', chunk);
          if (delErr) console.error('Dead token delete error:', delErr.message);
        }
      } catch (e) {
        console.error('Dead token cleanup error:', e);
      }
    }

    const elapsedMs = Date.now() - t0;
    console.log(`[push]${dryRun ? ' DRY-RUN' : ''} ${elapsedMs}ms "${title}" sent=${results.filter(r => r.success).length} failed=${results.filter(r => !r.success).length} dead=${invalidTokens.length}${firstError ? ' firstError=' + firstError : ''}`);

    return NextResponse.json({ 
      sent: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      total: results.length,
      dryRun: !!dryRun,
      area: toAll ? area : undefined,
      elapsedMs,
      invalidTokens,
      firstError,
      results 
    });
  } catch (error) {
    console.error('Error:', error);
    return NextResponse.json({ error: 'Failed to send notification' }, { status: 500 });
  }
}

function isInvalidTokenError(result: any) {
  const err = result?.error;
  if (!err) return false;
  if (err.status === 'NOT_FOUND') return true;
  const details = Array.isArray(err.details) ? err.details : [];
  if (details.some((d: any) => d?.errorCode === 'UNREGISTERED')) return true;
  // INVALID_ARGUMENT can also mean a bad payload; only treat it as a dead token when the message is about the token
  const isInvalidArg = err.status === 'INVALID_ARGUMENT' || details.some((d: any) => d?.errorCode === 'INVALID_ARGUMENT');
  return isInvalidArg && /registration token|token/i.test(String(err.message || ''));
}

function base64url(str: string) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function createJWT(clientEmail: string, privateKey: string) {
  const header = { alg: 'RS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };

  const encoder = new TextEncoder();
  const headerB64 = base64url(JSON.stringify(header));
  const payloadB64 = base64url(JSON.stringify(payload));
  const signatureInput = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(signatureInput));
  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

  return `${signatureInput}.${signatureB64}`;
}

function pemToArrayBuffer(pem: string) {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/, '').replace(/-----END PRIVATE KEY-----/, '').replace(/\s/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getAccessToken(jwt: string) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  const data = await response.json().catch(() => null);
  return data?.access_token as string | undefined;
}

// GET = ΜΟΝΟ δοκιμή (dry-run) σε όλους: η Google ελέγχει τα tokens, δεν φτάνει τίποτα σε κινητό.
// Ανοίγει από τον browser: /api/send-notification?dryRun=1 (χρειάζεται admin login).
export async function GET(request: NextRequest) {
  // ?counts=1 → πόσα κινητά ανά περιοχή (για τη φόρμα push)
  if (request.nextUrl.searchParams.get('counts') === '1') {
    const secret = getSessionSecret();
    const session = secret ? await verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value) : null;
    if (secret && !(session && session.kind === 'admin')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = getSupabaseAdmin();
    const c = { kal: 0, unknown: 0, other: 0 };
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin.from('fcm_tokens').select('city, region').range(from, from + 999);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      for (const r of data || []) c[tokenArea((r as any).city, (r as any).region)]++;
      if (!data || data.length < 1000) break;
    }
    return NextResponse.json({ kalymnos_only: c.kal, kalymnos: c.kal + c.unknown, all: c.kal + c.unknown + c.other, unknown: c.unknown, other: c.other });
  }
  if (request.nextUrl.searchParams.get('dryRun') !== '1') {
    return NextResponse.json({ error: 'Only ?dryRun=1 is allowed with GET' }, { status: 400 });
  }
  const fake = new NextRequest(request.url, {
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify({ toAll: true, dryRun: true, title: 'ΔΟΚΙΜΗ', body: 'ΔΟΚΙΜΗ (dry-run)', area: request.nextUrl.searchParams.get('area') || undefined }),
  });
  const res = await POST(fake);
  const j = await res.json();
  if (j && Array.isArray(j.results)) j.results = undefined; // μικρότερη απάντηση
  return NextResponse.json(j, { status: res.status });
}
