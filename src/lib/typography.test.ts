import { describe, expect, it } from 'vitest'

import { describeSpec, matchTextStyle, type StyleSpec, type TypeSpec } from './typography'

const spec = (over: Partial<TypeSpec> = {}): TypeSpec => ({
  family: 'Open Sans',
  style: 'Bold',
  size: 15,
  lineHeight: { unit: 'PIXELS', value: 20 },
  letterSpacing: { unit: 'PIXELS', value: -0.05000000074505806 },
  textCase: 'ORIGINAL',
  textDecoration: 'NONE',
  ...over
})
const style = (name: string, over: Partial<TypeSpec> = {}): StyleSpec => ({ key: name, name, ...spec(over) })

const STYLES = [
  style('body/large/bold'),
  style('body/large/normal', { style: 'Regular' }),
  style('body/default/normal', { style: 'Regular', size: 14, lineHeight: { unit: 'PIXELS', value: 18 } }),
  style('body/default/normal-strikethrough', {
    style: 'Regular',
    size: 14,
    lineHeight: { unit: 'PIXELS', value: 18 },
    textDecoration: 'STRIKETHROUGH'
  }),
  style('body/default/normal-leading-relaxed', { style: 'Regular', size: 14, lineHeight: { unit: 'PIXELS', value: 20 } }),
  style('body/2x-small/normal', { style: 'Regular', size: 10, lineHeight: { unit: 'PIXELS', value: 12 }, letterSpacing: { unit: 'PERCENT', value: 0 } })
]

describe('matchTextStyle', () => {
  it('birebir aynı değerler kesin', () => {
    expect(matchTextStyle(spec(), STYLES)).toEqual({ style: STYLES[0], certain: true })
  })

  it('alt/üstü çizgi ayırt edilir', () => {
    const m = matchTextStyle(spec({ style: 'Regular', size: 14, lineHeight: { unit: 'PIXELS', value: 18 }, textDecoration: 'STRIKETHROUGH' }), STYLES)
    expect(m?.style.name).toBe('body/default/normal-strikethrough')
    expect(m?.certain).toBe(true)
  })

  it('sıfır harf aralığında birim önemsiz, kalınlık yazımı önemsiz', () => {
    const m = matchTextStyle(
      spec({ style: 'Regular', size: 10, lineHeight: { unit: 'PIXELS', value: 12 }, letterSpacing: { unit: 'PIXELS', value: 0 } }),
      STYLES
    )
    expect(m?.certain).toBe(true)
    expect(matchTextStyle(spec({ style: 'Semi Bold' }), [style('x', { style: 'SemiBold' })])?.certain).toBe(true)
  })

  it('yalnızca font + punto uyuyorsa satır yüksekliği en yakın tahmin', () => {
    const m = matchTextStyle(spec({ style: 'Regular', size: 14, lineHeight: { unit: 'PIXELS', value: 21 } }), STYLES)
    expect(m).toEqual({ style: STYLES[4], certain: false })
  })

  it('punto uymuyorsa stil yok', () => {
    expect(matchTextStyle(spec({ size: 17 }), STYLES)).toBeNull()
    expect(matchTextStyle(spec({ family: 'Inter' }), STYLES)).toBeNull()
  })

  it('kısa tarif', () => {
    expect(describeSpec(spec())).toBe('Open Sans Bold · 15/20')
    expect(describeSpec(spec({ lineHeight: { unit: 'AUTO' } }))).toBe('Open Sans Bold · 15/Auto')
  })
})
