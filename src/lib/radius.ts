// Radius rol kuralı (tasarım sisteminin radius kuralı): köşe bağlı olsa bile doğru token mı.
// Saf mantık. Kodda yalnızca token ADLARI durur; değerler her açılışta sistemden okunur (kesin kural 3).
// Yalnızca kesin kurallar; rol tablosunu addan tahmin etmek ve yükseklikten karar vermek yok (sistem: rol belirsizse
// yüksekliğe yaslanma, sisteme ilet). İç içe kuralı tek tahmin: dış kutu gerçekten kutu mu bilinemez.
//
// Ölçüm (gerçek bir akışta): 760 köşede
// tasarımcının kendi katmanında 0 bulgu. Kütüphane bileşenlerinin içindeki örnekler kuralları daralttı:
// 4 px'lik çizgi (Line, Progress Bar) kapsül sayılmaz; yalnızca üst köşeleri yuvarlak bottom sheet başlığı
// kenardan kenara sayılmaz; vurgu halkası (Wrapper for Highlight 6 ⊃ Input 6) iç içe kuralında tahmin.

import { config } from '../config'

export type RadiusRule = 'retired' | 'edge' | 'capsule' | 'name' | 'mobile' | 'nested'

/** Skala sırası (küçükten büyüğe). Emekliler yeni tasarımda seçilmez. */
const STEPS = ['radius/none', 'radius/small', 'radius/default', 'radius/medium', 'radius/large'] as const
const PILL = 'radius/pill'
const RETIRED: Record<string, string> = {
  'radius/x-small': 'radius/small',
  'radius/x-large': 'radius/large',
  'radius/2x-large': 'radius/large'
}

/** Bilinçli istisnalar (kapalı liste): kendi köşesi tablonun dışında. */
const EXCEPTIONS = /tooltip|search bubble/i

/** Kapsül sayılmak için kısa kenar en az bu kadar: 4 px'lik gösterge çizgisi `radius/small` alır (rol tablosu). */
const MIN_CAPSULE_SIDE = 16

export interface RadiusInput {
  /** Köşe değeri (yargılanan köşelerin en büyüğü) */
  value: number
  /** Bağlı `radius/*` değişkeninin adı; elle girilmişse null */
  bound: string | null
  w: number
  h: number
  /** Dört köşe de aynı ve sıfırdan büyük */
  allCorners: boolean
  /** Katman adı ve (kopyaysa) ana bileşen adı */
  names: string[]
  /** Üstündeki ekran; kütüphane dosyasında ya da ekran dışındaysa null (mobil ve kenar kuralı kapanır) */
  screen: { narrow: boolean; edgeToEdge: boolean } | null
  /** İçinde bulunduğu en yakın köşeli kutu */
  outer: { value: number; pill: boolean } | null
  /** Canlı sistemde bulunan token adları ve değerleri; kuraldaki ad yoksa o kural kapanır */
  scale: Map<string, number>
}

export interface RadiusVerdict {
  rule: RadiusRule
  /** Önerilen token adı */
  target: string
  /** Tahmin: toplu seçime işaretsiz girer */
  unsure: boolean
  /** Satırdaki neden */
  reason: string
}

export function isCapsule(i: Pick<RadiusInput, 'value' | 'w' | 'h' | 'allCorners'>): boolean {
  const short = Math.min(i.w, i.h)
  return i.allCorners && short >= MIN_CAPSULE_SIDE && i.value >= short / 2 - 0.5
}

/** Köşe kurala uymuyorsa ne olmalı. Uyuyorsa ya da karar verilemiyorsa null. Kural sırası sistemin karar sırası. */
export function radiusVerdict(i: RadiusInput): RadiusVerdict | null {
  // Kural seti şirketin kararı: ayarda açılmadıysa hiç bakılmaz (libraries.json `rules.radiusRules`).
  if (!config().system.radiusRules) return null
  if (i.value <= 0) return null
  if (i.names.some((n) => EXCEPTIONS.test(n))) return null
  const has = (name: string) => i.scale.has(name)
  const verdict = (rule: RadiusRule, target: string, reason: string, unsure = false): RadiusVerdict | null =>
    has(target) && target !== i.bound ? { rule, target, unsure, reason } : null

  // Emekli token: tablodaki en yakın seviye.
  const retired = i.bound === null ? undefined : RETIRED[i.bound]
  if (retired !== undefined) return verdict('retired', retired, 'Emekli token, yeni tasarımda seçilmez')

  // 01 · Kenardan kenara uzanan alanın köşesi olmaz (yalnızca üst köşesi yuvarlak bottom sheet başlığı değil).
  if (i.screen?.edgeToEdge === true && i.allCorners) return verdict('edge', 'radius/none', 'Kenardan kenara uzanan alanın köşesi olmaz')

  // 02 · Daire ya da kapsül biçimi pill alır; adında Pill geçen bileşen pill.
  const pill = i.bound === PILL || (i.bound === null && isCapsule(i))
  if (!pill && i.bound !== null && isCapsule(i)) return verdict('capsule', PILL, 'Daire ya da kapsül biçim pill alır')
  if (!pill && i.names.some((n) => /\bpill\b/i.test(n))) return verdict('name', PILL, 'Adında Pill geçen bileşen pill biçimlidir')
  if (pill) return null
  // Adında Chip geçen bileşen 8 (Input Chip istisnası da 8).
  if (i.names.some((n) => /\bchip\b/i.test(n)) && i.value !== i.scale.get('radius/medium'))
    return verdict('name', 'radius/medium', 'Adında Chip geçen bileşen sekiz radius kullanır')

  // Mobilde en büyük köşe 8.
  const medium = i.scale.get('radius/medium')
  if (i.screen?.narrow === true && medium !== undefined && i.value > medium) return verdict('mobile', 'radius/medium', 'Mobilde en büyük köşe 8')

  // 05 · İçteki köşe dıştakinden en az bir kademe küçük (none ve pill dışarıda).
  if (i.outer !== null && !i.outer.pill && i.outer.value > 0 && i.bound !== 'radius/none' && i.value >= i.outer.value) {
    const below = stepBelow(i.outer.value, i.scale)
    if (below !== null) return verdict('nested', below, `İçteki köşe dıştakinden küçük olur (dış köşe ${formatValue(i.outer.value)})`, true)
  }
  return null
}

/** Değerin bir kademe altındaki token (skala sırası canlı değerlerden). */
export function stepBelow(value: number, scale: Map<string, number>): string | null {
  const steps = STEPS.filter((n) => scale.has(n) && n !== 'radius/none').map((n) => ({ n, v: scale.get(n) as number }))
  const smaller = steps.filter((s) => s.v < value).sort((a, b) => b.v - a.v)[0]
  return smaller?.n ?? null
}

const formatValue = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
