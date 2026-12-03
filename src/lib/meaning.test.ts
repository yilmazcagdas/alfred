import { describe, expect, it } from 'vitest'
import { matchFindings, meaningPrompt, roleFromNames, worthAsking, type MeaningScreen } from './meaning'

const screen: MeaningScreen = {
  id: '1:1',
  name: '201-A · Siparişin hazırlanıyor',
  texts: [
    { nodeId: 'a', characters: 'Alışveriş Detayı', role: 'başlık' },
    { nodeId: 'b', characters: '8 Kasım Pazar', role: 'veri' },
    { nodeId: 'c', characters: 'Yardıma mı ihtiyacınız var?', role: 'başlık' },
    { nodeId: 'd', characters: 'k12 Destek’a Bağlan', role: 'düğme' },
    { nodeId: 'e', characters: 'Ana Sayfa', role: 'alt menü' }
  ]
}

describe('roleFromNames', () => {
  it('katman adından rol', () => {
    expect(roleFromNames('Button', ['CTA'], false)).toBe('düğme')
    expect(roleFromNames('Text', ['Pri Button', 'Button Group Set'], false)).toBe('düğme')
    expect(roleFromNames('Title with Radioboxes', ['Text', 'Individual Radio'], false)).toBe('başlık')
    expect(roleFromNames('Empty State & No Result Title', ['Text and Description'], false)).toBe('boş durum başlığı')
    expect(roleFromNames('Item Name', ['Atoms / Tabbar Item', 'Tabbar'], false)).toBe('alt menü')
    expect(roleFromNames('Product Name', [], false)).toBe('veri')
    expect(roleFromNames('Anything', [], true)).toBe('veri')
    expect(roleFromNames('Input Text', ['Text Area'], false)).toBe('alan etiketi')
    expect(roleFromNames('Description', ['Empty State'], false)).toBe('metin')
  })
})

describe('meaningPrompt', () => {
  it('ekran adı, numara ve rolle; satır sonu tek boşluk', () => {
    const p = meaningPrompt({ ...screen, texts: [{ nodeId: 'x', characters: 'İki\nsatır', role: 'metin' }] })
    expect(p).toContain('Ekran adı: 201-A · Siparişin hazırlanıyor')
    expect(p).toContain('0 | metin | "İki satır"')
  })
})

describe('worthAsking', () => {
  it('yalnızca veri ve alt menüden oluşan ekran sorulmaz', () => {
    expect(worthAsking(screen)).toBe(true)
    expect(worthAsking({ ...screen, texts: [screen.texts[1], screen.texts[4]] })).toBe(false)
  })
})

describe('matchFindings', () => {
  it('alıntı id’den önce gelir (testte hitap bulgusu yanlış id’ye bağlanmıştı)', () => {
    const r = matchFindings(screen, {
      bulgular: [{ id: 3, metin: 'Yardıma mı ihtiyacınız var?', tur: 'hitap', sorun: 'Siz dili karışmış.', oneri: 'Yardıma mı ihtiyacın var?' }]
    })
    expect(r).toHaveLength(1)
    expect(r[0].nodeId).toBe('c')
    expect(r[0].suggestion).toBe('Yardıma mı ihtiyacın var?')
  })

  it('alıntı tutmaz ve id’deki metin başka bir şeyse atılır', () => {
    const r = matchFindings(screen, { bulgular: [{ id: 3, metin: 'Hiç olmayan metin', tur: 'hitap', sorun: 'x', oneri: '' }] })
    expect(r).toHaveLength(0)
  })

  it('veri yalnızca çelişkide, alt menü hiç', () => {
    const r = matchFindings(screen, {
      bulgular: [
        { id: 1, metin: '8 Kasım Pazar', tur: 'celiski', sorun: 'Sipariş tarihinden önce.', oneri: '' },
        { id: 1, metin: '8 Kasım Pazar', tur: 'uzun', sorun: 'Uzun.', oneri: '8 Kas' },
        { id: 4, metin: 'Ana Sayfa', tur: 'tutarlilik', sorun: 'x', oneri: 'Anasayfa' }
      ]
    })
    expect(r.map((f) => `${f.nodeId}:${f.kind}`)).toEqual(['b:celiski'])
    expect(r[0].suggestion).toBeNull()
  })

  it('öneri metnin aynısıysa Düzelt yok; aynı katman + tür bir kez; bozuk cevap boş', () => {
    const r = matchFindings(screen, {
      bulgular: [
        { id: 0, metin: 'Alışveriş Detayı', tur: 'tutarlilik', sorun: 'Ekranın geri kalanı Sipariş diyor.', oneri: 'alışveriş detayı' },
        { id: 0, metin: 'Alışveriş Detayı', tur: 'tutarlilik', sorun: 'Tekrar.', oneri: 'Sipariş Detayı' },
        { id: 0, metin: 'Alışveriş Detayı', tur: 'bilinmeyen', sorun: 'x', oneri: '' }
      ]
    })
    expect(r).toHaveLength(1)
    expect(r[0].suggestion).toBeNull()
    expect(matchFindings(screen, null)).toEqual([])
    expect(matchFindings(screen, { bulgular: 'x' })).toEqual([])
  })
})
