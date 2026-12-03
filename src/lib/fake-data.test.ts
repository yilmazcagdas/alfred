import { describe, expect, it } from 'vitest'

import { config, setConfig } from '../config'
import { CARRIERS, detectField, fillPlaceholderDate, fillScreen, isPlaceholderDate, kindFromLabel, orderNumber, personFor, placeholderKind, rng, SEARCH_TERMS } from './fake-data'

const today = { y: 2026, m: 11, d: 8 }
const detect = (text: string, name = text, prev: string | null = null) => detectField(text, name, prev, today)

describe('detectField', () => {
  it('etiketli metinde yalnızca değer', () => {
    const t = 'Sipariş no: 213637952426'
    const f = detect(t)
    expect(f?.kind).toBe('order-no')
    expect(t.slice(f!.start, f!.end)).toBe('213637952426')
    expect(detect('Kargo takip no: 263418534588')?.kind).toBe('tracking-no')
  })
  it('tarihe dokunmaz (Tarih Sayar\'ın işi)', () => {
    expect(detect('Tarih: 2 Kasım 2026 22:05')).toBeNull()
    expect(detect('25.10.2026')).toBeNull()
    expect(detect('2 Kasım 2026', 'Order Number')).toBeNull()
  })
  it('etiket ve gerçek yazı doldurulmaz', () => {
    expect(detect('Sipariş no:')).toBeNull()
    expect(detect('Telefon numaran')).toBeNull()
    expect(detect('Siparişin tamamlandı')).toBeNull()
    expect(detect('Ad Soyad')).toBeNull()
  })
  it('biçimden tanır', () => {
    expect(detect('0533 736 43 15')?.kind).toBe('phone')
    expect(detect('0533 *** ** 15')?.kind).toBe('phone')
    expect(detect('ayse@gmail.com')?.kind).toBe('email')
    expect(detect('24511335160197')?.kind).toBe('tracking-no')
    expect(detect('Yurtiçi Kargo')?.kind).toBe('carrier')
    expect(detect('Sarıyer / İstanbul')?.kind).toBe('city-district')
    expect(detect('Atatürk Mah. Gül Cad. No: 4 Sarıyer / İstanbul')?.kind).toBe('address')
    expect(detect('Ayşe Yılmaz')?.kind).toBe('full-name')
    expect(detect('A*** Y***')?.kind).toBe('masked-name')
    expect(detect('1.415 TL')).toBeNull()
  })
  it('sipariş no biçimi şirket ayarından (örnek profil 7########)', () => {
    expect(detect('712345678')?.kind).toBe('order-no')
    expect(detect('812345678')).toBeNull()
  })
  it('önündeki etiketten ve katman adından', () => {
    expect(detect('ABC123', 'ABC123', 'Kupon kodu:')?.kind).toBe('coupon')
    expect(detect('Elif Kaya Deneme', 'Customer Name')?.kind).toBe('full-name')
  })
})

describe('placeholderKind', () => {
  it('yer tutucuyu başlıktan anlar', () => {
    expect(placeholderKind('Chip Text', 'Chip Text', 'Son Aramalarım')).toBe('search-term')
    expect(placeholderKind('Chip Text', 'Chip Text', 'Popüler Kategoriler')).toBe('category-name')
    expect(placeholderKind('Product Name', 'Name', 'Son Baktıklarım')).toBe('product-name')
    expect(placeholderKind('Lorem ipsum dolor sit amet', 'x', 'Ürün açıklaması')).toBe('product-name')
    expect(placeholderKind('Lorem ipsum dolor sit amet', 'x', 'Hakkımızda')).toBeNull()
  })
  it('gerçek yazıya ve bağlamsız yer tutucuya dokunmaz', () => {
    expect(placeholderKind('Sepete Ekle', 'Button Text', 'Son Baktıklarım')).toBeNull()
    expect(placeholderKind('Chip Text', 'Chip Text', null)).toBeNull()
  })
  it('aynı ekrandaki aramalar tekrar etmez', () => {
    const out = fillScreen(Array.from({ length: 12 }, () => ({ kind: 'search-term' as const, value: 'Chip Text' })), { seed: 1, today, stores: [] })
    expect(new Set(out).size).toBe(12)
    expect(out.every((t) => t !== null && SEARCH_TERMS.includes(t))).toBe(true)
  })
})

describe('fillScreen', () => {
  const opts = { seed: 3, today, stores: ['Mağaza A'] }
  it('sipariş no ayardaki kalıpta; kalıp yoksa 12 hane', () => {
    const r = rng('x')
    for (let i = 0; i < 20; i++) expect(orderNumber(r)).toMatch(/^7\d{8}$/)
    const base = config()
    setConfig({ ...base, fields: { orderNumber: '', couponWords: [] } })
    try {
      expect(orderNumber(r)).toMatch(/^[1-9]\d{11}$/)
    } finally {
      setConfig(base)
    }
  })
  it('kupon kelimesi ayardan', () => {
    const [coupon] = fillScreen([{ kind: 'coupon', value: 'KUPON' }], opts)
    expect(coupon).toMatch(/^(ORNEK|SEPET|HOSGELDIN)\d+$/)
  })
  it('takip no firmanın uzunluğunda', () => {
    const out = fillScreen([{ kind: 'carrier', value: 'Aras Kargo' }, { kind: 'tracking-no', value: '263418534588' }], opts)
    const carrier = CARRIERS.find((c) => c.name === out[0])!
    expect(out[1]).toHaveLength(carrier.length)
  })
  it('aynı tohum aynı değerler (masaüstü = mobil), kişi tutarlı', () => {
    const fields = [
      { kind: 'full-name' as const, value: 'Ali Veli' },
      { kind: 'email' as const, value: 'x@y.com' }
    ]
    const a = fillScreen(fields, opts)
    expect(fillScreen(fields, opts)).toEqual(a)
    const p = personFor(3)
    expect(a[0]).toBe(`${p.first} ${p.last}`)
    expect(fillScreen(fields, { ...opts, seed: 4 })).not.toEqual(a)
  })
  it('telefon biçimi ve maske korunur', () => {
    const [plain, masked] = fillScreen([{ kind: 'phone', value: '0533 736 43 15' }, { kind: 'phone', value: '0533 *** ** 15' }], opts)
    expect(plain).toMatch(/^05\d{2} \d{3} \d{2} \d{2}$/)
    expect(masked).toMatch(/^05\d{2} \*\*\* \*\* \d{2}$/)
  })
  it('mağaza alanı yalnızca ürün verisi varsa', () => {
    expect(fillScreen([{ kind: 'store', value: 'Mağaza' }], { ...opts, stores: [] })).toEqual([null])
  })
})

describe('yer tutucu tarih ve şirket bilgileri', () => {
  it('sıfırlı tarih: geçmişte, geçerlilikte ileri tarih', () => {
    expect(isPlaceholderDate('00.00.0000')).toBe(true)
    expect(isPlaceholderDate('25.10.2026')).toBe(false)
    const past = fillPlaceholderDate('00.00.0000', today, rng('a'))!
    const [d, m, y] = past.split('.').map(Number)
    expect(new Date(y, m - 1, d).getTime()).toBeLessThan(new Date(2026, 10, 8).getTime())
    const future = fillPlaceholderDate('Geçerlilik Tarihi: 00 Ay 0000 00:00', today, rng('b'))!
    expect(future).toMatch(/^Geçerlilik Tarihi: \d{1,2} (Kasım|Aralık) 2026 23:59$/)
  })
  it('etiketten vergi no, Mersis, unvan, merkez adresi', () => {
    expect(kindFromLabel('Vergi Kimlik Numarası')).toBe('tax-no')
    expect(kindFromLabel('Mersis No')).toBe('mersis-no')
    expect(kindFromLabel('Ticaret Ünvanı')).toBe('trade-name')
    expect(kindFromLabel('Merkez Adresi')).toBe('company-address')
    expect(kindFromLabel('Teslimat Adresi')).toBe('address')
    expect(kindFromLabel('İletişim')).toBeNull()
  })
  it('aynı ekranda Mersis vergi numarasını içerir', () => {
    const out = fillScreen(
      [
        { kind: 'trade-name', value: 'Lorem Ipsum Anonim Şirketi' },
        { kind: 'tax-no', value: '0000000000' },
        { kind: 'company-address', value: 'Lorem Ipsum' },
        { kind: 'mersis-no', value: '0000000000000000' }
      ],
      { seed: 7, today, stores: ['Teknoloji Dünyası'] }
    )
    expect(out[0]).toMatch(/^Teknoloji Dünyası .+Şirketi$/)
    expect(out[3]!.slice(1, 11)).toBe(out[1])
    expect(out[2]).toMatch(/ \/ /)
  })
})
