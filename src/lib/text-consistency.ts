// obfedes: dosya içi tutarlılık. Saf mantık, Figma'ya dokunmaz.
// Kısa metinler (buton, başlık, etiket) taranan kapsamda büyük/küçük harf ya da baş/son noktalama farkıyla
// farklı yazılmışsa ("Sepete Ekle" / "Sepete ekle" / "Sepete ekle.") çoğunluğun yazımı önerilir.
// Sondaki iki nokta farkı (etiket "Toplam Tutar:" / başlık "Toplam Tutar") farklı metin sayılır.
// Yalnızca aynı roldeki metinler karşılaştırılır: filtre seçeneği "Fotoğraflı yorumlar" ile bölüm başlığı
// "Fotoğraflı Yorumlar" bilerek farklı yazılır (1.8.2, kullanıcı: "bu ne alaka").
// şirketin yazım düzenine aykırı yazım (`offStyle`) oy verse de öneri olmaz (1.10.2).

import { trLower } from './text-rules'

export interface ConsistencyText {
  id: string
  characters: string
  /** Arayüzdeki rol (`consistencyRole`); yalnızca aynı roldekiler karşılaştırılır. */
  role?: ConsistencyRole
  /** Yazım şirketin yazım düzenine aykırı (ör. boş durum başlığında Her Kelime Büyük): çoğunluk olsa da öneri olmaz. */
  offStyle?: boolean
}

export type ConsistencyRole = 'option' | 'title' | 'other'

const OPTION = /radio|checkbox|check box|toggle|switch|\bchip|option|filter|seçenek|filtre/i
const TITLE = /title|başlık|heading|section header/i

/** Rol, katmanın ve yakın atalarının (en fazla 4) adından: seçenek/filtre önce, sonra başlık. */
export function consistencyRole(names: readonly string[]): ConsistencyRole {
  const near = names.slice(0, 5)
  if (near.some((n) => OPTION.test(n))) return 'option'
  if (near.some((n) => TITLE.test(n))) return 'title'
  return 'other'
}

export interface Inconsistency {
  id: string
  before: string
  after: string
  /** Çoğunluk yok (iki yazım eşit sayıda): satır işaretsiz gelir */
  unsure: boolean
}

const MAX_WORDS = 6
const MAX_LENGTH = 48
const LETTER = /[A-Za-zÇĞİÖŞÜçğıöşü]/
const EDGE_PUNCT = /^[\s.,;:!?…·-]+|[\s.,;:!?…·-]+$/g

/** Boşluğu sadeleştirilmiş yazım (boşluk farkı ayrı kural: İki boşluk yan yana). */
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ')

/** Grup anahtarı: küçük harf, baş/son noktalama atılmış. Sondaki iki nokta atılmaz: "Toplam Tutar:" etiket,
 *  "Toplam Tutar" başlık/değer; görevleri farklı, bilerek öyle yazılır (2026-11-15, kullanıcı). */
export const consistencyKey = (s: string) => {
  const t = trLower(tidy(s))
  return t.replace(EDGE_PUNCT, '') + (/:\s*$/.test(t) ? ':' : '')
}

/** Tamamı büyük harf: rozet/etiket stili, bilerek böyle yazılmış sayılır, karşılaştırmaya girmez. */
const isAllCaps = (s: string) => s === s.toLocaleUpperCase('tr') && s !== s.toLocaleLowerCase('tr')

function eligible(s: string): boolean {
  const t = tidy(s)
  if (t.length === 0 || t.length > MAX_LENGTH || !LETTER.test(t)) return false
  if (/\d|@|https?:|www\./i.test(t)) return false
  if (t.split(' ').length > MAX_WORDS) return false
  return !isAllCaps(t)
}

/** Aynı anahtarda birden çok yazımı olan metinlerin kimlikleri (Figma tarafında yalnızca bunlar filtrelenir). */
export function inconsistencyCandidates(texts: readonly ConsistencyText[]): Set<string> {
  const groups = group(texts)
  const ids = new Set<string>()
  for (const members of Array.from(groups.values())) {
    if (new Set(members.map((m) => tidy(m.characters))).size > 1) for (const m of members) ids.add(m.id)
  }
  return ids
}

function group(texts: readonly ConsistencyText[]): Map<string, ConsistencyText[]> {
  const groups = new Map<string, ConsistencyText[]>()
  for (const t of texts) {
    if (!eligible(t.characters)) continue
    const text = consistencyKey(t.characters)
    if (text.length === 0) continue
    const key = `${t.role ?? 'other'}|${text}`
    const list = groups.get(key)
    if (list === undefined) groups.set(key, [t])
    else list.push(t)
  }
  return groups
}

/** Çoğunluktan farklı yazılan metinler; her biri için çoğunluğun yazımı. */
export function findInconsistencies(texts: readonly ConsistencyText[]): Inconsistency[] {
  const result: Inconsistency[] = []
  for (const members of Array.from(group(texts).values())) {
    if (new Set(members.map((m) => tidy(m.characters))).size < 2) continue
    // Yalnızca şirketin yazım düzenine uyan yazımlar öneri olabilir: bileşenin değiştirilmemiş "Henüz Seninle Liste Paylaşılmamış"
    // başlığı iki kopyada çoğunluk diye doğru yazılmış "Henüz seninle liste paylaşılmamış"ı bozuyordu (1.10.2).
    const offStyle = new Set(members.filter((m) => m.offStyle).map((m) => tidy(m.characters)))
    const counts = new Map<string, number>()
    for (const m of members) {
      const form = tidy(m.characters)
      if (!offStyle.has(form)) counts.set(form, (counts.get(form) ?? 0) + 1)
    }
    if (counts.size === 0) continue
    const ranked = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
    const [majority, top] = ranked[0]
    const unsure = ranked.length > 1 && ranked[1][1] === top
    for (const m of members) {
      if (tidy(m.characters) === majority) continue
      result.push({ id: m.id, before: m.characters, after: majority, unsure })
    }
  }
  return result
}
