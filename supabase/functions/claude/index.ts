// Supabase Edge Function `claude`: obfedes · İkinci göz için Claude API ara katmanı.
// Claude API anahtarı burada, Supabase secret `ANTHROPIC_API_KEY` olarak durur; plugin koduna hiç girmez.
// Alfred SDK'sı buraya `/functions/v1/claude/v1/messages` diye gelir; istek kontrol edilip Claude'a iletilir.
//
// Kurulum (Supabase paneli, bir kez):
//   1. Edge Functions → Secrets: ANTHROPIC_API_KEY = (Claude Console'daki anahtar),
//      ALFRED_PUBLISHABLE_KEY = (projenin publishable anahtarı; alfred.config.json'daki supabase.key ile aynı)
//   2. Edge Functions → Deploy a new function → adı `claude`, bu dosyanın içeriği yapıştırılır
//   3. Fonksiyon ayarlarında "Verify JWT" kapalı (Alfred herkese açık publishable anahtarla gelir, JWT değil)
//
// Kısıtlar: yalnızca Haiku, en fazla 4000 çıktı token'ı, en fazla 60 KB gövde, yalnızca /v1/messages, publishable
// anahtar şart. Böylece adres bilinse bile pahalı modele ya da uzun işe kullanılamaz.

const ALLOWED_MODEL = 'claude-haiku-5-5'
const MAX_TOKENS = 4000
const MAX_BODY = 60_000
const PUBLISHABLE = Deno.env.get('ALFRED_PUBLISHABLE_KEY') ?? ''

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '600'
}

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' }
  })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return fail(405, 'Yalnızca POST')
  if (!new URL(req.url).pathname.endsWith('/v1/messages')) return fail(404, 'Yalnızca /v1/messages')
  if (PUBLISHABLE === '' || req.headers.get('apikey') !== PUBLISHABLE) return fail(401, 'Anahtar yok')

  const raw = await req.text()
  if (raw.length > MAX_BODY) return fail(413, 'İstek çok büyük')
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw)
  } catch {
    return fail(400, 'Geçersiz JSON')
  }
  if (body.model !== ALLOWED_MODEL) return fail(400, `Yalnızca ${ALLOWED_MODEL}`)
  if (body.stream === true) return fail(400, 'Akış kapalı')
  body.max_tokens = Math.min(Number(body.max_tokens) || MAX_TOKENS, MAX_TOKENS)

  const key = Deno.env.get('ANTHROPIC_API_KEY')
  if (!key) return fail(500, 'ANTHROPIC_API_KEY tanımlı değil')

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': req.headers.get('anthropic-version') ?? '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { ...CORS, 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' }
  })
})
