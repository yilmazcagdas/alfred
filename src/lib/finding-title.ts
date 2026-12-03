// Bulgu satırının başlığı. Katman adları çoğu zaman teknik ve İngilizce ("Date and Time");
// tasarımcı için anlamlı olan, metnin kendisidir.

const MAX = 60
const LETTERS = /[A-Za-zÇĞİÖŞÜçğıöşü]/g

/**
 * Metinde, bulunan değerin (`start`–`end`) dışında en az 3 harf varsa başlık metnin kendisidir
 * (tek satıra indirilir, uzunsa kısaltılır). Metin yalnızca değerden oluşuyorsa `fallback` (katman adı) döner.
 */
export function findingTitle(characters: string, start: number, end: number, fallback: string): string {
  const rest = characters.slice(0, start) + characters.slice(end)
  const letters = rest.match(LETTERS)?.length ?? 0
  if (letters < 3) return fallback
  const line = characters.replace(/\s+/g, ' ').trim()
  return line.length > MAX ? `${line.slice(0, MAX - 1).trimEnd()}…` : line
}
