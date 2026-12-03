import { describe, expect, it } from 'vitest'

import { categoriesOf, formatPrice, normalizeRow, parseAmount, productPool, shuffled } from './products'

const columns = { name: 'Ad', seller: 'Satıcı', price: 'Fiyat', oldPrice: 'Eski', image: 'Görsel', imageWide: '', category: 'Kategori', rating: 'Puan', reviewCount: 'Yorum' }

describe('parseAmount', () => {
  it('Türkçe ve İngilizce biçimler', () => {
    expect(parseAmount('1.299,90')).toBe(1299.9)
    expect(parseAmount('1299.90')).toBe(1299.9)
    expect(parseAmount('1,299.90')).toBe(1299.9)
    expect(parseAmount('₺1.249')).toBe(1249)
    expect(parseAmount('1.240')).toBe(1240)
    expect(parseAmount('4,5')).toBe(4.5)
    expect(parseAmount('0,500')).toBe(0.5)
    expect(parseAmount(42)).toBe(42)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('yok')).toBeNull()
  })
})

describe('normalizeRow', () => {
  it('sütun eşlemesiyle alanlar, diğer sütunlar raw içinde', () => {
    const p = normalizeRow({ Ad: 'Termos', Satıcı: 'Kamp', Fiyat: '429,90', Eski: '549,90', Kategori: 'Spor', Puan: '4,6', Yorum: '1.240', Kargo: 'Ücretsiz' }, columns, 0)!
    expect(p).toMatchObject({ name: 'Termos', seller: 'Kamp', price: 429.9, oldPrice: 549.9, category: 'Spor', rating: 4.6, reviewCount: 1240 })
    expect(p.raw.Kargo).toBe('Ücretsiz')
  })
  it('eski fiyat yeni fiyattan büyük değilse indirim yok', () => {
    expect(normalizeRow({ Ad: 'x', Fiyat: '100', Eski: '90' }, columns, 0)!.oldPrice).toBeNull()
  })
  it('adı olmayan satır atlanır; Airtable ek alanından görsel adresi', () => {
    expect(normalizeRow({ Fiyat: '10' }, columns, 0)).toBeNull()
    const p = normalizeRow({ Ad: 'x', Görsel: [{ url: 'https://cdn.ornek.com/a.jpg' }] }, columns, 0)!
    expect(p.image).toBe('https://cdn.ornek.com/a.jpg')
  })
})

describe('sıra ve biçim', () => {
  it('formatPrice', () => {
    expect(formatPrice(1611.8)).toBe('1.611,80')
    expect(formatPrice(512)).toBe('512')
  })
  it('aynı tohum aynı karışık sıra; kategori süzgeci, uyan yoksa hepsi', () => {
    expect(shuffled([1, 2, 3, 4, 5], 7)).toEqual(shuffled([1, 2, 3, 4, 5], 7))
    const list = ['A', 'B', 'A'].map((category, i) => normalizeRow({ Ad: `p${i}`, Kategori: category }, columns, i)!)
    expect(productPool(list, 'B', 1).map((p) => p.name)).toEqual(['p1'])
    expect(productPool(list, 'Yok', 1)).toHaveLength(3)
    expect(categoriesOf(list)).toEqual(['A', 'B'])
  })
})
