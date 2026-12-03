// Sihirli Sayı Bulucu (Token kontrolü): saf mantık. Figma'ya dokunmaz, test edilir.
//
// sistem token'ları her açılışta canlı okunur (kesin kural 4); burada yalnızca okunan listeyle karşılaştırma yapılır.
// Kodda duran tek şey AD kuralları: hangi alana hangi ad ailesi önerilir (gap/*, padding/*, radius/*, foreground/* …).
// Değerler ve hangi token'ın var olduğu her zaman canlı listeden gelir.

import { config } from '../config'

/** Canlı okunmuş bir sistem değişkeni (Semantic koleksiyonu). */
export interface Token {
  key: string
  name: string
  type: 'COLOR' | 'FLOAT'
  scopes: string[]
  /** FLOAT için çözülmüş değer */
  number?: number
  /** COLOR için çözülmüş değer, 0–255 */
  rgba?: [number, number, number, number]
}

/** Bulgunun alanı. Öneri bu alana uyan ad ailesinden ve kapsamdan seçilir. */
export type TokenField =
  | 'gap'
  | 'padding'
  | 'radius'
  | 'stroke-weight'
  | 'text-fill'
  | 'frame-fill'
  | 'shape-fill'
  | 'icon-fill'
  | 'stroke-color'

const SCOPES: Record<TokenField, string[]> = {
  gap: ['GAP'],
  padding: ['GAP'],
  radius: ['CORNER_RADIUS'],
  'stroke-weight': ['STROKE_FLOAT'],
  'text-fill': ['TEXT_FILL', 'ALL_FILLS'],
  'frame-fill': ['FRAME_FILL', 'ALL_FILLS'],
  'shape-fill': ['SHAPE_FILL', 'ALL_FILLS'],
  'icon-fill': ['SHAPE_FILL', 'ALL_FILLS'],
  'stroke-color': ['STROKE_COLOR']
}

/** Sayılarda öneri YALNIZCA bu aileden (gap alanına padding/* önerilmez, karışıklığın kendisi olurdu). */
const NUMBER_FAMILY: Partial<Record<TokenField, RegExp>> = {
  gap: /^gap\//,
  padding: /^padding\//,
  radius: /^radius\//,
  'stroke-weight': /^stroke\/size\//
}

/** Renklerde tercih edilen aile; yoksa kapsama uyan her renk aday olur (Tahmin). */
const COLOR_FAMILY: Partial<Record<TokenField, RegExp>> = {
  'text-fill': /^foreground\//,
  'icon-fill': /^icon\//,
  'stroke-color': /^stroke\/color\//,
  'frame-fill': /^(background|surface|bg)\//,
  'shape-fill': /^(background|surface|bg)\//
}

export interface Suggestion {
  token: Token
  /** Birden çok token aynı değerde ya da tercih edilen aileden değil: satır işaretsiz gelir. */
  unsure: boolean
  /** Birebir aynı değer yok; alanın ailesinden göze en yakın renk önerildi. */
  near?: boolean
}

const fitsScope = (t: Token, field: TokenField) =>
  t.scopes.length === 0 || t.scopes.includes('ALL_SCOPES') || t.scopes.some((s) => SCOPES[field].includes(s))

/** Aynı değerde birden çok aday: "default" geçen, sonra kısa ad, sonra alfabetik. */
function pick(candidates: Token[]): Token {
  return [...candidates].sort(
    (a, b) =>
      Number(b.name.includes('default')) - Number(a.name.includes('default')) ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name)
  )[0]
}

export function suggestNumber(field: TokenField, value: number, tokens: Token[]): Suggestion | null {
  const family = NUMBER_FAMILY[field]
  if (family === undefined) return null
  const candidates = tokens.filter(
    (t) => t.type === 'FLOAT' && t.number !== undefined && Math.abs(t.number - value) < 0.01 && family.test(t.name) && fitsScope(t, field)
  )
  if (candidates.length === 0) return null
  return { token: pick(candidates), unsure: candidates.length > 1 }
}

export function suggestColor(field: TokenField, rgb: [number, number, number], tokens: Token[]): Suggestion | null {
  const same = tokens.filter(
    (t) =>
      t.type === 'COLOR' &&
      t.rgba !== undefined &&
      t.rgba[0] === rgb[0] &&
      t.rgba[1] === rgb[1] &&
      t.rgba[2] === rgb[2] &&
      t.rgba[3] === 255 &&
      fitsScope(t, field)
  )
  if (same.length === 0) return nearestColor(field, rgb, tokens)
  const family = COLOR_FAMILY[field]
  const preferred = family === undefined ? [] : same.filter((t) => family.test(t.name))
  if (preferred.length > 0) return { token: pick(preferred), unsure: preferred.length > 1 }
  return { token: pick(same), unsure: true }
}

/** Yakın renk sınırı (CIEDE2000). Siyah → koyu metin rengi (n80) gibi göze aynı görünen farklar bunun altında kalır. */
export const NEAR_COLOR_LIMIT = 15

/**
 * Birebir eşleşme yoksa: alanın kendi ailesinden (metin → foreground/*, ikon → icon/*, zemin → background/surface,
 * kenarlık → stroke/color/*) göze en yakın renk. Hep Tahmin (işaretsiz) ve "near"; sınırın üstünde öneri yok.
 */
function nearestColor(field: TokenField, rgb: [number, number, number], tokens: Token[]): Suggestion | null {
  const family = COLOR_FAMILY[field]
  if (family === undefined) return null
  const lab = toLab(rgb)
  let best: { token: Token; d: number } | null = null
  for (const t of tokens) {
    if (t.type !== 'COLOR' || t.rgba === undefined || t.rgba[3] !== 255 || !family.test(t.name) || !fitsScope(t, field)) continue
    const d = deltaE2000(lab, toLab([t.rgba[0], t.rgba[1], t.rgba[2]]))
    if (d > NEAR_COLOR_LIMIT) continue
    if (best === null || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && pick([t, best.token]) === t)) best = { token: t, d }
  }
  return best === null ? null : { token: best.token, unsure: true, near: true }
}

type Lab = [number, number, number]

function toLab([r, g, b]: [number, number, number]): Lab {
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  const [R, G, B] = [lin(r), lin(g), lin(b)]
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116)
  const [fx, fy, fz] = [f(x), f(y), f(z)]
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

/** CIEDE2000 renk farkı. */
export function deltaE2000([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const rad = Math.PI / 180
  const C1 = Math.hypot(a1, b1)
  const C2 = Math.hypot(a2, b2)
  const Cb = (C1 + C2) / 2
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
  const a1p = (1 + G) * a1
  const a2p = (1 + G) * a2
  const C1p = Math.hypot(a1p, b1)
  const C2p = Math.hypot(a2p, b2)
  const hp = (b: number, a: number) => (b === 0 && a === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360)
  const h1p = hp(b1, a1p)
  const h2p = hp(b2, a2p)
  const dL = L2 - L1
  const dC = C2p - C1p
  let dh = 0
  if (C1p * C2p !== 0) {
    dh = h2p - h1p
    if (dh > 180) dh -= 360
    else if (dh < -180) dh += 360
  }
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin((dh / 2) * rad)
  const Lbp = (L1 + L2) / 2
  const Cbp = (C1p + C2p) / 2
  let hbp = h1p + h2p
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hbp += h1p + h2p < 360 ? 360 : -360
    hbp /= 2
  }
  const T =
    1 -
    0.17 * Math.cos((hbp - 30) * rad) +
    0.24 * Math.cos(2 * hbp * rad) +
    0.32 * Math.cos((3 * hbp + 6) * rad) -
    0.2 * Math.cos((4 * hbp - 63) * rad)
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2))
  const RC = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7))
  const SL = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2)
  const SC = 1 + 0.045 * Cbp
  const SH = 1 + 0.015 * Cbp * T
  const RT = -Math.sin(2 * dTheta * rad) * RC
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH))
}

/**
 * Yanlış rol bağı: metin ya da ikon bir ZEMİN token'ına (feedback/*, accent/*) bağlı.
 * Öneri deterministik: feedback/X/… → metinde foreground/feedback/X, ikonda icon/color/feedback/X (canlı listede varsa).
 * Bulgu değilse undefined; bulgu ama karşılığı yoksa null.
 */
export function roleSwap(field: 'text-fill' | 'icon-fill', boundName: string, tokens: Token[]): Token | null | undefined {
  // Rol eşlemesi şirketin token adlandırmasına bağlı: ayarda açılmadıysa bulgu değil (libraries.json `rules.roleRules`).
  if (!config().system.roleRules) return undefined
  const m = /^(feedback|accent)\/([^/]+)/.exec(boundName)
  if (m === null) return undefined
  if (m[1] !== 'feedback') return null
  const target = field === 'text-fill' ? `foreground/feedback/${m[2]}` : `icon/color/feedback/${m[2]}`
  return tokens.find((t) => t.name === target) ?? null
}

/**
 * Gap – padding karışıklığı: gap alanında padding/*, padding alanında gap/*. Öneri aynı basamak (padding/medium → gap/medium).
 * Bulgu değilse undefined; bulgu ama karşılığı yoksa (gap/small'ın padding karşılığı yok) null.
 */
export function gapPaddingSwap(field: 'gap' | 'padding', boundName: string, tokens: Token[]): Token | null | undefined {
  const wrong = field === 'gap' ? 'padding' : 'gap'
  const m = new RegExp(`^${wrong}/(.+)$`).exec(boundName)
  if (m === null) return undefined
  return tokens.find((t) => t.name === `${field}/${m[1]}`) ?? null
}

export const toByte = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 255)

export function hex(rgb: [number, number, number]): string {
  return '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase()
}

/** Ekranda sayı: tam sayıysa küsuratsız, değilse en fazla 2 hane (0.5). */
export function formatNumber(n: number): string {
  return String(Math.round(n * 100) / 100)
}

// ---------- Panelde görünen aralık alanları ----------
// Bulgu yalnızca tasarımcının Figma panelinde gördüğü alandan çıkar. Düğüm, panelde gösterilmeyen eski
// alanlarda bağ taşıyabilir (ör. Grid'e çevrilmiş kutunun auto layout'tan kalma itemSpacing'i); onlara bakılmaz.
// İzin listesi: bilinmeyen bir düzen (Figma'nın gelecekte ekleyeceği) hiç taranmaz, tahmin edilmez.

export type GapField = 'itemSpacing' | 'counterAxisSpacing' | 'gridRowGap' | 'gridColumnGap'
export type PaddingField = 'paddingTop' | 'paddingRight' | 'paddingBottom' | 'paddingLeft'

export interface LayoutInfo {
  layoutMode: string
  layoutWrap?: string
  primaryAxisAlignItems?: string
  counterAxisAlignContent?: string
  counterAxisSpacing?: number | null
  childCount: number
}

const PADDINGS: PaddingField[] = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']

export function panelSpacingFields(l: LayoutInfo): { gaps: GapField[]; paddings: PaddingField[] } {
  if (l.layoutMode === 'GRID') return { gaps: ['gridRowGap', 'gridColumnGap'], paddings: PADDINGS }
  if (l.layoutMode !== 'HORIZONTAL' && l.layoutMode !== 'VERTICAL') return { gaps: [], paddings: [] }
  const gaps: GapField[] = []
  // Auto gap (Space between): panelde sayı yok. Tek çocukta da panel gap'i gösterir; çoğu zaman auto layout
  // açılırken kalmış elle değer, bulgu sayılır (0.33.3).
  if (l.primaryAxisAlignItems !== 'SPACE_BETWEEN') gaps.push('itemSpacing')
  // Satır aralığı yalnızca Wrap'te görünür; Auto (null) ya da Space between'de sayı yok.
  if (l.layoutWrap === 'WRAP' && l.counterAxisAlignContent !== 'SPACE_BETWEEN' && l.counterAxisSpacing != null)
    gaps.push('counterAxisSpacing')
  return { gaps, paddings: PADDINGS }
}
