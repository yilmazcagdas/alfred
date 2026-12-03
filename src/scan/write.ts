// Metin katmanına aralık aralık yazma. Tarihler ve Metin ortak kullanır.

export interface Replacement {
  start: number
  end: number
  text: string
}

/**
 * Fontları yükler, değişiklikleri sondan başa uygular (öndekiler sonraki konumları kaydırmasın).
 * Yeni metin eskinin sonuna, eskinin son karakterinin stiliyle eklenir, sonra eski silinir: karışık stil korunur.
 * Çağıran önce metnin taramadan sonra değişmediğine ve fontun eksik olmadığına bakmalı.
 */
export async function writeReplacements(node: TextNode, replacements: readonly Replacement[]): Promise<void> {
  await Promise.all(node.getRangeAllFontNames(0, node.characters.length).map((f) => figma.loadFontAsync(f)))
  const sorted = [...replacements].sort((a, b) => b.start - a.start)
  for (const r of sorted) {
    if (r.text !== '') node.insertCharacters(r.end, r.text, 'BEFORE')
    node.deleteCharacters(r.start, r.end)
  }
}
