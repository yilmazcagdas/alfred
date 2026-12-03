// Fit Görsel: görseli tarayıcıda yeniden boyutlar ve sıkıştırır (Figma'nın main tarafında canvas yok).
// Biçim korunur: PNG → 256 renk (gözle görülür fark varsa kayıpsız), JPEG → kalite 0.82.
// Bilgisayardan bırakılan görsel de burada küçülür (encodeDropped).

import { dropTargetSize, imageKind, JPEG_QUALITY, MAX_SIDE, worthIt } from '../lib/image-diet'
import { encodePng } from '../lib/png-encode'
import { PNG_WORKER_CODE } from './png-worker-code'

// PNG sıkıştırma ayrı iş parçacığında: büyük görselde ~1 sn sürer, arayüz donmasın. İş parçacığı açılamazsa burada.
let worker: Worker | null | undefined
let nextId = 0
const waiting = new Map<number, (bytes: Uint8Array | null) => void>()

function pngWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    const w = new Worker(URL.createObjectURL(new Blob([PNG_WORKER_CODE], { type: 'text/javascript' })))
    w.onmessage = (event: MessageEvent<{ id: number; bytes: Uint8Array | null }>) => {
      waiting.get(event.data.id)?.(event.data.bytes)
      waiting.delete(event.data.id)
    }
    w.onerror = () => {
      // Çökerse bekleyenler boş döner (görsel atlanır), sonraki istekler burada yazılır.
      worker = null
      waiting.forEach((resolve) => resolve(null))
      waiting.clear()
    }
    worker = w
  } catch {
    worker = null
  }
  return worker
}

function pngBytes(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array | null> {
  const w = pngWorker()
  if (w === null) return Promise.resolve(encodePng(rgba, width, height).bytes)
  return new Promise((resolve) => {
    const id = nextId++
    waiting.set(id, resolve)
    w.postMessage({ id, rgba, width, height }, [rgba.buffer])
  })
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  return { canvas, ctx }
}

/** Büyük küçültmede tek adım pürüzlü olur: hedefe yaklaşana kadar yarıya indirerek iner. */
function resize(source: ImageBitmap, width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  let current: CanvasImageSource = source
  let w = source.width
  let h = source.height
  while (w / 2 >= width && h / 2 >= height) {
    w = Math.round(w / 2)
    h = Math.round(h / 2)
    const step = canvasOf(w, h)
    if (step === null) return null
    step.ctx.drawImage(current, 0, 0, w, h)
    current = step.canvas
  }
  const out = canvasOf(width, height)
  if (out === null) return null
  out.ctx.drawImage(current, 0, 0, width, height)
  return out
}

/** Boyutlanmış tuvali biçimine göre yazar: PNG 256 renk (iş parçacığında), JPEG kalite 0.82. */
async function encodeDrawn(
  drawn: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D },
  kind: 'png' | 'jpeg',
  width: number,
  height: number
): Promise<Uint8Array | null> {
  if (kind === 'png') return await pngBytes(drawn.ctx.getImageData(0, 0, width, height).data, width, height)
  const blob = await new Promise<Blob | null>((resolve) => drawn.canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
  return blob === null ? null : new Uint8Array(await blob.arrayBuffer())
}

function bitmapOf(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
}

export async function encodeImage(
  bytes: Uint8Array,
  kind: 'png' | 'jpeg',
  width: number,
  height: number
): Promise<Uint8Array | null> {
  try {
    const bitmap = await bitmapOf(new Blob([bytes as BlobPart], { type: kind === 'png' ? 'image/png' : 'image/jpeg' }))
    const drawn = resize(bitmap, width, height)
    bitmap.close()
    if (drawn === null) return null
    return await encodeDrawn(drawn, kind, width, height)
  } catch (error) {
    console.error('Alfred: görsel yazılamadı', error)
    return null
  }
}

/** Bilgisayardan bırakılan görselin sonucu. kept: küçültmek %10'dan az kazandırıyordu, asıl dosya olduğu gibi. */
export type DroppedImage = { bytes: Uint8Array; kind: 'png' | 'jpeg'; width: number; height: number; kept: boolean }

/** Saydam piksel var mı (WebP'nin PNG mi JPEG mi yazılacağı buna bağlı). */
function hasAlpha(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const data = ctx.getImageData(0, 0, width, height).data
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true
  return false
}

/**
 * Bırakılan dosya: uzun kenar en çok 2880 (dropTargetSize), PNG/JPEG biçimi korunur; WebP saydamsa PNG, değilse
 * JPEG olur (Figma'ya yalnızca PNG/JPEG yazılabilir). Desteklenmeyen biçimde ya da okunamazsa null.
 */
export async function encodeDropped(file: Blob): Promise<DroppedImage | null> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const source = imageKind(bytes)
    if (source !== 'png' && source !== 'jpeg' && source !== 'webp') return null
    const bitmap = await bitmapOf(file)
    const original = { width: bitmap.width, height: bitmap.height }
    const target = dropTargetSize(original)
    const drawn = resize(bitmap, target.width, target.height)
    bitmap.close()
    if (drawn === null) return null
    const kind = source === 'webp' ? (hasAlpha(drawn.ctx, target.width, target.height) ? 'png' : 'jpeg') : source
    const out = await encodeDrawn(drawn, kind, target.width, target.height)
    if (out === null) return null
    const fitsFigma = Math.max(original.width, original.height) <= MAX_SIDE
    if (source !== 'webp' && fitsFigma && !worthIt(bytes.length, out.length)) {
      return { bytes, kind: source, width: original.width, height: original.height, kept: true }
    }
    return { bytes: out, kind, width: target.width, height: target.height, kept: false }
  } catch (error) {
    console.error('Alfred: bırakılan görsel yazılamadı', error)
    return null
  }
}
