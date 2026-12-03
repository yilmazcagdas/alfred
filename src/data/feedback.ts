// Geri bildirim (Supabase `feedback` tablosu + `feedback` Storage klasörü). Main tarafında çalışır.
// Tasarımcı gönderir; adminler Alfred'deki gelen kutusunda okur ve Çözüldü yapar.
// Gönderilemeyen kayıt clientStorage kuyruğunda kalır, sonraki açılışta gider.
// Tablo + klasör kurulumu:

import { base, headers, rest, sbFetch, supabaseOn } from './supabase'
import {
  imagePath,
  maxId,
  unseenCount,
  visibleReplies,
  type FeedbackKind,
  type FeedbackReply,
  type FeedbackRow,
  type FeedbackStatus,
  type MyReply
} from '../lib/feedback'
import { VERSION } from '../version'

const BUCKET = 'feedback'
const QUEUE_KEY = 'alfred.feedbackQueue.v1'
const SEEN_KEY = 'alfred.feedbackSeen.v1'
/** Kuyruktaki görüntülerin toplamı (clientStorage sınırı ~5 MB, diğer ayarlara yer kalsın). */
const QUEUE_IMAGE_BYTES = 3_000_000
const QUEUE_MAX = 20
const TIMEOUT = 20_000
const LIST_LIMIT = 300

export type FeedbackImage = { bytes: Uint8Array; ext: 'png' | 'jpg' }
export type FeedbackDraft = {
  feature: string
  kind: FeedbackKind
  message: string
  images: FeedbackImage[]
  nodeIds: string[]
}
type Queued = FeedbackDraft & {
  user_id: string | null
  user_name: string | null
  version: string
  file_name: string | null
  file_key: string | null
  at: string
}

export type FeedbackListResult = { state: 'ok'; rows: FeedbackRow[] } | { state: 'error'; message: string }

const withTimeout = <T>(p: Promise<T>): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Supabase zaman aşımı')), TIMEOUT))])

const publicUrl = (path: string) => `${base()}/storage/v1/object/public/${BUCKET}/${path}`

function randomId(): string {
  let s = ''
  for (let i = 0; i < 24; i++) s += Math.floor(Math.random() * 36).toString(36)
  return s
}

function context(draft: FeedbackDraft): Queued {
  let user_id: string | null = null
  let user_name: string | null = null
  let file_key: string | null = null
  let file_name: string | null = null
  try {
    user_id = figma.currentUser?.id ?? null
    user_name = figma.currentUser?.name ?? null
  } catch {
    // currentuser izni yok
  }
  try {
    file_key = figma.fileKey ?? null
  } catch {
    // özel API kapalı
  }
  try {
    file_name = figma.root.name
  } catch {
    // okunamadı
  }
  return { ...draft, user_id, user_name, version: VERSION, file_name, file_key, at: new Date().toISOString() }
}

async function upload(image: FeedbackImage): Promise<string> {
  const path = imagePath(new Date(), randomId(), image.ext)
  const res = await withTimeout(
    sbFetch(`${base()}/storage/v1/object/${BUCKET}/${path}`, {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': image.ext === 'png' ? 'image/png' : 'image/jpeg' },
      body: new Uint8Array(image.bytes)
    })
  )
  if (!res.ok) throw new Error(`Görüntü yüklenemedi (${res.status})`)
  return publicUrl(path)
}

async function post(item: Queued): Promise<boolean> {
  try {
    const images: string[] = []
    for (const image of item.images) images.push(await upload(image))
    const res = await withTimeout(
      sbFetch(rest('feedback'), {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          feature: item.feature,
          kind: item.kind,
          message: item.message,
          images,
          user_id: item.user_id,
          user_name: item.user_name,
          version: item.version,
          file_name: item.file_name,
          file_key: item.file_key,
          node_ids: item.nodeIds,
          at: item.at
        })
      })
    )
    return res.ok
  } catch {
    return false
  }
}

async function readQueue(): Promise<Queued[]> {
  try {
    const raw = (await figma.clientStorage.getAsync(QUEUE_KEY)) as Queued[] | undefined
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

/** Görüntüler sığmazsa en yenilerin görüntüleri kalır; eskilerinkiler düşer, not mesaja eklenir. */
async function writeQueue(items: Queued[]): Promise<void> {
  const kept = items.slice(-QUEUE_MAX)
  let budget = QUEUE_IMAGE_BYTES
  for (let i = kept.length - 1; i >= 0; i--) {
    const size = kept[i].images.reduce((s, im) => s + im.bytes.length, 0)
    if (size <= budget) budget -= size
    else if (kept[i].images.length > 0) {
      kept[i] = { ...kept[i], images: [], message: `${kept[i].message}\n\n(Görüntüler bağlantı yokken saklanamadı.)` }
    }
  }
  await figma.clientStorage.setAsync(QUEUE_KEY, kept).catch(() => undefined)
}

let sending: Promise<unknown> = Promise.resolve()

/** Gönderir; olmazsa kuyruğa alır. 'sent' | 'queued'. Asla fırlatmaz. */
export function sendFeedback(draft: FeedbackDraft): Promise<'sent' | 'queued'> {
  const item = context(draft)
  const run = sending.then(async () => {
    if (await post(item)) return 'sent' as const
    await writeQueue([...(await readQueue()), item])
    return 'queued' as const
  })
  sending = run.catch(() => undefined)
  return run.catch(() => 'queued' as const)
}

/** Kuyrukta kalanları gönderir (Alfred açılışında). */
export function flushFeedback(): void {
  if (!supabaseOn()) return
  sending = sending.then(async () => {
    const queue = await readQueue()
    if (queue.length === 0) return
    const left: Queued[] = []
    for (const item of queue) if (!(await post(item))) left.push(item)
    await writeQueue(left)
  })
}

export async function loadFeedback(): Promise<FeedbackListResult> {
  try {
    const url = (select: string) => `${rest('feedback')}?select=${select}&order=id.desc&limit=${LIST_LIMIT}`
    let res = await withTimeout(sbFetch(url('*,feedback_replies(*)'), { headers: headers() }))
    // feedback_replies tablosu henüz kurulmadıysa gömülü okuma 400 döner: cevapsız oku.
    if (res.status === 400) res = await withTimeout(sbFetch(url('*'), { headers: headers() }))
    if (res.status === 404) return { state: 'error', message: 'Supabase\'de feedback tablosu yok.' }
    if (!res.ok) return { state: 'error', message: `Supabase okunamadı (${res.status}).` }
    return { state: 'ok', rows: (await res.json()) as FeedbackRow[] }
  } catch {
    return { state: 'error', message: 'Supabase\'e ulaşılamadı.' }
  }
}

export async function setFeedbackStatus(id: number, status: FeedbackStatus): Promise<boolean> {
  try {
    const res = await withTimeout(
      sbFetch(`${rest('feedback')}?id=eq.${id}`, {
        method: 'PATCH',
        headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ status })
      })
    )
    return res.ok
  } catch {
    return false
  }
}

async function lastSeen(): Promise<number> {
  try {
    const v = await figma.clientStorage.getAsync(SEEN_KEY)
    return typeof v === 'number' ? v : 0
  } catch {
    return 0
  }
}

/** Admin'in görmediği açık kayıt sayısı (ana ekrandaki rozet). Okunamazsa 0. */
export async function unseenFeedback(): Promise<number> {
  try {
    const res = await withTimeout(sbFetch(`${rest('feedback')}?select=id,status&status=eq.acik&order=id.desc&limit=${LIST_LIMIT}`, { headers: headers() }))
    if (!res.ok) return 0
    return unseenCount((await res.json()) as Pick<FeedbackRow, 'id' | 'status'>[], await lastSeen())
  } catch {
    return 0
  }
}

/** Gelen kutusu açılınca: listedeki en yeni kayıt görüldü. */
export async function markFeedbackSeen(rows: readonly Pick<FeedbackRow, 'id'>[]): Promise<void> {
  const id = Math.max(maxId(rows), await lastSeen())
  await figma.clientStorage.setAsync(SEEN_KEY, id).catch(() => undefined)
}

// Cevaplar (Supabase `feedback_replies`): admin gelen kutusundan yazar, gönderen Bildirimler'de okur.

/** Bu kişinin geri bildirimlerine gelen, Bildirimler'de gösterilecek cevaplar. Okunamazsa (tablo yok, çevrimdışı) boş. */
export async function loadMyReplies(): Promise<MyReply[]> {
  let userId: string | null = null
  try {
    userId = figma.currentUser?.id ?? null
  } catch {
    // currentuser izni yok
  }
  if (!userId) return []
  try {
    const res = await withTimeout(
      sbFetch(
        `${rest('feedback')}?select=feature,kind,message,feedback_replies(*)&user_id=eq.${encodeURIComponent(userId)}&order=id.desc&limit=${LIST_LIMIT}`,
        { headers: headers() }
      )
    )
    if (!res.ok) return []
    return visibleReplies((await res.json()) as Pick<FeedbackRow, 'feature' | 'kind' | 'message' | 'feedback_replies'>[])
  } catch {
    return []
  }
}

/** Admin cevabı yazar; eklenen satır döner, olmazsa null. */
export async function sendReply(feedbackId: number, message: string): Promise<FeedbackReply | null> {
  let by_id: string | null = null
  let by_name: string | null = null
  try {
    by_id = figma.currentUser?.id ?? null
    by_name = figma.currentUser?.name ?? null
  } catch {
    // currentuser izni yok
  }
  try {
    const res = await withTimeout(
      sbFetch(rest('feedback_replies'), {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ feedback_id: feedbackId, message, by_id, by_name })
      })
    )
    if (!res.ok) return null
    const rows = (await res.json()) as FeedbackReply[]
    return rows[0] ?? null
  } catch {
    return null
  }
}

/** Gönderen cevabı açtı: okundu (herkes için; admin gelen kutusunda görür). */
export async function markRepliesRead(ids: readonly number[]): Promise<boolean> {
  if (ids.length === 0) return true
  try {
    const res = await withTimeout(
      sbFetch(`${rest('feedback_replies')}?id=in.(${ids.join(',')})&read_at=is.null`, {
        method: 'PATCH',
        headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ read_at: new Date().toISOString() })
      })
    )
    return res.ok
  } catch {
    return false
  }
}
