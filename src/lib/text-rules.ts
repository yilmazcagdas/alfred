// Metin aracının kuralları. Saf mantık: Figma'ya dokunmaz, tek bir metnin içindeki sorunları bulur.
// LLM yok. Yazım hataları gömülü sözlükle bulunur: altyazı sıklık listesi Zemberek-NLP ile süzülmüştür
// (scripts/zemberek), yani listedeki her kelime geçerli Türkçedir. Listede olmayan kelimede tek harflik hata aranır.

import { config } from '../config'
import { caseIssues, styleIssues, type TextRole } from './text-style'

export type TextIssueKind =
  | 'turkish-chars'
  | 'misspelled'
  | 'question-particle'
  | 'write-apart'
  | 'write-together'
  | 'brand'
  | 'repeated-word'
  | 'placeholder'
  | 'double-space'
  | 'punctuation'
  | 'inconsistent'
  | 'term'
  | 'formal-you'
  | 'button-case'
  | 'heading-case'
  | 'title-conjunction'
  | 'apostrophe'
  | 'email-domain'

export interface TextIssue {
  kind: TextIssueKind
  /** Değişecek aralık (metindeki konum) */
  start: number
  end: number
  /** Aralığın yerine yazılacak metin; null ise yalnızca bildirilir (ör. Lorem ipsum) */
  replacement: string | null
  /** Satırda gösterilen eski ve yeni hâl (boşluk gibi görünmeyen değişikliklerde komşu kelimelerle) */
  before: string
  after: string | null
  /** Tahmin: satır işaretsiz gelir, tasarımcı onaylamadan yazılmaz (ör. özel ad olabilecek kelimede harf önerisi) */
  unsure?: boolean
}

/** Bulgunun türüne göre başlık ve bölüm. Sıra ekrandaki sıra. */
export const ISSUE_INFO: Record<TextIssueKind, { title: string; group: 'spelling' | 'rules' }> = {
  'turkish-chars': { title: 'Türkçe karakter eksik', group: 'spelling' },
  misspelled: { title: 'Yanlış yazılmış kelime', group: 'spelling' },
  'question-particle': { title: 'Soru eki ayrı yazılır', group: 'spelling' },
  'write-apart': { title: 'Ayrı yazılır', group: 'spelling' },
  'write-together': { title: 'Bitişik yazılır', group: 'spelling' },
  brand: { title: 'Marka yazımı yanlış', group: 'spelling' },
  'repeated-word': { title: 'Aynı kelime iki kez yazılmış', group: 'spelling' },
  placeholder: { title: 'Örnek metin unutulmuş', group: 'rules' },
  'double-space': { title: 'İki boşluk yan yana', group: 'rules' },
  punctuation: { title: 'Noktalama yanlış', group: 'rules' },
  term: { title: 'Terim farklı yazılmış', group: 'spelling' },
  'email-domain': { title: 'E-posta adresi yanlış yazılmış', group: 'spelling' },
  inconsistent: { title: 'Aynı metin farklı yazılmış', group: 'rules' },
  'formal-you': { title: 'Hitap: sen, siz değil', group: 'rules' },
  'button-case': { title: 'Buton Her Kelime Büyük yazılır', group: 'rules' },
  'heading-case': { title: 'Mesaj başlığı cümle düzeninde yazılır', group: 'rules' },
  'title-conjunction': { title: 'Bağlaç küçük yazılır', group: 'rules' },
  apostrophe: { title: 'Kesme işareti farklı', group: 'rules' }
}

// ---------- Türkçe harf yardımcıları ----------

export const trLower = (s: string) => s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase()
export const trUpper = (s: string) => s.replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase()

const BACK = new Set(['a', 'ı', 'o', 'u'])

const FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' }
/** Küçük harfli kelimenin Türkçe harfsiz hâli: kaçmaz → kacmaz, ındirim → indirim */
export const fold = (lower: string) => lower.replace(/[çğıöşü]/g, (c) => FOLD[c])

// ---------- Sözlük ----------

/**
 * Listede olmayan kelimenin sıklık sınıfı. Listeye yalnızca Zemberek'in Türkçe diye çözümlediği kelimeler girer
 * (altyazıda en az 3 kez geçen; sınıf = log2 sıklık, en az 1). Listede olmayan kelime ya yanlış yazılmıştır ya da
 * Türkçe değildir (marka, İngilizce, özel ad).
 */
export const UNKNOWN_CLASS = 0

export interface Dictionary {
  /** Kelimenin sıklık sınıfı (log2 sıklık); listede yoksa UNKNOWN_CLASS */
  cls(lower: string): number
  /** Listede var mı */
  has(lower: string): boolean
  /** Geçerli Türkçe kelime mi: listede var ya da bilinen kök + sık ek (önek + i, yıl + sız, sistem + ce) */
  valid(lower: string): boolean
  /** Sık geçen İngilizce kelime mi (online, store, premium): Türkçe değilse dokunulmaz */
  foreign(lower: string): boolean
  /** Türkçe harfsiz hâle göre biçimler (en sık önce); bilinmiyorsa undefined */
  forms(folded: string): readonly string[] | undefined
}

/**
 * `src/lib/tr-words.ts` biçimindeki ham tablodan sözlük kurar ("sınıf|kelimeler" satırları, sık olan önce).
 * Kelimeler satır içinde alfabetik ve ön ek sıkıştırmalı: "3ler" = önceki kelimenin ilk 3 harfi + "ler".
 */
export function createDictionary(raw: string, english = '', suffixes = ''): Dictionary {
  const classes = new Map<string, number>()
  const groups = new Map<string, string[]>()
  for (const line of raw.split('\n')) {
    const bar = line.indexOf('|')
    if (bar < 0) continue
    const c = Number(line.slice(0, bar))
    let prev = ''
    for (const token of line.slice(bar + 1).split(' ')) {
      if (token === '') continue
      const digits = /^\d+/.exec(token)
      const w = digits === null ? token : prev.slice(0, Number(digits[0])) + token.slice(digits[0].length)
      prev = w
      classes.set(w, c)
      const k = fold(w)
      const g = groups.get(k)
      if (g === undefined) groups.set(k, [w])
      else g.push(w)
    }
  }
  const en = new Set(english.split(' '))
  const ends = new Set(suffixes.split(' '))
  const valid = (w: string) => {
    if (classes.has(w)) return true
    // Kök en az 3 harf ve listede; ek sık eklerden biri ve ilk ünlüsü kökün son ünlüsüyle uyumlu (kalın/ince).
    for (let i = 3; i <= w.length - 1; i++) {
      const tail = w.slice(i)
      if (!ends.has(tail)) continue
      const root = w.slice(0, i)
      if (!classes.has(root)) continue
      const rv = root.match(/[aeıioöuü]/g)
      const tv = /[aeıioöuü]/.exec(tail)
      if (rv === null || tv === null || BACK.has(rv[rv.length - 1]) === BACK.has(tv[0])) return true
    }
    return false
  }
  return {
    cls: (w) => classes.get(w) ?? UNKNOWN_CLASS,
    has: (w) => classes.has(w),
    valid,
    foreign: (w) => en.has(w),
    forms: (k) => groups.get(k)
  }
}

/**
 * Yazımı sabit markalar (büyük/küçük harf dahil). Iphone, IPhone, iphone → iPhone. Bu kelimelere Türkçe karakter
 * kuralı bakmaz. Bunlar herkesin bildiği markalar; şirketin kendi markaları ayardan eklenir (writing-rules.json `brands`).
 */
export const BRANDS = [
  'iPhone', 'iPad', 'iMac', 'iPod', 'iOS', 'iPadOS', 'macOS', 'watchOS', 'MacBook', 'AirPods', 'AirTag',
  'PlayStation', 'Xbox', 'YouTube', 'WhatsApp', 'TikTok', 'LinkedIn', 'PayPal', 'eBay', 'JBL', 'LG', 'HP',
  'GoPro', 'OnePlus', 'PlayStore', 'AppGallery', 'iyzico', 'Masterpass'
]
let brandCache: { source: readonly string[]; map: Map<string, string> } | null = null
function brandByLower(): Map<string, string> {
  const source = config().writing.brands
  if (brandCache === null || brandCache.source !== source)
    brandCache = { source, map: new Map([...BRANDS, ...source].map((b) => [b.toLowerCase(), b])) }
  return brandCache.map
}

/**
 * Tasarımlarda İngilizce geçen ve Türkçe harfsiz hâli bir Türkçe kelimeye denk gelen kelimeler
 * (Super → Süper, Sort → Şort). Bunlara dokunulmaz. Yeni yanlış alarm görülünce buraya eklenir (Türkçe harfsiz, küçük).
 */
const ENGLISH = new Set([
  'super', 'sort', 'bag', 'monitor', 'icon', 'design', 'kids', 'cool', 'cash', 'sock', 'ibm', 'sans', 'meter', 'mac'
])

/** Doğru biçimi yazılan kelimenin büyük/küçük harf düzenine uydurur: (Indirim, indirim) → İndirim */
function applyCase(written: string, correct: string): string {
  if (written.length !== correct.length) {
    // Harf eklenip çıkarıldıysa yalnızca genel düzen taşınır: TAMAMI BÜYÜK, Baş harf büyük ya da küçük.
    if (written.length > 1 && written === trUpper(written)) return trUpper(correct)
    if (written[0] !== trLower(written[0])) return trUpper(correct[0]) + correct.slice(1)
    return correct
  }
  let out = ''
  for (let i = 0; i < correct.length; i++) {
    const w = written[i]
    out += w !== trLower(w) ? trUpper(correct[i]) : correct[i]
  }
  return out
}

const skipWord = (word: string, lower: string) => ENGLISH.has(fold(lower)) || brandByLower().has(word.toLowerCase())

/**
 * Bir biçimin yazılana tercih edilmesi için gereken sıklık farkı (log2). 4 = 16 kat:
 * sinir/sınır gibi ikisi de yaygın olan yazımlara dokunulmaz.
 */
const TURKISH_CHARS_GAP = 4

/**
 * Kelimenin doğru yazımı; doğruysa ya da bilinmiyorsa null. Yalnızca Türkçe harf farkına bakar (kacmaz → kaçmaz,
 * Indirim → İndirim). Kelime olduğu gibi de yaygınsa (sinir/sınır) dokunulmaz.
 */
export function correctTurkishChars(word: string, dict: Dictionary): string | null {
  const lower = trLower(word)
  if (lower.length !== word.length || skipWord(word, lower)) return null
  const forms = dict.forms(fold(lower))
  if (forms === undefined || forms[0] === lower) return null
  if (dict.cls(lower) >= KNOWN_CLASS || dict.cls(forms[0]) - dict.cls(lower) < TURKISH_CHARS_GAP) return null
  const fixed = applyCase(word, forms[0])
  if (fixed === word) return null
  // Kural yalnızca EKSİK Türkçe harfi tamamlar: yazılmış bir Türkçe harfi asla geri almaz
  // (Şişli doğru; "sisli" daha sık geçiyor diye Sisli önerilmez).
  for (let i = 0; i < word.length; i++) {
    if (word[i] !== fixed[i] && ADDS[word[i]] !== fixed[i]) return null
  }
  return fixed
}

/** İzin verilen tek yönlü değişiklikler: Türkçe harfsiz yazılmış harf → Türkçe harf. */
const ADDS: Record<string, string> = {
  c: 'ç', C: 'Ç', g: 'ğ', G: 'Ğ', i: 'ı', I: 'İ', o: 'ö', O: 'Ö', s: 'ş', S: 'Ş', u: 'ü', U: 'Ü'
}

/** Bu sınıftan (≥ 256 geçiş) yaygın yazılan kelime gerçek kelime sayılır, düzeltilmez. */
const KNOWN_CLASS = 8

const ALPHABET = 'abcçdefgğhıijklmnoöprsştuüvyz'.split('')

/** Cümle sonunda duramayan bağlaçlar: "ihtiyacın va?" için "ve" önerilmez. */
const CONJUNCTIONS = new Set(['ve', 'ile', 'veya', 'ama', 'fakat', 'çünkü', 'ya'])

export interface SpellContext {
  /** Kelimeden sonra cümle bitiyor mu (? . ! ya da metin sonu) */
  atSentenceEnd?: boolean
}

/** Türkçe Q klavye: yanlış harf ve fazla harf yalnızca komşu tuşlarda aranır (Figma → Firma önerilmez). */
const KEY_ROWS = ['qwertyuıopğü', 'asdfghjklşi', 'zxcvbnmöç']
const NEIGHBORS = (() => {
  const map = new Map<string, Set<string>>()
  const link = (a: string | undefined, b: string | undefined) => {
    if (a === undefined || b === undefined) return
    if (!map.has(a)) map.set(a, new Set())
    if (!map.has(b)) map.set(b, new Set())
    map.get(a)!.add(b)
    map.get(b)!.add(a)
  }
  KEY_ROWS.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) {
      link(row[i], row[i + 1])
      // Alt sıradaki tuş, üst sıradaki iki tuşun arasında durur.
      const below = KEY_ROWS[r + 1]
      if (below !== undefined) {
        link(row[i], below[i])
        link(row[i + 1], below[i])
      }
    }
  })
  return map
})()
const adjacent = (a: string, b: string) => NEIGHBORS.get(a)?.has(b) ?? false

/** Kısa ve sesli harfsiz yazımlar kısaltmadır (sn, dk, tr, xl); kısa İngilizce kelimeler (go, no, my) Türkçe sayılmaz. */
const SHORT_FOREIGN = new Set([
  'go', 'no', 'so', 'to', 'my', 'up', 'os', 'id', 'ok', 'hi', 'me', 'we', 'us', 'be', 'do', 'he', 'it', 'is', 'at',
  'of', 'or', 'by', 'if', 'as', 'am', 'the', 'and', 'for', 'you', 'new', 'top', 'all', 'get', 'set', 'buy', 'pay',
  'now', 'off', 'app', 'api', 'faq', 'vip', 'web', 'pro', 'max', 'mini', 'plus', 'ref', 'nav', 'hex', 'lib', 'cta'
])

/**
 * Yanlış yazılmış kelime (LLM yok). Yalnızca sözlükte OLMAYAN kelimeye bakılır: liste Zemberek'le temizlendiği için
 * listede olan (ya da bilinen kök + sık ek olarak çözülen) her kelime geçerli Türkçedir ve düzeltilmez.
 * Denenen hatalar: eksik harf (va → var, Teslimt → Teslimat), komşu tuş yerine basılmış harf, iki kez ya da komşu
 * tuşa basılmış fazla harf (Korruma → Koruma), yer değiştirmiş iki harf (Sipraiş → Sipariş, teslimta → teslimat),
 * düşmüş Türkçe harf (zel → özel). Kısa kelimede aday yaygın olmalı, uzun kelimede listede olması yeter.
 * Tahmin (işaretsiz gelir): büyük harfle başlayan kelime (özel ad, model: Pova, Plise), iki aday yakınsa ya da
 * 5 harften uzun kelimenin son harfi değişiyorsa (Türkçe ekler sona gelir: Mağazay → Mağaza).
 * Kısaltma (JSON, KVKK, sn), marka ve İngilizce kelime (online, premium, go) atlanır.
 */
export function correctMisspelling(word: string, dict: Dictionary, ctx: SpellContext = {}): { fixed: string; unsure: boolean } | null {
  const lower = trLower(word)
  if (lower.length !== word.length || lower.length < 2 || skipWord(word, lower)) return null
  if (dict.valid(lower) || word === trUpper(word) || dict.foreign(lower) || SHORT_FOREIGN.has(lower)) return null
  if (!/[aeıioöuüâîû]/.test(lower)) return null
  const n = lower.length
  const short = n <= 3
  // Aday ne kadar yaygın olmalı: kısa kelimede rastlantı fazla. Büyük harfle başlayan kelime özel ad olabilir
  // (Karşıyaka), aday çok yaygın olmalı. Uzun kelimede yer değiştirmiş iki harf en güçlü işarettir: seyrek aday da
  // kabul edilir (Baktıkalrım → Baktıklarım, listede yalnızca 5 kez geçse de).
  const capital = word[0] !== trLower(word[0])
  // Büyük harfle başlayan kelime marka ya da model olabilir (Redmi, Bain, Asus, Pova, Fila). Yalnızca güçlü hatalara
  // bakılır: en az 5 harf, ilk harfe dokunulmaz, harf değiştirme (komşu tuş) yok; eksik harf, fazla harf ve yer
  // değiştirme kalır (Siparş, Mağazay, Baktıkalrım). Düşmüş Türkçe harf her zaman aranır (Sana Zel → Sana Özel).
  const loose = (i: number) => !capital || (n >= 5 && i > 0)
  const minCls = short ? 12 : n <= 5 ? 10 : 9
  const swapMin = n >= 8 ? 2 : minCls
  const scores = new Map<string, number>()
  const endTouched = new Set<string>()
  const add = (cand: string, bonus: number, atEnd = false, swap = false) => {
    const c = dict.cls(cand)
    const min = swap ? swapMin : bonus >= 3 && !short ? Math.min(minCls, 9) : minCls
    if (c < min || (ctx.atSentenceEnd && CONJUNCTIONS.has(cand))) return
    const s = c + bonus
    if (s > (scores.get(cand) ?? -1)) {
      scores.set(cand, s)
      if (atEnd) endTouched.add(cand)
      else endTouched.delete(cand)
    }
  }
  // 5 harften uzun kelimede son harfe dokunan düzeltme tahmindir: Türkçe ekler sona gelir.
  const endEdit = (i: number) => n > 5 && i >= n - 1
  for (let i = 0; i <= n; i++) {
    for (const ch of ALPHABET) {
      // Eksik harf: en sık hata. Türkçe harfin düşmesi (zel → özel) daha da sık.
      if (ADDS_LOWER.has(ch) || loose(i)) add(lower.slice(0, i) + ch + lower.slice(i), ADDS_LOWER.has(ch) ? 3 : 2, n > 5 && i === n)
      // Yanlış harf: Türkçe karşılığı (o → ö) ya da komşu tuş. Kısa kelimede yalnızca Türkçe harf.
      if (i < n && ch !== lower[i]) {
        const turkish = ADDS[lower[i]] === ch
        if (turkish || (!short && !capital && adjacent(lower[i], ch))) add(lower.slice(0, i) + ch + lower.slice(i + 1), turkish ? 3 : 0, endEdit(i))
      }
    }
    // Fazla harf: iki kez basılmış ya da komşu harfin yanındaki tuş.
    if (i < n && !short && loose(i)) {
      const ch = lower[i]
      const prev = lower[i - 1]
      const next = lower[i + 1]
      if (ch === prev || ch === next || (prev !== undefined && adjacent(ch, prev)) || (next !== undefined && adjacent(ch, next)))
        add(lower.slice(0, i) + lower.slice(i + 1), 1, endEdit(i))
    }
    // Yer değiştirmiş iki harf; son iki harf de denenir (teslimta → teslimat).
    if (!short && i + 1 < n && loose(i) && lower[i] !== lower[i + 1]) add(lower.slice(0, i) + lower[i + 1] + lower[i] + lower.slice(i + 2), 2, false, true)
  }
  if (scores.size === 0) return null
  const ranked = Array.from(scores).sort((a, b) => b[1] - a[1])
  const [best, score] = ranked[0]
  const close = ranked.length > 1 && score - ranked[1][1] < 2
  return { fixed: applyCase(word, best), unsure: close || endTouched.has(best) || capital }
}

const ADDS_LOWER = new Set(['ç', 'ğ', 'ı', 'ö', 'ş', 'ü'])

/**
 * Sık yapılan yazım yanlışları (TDK). Kesin eşleme: yanlış alarm yok. Anahtar küçük harf, değer doğru yazım.
 * Yeni yanlış görülünce buraya eklenir.
 */
const COMMON_MISTAKES: Record<string, string> = {
  herkez: 'herkes', herkeze: 'herkese', herkezin: 'herkesin', herkezi: 'herkesi',
  yanlız: 'yalnız', yanlızca: 'yalnızca', yalnış: 'yanlış', yalnışlık: 'yanlışlık',
  malesef: 'maalesef', maalasef: 'maalesef',
  şuan: 'şu an', şuanda: 'şu anda', şuanki: 'şu anki',
  birşey: 'bir şey', birşeyler: 'bir şeyler', herşey: 'her şey', herşeyi: 'her şeyi', hiçbirşey: 'hiçbir şey',
  hergün: 'her gün', herzaman: 'her zaman', birsürü: 'bir sürü', pekçok: 'pek çok', yada: 'ya da',
  hoşçakal: 'hoşça kal', sağol: 'sağ ol', sağolun: 'sağ olun', tabiki: 'tabii ki',
  orjinal: 'orijinal', orjinali: 'orijinali', orjinallik: 'orijinallik',
  eşortman: 'eşofman', süpriz: 'sürpriz', sürprizz: 'sürpriz', şarz: 'şarj', şarzı: 'şarjı',
  pantalon: 'pantolon', pardesü: 'pardösü', fermoar: 'fermuar', kurdale: 'kurdele',
  klavuz: 'kılavuz', klavuzu: 'kılavuzu', döküman: 'doküman', dökümanı: 'dokümanı', dökümantasyon: 'dokümantasyon',
  ünvan: 'unvan', ünvanı: 'unvanı', müsade: 'müsaade', mütiş: 'müthiş', egzos: 'egzoz',
  aksesuvar: 'aksesuar', tafsiye: 'tavsiye', aşşağı: 'aşağı', deyil: 'değil',
  teşekür: 'teşekkür', teşekürler: 'teşekkürler', teşşekür: 'teşekkür', teşşekkürler: 'teşekkürler',
  hersey: 'her şey', herseyi: 'her şeyi', birsey: 'bir şey', biseyler: 'bir şeyler', bişey: 'bir şey', bişeyler: 'bir şeyler'
}

/**
 * Bitişik yazılmış ama ayrı yazılan kelimeler (TDK). Altyazı sözlüğünde de yanlış yazıldıkları için sözlük bunları
 * doğru sayıyor; kapalı liste kesin. Anahtar küçük harf, değer doğru yazım. Yeni örnek görülünce buraya eklenir.
 */
const WRITE_APART: Record<string, string> = {
  hoşgeldin: 'hoş geldin', hoşgeldiniz: 'hoş geldiniz', hoşgeldik: 'hoş geldik', hoşbulduk: 'hoş bulduk',
  kolaygelsin: 'kolay gelsin', iyiki: 'iyi ki', öyleki: 'öyle ki', yeterki: 'yeter ki', diyeki: 'diye ki',
  dediki: 'dedi ki', kaldıki: 'kaldı ki',
  birgün: 'bir gün', birkez: 'bir kez', birtek: 'bir tek', birdaha: 'bir daha', birşekilde: 'bir şekilde',
  birzamanlar: 'bir zamanlar', herbir: 'her bir', herhangibir: 'herhangi bir', heryer: 'her yer', heryerde: 'her yerde',
  heryerden: 'her yerden', heryere: 'her yere', hiçkimse: 'hiç kimse', hiçkimseye: 'hiç kimseye',
  hiçkimsenin: 'hiç kimsenin', hepbirlikte: 'hep birlikte', çoğuzaman: 'çoğu zaman', sözkonusu: 'söz konusu',
  öbürgün: 'öbür gün', yanısıra: 'yanı sıra', teşekkürederim: 'teşekkür ederim', teşekkürederiz: 'teşekkür ederiz',
  ricaederim: 'rica ederim', girişyap: 'giriş yap', kayıtol: 'kayıt ol', üyeol: 'üye ol'
}

/**
 * "etmek"le ayrı yazılan kökler (ses değişmeyenler): fark et, iptal et, devam et… Ses değişen kökler (hisset, affet,
 * kaybet, reddet, hallet) bitişik yazılır, listede yoktur.
 */
const ETMEK_ROOTS = [
  'fark', 'iptal', 'kabul', 'teslim', 'tercih', 'takip', 'ziyaret', 'terk', 'rica', 'devam', 'dikkat', 'yardım',
  'teşekkür', 'kontrol', 'tebrik', 'tavsiye', 'şikayet', 'şikâyet', 'talep', 'tamir', 'transfer', 'tasdik', 'iade',
  'sipariş', 'davet', 'tahmin', 'tespit', 'teklif', 'telafi', 'tamamlama', 'organize', 'motive', 'analiz'
]

/** Bağlaç "ki" fiilden sonra ayrı yazılır (biliyorum ki, dedim ki). -ki sıfat eki (evdeki, yarınki) fiile gelmez. */
const VERB_END = /(?:[ıiuü]yor(?:um|sun|uz|sunuz|lar)?|d[ıiuü](?:m|n|k|nız|niz|nuz|nüz)?|t[ıiuü](?:m|n|k)?|m[ıiuü]ş(?:ım|im|um|üm)?|malı|meli|acak|ecek)$/
const NOT_VERB_KI = new Set(['şimdiki', 'kendiki'])

/** Bitişik yazılmış ama ayrı yazılan kelime: ayrı yazımı; değilse null. */
export function writeApart(word: string, dict: Dictionary): string | null {
  const lower = trLower(word)
  if (lower.length !== word.length) return null
  const listed = WRITE_APART[lower]
  if (listed !== undefined) return applyCase(word, listed)
  // fark etti, iptal edildi, devam et
  for (const root of ETMEK_ROOTS) {
    if (lower.length <= root.length + 1 || !lower.startsWith(root)) continue
    const rest = lower.slice(root.length)
    if (!/^e[td]/.test(rest) || !(rest === 'et' || dict.valid(rest))) continue
    return `${word.slice(0, root.length)} ${word.slice(root.length)}`
  }
  // biliyorumki → biliyorum ki
  // Kök en az 5 harf ve sözlükte; büyük harfle başlayan kelime yer adı olabilir (Halkidiki), sözlükteyse dokunulmaz.
  if (lower.length >= 7 && lower.endsWith('ki') && !NOT_VERB_KI.has(lower)) {
    const root = lower.slice(0, -2)
    const capital = word[0] !== trLower(word[0])
    if (VERB_END.test(root) && dict.has(root) && !(capital && dict.has(lower))) return `${word.slice(0, -2)} ${word.slice(-2)}`
  }
  return null
}

/** Birden çok kelimelik yanlışlar: ayrı yazılması gereken bitişik ya da bitişik yazılması gereken ayrı yazımlar. */
const PHRASE_MISTAKES: [string, string, TextIssueKind][] = [
  ['tabi ki', 'tabii ki', 'misspelled'],
  ['her hangi', 'herhangi', 'write-together'],
  ['hiç bir', 'hiçbir', 'write-together'],
  ['bir çok', 'birçok', 'write-together'],
  ['bir çoğu', 'birçoğu', 'write-together'],
  ['bir kaç', 'birkaç', 'write-together'],
  ['birden bire', 'birdenbire', 'write-together'],
  ['alış veriş', 'alışveriş', 'write-together'],
  ['her kes', 'herkes', 'write-together']
]

/** Bitişik yazılması gereken iki kelimeye gelebilen ekler (alış verişe → alışverişe, hiç birini → hiçbirini). */
const PHRASE_TAIL = 'abcçdefgğhıijklmnoöprsştuüvyz'
/** Ek alabilenler ve ekin ilk harfi: hiç biri(ni), alış verişe/verişler, her hangisi. "hiç birşey" eklenmez. */
const SUFFIX_START: Record<string, string> = { 'hiç bir': 'iİ', 'alış veriş': 'eiıİIlL', 'her hangi': 'sS' }

/** Soru eki ve arkasından gelebilen kişi/zaman ekleri: varmı → var mı, geliyormusun → geliyor musun */
const QUESTION_TAIL = /^(m[iıuü])(yim|yım|yum|yüm|sin|sın|sun|sün|yiz|yız|yuz|yüz|siniz|sınız|sunuz|sünüz|dir|dır|dur|dür|ydi|ydı|ydu|ydü|ymiş|ymış|ymuş|ymüş)?$/

/** Ünlü uyumu: kökün son ünlüsüne göre soru ekinin ünlüsü (var → mı, gel → mi, yok → mu, gör → mü). */
const HARMONY: Record<string, string> = { a: 'ı', ı: 'ı', e: 'i', i: 'i', o: 'u', u: 'u', ö: 'ü', ü: 'ü' }

/** Bitişik yazılmış soru eki; yoksa null. Yalnızca listede olmayan kelimede (kimi, durumu gibi kelimeler listede). */
export function splitQuestionParticle(word: string, dict: Dictionary): string | null {
  const lower = trLower(word)
  if (lower.length !== word.length || dict.has(lower) || word === trUpper(word)) return null
  for (let i = lower.length - 2; i >= 2; i--) {
    const m = QUESTION_TAIL.exec(lower.slice(i))
    if (m === null) continue
    const root = lower.slice(0, i)
    if (dict.cls(root) < 8) continue
    const vowels = root.match(/[aeıioöuü]/g)
    if (vowels === null || HARMONY[vowels[vowels.length - 1]] !== m[1][1]) continue
    return `${word.slice(0, i)} ${word.slice(i)}`
  }
  return null
}

// ---------- Kurallar ----------

const LETTER = /[A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû]/
const WORD_RE = /[A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû]+/g

/** Adres, e-posta, etiket, kod gibi kelime sayılmayan parçalar: içindeki harflere bakılmaz. */
const NON_WORD = /^(?:https?:\/\/|www\.)|@|#|_|\d|\.[a-z]{2,}|[`{}=<>]/i

/** Boşlukla ayrılmış parçaların aralıkları. */
function chunks(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  const re = /\S+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push({ start: m.index, end: m.index + m[0].length })
  return out
}

/**
 * Metin İngilizce mi: İngilizce kelime sayısı Türkçe kelime sayısından fazlaysa (Open, Read more, New Season).
 * İngilizce metinde Türkçe harf ve yazım önerisi yapılmaz (Open → Öpen önerilmez); Türkçe metinde "gun" yine "gün" olur.
 */
function looksEnglish(text: string, dict: Dictionary): boolean {
  let en = 0
  let tr = 0
  for (const w of text.match(WORD_RE) ?? []) {
    const lower = trLower(w)
    const ascii = w.toLowerCase()
    if (dict.valid(lower)) tr++
    else if (dict.foreign(ascii) || SHORT_FOREIGN.has(ascii)) en++
  }
  return en > tr
}

function turkishChars(text: string, dict: Dictionary): TextIssue[] {
  const issues: TextIssue[] = []
  if (looksEnglish(text, dict)) return issues
  for (const c of chunks(text)) {
    const chunk = text.slice(c.start, c.end)
    if (NON_WORD.test(chunk)) continue
    WORD_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = WORD_RE.exec(chunk)) !== null) {
      const word = m[0]
      // Tek harf ve iPhone/eBay gibi marka yazımları atlanır.
      if (word.length < 2 || /[a-zçğıöşü][A-ZÇĞİÖŞÜ]/.test(word)) continue
      const start = c.start + m.index
      const end = start + word.length
      // Kesme işaretinin iki yanı: özel ad ve eki (Figma'daki, şirkete). Ek tek başına kelime değildir.
      if (/['’]/.test(text[start - 1] ?? '') || /['’]/.test(text[end] ?? '')) continue
      const push = (kind: TextIssueKind, fixed: string, unsure = false) =>
        issues.push({ kind, start, end, replacement: fixed, before: word, after: fixed, ...(unsure ? { unsure: true } : {}) })
      const known = COMMON_MISTAKES[trLower(word)]
      if (known !== undefined) {
        push('misspelled', applyCase(word, known))
        continue
      }
      const apart = writeApart(word, dict)
      if (apart !== null) {
        push('write-apart', apart)
        continue
      }
      const turkish = word.length >= 3 ? correctTurkishChars(word, dict) : null
      if (turkish !== null) {
        // İngilizce bir kelimeyle çakışıyorsa (One/öne, gun/gün) tahmin: işaretsiz gelir.
        push('turkish-chars', turkish, dict.foreign(word.toLowerCase()))
        continue
      }
      const question = splitQuestionParticle(word, dict)
      if (question !== null) {
        push('question-particle', question)
        continue
      }
      const spelling = correctMisspelling(word, dict, { atSentenceEnd: /^[\s"'”’)]*(?:[.?!…]|$)/.test(text.slice(end)) })
      if (spelling !== null) push('misspelled', spelling.fixed, spelling.unsure)
    }
  }
  return issues
}

function brands(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  // Tamamı büyük harfli metin (başlık stili) markayı da büyük yazar; ona dokunulmaz.
  const allCaps = text === text.toLocaleUpperCase('tr')
  const re = /(?<![A-Za-zÇĞİÖŞÜçğıöşü\d])[A-Za-zÇĞİÖŞÜçğıöşü\d]+(?![A-Za-zÇĞİÖŞÜçğıöşü\d])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const written = m[0]
    // Türkçe I/İ da İngilizce i'ye sayılır (İphone, IPHONE).
    const brand = brandByLower().get(written.replace(/[İI]/g, 'i').replace(/ı/g, 'i').toLowerCase())
    if (brand === undefined || brand === written || (allCaps && written === written.toUpperCase())) continue
    issues.push({ kind: 'brand', start: m.index, end: m.index + written.length, replacement: brand, before: written, after: brand })
  }
  return issues
}

/**
 * Hiçbir zaman ikilenmeyen kelimeler. Türkçede ikileme yaygın ve doğru ("yavaş yavaş", "tek tek", "koşa koşa");
 * bu yüzden yalnızca bu kapalı listedeki kelimelerin tekrarı hata sayılır.
 */
const NEVER_REPEATED = new Set([
  'en', 've', 'ile', 'veya', 'ya', 'yada', 'bir', 'bu', 'şu', 'için', 'gibi', 'daha', 'de', 'da', 'ki', 'mi', 'mı',
  'mu', 'mü', 'her', 'tüm', 'olan', 'ama', 'fakat', 'hem', 'ise', 'kadar', 'sonra', 'önce', 'ile', 'size', 'sizin',
  'bizim', 'ne', 'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'tl'
])

function repeatedWords(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  // Aynı satırda, aralarında yalnızca boşluk olan iki kelime.
  const re = /(^|[^A-Za-zÇĞİÖŞÜçğıöşü])([A-Za-zÇĞİÖŞÜçğıöşü]+)([  ]+)([A-Za-zÇĞİÖŞÜçğıöşü]+)(?![A-Za-zÇĞİÖŞÜçğıöşü])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const [, lead, first, gap, second] = m
    const firstStart = m.index + lead.length
    const secondStart = firstStart + first.length + gap.length
    const word = trLower(first)
    if (word === trLower(second) && NEVER_REPEATED.has(word)) {
      issues.push({
        kind: 'repeated-word',
        start: firstStart + first.length,
        end: secondStart + second.length,
        replacement: '',
        before: `${first}${gap}${second}`,
        after: first
      })
    }
    // İkinci kelime bir sonraki karşılaştırmanın ilk kelimesi olabilsin ("en en en").
    re.lastIndex = secondStart
  }
  return issues
}

const PLACEHOLDER = /lorem ipsum|lorem|ipsum dolor|dolor sit amet|consectetur adipiscing|placeholder|text goes here|your text here|metin buraya|başlık buraya/gi

function placeholders(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  let m: RegExpExecArray | null
  PLACEHOLDER.lastIndex = 0
  // Metin başına tek uyarı: aynı paragrafta "Lorem ipsum" ve "consectetur adipiscing" ayrı satır olmasın.
  if ((m = PLACEHOLDER.exec(text)) !== null)
    issues.push({ kind: 'placeholder', start: m.index, end: m.index + m[0].length, replacement: null, before: snippet(text, m.index, m.index + m[0].length), after: null })
  return issues
}

/** Lorem ipsum (Latince doldurma metni). Bu metnin kelimeleri Türkçe sanılıp parçalanmaz (anim → anım). */
const LOREM = /\b(?:lorem|ipsum|dolor sit|consectetur|adipiscing|eiusmod|incididunt)\b/i

/** Değişen yeri komşu kelimeleriyle gösterir (boşluk değişikliği tek başına görünmez). */
function around(text: string, start: number, end: number): { from: number; to: number } {
  let from = start
  while (from > 0 && !/\s/.test(text[from - 1])) from--
  let to = end
  while (to < text.length && !/\s/.test(text[to])) to++
  return { from, to }
}

function snippet(text: string, start: number, end: number): string {
  const { from, to } = around(text, start, end)
  const words = text.slice(from, to)
  return words.length > 60 ? text.slice(start, end) : words
}

function doubleSpaces(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  // Kelimeler arasında (satır başı ya da sonu değil) iki ya da daha çok boşluk.
  const re = /(?<=\S) {2,}(?=\S)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const start = m.index
    const end = start + m[0].length
    const { from, to } = around(text, start, end)
    issues.push({
      kind: 'double-space',
      start,
      end,
      replacement: ' ',
      before: text.slice(from, to),
      after: text.slice(from, start) + ' ' + text.slice(end, to)
    })
  }
  return issues
}

const L = 'A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû'

/** Birden çok kelimelik yanlışlar (tabi ki → tabii ki, hiç bir → hiçbir). */
/**
 * E-posta adresinin alan adındaki sık yazım hataları (gmial.com → gmail.com, hotmail.con → hotmail.com).
 * Adresin geri kalanına (kullanıcı adı) bakılmaz. Kapalı liste: yalnızca bilinen sağlayıcının bilinen hatası.
 */
const EMAIL_PROVIDERS: Record<string, string[]> = {
  gmail: ['gmial', 'gmal', 'gmai', 'gamil', 'gmaill', 'gnail', 'gmeil', 'gmil', 'gmali'],
  hotmail: ['hotmial', 'hotmal', 'hotmai', 'hotamil', 'hotnail', 'hotmaill', 'hotmil', 'hotmali', 'hotmeil'],
  outlook: ['outlok', 'outllok', 'otlook', 'outloook', 'outlock'],
  yahoo: ['yaho', 'yahooo', 'yhoo', 'yaoo'],
  icloud: ['iclod', 'icoud', 'iclould', 'icloude']
}
const EMAIL_TYPO = new Map(Object.entries(EMAIL_PROVIDERS).flatMap(([right, typos]) => typos.map((t) => [t, right] as const)))
const EMAIL_TLD_TYPO: Record<string, string> = { con: 'com', cmo: 'com', ocm: 'com', comm: 'com', vom: 'com', xom: 'com' }

function emailDomains(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  const re = /([A-Za-z0-9._%+-]+@)([A-Za-z0-9-]+)((?:\.[A-Za-z]{2,})+)(?![A-Za-z0-9.-]*[A-Za-z0-9])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const [whole, user, host, tail] = m
    const parts = tail.slice(1).split('.')
    const fixedHost = EMAIL_TYPO.get(host.toLowerCase())
    const fixedTld = EMAIL_TLD_TYPO[parts[0].toLowerCase()]
    if (fixedHost === undefined && fixedTld === undefined) continue
    const after = user + (fixedHost ?? host) + '.' + [fixedTld ?? parts[0], ...parts.slice(1)].join('.')
    issues.push({ kind: 'email-domain', start: m.index, end: m.index + whole.length, replacement: after, before: whole, after })
  }
  return issues
}

function phraseMistakes(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  for (const [from, to, kind] of PHRASE_MISTAKES) {
    // Bazıları ek alabilir (hiç birini, alış verişe); "bir kaçış", "her kesim" gibi başka kelime olabilenler almaz.
    const first = SUFFIX_START[from]
    const tail = first === undefined ? '' : `(?:[${first}][${PHRASE_TAIL}${trUpper(PHRASE_TAIL)}]*)?`
    const re = new RegExp(`(?<![${L}])${from}${tail}(?![${L}])`, 'gi')
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      const fixed = applyCase(m[0], to + m[0].slice(from.length))
      issues.push({ kind, start: m.index, end: m.index + m[0].length, replacement: fixed, before: m[0], after: fixed })
    }
  }
  return issues
}

/**
 * Arayüzün kalıp ifadeleri (buton ve sekme yazıları; writing-rules.json `phrases`). İfadenin bir kelimesi tek harf
 * farkla yanlış yazılmışsa (eksik, fazla, değişmiş ya da yer değiştirmiş harf; başa eklenen harf dahil) ifadenin
 * doğrusu önerilir. Genel yazım kuralı başa harf eklemez ve sıklığa bakar ("Sepete kle" → "köle"); burada bağlam
 * ifadenin kendisi.
 */
export function phrases(): string[][] {
  return config().writing.phrases.map((p) => p.split(' ').filter((w) => w !== '')).filter((p) => p.length > 1)
}

/** İki kelime arasında tek harflik fark var mı (Damerau: ekleme, silme, değiştirme, komşu yer değiştirme). */
export function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  if (a.length === b.length) {
    const diff: number[] = []
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i)
    if (diff.length === 1) return true
    return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  let i = 0
  while (i < short.length && short[i] === long[i]) i++
  return short.slice(i) === long.slice(i + 1)
}

function phraseIssues(text: string, dict: Dictionary): TextIssue[] {
  const tokens: { word: string; start: number; end: number }[] = []
  const re = new RegExp(`[${L}]+`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) tokens.push({ word: m[0], start: m.index, end: m.index + m[0].length })
  const issues: TextIssue[] = []
  for (const phrase of phrases()) {
    for (let i = 0; i + phrase.length <= tokens.length; i++) {
      const window = tokens.slice(i, i + phrase.length)
      // Kelimeler yalnızca boşlukla ayrılmış olmalı (aynı ifade).
      if (window.some((t, k) => k > 0 && !/^ +$/.test(text.slice(window[k - 1].end, t.start)))) continue
      let wrong = -1
      let ok = true
      for (let k = 0; k < phrase.length && ok; k++) {
        const w = trLower(window[k].word)
        if (w === phrase[k]) continue
        // Yanlış kelime geçerli bir Türkçe kelimeyse (Sepete ekler, Kupon kullanın) dokunulmaz.
        if (wrong === -1 && phrase[k].length >= 3 && oneEditApart(w, phrase[k]) && !dict.valid(w)) wrong = k
        else ok = false
      }
      if (!ok || wrong === -1) continue
      const t = window[wrong]
      const fixed = applyCase(t.word, phrase[wrong])
      issues.push({ kind: 'misspelled', start: t.start, end: t.end, replacement: fixed, before: t.word, after: fixed })
    }
  }
  return issues
}

/** Konumu içeren boşluksuz parça adres, e-posta ya da kod mu (ornek.com, a@b.com): noktalamasına bakılmaz. */
function inNonWord(text: string, at: number): boolean {
  let from = at
  while (from > 0 && !/\s/.test(text[from - 1])) from--
  let to = at
  while (to < text.length && !/\s/.test(text[to])) to++
  const chunk = text.slice(from, to)
  // Alan adı küçük harfle biter (ornek.com); "al.Kargo" bir cümle hatasıdır.
  // Rakamlı parça kod ya da sürümdür (Sepet.Alternatif.1, v2.0).
  return /^(?:https?:\/\/|www\.)|@|#|_|\d|[`{}=<>]/i.test(chunk) || /\.[a-z]{2,}(?:\/|$)/.test(chunk)
}

/**
 * Noktalama: işaretten önce boşluk ("var ?"), işaretten sonra boşluk eksik ("var.Hemen", "kargo,iade"),
 * tekrarlanan işaret ("!!", "??", ",,", ".."; üç nokta doğru). Adres ve e-postaya bakılmaz.
 */
/** Metnin başında gülücük: :) :-) ;) :( :/ :P :D =) :] */
const EMOTICON = /^[:;=]-?[)(\]\[DPpOo/|*3]/

function punctuation(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  const push = (start: number, end: number, replacement: string) => {
    const { from, to } = around(text, start, end)
    const shownTo = Math.max(to, end)
    issues.push({
      kind: 'punctuation',
      start,
      end,
      replacement,
      before: text.slice(from, shownTo),
      after: text.slice(from, start) + replacement + text.slice(end, shownTo)
    })
  }
  let m: RegExpExecArray | null
  // İşaretten önce boşluk: "var ?" → "var?"
  const before = new RegExp(`(?<=[${L}\\d)]) +(?=[,.;:!?]+(?:[\\s"'”’)]|$))`, 'g')
  while ((m = before.exec(text)) !== null) {
    // Gülücük noktalama değil: "çıkar :)", "tamam ;)", "olmadı :("
    if (EMOTICON.test(text.slice(m.index + m[0].length))) continue
    push(m.index, m.index + m[0].length, '')
  }
  // İşaretten sonra boşluk eksik: nokta yalnızca küçük harften sonra büyük harf gelirse (vb.Ş, ornek.com değil).
  const after = new RegExp(`(?<=[a-zçğıöşü]{2})(?:[,;!?]|\\.(?=[A-ZÇĞİÖŞÜ]))(?=[${L}]{2})`, 'g')
  while ((m = after.exec(text)) !== null) {
    if (inNonWord(text, m.index)) continue
    push(m.index, m.index + 1, `${m[0]} `)
  }
  // Tekrarlanan işaret
  const repeat = /(?<!\.)\.\.(?!\.)|,{2,}|!{2,}|\?{2,}/g
  while ((m = repeat.exec(text)) !== null) {
    if (inNonWord(text, m.index)) continue
    push(m.index, m.index + m[0].length, m[0][0])
  }
  return issues
}

/**
 * Yok sayılabilen bulgular: kelimeye bağlı olanlar (terim, ürün adı). Noktalama, boşluk, TL kuralı değil.
 * Marka yazımı da değil: doğru yazım bilinir ve önemlidir; anahtar büyük/küçük harfe
 * bakmadığı için "Airpods"u yok saymak kuralı herkes için susturuyordu.
 */
const IGNORABLE = new Set<TextIssueKind>(['turkish-chars', 'misspelled', 'question-particle', 'write-apart', 'write-together', 'term'])

/**
 * Yok sayma anahtarı; bulgu yok sayılamıyorsa null. Küçük harf, ı/i aynı sayılır: "Iphone", "IPHONE" ve "iphone"
 * aynı kelimedir (Türkçe küçük harfte I → ı olur).
 */
export function ignoreKey(issue: Pick<TextIssue, 'kind' | 'before'>): string | null {
  return IGNORABLE.has(issue.kind) ? trLower(issue.before.trim()).replace(/ı/g, 'i') : null
}

/**
 * Metindeki tüm sorunlar, metindeki sırayla. Çakışan iki sorun varsa öndeki kalır
 * (aynı yeri iki kural birden değiştirmesin). `ignore`: yok sayılan kelimeler (ignoreKey ile).
 */
export function findTextIssues(text: string, dict: Dictionary, ignore?: ReadonlySet<string>, role: TextRole = {}): TextIssue[] {
  if (!LETTER.test(text) && !/\d/.test(text)) return []
  // Doldurma metni baştan sona örnek: yalnızca "Örnek metin unutulmuş" denir, kelimelerine bakılmaz.
  if (LOREM.test(text)) return placeholders(text)
  const all = [
    ...phraseIssues(text, dict),
    ...brands(text),
    ...phraseMistakes(text),
    ...emailDomains(text),
    ...turkishChars(text, dict),
    ...repeatedWords(text),
    ...placeholders(text),
    ...doubleSpaces(text),
    ...punctuation(text),
    // şirketin yazım düzeni en sonda: aynı kelimede yazım bulgusu önce gelir (Hoşgeldiniz → Hoş geldiniz).
    ...styleIssues(text, role)
  ]
    .filter((issue) => {
      // Üç noktayla kesilmiş kelime ("Soyadı (İsteğe Ba...)") bilerek yarım: yazım hatası sayılmaz.
      if ((issue.kind === 'misspelled' || issue.kind === 'turkish-chars') && /^(\.\.\.|…)/.test(text.slice(issue.end))) return false
      if (ignore === undefined || ignore.size === 0) return true
      const key = ignoreKey(issue)
      return key === null || !ignore.has(key)
    })
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const result: TextIssue[] = []
  let lastEnd = -1
  for (const issue of all) {
    if (issue.start < lastEnd) continue
    result.push(issue)
    lastEnd = issue.end
  }
  if (result.length === 0) return caseIssues(text, role)
  return result
}
