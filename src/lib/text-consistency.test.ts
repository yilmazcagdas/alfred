import { describe, expect, it } from 'vitest'
import { consistencyRole, findInconsistencies, inconsistencyCandidates } from './text-consistency'

const t = (...texts: string[]) => texts.map((characters, i) => ({ id: String(i), characters }))

describe('findInconsistencies', () => {
  it('çoğunluğun yazımını önerir', () => {
    const r = findInconsistencies(t('Sepete Ekle', 'Sepete ekle', 'Sepete ekle', 'Sepete ekle.'))
    expect(r.map((x) => [x.id, x.after, x.unsure])).toEqual([
      ['0', 'Sepete ekle', false],
      ['3', 'Sepete ekle', false]
    ])
  })

  it('eşitlikte tahmin', () => {
    const r = findInconsistencies(t('Siparişlerim', 'siparişlerim'))
    expect(r).toHaveLength(1)
    expect(r[0].unsure).toBe(true)
  })

  it('tamamı büyük harf, rakamlı, uzun ve yalnızca boşluk farkı olan metinlere bakmaz', () => {
    expect(findInconsistencies(t('ÜCRETSİZ KARGO', 'Ücretsiz kargo'))).toEqual([])
    expect(findInconsistencies(t('2 Ürün', '2 ürün'))).toEqual([])
    expect(findInconsistencies(t('Sepete  ekle', 'Sepete ekle'))).toEqual([])
    const long = 'Bu ürünü sepetine ekleyerek hemen satın alabilirsin'
    expect(findInconsistencies(t(long, long.toLowerCase()))).toEqual([])
  })

  it('sondaki iki nokta farkı ayrı metin: etiket ile başlık bilerek farklı', () => {
    expect(findInconsistencies(t('Toplam Tutar:', 'Toplam Tutar', 'Toplam Tutar'))).toEqual([])
    expect([...inconsistencyCandidates(t('Toplam Tutar:', 'Toplam Tutar'))]).toEqual([])
    // iki nokta ile bitenler kendi içinde yine karşılaştırılır
    const r = findInconsistencies(t('Toplam Tutar:', 'Toplam Tutar:', 'Toplam tutar:'))
    expect(r.map((x) => [x.id, x.after])).toEqual([['2', 'Toplam Tutar:']])
  })

  it('aday listesi yalnızca farklı yazımı olan grupları içerir', () => {
    expect([...inconsistencyCandidates(t('Giriş Yap', 'Giriş yap', 'Üye Ol', 'Üye Ol'))].sort()).toEqual(['0', '1'])
  })

  it('yalnızca aynı roldeki metinleri karşılaştırır: filtre seçeneği ile bölüm başlığı bilerek farklı', () => {
    const texts = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, characters: 'Fotoğraflı yorumlar', role: 'option' as const })),
      ...Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, characters: 'Fotoğraflı Yorumlar', role: 'title' as const }))
    ]
    expect(findInconsistencies(texts)).toEqual([])
    expect([...inconsistencyCandidates(texts)]).toEqual([])
    // aynı rolde yine yakalanır
    const titles = [
      { id: 'a', characters: 'Fotoğraflı Yorumlar', role: 'title' as const },
      { id: 'b', characters: 'Fotoğraflı Yorumlar', role: 'title' as const },
      { id: 'c', characters: 'Fotoğraflı yorumlar', role: 'title' as const }
    ]
    expect(findInconsistencies(titles).map((x) => x.id)).toEqual(['c'])
  })

  it('şirketin yazım düzenine aykırı yazım çoğunluk olsa da öneri olmaz (boş durum başlığı)', () => {
    const texts = [
      { id: 'a', characters: 'Henüz Seninle Liste Paylaşılmamış', role: 'title' as const, offStyle: true },
      { id: 'r', characters: 'Henüz Seninle Liste Paylaşılmamış', role: 'title' as const, offStyle: true },
      { id: 'd', characters: 'Henüz seninle liste paylaşılmamış', role: 'title' as const }
    ]
    const r = findInconsistencies(texts)
    expect(r.map((x) => x.id)).not.toContain('d')
    expect(r.every((x) => x.after === 'Henüz seninle liste paylaşılmamış' && !x.unsure)).toBe(true)
    // hepsi aykırıysa tutarlılık susar (yazım düzeni kuralı zaten söyler)
    expect(findInconsistencies(texts.filter((x) => x.offStyle))).toEqual([])
  })
})

describe('consistencyRole', () => {
  it('PDP yorumlar: filtre çubuğu seçenek, Section Title başlık', () => {
    expect(consistencyRole(['Label', 'Fotoğraflı yorumlar', '[carrier: options]', 'Review Filter Bar'])).toBe('option')
    expect(consistencyRole(['Static', 'Left', 'Section Title', 'Photo Reviews'])).toBe('title')
    expect(consistencyRole(['Text', 'Card', 'Frame'])).toBe('other')
  })
})
