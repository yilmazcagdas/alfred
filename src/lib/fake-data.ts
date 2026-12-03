// Veri Giriş Uzmanı · diğer alanlar: saf mantık. Metin katmanının hangi alan olduğunu bulur (ad, telefon, sipariş no…)
// ve Türkçe, gerçekçi değer üretir. Figma API'sine dokunmaz, test edilebilir. Dış veri gerekmez; ürün verisi
// bağlıysa mağaza, ürün ve kategori adları oradan gelir.
// Şirkete göre değişen biçimler ayardan: sipariş numarası kalıbı ve kupon kelimeleri (company/data.json `fields`).
// Tarihe dokunmaz (Tarih Sayar'ın işi); yalnızca bileşenin boş tarih yer tutucusunu ("00.00.0000") doldurur.

import { config } from '../config'
import { addDays, findDates, MONTHS, type SimpleDate } from './dates'

export type FakeKind =
  | 'full-name'
  | 'masked-name'
  | 'email'
  | 'phone'
  | 'address'
  | 'city-district'
  | 'city'
  | 'order-no'
  | 'tracking-no'
  | 'carrier'
  | 'coupon'
  | 'store'
  | 'search-term'
  | 'category-name'
  | 'brand'
  | 'product-name'
  | 'trade-name'
  | 'tax-no'
  | 'mersis-no'
  | 'company-address'
  | 'placeholder-date'

export const FAKE_KIND_TITLES: Record<FakeKind, string> = {
  'full-name': 'Ad soyad',
  'masked-name': 'Gizli ad',
  email: 'E-posta',
  phone: 'Telefon',
  address: 'Adres',
  'city-district': 'İlçe / İl',
  city: 'İl',
  'order-no': 'Sipariş no',
  'tracking-no': 'Kargo takip no',
  carrier: 'Kargo firması',
  coupon: 'Kupon kodu',
  store: 'Mağaza',
  'search-term': 'Arama',
  'category-name': 'Kategori',
  brand: 'Marka',
  'product-name': 'Ürün adı',
  'trade-name': 'Ticaret unvanı',
  'tax-no': 'Vergi kimlik no',
  'mersis-no': 'Mersis no',
  'company-address': 'Merkez adresi',
  'placeholder-date': 'Tarih'
}

/** Yer tutucudan (alanın başlığıyla) doldurulan türler: katmana not düşülür, "Başka veri" yeniden değiştirebilir. */
export const CONTEXT_KINDS: ReadonlySet<FakeKind> = new Set<FakeKind>(['search-term', 'category-name', 'brand', 'product-name', 'store'])

/** Metinde doldurulacak aralık. Etiketli metinde ("Sipariş no: 2136…") yalnızca değer kısmı. */
export interface DetectedField {
  kind: FakeKind
  start: number
  end: number
}

// ---------- Tanıma ----------

const lower = (s: string) => s.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()

/** Etiket ya da katman adı → alan. Sıra önemli: "kargo takip no" takip no, sipariş no değil. */
const LABELS: [FakeKind, RegExp][] = [
  ['tracking-no', /(takip (no|numarası|numaran|kodu)|tracking)/],
  ['order-no', /(sipariş (no|numarası|numaran|kodu)|order (no|number|id))/],
  ['carrier', /(kargo (firması|şirketi)|carrier|cargo company)/],
  ['coupon', /(kupon( kodu)?|indirim kodu|promo( code)?|coupon( code)?)$/],
  ['phone', /(telefon|cep (no|numarası)|gsm|phone|^tel\.?$)/],
  ['email', /(e-?posta|e-?mail|^mail)/],
  ['tax-no', /(vergi (kimlik )?(no|numarası)|^vkn$)/],
  ['mersis-no', /mersis/],
  ['trade-name', /(ü|u)nvan/],
  ['company-address', /(merkez|şirket|firma) adres/],
  ['address', /(adres|address)/],
  ['city-district', /^(il ?\/ ?ilçe|ilçe ?\/ ?il)$/],
  ['city', /^(il|şehir|city)$/],
  ['store', /^(mağaza|satıcı|store|seller)( adı| name)?$/],
  ['full-name', /^(ad soyad|ad-soyad|adı soyadı|isim soyisim|isim|name|full ?name|name surname|customer( name)?|user ?name|kullanıcı adı|alıcı( adı)?|teslim alan|müşteri( adı)?)$/]
]

/** Etiket yazısından alan ("Vergi Kimlik Numarası" → tax-no). */
export function kindFromLabel(label: string): FakeKind | null {
  const l = lower(label).replace(/[:*]+$/, '').trim()
  if (l === '' || l.length > 40) return null
  for (const [kind, re] of LABELS) if (re.test(l)) return kind
  return null
}

/** Metnin kendisi etiket mi ("Telefon numaran", "Sipariş no:"). Bunlar doldurulmaz. */
function looksLikeLabel(text: string): boolean {
  return /:\s*$/.test(text) || kindFromLabel(text) !== null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i
const PHONE = /^(\+?90[\s-]?)?\(?0?\s?5[\d*]{2}\)?[\s-]?[\d*]{3}[\s-]?[\d*]{2}[\s-]?[\d*]{2}$/
const TRACKING = /^\d{13,14}$/
const CARRIER = /^(yurtiçi|yurtici|aras|sürat|surat|mng|ptt|ups|dhl|kolay gelsin|sendeo|horoz)( kargo)?$/i
const ADDRESS = /(^|\s)(mah\.?|mahallesi|cad\.?|caddesi|sok\.?|sokak|sk\.|bulvarı|blv\.)(\s|$)/i
const MASKED_NAME = /^[A-ZÇĞİÖŞÜ]\*+( [A-ZÇĞİÖŞÜ]\*+)+$/
const PLACEHOLDER_NAMES = /^(john doe|jane doe|name surname|isim soyisim|ali veli|ad soyadı)$/i

/** Ayardaki sipariş no kalıbına uyan metin ("2#######42#" → 2 ile başlayan 12 hane, sonu 42X). Kalıp yoksa hiçbir şey. */
function orderPattern(): RegExp | null {
  const p = config().fields.orderNumber
  if (p === '') return null
  return new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/#/g, '\\d')}$`)
}

/** Metin bir il adı mı (Türkçe harf ve büyük/küçük önemsiz). */
export function isCityName(text: string): boolean {
  const l = lower(text)
  return ALL_CITIES.some((c) => lower(c) === l)
}

function looksLikeName(text: string): boolean {
  if (PLACEHOLDER_NAMES.test(text.trim())) return true
  const words = text.trim().split(/\s+/)
  if (words.length < 2 || words.length > 3) return false
  if (!words.every((w) => /^[A-ZÇĞİÖŞÜ][a-zçğıöşü]+$/.test(w))) return false
  const first = lower(words[0])
  const last = lower(words[words.length - 1])
  return FIRST_NAMES.some((n) => lower(n) === first) && LAST_NAMES.some((n) => lower(n) === last)
}

/** Yalnızca metnin biçiminden alan. */
function kindFromContent(text: string): FakeKind | null {
  const t = text.trim()
  if (t === '' || t.length > 120) return null
  if (EMAIL.test(t)) return 'email'
  if (orderPattern()?.test(t)) return 'order-no'
  if (TRACKING.test(t)) return 'tracking-no'
  if (PHONE.test(t) && (t.match(/[\d*]/g) ?? []).length >= 10) return 'phone'
  if (CARRIER.test(t)) return 'carrier'
  if (MASKED_NAME.test(t)) return 'masked-name'
  if (t.length > 15 && ADDRESS.test(t)) return 'address'
  if (/^[^/\s]+( [^/\s]+)? \/ [^/]+$/.test(t) && isCityName(t.split('/')[1])) return 'city-district'
  if (isCityName(t)) return 'city'
  if (looksLikeName(t)) return 'full-name'
  return null
}

/**
 * Metin katmanının doldurulacak alanını bulur.
 * Sıra: (1) metnin içindeki etiket "Sipariş no: 2136…" → yalnızca değer; (2) hemen önündeki etiket katmanı;
 * (3) katmana verilmiş ad (Telefon, Order Number), metnin kendisi etiket değilse; (4) metnin biçimi.
 * Tarih içeren metin hiç doldurulmaz (Tarih Sayar'ın işi).
 */
export function detectField(text: string, layerName: string, prevLabel: string | null, today: SimpleDate): DetectedField | null {
  if (text.trim() === '' || text.length > 160) return null
  if (findDates(text, today).length > 0) return null
  const inline = /^(\s*)([^:\n]{2,30}?)\s*:\s*(\S[^\n]*?)\s*$/.exec(text)
  if (inline !== null) {
    const kind = kindFromLabel(inline[2])
    if (kind !== null) {
      const start = text.indexOf(inline[3], inline[1].length + inline[2].length)
      const value = inline[3]
      if (valueFits(kind, value)) return { kind, start, end: start + value.length }
    }
  }
  const whole = (kind: FakeKind): DetectedField => {
    const start = text.length - text.trimStart().length
    return { kind, start, end: text.trimEnd().length }
  }
  if (looksLikeLabel(text)) return null
  if (prevLabel !== null && /:\s*$/.test(prevLabel)) {
    const kind = kindFromLabel(prevLabel)
    if (kind !== null && valueFits(kind, text.trim())) return whole(kind)
  }
  if (lower(layerName) !== lower(text)) {
    const kind = kindFromLabel(layerName)
    if (kind !== null && valueFits(kind, text.trim())) return whole(kind)
  }
  const kind = kindFromContent(text)
  return kind === null ? null : whole(kind)
}

/** Etiketten gelen alan için değer makul mü (ör. telefonda rakam olmalı). */
function valueFits(kind: FakeKind, value: string): boolean {
  if (value.length > 120) return false
  switch (kind) {
    case 'phone':
    case 'order-no':
    case 'tracking-no':
    case 'tax-no':
    case 'mersis-no':
      return /\d/.test(value) && !/[a-zçğıöşü]{3}/i.test(value)
    case 'email':
      return value.includes('@')
    case 'coupon':
      return /^[A-Za-z0-9-]{3,20}$/.test(value)
    case 'address':
    case 'company-address':
      // Adres yazısında numara ya da Mah./Sk. olur; "Evim" gibi başlık adres değildir.
      return /\d/.test(value) || ADDRESS.test(value)
    default:
      return value.split(/\s+/).length <= 16
  }
}

// ---------- Yer tutucu + başlık bağlamı ----------
// "Chip Text", "Label", "Lorem ipsum…" gibi bileşenin kendi yer tutucusu. Ne yazılacağını önce yer tutucunun kendisi
// ("Cat Name", "Brand"), yoksa alanın başlığı ("Son Aramalarım", "Kategoriler") söyler. Liste bilerek dar.

const PLACEHOLDER_TEXT =
  /^(chip text|chip|button( text)?|label( text)?|text|title|tab( text| name)?|item( name)?|tag( text)?|placeholder|value|metin|başlık|etiket|yazı|search term|keyword|cat(egory)? name|category|brand( name)?|product( name| title)?|store name|seller ?name|lorem ipsum.*)$/i

/** Bileşenin yer tutucu yazısı mı ("Chip Text", "Lorem ipsum…"). */
export function isPlaceholderText(text: string): boolean {
  const t = text.trim()
  return t.length > 0 && t.length <= 160 && PLACEHOLDER_TEXT.test(t)
}

const CONTEXT: [FakeKind, RegExp][] = [
  ['search-term', /(arama|aranan|search|keyword)/],
  ['category-name', /(kategori|category|cat name)/],
  ['brand', /(marka|brand)/],
  ['store', /(mağaza|satıcı|store|seller)/],
  ['product-name', /(ürün|baktı|favori|öneri|beğen|sepet|kampanya|fırsat|product|recently|viewed)/]
]

function contextKind(s: string): FakeKind | null {
  const l = lower(s)
  for (const [kind, re] of CONTEXT) if (re.test(l)) return kind
  return null
}

/** Yer tutucu yazının yerine ne gelir. Lorem ipsum yalnızca başlık ürün söylüyorsa (paragrafa ürün adı yazılmasın). */
export function placeholderKind(text: string, layerName: string, heading: string | null): FakeKind | null {
  if (!isPlaceholderText(text)) return null
  const lorem = /^lorem ipsum/i.test(text.trim())
  if (!lorem) {
    const own = contextKind(`${text} ${layerName}`)
    if (own !== null) return own
  }
  if (heading === null) return null
  const kind = contextKind(heading)
  if (lorem && kind !== 'product-name') return null
  return kind
}

// ---------- Yer tutucu tarih ----------
// "00.00.0000", "00 Ay 0000 00:00": bileşenin boş tarihi. Geçerlilik / bitiş / teslimat bildiren yazıda ileri,
// diğerlerinde geçmiş tarih. Gerçek tarihe dokunulmaz.

const PH_NUMERIC = /\b00([./-])00\1(0000|00)\b/
const PH_LONG = /\b00 (ay|month) (0000)\b/i
const PH_TIME = /\b00:00\b/

export function isPlaceholderDate(text: string): boolean {
  return PH_NUMERIC.test(text) || PH_LONG.test(text)
}

export function fillPlaceholderDate(text: string, today: SimpleDate, r: () => number): string | null {
  if (!isPlaceholderDate(text)) return null
  const future = /(geçerli|son kullanma|bitiş|biter|kadar|teslim|kampanya)/i.test(text)
  const d = addDays(today, future ? 3 + Math.floor(r() * 28) : -(3 + Math.floor(r() * 88)))
  const two = (n: number) => String(n).padStart(2, '0')
  let out = text.replace(PH_NUMERIC, (_m, sep: string, y: string) => [two(d.d), two(d.m), y.length === 2 ? String(d.y).slice(2) : String(d.y)].join(sep))
  out = out.replace(PH_LONG, `${d.d} ${MONTHS[d.m - 1]} ${d.y}`)
  if (PH_TIME.test(out)) out = out.replace(PH_TIME, future ? '23:59' : `${two(9 + Math.floor(r() * 13))}:${two(Math.floor(r() * 12) * 5)}`)
  return out
}

// ---------- Üretim ----------

/** FNV-1a; aynı anahtar her seferinde aynı sayıyı verir. */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

/** Anahtara bağlı sayı üreteci (mulberry32). */
export function rng(key: string): () => number {
  let a = hash(key)
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)]
const digits = (r: () => number, n: number) => Array.from({ length: n }, () => String(Math.floor(r() * 10))).join('')

export interface Person {
  first: string
  last: string
  city: string
  district: string
  address: string
  emailUser: string
  emailDomain: string
  phone: string
}

const ASCII: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' }
const ascii = (s: string) => lower(s).replace(/[çğıöşüâîû]/g, (c) => ASCII[c]).replace(/[^a-z0-9]/g, '')

/** Bir çalıştırmadaki kişi. Aynı tohum aynı kişi: Desktop ve mobil ekran aynı kişiyi gösterir. */
export function personFor(seed: number): Person {
  const r = rng(`person:${seed}`)
  const first = pick(r, FIRST_NAMES)
  const last = pick(r, LAST_NAMES)
  const [city, districts] = pick(r, CITY_DISTRICTS)
  const district = pick(r, districts)
  const street = `${pick(r, STREETS)} ${r() < 0.4 ? 'Cad.' : 'Sok.'}`
  const no = 1 + Math.floor(r() * 120)
  const flat = 1 + Math.floor(r() * 24)
  const address = `${pick(r, NEIGHBOURHOODS)} Mah. ${street} No: ${no} Daire: ${flat} ${district} / ${city}`
  const style = Math.floor(r() * 3)
  const emailUser =
    style === 0 ? `${ascii(first)}.${ascii(last)}` : style === 1 ? `${ascii(first)}${ascii(last)}${10 + Math.floor(r() * 89)}` : `${ascii(first)[0]}${ascii(last)}`
  const emailDomain = pick(r, ['gmail.com', 'gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com'])
  const phone = `${pick(r, OPERATOR_PREFIXES)}${digits(r, 7)}`
  return { first, last, city, district, address, emailUser, emailDomain, phone }
}

/** Şablondaki rakam (ve * maske) yuvalarını sağdan doldurur: "0533 *** ** 15" maskesi korunur. */
function fillDigitsFromRight(template: string, value: string): string {
  const chars = template.split('')
  let j = value.length - 1
  for (let i = chars.length - 1; i >= 0 && j >= 0; i--) {
    if (/\d/.test(chars[i])) chars[i] = value[j--]
    else if (chars[i] === '*') j--
  }
  return chars.join('')
}

/** Rakam → rakam, harf → harf; diğer karakterler korunur (kupon, takip no). */
function fillPattern(template: string, r: () => number): string {
  const LETTERS = 'ABCDEFGHJKLMNPRSTUVYZ'
  return template.replace(/[0-9A-Za-z]/g, (c, i: number) => {
    if (/\d/.test(c)) return String(i === 0 ? 1 + Math.floor(r() * 9) : Math.floor(r() * 10))
    const l = LETTERS[Math.floor(r() * LETTERS.length)]
    return c === c.toUpperCase() ? l : l.toLowerCase()
  })
}

const isUpper = (s: string) => /[A-ZÇĞİÖŞÜ]/.test(s) && s === s.toLocaleUpperCase('tr')
const keepCase = (original: string, value: string) => (isUpper(original) ? value.toLocaleUpperCase('tr') : value)

/** Sipariş no: ayardaki kalıp (# rakam), yoksa 12 hane. İlk rakam sıfır olmaz. */
export function orderNumber(r: () => number): string {
  const pattern = config().fields.orderNumber || '############'
  let first = true
  return pattern.replace(/#/g, () => {
    const d = first ? 1 + Math.floor(r() * 9) : Math.floor(r() * 10)
    first = false
    return String(d)
  })
}

/** Kargo firmaları ve takip no uzunlukları. */
export const CARRIERS: { name: string; length: number }[] = [
  { name: 'Yurtiçi Kargo', length: 12 },
  { name: 'Aras Kargo', length: 13 },
  { name: 'Sürat Kargo', length: 14 },
  { name: 'MNG Kargo', length: 12 },
  { name: 'PTT Kargo', length: 13 }
]

const DEFAULT_COUPON_WORDS = ['YENI', 'HOSGELDIN', 'SEPET', 'INDIRIM', 'FIRSAT']

export interface FieldInput {
  kind: FakeKind
  /** Değişecek değer (etiketli metinde yalnızca değer kısmı) */
  value: string
}

export interface FillOptions {
  seed: number
  today: SimpleDate
  /** Mağaza adları (ürün verisinden); boşsa mağaza alanı doldurulmaz */
  stores: readonly string[]
  /** Ürün adları ve kategoriler (ürün verisinden); boşsa yedek listeler */
  productNames?: readonly string[]
  categories?: readonly string[]
}

/**
 * Bir ekrandaki alanların yeni değerleri (okuma sırasında). Değer alanın ekrandaki sırasına bağlı: aynı akışın
 * masaüstü ve mobil ekranı aynı verileri alır. Kişi (ad, e-posta, telefon, adres) tüm ekranlarda aynı.
 * Doldurulamayan alan null.
 */
export function fillScreen(fields: readonly FieldInput[], options: FillOptions): (string | null)[] {
  const { seed, today } = options
  const person = personFor(seed)
  const counters = new Map<FakeKind, number>()
  const indexOf = (kind: FakeKind) => {
    const i = counters.get(kind) ?? 0
    counters.set(kind, i + 1)
    return i
  }
  // Kargo firmaları önce: k. takip no, k. firmanın uzunluğunu alır.
  const carriers: { name: string; length: number }[] = []
  const carrierCount = fields.filter((f) => f.kind === 'carrier').length
  for (let k = 0; k < carrierCount; k++) carriers.push(pick(rng(`carrier:${seed}:${k}`), CARRIERS))
  const couponWords = config().fields.couponWords.length > 0 ? config().fields.couponWords : DEFAULT_COUPON_WORDS

  return fields.map((field) => {
    const k = indexOf(field.kind)
    const r = rng(`${field.kind}:${seed}:${k}`)
    const v = field.value
    switch (field.kind) {
      case 'full-name':
        return keepCase(v, `${person.first} ${person.last}`)
      case 'masked-name': {
        const other = personFor(seed * 31 + k + 1)
        return [other.first, other.last].map((w, i) => w[0] + '*'.repeat(Math.max(2, (v.split(' ')[i] ?? '***').length - 1))).join(' ')
      }
      case 'email':
        if (v.includes('*')) return `${person.emailUser.slice(0, 2)}***@${person.emailDomain}`
        return `${person.emailUser}@${person.emailDomain}`
      case 'phone': {
        const slots = (v.match(/[\d*]/g) ?? []).length
        if (slots < 10) return `0${person.phone.slice(0, 3)} ${person.phone.slice(3, 6)} ${person.phone.slice(6, 8)} ${person.phone.slice(8)}`
        return fillDigitsFromRight(v, person.phone)
      }
      case 'address':
        return person.address
      case 'city-district':
        return `${person.district} / ${person.city}`
      case 'city':
        return keepCase(v, person.city)
      case 'order-no':
        if (config().fields.orderNumber === '' && /^\d+$/.test(v) && v.length >= 6) return fillPattern(v, r)
        return orderNumber(r)
      case 'tracking-no': {
        const carrier = carriers[k]
        if (carrier !== undefined) return `${1 + Math.floor(r() * 9)}${digits(r, carrier.length - 1)}`
        if (/^\d{8,16}$/.test(v)) return fillPattern(v, r)
        return `${1 + Math.floor(r() * 9)}${digits(r, 11)}`
      }
      case 'carrier':
        return keepCase(v, carriers[k].name)
      case 'coupon':
        if (/^[A-Z0-9]{4,16}$/.test(v) && /\d/.test(v) && /[A-Z]/.test(v) && r() < 0.5) return fillPattern(v, r)
        return `${pick(r, couponWords)}${pick(r, ['25', '50', '75', '100', '150', '200', '250'])}`
      case 'store':
        return options.stores.length === 0 ? null : nth(options.stores, 'store', seed, k)
      case 'search-term':
        return keepCase(v, nth(SEARCH_TERMS, 'search', seed, k))
      case 'category-name':
        return keepCase(v, nth(options.categories?.length ? options.categories : CATEGORIES, 'category', seed, k))
      case 'brand':
        return keepCase(v, nth(BRANDS, 'brand', seed, k))
      case 'product-name':
        return nth(options.productNames?.length ? options.productNames : FALLBACK_PRODUCTS, 'product', seed, k)
      case 'trade-name':
        return tradeNameFor(options.stores.length > 0 ? nth(options.stores, 'store', seed, k) : `${person.last} Grup`, r)
      case 'tax-no':
        return taxNumberFor(rng(`vkn:${seed}:${k}`))
      case 'mersis-no': {
        // Mersis no aynı sıradaki vergi numarasını içerir.
        const t = rng(`vkn:${seed}:${k}`)
        return mersisFor(taxNumberFor(t), t)
      }
      case 'company-address':
        return personFor(seed * 7 + k + 101).address
      case 'placeholder-date':
        return fillPlaceholderDate(v, today, r)
    }
  })
}

/** Listeden tohuma göre karışık sırayla k. öğe: aynı ekranda tekrar etmez (liste yettikçe). */
function nth(list: readonly string[], key: string, seed: number, k: number): string {
  const r = rng(`${key}:${seed}`)
  const order = list.map((item) => ({ item, w: r() })).sort((a, b) => a.w - b.w)
  return order[k % order.length].item
}

// ---------- Şirket bilgileri (Türkiye) ----------

const COMPANY_SUFFIXES = [
  'Ticaret Limited Şirketi',
  'Sanayi ve Ticaret Limited Şirketi',
  'Pazarlama ve Ticaret Anonim Şirketi',
  'İç ve Dış Ticaret Anonim Şirketi'
]

/** "teknoloji dünyası" → "Teknoloji Dünyası Ticaret Limited Şirketi". Mağaza adındaki şirket eki atılır. */
export function tradeNameFor(store: string, r: () => number): string {
  const base = store
    .replace(/\b(ltd\.?|ltd\.? şti\.?|a\.ş\.?|anonim şirketi|limited şirketi)\s*$/i, '')
    .trim()
    .split(/\s+/)
    .map((w) => (w === '' ? w : w[0].toLocaleUpperCase('tr') + w.slice(1)))
    .join(' ')
  return `${base} ${COMPANY_SUFFIXES[Math.floor(r() * COMPANY_SUFFIXES.length)]}`
}

/** 10 haneli vergi kimlik numarası; son hane gerçek VKN denetim algoritmasıyla. */
export function taxNumberFor(r: () => number): string {
  const d: number[] = [1 + Math.floor(r() * 9)]
  for (let i = 1; i < 9; i++) d.push(Math.floor(r() * 10))
  return d.join('') + String(taxCheckDigit(d))
}

export function taxCheckDigit(first9: readonly number[]): number {
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const tmp = (first9[i] + 9 - i) % 10
    let v = (tmp * 2 ** (9 - i)) % 9
    if (tmp !== 0 && v === 0) v = 9
    sum += v
  }
  return (10 - (sum % 10)) % 10
}

/** Mersis no: 16 hane = 0 + vergi numarası + 5 haneli sıra. */
export function mersisFor(taxNumber: string, r: () => number): string {
  return `0${taxNumber}000${String(10 + Math.floor(r() * 30)).padStart(2, '0')}`
}

// ---------- Genel veri (Türkiye; herhangi bir şirkete ait değil) ----------

export const SEARCH_TERMS = [
  'güneş gözlüğü', 'klima', 'airfryer', 'robot süpürge', 'bluetooth kulaklık', 'spor ayakkabı', 'kahve makinesi', 'laptop',
  'akıllı saat', 'nevresim takımı', 'termos', 'bebek arabası', 'mont', 'kar botu', 'parfüm', 'nemlendirici krem', 'şampuan',
  'çaydanlık', 'tencere seti', 'ütü', 'saç kurutma makinesi', 'oyuncu mouse', 'monitör', 'tablet', 'powerbank',
  'kamp sandalyesi', 'bisiklet', 'yoga matı', 'çalışma masası', 'ofis sandalyesi', 'halı', 'abajur', 'kedi maması',
  'kol saati', 'deri cüzdan', 'sırt çantası', 'valiz', 'telefon kılıfı', 'şarj aleti'
]

const BRANDS = [
  'Apple', 'Samsung', 'Xiaomi', 'Philips', 'Arzum', 'Karaca', 'Tefal', 'Bosch', 'Dyson', 'Nike', 'adidas', 'Puma',
  'Skechers', 'LEGO', "L'Oréal", 'Nivea', 'Fakir', 'Vestel', 'Arçelik', 'Lenovo', 'Asus', 'HP', 'Sony', 'JBL', 'Casio'
]

const CATEGORIES = [
  'Elektronik', 'Giyim', 'Ev ve Yaşam', 'Kozmetik', 'Spor', 'Süpermarket', 'Kitap', 'Oyuncak', 'Bahçe', 'Evcil Hayvan'
]

const FALLBACK_PRODUCTS = [
  'Güneş Gözlüğü', 'Inverter Klima 12000 BTU', 'Airfryer 4 L', 'Robot Süpürge', 'Bluetooth Kulaklık', 'Koşu Ayakkabısı',
  'Filtre Kahve Makinesi', 'Akıllı Saat', 'Çelik Termos 750 ml', 'Pamuklu Nevresim Takımı'
]

export const FIRST_NAMES = [
  'Ayşe', 'Fatma', 'Zeynep', 'Elif', 'Merve', 'Büşra', 'Esra', 'Selin', 'Ece', 'Deniz', 'Ceren', 'Gizem', 'Damla',
  'Buse', 'Melis', 'İrem', 'Sena', 'Derya', 'Hande', 'Nur', 'Özge', 'Seda', 'Tuğba', 'Yasemin', 'Gamze',
  'Mehmet', 'Mustafa', 'Ahmet', 'Ali', 'Emre', 'Burak', 'Can', 'Kerem', 'Murat', 'Oğuz', 'Serkan', 'Hakan',
  'Onur', 'Barış', 'Cem', 'Eren', 'Kaan', 'Arda', 'Tolga', 'Umut', 'Volkan', 'Yusuf', 'Furkan', 'Berk', 'Gökhan'
]

export const LAST_NAMES = [
  'Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Yıldırım', 'Aydın', 'Özdemir', 'Arslan',
  'Doğan', 'Kılıç', 'Aslan', 'Çetin', 'Kara', 'Koç', 'Kurt', 'Özkan', 'Şimşek', 'Polat', 'Korkmaz',
  'Güneş', 'Aktaş', 'Ateş', 'Bulut', 'Keskin', 'Tekin', 'Ünal', 'Güler', 'Uçar', 'Akın', 'Taş', 'Sarı',
  'Karaca', 'Erdem', 'Avcı', 'Bozkurt', 'Tunç', 'Akbulut', 'Coşkun', 'Kalkan', 'Turan', 'Aksoy'
]

const OPERATOR_PREFIXES = ['530', '531', '532', '533', '535', '536', '537', '538', '539', '541', '542', '543', '544', '545', '546', '505', '506', '507', '551', '552', '553', '554', '555']

/** Pek çok ilde bulunan mahalle ve sokak adları (belirli bir ilçeye bağlı değil). */
const NEIGHBOURHOODS = ['Atatürk', 'Cumhuriyet', 'Fatih', 'Yeni', 'Bahçelievler', 'Barbaros', 'Mimar Sinan', 'Yunus Emre', 'Hürriyet', 'İnönü', 'Fevzi Çakmak', 'Mevlana', 'Zafer']
const STREETS = ['Atatürk', 'Cumhuriyet', 'İstiklal', 'Gül', 'Lale', 'Menekşe', 'Çamlık', 'Okul', 'Papatya', 'Çınar', 'Akasya', 'Ihlamur', 'Kardelen', 'Zambak']

const CITY_DISTRICTS: [string, string[]][] = [
  ['İstanbul', ['Kadıköy', 'Beşiktaş', 'Üsküdar', 'Şişli', 'Sarıyer', 'Ataşehir', 'Bakırköy', 'Maltepe', 'Kartal', 'Pendik']],
  ['Ankara', ['Çankaya', 'Keçiören', 'Yenimahalle', 'Etimesgut', 'Mamak']],
  ['İzmir', ['Karşıyaka', 'Bornova', 'Konak', 'Buca', 'Çiğli']],
  ['Bursa', ['Nilüfer', 'Osmangazi', 'Yıldırım']],
  ['Antalya', ['Muratpaşa', 'Konyaaltı', 'Kepez']],
  ['Adana', ['Seyhan', 'Çukurova']],
  ['Konya', ['Selçuklu', 'Meram']],
  ['Eskişehir', ['Odunpazarı', 'Tepebaşı']],
  ['Kocaeli', ['İzmit', 'Gebze']],
  ['Gaziantep', ['Şahinbey', 'Şehitkamil']],
  ['Kayseri', ['Melikgazi', 'Kocasinan']],
  ['Mersin', ['Yenişehir', 'Mezitli']],
  ['Samsun', ['Atakum', 'İlkadım']],
  ['Muğla', ['Bodrum', 'Fethiye']]
]

const ALL_CITIES = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara', 'Antalya', 'Ardahan', 'Artvin', 'Aydın',
  'Balıkesir', 'Bartın', 'Batman', 'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale',
  'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Düzce', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir',
  'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkari', 'Hatay', 'Iğdır', 'Isparta', 'İstanbul', 'İzmir', 'Kahramanmaraş',
  'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri', 'Kilis', 'Kırıkkale', 'Kırklareli', 'Kırşehir', 'Kocaeli',
  'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Mardin', 'Mersin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde', 'Ordu', 'Osmaniye',
  'Rize', 'Sakarya', 'Samsun', 'Şanlıurfa', 'Siirt', 'Sinop', 'Sivas', 'Şırnak', 'Tekirdağ', 'Tokat', 'Trabzon',
  'Tunceli', 'Uşak', 'Van', 'Yalova', 'Yozgat', 'Zonguldak'
]
