// Bildirimler · Açık yorumlar: Figma REST yorum listesini thread'lere çevirir (saf mantık, test edilir).
//
// REST `GET /v1/files/:key/comments` düz liste döner: kök yorumlar ve yanıtlar (`parent_id` dolu) yan yana.
// Çözülmüş yorumda `resolved_at` dolu. Yorumu çözen bir uç YOK (yalnızca okuma, yeni yorum/yanıt, silme);
// bu yüzden Alfred "çözmek" yerine yoruma DONE_REPLY yanıtı yazar ve son yanıtı
// bu olan thread'i "Düzeltildi yazıldı" grubuna alır. Mention'ı REST yapılandırılmış vermez; mesaj metninde
// tasarımcının adı (@ ile ya da düz) aranır.

import { normalizePersonName } from '../team/team'

/** Yoruma yazılan yanıt; son yanıtı bu olan thread tasarımcı tarafından bitirilmiş sayılır. */
export const DONE_REPLY = '✅ Düzeltildi'

/** REST yanıtındaki kullandığımız alanlar. */
export type RawComment = {
  id: string
  /** Yanıtlarda kök yorumun id'si; kökte yok ya da boş */
  parent_id?: string | null
  user?: { id?: string; handle?: string; img_url?: string }
  created_at: string
  resolved_at?: string | null
  message?: string
  /** Frame'e sabitliyse node_id dolu; kanvasa sabitli (Vector/Region) yorumda yok */
  client_meta?: { node_id?: string; node_offset?: { x?: number; y?: number } | null } | null
  order_id?: string | number | null
}

export type CommentThread = {
  id: string
  /** Yorumun bağlı olduğu katman; kanvasa sabitliyse null */
  nodeId: string | null
  /** İğnenin katmanın sol üstüne göre yeri (REST node_offset); yoksa null */
  pin: { x: number; y: number } | null
  /** Katmanın sayfası (main doldurur, getNodeByIdAsync); katman yoksa ya da kanvasa sabitliyse null */
  pageId: string | null
  author: { name: string; img: string | null }
  createdAt: string
  /** Kök ya da son yanıtın zamanı */
  lastAt: string
  /** Tam metin, kesilmez */
  message: string
  replies: number
  /** Kök ya da yanıtlardan biri tasarımcıyı anıyor */
  mentionsMe: boolean
  /** Son yanıt DONE_REPLY (ya da Alfred'den yazıldı ve sonra yeni yanıt gelmedi): Figma'da açık ama tasarımcı bitirdi */
  done: boolean
  /** Daha önce Düzeltildi yazılmış ama sonra yeni yanıt gelmiş: açık listede kalır, yeşil etiketle gösterilir */
  doneBefore: boolean
}

/**
 * Yanıt metninin özü: emoji, `:white_check_mark:` gibi kısa kodlar, noktalama, büyük/küçük ve Türkçe harf önemsiz.
 * Figma yanıtı bizim yazdığımızdan farklı biçimde döndürebiliyor (2026-11-09: Alfred'den yazılan "✅ Düzeltildi"
 * tanınmadı, yorum açık göründü); "✅ Düzeltildi", ":white_check_mark: Düzeltildi", "düzeltildi." hepsi aynı.
 */
const canon = (s: string) => normalizePersonName(s.replace(/:[a-z0-9_+-]+:/gi, ' ')).replace(/[^a-z0-9]/g, '')

/** Yanıt "Düzeltildi" yanıtı mı (biçim önemsiz). */
export const isDoneReply = (message: string, doneReply: string = DONE_REPLY): boolean =>
  canon(message) !== '' && canon(message) === canon(doneReply)

const pinOf = (c: RawComment): { x: number; y: number } | null => {
  const o = c.client_meta?.node_offset
  return o != null && typeof o.x === 'number' && typeof o.y === 'number' ? { x: o.x, y: o.y } : null
}

/** İğnenin altındaki katmanı bulmak için gereken en az alan (Figma SceneNode bunu karşılar). */
export type PinNode = {
  type: string
  visible?: boolean
  absoluteBoundingBox: { x: number; y: number; width: number; height: number } | null
  children?: readonly PinNode[]
}

// Seçilebilecek anlamlı katmanlar; şekil/vektör yerine onu içeren çerçeve seçilir. Bileşen kopyasının içine girilmez.
const PICKABLE = new Set(['SECTION', 'FRAME', 'GROUP', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'TEXT'])
const STOP = new Set(['INSTANCE', 'TEXT'])
const NEAR_PX = 400

/**
 * Yorum iğnesinin (mutlak nokta) altındaki en derin anlamlı katman. Plugin API yorumu seçemez; Figma yorumu çoğunlukla
 * section'a bağlar, bu yüzden section yerine iğnenin gösterdiği ekran/bileşen/metin seçilir. Üstte çizilen önce.
 */
export function pinTarget<T extends PinNode>(root: T, point: { x: number; y: number }): T {
  const inside = (n: PinNode) => {
    const b = n.absoluteBoundingBox
    return b !== null && point.x >= b.x && point.x <= b.x + b.width && point.y >= b.y && point.y <= b.y + b.height
  }
  // İğne çoğu zaman ekranın kenarına, iki ekran arasındaki boşluğa düşer (2026-11-15, My Account): o zaman
  // section yerine en yakın ekran seçilir (NEAR_PX içinde).
  const gap = (n: PinNode) => {
    const b = n.absoluteBoundingBox
    if (b === null) return Infinity
    const dx = Math.max(b.x - point.x, 0, point.x - (b.x + b.width))
    const dy = Math.max(b.y - point.y, 0, point.y - (b.y + b.height))
    return Math.hypot(dx, dy)
  }
  const nearest = (kids: readonly T[]): T | null => {
    let best: T | null = null
    let bestGap = NEAR_PX
    for (const k of kids) {
      if (k.visible === false || !PICKABLE.has(k.type)) continue
      const g = gap(k)
      if (g <= bestGap) {
        best = k
        bestGap = g
      }
    }
    return best
  }
  let current: T = root
  for (;;) {
    if (STOP.has(current.type) || current.children === undefined) return current
    const kids = current.children as readonly T[]
    let next: T | null = null
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i]
      if (k.visible !== false && PICKABLE.has(k.type) && inside(k)) {
        next = k
        break
      }
    }
    if (next === null) return current === root ? nearest(kids) ?? current : current
    current = next
  }
}

/** Alfred'den Düzeltildi yazılan kök yorumlar: id → yazıldığı an (ms). Metin tanınmasa da yorum bitmiş sayılır. */
export type DoneLog = Record<string, number>

/** Kayıttaki andan sonra (1 dk pay) gelen yanıt yeni sayılır: yorum yeniden açılmıştır. */
const DONE_LOG_SLACK_MS = 60_000

// Normalize edilmiş metin küçük Latin harf + rakam (Türkçe harfler ve aksanlar sadeleşmiş); `u` bayrağı derleme hedefinde yok.
const isWordChar = (ch: string) => /[a-z0-9]/.test(ch)

/**
 * Mesaj tasarımcıyı anıyor mu: "@Çağla Yıldız", "cagla yildiz bakar mısın". Türkçe harf, büyük/küçük harf ve
 * fazla boşluk önemsiz; ad kelime sınırında geçmeli ("Çağlaya" gibi ek almış biçim sayılmaz, Figma mention'ı ek almaz).
 */
export function mentions(message: string, name: string | null | undefined): boolean {
  if (!name) return false
  const needle = normalizePersonName(name)
  if (needle === '') return false
  const hay = normalizePersonName(message)
  let from = 0
  while (from <= hay.length - needle.length) {
    const at = hay.indexOf(needle, from)
    if (at === -1) return false
    const before = at === 0 ? '' : hay[at - 1]
    const after = hay[at + needle.length] ?? ''
    if ((before === '' || !isWordChar(before)) && (after === '' || !isWordChar(after))) return true
    from = at + 1
  }
  return false
}

/** Açık (çözülmemiş) thread'ler, son etkinliği yeni olan önce. */
export function openThreads(
  raw: readonly RawComment[],
  opts: { me: string | null; doneReply?: string; doneLog?: DoneLog }
): CommentThread[] {
  const doneReply = opts.doneReply ?? DONE_REPLY
  const roots = new Map<string, RawComment>()
  for (const c of raw) if (!c.parent_id && !c.resolved_at) roots.set(c.id, c)
  const replies = new Map<string, RawComment[]>()
  for (const c of raw) {
    if (!c.parent_id || !roots.has(c.parent_id)) continue
    const list = replies.get(c.parent_id) ?? []
    list.push(c)
    replies.set(c.parent_id, list)
  }
  const threads: CommentThread[] = []
  for (const root of Array.from(roots.values())) {
    const list = (replies.get(root.id) ?? []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at))
    const last = list.length > 0 ? list[list.length - 1] : null
    const loggedAt = opts.doneLog?.[root.id]
    const lastIsDone =
      last !== null &&
      (isDoneReply(last.message ?? '', doneReply) ||
        (loggedAt !== undefined && Date.parse(last.created_at) <= loggedAt + DONE_LOG_SLACK_MS))
    const doneBefore = !lastIsDone && (loggedAt !== undefined || list.some((r) => isDoneReply(r.message ?? '', doneReply)))
    threads.push({
      id: root.id,
      nodeId: root.client_meta?.node_id ?? null,
      pin: pinOf(root),
      pageId: null,
      author: { name: root.user?.handle ?? 'Bilinmeyen', img: root.user?.img_url ?? null },
      createdAt: root.created_at,
      lastAt: last !== null && last.created_at > root.created_at ? last.created_at : root.created_at,
      message: root.message ?? '',
      replies: list.length,
      mentionsMe: mentions(root.message ?? '', opts.me) || list.some((r) => mentions(r.message ?? '', opts.me)),
      done: lastIsDone,
      doneBefore
    })
  }
  return threads.sort((a, b) => b.lastAt.localeCompare(a.lastAt))
}

/** Detay grupları: önce sana yazılanlar, sonra diğerleri; "Düzeltildi" yazılanlar ayrı (özet sayısına girmez). */
export function groupThreads(threads: readonly CommentThread[]): {
  mine: CommentThread[]
  others: CommentThread[]
  done: CommentThread[]
} {
  const mine: CommentThread[] = []
  const others: CommentThread[] = []
  const done: CommentThread[] = []
  for (const t of threads) (t.done ? done : t.mentionsMe ? mine : others).push(t)
  return { mine, others, done }
}

/** Kapsam: "Bu sayfa" yalnızca bağlı katmanı açık sayfada olanlar; sayfası bilinmeyen (kanvasa sabitli, silinmiş katman) yalnızca "Tümü"de. */
export type CommentScope = 'page' | 'all'

export function threadsInScope(threads: readonly CommentThread[], scope: CommentScope, pageId: string | null): CommentThread[] {
  if (scope === 'all') return threads.slice()
  return threads.filter((t) => pageId !== null && t.pageId === pageId)
}

