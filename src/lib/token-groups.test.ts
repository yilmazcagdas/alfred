import { describe, expect, it } from 'vitest'

import { gapIsIdle, groupFindings, presentKinds, type GroupableFinding } from './token-groups'

const row = (id: string, o: Partial<GroupableFinding> = {}): GroupableFinding => ({
  id,
  section: 'magic',
  kind: 'gap',
  title: 'Gap elle girilmiş',
  before: '8',
  after: 'gap/medium',
  ...o
})

describe('groupFindings', () => {
  it('aynı tür + değer + öneri tek grup; tekil satır olduğu gibi kalır', () => {
    const out = groupFindings([row('a'), row('b'), row('c', { before: '2', after: 'gap/2x-small' }), row('d')])
    expect(out).toHaveLength(2)
    const g = out[0] as { group: true; rows: GroupableFinding[]; title: string }
    expect(g.group).toBe(true)
    expect(g.rows.map((r) => r.id)).toEqual(['a', 'b', 'd'])
    expect((out[1] as GroupableFinding).id).toBe('c')
  })
  it('padding kenar etiketi grubu bölmez', () => {
    const out = groupFindings([
      row('a', { kind: 'padding', title: 'Padding elle girilmiş · üst, alt', after: 'padding/large', before: '16' }),
      row('b', { kind: 'padding', title: 'Padding elle girilmiş', after: 'padding/large', before: '16' })
    ])
    expect(out).toHaveLength(1)
    expect((out[0] as { title: string }).title).toBe('Padding elle girilmiş')
  })
  it('tahmin ile kesin öneri ayrı gruplar', () => {
    const out = groupFindings([row('a'), row('b'), row('c', { unsure: true }), row('d', { unsure: true })])
    expect(out).toHaveLength(2)
  })
  it('etkisiz gap değerden bağımsız tek grup, en başta, değerler sıralı', () => {
    const out = groupFindings([
      row('x'),
      row('y'),
      row('z'),
      row('a', { idle: true, before: '10', after: null, removable: true }),
      row('b', { idle: true, before: '2', after: null, removable: true })
    ])
    const g = out[0] as { title: string; before: string; after: string; rows: unknown[] }
    expect(g.title).toBe('Etkisiz gap')
    expect(g.before).toBe('2, 10')
    expect(g.after).toBe('0')
    expect(g.rows).toHaveLength(2)
  })
})

describe('gapIsIdle', () => {
  it('düzende en fazla bir öğe varsa etkisiz; mutlak konumlu sayılmaz, gizli sayılır', () => {
    expect(gapIsIdle([])).toBe(true)
    expect(gapIsIdle([{ absolute: false }])).toBe(true)
    expect(gapIsIdle([{ absolute: false }, { absolute: true }])).toBe(true)
    expect(gapIsIdle([{ absolute: false }, { absolute: false }])).toBe(false)
  })
})

describe('presentKinds', () => {
  it('yalnızca olan türler, sabit sırada', () => {
    expect(presentKinds([row('a', { kind: 'radius' }), row('b', { kind: 'color' }), row('c')])).toEqual(['color', 'gap', 'radius'])
  })
})
