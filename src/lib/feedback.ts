// Geri bildirim: saf mantık (Supabase `feedback` satırları, okunmamış sayısı, filtre, Figma bağlantısı).
// Tasarımcı bir araçtan sorun/öneri gönderir; adminler (ADMINS, src/lib/usage.ts) Alfred içindeki gelen kutusunda okur.
//

import { teamName } from '../team/team'

export type FeedbackKind = 'sorun' | 'oneri'
export type FeedbackStatus = 'acik' | 'cozuldu'
export type FeedbackFilter = 'acik' | 'cozuldu' | 'all'

export const KIND_LABEL: Record<FeedbackKind, string> = { sorun: 'Sorun', oneri: 'Öneri' }

/** Bir geri bildirimde en fazla görüntü. */
export const MAX_IMAGES = 3
/** Görüntünün uzun kenarı en fazla bu kadar piksel (okunaklı ama hafif). */
export const MAX_IMAGE_SIDE = 1600
/** Bu boyutu geçen PNG, JPEG'e çevrilir. */
export const MAX_PNG_BYTES = 1_500_000
/** Mesajın en fazla uzunluğu. */
export const MAX_MESSAGE = 4000

export type FeedbackRow = {
  id: number
  feature: string
  kind: FeedbackKind
  message: string
  images: string[] | null
  user_id: string | null
  user_name: string | null
  version: string | null
  file_name: string | null
  file_key: string | null
  node_ids: string[] | null
  status: FeedbackStatus
  at: string
  /** Gömülü okuma (`select=*,feedback_replies(*)`); tablo yoksa ya da cevap yoksa boş/eksik. */
  feedback_replies?: FeedbackReply[] | null
}

/** Admin'in geri bildirime cevabı (Supabase `feedback_replies`). Alıcı = geri bildirimi yazan (`feedback.user_id`). */
export type FeedbackReply = {
  id: number
  feedback_id: number
  message: string
  by_id: string | null
  by_name: string | null
  at: string
  /** Gönderen cevabı Bildirimler'de açınca dolar. */
  read_at: string | null
}

/** Bildirimler'deki cevap kartı: cevap + gönderenin kendi mesajı. */
export type MyReply = FeedbackReply & {
  feature: string
  kind: FeedbackKind
  original: string
}

/**
 * Kişinin geri bildirimlerinden (gömülü cevaplarıyla) Bildirimler'de gösterilecek cevaplar: yalnızca okunmamışlar, en yeni üstte.
 * Okunan cevap kalıcı durmaz; açıldığı ziyarette ekranda kalır, sonra kalkar (ReplyCards).
 */
export function visibleReplies(rows: readonly Pick<FeedbackRow, 'feature' | 'kind' | 'message' | 'feedback_replies'>[]): MyReply[] {
  const out: MyReply[] = []
  for (const r of rows)
    for (const reply of r.feedback_replies ?? [])
      if (reply.read_at === null) out.push({ ...reply, feature: r.feature, kind: r.kind, original: r.message })
  return out.sort((a, b) => b.id - a.id)
}

export function unreadReplies(list: readonly Pick<FeedbackReply, 'read_at'>[]): number {
  return list.filter((r) => r.read_at === null).length
}

/** Cevaplayanın kısa adı: profil adı ekipteki ada çevrilir, ilk kelime ("Husnu" → "Hüsnü"). */
export function replierFirstName(name: string | null): string {
  if (!name) return 'Alfred ekibi'
  return teamName(name).trim().split(/\s+/)[0] || 'Alfred ekibi'
}

/** Geri bildirimin cevaplarını eskiden yeniye sıralar (gelen kutusundaki konuşma). */
export function repliesOf(row: Pick<FeedbackRow, 'feedback_replies'>): FeedbackReply[] {
  return [...(row.feedback_replies ?? [])].sort((a, b) => a.id - b.id)
}

/** Gönderilebilir mesaj: boşluk dışında en az bir karakter. Fazlası kesilir. */
export function cleanMessage(text: string): string {
  return text.trim().slice(0, MAX_MESSAGE)
}

export function canSend(text: string): boolean {
  return cleanMessage(text).length > 0
}

/** Okunmamış = admin'in en son gördüğünden yeni ve hâlâ açık. */
export function unseenCount(rows: readonly Pick<FeedbackRow, 'id' | 'status'>[], lastSeenId: number): number {
  return rows.filter((r) => r.id > lastSeenId && r.status === 'acik').length
}

export function maxId(rows: readonly Pick<FeedbackRow, 'id'>[]): number {
  return rows.reduce((m, r) => Math.max(m, r.id), 0)
}

/** Figma'da aç bağlantısı: dosya kimliği yoksa null; düğüm varsa ilkine gider (id'de ":" → "-"). */
export function figmaLink(fileKey: string | null, nodeIds: readonly string[] | null): string | null {
  if (!fileKey) return null
  const node = nodeIds?.[0]
  const base = `https://www.figma.com/design/${fileKey}`
  return node ? `${base}?node-id=${encodeURIComponent(node.replace(/:/g, '-'))}` : base
}

/** Görüntüyü küçültme oranı: uzun kenar MAX_IMAGE_SIDE'ı geçmez, büyütülmez. */
export function fitScale(width: number, height: number, maxSide = MAX_IMAGE_SIDE): number {
  const side = Math.max(width, height)
  if (side <= 0) return 1
  return Math.min(1, maxSide / side)
}

/**
 * Seçimin dışa aktarma ölçeği: küçük ekran 2x (okunaklı), büyük ekran uzun kenar MAX_IMAGE_SIDE'a sığar.
 */
export function exportScale(width: number, height: number): number {
  const side = Math.max(width, height)
  if (side <= 0) return 1
  return Math.min(2, MAX_IMAGE_SIDE / side)
}

/** Storage'daki dosya yolu: ay klasörü + rastgele ad. */
export function imagePath(now: Date, random: string, ext: 'png' | 'jpg'): string {
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
  return `${month}/${random}.${ext}`
}

/** "3 dk önce", "dün", "12.11.2026" */
export function timeAgo(iso: string, now: Date): string {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return ''
  const minutes = Math.floor((now.getTime() - at) / 60_000)
  if (minutes < 1) return 'şimdi'
  if (minutes < 60) return `${minutes} dk önce`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} sa önce`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'dün'
  if (days < 7) return `${days} gün önce`
  const d = new Date(at)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
}
