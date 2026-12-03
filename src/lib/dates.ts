// Tarihler özelliğinin saf mantığı: metindeki tarihleri bulur, geçmişte mi bakar, aynı biçimde yeniden yazar.
// Figma API'sine dokunmaz; hem main hem UI tarafında çalışır, test edilebilir.
// Main tarafı es2017'ye derlendiği için regex'lerde lookbehind ve \p{L} kullanılmıyor.

export interface SimpleDate {
  y: number
  /** 1–12 */
  m: number
  d: number
}

type Case = 'title' | 'upper' | 'lower'

interface NamedPart {
  kind: 'named'
  date: SimpleDate
  hasYear: boolean
  monthForm: 'full' | 'short'
  /** Kısaltmadan sonra nokta var mı ("Eki.") */
  monthDot: boolean
  monthCase: Case
  padDay: boolean
}

interface NumericPart {
  kind: 'numeric'
  date: SimpleDate
  sep: string
  yearDigits: 2 | 4
  padDay: boolean
  padMonth: boolean
}

type Part = NamedPart | NumericPart

interface Weekday {
  position: 'before' | 'after'
  /** Gün adıyla tarih arasındaki metin (", " ya da " ") */
  joiner: string
  wordCase: Case
}

export interface DateMatch {
  /** Metindeki başlangıç (dahil) ve bitiş (hariç) konumu */
  start: number
  end: number
  text: string
  /** "20-27 Ekim": iki gün, tek ay */
  shape: 'single' | 'same-month-range' | 'range'
  from: Part
  to: Part | null
  /** Aralık ayırıcısı, olduğu gibi ("-", " - ", "–") */
  rangeSep: string
  /** "same-month-range" için baştaki gün sıfırlı mı */
  padStartDay: boolean
  weekday: Weekday | null
}

export const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const MONTHS_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
/** Date.getUTCDay() sırası: 0 = Pazar */
const WEEKDAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']

const LETTER = 'A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû'

function trLower(s: string): string {
  return s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase()
}
function trUpper(s: string): string {
  return s.replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase()
}

/** Her harfi Türkçe büyük/küçük karşılıklarıyla eşleşen bir kalıba çevirir. "EKIM" (noktasız I) de kabul edilir. */
function caseless(word: string): string {
  let out = ''
  for (const ch of word) {
    const set = new Set([ch, trLower(ch), trUpper(ch)])
    if (ch === 'i' || ch === 'İ') set.add('I')
    out += `[${Array.from(set).join('')}]`
  }
  return out
}

function alternation(words: string[]): string {
  // Uzun olan önce: "Cumartesi" "Cuma"dan, "Mayıs" "May"dan önce denensin.
  return [...words].sort((a, b) => b.length - a.length).map(caseless).join('|')
}

const MONTH_ALT = alternation([...MONTHS, ...MONTHS_SHORT])
const WEEKDAY_ALT = alternation(WEEKDAYS)

function caseOf(word: string): Case {
  if (word === trUpper(word) && word !== trLower(word)) return 'upper'
  if (word === trLower(word)) return 'lower'
  return 'title'
}
function applyCase(word: string, c: Case): string {
  if (c === 'upper') return trUpper(word)
  if (c === 'lower') return trLower(word)
  return word
}

function monthIndex(word: string): { m: number; form: 'full' | 'short' } | null {
  const w = trLower(word)
  let i = MONTHS.findIndex((x) => trLower(x) === w)
  if (i !== -1) return { m: i + 1, form: 'full' }
  i = MONTHS_SHORT.findIndex((x) => trLower(x) === w)
  if (i !== -1) return { m: i + 1, form: 'short' }
  // "EKIM" gibi noktasız yazımlar
  const loose = w.replace(/ı/g, 'i')
  i = MONTHS.findIndex((x) => trLower(x).replace(/ı/g, 'i') === loose)
  if (i !== -1) return { m: i + 1, form: 'full' }
  i = MONTHS_SHORT.findIndex((x) => trLower(x).replace(/ı/g, 'i') === loose)
  if (i !== -1) return { m: i + 1, form: 'short' }
  return null
}

// ---- Tarih aritmetiği (UTC, saat dilimi kayması olmasın) ----

const DAY_MS = 86400000

function toMs(d: SimpleDate): number {
  return Date.UTC(d.y, d.m - 1, d.d)
}
function fromMs(ms: number): SimpleDate {
  const x = new Date(ms)
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }
}
export function addDays(d: SimpleDate, days: number): SimpleDate {
  return fromMs(toMs(d) + days * DAY_MS)
}
export function diffDays(a: SimpleDate, b: SimpleDate): number {
  return Math.round((toMs(b) - toMs(a)) / DAY_MS)
}
export function compareDates(a: SimpleDate, b: SimpleDate): number {
  return toMs(a) - toMs(b)
}
function isValid(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false
  const back = fromMs(Date.UTC(y, m - 1, d))
  return back.y === y && back.m === m && back.d === d
}
export function weekdayName(d: SimpleDate): string {
  return WEEKDAYS[new Date(toMs(d)).getUTCDay()]
}
export function todayOf(now: Date): SimpleDate {
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() }
}
/** "7 Kasım 2026, Cumartesi" */
export function formatLong(d: SimpleDate): string {
  return `${d.d} ${MONTHS[d.m - 1]} ${d.y}, ${weekdayName(d)}`
}
export function toIso(d: SimpleDate): string {
  return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`
}
export function fromIso(s: string): SimpleDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (m === null) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  return isValid(y, mo, d) ? { y, m: mo, d } : null
}

// ---- Kullanıcının yazdığı tarih ----

/** "20.11.2026": alanlarda gösterilen tek biçim (gün.ay.yıl). */
export function formatDmy(d: SimpleDate): string {
  return `${String(d.d).padStart(2, '0')}.${String(d.m).padStart(2, '0')}.${d.y}`
}

/**
 * Kullanıcının yazdığı ya da yapıştırdığı tarihi okur. Sıra her zaman gün-ay-yıl;
 * yalnızca 4 haneli yılla başlayan yazım (2026-11-20) yıl-ay-gün sayılır.
 * Kabul: 20.11.2026 · 20/11/2026 · 20-11-26 · 20 11 2026 · 20112026 · 20.11 (bugünün yılı) · 20 Kasım 2026 · 2026-11-20
 */
export function parseUserDate(input: string, today: SimpleDate): SimpleDate | null {
  const s = input.trim().replace(/\s+/g, ' ')
  if (s === '') return null
  const make = (y: number, m: number, d: number) => (isValid(y, m, d) ? { y, m, d } : null)
  const SEP = '[./\\-, ]+'
  let m = new RegExp(`^(\\d{4})${SEP}(\\d{1,2})${SEP}(\\d{1,2})$`).exec(s)
  if (m !== null) return make(Number(m[1]), Number(m[2]), Number(m[3]))
  m = new RegExp(`^(\\d{1,2})${SEP}(\\d{1,2})${SEP}(\\d{2}|\\d{4})\\.?$`).exec(s)
  if (m !== null) return make(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]))
  m = new RegExp(`^(\\d{1,2})${SEP}(\\d{1,2})\\.?$`).exec(s)
  if (m !== null) return make(today.y, Number(m[2]), Number(m[1]))
  m = /^(\d{2})(\d{2})(\d{4})$/.exec(s)
  if (m !== null) return make(Number(m[3]), Number(m[2]), Number(m[1]))
  // Ay adıyla: "20 Kasım 2026", "20 Kas", "Cuma, 20 Kasım"
  const found = findDates(s, today)
  if (found.length === 1 && found[0].shape === 'single' && found[0].text.length === s.replace(/[.,]$/, '').length) {
    return found[0].from.date
  }
  return null
}

// ---- Bulma ----

interface Token {
  start: number
  end: number
  part: Part
  /** "D Ay" ama yıl yoksa; yıl sonradan aralıktan ya da bugünden çıkarılır */
  yearGuessed: boolean
}

const NAMED_RE = new RegExp(`(\\d{1,2})[ \\u00a0]+(${MONTH_ALT})(\\.?)(?:[ \\u00a0]+(\\d{4}))?`, 'g')
const NUMERIC_RE = /(\d{1,2})([./])(\d{1,2})\2(\d{4}|\d{2})/g
const LETTER_RE = new RegExp(`[${LETTER}]`)
const RANGE_SEP_RE = /^[  ]?[-–—][  ]?/
const SAME_MONTH_START_RE = /(\d{1,2})([  ]?[-–—][  ]?)$/
const WEEKDAY_AFTER_RE = new RegExp(`^(,?[ \\u00a0]+)(${WEEKDAY_ALT})`)
const WEEKDAY_BEFORE_RE = new RegExp(`(${WEEKDAY_ALT})(,?[ \\u00a0]+)$`)

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9'
}
function isLetter(ch: string | undefined): boolean {
  return ch !== undefined && LETTER_RE.test(ch)
}

function findTokens(text: string, today: SimpleDate): Token[] {
  const tokens: Token[] = []

  NAMED_RE.lastIndex = 0
  for (let m = NAMED_RE.exec(text); m !== null; m = NAMED_RE.exec(text)) {
    const start = m.index
    let end = start + m[0].length
    let yearStr: string | undefined = m[4]
    // Sınırlar: önünde rakam olmasın, ay adından sonra harf gelmesin ("3 Mart" evet, "3 Martı" hayır).
    if (isDigit(text[start - 1])) continue
    const monthEnd = start + m[0].indexOf(m[2]) + m[2].length
    if (isLetter(text[monthEnd])) continue
    if (yearStr !== undefined && isDigit(text[end])) {
      // "12 Ekim 20261" gibi: yılı alma
      end = monthEnd + m[3].length
      yearStr = undefined
    }
    const mi = monthIndex(m[2])
    if (mi === null) continue
    const day = Number(m[1])
    const year = yearStr !== undefined ? Number(yearStr) : today.y
    if (!isValid(year, mi.m, day)) continue
    tokens.push({
      start,
      end,
      yearGuessed: yearStr === undefined,
      part: {
        kind: 'named',
        date: { y: year, m: mi.m, d: day },
        hasYear: yearStr !== undefined,
        monthForm: mi.form,
        monthDot: m[3] === '.',
        monthCase: caseOf(m[2]),
        padDay: m[1].length === 2 && m[1][0] === '0'
      }
    })
  }

  NUMERIC_RE.lastIndex = 0
  for (let m = NUMERIC_RE.exec(text); m !== null; m = NUMERIC_RE.exec(text)) {
    const start = m.index
    const end = start + m[0].length
    const before = text[start - 1]
    const after = text[end]
    // "1.234.567" ya da "v1.2.3.4" gibi sayıları tarih sanma.
    if (isDigit(before) || before === '.' || before === '/' || before === ',') continue
    if (isDigit(after) || ((after === '.' || after === '/' || after === ',') && isDigit(text[end + 1]))) continue
    const day = Number(m[1])
    const month = Number(m[3])
    const year = m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4])
    if (!isValid(year, month, day)) continue
    tokens.push({
      start,
      end,
      yearGuessed: false,
      part: {
        kind: 'numeric',
        date: { y: year, m: month, d: day },
        sep: m[2],
        yearDigits: m[4].length === 2 ? 2 : 4,
        padDay: m[1].length === 2,
        padMonth: m[3].length === 2
      }
    })
  }

  return tokens.sort((a, b) => a.start - b.start)
}

/** Metindeki tüm tarihleri (tekil ve aralık) bulur. Yılı yazılmamış tarihler bugünün yılında sayılır. */
export function findDates(text: string, today: SimpleDate): DateMatch[] {
  const tokens = findTokens(text, today)
  const matches: DateMatch[] = []

  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i]
    const b = tokens[i + 1]

    // "20 Ekim - 3 Kasım 2026" ya da "20.10.2026 - 27.10.2026"
    if (b !== undefined && a.part.kind === b.part.kind) {
      const between = text.slice(a.end, b.start)
      const sep = RANGE_SEP_RE.exec(between)
      if (sep !== null && sep[0].length === between.length) {
        if (a.yearGuessed && b.part.kind === 'named' && b.part.hasYear) {
          a.part.date.y = b.part.date.y
          if (compareDates(a.part.date, b.part.date) > 0) a.part.date.y -= 1
        }
        if (compareDates(a.part.date, b.part.date) <= 0) {
          matches.push({
            start: a.start,
            end: b.end,
            text: text.slice(a.start, b.end),
            shape: 'range',
            from: a.part,
            to: b.part,
            rangeSep: between,
            padStartDay: false,
            weekday: null
          })
          i += 1
          continue
        }
      }
    }

    // "20-27 Ekim"
    if (a.part.kind === 'named') {
      const head = SAME_MONTH_START_RE.exec(text.slice(0, a.start))
      if (head !== null && !isDigit(text[a.start - head[0].length - 1])) {
        const startDay = Number(head[1])
        const d = a.part.date
        if (isValid(d.y, d.m, startDay) && startDay <= d.d) {
          const start = a.start - head[0].length
          matches.push({
            start,
            end: a.end,
            text: text.slice(start, a.end),
            shape: 'same-month-range',
            from: { ...a.part, date: { y: d.y, m: d.m, d: startDay } },
            to: a.part,
            rangeSep: head[2],
            padStartDay: head[1].length === 2 && head[1][0] === '0',
            weekday: null
          })
          continue
        }
      }
    }

    // Tekil tarih, varsa gün adıyla birlikte ("Cumartesi, 7 Kasım" ya da "7 Kasım 2026, Cumartesi")
    let start = a.start
    let end = a.end
    let weekday: Weekday | null = null
    const after = WEEKDAY_AFTER_RE.exec(text.slice(a.end))
    if (after !== null && !isLetter(text[a.end + after[0].length])) {
      weekday = { position: 'after', joiner: after[1], wordCase: caseOf(after[2]) }
      end = a.end + after[0].length
    } else {
      const before = WEEKDAY_BEFORE_RE.exec(text.slice(0, a.start))
      if (before !== null && !isLetter(text[a.start - before[0].length - 1])) {
        weekday = { position: 'before', joiner: before[2], wordCase: caseOf(before[1]) }
        start = a.start - before[0].length
      }
    }
    matches.push({
      start,
      end,
      text: text.slice(start, end),
      shape: 'single',
      from: a.part,
      to: null,
      rangeSep: '',
      padStartDay: false,
      weekday
    })
  }

  return matches
}

/** Tarih (aralıksa bitişi) bugünden önceyse geçmişte kalmıştır. */
export function isPast(match: DateMatch, today: SimpleDate): boolean {
  return compareDates((match.to ?? match.from).date, today) < 0
}

// ---- Yeniden yazma ----

export type ShiftMode = { kind: 'today' } | { kind: 'plus'; days: number } | { kind: 'manual'; date: SimpleDate }

export function targetStart(mode: ShiftMode, today: SimpleDate): SimpleDate {
  if (mode.kind === 'today') return today
  if (mode.kind === 'plus') return addDays(today, mode.days)
  return mode.date
}

/** Sıralı modlar: bulunan tarihler okuma sırasıyla, gerçekçi aralıklarla dizilir. */
export type SequenceOrder = 'newest-first' | 'oldest-first'

/**
 * İki komşu tarih arasındaki gün farkı. Gerçek bir sipariş/hareket listesi gibi görünsün diye
 * küçük aralıklar sık, büyükler seyrek. Aynı gün (0) yok: ekranda iki satır aynı tarihi göstermesin.
 */
const SEQUENCE_GAPS = [1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 8, 11]

/** FNV-1a: aynı anahtar her seferinde aynı aralığı versin (ekran her çizildiğinde tarihler oynamasın). */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

/** Anahtara bağlı, rastgele görünen ama sabit gün aralığı. */
export function gapFor(key: string): number {
  return SEQUENCE_GAPS[hash(key) % SEQUENCE_GAPS.length]
}

/**
 * Okuma sırasındaki öğelere tarih dağıtır. En yeni tarih `newest`; komşular arası fark `gapFor(key)`.
 * Yeniden eskiye: ilk öğe en yeni. Eskiden yeniye: son öğe en yeni.
 * Her öğenin aralığı kendi anahtarına bağlı; bir öğe çıkarılınca diğerlerinin aralığı değişmez.
 */
export function sequenceDates(keys: readonly string[], newest: SimpleDate, order: SequenceOrder): SimpleDate[] {
  const byAge = order === 'newest-first' ? [...keys] : [...keys].reverse()
  const dates: SimpleDate[] = []
  let current = newest
  byAge.forEach((key, i) => {
    if (i > 0) current = addDays(current, -gapFor(key))
    dates.push(current)
  })
  return order === 'newest-first' ? dates : dates.reverse()
}

function pad(n: number, on: boolean): string {
  return on ? String(n).padStart(2, '0') : String(n)
}

function monthWord(part: NamedPart, m: number): string {
  const base = part.monthForm === 'full' ? MONTHS[m - 1] : MONTHS_SHORT[m - 1]
  return applyCase(base, part.monthCase) + (part.monthDot ? '.' : '')
}

function formatPart(part: Part, date: SimpleDate, withYear: boolean): string {
  if (part.kind === 'numeric') {
    const y = part.yearDigits === 2 ? pad(date.y % 100, true) : String(date.y)
    return `${pad(date.d, part.padDay)}${part.sep}${pad(date.m, part.padMonth)}${part.sep}${y}`
  }
  return `${pad(date.d, part.padDay)} ${monthWord(part, date.m)}${withYear ? ` ${date.y}` : ''}`
}

/**
 * Tarihi yeni başlangıca taşır, biçimini korur. Aralıkların süresi korunur.
 * Yılı yazılmamış tarihe, yeni tarih bugünün yılından çıkıyorsa yıl eklenir.
 */
export function rewrite(match: DateMatch, newStart: SimpleDate, today: SimpleDate): string {
  const from = match.from
  const newEnd = match.to === null ? newStart : addDays(newStart, diffDays(from.date, match.to.date))

  const needsYear = (part: Part, date: SimpleDate): boolean =>
    part.kind === 'named' && (part.hasYear || date.y !== today.y)

  if (match.shape === 'single') {
    const body = formatPart(from, newStart, needsYear(from, newStart))
    if (match.weekday === null) return body
    const word = applyCase(weekdayName(newStart), match.weekday.wordCase)
    return match.weekday.position === 'after' ? `${body}${match.weekday.joiner}${word}` : `${word}${match.weekday.joiner}${body}`
  }

  const to = match.to as Part

  if (match.shape === 'same-month-range' && from.kind === 'named' && to.kind === 'named') {
    if (newStart.m === newEnd.m && newStart.y === newEnd.y) {
      return `${pad(newStart.d, match.padStartDay)}${match.rangeSep}${formatPart(to, newEnd, needsYear(to, newEnd))}`
    }
    // Ay değişti: "28 Kasım - 5 Aralık". Yıl yalnızca sonda (ya da yıllar farklıysa ikisinde).
    const sep = match.rangeSep.trim() === match.rangeSep ? ` ${match.rangeSep} ` : match.rangeSep
    const startYear = newStart.y !== newEnd.y
    return `${formatPart(from, newStart, startYear)}${sep}${formatPart(to, newEnd, needsYear(to, newEnd) || startYear)}`
  }

  const startYear = from.kind === 'named' ? from.hasYear || newStart.y !== newEnd.y || newStart.y !== today.y : true
  return `${formatPart(from, newStart, startYear)}${match.rangeSep}${formatPart(to, newEnd, needsYear(to, newEnd))}`
}

// ---- Alfred'in bugün yazdığı tarihler ----

/**
 * Sıralı modda en üstteki dışındaki tarihler bilerek geçmişte kalır. Güncellemeden sonraki taramada bunlar
 * yeniden "geçmişte kalmış" sayılırsa araç diziyi her seferinde baştan kurar, sayı hiç sıfırlanmaz.
 * Bu yüzden Alfred bugün yazdığı tarihleri katman katman not eder; aynı gün bayat sayılmazlar.
 * Ertesi gün not geçersiz olur (tarihler gerçekten bayatlamıştır). Tasarımcı metni değiştirirse de geçersiz.
 */
export interface WrittenDates {
  /** Yazıldığı gün, ISO */
  day: string
  /** Katman kimliği → yazımdan sonraki metin ve yazılan tarihler */
  nodes: Record<string, { text: string; dates: string[] }>
}

export function parseWritten(raw: string, today: SimpleDate): WrittenDates {
  const empty: WrittenDates = { day: toIso(today), nodes: {} }
  if (raw === '') return empty
  try {
    const parsed = JSON.parse(raw) as WrittenDates
    if (parsed.day !== toIso(today) || typeof parsed.nodes !== 'object' || parsed.nodes === null) return empty
    return parsed
  } catch {
    return empty
  }
}

/** Bu tarih Alfred'in bugün bu katmana yazdığı, el değmemiş bir tarih mi? */
export function writtenToday(written: WrittenDates, nodeId: string, characters: string, match: DateMatch): boolean {
  const entry = written.nodes[nodeId]
  return entry !== undefined && entry.text === characters && entry.dates.includes(match.text)
}
