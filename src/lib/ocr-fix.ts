// Metin yakala: OCR sonucunun son düzeltmesi. Main tarafında, Metin aracının sözlüğüyle koşar
// (sözlük main.js'te; UI'a ikinci kez gömülmez).

import { joinOcrLines, type OcrLine } from './ocr'
import { findTextIssues, trLower, trUpper, type Dictionary } from './text-rules'

/** OCR'ın düzeltmesine izin verilen bulgular: yalnızca eksik Türkçe harf ve marka yazımı (kesin olanlar). */
const OCR_FIXES = new Set(['turkish-chars', 'brand'])

/**
 * Satırları metne çevirir: şüpheli kenar kelimesi (logo, ikon parçası) 3 harften kısaysa ya da sözlükte yoksa atılır, sonra eksik Türkçe harfler
 * tamamlanır (Ucretsiz → Ücretsiz, Carsamba → Çarşamba). Tahmin olan öneriler uygulanmaz.
 */
export function finishOcr(lines: readonly OcrLine[], dict: Dictionary): string {
  const text = joinOcrLines(lines, (w) => {
    if (!w.suspect) return true
    const bare = w.text.replace(/^[^A-Za-z0-9ÇĞİÖŞÜçğıöşüÂâÎîÛû]+|[^A-Za-z0-9ÇĞİÖŞÜçğıöşüÂâÎîÛû]+$/g, '')
    // İkon kırıntısı çoğu zaman 1–2 harf (Fİ?, ©): sözlükte "fi" geçse de atılır.
    if (bare.length < 3) return false
    return dict.valid(trLower(bare)) || dict.foreign(bare.toLowerCase())
  })
  const cased = fixStrayCapitals(text, dict)
  const fixes = findTextIssues(cased, dict)
    .filter((i) => OCR_FIXES.has(i.kind) && i.unsure !== true && i.replacement !== null)
    .sort((a, b) => b.start - a.start)
  let out = cased
  let limit = Infinity
  for (const f of fixes) {
    if (f.end > limit) continue
    out = out.slice(0, f.start) + (f.replacement as string) + out.slice(f.end)
    limit = f.start
  }
  return out
}

/**
 * Kelimenin ortasına karışmış büyük harf (OCR: SÜrat, KArgo): ortadaki harfler küçültülünce sözlükte geçerli
 * kelime çıkıyorsa küçültülür. Tamamı büyük harfli kelimeye (KARGO) ve sözlükte olmayan karışık yazıma
 * (MacBook, iPhone) dokunulmaz.
 */
function fixStrayCapitals(text: string, dict: Dictionary): string {
  return text.replace(/[A-Za-zÇĞİÖŞÜçğıöşü]{3,}/g, (word) => {
    const rest = word.slice(1)
    if (rest === trLower(rest) || word === trUpper(word)) return word
    const fixed = word[0] + trLower(rest)
    return dict.valid(trLower(fixed)) ? fixed : word
  })
}
