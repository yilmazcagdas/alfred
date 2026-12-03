import { describe, expect, it } from 'vitest'

import { findPriceIssues, formatAmount, isPlaceholder, parseNumber, pureAmount, seededOldPrice, type PriceText } from './prices'

let n = 0
/** Metin katmanı: kaplar en yakından ekrana kadar */
function t(text: string, x: number, y: number, ancestors: string[], opts: Partial<PriceText> = {}): PriceText {
  return { id: `t${n++}`, text, x, y, w: opts.w ?? text.length * 7, h: opts.h ?? 20, strike: false, ancestors, tlNeighbor: false, ...opts }
}
const apply = (texts: PriceText[]) => {
  const out = new Map(texts.map((x) => [x.id, x.text]))
  for (const issue of findPriceIssues(texts)) {
    for (const e of [...issue.edits].sort((a, b) => b.start - a.start)) {
      const s = out.get(e.id) as string
      out.set(e.id, s.slice(0, e.start) + e.text + s.slice(e.end))
    }
  }
  return out
}

describe('sayı okuma', () => {
  it('Türkçe ve hatalı yazımlar', () => {
    expect(parseNumber('1.099,80')).toEqual({ value: 1099.8, decimals: true })
    expect(parseNumber('378.21')).toEqual({ value: 378.21, decimals: true })
    expect(parseNumber('1.499')).toEqual({ value: 1499, decimals: false })
    expect(parseNumber('1,299.90')).toEqual({ value: 1299.9, decimals: true })
    expect(parseNumber('1099,8')).toEqual({ value: 1099.8, decimals: true })
    expect(parseNumber('12.34.5')).toBeNull()
    // Virgülden sonra 3 hane belirsiz (26,14 mü 26.142 mi): tahmin edilmez
    expect(parseNumber('26,142')).toBeNull()
  })
  it('Türkçe biçim', () => {
    expect(formatAmount(1611.8, true)).toBe('1.611,80')
    expect(formatAmount(512, false)).toBe('512')
    expect(pureAmount('378.21 TL')?.canonical).toBe('378,21 TL')
    expect(pureAmount('512TL')?.canonical).toBe('512 TL')
    expect(pureAmount('- 49,90 TL')?.negative).toBe(true)
    expect(pureAmount('150 TL kupon uygulandı!')).toBeNull()
  })
  it('yer tutucu', () => {
    expect(isPlaceholder(999999)).toBe(true)
    expect(isPlaceholder(9999)).toBe(true)
    expect(isPlaceholder(999.99)).toBe(true)
    expect(isPlaceholder(999)).toBe(false)
    expect(isPlaceholder(2199)).toBe(false)
  })
  it('eski fiyat her zaman büyük ve yuvarlak', () => {
    for (const v of [49, 149, 999, 2199, 12450]) {
      const old = seededOldPrice(v, `k${v}`, false)
      expect(old).toBeGreaterThan(v)
      expect(String(old).endsWith('9')).toBe(true)
    }
  })
})

describe('toplam', () => {
  it('kargo toplama yansımamış (Sipariş Özeti)', () => {
    const box = ['card', 'screen']
    const texts = [
      t('Sipariş Tutarı', 0, 40, ['r1', ...box]),
      t('(1 Adet)', 100, 40, ['r1', ...box]),
      t('1.099,80 TL', 250, 40, ['r1', ...box]),
      t('Kargo Tutarı', 0, 80, ['r2', ...box]),
      t('512 TL', 270, 80, ['r2', ...box]),
      t('Toplam Tutar', 0, 140, ['r3', ...box]),
      t('1.099,80 TL', 240, 140, ['r3', ...box], { h: 28 })
    ]
    const issues = findPriceIssues(texts)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ kind: 'total', after: '1.611,80 TL', note: '1.099,80 + 512' })
  })

  it('tutar ile TL ayrı katman, indirim işaretli (Order Summary Desktop)', () => {
    const row = (n: string) => ['right', n, 'rows', 'summary', 'screen']
    const texts = [
      t('Sipariş Tutarı', 0, 40, ['r1', 'rows', 'summary', 'screen']),
      t('4.449,12', 160, 40, row('r1'), { tlNeighbor: true }),
      t('TL', 230, 40, row('r1')),
      t('Kargo Tutarı', 0, 70, ['r2', 'rows', 'summary', 'screen']),
      t('0', 220, 70, row('r2'), { tlNeighbor: true }),
      t('TL', 230, 70, row('r2')),
      t('İndirim Tutarı', 0, 100, ['r3', 'rows', 'summary', 'screen']),
      t('- 444,91', 175, 100, row('r3'), { tlNeighbor: true }),
      t('TL', 230, 100, row('r3')),
      t('Toplam Tutar', 0, 160, ['total', 'summary', 'screen']),
      t('4.004,21', 160, 160, ['tr', 'total', 'summary', 'screen'], { tlNeighbor: true, h: 28 }),
      t('TL', 230, 160, ['tr', 'total', 'summary', 'screen'], { h: 28 })
    ]
    expect(findPriceIssues(texts)).toEqual([])
  })

  it('indirimler düşülür, ödenecek tutarın altında (mobil sepet)', () => {
    const sheet = ['rows', 'sheet', 'screen']
    const texts = [
      t('150 TL kupon uygulandı!', 100, 0, ['banner', 'sheet', 'screen']),
      t('Sipariş Tutarı (6 Adet)', 0, 40, sheet),
      t('11.693,67 TL', 300, 40, sheet),
      t('Kargo Tutarı', 0, 70, sheet),
      t('49,90 TL', 320, 70, sheet),
      t('Kargo İndirimi', 0, 100, sheet),
      t('- 49,90 TL', 310, 100, sheet),
      t('İndirim Tutarı', 0, 130, sheet),
      t('- 2.378,07 TL', 290, 130, sheet),
      t('Ödenecek Tutar (6Ürün)', 0, 180, ['bar', 'sheet', 'screen'], { h: 16 }),
      t('99.315,60 TL', 0, 200, ['bar', 'sheet', 'screen'], { h: 26 }),
      t('Ödemeye Geç', 250, 190, ['button', 'bar', 'sheet', 'screen'])
    ]
    const issues = findPriceIssues(texts)
    expect(issues.map((i) => i.after)).toEqual(['9.315,60 TL'])
  })

  it('kazanç satırları, kampanya etiketi ve iki "Toplam Kazancın" (Ödenecek Tutar Detayı)', () => {
    const s = ['sheet', 'screen']
    const acc = ['acc', ...s]
    const texts = [
      t('Sipariş Tutarı', 0, 40, s),
      t('2.712,72 TL', 300, 40, s),
      t('Kargo Tutarı', 0, 70, s),
      t('49,90 TL', 320, 70, s),
      t('Kargo İndirimi', 0, 100, s),
      t('-49,90 TL', 310, 100, s),
      t('Toplam Kazancın', 20, 140, ['head', ...acc]),
      t('711,41 TL', 300, 140, ['head', ...acc]),
      t('Ayakkabı İndirim Kuponu', 20, 180, acc),
      t('-50 TL', 320, 180, acc),
      t("1.000 TL'ye 200 TL Sepette İndirim", 20, 210, acc, { w: 240 }),
      t('-30,10 TL', 310, 210, acc),
      t('2 Al 1 Öde', 20, 240, acc),
      t('-530,55 TL', 300, 240, acc),
      t("200 TL'ye 100 TL Sepette İndirim", 20, 270, acc, { w: 230 }),
      t('-100,76 TL', 300, 270, acc),
      t('Ödenecek Tutar', 0, 330, ['bar', ...s], { h: 16 }),
      t('(3 Ürün)', 110, 330, ['bar', ...s], { h: 16 }),
      t('1.951,41 TL', 0, 350, ['bar', ...s], { h: 26 }),
      t('Toplam Kazancın', 5, 390, ['pill', 'bar', ...s], { h: 16 }),
      t('711,41 TL', 130, 390, ['pill', 'bar', ...s], { h: 16 })
    ]
    const out = apply(texts)
    expect(out.get(texts[11].id)).toBe('-200 TL')
    expect(out.get(texts[15].id)).toBe('-100 TL')
    expect(out.get(texts[7].id)).toBe('880,55 TL') // 50 + 200 + 530,55 + 100
    expect(out.get(texts[20].id)).toBe('880,55 TL')
    expect(out.get(texts[18].id)).toBe('1.832,17 TL') // 2.712,72 + 49,90 − 49,90 − 880,55
    const notes = findPriceIssues(texts).map((i) => i.note ?? '')
    expect(notes.some((x) => x.includes('200,00'))).toBe(false)
  })

  it('ödeme çubuğu derin bir bileşenin içindeyse de satırlar bulunur', () => {
    const s = ['content', 'sheet', 'screen']
    const bar = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'bar', ...s]
    const texts = [
      t('Sipariş Tutarı', 0, 40, ['row1', ...s]),
      t('2.712,72 TL', 300, 40, ['row1', ...s]),
      t('Kupon', 0, 70, ['row2', ...s]),
      t('-50 TL', 320, 70, ['row2', ...s]),
      t('Ödenecek Tutar', 0, 330, bar, { h: 16 }),
      t('1.951,41 TL', 0, 350, ['m1', 'm2', 'm3', ...bar.slice(1)], { h: 26 })
    ]
    expect(findPriceIssues(texts).map((i) => i.after)).toEqual(['2.662,72 TL'])
  })

  it('tutan hesapta bulgu yok', () => {
    const box = ['card', 'screen']
    const texts = [
      t('Sipariş Tutarı', 0, 40, box),
      t('100 TL', 250, 40, box),
      t('Kargo', 0, 70, box),
      t('Ücretsiz', 250, 70, box),
      t('Toplam', 0, 120, box),
      t('100 TL', 250, 120, box)
    ]
    expect(findPriceIssues(texts)).toEqual([])
  })
})

describe('kart fiyatları', () => {
  const card = (old: string, now: string, extra: PriceText[] = []) => [
    t(old, 0, 100, ['oldAtom', 'price', 'card', 'screen'], { strike: true }),
    t('TL', 40, 100, ['oldAtom', 'price', 'card', 'screen'], { strike: true }),
    t(now, 0, 130, ['newAtom', 'price', 'card', 'screen'], { tlNeighbor: true, h: 28 }),
    t('TL', 60, 130, ['newAtom', 'price', 'card', 'screen'], { h: 28 }),
    ...extra
  ]
  it('üstü çizili fiyat küçükse yükseltilir, indirimli fiyat korunur', () => {
    const texts = card('1.499', '2.199')
    const issues = findPriceIssues(texts)
    expect(issues).toHaveLength(1)
    expect(issues[0].kind).toBe('old-low')
    const out = apply(texts)
    expect(out.get(texts[2].id)).toBe('2.199')
    expect(parseNumber(out.get(texts[0].id) as string)?.value).toBeGreaterThan(2199)
  })
  it('yer tutucu fiyat gerçekçi bir çifte döner', () => {
    const texts = card('999.999', '999.999')
    expect(findPriceIssues(texts)[0].kind).toBe('placeholder')
    const out = apply(texts)
    const oldV = parseNumber(out.get(texts[0].id) as string)?.value as number
    const newV = parseNumber(out.get(texts[2].id) as string)?.value as number
    expect(newV).toBeLessThan(10000)
    expect(oldV).toBeGreaterThan(newV)
  })
  it('indirim oranı fiyatlara göre düzelir', () => {
    const texts = card('2.000', '1.500', [t('%10', 100, 130, ['badge', 'price', 'card', 'screen'])])
    const issues = findPriceIssues(texts)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ kind: 'percent' })
    expect(apply(texts).get(texts[4].id)).toBe('%25')
  })
  it('Sepette varyantında çizgisiz eski fiyat katman adından tanınır, bozuk yazım da düzelir', () => {
    const texts = [
      t('999,90', 0, 100, ['oldAtom', 'price', 'card', 'screen'], { role: 'old', tlNeighbor: true }),
      t('TL', 50, 100, ['oldAtom', 'price', 'card', 'screen']),
      t('SEPETTE', 0, 115, ['price', 'card', 'screen']),
      t('13412,50', 0, 130, ['newAtom', 'price', 'card', 'screen'], { role: 'new', tlNeighbor: true, h: 28 }),
      t('TL', 90, 130, ['newAtom', 'price', 'card', 'screen'], { h: 28 })
    ]
    const issues = findPriceIssues(texts)
    expect(issues).toHaveLength(1)
    expect(issues[0].kind).toBe('old-low')
    const out = apply(texts)
    expect(out.get(texts[3].id)).toBe('13.412,50')
    const oldV = parseNumber(out.get(texts[0].id) as string)?.value as number
    expect(oldV).toBeGreaterThan(13412.5)
    expect(out.get(texts[0].id)).toMatch(/,90$/)
  })

  it('doğru kart dokunulmaz', () => {
    expect(findPriceIssues(card('2.499', '2.199'))).toEqual([])
  })
})

describe('yazım', () => {
  it('nokta küsurat düzelir', () => {
    const texts = [t('378.21 TL', 0, 0, ['order', 'screen'])]
    expect(findPriceIssues(texts)[0]).toMatchObject({ kind: 'format', before: '378.21 TL', after: '378,21 TL' })
  })
})
