import { describe, expect, it } from 'vitest'

import { deltaE2000, gapPaddingSwap, hex, panelSpacingFields, roleSwap, suggestColor, suggestNumber, type Token } from './tokens'

const f = (name: string, number: number, scopes = ['GAP']): Token => ({ key: name, name, type: 'FLOAT', scopes, number })
const c = (name: string, rgba: [number, number, number, number], scopes = ['ALL_SCOPES']): Token => ({
  key: name,
  name,
  type: 'COLOR',
  scopes,
  rgba
})

const TOKENS: Token[] = [
  f('gap/medium', 8),
  f('gap/small', 6),
  f('gap/x-large', 16),
  f('padding/medium', 8),
  f('padding/x-large', 16),
  f('radius/default', 6, ['CORNER_RADIUS']),
  f('stroke/size/thin', 1, ['STROKE_FLOAT']),
  c('foreground/default', [28, 28, 30, 255], ['TEXT_FILL', 'SHAPE_FILL']),
  c('icon/color/default', [28, 28, 30, 255], ['ALL_FILLS']),
  c('background/default', [255, 255, 255, 255], ['FRAME_FILL', 'SHAPE_FILL']),
  c('surface/raised', [255, 255, 255, 255], ['FRAME_FILL']),
  c('stroke/color/default', [229, 231, 235, 255], ['STROKE_COLOR']),
  c('feedback/error/strong', [220, 38, 38, 255]),
  c('foreground/feedback/error', [220, 38, 38, 255], ['TEXT_FILL']),
  c('icon/color/feedback/error', [220, 38, 38, 255], ['ALL_FILLS'])
]

describe('suggestNumber', () => {
  it('alanın kendi ailesinden önerir', () => {
    expect(suggestNumber('gap', 8, TOKENS)?.token.name).toBe('gap/medium')
    expect(suggestNumber('padding', 8, TOKENS)?.token.name).toBe('padding/medium')
    expect(suggestNumber('radius', 6, TOKENS)?.token.name).toBe('radius/default')
  })
  it('karşılığı yoksa öneri yok (padding alanına gap/small önerilmez)', () => {
    expect(suggestNumber('padding', 6, TOKENS)).toBeNull()
    expect(suggestNumber('radius', 10, TOKENS)).toBeNull()
  })
  it('kapsam uymayan token önerilmez', () => {
    expect(suggestNumber('stroke-weight', 1, [f('stroke/size/thin', 1, ['GAP'])])).toBeNull()
  })
})

describe('suggestColor', () => {
  it('metinde foreground ailesi tercih edilir', () => {
    const s = suggestColor('text-fill', [28, 28, 30], TOKENS)
    expect(s?.token.name).toBe('foreground/default')
    expect(s?.unsure).toBe(false)
  })
  it('aynı değerde birden çok zemin token\'ı: Tahmin', () => {
    const s = suggestColor('frame-fill', [255, 255, 255], TOKENS)
    expect(s?.token.name).toBe('background/default')
    expect(s?.unsure).toBe(true)
  })
  it('tercih edilen aile yoksa kapsama uyan aday Tahmin olarak gelir', () => {
    const s = suggestColor('shape-fill', [220, 38, 38], TOKENS)
    expect(s?.unsure).toBe(true)
  })
  it('birebir yoksa ailenin en yakını, Tahmin olarak', () => {
    const s = suggestColor('text-fill', [0, 0, 0], TOKENS)
    expect(s?.token.name).toBe('foreground/default')
    expect(s?.unsure).toBe(true)
    expect(s?.near).toBe(true)
    expect(suggestColor('icon-fill', [0, 0, 0], TOKENS)?.token.name).toBe('icon/color/default')
    expect(suggestColor('frame-fill', [250, 250, 250], TOKENS)?.token.name).toBe('background/default')
  })
  it('yakın renk yalnızca alanın ailesinden', () => {
    // Metinde #000000: icon/color/default aynı renkte ama ailesi değil; zeminde siyaha yakın zemin token'ı yok.
    expect(suggestColor('frame-fill', [0, 0, 0], TOKENS)).toBeNull()
  })
  it('uzak renkte öneri yok', () => {
    expect(suggestColor('text-fill', [37, 99, 235], TOKENS)).toBeNull()
  })
})

describe('rol ve gap–padding', () => {
  it('metin feedback zeminine bağlıysa foreground karşılığı', () => {
    expect(roleSwap('text-fill', 'feedback/error/strong', TOKENS)?.name).toBe('foreground/feedback/error')
    expect(roleSwap('icon-fill', 'feedback/error/subtle', TOKENS)?.name).toBe('icon/color/feedback/error')
    expect(roleSwap('text-fill', 'foreground/default', TOKENS)).toBeUndefined()
    expect(roleSwap('text-fill', 'feedback/info/strong', TOKENS)).toBeNull()
  })
  it('gap alanında padding token\'ı', () => {
    expect(gapPaddingSwap('gap', 'padding/medium', TOKENS)?.name).toBe('gap/medium')
    expect(gapPaddingSwap('padding', 'gap/x-large', TOKENS)?.name).toBe('padding/x-large')
    expect(gapPaddingSwap('padding', 'gap/small', TOKENS)).toBeNull()
    expect(gapPaddingSwap('gap', 'gap/medium', TOKENS)).toBeUndefined()
  })
  it('hex', () => {
    expect(hex([28, 28, 30])).toBe('#1C1C1E')
  })
})

describe('panelSpacingFields', () => {
  const base = { layoutMode: 'HORIZONTAL', layoutWrap: 'NO_WRAP', primaryAxisAlignItems: 'MIN', counterAxisAlignContent: 'AUTO', counterAxisSpacing: 0, childCount: 3 }
  it('Grid: yalnızca satır/sütun aralığı; auto layout\'tan kalma itemSpacing bakılmaz', () => {
    expect(panelSpacingFields({ ...base, layoutMode: 'GRID' }).gaps).toEqual(['gridRowGap', 'gridColumnGap'])
  })
  it('auto layout: itemSpacing; Wrap\'te satır aralığı da', () => {
    expect(panelSpacingFields(base).gaps).toEqual(['itemSpacing'])
    expect(panelSpacingFields({ ...base, layoutWrap: 'WRAP', counterAxisSpacing: 8 }).gaps).toEqual(['itemSpacing', 'counterAxisSpacing'])
  })
  it('panelde sayı yoksa bakılmaz: Space between, Auto satır aralığı, Wrap kapalı', () => {
    expect(panelSpacingFields({ ...base, primaryAxisAlignItems: 'SPACE_BETWEEN' }).gaps).toEqual([])
    expect(panelSpacingFields({ ...base, childCount: 1 }).gaps).toEqual(['itemSpacing'])
    expect(panelSpacingFields({ ...base, layoutWrap: 'WRAP', counterAxisSpacing: null }).gaps).toEqual(['itemSpacing'])
    expect(panelSpacingFields({ ...base, counterAxisSpacing: 20 }).gaps).toEqual(['itemSpacing'])
  })
  it('auto layout yok ya da bilinmeyen düzen: hiçbir aralık alanı taranmaz', () => {
    expect(panelSpacingFields({ ...base, layoutMode: 'NONE' })).toEqual({ gaps: [], paddings: [] })
    expect(panelSpacingFields({ ...base, layoutMode: 'MASONRY' })).toEqual({ gaps: [], paddings: [] })
  })
})

describe('deltaE2000', () => {
  it('Sharma referans çifti', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3)
    expect(deltaE2000([50, 0, 0], [50, -1, 2])).toBeCloseTo(2.3669, 3)
  })
})
