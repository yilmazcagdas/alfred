// obfedes: şirketin yazım düzeni (obfedes 2, Aşama B). Saf mantık, Figma'ya dokunmaz.
// Kurallar gerçek arayüz metinleriyle ölçüldü; hangisinin çalışacağı şirket ayarından gelir (writing-rules.json `style`):
// buton Her Kelime Büyük, mesaj başlığı cümle düzeni, şirket terimleri, hitap "sen", başlıkta bağlaç küçük,
// kesme işareti tek tip.

import { config } from '../config'
import type { TextIssue } from './text-rules'
import { trLower, trUpper } from './text-rules'

/** Metnin arayüzdeki rolü (Figma tarafı katman ve ata adlarından bulur). */
export interface TextRole {
  /** Buton yazısı: Her Kelime Büyük */
  button?: boolean
  /** Boş durum / bildirim başlığı: cümle düzeni */
  messageTitle?: boolean
  /** Satıcı/kullanıcı mesajı, yorum, blog: hitap kuralı bakmaz */
  quote?: boolean
}

const L = 'A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû'
const WORD = new RegExp(`[${L}]+`, 'g')
const LEAD = new RegExp(`^[^${L}]+`)
const TAIL = new RegExp(`[^${L}].*$`)
const isUpperStart = (w: string) => /^[A-ZÇĞİÖŞÜ]/.test(w)
const isLowerStart = (w: string) => /^[a-zçğıöşü]/.test(w)
const capitalize = (w: string) => trUpper(w.charAt(0)) + w.slice(1)
const isAllCaps = (s: string) => s === trUpper(s) && s !== trLower(s)

/** Her Kelime Büyük yazımda küçük kalan bağlaçlar. */
const CONJUNCTIONS = new Set(['ve', 'ile', 'veya', 'ya', 'da', 'de', 'ki', 'mi', 'mı', 'mu', 'mü'])

/** Kelime şirketin marka adlarından biri mi (writing-rules.json `brands`). */
const isCompanyBrand = (word: string) => config().writing.brands.some((b) => b.toLocaleLowerCase('tr') === word.toLocaleLowerCase('tr'))

// ---------- şirket terimleri ----------

/** Doğru yazım ← yanlış yazım. Kullanıcının onayladığı kapalı liste; yeni terim gelince eklenir. */
interface Term {
  re: RegExp
  fix: (m: string) => string
  unsure?: boolean
}

const keepCase = (written: string, lower: string, title: string) =>
  isAllCaps(written) ? trUpper(lower) : isUpperStart(written) ? title : lower

/** Şirketin terim listesi kurulumla gelen kural setinden okunacak; o gelene kadar boş. */
const TERMS: Term[] = []

function terms(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  for (const term of TERMS) {
    term.re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = term.re.exec(text)) !== null) {
      const fixed = term.fix(m[0])
      if (fixed === m[0]) continue
      issues.push({ kind: 'term', start: m.index, end: m.index + m[0].length, replacement: fixed, before: m[0], after: fixed, unsure: term.unsure })
    }
  }
  return issues
}

// ---------- Hitap: sen, siz değil ----------

/** Siz ekine benzeyen ama öyle olmayan kelimeler (sözlükte ölçüldü). */
const NOT_FORMAL = new Set(['henüz', 'deniz', 'eminiz', 'üzgünüz', 'yakınız', 'organize', 'yalnız', 'sabahleyin', 'geceleyin', 'mayın'])

/** Ünlü + n + ünlü + z + hâl eki (Sepetinize, Alışverişinizi, ihtiyaçlarınızı, siparişiniz). */
const POSSESSIVE = /[aeıioöuü]n[ıiuü]z(?:|ı|i|u|ü|a|e|da|de|ta|te|dan|den|tan|ten|ın|in|un|ün|la|le|daki|deki)$/

interface Formal {
  /** Kelimenin sen hâli */
  fixed: string
  unsure: boolean
}

/** Siz hitaplı kelimenin sen hâli; değilse null. Yalnızca kesin kalıplar (sözlükteki çakışmalar dışarıda). */
export function informal(word: string): Formal | null {
  const w = trLower(word)
  if (w.length < 5 || NOT_FORMAL.has(w) || /^deniz/.test(w)) return null
  const cut = (n: number, unsure = false): Formal => ({ fixed: word.slice(0, word.length - n), unsure })
  // Rica kipi: ediniz → et, bekleyiniz → bekle.
  if (w === 'ediniz') return { fixed: applyFirst(word, 'et'), unsure: false }
  if (/[aeıioöuü]y[ıiuü]n[ıiuü]z$/.test(w)) return cut(5)
  // Fiil çekimi: -sınız (abilirsiniz, iyorsunuz, acaksınız, malısınız, misiniz), -dınız (geçmiş), -sanız (şart).
  if (/s[ıiuü]n[ıiuü]z$/.test(w) || /[dt][ıiuü]n[ıiuü]z$/.test(w) || /s[ae]n[ıi]z$/.test(w)) return cut(2)
  // Emir: -layın, -mayın (tamamlayın, bekleyin, unutmayın); ünsüzle biten kökte (kazanın) iyelikle karışır, bakılmaz.
  if (/(l[ae]|m[ae])y[ıi]n$/.test(w)) return cut(3)
  // İyelik: -ınız + hâl eki (Sepetinize → Sepetine, Alışverişinizi → Alışverişini). "-in + -iz" ile karışabilir: tahmin.
  const m = POSSESSIVE.exec(w)
  if (m !== null) {
    const z = (m.index as number) + 2 // n'den sonraki ünlü
    return { fixed: word.slice(0, z) + word.slice(z + 2), unsure: true }
  }
  return null
}

const applyFirst = (written: string, lower: string) => (isUpperStart(written) ? capitalize(lower) : lower)

function formalYou(text: string): TextIssue[] {
  const issues: TextIssue[] = []
  const words = Array.from(text.matchAll(WORD))
  for (let i = 0; i < words.length; i++) {
    const m = words[i]
    const word = m[0]
    const start = m.index as number
    // "Takip Edin", "ziyaret edin": edin tek başına emir (edinmek de olabilir: tahmin).
    let found: Formal | null = null
    if (trLower(word) === 'edin' && i > 0) found = { fixed: applyFirst(word, 'et'), unsure: true }
    else found = informal(word)
    if (found === null) continue
    issues.push({ kind: 'formal-you', start, end: start + word.length, replacement: found.fixed, before: word, after: found.fixed, unsure: found.unsure })
  }
  return issues
}

// ---------- Büyük harf düzeni ----------

/** Butonda Her Kelime Büyük: küçük harfle başlayan kelimeler büyür (bağlaç, soru eki ve marka adı hariç). */
function buttonCase(text: string): TextIssue[] {
  const t = text.trim()
  if (t.endsWith('?') || isAllCaps(t)) return []
  const words = Array.from(text.matchAll(/\S+/g))
  if (words.length < 2 || words.length > 5) return []
  let changed = false
  const out = words.map((m, i) => {
    const w = m[0]
    const core = w.replace(LEAD, '')
    if (i === 0 || !isLowerStart(core) || CONJUNCTIONS.has(trLower(core.replace(TAIL, '')))) return w
    if (/[A-ZÇĞİÖŞÜ]/.test(core.slice(1)) || /\d/.test(core)) return w // iPhone, k12
    changed = true
    return w.slice(0, w.length - core.length) + capitalize(core)
  })
  if (!changed) return []
  return [whole(text, words, out, 'button-case')]
}

/** Mesaj başlığı cümle düzeninde: ilk kelimeden sonra büyük harfle başlayan kelimeler küçülür. */
function sentenceCase(text: string): TextIssue[] {
  const t = text.trim()
  if (isAllCaps(t)) return []
  const words = Array.from(text.matchAll(/\S+/g))
  if (words.length < 2) return []
  let changed = false
  let unsure = false
  const out = words.map((m, i) => {
    const w = m[0]
    if (i === 0) return w
    const core = w.replace(LEAD, '')
    const letters = core.replace(TAIL, '')
    if (!isUpperStart(letters) || letters.length < 2 || /[A-ZÇĞİÖŞÜ]/.test(letters.slice(1))) return w
    // şirketten sonra gelen ad (k12 Teslim Noktası) ve kesme işaretli özel ad olabilir: tahmin.
    if (/['’]/.test(core) || isCompanyBrand(words[i - 1][0])) unsure = true
    changed = true
    return w.slice(0, w.length - core.length) + trLower(core.charAt(0)) + core.slice(1)
  })
  if (!changed) return []
  return [{ ...whole(text, words, out, 'heading-case'), unsure }]
}

/** Her Kelime Büyük yazılmış metinde ortadaki bağlaç küçük kalır (Kalpli Seri İle Sofraları → ile). */
function titleConjunctions(text: string): TextIssue[] {
  if (isAllCaps(text.trim())) return []
  const words = Array.from(text.matchAll(WORD))
  if (words.length < 3) return []
  const content = words.filter((m) => !CONJUNCTIONS.has(trLower(m[0])))
  if (content.length < 2 || !content.every((m) => isUpperStart(m[0]))) return []
  const issues: TextIssue[] = []
  for (let i = 1; i < words.length - 1; i++) {
    const w = words[i][0]
    const lower = trLower(w)
    if (!['ve', 'ile', 'veya'].includes(lower) || !isUpperStart(w)) continue
    const start = words[i].index as number
    issues.push({ kind: 'title-conjunction', start, end: start + w.length, replacement: lower, before: w, after: lower })
  }
  return issues
}

function whole(text: string, words: RegExpMatchArray[], out: string[], kind: TextIssue['kind']): TextIssue {
  const first = words[0].index as number
  const last = words[words.length - 1]
  const end = (last.index as number) + last[0].length
  let after = ''
  for (let i = 0; i < words.length; i++) {
    if (i > 0) after += text.slice((words[i - 1].index as number) + words[i - 1][0].length, words[i].index as number)
    after += out[i]
  }
  return { kind, start: first, end, replacement: after, before: text.slice(first, end), after }
}

/** Bir metnin şirketin yazım düzeni sorunları (rolüne göre). */
export function styleIssues(text: string, role: TextRole = {}): TextIssue[] {
  const style = config().writing.style
  return [
    ...terms(text),
    ...(style.informalAddress && !role.quote ? formalYou(text) : []),
    ...(style.buttonTitleCase ? titleConjunctions(text) : [])
  ]
}

/** Büyük harf düzeni metnin tamamını kapsar: yalnızca metinde başka sorun yokken bakılır (önce yazım düzelir). */
export function caseIssues(text: string, role: TextRole = {}): TextIssue[] {
  const style = config().writing.style
  return [...(style.buttonTitleCase && role.button ? buttonCase(text) : []), ...(style.messageSentenceCase && role.messageTitle ? sentenceCase(text) : [])]
}

// ---------- Kesme işareti (dosya içi) ----------

const APOSTROPHE = new RegExp(`(?<=[${L}0-9])['’](?=[${L}])`, 'g')

/**
 * Kesme işareti yalnızca aynı metnin içinde tek tip olmalı: hem ' hem ’ varsa azınlık çoğunluğa çekilir; eşitse ’ (tahmin).
 * Metinler arası karşılaştırma yok: şirketin kendi ekranlarında ikisi eşit sayıda (derlem 19'a 19), görünüşte de fark edilmez.
 * Dönen: metin kimliği → o metindeki bulgular.
 */
export function apostropheIssues(texts: readonly { id: string; characters: string }[]): Map<string, TextIssue[]> {
  const result = new Map<string, TextIssue[]>()
  for (const t of texts) {
    const marks = Array.from(t.characters.matchAll(APOSTROPHE))
    const straight = marks.filter((m) => m[0] === "'").length
    const curly = marks.length - straight
    if (straight === 0 || curly === 0) continue
    const target = straight > curly ? "'" : '’'
    const unsure = straight === curly
    const issues: TextIssue[] = []
    for (const m of marks) {
      if (m[0] === target) continue
      const i = m.index as number
      const from = t.characters.lastIndexOf(' ', i) + 1
      const toSpace = t.characters.indexOf(' ', i)
      const to = toSpace === -1 ? t.characters.length : toSpace
      const before = t.characters.slice(from, to)
      issues.push({ kind: 'apostrophe', start: i, end: i + 1, replacement: target, before, after: before.slice(0, i - from) + target + before.slice(i - from + 1), unsure })
    }
    result.set(t.id, issues)
  }
  return result
}
