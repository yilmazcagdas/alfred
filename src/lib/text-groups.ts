// obfedes: tekrar eden bulguları grupla (1.5.0). Sihirli Sayı Bulucu'daki kalıp (`token-groups.ts`).
// Aynı hata aynı düzeltmeyle birçok metinde çıkıyor ("Sepete ekle → Sepete Ekle" ×12). Tasarımcı bunu tek kararla
// düzeltsin diye aynı tür + aynı yazım + aynı öneri + aynı tahmin bayrağı tek grup kartı olur.

export interface GroupableTextFinding {
  id: string
  kind: string
  before: string
  after: string | null
  replacement: string | null
  unsure?: boolean
}

export interface TextFindingGroup<T> {
  group: true
  key: string
  kind: string
  before: string
  after: string | null
  rows: T[]
}

const groupKey = (f: GroupableTextFinding) => [f.kind, f.before, f.after ?? '', f.replacement ?? '', f.unsure === true].join('|')

/** En az `min` satırlık tekrarlar grup olur; gruplar büyükten küçüğe, tek satırlar taramadaki sırada. */
export function groupTextFindings<T extends GroupableTextFinding>(rows: T[], min = 2): (T | TextFindingGroup<T>)[] {
  const buckets = new Map<string, T[]>()
  for (const f of rows) {
    const key = groupKey(f)
    const list = buckets.get(key)
    if (list === undefined) buckets.set(key, [f])
    else list.push(f)
  }
  const groups: TextFindingGroup<T>[] = []
  const singles: T[] = []
  for (const [key, list] of Array.from(buckets)) {
    if (list.length < min) {
      singles.push(...list)
      continue
    }
    const first = list[0]
    groups.push({ group: true, key, kind: first.kind, before: first.before, after: first.after, rows: list })
  }
  groups.sort((a, b) => b.rows.length - a.rows.length)
  const order = new Map(rows.map((f, i) => [f.id, i]))
  singles.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  return [...groups, ...singles]
}
