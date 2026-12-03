import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { normalizeRow } from '../lib/products'
import { describeCard, fillCards } from './cards'

// Figma düğümlerinin kart doldurmanın kullandığı kadarlık taklidi.
type Fake = Record<string, any>
const FONT = { family: 'Inter', style: 'Regular' }

function text(name: string, characters: string): Fake {
  return { type: 'TEXT', name, characters, visible: true, hasMissingFont: false, fontName: FONT, getRangeAllFontNames: () => [FONT] }
}
function rect(name: string): Fake {
  return { type: 'RECTANGLE', name, visible: true, fills: [] }
}
function frame(name: string, children: Fake[]): Fake {
  const node: Fake = { type: 'FRAME', name, visible: true, children, fills: [] }
  return node
}
function link(node: Fake, parent: Fake | null) {
  node.parent = parent
  for (const c of node.children ?? []) link(c, node)
}
function descendants(node: Fake): Fake[] {
  return (node.children ?? []).flatMap((c: Fake) => [c, ...descendants(c)])
}

function makeCard(): { card: Fake; byName: (n: string) => Fake } {
  const props: Record<string, { type: string; value: string | boolean }> = {
    'Puan#1:2': { type: 'VARIANT', value: '4' },
    'Ücretsiz Kargo#3:4': { type: 'BOOLEAN', value: false }
  }
  const card: Fake = {
    type: 'INSTANCE',
    id: 'card1',
    name: 'Ürün Kartı',
    visible: true,
    children: [
      rect('Görsel'),
      text('Ürün Adı', 'Product Name'),
      text('Satıcı', 'Seller'),
      frame('Fiyatlar', [text('Fiyat', '0 TL'), text('Eski Fiyat', '0 TL')]),
      text('Yorum Sayısı', '(0)')
    ],
    componentProperties: props,
    setProperties(p: Record<string, unknown>) {
      for (const [k, v] of Object.entries(p)) props[k] = { ...props[k], value: v as string | boolean }
    },
    findAll(fn: (n: Fake) => boolean) {
      return descendants(card).filter(fn)
    },
    findOne(fn: (n: Fake) => boolean) {
      return descendants(card).find(fn) ?? null
    },
    findAllWithCriteria({ types }: { types: string[] }) {
      return descendants(card).filter((n) => types.includes(n.type))
    },
    getMainComponentAsync: async () => ({
      name: 'Puan=4',
      parent: { type: 'COMPONENT_SET', name: 'Ürün Kartı', componentPropertyDefinitions: { 'Puan#1:2': { variantOptions: ['4', '4.5', '5'] } } }
    })
  }
  link(card, { type: 'FRAME', name: 'Ekran', parent: { type: 'PAGE' } })
  return { card, byName: (n) => descendants(card).find((x) => x.name === n) }
}

let card: Fake
let byName: (n: string) => Fake

beforeEach(() => {
  ;({ card, byName } = makeCard())
  vi.stubGlobal('figma', {
    mixed: Symbol('mixed'),
    currentPage: { selection: [] as Fake[] },
    getNodeByIdAsync: async (id: string) => (id === 'card1' ? card : null),
    loadFontAsync: async () => undefined,
    createImageAsync: async (url: string) => ({ hash: `hash:${url}` })
  })
})
afterEach(() => vi.unstubAllGlobals())

const columns = { name: 'Ürün Adı', seller: 'Satıcı', price: 'Fiyat', oldPrice: 'Eski Fiyat', image: 'Görsel', imageWide: '', category: 'Kategori', rating: 'Puan', reviewCount: 'Yorum Sayısı' }
const product = (row: Record<string, string>) => normalizeRow(row, columns, 0)!

describe('fillCards (örnek profilin eşlemesi)', () => {
  it('metin, görsel, varyant ve aç/kapa yazılır; indirim yoksa eski fiyat gizlenir', async () => {
    const p = product({ 'Ürün Adı': 'Termos', Satıcı: 'Kamp', Fiyat: '429,90', 'Eski Fiyat': '', Görsel: 'https://cdn.ornek.com/t.jpg', Puan: '4,5', 'Yorum Sayısı': '1.240', Kargo: 'Ücretsiz Kargo' })
    const [r] = await fillCards([{ cardId: 'card1', product: p }])
    expect(r.issues).toEqual([])
    expect(r.ok).toBe(true)
    expect(byName('Ürün Adı').characters).toBe('Termos')
    expect(byName('Satıcı').characters).toBe('Kamp')
    expect(byName('Fiyat').characters).toBe('429,90 TL')
    expect(byName('Eski Fiyat').visible).toBe(false)
    expect(byName('Yorum Sayısı').characters).toBe('(1.240)')
    expect(byName('Görsel').fills).toEqual([{ type: 'IMAGE', scaleMode: 'FILL', imageHash: 'hash:https://cdn.ornek.com/t.jpg' }])
    expect(card.componentProperties['Puan#1:2'].value).toBe('4.5')
    expect(card.componentProperties['Ücretsiz Kargo#3:4'].value).toBe(true)
  })
  it('indirim varsa eski fiyat yeniden görünür', async () => {
    byName('Eski Fiyat').visible = false
    await fillCards([{ cardId: 'card1', product: product({ 'Ürün Adı': 'x', Fiyat: '100', 'Eski Fiyat': '150' }) }])
    expect(byName('Eski Fiyat').visible).toBe(true)
    expect(byName('Eski Fiyat').characters).toBe('150 TL')
  })
  it('olmayan varyant seçeneği ve eksik katman nedeniyle söylenir, gerisi yazılır', async () => {
    byName('Satıcı').name = 'Mağaza'
    const [r] = await fillCards([{ cardId: 'card1', product: product({ 'Ürün Adı': 'y', Satıcı: 'S', Puan: '3' }) }])
    expect(r.ok).toBe(true)
    expect(r.issues).toEqual(expect.arrayContaining(['"Puan" özelliğinde "3" seçeneği yok', '"Satıcı" katmanı kartta yok']))
    expect(byName('Ürün Adı').characters).toBe('y')
  })
  it('silinmiş kart', async () => {
    const [r] = await fillCards([{ cardId: 'yok', product: product({ 'Ürün Adı': 'z' }) }])
    expect(r).toMatchObject({ ok: false, issues: ['Kart bulunamadı, silinmiş olabilir.'] })
  })
})

describe('describeCard', () => {
  it('özellikler (seçenekleriyle) ve katman yolları', async () => {
    ;(globalThis as any).figma.currentPage.selection = [byName('Fiyat')]
    const r = await describeCard()
    if ('error' in r) throw new Error(r.error)
    const body = JSON.parse(r.text.slice(r.text.indexOf('{')))
    expect(body.component).toBe('Ürün Kartı')
    expect(body.properties).toEqual(expect.arrayContaining([{ name: 'Puan', type: 'VARIANT', value: '4', options: ['4', '4.5', '5'] }]))
    expect(body.layers.map((l: { path: string }) => l.path)).toEqual(expect.arrayContaining(['Fiyatlar / Fiyat', 'Görsel']))
  })
  it('seçim yoksa neden', async () => {
    expect(await describeCard()).toEqual({ error: 'Tanıtmak için tek bir kart seç.' })
  })
})
