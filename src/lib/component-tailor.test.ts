import { describe, expect, it } from 'vitest'

import {
  applyVariantEdits,
  BASE_VOCABULARY,
  buildVocabulary,
  layerRole,
  normalizeComponentName,
  normalizePropName,
  suggestPropName,
  tailorFindings,
  type TailorLayer,
  type TailorProp,
  type TailorTarget
} from './component-tailor'

// Vakalar.

function set(name: string, variantNames: string[], extra: Partial<TailorTarget> = {}): TailorTarget {
  const props = new Map<string, string[]>()
  for (const v of variantNames)
    for (const part of v.split(',')) {
      const [k, val] = part.split('=').map((s) => s.trim())
      const list = props.get(k) ?? []
      if (!list.includes(val)) list.push(val)
      props.set(k, list)
    }
  return {
    kind: 'set',
    id: 'S',
    name,
    variants: variantNames.map((n, i) => ({ id: `V${i}`, name: n })),
    props: Array.from(props).map(([k, options]) => ({ key: k, name: k, type: 'VARIANT' as const, options })),
    layers: [],
    ...extra
  }
}

const byId = (findings: ReturnType<typeof tailorFindings>, id: string) => findings.find((f) => f.id === id)

describe('ad biçimi', () => {
  it('ayraç, boşluk, baş harf', () => {
    expect(normalizeComponentName('coupon/default')).toBe('Coupon / Default')
    expect(normalizeComponentName(' Web / PDP / Koleksiyonum')).toBe('Web / PDP / Koleksiyonum')
    expect(normalizeComponentName('Web / Cart / ödeme kolaylıkları card')).toBe('Web / Cart / Ödeme kolaylıkları card')
    expect(normalizeComponentName('Star Group for Everywhere')).toBe('Star Group for Everywhere')
    expect(normalizeComponentName('illustration')).toBe('Illustration')
    expect(normalizeComponentName('ilan kartı')).toBe('İlan kartı')
    expect(normalizeComponentName('↓ Divider')).toBe('Divider')
    expect(normalizeComponentName('_Logo')).toBe('_Logo')
    expect(normalizeComponentName('Icons / iOS')).toBe('Icons / iOS')
  })
  it('property adı', () => {
    expect(normalizePropName('Shipping-options')).toBe('Shipping Options')
    expect(normalizePropName('Full-width-divider')).toBe('Full Width Divider')
    expect(normalizePropName('Size')).toBe('Size')
    expect(normalizePropName('Logged-in')).toBe('Logged In')
  })
})

describe('varyant adı düzenleme', () => {
  it('düşür, yeniden adlandır, değer, sıra; eski adlar takip edilir', () => {
    const names = ['Property 1=PDP, Property 2=On, State=Default, Size=Small']
    const out = applyVariantEdits(names, [
      { drop: ['Property 1'] },
      { rename: { 'Property 2': 'Selected' } },
      { values: { 'Property 2': { On: 'True' } } },
      { values: { State: { Default: 'Enabled' } } },
      { order: ['Property 2', 'Size', 'State'] }
    ])
    expect(out).toEqual(['Selected=True, Size=Small, State=Enabled'])
  })
})

describe('sözlük', () => {
  const vocab = buildVocabulary([
    { setKey: 'a', name: 'Size=Large, State=Hover' },
    { setKey: 'a', name: 'Size=Small, State=Enabled' },
    { setKey: 'b', name: 'Selected=False' },
    { setKey: 'b', name: 'Selected=True' },
    { setKey: 'c', name: 'Property 1=X' }
  ])
  it('set başına bir kez sayılır, Property N alınmaz', () => {
    expect(vocab.props.get('Size')?.sets).toBe(1)
    expect(vocab.props.has('Property 1')).toBe(false)
  })
  it('değerlerden ad', () => {
    expect(suggestPropName(['Small', 'Large'], vocab, new Set())).toBe('Size')
    expect(suggestPropName(['On', 'Off'], vocab, new Set())).toBe('Selected')
    expect(suggestPropName(['Ürün Komisyon', 'Adding'], vocab, new Set())).toBeNull()
    expect(suggestPropName(['Small', 'Large'], vocab, new Set(['Size']))).toBeNull()
  })
})

describe('PDP › Web: adın parçası varyanta gömülmüş', () => {
  const t = set('Web', [
    'Property 1=PDP, Property 2=Products Attributes, Property 3=Chip',
    'Property 1=PDP, Property 2=Products Attributes, Property 3=Chip Garanti',
    'Property 1=PDP, Property 2=Products Attributes, Property 3=Chip Garanti 2'
  ])
  const f = tailorFindings(t, BASE_VOCABULARY)
  it('sabit property set adına taşınır, kesin', () => {
    const c = byId(f, 'constant')
    expect(c?.after).toBe('Web / PDP / Products Attributes')
    expect(c?.certain).toBe(true)
    expect(c?.ops).toEqual([
      { op: 'variants', setId: 'S', edit: { drop: ['Property 1', 'Property 2'] } },
      { op: 'rename-node', nodeId: 'S', name: 'Web / PDP / Products Attributes' }
    ])
  })
  it('kalan Property 3 için sözlükte ad yok: yalnızca bildirilir', () => {
    expect(byId(f, 'prop:Property 3')?.after).toBeNull()
  })
  it('kopyadan kalmış değer', () => {
    expect(byId(f, 'value:Property 3:Chip Garanti 2')?.note).toMatch(/kopyadan/)
    expect(byId(f, 'value:Property 3:Chip')).toBeUndefined()
  })
})

describe('Sepette: değişmeyen genel değer ada taşınmaz', () => {
  it('Select=[True] düşer, ad aynı kalır', () => {
    const t = set('Mobile / Cart / Product Card', [
      'Variant=1. Varyant, Select=True, Active=True',
      'Variant=2. Varyant, Select=True, Active=True'
    ])
    const c = byId(tailorFindings(t, BASE_VOCABULARY), 'constant')
    expect(c?.title).toBe('Değişmeyen property')
    expect(c?.ops).toEqual([{ op: 'variants', setId: 'S', edit: { drop: ['Select', 'Active'] } }])
  })
})

describe('SO: tek varyantlı set', () => {
  it('düz bileşen olur', () => {
    const f = tailorFindings(set('Order Detail', ['Property 1=Default']), BASE_VOCABULARY)
    expect(f[0].ops).toEqual([{ op: 'unwrap', setId: 'S', name: 'Order Detail' }])
  })
  it('varyant dışı property varsa set kalır', () => {
    const t = set('Order Detail', ['Property 1=Default'])
    t.props.push({ key: 'Text#1:0', name: 'Text', type: 'TEXT' })
    expect(byId(tailorFindings(t, BASE_VOCABULARY), 'unwrap')).toBeUndefined()
  })
})

describe('varyant değerleri', () => {
  it('On/Off → Selected + True/False', () => {
    const f = tailorFindings(set('Web / PDP / Tabs / Tab', ['Property 1=On', 'Property 1=Off']), BASE_VOCABULARY)
    expect(byId(f, 'prop:Property 1')?.after).toBe('Selected')
    const b = byId(f, 'bool:Property 1')
    expect(b?.after).toBe('True · False')
    expect(b?.certain).toBe(true)
  })
  it('Size=[Mobile|Web] → Surface', () => {
    const f = tailorFindings(set('PDP / Magaza Puanı', ['Status=Yesil, Size=Mobile', 'Status=Yesil, Size=Web']), BASE_VOCABULARY)
    const s = byId(f, 'surface:Size')
    expect(s?.after).toBe('Surface = Small Devices · Desktop')
    expect(s?.ops[0]).toEqual({
      op: 'variants',
      setId: 'S',
      edit: { values: { Size: { Mobile: 'Small Devices', Web: 'Desktop' } }, rename: { Size: 'Surface' } }
    })
  })
  it('True/False/Disabled karışımı bildirilir', () => {
    const f = tailorFindings(set('Store Cards', ['Same-shipping=True', 'Same-shipping=False', 'Same-shipping=Disabled']), BASE_VOCABULARY)
    expect(byId(f, 'propname:Same-shipping')?.after).toBe('Same Shipping')
    expect(byId(f, 'boolmix:Same-shipping')?.after).toBeNull()
  })
  it('dinlenme hâli: Default kesin, Active/Passive öneri', () => {
    const a = tailorFindings(set('Boxes', ['State=Default', 'State=Error']), BASE_VOCABULARY)
    expect(byId(a, 'state:State')?.certain).toBe(true)
    const b = tailorFindings(set('Kuponlar', ['Selected=False, State=Active', 'Selected=False, State=Passive', 'Selected=True, State=Active']), BASE_VOCABULARY)
    expect(byId(b, 'state:State')?.after).toBe('Enabled · Disabled')
    expect(byId(b, 'state:State')?.certain).toBe(false)
  })
  it('küçük harfli değer', () => {
    const f = tailorFindings(set('Category Search', ['State=Default', 'Mode=writing', 'Mode=dropdown'].slice(1)), BASE_VOCABULARY)
    expect(byId(f, 'case:Mode')?.after).toBe('Writing · Dropdown')
  })
  it('Size State’ten önce', () => {
    const f = tailorFindings(
      set('Chip', ['State=Enabled, Size=Small', 'State=Hover, Size=Small', 'State=Enabled, Size=Large', 'State=Hover, Size=Large']),
      BASE_VOCABULARY
    )
    expect(byId(f, 'order')?.after).toBe('Size, State')
  })
})

describe('Checkout › Kuponlar: eksik varyant', () => {
  const t = set('Kuponlar', ['Selected=False, State=Active', 'Selected=False, State=Passive', 'Selected=True, State=Active'])
  const m = byId(tailorFindings(t, BASE_VOCABULARY), 'missing:0')
  it('öneri, en yakın kardeşin kopyası', () => {
    expect(m?.after).toBe('Selected=True, State=Passive')
    expect(m?.certain).toBe(false)
    expect(m?.ops).toEqual([{ op: 'add-variant', setId: 'S', sourceId: 'V2', name: 'Selected=True, State=Passive' }])
  })
  it('büyük ya da seyrek matriste sorulmaz', () => {
    const sparse = set('Arrows', ['A=1, B=1', 'A=2, B=2', 'A=3, B=3'])
    expect(tailorFindings(sparse, BASE_VOCABULARY).some((f) => f.id.startsWith('missing'))).toBe(false)
  })
})

describe('varyant dışı property adları', () => {
  const layer = (id: string, first: boolean, last: boolean, name = 'Icon') => ({ id, name, first, last })
  it('👁 Icon 1 / 2 → Leading / Trailing, Text1 → Text, Swap eşi', () => {
    const t = set('Chip', ['Type=Chip', 'Type=Garanti'])
    const extra: TailorProp[] = [
      { key: '👁 Icon 2#1:3', name: '👁 Icon 2', type: 'BOOLEAN', layer: layer('L2', false, true) },
      { key: '👁 Icon 1#1:2', name: '👁 Icon 1', type: 'BOOLEAN', layer: layer('L1', true, false) },
      { key: 'Text1#1:0', name: 'Text1', type: 'TEXT', layer: { id: 'T1', name: 'Label', first: false, last: false } },
      { key: 'Text2#1:1', name: 'Text2', type: 'TEXT', layer: { id: 'T2', name: 'Garanti', first: false, last: true, characters: '2 Yıl' } },
      { key: '↳ Icon1#1:4', name: '↳ Icon1', type: 'INSTANCE_SWAP', layer: layer('L1', true, false) }
    ]
    t.props.push(...extra)
    const f = tailorFindings(t, BASE_VOCABULARY)
    const sure = byId(f, 'props')
    const pairs = [{ before: sure?.before, after: sure?.after }, ...(sure?.extra ?? [])]
    expect(pairs).toEqual(
      expect.arrayContaining([
        { before: '👁 Icon 1', after: 'Leading' },
        { before: '👁 Icon 2', after: 'Trailing' },
        { before: 'Text1', after: 'Text' },
        { before: '↳ Icon1', after: 'Swap Leading' }
      ])
    )
    expect(byId(f, 'props-guess')?.after).toBe('Garanti Text')
  })
  it('Show Icon / 👁 Onaylı Satıcı temizlenir', () => {
    const t = set('Box', ['Type=A', 'Type=B'])
    t.props.push({ key: '👁 Onaylı Satıcı#1:0', name: '👁 Onaylı Satıcı', type: 'BOOLEAN' })
    expect(byId(tailorFindings(t, BASE_VOCABULARY), 'props')?.after).toBe('Onaylı Satıcı')
  })
})

describe('katmanlar', () => {
  const base: TailorLayer = {
    ids: ['a'],
    path: 'Frame 1',
    name: 'Frame 1',
    type: 'FRAME',
    childTypes: [],
    iconChild: false,
    index: 0,
    siblings: 1,
    parentHorizontal: false,
    fillsParent: false,
    thin: false
  }
  it('rol yapıdan', () => {
    expect(layerRole({ ...base, childTypes: ['TEXT'] })).toBe('Label')
    expect(layerRole({ ...base, childTypes: ['INSTANCE', 'TEXT'], iconChild: true, parentHorizontal: true, siblings: 2 })).toBe('Leading')
    expect(layerRole({ ...base, childTypes: ['INSTANCE', 'TEXT'], iconChild: true, parentHorizontal: true, siblings: 3, index: 2 })).toBe('Trailing')
    expect(layerRole({ ...base, childTypes: ['FRAME', 'TEXT'] })).toBe('Content')
    expect(layerRole({ ...base, type: 'RECTANGLE', fillsParent: true, siblings: 3 })).toBe('Background')
    expect(layerRole({ ...base, type: 'VECTOR', thin: true })).toBe('Divider')
    expect(layerRole({ ...base, type: 'RECTANGLE' })).toBeNull()
  })
  it('adsız katman grubu ve metin adı', () => {
    const t = set('Kuponlar', ['State=Enabled', 'State=Disabled'], {
      layers: [
        { ...base, ids: ['f1', 'f2'], name: 'Frame 61', childTypes: ['TEXT'] },
        { ...base, ids: ['t1', 't2'], path: 'Frame 61/Uygula', name: 'Uygula', type: 'TEXT', texts: ['Uygula', 'Uygulandı'] },
        { ...base, ids: ['t3'], path: 'Title', name: 'Title', type: 'TEXT', texts: ['Kuponlar'] }
      ]
    })
    const f = tailorFindings(t, BASE_VOCABULARY)
    expect(byId(f, 'layers')?.ops).toEqual([
      { op: 'rename-node', nodeId: 'f1', name: 'Label' },
      { op: 'rename-node', nodeId: 'f2', name: 'Label' }
    ])
    const tl = byId(f, 'text-layers')
    expect(tl?.before).toBe('Uygula')
    expect(tl?.count).toBeUndefined()
  })
})

describe('SO: / adlı tekiller → set', () => {
  const group = ['Tag/Small/False/Off', 'Tag/Small/False/On', 'Tag/Medium/True/On', 'Tag/Medium/True/Off'].map((name, i) => ({ id: `C${i}`, name }))
  const t: TailorTarget = { kind: 'component', id: 'C0', name: group[0].name, variants: [], props: [], layers: [], slashGroup: group }
  const [m] = tailorFindings(t, BASE_VOCABULARY)
  it('ortak baş set adı, segmentler property', () => {
    expect(m.id).toBe('merge')
    const op = m.ops[0]
    expect(op.op).toBe('merge')
    if (op.op !== 'merge') return
    expect(op.setName).toBe('Tag')
    expect(op.variantNames[0]).toBe('Size=Small, Selected=False, Property 3=False')
    expect(m.note).toMatch(/sonra sen adlandır/)
  })
  it('Text Button/Large…ExtraSmall → Size', () => {
    const g = ['Text Button/Large', 'Text Button/Medium', 'Text Button/Small', 'Text Button/ExtraSmall'].map((name, i) => ({ id: `C${i}`, name }))
    const [f] = tailorFindings({ kind: 'component', id: 'C0', name: g[0].name, variants: [], props: [], layers: [], slashGroup: g }, BASE_VOCABULARY)
    expect(f.id).toBe('merge')
    expect(f.after).toBe('Text Button · Size')
  })
  it('PDP organizmaları (Web / PDP / Image, Product Info) birleştirilmez', () => {
    const g = ['Web / PDP / Product Info', 'Web / PDP / Image', 'Web / PDP / Mağaza'].map((name, i) => ({ id: `C${i}`, name }))
    const f = tailorFindings({ kind: 'component', id: 'C0', name: g[0].name, variants: [], props: [], layers: [], slashGroup: g }, BASE_VOCABULARY)
    expect(f.some((x) => x.id === 'merge')).toBe(false)
  })
})
