// Min-Max Testi: saf mantık. Bir alanın kırılma noktasını bulmak için metni/sayıyı büyütme, kutu ölçüleri.
// Figma tarafı src/scan/longtext.ts (testi yerinde yapar, sonunda her şeyi asıl hâline döndürür).
//
// Soru (kullanıcı tanımı): "Bu fiyat kaç TL olunca alandan taşar, 1 TL olunca nasıl görünür?"
// Fiyat/sayı içeren metinde yalnızca sayı büyür ("Alt Limit:1.000TL" → "Alt Limit:99.999TL"); düz metin karakter karakter uzar.

const LETTER = /[A-Za-zÇĞİÖŞÜçğıöşü]/g
const LETTER_ONE = /[A-Za-zÇĞİÖŞÜçğıöşü]/
const BACK_VOWEL = /[aıouAIOU]/
const VOWEL = /[aeıioöuüAEIİOÖUÜ]/g

/** Sayının en fazla tam kısım basamağı: 99.999.999 (gerçekçi tavan; burada da sığıyorsa "sorun yok"). */
export const MAX_INT_DIGITS = 8
/** Yüzde için tavan: %99. */
export const MAX_PERCENT_DIGITS = 2

/** En az 3 harf: düz metin olarak uzatılabilir. */
export function isLengthenable(text: string): boolean {
  return (text.match(LETTER)?.length ?? 0) >= 3
}

export interface NumberSlot {
  start: number
  end: number
  intDigits: number
  decimals: number
  percent: boolean
}

const NUMBER = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g
const DATE_OR_TIME = /\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d{1,2}:\d{2}/

/**
 * Metindeki test edilecek sayı (fiyat, adet, limit). Tarih/saat içeren metinde yok; harfe yapışık sayı (k12) ve
 * yıl gibi duran 19xx/20xx atlanır. Birden çok sayı varsa basamağı en çok olan.
 */
export function findNumber(text: string): NumberSlot | null {
  if (DATE_OR_TIME.test(text)) return null
  let best: NumberSlot | null = null
  for (const m of Array.from(text.matchAll(NUMBER))) {
    const raw = m[0]
    const start = m.index ?? 0
    const end = start + raw.length
    const before = text.charAt(start - 1)
    if (LETTER_ONE.test(before)) continue
    if (/^(19|20)\d\d$/.test(raw)) continue
    const [intPart, decPart] = raw.split(',')
    const intDigits = intPart.replace(/\./g, '').replace(/^0+(?=\d)/, '').length
    const percent = before === '%' || text.charAt(end) === '%'
    const slot = { start, end, intDigits, decimals: decPart?.length ?? 0, percent }
    if (best === null || slot.intDigits > best.intDigits) best = slot
  }
  return best
}

/** Türkçe biçim: binlik nokta, küsurat virgül. */
export function formatNumber(intPart: string, decimals: number, decimalDigit: string): string {
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return decimals > 0 ? `${grouped},${decimalDigit.repeat(decimals)}` : grouped
}

/** Sayının yerine `digits` basamaklı en geniş değer (hepsi 9) konmuş metin. */
export function withMaxNumber(text: string, slot: NumberSlot, digits: number): string {
  return text.slice(0, slot.start) + formatNumber('9'.repeat(digits), slot.decimals, '9') + text.slice(slot.end)
}

/** Sayının yerine 1 konmuş metin (küsurat varsa 1,00). */
export function withMinNumber(text: string, slot: NumberSlot): string {
  return text.slice(0, slot.start) + formatNumber('1', slot.decimals, '0') + text.slice(slot.end)
}

/** Sayının denenecek basamak sayıları: şu ankiyle başlar (hepsi 9: aynı basamakta en geniş), tavana kadar. */
export function digitSteps(slot: NumberSlot): number[] {
  const max = slot.percent ? MAX_PERCENT_DIGITS : MAX_INT_DIGITS
  const steps: number[] = []
  for (let d = Math.max(1, slot.intDigits); d <= max; d++) steps.push(d)
  return steps
}

/**
 * Metni `extra` karakter uzatır. Ek, metnin kendi kelimelerinden döngüyle üretilir ("Sepete Ekle" → "Sepete Ekle Sep");
 * tek kelimelik metne Türkçe ek eklenir ("Kampanya" → "Kampanyalar"), çünkü kırılmayan uzun kelime en kötü durumdur.
 */
export function extend(text: string, extra: number): string {
  const body = text.replace(/\s+$/, '')
  if (extra <= 0) return text
  const words = (body.match(/\S+/g) ?? []).map((w) => w.replace(/[.,!?:;…)"'”’]+$/, '')).filter((w) => w !== '')
  let add: string
  if (words.length <= 1) {
    const word = words[0] ?? body
    const vowels = word.match(VOWEL) ?? []
    const last = vowels[vowels.length - 1] ?? 'a'
    let suffix = BACK_VOWEL.test(last) ? 'larınızdan' : 'lerinizden'
    if (word === word.toLocaleUpperCase('tr') && word !== word.toLocaleLowerCase('tr')) suffix = suffix.toLocaleUpperCase('tr')
    add = ''
    while (add.length < extra) add += suffix
    add = add.slice(0, extra)
  } else {
    let stream = ''
    for (let i = 0; stream.length < extra + 2; i++) stream += ' ' + words[i % words.length]
    add = stream.slice(0, extra)
    // Boşlukla biterse görünür uzunluk eksik kalır: boşluk yerine sonraki harf.
    if (add.endsWith(' ')) add = stream.slice(0, extra - 1) + stream.charAt(extra)
  }
  return body + add + text.slice(body.length)
}

/** Düz metnin denenecek en fazla ek karakteri: kendi uzunluğu kadar (iki katına çıkar), en az 20. */
export function textCeiling(text: string): number {
  const len = text.trim().length
  return Math.max(len, 20)
}

/** Düz metnin en kısa hâli: ilk kelime (tek kelimeyse kendisi). */
export function shortest(text: string): string {
  const first = text.trim().match(/\S+/)?.[0] ?? text
  return first.replace(/[.,!?:;…]+$/, '')
}

/** Görünen karakter sayısı (emoji tek). */
export function charLength(text: string): number {
  return Array.from(text.trim()).length
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** İç kutu dış kutunun dışına `tol` pikselden fazla çıkıyor mu. */
export function exceeds(inner: Box, outer: Box, tol = 1): boolean {
  return (
    inner.x < outer.x - tol ||
    inner.y < outer.y - tol ||
    inner.x + inner.width > outer.x + outer.width + tol ||
    inner.y + inner.height > outer.y + outer.height + tol
  )
}

/** İki kutu `tol` pikselden fazla üst üste biniyor mu. */
export function overlaps(a: Box, b: Box, tol = 1): boolean {
  return (
    a.x + a.width - tol > b.x &&
    b.x + b.width - tol > a.x &&
    a.y + a.height - tol > b.y &&
    b.y + b.height - tol > a.y
  )
}

export type LongTextIssueKind = 'truncated' | 'clipped' | 'overflow-self' | 'overflow' | 'collides' | 'pushed' | 'squeezed'
