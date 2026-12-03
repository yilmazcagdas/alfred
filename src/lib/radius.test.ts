import { describe, expect, it } from 'vitest'

import { isCapsule, radiusVerdict, stepBelow, type RadiusInput } from './radius'

const scale = new Map([
  ['radius/none', 0],
  ['radius/x-small', 2],
  ['radius/small', 4],
  ['radius/default', 6],
  ['radius/medium', 8],
  ['radius/large', 16],
  ['radius/x-large', 20],
  ['radius/2x-large', 24],
  ['radius/pill', 999]
])

const input = (over: Partial<RadiusInput>): RadiusInput => ({
  value: 8,
  bound: 'radius/medium',
  w: 300,
  h: 200,
  allCorners: true,
  names: ['Card'],
  screen: { narrow: false, edgeToEdge: false },
  outer: null,
  scale,
  ...over
})

describe('radius rol kuralı (sistem 05 Radius)', () => {
  it('kurala uyan köşe bulgu değil', () => {
    expect(radiusVerdict(input({}))).toBeNull()
    expect(radiusVerdict(input({ value: 16, bound: 'radius/large', screen: { narrow: false, edgeToEdge: false } }))).toBeNull()
  })

  it('emekli token en yakın seviyeye', () => {
    expect(radiusVerdict(input({ value: 2, bound: 'radius/x-small' }))?.target).toBe('radius/small')
    expect(radiusVerdict(input({ value: 24, bound: 'radius/2x-large' }))?.target).toBe('radius/large')
  })

  it('kenardan kenara dört köşesi yuvarlak alan none; yalnızca üst köşesi yuvarlak bottom sheet başlığı değil', () => {
    expect(radiusVerdict(input({ screen: { narrow: true, edgeToEdge: true } }))?.target).toBe('radius/none')
    expect(radiusVerdict(input({ allCorners: false, screen: { narrow: true, edgeToEdge: true } }))).toBeNull()
  })

  it('kapsül biçim pill; 4 px\'lik çizgi kapsül değil', () => {
    expect(radiusVerdict(input({ value: 16, bound: 'radius/large', w: 120, h: 32 }))?.target).toBe('radius/pill')
    expect(isCapsule({ value: 4, w: 200, h: 4, allCorners: true })).toBe(false)
    expect(radiusVerdict(input({ value: 4, bound: 'radius/small', w: 200, h: 4 }))).toBeNull()
  })

  it('adında Pill geçen pill, Chip geçen 8', () => {
    expect(radiusVerdict(input({ value: 6, bound: 'radius/default', names: ['Filter Pill'], w: 90, h: 40 }))?.target).toBe('radius/pill')
    expect(radiusVerdict(input({ value: 6, bound: 'radius/default', names: ['Input Chip'], w: 90, h: 40 }))?.target).toBe('radius/medium')
  })

  it('mobilde en büyük köşe 8; pill hariç', () => {
    const v = radiusVerdict(input({ value: 16, bound: 'radius/large', screen: { narrow: true, edgeToEdge: false } }))
    expect(v).toMatchObject({ rule: 'mobile', target: 'radius/medium', unsure: false })
    expect(radiusVerdict(input({ value: 999, bound: 'radius/pill', w: 300, h: 40, screen: { narrow: true, edgeToEdge: false } }))).toBeNull()
  })

  it('içteki köşe dıştakinden bir kademe küçük olur (tahmin)', () => {
    const v = radiusVerdict(input({ value: 8, bound: 'radius/medium', outer: { value: 8, pill: false } }))
    expect(v).toMatchObject({ rule: 'nested', target: 'radius/default', unsure: true })
    expect(radiusVerdict(input({ value: 6, bound: 'radius/default', outer: { value: 8, pill: false } }))).toBeNull()
    expect(radiusVerdict(input({ value: 8, bound: 'radius/medium', outer: { value: 999, pill: true } }))).toBeNull()
  })

  it('bilinçli istisnalar ve canlıda olmayan token kuralı kapatır', () => {
    expect(radiusVerdict(input({ value: 4, bound: 'radius/small', names: ['Tooltip'], outer: { value: 4, pill: false } }))).toBeNull()
    const noMedium = new Map(Array.from(scale).filter(([n]) => n !== 'radius/medium'))
    expect(radiusVerdict(input({ value: 16, bound: 'radius/large', scale: noMedium, screen: { narrow: true, edgeToEdge: false } }))).toBeNull()
  })

  it('bir kademe aşağısı canlı değerlerden', () => {
    expect(stepBelow(16, scale)).toBe('radius/medium')
    expect(stepBelow(6, scale)).toBe('radius/small')
    expect(stepBelow(4, scale)).toBeNull()
  })
})
