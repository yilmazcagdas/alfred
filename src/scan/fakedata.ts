// Veri Giriş Uzmanı · diğer alanlar: main tarafı. Tarama salt okuma; uygulama onaylanan alanları yazar (tek ⌘Z).
// Kurallar saf `src/lib/fake-data.ts`'te. Eşlenmiş ürün kartlarının içine dokunulmaz (onları kart doldurma yazar).
// Yalnızca seçim: sayfanın tamamına rastgele veri yazılmasın.

import { todayOf } from '../lib/dates'
import { detectField, fillScreen, isPlaceholderDate, isPlaceholderText, kindFromLabel, placeholderKind, type DetectedField, type FakeKind, type FieldInput } from '../lib/fake-data'
import { isProductCardSetName } from '../lib/names'
import { productPool, type Product } from '../lib/products'
import type { DateEdit, FakeApplyResult, FakeImageField, FakeScanResult, FakeTextField } from '../types'
import { applyPrices } from './prices'
import { readingOrder } from './dates'
import { collectVisibleText, currentScope, locationOf, screenOf, visibilityChecker } from './text'
import type { Job } from './work'

/** Boş görsel yuvası adları. Avatar, logo, ikon ürün fotoğrafı almaz. */
const IMAGE_NAME = /(image|img|photo|görsel|gorsel|resim|fotoğraf|fotograf|picture|thumbnail|product)/i
const NOT_PRODUCT_IMAGE = /(avatar|logo|icon|ikon|profile|profil|banner|bg|background|arka plan)/i

export async function scanFake(job: Job, seed: number, category: string | null, products: readonly Product[]): Promise<FakeScanResult> {
  const scope = currentScope()
  if (scope.kind === 'page') return { scope: 'none', texts: [], images: [] }
  const today = todayOf(new Date())
  const cardCache = new Map<string, boolean>()

  const stores = Array.from(new Set(products.map((p) => p.seller).filter((s) => s !== '')))
  const productNames = products.filter((p) => category === null || p.category === category).map((p) => p.name)
  const categoryNames = Array.from(new Set(products.map((p) => p.category).filter((c) => c !== '')))

  // ---- Metinler ----
  const texts = await collectVisibleText(scope.roots, job)
  const hits: { node: TextNode; field: DetectedField }[] = []
  for (const node of texts) {
    const all = (kind: FakeKind): DetectedField => ({ kind, start: 0, end: node.characters.length })
    const pair = labelledValueKind(node)
    const mark = markedKind(node)
    let field: DetectedField | null
    if (isPlaceholderDate(node.characters)) field = all('placeholder-date')
    else if (pair === 'skip') field = null
    else if (pair !== null) field = all(pair)
    else if (mark !== null) field = all(mark)
    else if (isPlaceholderText(node.characters)) {
      const kind = placeholderKind(node.characters, node.name, headingFor(node))
      field = kind === null ? null : all(kind)
    } else field = detectField(node.characters, node.name, prevLabelOf(node), today)
    if (field !== null && !(await insideProductCard(node, cardCache))) hits.push({ node, field })
    await job.tick()
  }

  // Ekran ekran, okuma sırasında: aynı akışın masaüstü ve mobil ekranı aynı değerleri alır.
  const byNode = new Map(hits.map((h) => [h.node.id, h]))
  const screens = new Map<string, typeof hits>()
  for (const node of readingOrder(hits.map((h) => h.node))) {
    const key = screenOf(node)?.id ?? ''
    const list = screens.get(key) ?? []
    list.push(byNode.get(node.id) as (typeof hits)[number])
    screens.set(key, list)
  }
  const fields: FakeTextField[] = []
  for (const list of Array.from(screens.values())) {
    const inputs: FieldInput[] = list.map((h) => ({ kind: h.field.kind, value: h.node.characters.slice(h.field.start, h.field.end) }))
    const values = fillScreen(inputs, { seed, today, stores, productNames, categories: categoryNames })
    list.forEach((h, i) => {
      const after = values[i]
      const before = inputs[i].value
      // Aynı tohumla zaten doldurulmuşsa (ya da üretilemediyse) satır çıkmaz.
      if (after === null || after === before) return
      fields.push({
        id: `${h.node.id}:${h.field.start}`,
        nodeId: h.node.id,
        kind: h.field.kind,
        location: locationOf(h.node),
        before,
        after,
        edit: { nodeId: h.node.id, expected: h.node.characters, replacements: [{ start: h.field.start, end: h.field.end, text: after }] }
      })
    })
    await job.tick()
  }

  // ---- Boş görseller (ürün verisinde görsel varsa) ----
  const images: FakeImageField[] = []
  const withImage = products.filter((p) => p.image !== '' || p.imageWide !== '')
  if (withImage.length > 0) {
    const slots = await emptyImageSlots(scope.roots, job, cardCache)
    const source = productPool(withImage, category, seed)
    const counters = new Map<string, number>()
    for (const node of readingOrder(slots)) {
      const screen = screenOf(node)?.id ?? ''
      const k = counters.get(screen) ?? 0
      counters.set(screen, k + 1)
      const product = source[k % source.length]
      const wide = node.width > node.height * 1.25
      const url = (wide ? product.imageWide : product.image) || product.image || product.imageWide
      images.push({ id: node.id, nodeId: node.id, location: locationOf(node), url, productName: product.name, hideChildren: hasVisibleChildren(node) })
    }
  }
  return { scope: 'selection', texts: fields, images }
}

/**
 * Alfred'in yer tutucudan doldurduğu katman (ör. "Chip Text" → "klima") artık yer tutucu görünmez; "Başka veri" yine
 * değiştirebilsin diye tür + yazılan metin katmana not edilir. Tasarımcı metni elle değiştirdiyse not geçersiz.
 */
const MARK_KEY = 'alfred.fakeKind'

function markedKind(node: TextNode): FakeKind | null {
  let raw = ''
  try {
    raw = node.getPluginData(MARK_KEY)
  } catch {
    return null
  }
  const bar = raw.indexOf('|')
  if (bar < 0 || raw.slice(bar + 1) !== node.characters) return null
  return raw.slice(0, bar) as FakeKind
}

/**
 * Yer tutucunun ait olduğu alanın başlığı ("Son Aramalarım"): atalara doğru çıkarken her katta, bulunduğu dalın
 * önündeki kardeşlerde ilk gerçek (yer tutucu olmayan, kısa) metin. Ekranın dışına çıkılmaz.
 */
function headingFor(node: SceneNode): string | null {
  let child: SceneNode = node
  for (let depth = 0; depth < 6; depth++) {
    const parent = child.parent
    if (parent === null || parent.type === 'PAGE' || parent.type === 'DOCUMENT' || !('children' in parent)) return null
    const index = parent.children.indexOf(child)
    for (let j = index - 1; j >= 0; j--) {
      const text = firstText(parent.children[j])
      if (text !== null) return text
    }
    if (parent.parent?.type === 'PAGE' || parent.parent?.type === 'SECTION') return null
    child = parent as SceneNode
  }
  return null
}

function firstText(node: SceneNode): string | null {
  if (!node.visible) return null
  const candidates: TextNode[] =
    node.type === 'TEXT' ? [node] : 'findAllWithCriteria' in node ? node.findAllWithCriteria({ types: ['TEXT'] }).slice(0, 3) : []
  for (const t of candidates) {
    const s = t.characters.trim()
    if (t.visible && s.length >= 3 && s.length <= 40 && !isPlaceholderText(s)) return s
  }
  return null
}

function hasVisibleChildren(node: SceneNode): boolean {
  return 'children' in node && node.children.some((c) => c.visible)
}

/** Aynı kaptaki hemen önceki metin katmanı ("Sipariş no:" etiketi ayrı katmansa). */
function prevLabelOf(node: TextNode): string | null {
  const parent = node.parent
  if (parent === null || !('children' in parent)) return null
  const i = parent.children.indexOf(node)
  for (let j = i - 1; j >= 0; j--) {
    const sibling = parent.children[j]
    if (sibling.type === 'TEXT') return sibling.visible ? sibling.characters : null
  }
  return null
}

/**
 * Etiket + değer çifti (katman adları "Label" ve "Value"): değerin alanı etiketten. Etiket tanınmıyor ve değer yer
 * tutucuysa ("Lorem Ipsum") dokunulmaz: başlıktan yanlış alan tahmin edilmesin. Çift değilse null.
 */
function labelledValueKind(node: TextNode): FakeKind | 'skip' | null {
  if (node.name.trim().toLocaleLowerCase('tr') !== 'value' || node.parent === null || !('children' in node.parent)) return null
  const label = node.parent.children.find((c) => c.type === 'TEXT' && c.name.trim().toLocaleLowerCase('tr') === 'label') as TextNode | undefined
  if (label === undefined) return null
  const kind = kindFromLabel(label.characters)
  if (kind !== null) return kind
  return isPlaceholderText(node.characters) ? 'skip' : null
}

/** Atalarından biri eşlenmiş ürün kartı mı. Sonuç kopya kimliğiyle önbellekte. */
export async function insideProductCard(node: BaseNode, cache: Map<string, boolean>): Promise<boolean> {
  let current: BaseNode | null = node.type === 'INSTANCE' ? node : node.parent
  while (current !== null && current.type !== 'PAGE') {
    if (current.type === 'INSTANCE') {
      let card = cache.get(current.id)
      if (card === undefined) {
        const main = await current.getMainComponentAsync()
        const name = main === null ? null : main.parent?.type === 'COMPONENT_SET' ? main.parent.name : main.name
        card = name !== null && isProductCardSetName(name)
        cache.set(current.id, card)
      }
      if (card) return true
    }
    current = current.parent
  }
  return false
}

type Slot = RectangleNode | EllipseNode | FrameNode | InstanceNode

/** Adı görsel olan, görsel dolgusu olmayan katmanlar. İçinde yalnızca yer tutucu ikon olabilir (metin yok). */
async function emptyImageSlots(roots: readonly SceneNode[], job: Job, cardCache: Map<string, boolean>): Promise<Slot[]> {
  const isVisible = visibilityChecker()
  const found = new Map<string, Slot>()
  const consider = (n: SceneNode) => {
    if (n.type !== 'RECTANGLE' && n.type !== 'ELLIPSE' && n.type !== 'FRAME' && n.type !== 'INSTANCE') return
    if (!IMAGE_NAME.test(n.name) || NOT_PRODUCT_IMAGE.test(n.name)) return
    if ('children' in n && n.children.some((c) => c.visible) && n.findOne((c) => c.type === 'TEXT' && c.visible) !== null) return
    if (n.width < 24 || n.height < 24) return
    const fills = n.fills
    if (fills === figma.mixed || fills.some((p) => p.type === 'IMAGE' && p.visible !== false)) return
    if (!isVisible(n)) return
    found.set(n.id, n)
  }
  for (const root of roots) {
    consider(root)
    if ('findAllWithCriteria' in root) for (const n of root.findAllWithCriteria({ types: ['RECTANGLE', 'ELLIPSE', 'FRAME', 'INSTANCE'] })) consider(n)
    await job.tick()
  }
  const slots: Slot[] = []
  for (const slot of Array.from(found.values())) if (!(await insideProductCard(slot, cardCache))) slots.push(slot)
  return slots
}

const imageCache = new Map<string, string>()

/** Adresteki görseli bir kez indirir; aynı oturumda tekrar istenirse önbellekten. */
export async function imageHash(url: string): Promise<string> {
  let hash = imageCache.get(url)
  if (hash === undefined) {
    hash = (await figma.createImageAsync(url)).hash
    imageCache.set(url, hash)
  }
  return hash
}

export async function applyFake(
  edits: DateEdit[],
  images: { nodeId: string; url: string; hideChildren?: boolean }[],
  marks: { nodeId: string; kind: FakeKind }[] = []
): Promise<FakeApplyResult> {
  const result: FakeApplyResult = { updated: 0, skipped: [] }
  // Görseller önce: metinleri yazan applyPrices sonda commitUndo yapar, hepsi tek ⌘Z olur.
  await Promise.all(
    images.map(async (img) => {
      const node = await figma.getNodeByIdAsync(img.nodeId)
      if (node === null || !('fills' in node)) {
        result.skipped.push({ nodeId: img.nodeId, title: img.nodeId, reason: 'Katman bulunamadı, silinmiş olabilir.' })
        return
      }
      try {
        ;(node as GeometryMixin).fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: await imageHash(img.url) }]
        if (img.hideChildren && 'children' in node) for (const c of node.children) c.visible = false
        result.updated += 1
      } catch (error) {
        result.skipped.push({ nodeId: node.id, title: node.name, reason: `Görsel indirilemedi: ${String(error)}` })
      }
    })
  )
  const texts = await applyPrices(edits)
  // Yazılamayan katman işaretlenmez: işaret onu bir sonraki taramada yine alan diye önerirdi.
  const notWritten = new Set(texts.skipped.map((k) => k.nodeId))
  for (const m of marks) {
    if (notWritten.has(m.nodeId)) continue
    const node = await figma.getNodeByIdAsync(m.nodeId)
    if (node === null || node.type !== 'TEXT') continue
    try {
      node.setPluginData(MARK_KEY, `${m.kind}|${node.characters}`)
    } catch {
      // Bileşen kopyasının içinde not yazılamayabilir; o zaman "Başka veri" bu alanı değiştiremez.
    }
  }
  result.updated += texts.updated
  result.skipped.push(...texts.skipped)
  return result
}
