import { describe, expect, it } from 'vitest'

import { bump, orderByUse, scoresFromHistory, type ToolScores } from './tool-order'

const DAY = 86_400_000
const NOW = Date.parse('2026-11-15T10:00:00Z')
const DEFAULTS = ['product-cards', 'dates', 'price', 'text', 'tokens'] as const

describe('orderByUse', () => {
  it('kayıt yoksa varsayılan sıra', () => {
    expect(orderByUse(DEFAULTS, {}, NOW)).toEqual([...DEFAULTS])
  })

  it('en çok kullanılan önce, kullanılmayanlar varsayılan sırada', () => {
    let s: ToolScores = {}
    for (let i = 0; i < 5; i++) s = bump(s, 'tokens', NOW)
    for (let i = 0; i < 2; i++) s = bump(s, 'price', NOW)
    expect(orderByUse(DEFAULTS, s, NOW)).toEqual(['tokens', 'price', 'product-cards', 'dates', 'text'])
  })

  it('eski kullanım zamanla geride kalır (yarı ömür 30 gün)', () => {
    let s: ToolScores = {}
    for (let i = 0; i < 6; i++) s = bump(s, 'dates', NOW - 120 * DAY) // 120 gün önce 6 kez ≈ 0,4
    for (let i = 0; i < 2; i++) s = bump(s, 'text', NOW - DAY)
    expect(orderByUse(DEFAULTS, s, NOW).slice(0, 2)).toEqual(['text', 'product-cards'])
  })

  it('birbirine çok yakın puanlar varsayılan sırada kalır (her açılışta yer değiştirmez)', () => {
    let s: ToolScores = {}
    s = bump(s, 'text', NOW)
    s = bump(s, 'price', NOW - DAY)
    expect(orderByUse(DEFAULTS, s, NOW).slice(0, 2)).toEqual(['price', 'text'])
  })
})

describe('scoresFromHistory', () => {
  it('Supabase satırlarını zaman sırasıyla toplar', () => {
    const rows = [
      { feature: 'dates', at: '2026-11-14T10:00:00Z' },
      { feature: 'dates', at: '2026-11-13T10:00:00Z' },
      { feature: 'text', at: '2026-11-14T10:00:00Z' },
      { feature: 'text', at: 'bozuk' }
    ]
    const s = scoresFromHistory(rows, NOW)
    expect(s.dates.score).toBeGreaterThan(1.9)
    expect(s.text.score).toBe(1)
    expect(orderByUse(DEFAULTS, s, NOW)[0]).toBe('dates')
  })
})
