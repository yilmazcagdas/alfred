// Metin yakala: görseldeki metni Tesseract.js (WebAssembly, Apache 2.0) ile tasarımcının makinesinde okur.
// Sunucu, API anahtarı, ücret yok; görsel dışarı gönderilmez. Motor ve dil verisi (tur, ≈2 MB)
// araç ilk kullanıldığında jsDelivr'den iner, sonra tarayıcı önbelleğinden gelir. Alfred'in açılışını ağırlaştırmasın
// diye kütüphane ui.js'e gömülmez, script olarak tembel yüklenir. Kalıcı hafıza yok (clientStorage/IndexedDB yazılmaz).

import { type CropRect, fitRect } from './ocr-crop'

const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js'

/** OCR'a girecek görselin hedef ölçüsü: küçük ekran görüntüsü büyütülür (ince yazı okunsun), dev görsel küçültülür. */
export function ocrSize(width: number, height: number): { width: number; height: number; scale: number } {
  const longest = Math.max(width, height)
  let scale = 1
  if (longest > 0 && longest < 1200) scale = Math.min(2, 1600 / longest)
  else if (longest > 3000) scale = 3000 / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale }
}

/** Tesseract çıktısını temizler: satır sonlarını korur, satır sonundaki boşlukları ve fazla boş satırları atar. */
export function cleanOcrText(text: string): string {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export type OcrStage = 'loading' | 'reading'
export interface OcrProgress {
  stage: OcrStage
  /** 0–1; bilinmiyorsa null */
  progress: number | null
}

// ---------- Satırları kurma ----------
//
// Tesseract'ın düz metni yerine kelime kutuları kullanılır: satır kenarındaki logo ve ikon parçaları ayıklanır,
// kendiliğinden kaymış paragraf satırları birleştirilir.
// Ölçümler: logo yazısı "gswatkargo" güveni 0–39; başlık ikonu "Fİ?" güveni 44; chevron ">" ve
// tire "—" güveni 96 ama kelime değil, tek başına sembol. Gerçek metnin güveni neredeyse hep 90+.

export interface OcrBoxWord {
  text: string
  confidence: number
  bbox: { x0: number; x1: number; y0: number; y1: number }
}
export interface OcrBlock {
  paragraphs: { lines: { words: OcrBoxWord[] }[] }[]
}
export interface OcrWord {
  text: string
  /** Satır kenarında ve düşük güvenli (logo, ikon): sözlükte yoksa atılır (main, `finishOcr`) */
  suspect: boolean
}
export interface OcrLine {
  words: OcrWord[]
  /** Yeni paragrafın ilk satırı (öncesine boş satır gelir) */
  paragraphStart: boolean
  /** Önceki satırın devamı (paragraf görselde kaymış): satır sonu yerine boşlukla eklenir */
  continues: boolean
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]
}

/** Bu güvenin altındaki kenar kelimesi şüphelidir. */
const LOW_CONFIDENCE = 60
/** Kenar kelimesi satırdaki kelime yüksekliğinin bu oranından küçükse süs sayılır. */
const SMALL_SHARE = 0.6
/**
 * Kelime güvenlerinin ortancası bunun altındaki yan sütun atılır: banner'da ürün fotoğrafının okunmuş
 * parçaları (ölçüm: fotoğraf sütunları ≈30 ve ≈54, yazı sütunu 96; "YARALAN", "some" sözlükte geçse de).
 */
const COLUMN_CONFIDENCE = 65
/** Yan kutudaki tek kısa kelime bu güvenin altındaysa fotoğraf parçası sayılır. */
const SURE = 90
const letterCount = (text: string) => text.replace(/[^A-Za-z0-9ÇĞİÖŞÜçğıöşüÂâÎîÛû]/g, '').length
/** Tek sütunlu paragrafın güven ortancası bunun altındaysa paragraf baştan sona çöp sayılır. */
const PARAGRAPH_CONFIDENCE = 50

/**
 * Kelime güvenlerinin ortancası. Ortalama değil: gerçek metin sütununda logo (0) ve düşük okunan bir kelime (13)
 * ortalamayı 56'ya indirip sütunu attırıyordu; ortanca 96 kalır.
 */
function columnConfidence(rows: OcrBoxWord[][]): number {
  const c = rows
    .flat()
    .map((w) => w.confidence)
    .sort((a, b) => a - b)
  return c.length === 0 ? 0 : c[Math.floor(c.length / 2)]
}
const LETTERS = 'A-Za-z0-9ÇĞİÖŞÜçğıöşüÂâÎîÛû'
const NO_LETTER = new RegExp(`^[^${LETTERS}]+$`)
/**
 * Kenarda tek başına dursa da metne ait işaretler: noktalama, tırnak, parantez, para ve yüzde. `&` yok: satır başında
 * tek başına `&` ikon okumasıdır (Tebrikler banner'ındaki konfeti); satır içindeki `&`'e zaten dokunulmaz.
 */
const TEXT_MARK = /^[.,;:!?…'"“”‘’()[\]%$€₺]+$/
const LOWER_START = /^[("'“‘]*[a-zçğıöşüâîû]/
/** Bu işaretle biten satır cümleyi ya da başlığı bitirir; sonraki satır ona eklenmez. */
const LINE_END = /[.!?…:]["'”’)]*$/

/** Kenar kelimesi içerideki komşusundan satırın kelime aralığının bu katından uzaksa kopuktur. */
const DETACHED = 3
/** Kenar kelimesi satırdaki kelime yüksekliğinin bu katından uzunsa (ve emin okunmadıysa) ikondur. */
const TALL_SHARE = 1.8

/** Kenardaki ikon sembolü (› > — • |): harfi rakamı yok, metin işareti değil. */
const isIconSymbol = (text: string) => NO_LETTER.test(text) && !TEXT_MARK.test(text)

interface Shaped {
  words: OcrWord[]
  x0: number
  x1: number
  firstWidth: number
}

/** Satırın iki kenarından içeri doğru: ikon sembolleri atılır, düşük güvenli kelimeler şüpheli işaretlenir. */
function shapeLine(input: OcrBoxWord[]): Shaped | null {
  const words = input
  const keep = words.map(() => true)
  const suspect = words.map(() => false)
  const mid = median(words.map((w) => w.bbox.y1 - w.bbox.y0))
  const gaps = words.slice(1).map((w, i) => w.bbox.x0 - words[i].bbox.x1)
  // Kelime aralığı emin okunan komşulardan: fotoğraf parçalarının uzak boşlukları ortancayı şişirmesin.
  const sureGaps = gaps.filter((g, i) => g > 0 && words[i].confidence >= LOW_CONFIDENCE && words[i + 1].confidence >= LOW_CONFIDENCE)
  const wordGap = median(sureGaps.length > 0 ? sureGaps : gaps.filter((g) => g > 0))
  const walk = (order: number[]) => {
    for (let k = 0; k < order.length; k++) {
      const i = order[k]
      const w = words[i]
      const h = w.bbox.y1 - w.bbox.y0
      const next = order[k + 1]
      // İçerideki komşusundan kelime aralığının çok üstünde uzak: fotoğraftan okunmuş parça (banner'da "Team", güven 28).
      const detached =
        next !== undefined && words.length >= 3 && wordGap > 0 && Math.abs(gaps[Math.min(i, next)]) > DETACHED * wordGap
      if (isIconSymbol(w.text)) keep[i] = false
      else if (w.confidence < LOW_CONFIDENCE && detached) keep[i] = false
      // Düşük güvenli ve satırın geri kalanından çok küçük: buton içi ya da süs (banner'da "eser", güven 0).
      else if (w.confidence < LOW_CONFIDENCE && h < SMALL_SHARE * mid) keep[i] = false
      // Satırın iki katı boyunda ve emin okunmamış: yazının yanındaki ikon (kalp ikonu "NU", güven 70).
      else if (w.confidence < SURE && h > TALL_SHARE * mid) keep[i] = false
      else if (w.confidence < LOW_CONFIDENCE) suspect[i] = true
      else break
    }
  }
  const idx = words.map((_, i) => i)
  walk(idx)
  walk([...idx].reverse())
  const kept = idx.filter((i) => keep[i])
  if (kept.length === 0) return null
  const first = words[kept[0]].bbox
  return {
    words: kept.map((i) => ({ text: words[i].text, suspect: suspect[i] })),
    x0: first.x0,
    x1: words[kept[kept.length - 1]].bbox.x1,
    firstWidth: first.x1 - first.x0
  }
}

/**
 * Önceki satır görselde yer kalmadığı için mi kaydı: sonraki satırın ilk kelimesi önceki satırın sonuna sığmıyor,
 * sonraki satır küçük harfle başlıyor ve önceki satır cümleyi bitirmiyor. Başlık, liste ve "Devamını Oku" ayrı kalır.
 */
function wraps(prev: Shaped, next: Shaped, right: number, gap: number): boolean {
  const lastWord = prev.words[prev.words.length - 1].text
  if (LINE_END.test(lastWord) || !LOWER_START.test(next.words[0].text)) return false
  return prev.x1 + gap + next.firstWidth > right
}

/** Satırdaki kelime boşluğu, kelime yüksekliğinin bu katından büyükse orada ayrı bir sütun başlar. */
const COLUMN_GAP = 2.5
/** Alt alta iki satır parçası arasındaki boşluk kelime yüksekliğinin bu katını geçerse ayrı kutudur (ızgara hücreleri). */
const BOX_GAP = 1.5

/**
 * Tesseract yan yana kutuları (kart içi sütunlar, banner'da fotoğraf + yazı) tek satır okur. Büyük boşluklarda
 * satır parçalara bölünür (Üye Ol Kazan kartında kutular arası 100+ px, kelime yüksekliği ≈16).
 */
function splitColumns(words: OcrBoxWord[]): { parts: OcrBoxWord[][]; limit: number } {
  const limit = COLUMN_GAP * median(words.map((w) => w.bbox.y1 - w.bbox.y0))
  const parts: OcrBoxWord[][] = [[words[0]]]
  for (let i = 1; i < words.length; i++) {
    if (words[i].bbox.x0 - words[i - 1].bbox.x1 > limit) parts.push([words[i]])
    else parts[parts.length - 1].push(words[i])
  }
  return { parts, limit }
}

/** Bir satırın (ya da bölünmüş satırın bir parçasının) kelimeleri ve kutusu. */
interface Piece {
  words: OcrBoxWord[]
  x0: number
  x1: number
  y0: number
  y1: number
  height: number
  limit: number
  /** Tesseract'ın paragraf ve satır sırası */
  paragraph: number
  line: number
  /** Satır sütunlara bölündü: Tesseract'ın paragraf sınırı bu satırda güvenilmez */
  split: boolean
}

/** Görseldeki bir metin kutusu: alt alta, yatayda örtüşen satır parçaları (kart hücresi, buton, paragraf). */
interface TextBox {
  pieces: Piece[]
  x0: number
  x1: number
  y0: number
  y1: number
}

/**
 * Kelimeleri konumlarına göre metin kutularına toplar. Tesseract'ın blok/paragraf sırasına güvenilmez: 2×2 ızgarada
 * iki sütunun satırlarını tek satır, son satırı ayrı paragraf okuyordu. Parça, yatayda örtüştüğü (sütun
 * boşluğu kadar pay: ortalanmış kısa satır) ve hemen altına düştüğü kutuya eklenir; yoksa yeni kutu açar.
 */
function toBoxes(blocks: readonly OcrBlock[]): TextBox[] {
  const pieces: Piece[] = []
  let paragraphNo = 0
  let lineNo = 0
  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      paragraphNo++
      for (const l of paragraph.lines) {
        const words = l.words.filter((w) => w.text.trim() !== '')
        if (words.length === 0) continue
        lineNo++
        const { parts, limit } = splitColumns(words)
        for (const part of parts) {
          // Dikey ölçü güvenilir kelimelerden: satıra karışan ikon, buton ya da fotoğraf parçası (50–130 px) satırı
          // yukarı çekmesin. Ortanca konum, yükseklik olarak en uzun kelime (x yüksekliğindeki "on", "ve" değil).
          const sure = part.filter((w) => w.confidence >= LOW_CONFIDENCE)
          const ref = sure.length > 0 ? sure : part
          pieces.push({
            words: part,
            x0: part[0].bbox.x0,
            x1: part[part.length - 1].bbox.x1,
            y0: median(ref.map((w) => w.bbox.y0)),
            y1: median(ref.map((w) => w.bbox.y1)),
            height: Math.max(...ref.map((w) => w.bbox.y1 - w.bbox.y0)),
            limit,
            paragraph: paragraphNo,
            line: lineNo,
            split: parts.length > 1
          })
        }
      }
    }
  }
  pieces.sort((a, b) => a.y0 - b.y0 || a.line - b.line || a.x0 - b.x0)
  const boxes: TextBox[] = []
  for (const piece of pieces) {
    // Çöp parça (ikon, fotoğraf) baştan atılır: altındaki yazıyı yanına almasın, sıraları birbirine bağlamasın.
    if (columnConfidence([piece.words]) < PARAGRAPH_CONFIDENCE) continue
    let best: TextBox | null = null
    let bestGap = Infinity
    for (const box of boxes) {
      const last = box.pieces[box.pieces.length - 1]
      if (last.line === piece.line) continue
      const gap = piece.y0 - last.y1
      // Küçük olanın yüksekliği: ikonun (≈130 px) altındaki yazı ikona yapışmasın.
      const h = Math.min(last.height, piece.height)
      if (gap < -0.5 * h || gap > BOX_GAP * h) continue
      if (piece.x0 > box.x1 + piece.limit || piece.x1 < box.x0 - piece.limit) continue
      if (gap < bestGap) {
        best = box
        bestGap = gap
      }
    }
    if (best === null) boxes.push({ pieces: [piece], x0: piece.x0, x1: piece.x1, y0: piece.y0, y1: piece.y1 })
    else {
      best.pieces.push(piece)
      best.x0 = Math.min(best.x0, piece.x0)
      best.x1 = Math.max(best.x1, piece.x1)
      best.y1 = Math.max(best.y1, piece.y1)
    }
  }
  return boxes
}

/**
 * Kutuları okuma sırasına dizer: dikeyde örtüşen kutular aynı sıradadır (ızgaranın bir satırı), sıralar yukarıdan
 * aşağı; sıra içinde yatayda örtüşen kutular bir sütundur, sütunlar soldan sağa, sütun içi yukarıdan aşağı.
 * Dönen her sıra, içinde yan yana kutu olup olmadığıyla birlikte (yan kutuda çöp eşiği yüksek).
 */
function readingRows(boxes: TextBox[]): { boxes: TextBox[]; side: boolean }[] {
  const sorted = [...boxes].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  const rows: { boxes: TextBox[]; y1: number }[] = []
  for (const box of sorted) {
    const row = rows[rows.length - 1]
    if (row !== undefined && box.y0 < row.y1) {
      row.boxes.push(box)
      row.y1 = Math.max(row.y1, box.y1)
    } else rows.push({ boxes: [box], y1: box.y1 })
  }
  return rows.map(({ boxes: inRow }) => {
    const columns: { x0: number; x1: number; boxes: TextBox[] }[] = []
    for (const box of [...inRow].sort((a, b) => a.x0 - b.x0)) {
      const col = columns.find((c) => box.x0 < c.x1 && box.x1 > c.x0)
      if (col === undefined) columns.push({ x0: box.x0, x1: box.x1, boxes: [box] })
      else {
        col.boxes.push(box)
        col.x1 = Math.max(col.x1, box.x1)
      }
    }
    return {
      boxes: columns.sort((a, b) => a.x0 - b.x0).flatMap((c) => c.boxes.sort((a, b) => a.y0 - b.y0)),
      side: columns.length > 1
    }
  })
}

/**
 * Tesseract bloklarını satırlara çevirir (bkz. `toBoxes`, `readingRows`, `shapeLine`, `wraps`). Her metin kutusu
 * ayrı paragraf olur; kutu içinde Tesseract'ın paragraf sınırı korunur (sütunlara bölünmüş satırda değil).
 */
export function shapeOcr(blocks: readonly OcrBlock[]): OcrLine[] {
  const out: OcrLine[] = []
  for (const row of readingRows(toBoxes(blocks))) {
    for (const box of row.boxes) {
      const rows = box.pieces.map((p) => p.words)
      if (columnConfidence(rows) < (row.side ? COLUMN_CONFIDENCE : PARAGRAPH_CONFIDENCE)) continue
      // Harfi rakamı olmayan kutu (tek başına parantez, tırnak): ikon okuması.
      if (rows.every((ws) => ws.every((w) => NO_LETTER.test(w.text)))) continue
      // Yan kutuda tek kısa kelime (fotoğraftan "Lem", "la"): çok emin okunmadıysa fotoğraf parçası.
      const words = rows.flat().filter((w) => w.confidence >= LOW_CONFIDENCE)
      if (row.side && words.length === 1 && letterCount(words[0].text) <= 3 && words[0].confidence < SURE) continue
      const gap = median(rows.flatMap((ws) => ws.slice(1).map((w, i) => w.bbox.x0 - ws[i].bbox.x1)).filter((g) => g > 0))
      // Kutunun sağ kenarı atılan ikonlar dahil (chevron kartın sağ kenarını belirler).
      const right = box.x1
      let prev: Shaped | null = null
      let prevPiece: Piece | null = null
      for (const piece of box.pieces) {
        const line = shapeLine(piece.words)
        if (line === null) continue
        const newParagraph =
          prevPiece !== null && piece.paragraph !== prevPiece.paragraph && !piece.split && !prevPiece.split
        out.push({
          words: line.words,
          paragraphStart: out.length > 0 && (prev === null || newParagraph),
          continues: prev !== null && !newParagraph && wraps(prev, line, right, gap)
        })
        prev = line
        prevPiece = piece
      }
    }
  }
  return out
}

/** Satırları düz metne çevirir. `keep` false dönen kelime atlanır. */
export function joinOcrLines(lines: readonly OcrLine[], keep: (w: OcrWord) => boolean = () => true): string {
  let out = ''
  // Tamamen atılan satır (ikon, fotoğraf parçası) paragraf başıysa işaret sonraki satıra geçer;
  // ardından gelen satır ona "devam" sayılmaz.
  let paragraph = false
  let skipped = false
  for (const line of lines) {
    const text = line.words.filter(keep).map((w) => w.text).join(' ')
    if (text === '') {
      paragraph ||= line.paragraphStart
      skipped = true
      continue
    }
    const starts = paragraph || line.paragraphStart
    if (out === '') out = text
    else out += (starts ? '\n\n' : line.continues && !skipped ? ' ' : '\n') + text
    paragraph = false
    skipped = false
  }
  return cleanOcrText(out)
}

interface TesseractWorker {
  /** Alttaki Web Worker (çökmesini dinlemek için) */
  worker: Worker
  recognize(
    image: HTMLCanvasElement,
    options: object,
    output: { blocks: true; text: false }
  ): Promise<{ data: { blocks: OcrBlock[] | null } }>
  terminate(): Promise<void>
}
interface TesseractGlobal {
  createWorker(
    langs: string[],
    oem: number,
    options: {
      logger: (m: { status: string; progress: number }) => void
      errorHandler: (e: unknown) => void
      cacheMethod: string
    }
  ): Promise<TesseractWorker>
}

/**
 * Okuma motorunun hatası. `download`: motor ya da dil verisi inmedi (bağlantı). `stalled`: motor hazırdı ama okuma
 * yanıt vermedi ya da çöktü. Görselin kendisi bozuksa düz `Error` gelir.
 */
export class OcrError extends Error {
  constructor(
    public kind: 'download' | 'stalled',
    message: string
  ) {
    super(message)
  }
}

/** Motor hazırlanırken (indirme + kurulum) bu kadar süre hiç ilerleme gelmezse vazgeçilir. Toplam indirme ≈6 MB. */
const LOAD_STALL_MS = 60_000
/** Okuma sırasında bu kadar süre ilerleme gelmezse motor takılmış sayılır. */
const READ_STALL_MS = 90_000

/** Motordan son ilerleme haberi (bkz. `stallGuard`). */
let lastSignal = 0

/**
 * İşi bekler; `ms` boyunca motordan hiç haber (`lastSignal`) gelmezse `fail()` hatasıyla bırakır. Toplam süre sınırı
 * değil: yavaş ama ilerleyen iş kesilmez.
 */
export function stallGuard<T>(work: Promise<T>, ms: number, fail: () => Error, signal: () => number = () => lastSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      if (Date.now() - Math.max(started, signal()) < ms) return
      clearInterval(timer)
      reject(fail())
    }, 1000)
    work.then(
      (v) => {
        clearInterval(timer)
        resolve(v)
      },
      (e) => {
        clearInterval(timer)
        reject(e)
      }
    )
  })
}

let scriptPromise: Promise<TesseractGlobal> | null = null
let workerPromise: Promise<TesseractWorker> | null = null
let listener: ((p: OcrProgress) => void) | null = null
/** Süren okumayı, motorun Web Worker'ı çökerse bitirir. */
let onCrash: ((e: Error) => void) | null = null

function loadScript(): Promise<TesseractGlobal> {
  if (scriptPromise !== null) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const existing = (window as unknown as { Tesseract?: TesseractGlobal }).Tesseract
    if (existing !== undefined) return resolve(existing)
    const s = document.createElement('script')
    s.src = TESSERACT_URL
    s.async = true
    s.onload = () => {
      const t = (window as unknown as { Tesseract?: TesseractGlobal }).Tesseract
      t === undefined ? reject(new OcrError('download', 'Tesseract yüklenemedi')) : resolve(t)
    }
    s.onerror = () => {
      s.remove()
      reject(new OcrError('download', 'Tesseract indirilemedi'))
    }
    document.head.appendChild(s)
  })
  scriptPromise.catch(() => {
    scriptPromise = null
  })
  return scriptPromise
}

/**
 * Motoru kurar (bir kez; sonraki işler aynı motoru kullanır). Kurulum başarısız olursa ya da takılırsa söz bırakılır,
 * sonraki deneme baştan başlar. Tesseract.js'in kendi `createWorker` sözü dil verisi inmezse hiç sonuçlanmıyor
 * (yalnızca çekirdek yüklemesi hatasında reddediyor): `errorHandler` ve `stallGuard` bunu kapatır.
 */
function getWorker(): Promise<TesseractWorker> {
  if (workerPromise !== null) return workerPromise
  lastSignal = Date.now()
  const created = loadScript().then(
    (T) =>
      new Promise<TesseractWorker>((resolve, reject) => {
        const fail = (e: unknown) => reject(new OcrError('download', `Tesseract indirilemedi: ${String(e)}`))
        // Yalnızca Türkçe: tur+eng'de İngilizce model belirsiz harfte kazanıp Ağustos'u "Agustos" okuyordu.
        // tur modeli İngilizce metni de doğru okuyor (ölçüldü); eng'nin 3 MB'ı da inmez.
        T.createWorker(['tur'], 1, {
          cacheMethod: 'none',
          logger: (m) => {
            lastSignal = Date.now()
            if (listener === null) return
            const reading = m.status === 'recognizing text'
            listener({ stage: reading ? 'reading' : 'loading', progress: reading ? m.progress : null })
          },
          // Kurulum bittikten sonra gelen hata (okuma) işin kendi sözünden döner; burada yalnızca kurulum reddedilir.
          errorHandler: fail
        }).then(resolve, fail)
      })
  )
  const guarded = stallGuard(created, LOAD_STALL_MS, () => new OcrError('download', 'Tesseract indirilemedi: zaman aşımı'))
  workerPromise = guarded
  guarded.then(
    (w) => w.worker.addEventListener('error', () => onCrash?.(new OcrError('stalled', 'Okuma motoru durdu'))),
    () => {
      if (workerPromise === guarded) workerPromise = null
      scriptPromise = null
      // Zaman aşımından sonra yine de kurulursa boşta kalmasın.
      created.then(
        (w) => void w.terminate(),
        () => undefined
      )
    }
  )
  return guarded
}

/** Motoru önden hazırlar (araç açılınca): tasarımcı görseli seçerken indirme biter. Hata sessiz; asıl işte yeniden denenir. */
export function warmUpOcr(): void {
  getWorker().catch(() => undefined)
}

/** Rengi belirgin piksel: en büyük ve en küçük kanal farkı bu değerden büyük. */
const SATURATED = 60
/** Piksellerin bu kadarı renkliyse görsel renkli zeminli sayılır (banner). Kargo kartı ≈0,18, banner'lar 0,64–0,79. */
const COLORFUL_SHARE = 0.4

/**
 * Görseli OCR için griye çevirir (RGBA dizisi yerinde değişir, saydam alan beyaz zemine oturur).
 * Gri ton: parlaklık. Renkli zeminli görselde (banner) parlaklık beyaz yazıyı pembe zeminden ayıramıyor
 * (ölçüm: hiç metin çıkmadı); onun yerine her pikselin en koyu kanalı alınır (beyaz yazı beyaz kalır,
 * doygun zemin koyulaşır), kontrast %2–98 aralığına gerilir, zemin koyuysa ters çevrilir (koyu yazı, açık zemin).
 * Bu yol lime şerit gibi açık renkli zeminde yazıyı kaybettirdiği için yalnızca renkli görselde kullanılır.
 * Gri yolda da zemin (ortanca) koyuysa görsel ters çevrilir.
 */
export function toOcrGray(data: Uint8ClampedArray, width = data.length / 4): 'gray' | 'colorful' {
  const n = data.length / 4
  let saturated = 0
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * a + 255 * (1 - a)
    data[i + 3] = 255
    const max = Math.max(data[i], data[i + 1], data[i + 2])
    const min = Math.min(data[i], data[i + 1], data[i + 2])
    if (max - min > SATURATED) saturated++
  }
  const colorful = n > 0 && saturated / n >= COLORFUL_SHARE
  const value = new Uint8Array(n)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    value[p] = colorful
      ? Math.min(data[i], data[i + 1], data[i + 2])
      : Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
  }
  if (colorful) {
    const hist = new Uint32Array(256)
    for (let p = 0; p < n; p++) hist[value[p]]++
    const percentile = (q: number) => {
      let acc = 0
      for (let v = 0; v < 256; v++) if ((acc += hist[v]) > q * n) return v
      return 255
    }
    const lo = percentile(0.02)
    const hi = Math.max(lo + 1, percentile(0.98))
    const stretch = (v: number) => Math.max(0, Math.min(255, Math.round(((v - lo) / (hi - lo)) * 255)))
    const invert = stretch(percentile(0.5)) < 128
    for (let p = 0; p < n; p++) value[p] = invert ? 255 - stretch(value[p]) : stretch(value[p])
  } else if (n > 0) {
    // Zemini koyu görsel (koyu baloncuk, koyu tema) baştan ters çevrilir. Yalnızca invertDarkAreas'a bırakılınca
    // sık beyaz yazının olduğu yer pencere ortalamasında koyu sayılmıyor, çevresi çevriliyor: yamalı görselde
    // Tesseract tek satır okuyordu (1.21.0, bölüm seçiminde kesitin tamamı koyu baloncuk).
    const hist = new Uint32Array(256)
    for (let p = 0; p < n; p++) hist[value[p]]++
    let acc = 0
    let mid = 255
    for (let v = 0; v < 256; v++) if ((acc += hist[v]) > n / 2) {
      mid = v
      break
    }
    if (mid < 128) for (let p = 0; p < n; p++) value[p] = 255 - value[p]
  }
  invertDarkAreas(value, width)
  for (let p = 0, i = 0; p < n; p++, i += 4) data[i] = data[i + 1] = data[i + 2] = value[p]
  return colorful ? 'colorful' : 'gray'
}

/** Koyu alan: çevresinin (yarıçap `DARK_RADIUS` px) ortalama parlaklığı bunun altında. */
const DARK_MEAN = 100
const DARK_RADIUS = 20
/** Koyu alanın kenar şeridi: çevresinin ortalaması bunun altında (açık zemindeki yazının çevresi ≈200+). */
const BAND_MEAN = 170
/** İkinci, geniş pencere (bkz. `invertDarkAreas`). */
const WIDE_RADIUS = 40
const WIDE_MEAN = 140

/** Pencere toplamı için integral görüntü ((w+1)×(h+1)). */
function integral(value: ArrayLike<number>, width: number, height: number): Uint32Array {
  const W = width + 1
  const sum = new Uint32Array(W * (height + 1))
  for (let y = 0; y < height; y++) {
    let rowSum = 0
    for (let x = 0; x < width; x++) {
      rowSum += value[y * width + x]
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + rowSum
    }
  }
  return sum
}

/** Her pikselin `r` yarıçaplı penceresindeki toplam ve piksel sayısı. */
function forWindows(sum: Uint32Array, width: number, height: number, r: number, fn: (p: number, total: number, area: number) => void) {
  const W = width + 1
  for (let y = 0; y < height; y++) {
    const ya = Math.max(0, y - r)
    const yb = Math.min(height, y + r + 1)
    for (let x = 0; x < width; x++) {
      const xa = Math.max(0, x - r)
      const xb = Math.min(width, x + r + 1)
      fn(y * width + x, sum[yb * W + xb] - sum[ya * W + xb] - sum[yb * W + xa] + sum[ya * W + xa], (xb - xa) * (yb - ya))
    }
  }
}

/**
 * Koyu zeminli alanları (siyah buton, koyu tema ekran görüntüsü) ters çevirir: Tesseract açık zeminde koyu yazıyı
 * okuyor, siyah butondaki beyaz "k12 Teslim Noktası'ndan Al"ı kaybediyordu. Karar pikselin çevresinin
 * ortalamasıyla verilir; açık zemindeki koyu yazının çevresi açık kaldığı için çevrilmez. Koyu alanın kenarında
 * çevrilmeyen koyu şerit beyaza çekilir: yoksa Tesseract yazıyı siyah bir çerçevenin içinde görüp okumuyor.
 * Ortalamalar integral görüntüyle (piksel başına sabit iş).
 */
function invertDarkAreas(value: Uint8Array, width: number): void {
  const height = value.length / width
  if (!Number.isInteger(height) || height === 0) return
  const dark = new Uint8Array(value.length)
  const mean = new Uint8Array(value.length)
  const sums = integral(value, width, height)
  let any = false
  forWindows(sums, width, height, DARK_RADIUS, (p, total, area) => {
    mean[p] = total / area
    if (total < DARK_MEAN * area) dark[p] = 1
  })
  // Geniş pencerede de koyu olmalı: kalın büyük harf ("Banka"nın B'si) dar pencerede koyu görünüp siliniyordu;
  // siyah butonun içi geniş pencerede de (buton dışı dahil) koyu kalır.
  forWindows(sums, width, height, WIDE_RADIUS, (p, total, area) => {
    if (dark[p] === 1 && total >= WIDE_MEAN * area) dark[p] = 0
    else if (dark[p] === 1) any = true
  })
  if (!any) return
  // Koyu alanın bir yarıçap çevresi: oradaki koyu pikseller alanın kenar şerididir.
  const near = new Uint8Array(value.length)
  forWindows(integral(dark, width, height), width, height, DARK_RADIUS, (p, total) => {
    near[p] = total > 0 ? 1 : 0
  })
  for (let p = 0; p < value.length; p++) {
    if (dark[p] === 1) value[p] = 255 - value[p]
    // Çevresi de koyuya yakın (şerit); açık zemindeki koyu yazı (çevresi açık) korunur.
    else if (near[p] === 1 && value[p] < 128 && mean[p] < BAND_MEAN) value[p] = 255
  }
}

/**
 * Görseli canvas'a çizer: istenirse yalnızca `region` (orijinal piksel) kesilir, sonra ölçeklenir ve OCR'a uygun
 * griye çevrilir (`toOcrGray`). Kesit orijinal çözünürlükten alınır: büyük görselin küçük bölümü küçültülmez.
 */
async function prepare(blob: Blob, region?: CropRect | null): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob)
  const r = (region ? fitRect(region, bitmap.width, bitmap.height) : null) ?? { x: 0, y: 0, width: bitmap.width, height: bitmap.height }
  const size = ocrSize(r.width, r.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (ctx === null) throw new Error('Canvas açılamadı')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, r.x, r.y, r.width, r.height, 0, 0, size.width, size.height)
  bitmap.close()
  const image = ctx.getImageData(0, 0, size.width, size.height)
  toOcrGray(image.data, size.width)
  ctx.putImageData(image, 0, 0)
  return canvas
}

/**
 * Görseldeki metni satırlar hâlinde okur (son düzeltme main'de, `finishOcr`). Aynı anda tek iş: yeni iş gelince
 * eskisinin ilerlemesi yeni dinleyiciye gider.
 */
export async function recognizeImage(
  blob: Blob,
  onProgress: (p: OcrProgress) => void,
  region?: CropRect | null
): Promise<OcrLine[]> {
  listener = onProgress
  onProgress({ stage: 'loading', progress: null })
  const [worker, canvas] = await Promise.all([getWorker(), prepare(blob, region)])
  onProgress({ stage: 'reading', progress: 0 })
  lastSignal = Date.now()
  try {
    const crashed = new Promise<never>((_, reject) => {
      onCrash = reject
    })
    const result = await stallGuard(
      Promise.race([worker.recognize(canvas, {}, { blocks: true, text: false }), crashed]),
      READ_STALL_MS,
      () => new OcrError('stalled', 'Okuma yanıt vermiyor')
    )
    return shapeOcr(result.data.blocks ?? [])
  } catch (e) {
    // Takılan ya da çöken motor bırakılır; sonraki iş taze motorla başlar.
    if (workerPromise !== null) {
      const dead = workerPromise
      workerPromise = null
      dead.then(
        (w) => void w.terminate(),
        () => undefined
      )
    }
    throw e instanceof Error ? e : new OcrError('stalled', String(e))
  }
}

/** Görselin bir kesitini yeni PNG olarak verir (orijinal çözünürlükte; kanvasta görünen kesit için). */
export async function cropBlob(blob: Blob, region: CropRect): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const r = fitRect(region, bitmap.width, bitmap.height)
  if (r === null) {
    bitmap.close()
    return blob
  }
  const canvas = document.createElement('canvas')
  canvas.width = r.width
  canvas.height = r.height
  const ctx = canvas.getContext('2d')
  if (ctx === null) throw new Error('Canvas açılamadı')
  ctx.drawImage(bitmap, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((out) => (out === null ? reject(new Error('Kesit kodlanamadı')) : resolve(out)), 'image/png')
  )
}
