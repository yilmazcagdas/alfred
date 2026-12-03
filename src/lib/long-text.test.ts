import { describe, expect, it } from 'vitest'

import {
  digitSteps,
  exceeds,
  extend,
  findNumber,
  isLengthenable,
  overlaps,
  shortest,
  withMaxNumber,
  withMinNumber
} from './long-text'

describe('findNumber', () => {
  it('fiyatın sayısını bulur, etiket ve TL yerinde kalır', () => {
    const text = 'Alt Limit:1.000TL'
    const slot = findNumber(text)!
    expect(slot.intDigits).toBe(4)
    expect(withMaxNumber(text, slot, 6)).toBe('Alt Limit:999.999TL')
    expect(withMinNumber(text, slot)).toBe('Alt Limit:1TL')
  })
  it('küsurat biçimini korur', () => {
    const text = '11.938,90 TL'
    const slot = findNumber(text)!
    expect(slot).toMatchObject({ intDigits: 5, decimals: 2 })
    expect(withMaxNumber(text, slot, 8)).toBe('99.999.999,99 TL')
    expect(withMinNumber(text, slot)).toBe('1,00 TL')
    expect(withMaxNumber('- 49,90 TL', findNumber('- 49,90 TL')!, 3)).toBe('- 999,99 TL')
  })
  it('cümle içindeki tutar', () => {
    const text = '175 TL kupon uygulandı!'
    expect(withMaxNumber(text, findNumber(text)!, 4)).toBe('9.999 TL kupon uygulandı!')
  })
  it('tarih, saat, yıl ve markadaki sayıya bakmaz', () => {
    expect(findNumber('12.11.2026')).toBeNull()
    expect(findNumber('Saat 13:39')).toBeNull()
    expect(findNumber('2026 Kampanyası')).toBeNull()
    expect(findNumber('k12 Teslim Noktası')).toBeNull()
  })
  it('yüzde tavanı %99', () => {
    const slot = findNumber('%20 indirim')!
    expect(slot.percent).toBe(true)
    expect(digitSteps(slot)).toEqual([2])
  })
  it('basamaklar şu ankinden tavana', () => {
    expect(digitSteps(findNumber('100 TL')!)).toEqual([3, 4, 5, 6, 7, 8])
  })
})

describe('extend', () => {
  it('çok kelimeli metni kendi kelimeleriyle tam uzatır', () => {
    const out = extend('Sepete Ekle', 4)
    expect(out.length).toBe(15)
    expect(out.startsWith('Sepete Ekle ')).toBe(true)
    expect(out.endsWith(' ')).toBe(false)
  })
  it('tek kelimeye ünlü uyumlu Türkçe ek ekler, büyük harfi korur', () => {
    expect(extend('Kampanya', 3)).toBe('Kampanyalar')
    expect(extend('Ekle', 2)).toBe('Eklele')
    expect(extend('İNDİRİM', 3)).toBe('İNDİRİMLER')
  })
  it('en kısa hâl ilk kelime', () => {
    expect(shortest('Katlanan Kupon')).toBe('Katlanan')
    expect(shortest('Kupon!')).toBe('Kupon')
  })
})

describe('isLengthenable', () => {
  it('fiyat ve tarih düz metin değil', () => {
    expect(isLengthenable('1.299 TL')).toBe(false)
    expect(isLengthenable('Sepete Ekle')).toBe(true)
  })
})

describe('kutu ölçüleri', () => {
  const card = { x: 0, y: 0, width: 100, height: 50 }
  it('taşma 1 px toleranslı', () => {
    expect(exceeds({ x: 10, y: 10, width: 90.5, height: 20 }, card)).toBe(false)
    expect(exceeds({ x: 10, y: 10, width: 95, height: 20 }, card)).toBe(true)
  })
  it('çakışma', () => {
    expect(overlaps({ x: 0, y: 0, width: 50, height: 20 }, { x: 49.5, y: 0, width: 50, height: 20 })).toBe(false)
    expect(overlaps({ x: 0, y: 0, width: 60, height: 20 }, { x: 50, y: 0, width: 50, height: 20 })).toBe(true)
  })
})
