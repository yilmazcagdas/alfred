// Fiyat Düzenleyici: saf mantık. Figma'dan bağımsız; main, metin katmanlarını `PriceText` olarak verir.
//
// Kurallar:
//   1. Toplam tutmuyor: "etiket … tutar" satırları + "Toplam/Ödenecek" satırı. Eklenenler − düşülenler = toplam.
//      Düzeltilen her zaman toplamdır.
//   2. Üstü çizili fiyat indirimli fiyattan büyük olmalı. Değilse eski fiyat yükseltilir (yeni fiyat korunur).
//   3. Yer tutucu fiyat (999.999, 9.999, 999,99, 1.234…): gerçekçi bir fiyata çevrilir; eski fiyat da ona göre.
//   4. İndirim oranı: eski, yeni ve % birlikteyse % = round((eski − yeni) / eski × 100).
//   5. Yazım: 378.21 → 378,21; 1099,8 → 1.099,80; 512TL → 512 TL.
// Rastgele görünen değerler katman kimliğinden türetilir: aynı katman her taramada aynı öneriyi alır.

export interface PriceText {
  id: string
  text: string
  x: number
  y: number
  w: number
  h: number
  /** Metin (ya da tutarın olduğu kısım) üstü çizili */
  strike: boolean
  /** Atalar: en yakından başlayarak ekrana kadar (ekran dahil) */
  ancestors: string[]
  /** Aynı kapta ayrı bir "TL" katmanı var (bileşen kütüphanesi kartlarında tutar ile TL ayrı katman) */
  tlNeighbor: boolean
  /**
   * Katman adından fiyat rolü: bileşen kütüphanesi kartında `Old Price` / `New Price`. Sepette varyantında eski fiyat
   * çizgisiz durur; yalnızca çizgiye bakmak yetmez.
   */
  role?: 'old' | 'new'
}

export type PriceIssueKind = 'total' | 'campaign' | 'old-low' | 'placeholder' | 'percent' | 'format'

export interface PriceEdit {
  /** Metin katmanı (`PriceText.id`) */
  id: string
  start: number
  end: number
  text: string
}

export interface PriceIssue {
  kind: PriceIssueKind
  /** Satırdaki Seç'in götürdüğü katman */
  anchor: string
  before: string
  after: string
  /** Hesabın kısa açıklaması (ör. "1.099,80 + 512") */
  note?: string
  edits: PriceEdit[]
}

export const PRICE_ISSUE_TITLES: Record<PriceIssueKind, string> = {
  total: 'Toplam tutmuyor',
  campaign: 'Kampanya indirimi tutmuyor',
  'old-low': 'Üstü çizili fiyat düşük',
  placeholder: 'Yer tutucu fiyat',
  percent: 'İndirim oranı tutmuyor',
  format: 'Fiyat yazımı yanlış'
}

// ---------- Sayı okuma ve yazma ----------

export interface ParsedNumber {
  value: number
  /** Küsurat yazılmış mı (1.099,80 evet, 1.099 hayır) */
  decimals: boolean
}

/**
 * Türkçe ya da İngilizce yazılmış tutarı okur. Tek ayraçta: ardından 3 hane geliyorsa binlik, 1–2 hane küsurat
 * (378.21 → 378,21 TL; Türkçede binlik grubu 3 hanedir). İki ayraç türü varsa sondaki küsurattır.
 */
export function parseNumber(raw: string): ParsedNumber | null {
  if (!/^\d[\d.,]*$/.test(raw) || /[.,]$/.test(raw)) return null
  const lastDot = raw.lastIndexOf('.')
  const lastComma = raw.lastIndexOf(',')
  let intPart = raw
  let dec: string | null = null
  if (lastDot >= 0 && lastComma >= 0) {
    const decSep = lastDot > lastComma ? '.' : ','
    const i = raw.lastIndexOf(decSep)
    intPart = raw.slice(0, i)
    dec = raw.slice(i + 1)
    const thou = decSep === '.' ? ',' : '.'
    if (intPart.includes(decSep)) return null
    const groups = intPart.split(thou)
    if (groups.slice(1).some((g) => g.length !== 3) || groups[0].length > 3 || groups[0].length === 0) return null
    intPart = groups.join('')
    if (dec.length === 0 || dec.length > 2) return null
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ','
    const parts = raw.split(sep)
    const tail = parts[parts.length - 1]
    if (parts.length === 2 && tail.length <= 2) {
      intPart = parts[0]
      dec = tail
    } else if (sep === ',' && parts.length === 2) {
      // "26,142": Türkçede virgül küsurattır ama 3 hane küsurat olmaz; İngilizce binlik de olabilir. Tahmin edilmez.
      return null
    } else if (parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3) {
      intPart = parts.join('')
    } else return null
  }
  if (!/^\d+$/.test(intPart)) return null
  const value = Number(intPart) + (dec === null ? 0 : Number(dec.padEnd(2, '0')) / 100)
  return { value, decimals: dec !== null }
}

/** Türkçe biçim: 1611.8 → "1.611,80" (küsuratlı), 512 → "512". Küsurat varsa her zaman 2 hane. */
export function formatAmount(value: number, decimals: boolean): string {
  const cents = Math.round(value * 100)
  const whole = Math.floor(cents / 100)
  const frac = cents % 100
  const head = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return decimals || frac !== 0 ? `${head},${String(frac).padStart(2, '0')}` : head
}

export interface Amount {
  value: number
  decimals: boolean
  negative: boolean
  /** Metindeki para kısmı (sembol + sayı + TL), değiştirilen aralık */
  start: number
  end: number
  /** Para kısmında TL ya da ₺ yazılı */
  tl: boolean
  /** Para kısmının Türkçe biçim */
  canonical: string
}

const PURE_AMOUNT = /^(\s*)([-−–]\s*)?((?:₺|TL)\s*)?(\d[\d.,]*)(\s*(?:TL|Tl|tl|₺))?\s*$/

/**
 * Metnin tamamı bir tutar mı ("1.099,80 TL", "- 49,90 TL", "2.199", "₺199"). Cümle içindeki tutar
 * ("150 TL kupon uygulandı") sayılmaz: etiketle ilişkisi belirsiz.
 */
export function pureAmount(text: string): Amount | null {
  const m = PURE_AMOUNT.exec(text)
  if (m === null) return null
  const parsed = parseNumber(m[4])
  if (parsed === null) return null
  const start = m[1].length + (m[2]?.length ?? 0)
  const end = start + (m[3]?.length ?? 0) + m[4].length + (m[5]?.length ?? 0)
  const tl = m[3] !== undefined || m[5] !== undefined
  const canonical = `${formatAmount(parsed.value, parsed.decimals)}${tl ? ' TL' : ''}`
  return { ...parsed, negative: m[2] !== undefined, start, end, tl, canonical }
}

/** "%25", "% 25", "25%", "%25 indirim" */
export function pureMoneyPercent(text: string): { value: number; start: number; end: number } | null {
  const m = /^(\s*)(%\s?(\d{1,2})|(\d{1,2})\s?%)(\s*indirim)?\s*$/i.exec(text)
  if (m === null) return null
  const digits = m[3] ?? m[4]
  const numStart = m[1].length + m[2].indexOf(digits)
  return { value: Number(digits), start: numStart, end: numStart + digits.length }
}

/** 999.999, 99.999, 9.999, 999,99 ve 1.234 / 12.345 / 123,45 gibi tasarımda unutulmuş sahte tutarlar. */
export function isPlaceholder(value: number): boolean {
  const cents = Math.round(value * 100)
  const whole = String(Math.floor(cents / 100))
  const frac = cents % 100
  if (/^9{4,}$/.test(whole) && (frac === 0 || frac === 99)) return true
  if (whole === '999' && frac === 99) return true
  if (['1234', '12345', '123456'].includes(whole) && (frac === 0 || frac === 56)) return true
  if (whole === '123' && frac === 45) return true
  return false
}

// ---------- Gerçekçi değer üretme ----------

function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

const PRICE_POINTS = [149, 199, 249, 299, 349, 399, 449, 549, 649, 799, 899, 1099, 1299, 1499, 1799, 2199, 2499, 2999, 3499, 4299]
const CENTS = [0.9, 0.99, 0.5, 0.3]

/** Yer tutucunun yerine yazılacak indirimli fiyat. Küsuratlı yazılmışsa küsuratlı kalır. */
export function seededPrice(seed: string, decimals: boolean): number {
  const h = hash(seed)
  const base = PRICE_POINTS[h % PRICE_POINTS.length]
  return decimals ? base + CENTS[(h >>> 8) % CENTS.length] : base
}

/** Eski fiyatı yuvarlak gösterir: 87 → 89, 412 → 419, 2741 → 2749. */
function nicePrice(raw: number): number {
  if (raw < 100) return Math.ceil((raw + 1) / 10) * 10 - 1
  if (raw < 1000) return Math.ceil((raw + 1) / 10) * 10 - 1
  return Math.ceil((raw + 1) / 50) * 50 - 1
}

/** İndirimli fiyattan %8–35 arası indirimle eski fiyat. Her zaman yeniden büyük. */
export function seededOldPrice(newValue: number, seed: string, decimals: boolean): number {
  const rate = 0.08 + (hash(`${seed}:rate`) % 28) / 100
  let old = nicePrice(newValue / (1 - rate))
  if (old <= newValue) old = nicePrice(newValue * 1.1)
  if (decimals) old += 0.9
  return old
}

export const discountPercent = (oldValue: number, newValue: number) => Math.round(((oldValue - newValue) / oldValue) * 100)

// ---------- Yerleşim ----------

const hasLetters = (s: string) => /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(s)

/** İki metin aynı satırda mı (dikeyde en az küçüğünün yarısı kadar örtüşüyor). */
function sameRow(a: PriceText, b: PriceText): boolean {
  const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return overlap > Math.min(a.h, b.h) * 0.5
}

const within = (t: PriceText, ancestor: string) => t.ancestors.includes(ancestor)

const lower = (s: string) => s.toLocaleLowerCase('tr')
const TOTAL_LABEL = /toplam|ödenecek|ödenen tutar/
const SUBTOTAL_LABEL = /ara toplam/
const MINUS_LABEL = /indirim|kupon|iade|düşül|hediye çeki/
/** Hesaba girmeyen bilgi satırları */
const INFO_LABEL = /puan|taksit|ayda|aylık|limit/
/** Kazanç toplamı: altındaki indirim satırlarının toplamı, artı işaretli yazılır */
const SAVINGS_LABEL = /kazanc|kazanç|tasarruf|toplam indirim/
/** "1.000 TL'ye 200 TL", "200 TL'ye 100 TL indirim": ikinci tutar düşülen indirimdir */
const CAMPAIGN = /(\d[\d.]*)\s*TL\s*['’]?\s*(?:y?e|y?a)\s+(\d[\d.,]*)\s*TL/i

function isTotalLabel(text: string): boolean {
  const l = lower(text)
  return TOTAL_LABEL.test(l) && !SUBTOTAL_LABEL.test(l) && !MINUS_LABEL.test(l) && !INFO_LABEL.test(l) && !SAVINGS_LABEL.test(l)
}

// ---------- Kurallar ----------

export function findPriceIssues(texts: readonly PriceText[]): PriceIssue[] {
  const issues: PriceIssue[] = []
  /** Bir bulgunun değiştirdiği katmanlar: aynı katmana ikinci bir bulgu yazmasın (aralıklar çakışmasın). */
  const used = new Set<string>()
  const amounts = new Map<string, Amount>()
  for (const t of texts) {
    const a = pureAmount(t.text)
    if (a === null) continue
    // TL'siz çıplak sayı ancak üstü çiziliyse, yanında TL katmanı varsa ya da fiyat katmanıysa tutardır.
    if (!a.tl && !t.strike && !t.tlNeighbor && t.role === undefined) continue
    amounts.set(t.id, a)
  }
  const percents = new Map<string, ReturnType<typeof pureMoneyPercent>>()
  for (const t of texts) {
    const p = pureMoneyPercent(t.text)
    if (p !== null) percents.set(t.id, p)
  }
  const labels = texts.filter((t) => hasLetters(t.text) && !amounts.has(t.id) && t.text.trim().length <= 60)
  const amountTexts = texts.filter((t) => amounts.has(t.id))

  /** Tutarın solunda aynı satırda duran etiket(ler), aynı kap içinde. */
  const labelOf = (t: PriceText, ancestor: string): string | null => {
    const left = labels
      .filter((l) => within(l, ancestor) && sameRow(l, t) && l.x + l.w <= t.x + 2)
      .sort((p, q) => p.x - q.x)
    return left.length === 0 ? null : left.map((l) => l.text.trim()).join(' ')
  }

  // --- 1. Kart fiyatları: üstü çizili eski fiyat + indirimli fiyat (+ %) ---
  const isOld = (t: PriceText) => t.role === 'old' || (t.strike && t.role !== 'new')
  for (const old of amountTexts) {
    if (!isOld(old)) continue
    let partner: PriceText | null = null
    let percent: PriceText | null = null
    for (const ancestor of old.ancestors.slice(0, 5)) {
      const candidates = amountTexts.filter((t) => t.id !== old.id && !isOld(t) && within(t, ancestor))
      if (candidates.length === 0) continue
      const dist = (t: PriceText) => Math.hypot(t.x - old.x, t.y - old.y)
      // Adı "New Price" olan katman önce, sonra en yakını.
      partner = candidates.sort((p, q) => Number(q.role === 'new') - Number(p.role === 'new') || dist(p) - dist(q))[0]
      const level = old.ancestors.indexOf(ancestor)
      for (const pa of old.ancestors.slice(level, level + 3)) {
        const found = texts.filter((t) => percents.has(t.id) && within(t, pa))
        if (found.length > 0) {
          percent = found.sort((p, q) => dist(p) - dist(q))[0]
          break
        }
      }
      break
    }
    if (partner === null || used.has(partner.id) || used.has(old.id)) continue
    const o = amounts.get(old.id) as Amount
    const n = amounts.get(partner.id) as Amount
    let newValue = n.value
    let oldValue = o.value
    let kind: PriceIssueKind | null = null
    if (isPlaceholder(n.value)) {
      newValue = seededPrice(partner.id, n.decimals)
      oldValue = seededOldPrice(newValue, old.id, o.decimals)
      kind = 'placeholder'
    } else if (isPlaceholder(o.value) || o.value <= n.value) {
      oldValue = seededOldPrice(n.value, old.id, o.decimals)
      kind = isPlaceholder(o.value) ? 'placeholder' : 'old-low'
    }
    const edits: PriceEdit[] = []
    const write = (t: PriceText, a: Amount, value: number) =>
      edits.push({ id: t.id, start: a.start, end: a.end, text: `${formatAmount(value, a.decimals)}${a.tl ? ' TL' : ''}` })
    if (kind !== null) {
      write(old, o, oldValue)
      // İndirimli fiyat korunsa da yazımı bozuksa (13412,50) aynı satırda düzelir.
      const partnerWritten = partner.text.slice(n.start, n.end)
      if (newValue !== n.value || (partnerWritten !== n.canonical && partnerWritten.replace(' ', ' ') !== n.canonical))
        write(partner, n, newValue)
    }
    let pctBefore = ''
    let pctAfter = ''
    if (percent !== null && !used.has(percent.id)) {
      const p = percents.get(percent.id) as NonNullable<ReturnType<typeof pureMoneyPercent>>
      const expected = discountPercent(oldValue, newValue)
      if (expected > 0 && expected < 100 && p.value !== expected) {
        edits.push({ id: percent.id, start: p.start, end: p.end, text: String(expected) })
        pctBefore = ` · %${p.value}`
        pctAfter = ` · %${expected}`
        kind ??= 'percent'
      }
    }
    if (kind === null) continue
    const show = (v: number, a: Amount) => formatAmount(v, a.decimals)
    issues.push({
      kind,
      anchor: old.id,
      before: `${show(o.value, o)} / ${show(n.value, n)}${pctBefore}`,
      after: `${show(oldValue, o)} / ${show(newValue, n)}${pctAfter}`,
      note: 'Üstü çizili / indirimli fiyat',
      edits
    })
    for (const e of edits) used.add(e.id)
  }

  // --- 2. Satırlar: her tutarın solundaki etiket (tutarın 3 üst kabı içinde aranır) ---
  const rowLabel = new Map<string, string>()
  for (const t of amountTexts) {
    if (isOld(t)) continue
    for (const ancestor of t.ancestors.slice(0, 3)) {
      const l = labelOf(t, ancestor)
      if (l !== null) {
        rowLabel.set(t.id, l)
        break
      }
    }
  }
  /** Düzeltilmiş değerler: sonraki toplamlar düzeltilmiş satırlarla hesaplanır (zincir tutarlı kalsın). */
  const fixed = new Map<string, number>()
  const valueOf = (id: string) => fixed.get(id) ?? (amounts.get(id) as Amount).value
  const rewrite = (t: PriceText, value: number, keepDecimals = true) => {
    const a = amounts.get(t.id) as Amount
    const decimals = (keepDecimals && a.decimals) || Math.round(value * 100) % 100 !== 0
    return { id: t.id, start: a.start, end: a.end, text: `${formatAmount(value, decimals)}${a.tl ? ' TL' : ''}` }
  }
  const written = (t: PriceText) => {
    const a = amounts.get(t.id) as Amount
    return t.text.slice(a.start, a.end)
  }

  // --- 3. Kampanya satırı etiketiyle çelişiyor: "1.000 TL'ye 200 TL Sepette İndirim" → 200 TL düşülür ---
  for (const t of amountTexts) {
    const label = rowLabel.get(t.id)
    if (label === undefined || used.has(t.id)) continue
    const m = CAMPAIGN.exec(label)
    if (m === null) continue
    const off = parseNumber(m[2])
    const a = amounts.get(t.id) as Amount
    if (off === null || Math.abs(off.value - a.value) < 0.005) continue
    fixed.set(t.id, off.value)
    // Kampanya tutarı etiketteki gibi yazılır (200 TL, -50 TL komşusu gibi küsuratsız).
    const edit = rewrite(t, off.value, off.decimals)
    const sign = a.negative ? t.text.slice(0, a.start) : ''
    issues.push({
      kind: 'campaign',
      anchor: t.id,
      before: `${sign}${written(t)}`,
      after: `${sign}${edit.text}`,
      note: `Etikette ${formatAmount(off.value, off.decimals)} TL indirim yazıyor`,
      edits: [edit]
    })
    used.add(t.id)
  }

  /** Toplamın tutarı: aynı satırda sağda, yoksa hemen altında. */
  const amountFor = (label: PriceText): PriceText | undefined =>
    amountTexts
      .filter((t) => !t.strike && sameRow(t, label) && t.x >= label.x + label.w - 2)
      .sort((p, q) => p.x - q.x)[0] ??
    amountTexts
      .filter(
        (t) =>
          !t.strike &&
          t.y >= label.y + label.h - 2 &&
          t.y - (label.y + label.h) < label.h * 2 &&
          t.x < label.x + label.w &&
          t.x + t.w > label.x
      )
      .sort((p, q) => p.y - q.y)[0]

  const pushTotal = (total: PriceText, value: number, note: string) => {
    const a = amounts.get(total.id) as Amount
    fixed.set(total.id, value)
    if (Math.abs(value - a.value) < 0.005 || used.has(total.id)) return
    const edit = rewrite(total, value)
    issues.push({ kind: 'total', anchor: total.id, before: written(total), after: edit.text, note, edits: [edit] })
    used.add(total.id)
  }
  const describe = (rows: { id: string; minus: boolean }[]) =>
    rows
      .map((r, i) => {
        const a = amounts.get(r.id) as Amount
        // Düzeltilen satır yeni yazıldığı gibi gösterilir (−200, −200,00 değil).
        const v = valueOf(r.id)
        const shown = formatAmount(v, (a.decimals && !fixed.has(r.id)) || Math.round(v * 100) % 100 !== 0)
        return i === 0 ? (r.minus ? `− ${shown}` : shown) : `${r.minus ? '−' : '+'} ${shown}`
      })
      .join(' ')

  // --- 4. Kazanç toplamı: "Toplam Kazancın" altındaki indirim satırlarının toplamı ---
  /** Kazanç etiketi → altındaki satırlar (boşsa satırlar kapalı/gizli) */
  const savingsRows = new Map<string, string[]>()
  const savingsLabels = labels.filter((l) => SAVINGS_LABEL.test(lower(l.text)) && amountFor(l) !== undefined)
  /** Ekran başına hesaplanan kazanç: aynı ekrandaki ikinci "Toplam Kazancın" buna eşit olmalı */
  const savingsByScreen = new Map<string, number>()
  const screenKey = (t: PriceText) => t.ancestors[t.ancestors.length - 1] ?? ''
  for (const label of savingsLabels) {
    const total = amountFor(label) as PriceText
    let rows: PriceText[] = []
    for (const ancestor of label.ancestors) {
      rows = amountTexts.filter(
        (t) => t.id !== total.id && rowLabel.has(t.id) && within(t, ancestor) && t.y >= label.y + label.h - 2
      )
      if (rows.length > 0) break
    }
    rows.sort((p, q) => p.y - q.y)
    savingsRows.set(label.id, rows.map((r) => r.id))
    if (rows.length === 0) continue
    const sum = Math.round(rows.reduce((s, r) => s + valueOf(r.id), 0) * 100) / 100
    savingsByScreen.set(screenKey(label), sum)
    pushTotal(total, sum, describe(rows.map((r) => ({ id: r.id, minus: false }))))
  }
  // Satırları olmayan kazanç (ör. ödeme butonunun yanındaki "Toplam Kazancın" etiketi) yukarıdakine eşit olmalı.
  for (const label of savingsLabels) {
    if ((savingsRows.get(label.id) ?? []).length > 0) continue
    const value = savingsByScreen.get(screenKey(label))
    if (value === undefined) continue
    pushTotal(amountFor(label) as PriceText, value, 'Yukarıdaki toplam kazançla aynı olmalı')
  }
  const inSavings = new Set(Array.from(savingsRows.values()).flat())
  const savingsTotals = new Map(savingsLabels.map((l) => [(amountFor(l) as PriceText).id, l.id]))

  // --- 5. Ödenecek / toplam tutar ---
  for (const label of labels) {
    if (!isTotalLabel(label.text)) continue
    const total = amountFor(label)
    if (total === undefined || used.has(total.id)) continue
    // Satırları içeren en yakın kap: toplam etiketinin atalarından, içinde en az bir "etiket … tutar" satırı olan.
    let rows: { id: string; label: string; t: PriceText }[] = []
    for (const ancestor of label.ancestors) {
      rows = amountTexts
        .filter((t) => t.id !== total.id && rowLabel.has(t.id) && within(t, ancestor) && t.y + t.h <= label.y + 2)
        .map((t) => ({ id: t.id, label: rowLabel.get(t.id) as string, t }))
        .filter((r) => !isTotalLabel(r.label) && !INFO_LABEL.test(lower(r.label)))
      if (rows.length > 0) break
    }
    // Kazanç toplamı satırları açıksa satırlar sayılır, toplamı sayılmaz; kapalıysa toplamı düşülür.
    rows = rows.filter((r) => {
      const owner = savingsTotals.get(r.id)
      return owner === undefined || (savingsRows.get(owner) ?? []).length === 0
    })
    if (rows.length === 0) continue
    rows.sort((p, q) => p.t.y - q.t.y)
    const sub = rows.map((r) => SUBTOTAL_LABEL.test(lower(r.label))).lastIndexOf(true)
    if (sub > 0) rows = rows.slice(sub)
    const signed = rows.map((r) => ({
      id: r.id,
      minus:
        (amounts.get(r.id) as Amount).negative ||
        MINUS_LABEL.test(lower(r.label)) ||
        inSavings.has(r.id) ||
        savingsTotals.has(r.id)
    }))
    const sum = Math.round(signed.reduce((s, r) => s + (r.minus ? -valueOf(r.id) : valueOf(r.id)), 0) * 100) / 100
    if (sum <= 0) continue
    pushTotal(total, sum, describe(signed))
  }

  // --- 6. Tek başına duran yer tutucu fiyat ---
  for (const t of amountTexts) {
    if (used.has(t.id)) continue
    const a = amounts.get(t.id) as Amount
    if (!isPlaceholder(a.value)) continue
    const value = seededPrice(t.id, a.decimals)
    const text = `${formatAmount(value, a.decimals)}${a.tl ? ' TL' : ''}`
    issues.push({ kind: 'placeholder', anchor: t.id, before: t.text.slice(a.start, a.end), after: text, edits: [{ id: t.id, start: a.start, end: a.end, text }] })
    used.add(t.id)
  }

  // --- 7. Yazım ---
  for (const t of amountTexts) {
    if (used.has(t.id)) continue
    const a = amounts.get(t.id) as Amount
    const written = t.text.slice(a.start, a.end)
    // Tutar ile TL arasındaki bölünmez boşluk da doğru.
    if (written === a.canonical || written.replace(' ', ' ') === a.canonical) continue
    issues.push({ kind: 'format', anchor: t.id, before: written, after: a.canonical, edits: [{ id: t.id, start: a.start, end: a.end, text: a.canonical }] })
    used.add(t.id)
  }

  return issues
}
