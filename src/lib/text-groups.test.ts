import { describe, expect, it } from 'vitest'

import { groupTextFindings } from './text-groups'

const f = (id: string, kind: string, before: string, after: string | null, unsure?: boolean) => ({
  id,
  kind,
  before,
  after,
  replacement: after,
  unsure
})

describe('groupTextFindings', () => {
  it('aynı tür + yazım + öneri tek grup, tekiller taramadaki sırada', () => {
    const rows = [
      f('a', 'button-case', 'Sepete ekle', 'Sepete Ekle'),
      f('b', 'misspelled', 'sipraiş', 'sipariş'),
      f('c', 'button-case', 'Sepete ekle', 'Sepete Ekle'),
      f('d', 'turkish-chars', 'odeme', 'ödeme'),
      f('e', 'button-case', 'Sepete ekle', 'Sepete Ekle')
    ]
    const out = groupTextFindings(rows)
    expect(out).toHaveLength(3)
    const g = out[0]
    expect('group' in g && g.rows.map((r) => r.id)).toEqual(['a', 'c', 'e'])
    expect(out.slice(1).map((x) => ('group' in x ? 'grup' : x.id))).toEqual(['b', 'd'])
  })

  it('farklı öneri ya da tahmin bayrağı ayrı tutulur', () => {
    const rows = [
      f('a', 'misspelled', 'kargp', 'kargo'),
      f('b', 'misspelled', 'kargp', 'karga'),
      f('c', 'misspelled', 'kargp', 'kargo', true)
    ]
    expect(groupTextFindings(rows).some((x) => 'group' in x)).toBe(false)
  })

  it('büyük grup önce', () => {
    const rows = [f('a', 'x', 'q', 'w'), f('b', 'x', 'q', 'w'), f('c', 'y', 'e', 'r'), f('d', 'y', 'e', 'r'), f('e', 'y', 'e', 'r')]
    const out = groupTextFindings(rows)
    expect(out.map((x) => ('group' in x ? x.rows.length : 0))).toEqual([3, 2])
  })
})
