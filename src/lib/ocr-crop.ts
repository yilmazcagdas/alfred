// Metni Ver: görselin yalnızca bir bölümünü okumak için saf hesaplar.
// - dragToRect: önizlemede sürüklenen dikdörtgeni görselin orijinal pikseline çevirir.
// - visibleImageRect: Figma'daki görsel dolgusunun kanvasta görünen kesiti (Crop / Fill).
// Kırpma her zaman orijinal çözünürlükte yapılır; OCR ölçeklemesi (ocrSize) kesite uygulanır.

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/** Bundan kısa sürükleme (ekran pikseli) tık sayılır: seçim kaldırılır. */
export const MIN_DRAG = 8

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Önizleme kutusundaki iki noktayı (kutuya göre, ekran pikseli) görsel pikseline çevirir.
 * Ters yöne sürükleme düzeltilir, kutu dışı kırpılır; kısa sürüklemede `null`.
 */
export function dragToRect(a: Point, b: Point, boxW: number, boxH: number, imgW: number, imgH: number): CropRect | null {
  if (boxW <= 0 || boxH <= 0 || imgW <= 0 || imgH <= 0) return null
  const x0 = clamp(Math.min(a.x, b.x), 0, boxW)
  const x1 = clamp(Math.max(a.x, b.x), 0, boxW)
  const y0 = clamp(Math.min(a.y, b.y), 0, boxH)
  const y1 = clamp(Math.max(a.y, b.y), 0, boxH)
  if (x1 - x0 < MIN_DRAG || y1 - y0 < MIN_DRAG) return null
  return fitRect(
    { x: (x0 / boxW) * imgW, y: (y0 / boxH) * imgH, width: ((x1 - x0) / boxW) * imgW, height: ((y1 - y0) / boxH) * imgH },
    imgW,
    imgH
  )
}

/** Dikdörtgeni tam piksele yuvarlar ve görselin içine sığdırır; boş kalırsa `null`. */
export function fitRect(r: CropRect, imgW: number, imgH: number): CropRect | null {
  const x = clamp(Math.round(r.x), 0, imgW)
  const y = clamp(Math.round(r.y), 0, imgH)
  const right = clamp(Math.round(r.x + r.width), 0, imgW)
  const bottom = clamp(Math.round(r.y + r.height), 0, imgH)
  if (right - x < 1 || bottom - y < 1) return null
  return { x, y, width: right - x, height: bottom - y }
}

/** Figma ImagePaint'in burada gereken kısmı (main ve test aynı şekli kullanır). */
export interface ImageFill {
  scaleMode: 'FILL' | 'FIT' | 'CROP' | 'TILE'
  imageTransform?: readonly (readonly number[])[]
  rotation?: number
}

/**
 * Görsel dolgusunun kanvasta görünen kesiti (görsel pikseli). Tamamı görünüyorsa ya da hesap güvenli değilse
 * (döndürülmüş dolgu, eğik transform) `null`: o zaman görselin tamamı okunur.
 * - FILL: katmanı dolduracak kadar büyütülüp ortalanır, taşan kenarlar kesilir.
 * - FIT / TILE: görselin tamamı görünür.
 * - CROP: imageTransform katmanın birim karesini görselin birim karesine taşır; görünen alan [t02, t12, t00, t11].
 */
export function visibleImageRect(fill: ImageFill, nodeW: number, nodeH: number, imgW: number, imgH: number): CropRect | null {
  if (imgW <= 0 || imgH <= 0 || nodeW <= 0 || nodeH <= 0) return null
  if ((fill.rotation ?? 0) % 360 !== 0) return null
  let r: CropRect
  if (fill.scaleMode === 'FILL') {
    const scale = Math.max(nodeW / imgW, nodeH / imgH)
    const w = nodeW / scale
    const h = nodeH / scale
    r = { x: (imgW - w) / 2, y: (imgH - h) / 2, width: w, height: h }
  } else if (fill.scaleMode === 'CROP') {
    const t = fill.imageTransform
    if (t === undefined || t.length < 2) return null
    const [[a, b, tx], [c, d, ty]] = t
    if (Math.abs(b) > 1e-6 || Math.abs(c) > 1e-6 || a <= 0 || d <= 0) return null
    r = { x: tx * imgW, y: ty * imgH, width: a * imgW, height: d * imgH }
  } else return null
  const fitted = fitRect(r, imgW, imgH)
  if (fitted === null) return null
  // Tamamı görünüyorsa kesit yok (gereksiz yeniden kodlama olmasın).
  if (fitted.x === 0 && fitted.y === 0 && fitted.width === imgW && fitted.height === imgH) return null
  return fitted
}
