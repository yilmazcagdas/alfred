import { isProductCardSetName } from './lib/names'
import { isLibraryFile } from './notify/libraries'
import { countDates } from './scan/dates'
import { collectVisibleText, screenOf } from './scan/text'
import type { Job } from './scan/work'
import type { SelectionContext, SelectionSummary } from './types'

/** Instance'ın bağlı olduğu setin (yoksa bileşenin) adı. dynamic-page için async okunur. */
export async function getComponentSetName(instance: InstanceNode): Promise<string | null> {
  const main = await instance.getMainComponentAsync()
  if (main === null) return null
  return main.parent?.type === 'COMPONENT_SET' ? main.parent.name : main.name
}

async function isProductCard(node: SceneNode): Promise<boolean> {
  if (node.type !== 'INSTANCE') return false
  const setName = await getComponentSetName(node)
  return setName !== null && isProductCardSetName(setName)
}

/** Ana bileşeni aynı anda sorulan instance sayısı. Tek tek beklemek büyük seçimde saniyeler sürüyordu. */
const BATCH = 64

/**
 * Seçimdeki ürün kartları. Kartın içinden bir parça seçiliyse üstteki karta çıkılır;
 * seçimin altındaki kartlar da bulunur. Kart içindeki kartlara inilmez.
 *
 * Hız: instance'lar Figma'nın kendi aramasıyla (findAllWithCriteria) toplanır, ana bileşenleri
 * gruplar hâlinde paralel sorulur. Bulunan bir kartın içindeki instance'lar hiç sorulmaz.
 */
export async function findProductCards(nodes: readonly SceneNode[], job: Job): Promise<InstanceNode[]> {
  const cards = new Map<string, InstanceNode>()
  const candidates: InstanceNode[] = []
  for (const node of nodes) {
    let ancestor: BaseNode | null = node.parent
    let foundAbove = false
    while (ancestor !== null && ancestor.type !== 'PAGE') {
      if (ancestor.type === 'INSTANCE' && (await isProductCard(ancestor))) {
        cards.set(ancestor.id, ancestor)
        foundAbove = true
        break
      }
      ancestor = ancestor.parent
    }
    if (foundAbove) continue
    if (node.type === 'INSTANCE') candidates.push(node)
    if ('children' in node) {
      for (const child of node.children) {
        if (child.type === 'INSTANCE') candidates.push(child)
        if ('findAllWithCriteria' in child) candidates.push(...child.findAllWithCriteria({ types: ['INSTANCE'] }))
        await job.tick()
      }
    }
  }

  const isCard = new Map<string, boolean>()
  /** Bulunmuş bir kartın içinde mi (kart içindeki kartlara inilmez). */
  const insideCard = (node: BaseNode): boolean => {
    let current = node.parent
    while (current !== null && current.type !== 'PAGE') {
      if (isCard.get(current.id) === true) return true
      current = current.parent
    }
    return false
  }
  let i = 0
  while (i < candidates.length) {
    const batch: InstanceNode[] = []
    while (i < candidates.length && batch.length < BATCH) {
      const c = candidates[i++]
      if (!isCard.has(c.id) && !insideCard(c)) batch.push(c)
    }
    const names = await Promise.all(batch.map((c) => getComponentSetName(c)))
    batch.forEach((c, j) => {
      const name = names[j]
      isCard.set(c.id, name !== null && isProductCardSetName(name))
    })
    await job.tick()
  }
  // Aynı gruptaki iç içe kartlar: yalnızca dıştaki sayılır.
  for (const c of candidates) {
    if (isCard.get(c.id) === true && !insideCard(c)) cards.set(c.id, c)
  }
  return Array.from(cards.values())
}

function isComponentPart(node: SceneNode): boolean {
  if (node.id.startsWith('I')) return true
  let current: BaseNode | null = node.parent
  while (current !== null && current.type !== 'PAGE') {
    if (current.type === 'INSTANCE') return true
    current = current.parent
  }
  return false
}

function nearestSection(node: BaseNode): SectionNode | null {
  let current: BaseNode | null = node.parent
  while (current !== null && current.type !== 'PAGE') {
    if (current.type === 'SECTION') return current as SectionNode
    current = current.parent
  }
  return null
}

/**
 * Bileşen Terzisi: seçilen katmanı içeren yerel bileşen. Varyant ya da içindeki katman → set; settesiz bileşen →
 * kendisi. Kopyanın (INSTANCE) içi ya da bileşen dışı → null.
 */
export function tailorRootOf(node: BaseNode): ComponentSetNode | ComponentNode | null {
  for (let n: BaseNode | null = node; n !== null && n.type !== 'PAGE'; n = n.parent) {
    if (n.type === 'INSTANCE') return null
    if (n.type === 'COMPONENT_SET') return n
    if (n.type === 'COMPONENT') return n.parent?.type === 'COMPONENT_SET' ? (n.parent as ComponentSetNode) : n
  }
  return null
}

/** Seçim Terzi'ye uygun mu: tek bir bileşen/set, ya da hepsi `/` adlı tekil bileşen (birleştirme). */
export function isTailorSelection(selection: readonly SceneNode[]): boolean {
  if (selection.length === 0) return false
  const roots = selection.map(tailorRootOf)
  if (roots.some((r) => r === null)) return false
  const ids = new Set(roots.map((r) => (r as BaseNode).id))
  if (ids.size === 1) return true
  return roots.every((r) => r !== null && r.type === 'COMPONENT' && r.name.includes('/'))
}

type TopKind = 'screens' | 'components' | 'mainComponents'

/** Sayfada/section'da duran üst düğümün türü: frame ekrandır, instance bileşendir. */
function topKind(node: BaseNode): TopKind {
  if (node.type === 'INSTANCE') return 'components'
  if (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') return 'mainComponents'
  return 'screens'
}

export function describeSelection(nodes: readonly SceneNode[]): SelectionContext {
  const sections = new Map<string, string>()
  const tops: Record<TopKind, Map<string, string>> = {
    screens: new Map(),
    components: new Map(),
    mainComponents: new Map()
  }
  const layers = new Map<string, string>()
  for (const node of nodes) {
    if (node.type === 'SECTION') {
      sections.set(node.id, node.name)
      continue
    }
    const top = screenOf(node)
    if (top !== null) tops[topKind(top)].set(top.id, top.name)
    if (top === null || top.id !== node.id) layers.set(node.id, node.name)
    const section = nearestSection(node)
    if (section !== null) sections.set(section.id, section.name)
  }
  return {
    sections: Array.from(sections.values()),
    screens: Array.from(tops.screens.values()),
    components: Array.from(tops.components.values()),
    mainComponents: Array.from(tops.mainComponents.values()),
    layers: Array.from(layers.values())
  }
}

/**
 * Hemen gönderilen özet: yalnızca seçimin kendisi ve atalarına bakar, alt ağacı taramaz.
 * Seçim kartı ve Akışları diz bununla anında güncellenir. Seçim varsa sayılar (`pending`) sonra gelir.
 * Seçim yoksa sayfa taranmaz: büyük dosyada Figma'yı kilitler. Tüm sayfa, araç açılınca taranır.
 */
export function quickSummary(): SelectionSummary {
  const selection = figma.currentPage.selection
  const pageName = figma.currentPage.name
  if (selection.length === 0) {
    return {
      context: null,
      pageName,
      selectedCount: 0,
      pending: false,
      productCardCount: 0,
      textLayerCount: 0,
      pastDateCount: 0,
      dateCount: 0,
      isComponentPart: false,
      flowsAllowed: true,
      tailorTarget: false,
      libraryFile: isLibraryFile()
    }
  }
  const componentPart = selection.some(isComponentPart)
  return {
    context: describeSelection(selection),
    pageName,
    selectedCount: selection.length,
    pending: true,
    productCardCount: 0,
    textLayerCount: 0,
    pastDateCount: 0,
    dateCount: 0,
    isComponentPart: componentPart,
    tailorTarget: isTailorSelection(selection),
    libraryFile: isLibraryFile(),
    flowsAllowed:
      !componentPart &&
      selection.every((n) => n.type === 'SECTION' || (n.type === 'FRAME' && n.parent?.type === 'SECTION'))
  }
}

/** Seçimin sayıları: metin, tarih, Product Card. Parça parça yürür, yeni seçim gelince iptal olur. */
export async function fullSummary(job: Job): Promise<SelectionSummary> {
  const quick = quickSummary()
  if (!quick.pending) return quick
  const selection = figma.currentPage.selection
  const texts = await collectVisibleText(selection, job)
  const { all: dateCount, past: pastDateCount } = await countDates(texts, job)
  const productCardCount = (await findProductCards(selection, job)).length
  return { ...quick, pending: false, textLayerCount: texts.length, dateCount, pastDateCount, productCardCount }
}
