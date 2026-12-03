import { describe, expect, it } from 'vitest'

import { dragToRect, fitRect, visibleImageRect } from './ocr-crop'

describe('dragToRect', () => {
  it('kutu pikselini görsel pikseline çevirir', () => {
    // Kutu 200×100, görsel 2000×1000: 10 kat.
    expect(dragToRect({ x: 20, y: 10 }, { x: 120, y: 60 }, 200, 100, 2000, 1000)).toEqual({ x: 200, y: 100, width: 1000, height: 500 })
  })
  it('ters yöne sürüklemeyi düzeltir', () => {
    expect(dragToRect({ x: 120, y: 60 }, { x: 20, y: 10 }, 200, 100, 2000, 1000)).toEqual({ x: 200, y: 100, width: 1000, height: 500 })
  })
  it('kutu dışına taşanı kırpar', () => {
    expect(dragToRect({ x: -50, y: -20 }, { x: 400, y: 300 }, 200, 100, 2000, 1000)).toEqual({ x: 0, y: 0, width: 2000, height: 1000 })
  })
  it('kısa sürükleme tık sayılır', () => {
    expect(dragToRect({ x: 10, y: 10 }, { x: 14, y: 80 }, 200, 100, 2000, 1000)).toBeNull()
    expect(dragToRect({ x: 10, y: 10 }, { x: 10, y: 10 }, 200, 100, 2000, 1000)).toBeNull()
  })
  it('boş ölçüde null', () => {
    expect(dragToRect({ x: 0, y: 0 }, { x: 50, y: 50 }, 0, 100, 2000, 1000)).toBeNull()
  })
})

describe('fitRect', () => {
  it('yuvarlar ve sığdırır', () => {
    expect(fitRect({ x: -3.4, y: 2.6, width: 50, height: 2000 }, 100, 100)).toEqual({ x: 0, y: 3, width: 47, height: 97 })
  })
  it('görsel dışındaysa null', () => {
    expect(fitRect({ x: 200, y: 0, width: 10, height: 10 }, 100, 100)).toBeNull()
  })
})

describe('visibleImageRect', () => {
  it('FILL geniş görselde yanları keser', () => {
    // Görsel 2000×1000, katman 100×100: ortadaki 1000×1000.
    expect(visibleImageRect({ scaleMode: 'FILL' }, 100, 100, 2000, 1000)).toEqual({ x: 500, y: 0, width: 1000, height: 1000 })
  })
  it('FILL uzun görselde üstü ve altı keser', () => {
    // Görsel 375×3000, katman 375×812.
    expect(visibleImageRect({ scaleMode: 'FILL' }, 375, 812, 375, 3000)).toEqual({ x: 0, y: 1094, width: 375, height: 812 })
  })
  it('FILL aynı oranda kesit yok', () => {
    expect(visibleImageRect({ scaleMode: 'FILL' }, 200, 100, 2000, 1000)).toBeNull()
  })
  it('FIT ve TILE tamamı', () => {
    expect(visibleImageRect({ scaleMode: 'FIT' }, 100, 100, 2000, 1000)).toBeNull()
    expect(visibleImageRect({ scaleMode: 'TILE' }, 100, 100, 2000, 1000)).toBeNull()
  })
  it('CROP imageTransform kesitini verir', () => {
    const fill = { scaleMode: 'CROP' as const, imageTransform: [[0.5, 0, 0.25], [0, 0.2, 0.6]] }
    expect(visibleImageRect(fill, 300, 100, 2000, 1000)).toEqual({ x: 500, y: 600, width: 1000, height: 200 })
  })
  it('CROP birim transform tamamı', () => {
    const fill = { scaleMode: 'CROP' as const, imageTransform: [[1, 0, 0], [0, 1, 0]] }
    expect(visibleImageRect(fill, 300, 100, 2000, 1000)).toBeNull()
  })
  it('döndürülmüş ya da eğik dolguda tamamı', () => {
    expect(visibleImageRect({ scaleMode: 'FILL', rotation: 90 }, 100, 100, 2000, 1000)).toBeNull()
    expect(visibleImageRect({ scaleMode: 'CROP', imageTransform: [[0.5, 0.1, 0], [0, 0.5, 0]] }, 100, 100, 2000, 1000)).toBeNull()
  })
})
