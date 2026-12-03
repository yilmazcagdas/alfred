// Kullanım istatistikleri: saf mantık (Supabase `usage_events` satırlarını araç × kişi tablosuna çevirir).
// Kullanım = araçta iş yapmak (düzelt, doldur, sil, testi başlat…), yalnızca açmak sayılmaz.

import { config } from '../config'
import { FEATURES } from '../features'
import { normalizePersonName, personKey, teamName } from '../team/team'

/** İstatistik ekranını ve gelen kutusunu görebilenler: şirket ayarında (team.json `admins`), Figma profil adıyla karşılaştırılır. */
export const admins = (): string[] => config().team.admins

export function isAdmin(name: string | null | undefined): boolean {
  if (!name) return false
  const key = personKey(name)
  return admins().some((a) => personKey(a) === key)
}

const EXTRA: Record<string, string> = { notifications: 'Bildirimler', comments: 'Açık Yorumlar' }

/**
 * Hangi mesaj hangi aracın kullanımı sayılır (UI → main). Karakter Sayacı'nın düğmesi yok: metin seçiliyken sayım
 * gösterdiğinde sayılır (main.ts GET_SELECTED_TEXT). Bildirimler'de yalnızca kapak düzeltmeleri iş sayılır.
 */
export const USE_EVENTS: readonly (readonly [string, string])[] = [
  ['FILL_CARDS', 'product-cards'],
  ['APPLY_DATES', 'dates'],
  ['APPLY_TEXT', 'text'],
  ['IGNORE_WORD', 'text'],
  ['COLLECT_MEANING', 'text'],
  ['APPLY_PRICES', 'price'],
  ['APPLY_TOKENS', 'tokens'],
  ['RELINK_DETACHED', 'detached'],
  ['APPLY_TAILOR', 'tailor'],
  ['RUN_LONG_TEXT', 'longtext'],
  ['DELETE_CLEANUP', 'cleanup'],
  ['APPLY_QUARANTINE', 'quarantine'],
  ['COMPRESS_IMAGES', 'imagediet'],
  ['PLACE_IMAGES', 'imagediet'],
  ['IMAGES_DOWNLOADED', 'imagediet'],
  ['FINISH_OCR', 'textgrab'],
  ['APPLY_FLOWS', 'flows'],
  // Son Kontrol: özetten bir araca geçmek iş sayılır (tarama açılışta kendiliğinden koşar, açmak sayılmaz).
  ['OPEN_FROM_PREFLIGHT', 'preflight'],
  ['REPLY_COMMENTS', 'comments'],
  ['GO_TO_COVER', 'notifications'],
  ['SET_THUMBNAIL', 'notifications']
]

export function featureTitle(id: string): string {
  return EXTRA[id] ?? FEATURES.find((f) => f.id === id)?.title ?? id
}

/**
 * Kişi seçiliyken satır cümlesi için aracın belirtme hâli ("Sihirli Sayı Bulucu’yu"). Türkçe ek adın son kelimesine
 * ve iyelik ekine bağlı (Uzmanı’nı, Bulucu’yu), kuralla tutmaz; araç eklenince buraya da yazılır.
 */
const ACCUSATIVE: Record<string, string> = {
  'product-cards': 'Veri Giriş Uzmanı’nı',
  dates: 'Tarih Sayar’ı',
  price: 'Fiyat Düzenleyici’yi',
  text: 'obfedes’i',
  charcount: 'Karakter Sayacı’nı',
  textgrab: 'Metni Ver’i',
  flows: 'Akışları Diz’i',
  tokens: 'Sihirli Sayı Bulucu’yu',
  cleanup: 'OKB Birey’i',
  longtext: 'Min-Max Testi’ni',
  detached: 'Detach Avcısı’nı',
  quarantine: 'Karantina’yı',
  tailor: 'Bileşen Terzisi’ni',
  imagediet: 'Fit Görsel’i',
  preflight: 'Son Kontrol’ü',
  notifications: 'Bildirimler’i',
  comments: 'Açık Yorumlar’ı'
}

/** "Sihirli Sayı Bulucu’yu" + "5 kez kullandı"; listede olmayan araç ekten kaçınır ("X aracını"). */
export function usageSentence(id: string, count: number): { object: string; rest: string } {
  return { object: ACCUSATIVE[id] ?? `${featureTitle(id)} aracını`, rest: `${count} kez kullandı` }
}

export type UsageRow = { feature: string; user_id: string | null; user_name: string | null; at: string }
export type UsagePerson = { name: string; count: number }
export type UsageFeature = { feature: string; title: string; total: number; people: UsagePerson[] }

/**
 * Araç başına toplam ve kişi başına sayı. Kişi kimlikle gruplanır (ad değişse de aynı kişi), görünen ad en son
 * kayıttaki ad. Sıra: çok kullanılan önce; eşitlikte ada göre.
 */
export function summarize(rows: readonly UsageRow[]): UsageFeature[] {
  const byFeature = new Map<string, Map<string, { name: string; count: number; last: number }>>()
  for (const r of rows) {
    const key = r.user_id ?? (r.user_name ? `ad:${normalizePersonName(r.user_name)}` : 'anonim')
    const at = Date.parse(r.at) || 0
    let people = byFeature.get(r.feature)
    if (!people) byFeature.set(r.feature, (people = new Map()))
    const p = people.get(key)
    if (p) {
      p.count++
      if (at >= p.last && r.user_name) {
        p.name = teamName(r.user_name)
        p.last = at
      }
    } else {
      people.set(key, { name: r.user_name ? teamName(r.user_name) : 'Adı bilinmeyen', count: 1, last: at })
    }
  }
  const byCount = <T extends { count: number; name: string }>(a: T, b: T) =>
    b.count - a.count || a.name.localeCompare(b.name, 'tr')
  return Array.from(byFeature, ([feature, people]) => {
    const list = Array.from(people.values())
      .map(({ name, count }) => ({ name, count }))
      .sort(byCount)
    return { feature, title: featureTitle(feature), total: list.reduce((s, p) => s + p.count, 0), people: list }
  }).sort((a, b) => b.total - a.total || a.title.localeCompare(b.title, 'tr'))
}

export type UsageResult = { state: 'ok'; features: UsageFeature[] } | { state: 'error'; message: string }
