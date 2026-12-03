// Detach Avcısı · Yanlış Surface: ekranın genişliğine uymayan Surface varyantı.
//
// Kural: bileşenlerde platformu söyleyen varyant özelliği `Surface` (değerleri `Desktop`, `Small Devices`).
// `Size`, `OS`, `Platform` bu kurala girmez.
// Ekran = sayfanın ya da section'ın doğrudan çocuğu olan frame. Geniş ekran (≥ 1000) Desktop, dar ekran (≤ 500)
// Small Devices bekler; arada kalan (tablet vb.) bilinmez, bakılmaz.

import { config } from '../config'

export const SURFACE_PROP = 'Surface'
export type SurfaceValue = 'Desktop' | 'Small Devices'

const WIDE = 1000
const NARROW = 500

/** Ekran genişliğinin beklediği Surface; belirsiz genişlikte null. */
export function expectedSurface(screenWidth: number): SurfaceValue | null {
  if (screenWidth >= WIDE) return 'Desktop'
  if (screenWidth <= NARROW) return 'Small Devices'
  return null
}

/** Varyant değerleri (Surface=…) ve ekran genişliği; uyumsuzsa beklenen değer, değilse null. */
export function surfaceMismatch(
  variant: Record<string, string> | null | undefined,
  screenWidth: number
): SurfaceValue | null {
  // `Surface` adlandırması şirketin kuralı: ayarda açılmadıysa bakılmaz (libraries.json `rules.surfaceRule`).
  if (!config().system.surfaceRule) return null
  const current = variant?.[SURFACE_PROP]
  if (current === undefined) return null
  const expected = expectedSurface(screenWidth)
  if (expected === null) return null
  return norm(current) === norm(expected) ? null : expected
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}
