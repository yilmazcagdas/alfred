import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { allowedDomains, loadCompany } from '../../scripts/company.mjs'
import { config, setConfig, type CompanyConfig, type DataSource } from '../config'
import { loadProducts, sourceLabel } from './source'

const base = config()
const withSource = (source: DataSource, extra: Partial<CompanyConfig> = {}) =>
  setConfig({ ...base, ...extra, data: { ...base.data, source, columns: { ...base.data.columns, name: 'Ad', price: 'Fiyat' } } })
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  const store = new Map<string, unknown>()
  vi.stubGlobal('figma', {
    clientStorage: {
      getAsync: async (k: string) => store.get(k),
      setAsync: async (k: string, v: unknown) => void store.set(k, v)
    }
  })
})
afterEach(() => {
  setConfig(base)
  vi.unstubAllGlobals()
})

describe('örnek profil', () => {
  it('gömülü CSV: 20 ürün, ağ yok', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const r = await loadProducts(false)
    expect(r.source).toBe('Dosya')
    expect(r.products).toHaveLength(20)
    expect(r.products[0]).toMatchObject({ name: 'Paslanmaz Çelik Termos 750 ml', price: 429.9, oldPrice: 549.9, rating: 4.6 })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('uzak kaynaklar', () => {
  it('CSV adresi (Google E-Tablolar) ve önbellek', async () => {
    withSource({ kind: 'csv-url', url: 'https://docs.google.com/spreadsheets/d/e/X/pub?output=csv' })
    const fetchSpy = vi.fn(async () => new Response('Ad,Fiyat\nKupa,"1.249,90"\n'))
    vi.stubGlobal('fetch', fetchSpy)
    expect(sourceLabel(config().data.source)).toBe('Google E-Tablolar')
    const first = await loadProducts(false)
    expect(first.products.map((p) => [p.name, p.price])).toEqual([['Kupa', 1249.9]])
    const second = await loadProducts(false)
    expect(second.cached).toBe(true)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    await loadProducts(true)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })
  it('CSV yerine web sayfası gelirse anlaşılır hata', async () => {
    withSource({ kind: 'csv-url', url: 'https://docs.google.com/spreadsheets/d/X/edit' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!DOCTYPE html><html></html>')))
    const r = await loadProducts(true)
    expect(r.products).toEqual([])
    expect(r.error).toMatch(/Web’de yayınla/)
  })
  it('Airtable sayfa sayfa, kayıt kimliği korunur', async () => {
    withSource({ kind: 'airtable', baseId: 'appABCDEFGHIJKLMN', table: 'Ürünler', view: '', token: 'patX' })
    const fetchSpy = vi.fn(async (url: string) =>
      url.includes('offset=') ? json({ records: [{ id: 'rec2', fields: { Ad: 'B', Fiyat: 20 } }] }) : json({ records: [{ id: 'rec1', fields: { Ad: 'A', Fiyat: 10 } }], offset: 'o1' })
    )
    vi.stubGlobal('fetch', fetchSpy)
    const r = await loadProducts(true)
    expect(r.products.map((p) => [p.id, p.name, p.price])).toEqual([
      ['rec1', 'A', 10],
      ['rec2', 'B', 20]
    ])
    const [firstUrl, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(firstUrl).toContain('/v0/appABCDEFGHIJKLMN/%C3%9Cr%C3%BCnler?')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer patX')
  })
  it('Supabase tablosu ayardaki projeden', async () => {
    withSource({ kind: 'supabase', table: 'urunler' }, { supabase: { url: 'https://ornekproje.supabase.co', key: 'k' } })
    const fetchSpy = vi.fn(async () => json([{ Ad: 'C', Fiyat: '5' }]))
    vi.stubGlobal('fetch', fetchSpy)
    const r = await loadProducts(true)
    expect(r.products[0].name).toBe('C')
    expect((fetchSpy.mock.calls[0] as unknown as [string])[0]).toBe('https://ornekproje.supabase.co/rest/v1/urunler?select=*')
  })
  it('hata olursa son okunan liste notla döner', async () => {
    withSource({ kind: 'csv-url', url: 'https://ornek.com/u.csv' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Ad\nX\n')))
    await loadProducts(true)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('yok', { status: 500 })))
    const r = await loadProducts(true)
    expect(r.products.map((p) => p.name)).toEqual(['X'])
    expect(r.error).toMatch(/Son okunan liste/)
  })
  it('kaynak yoksa neden', async () => {
    setConfig({ ...base, data: { ...base.data, source: null } })
    expect((await loadProducts(false)).error).toBe('Veri kaynağı kurulmamış.')
  })
})

describe('kurulum doğrulaması', () => {
  const profile = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'alfred-company-'))
    writeFileSync(join(dir, 'alfred.config.json'), JSON.stringify({ company: 'Deneme' }))
    for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body)
    return loadCompany(dir)
  }
  it('Google E-Tablolar adresi ve görsel adresleri izin listesine girer', () => {
    const r = profile({
      'data.json': JSON.stringify({ source: { kind: 'csv-url', url: 'https://docs.google.com/x/pub?output=csv' }, columns: { name: 'Ad' }, imageDomains: ['https://cdn.ornek.com/gorseller/'] })
    })
    expect(r.errors).toEqual([])
    expect(allowedDomains(r.config)).toEqual(expect.arrayContaining(['https://docs.google.com', 'https://*.googleusercontent.com', 'https://cdn.ornek.com']))
  })
  it('gömülü CSV’deki görsel adreslerini kendisi çıkarır', () => {
    const r = profile({
      'data.json': JSON.stringify({ source: { kind: 'file' }, columns: { name: 'Ad', image: 'Görsel' } }),
      'products.csv': 'Ad,Görsel\nKupa,https://img.ornek.com/k.jpg\n'
    })
    expect(r.errors).toEqual([])
    expect(allowedDomains(r.config)).toContain('https://img.ornek.com')
  })
  it('eksik ve hatalı ayarı söyler', () => {
    const errors = (files: Record<string, string>) => profile(files).errors.join(' | ')
    expect(errors({ 'data.json': JSON.stringify({ source: { kind: 'supabase', table: 'urunler' }, columns: { name: 'Ad' } }) })).toMatch(/önce alfred.config.json içinde supabase/)
    expect(errors({ 'data.json': JSON.stringify({ source: { kind: 'airtable', baseId: 'app1', table: 'x', token: 't' }, columns: { name: 'Ad' } }) })).toMatch(/baseId/)
    expect(errors({ 'data.json': JSON.stringify({ source: { kind: 'file' }, columns: {} }) })).toMatch(/products.csv|columns.name/)
    expect(errors({ 'data.json': JSON.stringify({ columns: { isim: 'Ad' } }) })).toMatch(/bilinmeyen alan "isim"/)
    expect(errors({ 'cards.json': JSON.stringify({ cards: [{ component: 'Kart', fields: { name: {} } }] }) })).toMatch(/layer ya da property gerekli/)
    expect(errors({ 'cards.json': JSON.stringify({ cards: [{ component: 'Kart', fields: { name: { layer: 'Ad' } } }] }) })).toMatch(/veri kaynağı yok/)
  })
})
