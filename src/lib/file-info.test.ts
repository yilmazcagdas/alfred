import { describe, expect, it } from 'vitest'

import { formatDay, groupVersions, relativeTime, shortTime, type FileVersion } from './file-info'

const now = new Date(2026, 10, 8, 15, 0)
const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString()

describe('relativeTime', () => {
  it('yakın zamanı göreli yazar', () => {
    expect(relativeTime(at(8, 14, 59), now)).toBe('1 dk önce')
    expect(relativeTime(at(8, 15), now)).toBe('az önce')
    expect(relativeTime(at(8, 12), now)).toBe('3 saat önce')
    expect(relativeTime(at(7, 9, 5), now)).toBe('dün 09:05')
    expect(relativeTime(at(4, 9), now)).toBe('4 gün önce')
  })
  it('bir haftadan eskiyi tarihle yazar', () => {
    expect(relativeTime(new Date(2025, 2, 12, 10).toISOString(), now)).toBe('12 Mart 2025')
    expect(formatDay('bozuk')).toBe('')
  })
  it('kısa saat', () => {
    expect(shortTime(at(8, 9, 7), now)).toBe('09:07')
    expect(shortTime(at(7, 9), now)).toBe('dün')
    expect(shortTime(at(1, 9), now)).toBe('1 Kasım')
    expect(shortTime(new Date(2025, 2, 12).toISOString(), now)).toBe('12 Mart 2025')
  })
})

describe('groupVersions', () => {
  const v = (id: string, d: number, h: number, user: string, label: string | null = null): FileVersion => ({
    id,
    at: at(d, h),
    label,
    description: null,
    user
  })
  it('aynı kişinin aynı gündeki otomatik kayıtları birleşir, adlandırılmış sürüm ayrı kalır', () => {
    const groups = groupVersions([
      v('6', 8, 14, 'Ayşe'),
      v('5', 8, 13, 'Ayşe'),
      v('4', 8, 12, 'Mehmet'),
      v('3', 8, 11, 'Mehmet', 'PO onayı'),
      v('2', 8, 10, 'Mehmet'),
      v('1', 7, 10, 'Mehmet')
    ])
    expect(groups.map((g) => [g.key, g.count, g.label])).toEqual([
      ['6', 2, null],
      ['4', 1, null],
      ['3', 1, 'PO onayı'],
      ['2', 1, null],
      ['1', 1, null]
    ])
  })
})
