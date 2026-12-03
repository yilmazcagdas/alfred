// Karakter sayacı: tasarımcının yazdığı/yapıştırdığı ya da seçtiği metnin karakter, kelime ve satır sayısı.

export interface TextCounts {
  chars: number
  words: number
  lines: number
}

// Figma metninde satır sonu \n olur; Shift+Enter'ın yumuşak satır sonu U+2028 (paragraf sonu U+2029).
const LINE_BREAK = new RegExp('\\r\\n|\\r|\\n|' + String.fromCharCode(0x2028) + '|' + String.fromCharCode(0x2029))

type SegmenterCtor = new (locale: string, options: object) => { segment: (text: string) => Iterable<unknown> }

/** Görünen karakter: emoji ve birleşik harf tek sayılır. */
function graphemes(text: string): number {
  const Segmenter = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter
  if (Segmenter === undefined) return Array.from(text).length
  return Array.from(new Segmenter('tr', { granularity: 'grapheme' }).segment(text)).length
}

/** Yalnızca noktalamadan oluşan parça (—, !) kelime sayılmaz. Harf: büyük/küçük biçimi farklı olan karakter. */
const hasLetterOrDigit = (w: string) => /\d/.test(w) || w.toLowerCase() !== w.toUpperCase()

export function countText(text: string): TextCounts {
  if (text === '') return { chars: 0, words: 0, lines: 0 }
  // Windows satır sonu (\r\n) tek karakter sayılır.
  const normalized = text.replace(/\r\n/g, '\n')
  const words = normalized.split(/\s+/).filter(hasLetterOrDigit).length
  return { chars: graphemes(normalized), words, lines: normalized.split(LINE_BREAK).length }
}
