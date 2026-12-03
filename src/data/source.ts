// Ürün verisi: şirket ayarındaki kaynaktan (company/data.json) okunur. Dört kaynak aynı ürün listesini üretir;
// sütun adları ayardaki `columns` eşlemesiyle Alfred'in alanlarına çevrilir (src/lib/products.ts).
//  - file      company/products.csv, derlemede gömülü; ağ yok, önbellek yok.
//  - csv-url   herkese açık CSV adresi (Google E-Tablolar "Web'de yayınla → CSV" dahil).
//  - airtable  Airtable REST, sayfa sayfa; ayardaki okuma anahtarıyla.
//  - supabase  Supabase REST, ayardaki projenin publishable anahtarıyla.
// Uzak kaynaklar `cacheHours` boyunca clientStorage'da tutulur (çağrı sınırı olan servisler için); yenile önbelleği atlar.

import { config, type DataSource } from '../config'
import { parseCsv } from '../lib/csv'
import { normalizeRows, type Product } from '../lib/products'
import type { ProductsLoaded } from '../types'
import { headers, rest } from './supabase'

const CACHE_KEY = 'alfred.products.v1'
const TIMEOUT = 15_000

/** Kaynağın arayüzde görünen adı. */
export function sourceLabel(source: DataSource | null): string {
  if (source === null) return ''
  switch (source.kind) {
    case 'file':
      return 'Dosya'
    case 'csv-url':
      return /docs\.google\.com/.test(source.url) ? 'Google E-Tablolar' : 'CSV adresi'
    case 'airtable':
      return 'Airtable'
    case 'supabase':
      return 'Supabase'
  }
}

/** Ayar değişince eski önbellek kullanılmasın: kaynak + sütunlar (anahtar hariç). */
function fingerprint(): string {
  const { source, columns } = config().data
  const s = source === null ? null : source.kind === 'airtable' ? { ...source, token: '' } : source.kind === 'file' ? { kind: 'file' } : source
  return JSON.stringify({ s, columns })
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Kaynak 15 saniyede yanıt vermedi')), TIMEOUT))])
}

async function ok(res: Response, what: string): Promise<Response> {
  if (res.ok) return res
  let detail = ''
  try {
    detail = (await res.text()).slice(0, 160)
  } catch {
    // gövde yok
  }
  throw new Error(`${what} ${res.status}${detail !== '' ? ` · ${detail}` : ''}`)
}

async function fetchRows(source: DataSource): Promise<Record<string, unknown>[]> {
  switch (source.kind) {
    case 'file':
      return parseCsv(source.csv)
    case 'csv-url': {
      const res = await ok(await withTimeout(fetch(source.url)), 'CSV adresi')
      const text = await res.text()
      if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('Adres CSV değil, bir web sayfası döndü. Google E-Tablolar’da "Web’de yayınla" → CSV bağlantısını kullan.')
      return parseCsv(text)
    }
    case 'airtable': {
      const rows: Record<string, unknown>[] = []
      let offset: string | undefined
      do {
        const q = new URLSearchParams({ pageSize: '100' })
        if (source.view !== '') q.set('view', source.view)
        if (offset !== undefined) q.set('offset', offset)
        const res = await ok(
          await withTimeout(
            fetch(`https://api.airtable.com/v0/${source.baseId}/${encodeURIComponent(source.table)}?${q}`, {
              headers: { Authorization: `Bearer ${source.token}` }
            })
          ),
          'Airtable'
        )
        const data = (await res.json()) as { records: { id: string; fields: Record<string, unknown> }[]; offset?: string }
        for (const r of data.records) rows.push({ id: r.id, ...r.fields })
        offset = data.offset
      } while (offset !== undefined && rows.length < 5000)
      return rows
    }
    case 'supabase': {
      const res = await ok(
        await withTimeout(fetch(`${rest(source.table)}?select=*`, { headers: { ...headers(), Range: '0-4999' } })),
        'Supabase'
      )
      return (await res.json()) as Record<string, unknown>[]
    }
  }
}

type Cached = { fingerprint: string; products: Product[]; fetchedAt: number }

/**
 * Ürünleri yükler. Kaynak yoksa boş liste ve neden. Uzak kaynakta önbellek tazeyse ağa çıkılmaz;
 * force önbelleği atlar. Hata olursa eski önbellek varsa o döner (hata notuyla).
 */
export async function loadProducts(force: boolean): Promise<ProductsLoaded> {
  const { source, columns, cacheHours } = config().data
  const label = sourceLabel(source)
  if (source === null) return { products: [], fetchedAt: 0, cached: false, source: '', error: 'Veri kaynağı kurulmamış.' }
  if (source.kind === 'file') return { products: normalizeRows(parseCsv(source.csv), columns), fetchedAt: Date.now(), cached: false, source: label }

  const fp = fingerprint()
  let cached: Cached | undefined
  try {
    const raw = (await figma.clientStorage.getAsync(CACHE_KEY)) as Cached | undefined
    if (raw !== undefined && raw.fingerprint === fp) cached = raw
  } catch {
    // önbellek okunamadı
  }
  if (!force && cached !== undefined && Date.now() - cached.fetchedAt < cacheHours * 3_600_000)
    return { products: cached.products, fetchedAt: cached.fetchedAt, cached: true, source: label }
  try {
    const products = normalizeRows(await fetchRows(source), columns)
    const fresh: Cached = { fingerprint: fp, products, fetchedAt: Date.now() }
    await figma.clientStorage.setAsync(CACHE_KEY, fresh).catch(() => undefined)
    return { products, fetchedAt: fresh.fetchedAt, cached: false, source: label }
  } catch (error) {
    const message = `${label} okunamadı: ${error instanceof Error ? error.message : String(error)}`
    if (cached !== undefined) return { products: cached.products, fetchedAt: cached.fetchedAt, cached: true, source: label, error: `${message} Son okunan liste kullanılıyor.` }
    return { products: [], fetchedAt: 0, cached: false, source: label, error: message }
  }
}
