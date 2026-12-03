import { describe, expect, it } from 'vitest'

import { createDictionary, findTextIssues } from './text-rules'
import { apostropheIssues, informal, styleIssues, caseIssues } from './text-style'
import { EN_WORDS, SUFFIXES, TR_WORDS } from './tr-words'

const dict = createDictionary(TR_WORDS, EN_WORDS, SUFFIXES)
const afters = (text: string, role = {}) => [...styleIssues(text, role), ...caseIssues(text, role)].map((i) => i.after)

describe('terimler', () => {
  it('doğru yazımlara ve kalıplara dokunmaz', () => {
    expect(afters('Ana Sayfa')).toEqual([])
    expect(afters('E-posta Adresi')).toEqual([])
    expect(afters('ayse@gmail.com')).toEqual([])
    expect(afters('Ad Soyad')).toEqual([])
  })
})

describe('hitap: sen, siz değil', () => {
  it('siz eklerini sen hâline çeker', () => {
    expect(informal('deneyebilirsiniz')?.fixed).toBe('deneyebilirsin')
    expect(informal('tamamlayın')?.fixed).toBe('tamamla')
    expect(informal('Sepetinize')?.fixed).toBe('Sepetine')
    expect(informal('Alışverişinizi')?.fixed).toBe('Alışverişini')
    expect(informal('bekleyiniz')?.fixed).toBe('bekle')
    expect(informal('isterseniz')?.fixed).toBe('istersen')
    expect(afters('Bizi Takip Edin')).toEqual(['Et'])
  })
  it('siz ekine benzeyen kelimeler', () => {
    for (const w of ['henüz', 'deniz', 'denizde', 'oyun', 'sayın', 'koyun', 'eminiz', 'üzgünüz', 'yalnız', 'organize', 'sabahleyin'])
      expect(informal(w)).toBeNull()
  })
  it('satıcı/kullanıcı mesajında bakılmaz', () => {
    expect(afters('Ne zaman kargolayabilirsiniz?', { quote: true })).toEqual([])
  })
})

describe('büyük harf düzeni', () => {
  it('buton Her Kelime Büyük', () => {
    expect(afters('Faturayı gör', { button: true })).toEqual(['Faturayı Gör'])
    expect(afters('Siparişlerim & İadelerim’e dön', { button: true })).toEqual(['Siparişlerim & İadelerim’e Dön'])
    expect(afters('E-posta ile Giriş Yap', { button: true })).toEqual([])
    expect(afters('Kupon çeşitleri nelerdir?', { button: true })).toEqual([])
    expect(afters('k12 Teslim Noktası’ndan Al', { button: true })).toEqual([])
    expect(afters('Faturayı gör')).toEqual([])
  })
  it('butondaki yazım hatası önce düzelir', () => {
    expect(findTextIssues('Sepete kle', dict, undefined, { button: true }).map((i) => i.kind)).toEqual(['misspelled'])
    expect(findTextIssues('Sepete ekle', dict, undefined, { button: true }).map((i) => i.after)).toEqual(['Sepete Ekle'])
  })
  it('mesaj başlığı cümle düzeninde', () => {
    expect(afters('Henüz Seninle Liste Paylaşılmamış', { messageTitle: true })).toEqual(['Henüz seninle liste paylaşılmamış'])
    expect(afters('Hiçbir Ürünü İncelemedin mi?', { messageTitle: true })).toEqual(['Hiçbir ürünü incelemedin mi?'])
    expect(afters('Henüz adresin yok', { messageTitle: true })).toEqual([])
  })
  it('Her Kelime Büyük başlıkta bağlaç küçük', () => {
    expect(afters('Kalpli Seri İle Sofraları Renklendir')).toEqual(['ile'])
    expect(afters('İle Başlayan Cümle')).toEqual([])
    expect(afters('Kampanyalar Ve indirimler')).toEqual([])
  })
})

describe('kesme işareti', () => {
  it('aynı metinde azınlık çoğunluğa çekilir', () => {
    const result = apostropheIssues([{ id: 'a', characters: "k12'de 5.000’i aşkın satıcı, k12'de sen de" }])
    expect(result.get('a')?.map((x) => x.after)).toEqual(["5.000'i"])
  })
  it('metinler arası karşılaştırma yok', () => {
    expect(
      apostropheIssues([
        { id: 'a', characters: "k12 Destek'a Sor" },
        { id: 'b', characters: 'k12’e Kayıtlı Kart' },
        { id: 'c', characters: 'TL’ye' }
      ]).size
    ).toBe(0)
  })
  it('tek tip kullanılmışsa bulgu yok', () => {
    expect(apostropheIssues([{ id: 'a', characters: 'k12’de' }, { id: 'b', characters: 'TL’ye' }]).size).toBe(0)
  })
})
