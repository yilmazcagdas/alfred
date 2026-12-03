// CSV okuyucu: saf mantık. Tırnaklı alanlar, alan içinde virgül ve satır sonu, "" kaçışı.
// Ayırıcı başlık satırından anlaşılır: Türkçe Excel noktalı virgül, Google E-Tablolar virgül, bazen sekme verir.

export type CsvRow = Record<string, string>

/** Başlık satırında en çok geçen ayırıcı (tırnak dışında). */
function delimiterOf(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/))
  let best = ','
  let bestCount = -1
  for (const d of [',', ';', '\t']) {
    let count = 0
    let quoted = false
    for (const c of firstLine) {
      if (c === '"') quoted = !quoted
      else if (c === d && !quoted) count++
    }
    if (count > bestCount) {
      best = d
      bestCount = count
    }
  }
  return best
}

/** Ham hücreler (satır satır). Boş satırlar atılır. */
export function parseCsvCells(input: string): string[][] {
  const text = input.replace(/^﻿/, '')
  const d = delimiterOf(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === d) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''))
}

/** İlk satır başlık; her satır başlık adı → hücre. Başlıktaki boşluklar kırpılır. */
export function parseCsv(input: string): CsvRow[] {
  const [header, ...rows] = parseCsvCells(input)
  if (header === undefined) return []
  const names = header.map((h) => h.trim())
  return rows.map((cells) => {
    const row: CsvRow = {}
    names.forEach((name, i) => {
      if (name !== '') row[name] = (cells[i] ?? '').trim()
    })
    return row
  })
}
