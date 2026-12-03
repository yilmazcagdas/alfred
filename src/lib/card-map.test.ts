import { describe, expect, it } from 'vitest'

import type { CardMapping } from '../config/types'
import { cardWrites, formatValue, mappingFor, matchesCard, sameLayerName, truthy, variantOption } from './card-map'
import { normalizeRow } from './products'

const columns = { name: 'Ad', seller: 'Satıcı', price: 'Fiyat', oldPrice: 'Eski', image: 'Görsel', imageWide: '', category: '', rating: 'Puan', reviewCount: 'Yorum' }
const mapping: CardMapping = {
  component: 'Ürün Kartı',
  fields: {
    name: [{ layer: 'Ürün Adı' }],
    price: [{ layer: 'Fiyat', template: '{} TL' }],
    oldPrice: [{ layer: 'Eski Fiyat', template: '{} TL', hideWhenEmpty: true }],
    image: [{ layer: 'Görsel' }],
    rating: [{ property: 'Puan', map: { '4,5': '4.5' } }],
    Kargo: [{ property: 'Ücretsiz Kargo' }]
  }
}

describe('variantOption', () => {
  it('ondalık virgül noktalı seçenekle eşleşir (Figma varyantında virgül olamaz)', () => {
    expect(variantOption(['4.5', '4.6'], '4,6')).toBe('4.6')
    expect(variantOption(['4.5'], '4.5')).toBe('4.5')
  })
  it('büyük/küçük harf önemsiz, uymayan seçenek yok', () => {
    expect(variantOption(['Ücretsiz', 'Ücretli'], 'ücretsiz')).toBe('Ücretsiz')
    expect(variantOption(['4.5'], '4,7')).toBeUndefined()
  })
})

describe('kart tanıma', () => {
  it('ad ya da yolun son parçası; harf büyüklüğü önemsiz', () => {
    expect(matchesCard('Ürün Kartı', mapping)).toBe(true)
    expect(matchesCard('Molecules / ürün kartı', mapping)).toBe(true)
    expect(matchesCard('Ürün Kartı Büyük', mapping)).toBe(false)
    expect(mappingFor('Başka', [mapping])).toBeNull()
  })
  it('katman ve özellik adı: #kimlik eki ve önek atılır', () => {
    expect(sameLayerName('Fiyat#12:3', 'fiyat')).toBe(true)
    expect(sameLayerName('Atoms / Fiyat', 'Fiyat')).toBe(true)
    expect(sameLayerName('Fiyatlar', 'Fiyat')).toBe(false)
  })
})

describe('cardWrites', () => {
  it('biçim, kalıp, boşsa gizle, varyant çevirisi ve serbest sütun', () => {
    const p = normalizeRow({ Ad: 'Termos', Fiyat: '429,9', Eski: '', Görsel: 'https://cdn.ornek.com/t.jpg', Puan: '4,5', Kargo: 'Ücretsiz Kargo' }, columns, 0)!
    const w = Object.fromEntries(cardWrites(mapping, p).map((x) => [x.field, x]))
    expect(w.name.value).toBe('Termos')
    expect(w.price.value).toBe('429,90 TL')
    expect(w.oldPrice).toMatchObject({ value: '', hide: true, show: false })
    expect(w.image.value).toBe('https://cdn.ornek.com/t.jpg')
    expect(w.rating).toMatchObject({ property: 'Puan', value: '4.5' })
    expect(w.Kargo.value).toBe('Ücretsiz Kargo')
  })
  it('eski fiyat varsa görünür yapılır', () => {
    const p = normalizeRow({ Ad: 'x', Fiyat: '100', Eski: '150' }, columns, 0)!
    expect(cardWrites(mapping, p).find((x) => x.field === 'oldPrice')).toMatchObject({ value: '150 TL', hide: false, show: true })
  })
  it('formatValue ve truthy', () => {
    expect(formatValue(1240, 'number')).toBe('1.240')
    expect(formatValue(4, 'rating')).toBe('4')
    expect(formatValue(4.25, 'rating')).toBe('4,3')
    expect(formatValue(null, 'price')).toBe('')
    expect(truthy('Evet')).toBe(true)
    expect(truthy('Ücretsiz Kargo')).toBe(true)
    expect(truthy('hayır')).toBe(false)
    expect(truthy('')).toBe(false)
  })
})
