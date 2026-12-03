// Ürün verisi: saf mantık. Kaynak ne olursa olsun (CSV, Airtable, Supabase) satırlar şirketin sütun adlarıyla gelir;
// ayardaki eşleme (data.json `columns`) onları Alfred'in tanıdığı alanlara çevirir. Kaynaktaki diğer sütunlar da
// `raw` içinde durur: kart eşlemesi herhangi bir sütunu bir katmana yazabilir.

import type { DataColumns } from '../config/types'

export interface Product {
  id: string
  name: string
  seller: string
  price: number | null
  /** Eski (üstü çizili) fiyat; yeni fiyattan büyük değilse indirim yoktur, null. */
  oldPrice: number | null
  image: string
  imageWide: string
  category: string
  rating: number | null
  reviewCount: number | null
  /** Kaynaktaki bütün sütunlar, olduğu gibi (metin). */
  raw: Record<string, string>
}

/**
 * Sayı okur: "1.299,90", "1299.90", "1,299.90", "₺1.299", "4,5", "1.240". Okunamazsa null.
 * Hem nokta hem virgül varsa sonda olan ondalıktır; yalnızca biri varsa ve ardından tam 3 rakam geliyorsa binliktir.
 */
export function parseAmount(input: unknown): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? input : null
  if (typeof input !== 'string') return null
  const s = input.replace(/[^\d.,-]/g, '')
  if (!/\d/.test(s)) return null
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  let normalized: string
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ','
    const thousands = decimal === '.' ? ',' : '.'
    normalized = s.split(thousands).join('').replace(decimal, '.')
  } else {
    const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null
    if (sep === null) normalized = s
    else {
      const parts = s.split(sep)
      const thousandsOnly = parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0')
      normalized = thousandsOnly ? parts.join('') : parts.join('.')
    }
  }
  const n = Number(normalized)
  return Number.isFinite(n) ? n : null
}

const cell = (row: Record<string, unknown>, column: string): string => {
  if (column === '') return ''
  const v = row[column]
  if (v === null || v === undefined) return ''
  if (Array.isArray(v)) {
    // Airtable ek alanı (görsel): ilk dosyanın adresi; çoklu seçim: virgülle.
    const first = v[0] as { url?: unknown } | undefined
    if (first !== undefined && typeof first === 'object' && typeof first.url === 'string') return first.url
    return v.map(String).join(', ')
  }
  if (typeof v === 'object') return ''
  return String(v).trim()
}

/** Kaynaktaki bir satır → ürün. Adı olmayan satır null. */
export function normalizeRow(row: Record<string, unknown>, columns: DataColumns, index: number): Product | null {
  const name = cell(row, columns.name)
  if (name === '') return null
  const raw: Record<string, string> = {}
  for (const key of Object.keys(row)) raw[key] = cell(row, key)
  const price = parseAmount(cell(row, columns.price))
  const old = parseAmount(cell(row, columns.oldPrice))
  const rating = parseAmount(cell(row, columns.rating))
  const reviews = parseAmount(cell(row, columns.reviewCount))
  return {
    id: String(row.id ?? index),
    name,
    seller: cell(row, columns.seller),
    price,
    oldPrice: old !== null && price !== null && old > price ? old : null,
    image: cell(row, columns.image),
    imageWide: cell(row, columns.imageWide),
    category: cell(row, columns.category),
    rating: rating === null ? null : Math.max(0, Math.min(5, rating)),
    reviewCount: reviews === null ? null : Math.round(reviews),
    raw
  }
}

export function normalizeRows(rows: readonly Record<string, unknown>[], columns: DataColumns): Product[] {
  return rows.map((r, i) => normalizeRow(r, columns, i)).filter((p): p is Product => p !== null)
}

/** Türkçe biçim: 1611.8 → "1.611,80", 512 → "512". Küsurat varsa her zaman 2 hane. */
export function formatPrice(value: number): string {
  const decimals = Math.round(value * 100) % 100 !== 0
  return value.toLocaleString('tr-TR', { minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0 })
}

/** FNV-1a + mulberry32: aynı tohum aynı sıra. */
function seeded(seed: number): () => number {
  let a = (seed ^ 0x9e3779b9) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Tohuma göre karışık sıra (kopya; aynı tohum aynı sıra). */
export function shuffled<T>(list: readonly T[], seed: number): T[] {
  const r = seeded(seed)
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Kategoriye göre süzülmüş, karışık ürün sırası. Süzgece uyan yoksa bütün ürünler. */
export function productPool(products: readonly Product[], category: string | null, seed: number): Product[] {
  const matching = category === null ? products : products.filter((p) => p.category === category)
  return shuffled(matching.length > 0 ? matching : products, seed)
}

/** Kategoriler, ürün sayısına göre çoktan aza. */
export function categoriesOf(products: readonly Product[]): string[] {
  const counts = new Map<string, number>()
  for (const p of products) if (p.category !== '') counts.set(p.category, (counts.get(p.category) ?? 0) + 1)
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
    .map(([c]) => c)
}
