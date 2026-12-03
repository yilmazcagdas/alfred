// Fit Görsel: saf mantık (Figma'ya ve tarayıcıya bağlı değil, testli).
// Görsel, gösterildiği en büyük alanın 2 katına indirilir (retina), hiç büyütülmez; PNG renk sayısı azaltılarak
// (TinyPNG gibi), JPEG kaliteyle sıkıştırılır.

/** Retina: gösterilen alanın kaç katı piksel kalsın. */
export const RETINA = 2
/** figma.createImage sınırı. */
export const MAX_SIDE = 4096
/** Bundan hafif görseller listelenmez: dosyayı ağırlaştıran onlar değil. */
export const MIN_BYTES = 50 * 1024
/** Kazanç bundan azsa görsel olduğu gibi kalır ("Zaten hafif"). */
export const MIN_SAVING = 0.1
export const JPEG_QUALITY = 0.82
export const PNG_COLORS = 256
/**
 * Renk azaltılmış PNG asıla bu kadar benzemiyorsa (PSNR, dB) renk azaltma bırakılır, yalnızca boyut küçültülür.
 * Düz renkli arayüz görselleri ~45+ dB, degradeli fotoğraf ~30–35 dB çıkar; bant bant görünmeye başladığı yer ~38.
 */
export const MIN_PSNR = 38

export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'other'

/** Dosyanın ilk baytlarından biçim. */
export function imageKind(bytes: Uint8Array): ImageKind {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'gif'
  // RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'webp'
  return 'other'
}

export type Size = { width: number; height: number }
export type ScaleMode = 'FILL' | 'FIT' | 'CROP' | 'TILE'
export type Transform2D = readonly [readonly [number, number, number], readonly [number, number, number]]

/**
 * Görselin bu katmanda kaç kat küçük/büyük çizildiği (çizilen piksel / görselin pikseli).
 * FILL katmanı kaplar, FIT içine sığar, CROP'ta imageTransform katmanın görselin hangi kesrini gösterdiğini söyler.
 * TILE (desen) null: deseni küçültmek tekrar sıklığını bozar, yalnızca sıkıştırılır.
 */
export function displayScale(layer: Size, image: Size, mode: ScaleMode, transform?: Transform2D | null): number | null {
  if (image.width <= 0 || image.height <= 0 || layer.width <= 0 || layer.height <= 0) return null
  if (mode === 'TILE') return null
  const sx = layer.width / image.width
  const sy = layer.height / image.height
  if (mode === 'FIT') return Math.min(sx, sy)
  if (mode === 'CROP' && transform) {
    // Sütun boyları: katmanın bir birimi görselin ne kadarına denk geliyor (döndürme olsa da).
    const fx = Math.hypot(transform[0][0], transform[1][0])
    const fy = Math.hypot(transform[0][1], transform[1][1])
    if (fx > 0 && fy > 0) return Math.max(sx / fx, sy / fy)
  }
  return Math.max(sx, sy)
}

/**
 * Yeni piksel boyutu: en büyük çizim × RETINA, en çok asıl boyut (büyütme yok), en çok MAX_SIDE.
 * scale null ise (desen) yalnızca MAX_SIDE sınırı.
 */
export function targetSize(image: Size, scale: number | null): Size {
  let factor = scale === null ? 1 : Math.min(1, scale * RETINA)
  const longest = Math.max(image.width, image.height) * factor
  if (longest > MAX_SIDE) factor *= MAX_SIDE / longest
  return {
    width: Math.max(1, Math.round(image.width * factor)),
    height: Math.max(1, Math.round(image.height * factor))
  }
}

/**
 * Bilgisayardan bırakılan görsel: gösterileceği alan bilinmiyor. Uzun kenar en çok şirketin en geniş ekranının
 * (masaüstü 1440) 2 katı; daha küçükse boyut aynı kalır, yalnızca sıkıştırılır.
 */
export const DROP_MAX_SIDE = 1440 * RETINA

export function dropTargetSize(image: Size): Size {
  const longest = Math.max(image.width, image.height)
  const factor = longest > DROP_MAX_SIDE ? DROP_MAX_SIDE / longest : 1
  return {
    width: Math.max(1, Math.round(image.width * factor)),
    height: Math.max(1, Math.round(image.height * factor))
  }
}

/** İndirilecek dosyanın adı: asıl ad, uzantı yazılan biçimden ("banner.webp" JPEG'e çevrildiyse "banner.jpg"). */
export function outputFileName(name: string, kind: 'png' | 'jpeg'): string {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || 'gorsel'
  return `${base}.${kind === 'png' ? 'png' : 'jpg'}`
}

/** Figma'daki katman adı: dosya adı, uzantısız. */
export function layerName(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || 'Görsel'
}

/** Görselin birden çok katmanda kullanımı: en büyük çizim kazanır; bir yerde desen ise küçültülmez. */
export function combinedScale(scales: readonly (number | null)[]): number | null {
  if (scales.length === 0 || scales.some((s) => s === null)) return null
  return Math.max(...(scales as number[]))
}

export function worthIt(before: number, after: number): boolean {
  return after > 0 && after <= before * (1 - MIN_SAVING)
}

export function savingPercent(before: number, after: number): number {
  return before <= 0 ? 0 : Math.round((1 - after / before) * 100)
}

/** "2,1 MB", "140 KB" (Türkçe ondalık virgül). */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) {
    const mb = n / (1024 * 1024)
    return `${(mb >= 10 ? Math.round(mb).toString() : (Math.round(mb * 10) / 10).toString()).replace('.', ',')} MB`
  }
  if (n >= 1024) return `${Math.round(n / 1024)} KB`
  return `${n} B`
}

/**
 * İki RGBA arasında PSNR (dB). Tamamen saydam pikseller sayılmaz (rengi görünmez); saydamlık farkı sayılır.
 * Aynıysa Infinity.
 */
export function psnr(a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray): number {
  let sum = 0
  let count = 0
  for (let i = 0; i + 3 < a.length && i + 3 < b.length; i += 4) {
    const alpha = Math.max(a[i + 3], b[i + 3])
    if (alpha === 0) continue
    const w = alpha / 255
    for (let c = 0; c < 3; c++) {
      const d = a[i + c] - b[i + c]
      sum += d * d * w
    }
    const da = a[i + 3] - b[i + 3]
    sum += da * da
    count += 4
  }
  if (count === 0 || sum === 0) return Infinity
  return 10 * Math.log10((255 * 255) / (sum / count))
}
