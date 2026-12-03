import { describe, expect, it } from 'vitest'

import { featureTitle, isAdmin, summarize, USE_EVENTS, usageSentence, type UsageRow } from './usage'

const row = (feature: string, user_id: string | null, user_name: string | null, at = '2026-11-09T10:00:00Z'): UsageRow => ({
  feature,
  user_id,
  user_name,
  at
})

describe('isAdmin', () => {
  it('yalnızca iki kişi, harf farkı önemsiz', () => {
    expect(isAdmin('Çağla Yıldız')).toBe(true)
    expect(isAdmin('cagla yildiz')).toBe(true)
    expect(isAdmin('Hüsnü  Özkan')).toBe(true)
    expect(isAdmin('Ayla Çınar')).toBe(false)
    expect(isAdmin(null)).toBe(false)
  })
})

describe('USE_EVENTS', () => {
  it('her araç features.ts\'te ya da ek ekranlarda; başlığı var', () => {
    for (const [, feature] of USE_EVENTS) expect(featureTitle(feature)).not.toBe(feature)
  })
  it('başlık features.ts\'ten', () => {
    expect(featureTitle('dates')).toBe('Tarih Sayar')
    expect(featureTitle('comments')).toBe('Açık Yorumlar')
  })
})

describe('summarize', () => {
  it('araç toplamı ve kişi sayısı, çok kullanılan önce', () => {
    const out = summarize([
      row('dates', '1', 'Ayşe'),
      row('dates', '1', 'Ayşe'),
      row('dates', '2', 'Mehmet'),
      row('text', '2', 'Mehmet')
    ])
    expect(out).toEqual([
      { feature: 'dates', title: 'Tarih Sayar', total: 3, people: [{ name: 'Ayşe', count: 2 }, { name: 'Mehmet', count: 1 }] },
      { feature: 'text', title: 'obfedes', total: 1, people: [{ name: 'Mehmet', count: 1 }] }
    ])
  })
  it('kimlik aynıysa ad değişse de tek kişi; en son ad görünür', () => {
    const out = summarize([row('dates', '1', 'Eski Ad', '2026-11-01T00:00:00Z'), row('dates', '1', 'Yeni Ad', '2026-11-09T00:00:00Z')])
    expect(out[0].people).toEqual([{ name: 'Yeni Ad', count: 2 }])
  })
  it('boş liste', () => {
    expect(summarize([])).toEqual([])
  })
})

describe('usageSentence', () => {
  it('araç başına doğru ek', () => {
    expect(usageSentence('tokens', 5)).toEqual({ object: 'Sihirli Sayı Bulucu’yu', rest: '5 kez kullandı' })
    expect(usageSentence('product-cards', 2).object).toBe('Veri Giriş Uzmanı’nı')
    expect(usageSentence('cleanup', 1).object).toBe('OKB Birey’i')
  })
  it('ekipteki her araç ve USE_EVENTS aracı için elle yazılmış ek var', () => {
    for (const [, id] of USE_EVENTS) expect(usageSentence(id, 1).object).not.toMatch(/aracını$/)
    expect(usageSentence('charcount', 1).object).toBe('Karakter Sayacı’nı')
  })
})
