import { describe, expect, it } from 'vitest'

import {
  combinedScale,
  displayScale,
  formatBytes,
  imageKind,
  dropTargetSize,
  outputFileName,
  layerName,
  MAX_SIDE,
  psnr,
  savingPercent,
  targetSize,
  worthIt
} from './image-diet'
import { encodePng } from './png-encode'

describe('imageKind', () => {
  it('reads PNG, JPEG, GIF magic bytes', () => {
    expect(imageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png')
    expect(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg')
    expect(imageKind(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe('gif')
    expect(imageKind(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBe('other')
    expect(imageKind(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))).toBe('webp')
  })
})

describe('displayScale', () => {
  it('FILL covers the layer (Homepage: 2658×1836 in 1329×918)', () => {
    expect(displayScale({ width: 1329, height: 918 }, { width: 2658, height: 1836 }, 'FILL')).toBeCloseTo(0.5)
  })
  it('FILL with a different aspect uses the larger side', () => {
    // 1000×500 image in a 100×100 square: drawn 200×100
    expect(displayScale({ width: 100, height: 100 }, { width: 1000, height: 500 }, 'FILL')).toBeCloseTo(0.2)
  })
  it('FIT fits inside', () => {
    expect(displayScale({ width: 100, height: 100 }, { width: 1000, height: 500 }, 'FIT')).toBeCloseTo(0.1)
  })
  it('CROP uses imageTransform (Homepage: 750×1694 in 375×812, 95.9% of height shown)', () => {
    const s = displayScale({ width: 375, height: 812 }, { width: 750, height: 1694 }, 'CROP', [
      [1, 0, 0],
      [0, 0.9586776494979858, 0]
    ])
    expect(s).toBeCloseTo(0.5, 2)
  })
  it('CROP zoomed in: half the image shown means it is drawn twice as large', () => {
    expect(
      displayScale({ width: 100, height: 100 }, { width: 400, height: 400 }, 'CROP', [
        [0.5, 0, 0.25],
        [0, 0.5, 0.25]
      ])
    ).toBeCloseTo(0.5)
  })
  it('TILE is not resized', () => {
    expect(displayScale({ width: 100, height: 100 }, { width: 400, height: 400 }, 'TILE')).toBeNull()
  })
})

describe('targetSize', () => {
  it('2× of display, 700×700 shown at 48 → 96', () => {
    expect(targetSize({ width: 700, height: 700 }, 48 / 700)).toEqual({ width: 96, height: 96 })
  })
  it('never upscales', () => {
    expect(targetSize({ width: 216, height: 216 }, 226 / 216)).toEqual({ width: 216, height: 216 })
    expect(targetSize({ width: 750, height: 700 }, 0.5)).toEqual({ width: 750, height: 700 })
  })
  it('caps at MAX_SIDE', () => {
    expect(targetSize({ width: 8000, height: 4000 }, null)).toEqual({ width: MAX_SIDE, height: 2048 })
  })
})

describe('combinedScale', () => {
  it('largest use wins', () => {
    expect(combinedScale([0.1, 0.25, 0.2])).toBe(0.25)
  })
  it('a tiled use blocks resizing', () => {
    expect(combinedScale([0.1, null])).toBeNull()
  })
})

describe('savings', () => {
  it('needs at least 10%', () => {
    expect(worthIt(1000, 950)).toBe(false)
    expect(worthIt(1000, 900)).toBe(true)
    expect(worthIt(1000, 0)).toBe(false)
  })
  it('percent', () => {
    expect(savingPercent(18_400, 2_300)).toBe(88)
  })
  it('formats bytes in Turkish', () => {
    expect(formatBytes(2.1 * 1024 * 1024)).toBe('2,1 MB')
    expect(formatBytes(18.4 * 1024 * 1024)).toBe('18 MB')
    expect(formatBytes(140 * 1024)).toBe('140 KB')
    expect(formatBytes(512)).toBe('512 B')
  })
})

/** Düz renk blokları (arayüz görseli gibi) ve yatay degrade (fotoğraf gibi). */
function blocks(w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const c = x < w / 2 ? [237, 28, 36] : [255, 255, 255]
      out.set([...c, y < 4 ? 0 : 255], i)
    }
  return out
}
function noise(w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  let seed = 7
  for (let i = 0; i < out.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      out[i + c] = (seed >> 16) & 255
    }
    out[i + 3] = 255
  }
  return out
}

describe('psnr', () => {
  it('identical is Infinity, ignores fully transparent pixels', () => {
    const a = new Uint8Array([10, 20, 30, 255, 1, 2, 3, 0])
    const b = new Uint8Array([10, 20, 30, 255, 99, 99, 99, 0])
    expect(psnr(a, b)).toBe(Infinity)
  })
})

describe('encodePng', () => {
  it('flat UI graphic is quantized and keeps transparency', () => {
    const rgba = blocks(64, 64)
    const { bytes, lossy } = encodePng(rgba, 64, 64)
    expect(lossy).toBe(true)
    expect(imageKind(bytes)).toBe('png')
  })
  it('falls back to lossless when quantizing would visibly change the image', () => {
    const { lossy } = encodePng(noise(64, 64), 64, 64)
    expect(lossy).toBe(false)
  })
})

describe('bırakılan görsel', () => {
  it('uzun kenar en çok 2880, oran korunur', () => {
    expect(dropTargetSize({ width: 4000, height: 3000 })).toEqual({ width: 2880, height: 2160 })
    expect(dropTargetSize({ width: 1000, height: 6000 })).toEqual({ width: 480, height: 2880 })
  })
  it('küçük görsel büyütülmez', () => {
    expect(dropTargetSize({ width: 750, height: 700 })).toEqual({ width: 750, height: 700 })
    expect(dropTargetSize({ width: 2880, height: 100 })).toEqual({ width: 2880, height: 100 })
  })
  it('dosya ve katman adı', () => {
    expect(outputFileName('banner.webp', 'jpeg')).toBe('banner.jpg')
    expect(outputFileName('Ekran Resmi 2026.PNG', 'png')).toBe('Ekran Resmi 2026.png')
    expect(outputFileName('.png', 'png')).toBe('gorsel.png')
    expect(layerName('kampanya.v2.jpeg')).toBe('kampanya.v2')
  })
})
