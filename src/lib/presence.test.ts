import { describe, expect, it } from 'vitest'

import { lobbyPlayers, presenceDiff, presenceState } from './presence'

const meta = (ref: string, extra: Record<string, unknown> = {}) => ({ phx_ref: ref, ...extra })

describe('presence', () => {
  it('tam durum okunur, boş anahtar atlanır', () => {
    expect(presenceState({ a: { metas: [meta('1')] }, b: { metas: [] } })).toEqual({ a: [meta('1')] })
    expect(presenceState(null)).toEqual({})
  })

  it('katılan eklenir, ayrılan oturum çıkar; son oturum gidince kişi listeden düşer', () => {
    let map = presenceState({ a: { metas: [meta('1')] } })
    map = presenceDiff(map, { joins: { a: { metas: [meta('2')] }, b: { metas: [meta('3')] } }, leaves: {} })
    expect(map.a.map((m) => m.phx_ref)).toEqual(['1', '2'])
    map = presenceDiff(map, { joins: {}, leaves: { a: { metas: [meta('1')] } } })
    expect(map.a.map((m) => m.phx_ref)).toEqual(['2'])
    map = presenceDiff(map, { leaves: { a: { metas: [meta('2')] } } })
    expect(map.a).toBeUndefined()
    expect(Object.keys(map)).toEqual(['b'])
  })

  it('durum değişikliği (yeniden track): yeni oturum gelir, eskisi gider', () => {
    let map = presenceState({ a: { metas: [meta('1', { name: 'Ayşe', match: null })] } })
    map = presenceDiff(map, { joins: { a: { metas: [meta('2', { name: 'Ayşe', match: 'm1' })] } }, leaves: { a: { metas: [meta('1')] } } })
    expect(lobbyPlayers(map, null)).toEqual([{ id: 'a', name: 'Ayşe', match: 'm1' }])
  })

  it('kendim listede yokum; ada göre sıralı', () => {
    const map = presenceState({
      me: { metas: [meta('1', { name: 'Ben' })] },
      z: { metas: [meta('2', { name: 'Zeynep' })] },
      c: { metas: [meta('3', { name: 'Çiçek' })] }
    })
    expect(lobbyPlayers(map, 'me').map((p) => p.name)).toEqual(['Çiçek', 'Zeynep'])
  })
})
