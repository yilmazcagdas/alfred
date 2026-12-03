// Veri Giriş Uzmanı · ürün kartları: main tarafı. Hangi bileşenin kart olduğu ve hangi verinin nereye yazılacağı
// şirketin kart eşlemesinden gelir (company/cards.json, saf mantık src/lib/card-map.ts). Yalnızca seçim.
// "Kartı tanıt": eşlemesi olmayan kartın katmanlarını ve özelliklerini kurulumu yapan yapay zekâ için metne döker.

import { config } from '../config'
import { cardWrites, isImageUrl, mappingFor, sameLayerName, truthy, variantOption, type CardWrite } from '../lib/card-map'
import type { Product } from '../lib/products'
import type { CardFillResult, CardsScanResult } from '../types'
import { readingOrder } from './dates'
import { imageHash } from './fakedata'
import { propertyOwner } from './prices'
import { currentScope, locationOf } from './text'
import type { Job } from './work'

/** Kopyanın ana bileşen adı: varyant setindeyse setin adı. */
async function componentName(instance: InstanceNode): Promise<string | null> {
  const main = await instance.getMainComponentAsync()
  if (main === null) return null
  return main.parent?.type === 'COMPONENT_SET' ? main.parent.name : main.name
}

export async function scanCards(job: Job): Promise<CardsScanResult> {
  const scope = currentScope()
  if (scope.kind === 'page') return { cards: [], unmapped: null }
  const mappings = config().cards
  const found: InstanceNode[] = []
  const names = new Map<string, string>()
  const visit = async (node: SceneNode): Promise<void> => {
    if (node.type === 'INSTANCE') {
      const name = await componentName(node)
      if (name !== null && mappingFor(name, mappings) !== null) {
        found.push(node)
        names.set(node.id, name)
        return // kartın içindeki kartlar ayrı sayılmaz
      }
    }
    if ('children' in node) for (const c of node.children) if (c.visible) await visit(c)
    await job.tick()
  }
  for (const root of scope.roots) await visit(root)

  // Tek bir bileşen kopyası seçili ve kart değilse: "Kartı tanıt" önerilir.
  let unmapped: CardsScanResult['unmapped'] = null
  if (found.length === 0 && scope.roots.length === 1) {
    const instance = nearestInstance(scope.roots[0])
    if (instance !== null) unmapped = { id: instance.id, name: (await componentName(instance)) ?? instance.name }
  }
  const cards = readingOrder(found).map((c) => ({ id: c.id, name: names.get(c.id) ?? c.name, location: locationOf(c) }))
  return { cards, unmapped }
}

function nearestInstance(node: BaseNode): InstanceNode | null {
  for (let n: BaseNode | null = node; n !== null && n.type !== 'PAGE'; n = n.parent) if (n.type === 'INSTANCE') return n
  return null
}

// ---------- Doldurma ----------

/** Kartın içinde adı tutan katmanlar (kartın kendisi dahil değil), ağaç sırasıyla. */
function layersNamed(card: InstanceNode, name: string): SceneNode[] {
  return card.findAll((n) => sameLayerName(n.name, name))
}

/** Metni yazar; metin bir bileşen özelliğine bağlıysa özellikten (kopyada doğrudan yazmak bağı koparır). */
async function writeText(node: TextNode, value: string): Promise<void> {
  if (node.characters === value) return
  if (node.hasMissingFont) throw new Error('fontu bu bilgisayarda yok')
  const fonts = node.characters.length > 0 ? node.getRangeAllFontNames(0, node.characters.length) : node.fontName === figma.mixed ? [] : [node.fontName]
  await Promise.all(fonts.map((f) => figma.loadFontAsync(f)))
  const ref = node.componentPropertyReferences?.characters
  const owner = ref === undefined ? null : propertyOwner(node, ref)
  if (owner !== null && ref !== undefined) owner.setProperties({ [ref]: value })
  else node.characters = value
}

async function writeLayer(card: InstanceNode, w: CardWrite & { layer: string }): Promise<string | null> {
  const nodes = layersNamed(card, w.layer)
  if (nodes.length === 0) return `"${w.layer}" katmanı kartta yok`
  const image = isImageUrl(w.value)
  // Aynı adlı birden çok katman varsa: görsel için metin olmayan, metin için metin katmanı tercih edilir.
  const node = nodes.find((n) => (image ? n.type !== 'TEXT' : n.type === 'TEXT')) ?? nodes[0]
  if (w.hide) {
    node.visible = false
    return null
  }
  if (w.show) node.visible = true
  if (w.value === '') return null
  if (node.type === 'TEXT') {
    await writeText(node, w.value)
    return null
  }
  if (image && 'fills' in node) {
    ;(node as GeometryMixin).fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: await imageHash(w.value) }]
    return null
  }
  // Katman bir kap ya da kopyaysa içindeki ilk görünür metne yazılır ("Price" kopyası içindeki yazı).
  const text = 'findOne' in node ? (node.findOne((n) => n.type === 'TEXT' && n.visible) as TextNode | null) : null
  if (text === null) return `"${w.layer}" katmanına ${image ? 'görsel' : 'yazı'} yazılamıyor`
  await writeText(text, w.value)
  return null
}

/** Özellik kartın kendisinde ya da içindeki kopyalardan birinde: önce kart, sonra ağaç sırası. */
function propertyHolder(card: InstanceNode, name: string): { instance: InstanceNode; key: string } | null {
  const candidates = [card, ...(card.findAllWithCriteria({ types: ['INSTANCE'] }) as InstanceNode[])]
  for (const instance of candidates) {
    let props: InstanceNode['componentProperties']
    try {
      props = instance.componentProperties
    } catch {
      continue
    }
    const key = Object.keys(props).find((k) => sameLayerName(k, name))
    if (key !== undefined) return { instance, key }
  }
  return null
}

async function variantOptions(instance: InstanceNode, key: string): Promise<string[]> {
  const main = await instance.getMainComponentAsync()
  const set = main?.parent?.type === 'COMPONENT_SET' ? main.parent : null
  return set?.componentPropertyDefinitions[key]?.variantOptions ?? []
}

async function writeProperty(card: InstanceNode, w: CardWrite & { property: string }): Promise<string | null> {
  const holder = propertyHolder(card, w.property)
  if (holder === null) return `"${w.property}" özelliği kartta yok`
  const { instance, key } = holder
  const prop = instance.componentProperties[key]
  switch (prop.type) {
    case 'BOOLEAN':
      instance.setProperties({ [key]: w.hide ? false : truthy(w.value) })
      return null
    case 'TEXT':
      if (w.value !== '') instance.setProperties({ [key]: w.value })
      return null
    case 'VARIANT': {
      if (w.value === '') return null
      const options = await variantOptions(instance, key)
      const option = variantOption(options, w.value)
      if (option === undefined) return `"${w.property}" özelliğinde "${w.value}" seçeneği yok`
      instance.setProperties({ [key]: option })
      return null
    }
    default:
      return `"${w.property}" özelliğine veri yazılamaz (${prop.type})`
  }
}

/** Kartları atanan ürünlerle doldurur. Geri alma adımını çağıran kapatır (alanlarla birlikte tek ⌘Z). */
export async function fillCards(assignments: { cardId: string; product: Product }[]): Promise<CardFillResult[]> {
  const mappings = config().cards
  const results: CardFillResult[] = []
  for (const { cardId, product } of assignments) {
    const node = await figma.getNodeByIdAsync(cardId)
    const result: CardFillResult = { cardId, location: '', productName: product.name, ok: false, issues: [] }
    results.push(result)
    if (node === null || node.type !== 'INSTANCE') {
      result.issues.push('Kart bulunamadı, silinmiş olabilir.')
      continue
    }
    result.location = locationOf(node)
    const name = await componentName(node)
    const mapping = name === null ? null : mappingFor(name, mappings)
    if (mapping === null) {
      result.issues.push('Kart eşlemesi bulunamadı; bileşenin adı değişmiş olabilir.')
      continue
    }
    // Varyant ve aç/kapa önce: varyant değişince içteki katmanlar yenilenir, metinler ondan sonra yazılır.
    const writes = cardWrites(mapping, product)
    const ordered = [...writes.filter((w) => w.property !== undefined), ...writes.filter((w) => w.property === undefined)]
    let wrote = 0
    for (const w of ordered) {
      try {
        const issue = w.property !== undefined ? await writeProperty(node, { ...w, property: w.property }) : w.layer !== undefined ? await writeLayer(node, { ...w, layer: w.layer }) : null
        if (issue === null) wrote++
        else result.issues.push(issue)
      } catch (error) {
        result.issues.push(`${w.property ?? w.layer}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    result.ok = wrote > 0
  }
  return results
}

// ---------- Kartı tanıt ----------

const MAX_LAYERS = 150

/**
 * Seçili kartın (ya da seçimi içeren ilk bileşen kopyasının) özelliklerini ve katmanlarını metin olarak verir.
 * Kurulumu yapan yapay zekâ bundan company/cards.json eşlemesini yazar (setup/tarifler/veri-giris.md).
 */
export async function describeCard(): Promise<{ text: string; name: string } | { error: string }> {
  const selected = figma.currentPage.selection
  if (selected.length !== 1) return { error: 'Tanıtmak için tek bir kart seç.' }
  const card = nearestInstance(selected[0])
  if (card === null) return { error: 'Seçim bir bileşen kopyası değil. Kartın kopyasını seç.' }
  const name = (await componentName(card)) ?? card.name

  const properties: { name: string; type: string; value: string; options?: string[] }[] = []
  const holders = [card, ...(card.findAllWithCriteria({ types: ['INSTANCE'] }) as InstanceNode[])].slice(0, 40)
  for (const instance of holders) {
    let props: InstanceNode['componentProperties']
    try {
      props = instance.componentProperties
    } catch {
      continue
    }
    for (const [key, p] of Object.entries(props)) {
      const clean = key.replace(/#[^#]*$/, '')
      if (properties.some((x) => x.name === clean)) continue
      if (p.type === 'INSTANCE_SWAP') continue
      const options = p.type === 'VARIANT' ? await variantOptions(instance, key) : undefined
      properties.push({ name: clean, type: p.type, value: String(p.value), ...(options && options.length > 0 ? { options } : {}) })
    }
  }

  const layers: { path: string; type: string; text?: string; image?: true; hidden?: true }[] = []
  const walk = (node: SceneNode, path: string[]) => {
    if (layers.length >= MAX_LAYERS) return
    const here = [...path, node.name]
    if (node !== card) {
      const entry: (typeof layers)[number] = { path: here.slice(1).join(' / '), type: node.type }
      if (node.type === 'TEXT') entry.text = node.characters.slice(0, 60)
      if ('fills' in node && node.fills !== figma.mixed && node.fills.some((f) => f.type === 'IMAGE')) entry.image = true
      if (!node.visible) entry.hidden = true
      layers.push(entry)
    }
    if ('children' in node) for (const c of node.children) walk(c, here)
  }
  walk(card, [])

  const text = [
    'Alfred · Kartı tanıt',
    'Bu metni Alfred kurulumunu yapan yapay zekâya ver. O, setup/tarifler/veri-giris.md adımlarıyla company/cards.json eşlemesini yazar.',
    '',
    JSON.stringify({ component: name, properties, layers, truncated: layers.length >= MAX_LAYERS }, null, 2)
  ].join('\n')
  return { text, name }
}
