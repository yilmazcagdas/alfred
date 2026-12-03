// Sihirli Sayı Bulucu: tekrar eden bulguları grupla, türe göre süz (1.1.0).
// Aynı sorun aynı düzeltmeyle onlarca yerde çıkıyor ("8 → gap/medium" ×34). Tasarımcı bunu tek kararla düzeltsin diye
// aynı tür + aynı eski değer + aynı öneri tek grup kartı olur. Etkisiz gap (tek öğeli kutuda gap) değeri ne olursa
// olsun tek grup: kaldırılınca görünüm değişmez.

export type FindingKind = 'color' | 'stroke' | 'gap' | 'padding' | 'radius'

export const KIND_LABELS: Record<FindingKind, string> = {
  color: 'Renk',
  stroke: 'Kenarlık',
  gap: 'Gap',
  padding: 'Padding',
  radius: 'Köşe'
}

const KIND_ORDER: FindingKind[] = ['color', 'stroke', 'gap', 'padding', 'radius']

export interface GroupableFinding {
  id: string
  section: string
  kind?: FindingKind
  title: string
  before: string
  after: string | null
  note?: string
  unsure?: boolean
  near?: boolean
  inLibrary?: boolean
  removable?: boolean
  idle?: boolean
}

export interface FindingGroup<T> {
  group: true
  key: string
  title: string
  before: string
  after: string | null
  note?: string
  idle: boolean
  rows: T[]
}

/** "Padding elle girilmiş · üst, alt" → "Padding elle girilmiş" */
export const baseTitle = (title: string) => title.split(' · ')[0]

const groupKey = (f: GroupableFinding) =>
  f.idle === true
    ? 'idle-gap'
    : [f.section, f.kind ?? '', baseTitle(f.title), f.before, f.after ?? '', f.note ?? '', f.unsure === true, f.near === true, f.inLibrary === true].join('|')

/**
 * En az `min` satırlık tekrarlar grup olur, gerisi tek satır kalır. Gruplar büyükten küçüğe, etkisiz gap en başta;
 * tek satırlar taramadaki sırada.
 */
export function groupFindings<T extends GroupableFinding>(rows: T[], min = 2): (T | FindingGroup<T>)[] {
  const buckets = new Map<string, T[]>()
  for (const f of rows) {
    const key = groupKey(f)
    buckets.set(key, [...(buckets.get(key) ?? []), f])
  }
  const groups: FindingGroup<T>[] = []
  const singles: T[] = []
  for (const [key, list] of Array.from(buckets)) {
    if (list.length < min) {
      singles.push(...list)
      continue
    }
    const first = list[0]
    const idle = key === 'idle-gap'
    const values = Array.from(new Set(list.map((f) => f.before))).sort((a, b) => Number(a) - Number(b))
    groups.push({
      group: true,
      key,
      title: idle ? 'Etkisiz gap' : baseTitle(first.title),
      before: idle ? values.join(', ') : first.before,
      after: idle ? '0' : first.after,
      note: idle ? IDLE_GAP_NOTE : first.note,
      idle,
      rows: list
    })
  }
  groups.sort((a, b) => Number(b.idle) - Number(a.idle) || b.rows.length - a.rows.length)
  const order = new Map(rows.map((f, i) => [f.id, i]))
  singles.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  return [...groups, ...singles]
}

export const IDLE_GAP_NOTE = 'Kutuda tek öğe var, gap hiçbir şeyi itmiyor. 0 yapılır, görünüm değişmez.'

/** Ekranda olan türler, sabit sırada. */
export function presentKinds(rows: GroupableFinding[]): FindingKind[] {
  const seen = new Set(rows.map((f) => f.kind).filter((k): k is FindingKind => k !== undefined))
  return KIND_ORDER.filter((k) => seen.has(k))
}

/**
 * Gap'i etkisiz mi: düzende yer alan (mutlak konumlu olmayan) en fazla bir çocuk. Gizli çocuk da sayılır; bileşende
 * özellikle açılıp kapanan parça gap'i yeniden etkili yapar, ona dokunulmaz.
 */
export function gapIsIdle(children: { absolute: boolean }[]): boolean {
  return children.filter((c) => !c.absolute).length <= 1
}
