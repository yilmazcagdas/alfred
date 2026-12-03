// PNG yazıcı (yalnızca UI'da kullanılır; UPNG + pako main paketine girmesin diye ayrı dosya).

import UPNG from 'upng-js'

import { MIN_PSNR, PNG_COLORS, psnr } from './image-diet'

/**
 * Boyutu ayarlanmış RGBA'dan PNG. Önce 256 renge indirir (TinyPNG gibi); sonuç asıldan gözle görülür farklıysa
 * (MIN_PSNR altı) kayıpsız yazar. Hangisi seçildiği `lossy` ile döner.
 */
export function encodePng(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): { bytes: Uint8Array; lossy: boolean } {
  const buffer = rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer
  const quantized = new Uint8Array(UPNG.encode([buffer], width, height, PNG_COLORS))
  const back = new Uint8Array(UPNG.toRGBA8(UPNG.decode(quantized.buffer as ArrayBuffer))[0])
  if (psnr(rgba, back) >= MIN_PSNR) return { bytes: quantized, lossy: true }
  return { bytes: new Uint8Array(UPNG.encode([buffer], width, height, 0)), lossy: false }
}
