// Supabase Edge Function `slack-feedback`: Alfred'e yeni geri bildirim gelince Slack'ten haber verir.
// Tetik Supabase'de (`feedback_slack`, `feedback` tablosuna INSERT; supabase/schema.sql); plugin kodunda Slack yok.
// Slack uygulaması kurmak yerine Slack webhook'u kullanılır; adresi Supabase secret'ta durur.
//
// İki tür Slack adresi desteklenir (adresin biçiminden anlaşılır):
//   - Workflow Builder webhook'u (hooks.slack.com/triggers/…): değişkenler gönderilir:
//     baslik, bilgi, mesaj, baglantilar (hepsi Text). Akış bunları "kişiye mesaj gönder" adımında kullanır.
//   - Incoming Webhook (hooks.slack.com/services/…): biçimli tek mesaj (`text`) gönderilir.
//
// Kurulum (bir kez; isteğe bağlı):
//   1. Edge Functions → Secrets: SLACK_WEBHOOK_URL, WEBHOOK_SECRET
//   2. Edge Functions → Deploy a new function → adı `slack-feedback`, bu dosyanın içeriği; "Verify JWT" kapalı
//   3. SQL Editor: supabase/schema.sql içindeki `feedback_slack` tetiği ( `x-alfred-secret` başlığıyla çağırır)
//
// Başlıktaki gizli dize tutmazsa 401: adres bilinse de kimse Slack'e yazdıramaz.

// src/features.ts'teki araç adları (feedback.feature araç kimliğini tutar). Bilinmeyen kimlik olduğu gibi yazılır.
const FEATURE_TITLES: Record<string, string> = {
  preflight: 'Son Kontrol',
  'product-cards': 'Veri Giriş Uzmanı',
  dates: 'Tarih Sayar',
  price: 'Fiyat Düzenleyici',
  text: 'obfedes',
  charcount: 'Karakter Sayacı',
  textgrab: 'Metni Ver',
  flows: 'Akışları Diz',
  tokens: 'Sihirli Sayı Bulucu',
  cleanup: 'OKB Birey',
  longtext: 'Min-Max Testi',
  detached: 'Detach Avcısı',
  quarantine: 'Karantina',
  imagediet: 'Fit Görsel',
  tailor: 'Bileşen Terzisi'
}

const KIND_LABEL: Record<string, string> = { sorun: 'Sorun', oneri: 'Öneri' }

type FeedbackRecord = {
  id: number
  feature: string
  kind: string
  message: string
  images: string[] | null
  user_name: string | null
  version: string | null
  file_name: string | null
  file_key: string | null
  node_ids: string[] | null
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// src/lib/feedback.ts · figmaLink ile aynı: dosya yoksa null, düğüm varsa ilkine gider (":" → "-").
function figmaLink(fileKey: string | null, nodeIds: readonly string[] | null): string | null {
  if (!fileKey) return null
  const node = nodeIds?.[0]
  const base = `https://www.figma.com/design/${fileKey}`
  return node ? `${base}?node-id=${encodeURIComponent(node.replace(/:/g, '-'))}` : base
}

// Slack mrkdwn'da özel karakterler.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

type Parts = { baslik: string; bilgi: string; mesaj: string; baglantilar: string[] }

function parts(r: FeedbackRecord): Parts {
  const kind = KIND_LABEL[r.kind] ?? r.kind
  const feature = FEATURE_TITLES[r.feature] ?? r.feature
  const bilgi = [r.user_name, r.file_name, r.version].filter((x): x is string => !!x && x.trim() !== '').join(' · ')
  const baglantilar = [...(r.images ?? [])]
  const figma = figmaLink(r.file_key, r.node_ids)
  if (figma) baglantilar.push(figma)
  return { baslik: `${kind} · ${feature}`, bilgi, mesaj: r.message.trim(), baglantilar }
}

// Incoming Webhook için biçimli metin (Slack mrkdwn).
function incomingText(p: Parts, r: FeedbackRecord): string {
  const quote = esc(p.mesaj)
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
  const links: string[] = []
  ;(r.images ?? []).forEach((url, i) => links.push(`<${url}|Görüntü ${i + 1}>`))
  const figma = figmaLink(r.file_key, r.node_ids)
  if (figma) links.push(`<${figma}|Figma'da aç>`)
  return [`*${esc(p.baslik)}*`, esc(p.bilgi), quote, links.join('  ·  ')].filter((x) => x !== '').join('\n')
}

// Workflow Builder değişkenleri: düz metin, boş değer yerine "—" (akış boş değişkeni reddedebilir).
function workflowVars(p: Parts): Record<string, string> {
  return {
    baslik: p.baslik,
    bilgi: p.bilgi || '—',
    mesaj: p.mesaj || '—',
    baglantilar: p.baglantilar.length ? p.baglantilar.join('\n') : '—'
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Yalnızca POST' })

  const secret = Deno.env.get('WEBHOOK_SECRET')
  if (!secret || req.headers.get('x-alfred-secret') !== secret) return json(401, { error: 'Anahtar yok' })

  let payload: { type?: string; table?: string; record?: FeedbackRecord }
  try {
    payload = await req.json()
  } catch {
    return json(400, { error: 'Geçersiz JSON' })
  }
  if (payload.type !== 'INSERT' || payload.table !== 'feedback' || !payload.record) return json(200, { skipped: true })

  const url = Deno.env.get('SLACK_WEBHOOK_URL')
  if (!url) return json(500, { error: 'SLACK_WEBHOOK_URL tanımlı değil' })

  const r = payload.record
  const p = parts(r)
  const body = url.includes('/triggers/') ? workflowVars(p) : { text: incomingText(p, r), unfurl_links: false, unfurl_media: false }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body)
  })
  if (!res.ok) return json(502, { error: `Slack: ${res.status} ${await res.text().catch(() => '')}` })
  return json(200, { ok: true })
})
