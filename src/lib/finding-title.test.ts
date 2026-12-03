import { describe, expect, it } from 'vitest'

import { findingTitle } from './finding-title'

describe('findingTitle', () => {
  it('metin yalnızca tarihse katman adı', () => {
    expect(findingTitle('31.10.2026', 0, 10, 'Date and Time')).toBe('Date and Time')
    expect(findingTitle(' 31 Ekim ', 1, 8, 'Tarih')).toBe('Tarih')
  })
  it('tarihin dışında metin varsa metnin kendisi', () => {
    const text = 'Kampanya 31 Ekim’de bitiyor'
    expect(findingTitle(text, 9, 16, 'Subtitle')).toBe(text)
  })
  it('satır sonlarını tek boşluğa indirir', () => {
    expect(findingTitle('Son gün\n31.10.2026', 8, 18, 'x')).toBe('Son gün 31.10.2026')
  })
  it('uzun metni kısaltır', () => {
    const long = `${'Bu kampanya kapsamındaki tüm ürünlerde geçerli indirim '.repeat(2)}31.10.2026`
    const title = findingTitle(long, long.length - 10, long.length, 'x')
    expect(title.length).toBeLessThanOrEqual(60)
    expect(title.endsWith('…')).toBe(true)
  })
})
