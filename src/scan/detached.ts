// Detach Avcısı: main tarafı. Koparılmış (Detach) sistem bileşenlerini bulur, geri bağlar.
//
// Tarama salt okuma. Kesin bulgu: Figma'nın frame'e yazdığı kaynak (`detachedInfo.componentKey`), sistem
// kütüphanelerinin (sistem, yardımcı kütüphane , bileşen kütüphanesi) yayındaki listesinde varsa. Tahmin: adı bir sistem bileşeniyle
// birebir aynı frame; set'in varyantları yapı imzasıyla karşılaştırılır (`importComponentSetByKeyAsync`, yalnızca
// aday bileşenler için, oturumda bir kez). Kopyaların içine inilmez (kopma kopyanın içinde olmaz), bulunan
// koparılmış frame'in içine de inilmez (en dıştaki yeter). Gizli katmanlar atlanır (OKB Birey'in işi).
//
// Geri bağlama: aynı yere (aynı üst katman, aynı sıra, aynı konum ve boyut) bileşenin kopyası konur, koparılmış
// frame'deki metinler aynı yoldaki metinlere taşınır, görünürlük farkları taşınır, frame silinir. Hepsi tek ⌘Z.
// Renk/görsel gibi elle yapılmış diğer değişiklikler taşınmaz (bilerek: sistemin değerine dönmek amaç).

import { bestVariant, componentNameKey, hasPath, pathKey, shapeSignature, type ShapeNode } from '../lib/detached'
import { SURFACE_PROP, surfaceMismatch } from '../lib/surface'
import { approvedLibraryEntries, type LibraryEntry } from '../notify/libraries'
import type { DetachedFinding, DetachedRelinkResult, DetachedScanResult, SurfaceFinding, TextStyleEdit, TokenEdit, TokenFinding, TypeFinding } from '../types'
import { currentScope, locationOf, screenOf } from './text'
import { applyTokens, scanTokens } from './tokens'
import { applyTextStyles, prefetchSystemStyles } from './typography'
import type { Job } from './work'

const CONCURRENCY = 8

async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await run(items[next++])
    })
  )
}

function toShape(node: SceneNode, depth = 3): ShapeNode {
  const kids = depth > 0 && node.type !== 'INSTANCE' && 'children' in node ? node.children : []
  return { type: node.type, name: node.name, children: kids.map((c) => toShape(c, depth - 1)) }
}

interface Variant {
  key: string
  name: string
  signature: string
  width: number
  height: number
}

/** Bileşenin (set ise tüm varyantlarının) yapı imzaları; oturum boyu. Import edilemezse null. */
const variantCache = new Map<string, Promise<Variant[] | null>>()
function variantsOf(entry: LibraryEntry): Promise<Variant[] | null> {
  let hit = variantCache.get(entry.key)
  if (hit === undefined) {
    hit = (async () => {
      try {
        const comps = entry.isSet
          ? (await figma.importComponentSetByKeyAsync(entry.key)).children.filter(
              (c): c is ComponentNode => c.type === 'COMPONENT'
            )
          : [await figma.importComponentByKeyAsync(entry.key)]
        return comps.map((c) => ({
          key: c.key,
          name: c.name,
          signature: shapeSignature(toShape(c)),
          width: c.width,
          height: c.height
        }))
      } catch {
        return null
      }
    })()
    variantCache.set(entry.key, hit)
  }
  return hit
}

export async function scanDetached(job: Job, progress: (text: string) => void): Promise<DetachedScanResult> {
  const scope = currentScope()
  // Liste indirmesi tarama ile aynı anda yürür.
  const listsRequest = approvedLibraryEntries()
    .then(async (lists) => (lists === null ? null : (await Promise.all(lists.values())).flat()))
    .catch(() => null)

  // sistem token'ları ve metin stilleri de aynı anda inmeye başlar (ilk taramada asıl bekleme bunlar).
  prefetchSystemStyles()
  const started = Date.now()

  const certain: { node: FrameNode; key: string }[] = []
  const named: FrameNode[] = []
  const instances: InstanceNode[] = []
  // Sayfa bir kez gezilir: koparılmış frame'ler token taramasının gezintisinde bulunur.
  // Koparılmış frame'in içi taranmaz (geri bağlanınca değerleri de bileşenin değerine döner).
  const tokens = await scanTokens(job, progress, 'detached', {
    visit: (node) => {
      if (node.type === 'INSTANCE') instances.push(node)
      if (node.type !== 'FRAME') return true
      const info = node.detachedInfo
      if (info !== null && info.type === 'library') {
        certain.push({ node, key: info.componentKey })
        return false
      }
      if (node.name.toLowerCase() !== node.name.toUpperCase()) named.push(node)
      return true
    }
  })
  const scanned = tokens.scannedNodeCount
  const scannedAt = Date.now()

  progress('Sistem bileşenleri okunuyor…')
  const entries = await listsRequest
  await job.tick()
  const byKey = new Map<string, LibraryEntry>()
  const byName = new Map<string, LibraryEntry>()
  for (const e of entries ?? []) {
    byKey.set(e.key, e)
    // Ad eşlemesi: setler ve set'e ait olmayan tek bileşenler (kopyanın varsayılan adı bunlardır).
    if (e.isSet || (e.setKey === undefined && e.setName === undefined)) {
      const k = componentNameKey(e.name)
      if (!byName.has(k)) byName.set(k, e)
    }
  }

  const found: { node: FrameNode; finding: DetachedFinding }[] = []

  // 1. Kesin: Figma'nın yazdığı kaynak.
  await pool(certain, CONCURRENCY, async ({ node, key }) => {
    await job.tick()
    const base = { nodeId: node.id, name: node.name, certain: true, location: locationOf(node) }
    if (entries !== null) {
      const e = byKey.get(key)
      if (e === undefined) return // sistem dışı ya da silinmiş bileşen: kirlenme kontrolünün işi
      found.push({
        node,
        finding: {
          ...base,
          componentName: e.setName ?? e.name,
          variantName: e.setName !== undefined ? e.name : undefined,
          library: e.kind,
          relinkKey: key
        }
      })
      return
    }
    // Bağlantı yok: adı bileşenin kendisinden.
    try {
      const main = await figma.importComponentByKeyAsync(key)
      const set = main.parent?.type === 'COMPONENT_SET' ? main.parent : null
      found.push({
        node,
        finding: {
          ...base,
          componentName: (set ?? main).name,
          variantName: set !== null ? main.name : undefined,
          relinkKey: key
        }
      })
    } catch {
      found.push({ node, finding: { ...base, componentName: '' } })
    }
  })

  // 2. Tahmin: adı bir sistem bileşeniyle aynı.
  const candidates = named
    .map((node) => ({ node, entry: byName.get(componentNameKey(node.name)) }))
    .filter((c): c is { node: FrameNode; entry: LibraryEntry } => c.entry !== undefined)
  if (candidates.length > 0) progress(`Benzer bileşenler karşılaştırılıyor · ${candidates.length} frame`)
  await pool(candidates, CONCURRENCY, async ({ node, entry }) => {
    await job.tick()
    const variants = await variantsOf(entry)
    const target = { signature: shapeSignature(toShape(node)), width: node.width, height: node.height }
    const best = variants === null ? null : bestVariant(target, variants)
    // Tek kelimelik ad ("Header") yapısı da tutmuyorsa sayılmaz.
    if (best === null && !hasPath(node.name)) return
    found.push({
      node,
      finding: {
        nodeId: node.id,
        name: node.name,
        componentName: entry.name,
        variantName: best !== null && entry.isSet ? best.name : undefined,
        library: entry.kind,
        certain: false,
        relinkKey: best?.key,
        location: locationOf(node)
      }
    })
  })

  const box = (n: SceneNode) => n.absoluteBoundingBox ?? { x: Infinity, y: Infinity }
  found.sort((a, b) => {
    if (a.finding.certain !== b.finding.certain) return a.finding.certain ? -1 : 1
    const pa = box(a.node)
    const pb = box(b.node)
    return Math.abs(pa.y - pb.y) > 4 ? pa.y - pb.y : pa.x - pb.x
  })

  // Tahmin edilen (adı tutan) frame'in içindeki değerler ayrıca sayılmaz (bileşene dönünce değerleri de döner).
  const frames = new Set(found.filter((f) => !f.finding.certain).map((f) => f.node.id))
  const insideFound = async (id: string): Promise<boolean> => {
    if (frames.size === 0) return false
    let current: BaseNode | null = (await figma.getNodeByIdAsync(id))?.parent ?? null
    while (current !== null && current.type !== 'PAGE') {
      if (frames.has(current.id)) return true
      current = current.parent
    }
    return false
  }
  console.log(`Alfred · Detach Avcısı: tarama ${scannedAt - started} ms, eşleme ${Date.now() - scannedAt} ms, ${scanned} katman`)
  const values: TokenFinding[] = []
  for (const v of tokens.findings) if (!(await insideFound(v.nodeId))) values.push(v)
  const typography: TypeFinding[] = []
  for (const t of tokens.typography) if (!(await insideFound(t.nodeId))) typography.push(t)

  progress('Bileşenlerin Surface değeri karşılaştırılıyor…')
  const surfaces = await findSurfaces(instances, job)

  return {
    scope: scope.kind,
    scannedNodeCount: scanned,
    findings: found.map((f) => f.finding),
    surfaces,
    values,
    valuesError: tokens.libraryError,
    typography,
    typographyUnavailable: tokens.typographyUnavailable,
    noConnection: entries === null
  }
}

// ---------- Yanlış Surface ----------

function variantOf(node: InstanceNode): Record<string, string> | null {
  try {
    return node.variantProperties
  } catch {
    return null
  }
}

/** Kopyanın durduğu ekranın genişliği; ekran frame değilse (kütüphane bileşeni, set) null. */
function screenWidthOf(node: SceneNode): number | null {
  const screen = screenOf(node)
  return screen !== null && screen.type === 'FRAME' ? screen.width : null
}

/** Bileşen setinde bu Surface değeri var mı; okunamazsa var sayılır. Set id'siyle oturum boyu. */
const surfaceValuesCache = new Map<string, string[] | null>()
async function hasSurfaceValue(node: InstanceNode, value: string): Promise<boolean> {
  try {
    const main = await node.getMainComponentAsync()
    const set = main?.parent
    if (set === null || set === undefined || set.type !== 'COMPONENT_SET') return true
    let values = surfaceValuesCache.get(set.id)
    if (values === undefined) {
      values = set.variantGroupProperties[SURFACE_PROP]?.values ?? null
      surfaceValuesCache.set(set.id, values)
    }
    return values === null || values.includes(value)
  } catch {
    return true
  }
}

/** Ana bileşendeki karşılık katman (kopyadaki sırayla) Surface değeri; bulunamazsa null. */
async function librarySurface(top: InstanceNode, node: SceneNode): Promise<string | null> {
  const path: number[] = []
  let current: BaseNode = node
  while (current !== top) {
    const parent: (BaseNode & ChildrenMixin) | null = current.parent as (BaseNode & ChildrenMixin) | null
    if (parent === null) return null
    path.unshift(parent.children.indexOf(current as SceneNode))
    current = parent
  }
  let counterpart: BaseNode | null = await top.getMainComponentAsync()
  for (const i of path) counterpart = counterpart !== null && 'children' in counterpart ? (counterpart.children[i] ?? null) : null
  return counterpart !== null && counterpart.type === 'INSTANCE' ? variantOf(counterpart)?.[SURFACE_PROP] ?? null : null
}

function visibleUpTo(node: BaseNode, top: BaseNode): boolean {
  let current: BaseNode | null = node
  while (current !== null && current !== top) {
    if ('visible' in current && !current.visible) return false
    current = current.parent
  }
  return true
}

/**
 * Ekranın genişliğine uymayan Surface varyantları. Kopyanın içindeki bileşen yalnızca tasarımcı onun varyantını
 * değiştirdiyse sayılır: kütüphane kendi içinde başka Surface kullanıyorsa (2026-11-09 ölçümü: bileşen kütüphanesi Small Devices
 * Address Selection'ı içinde Desktop Section Title) tasarımcının hatası değildir.
 */
async function findSurfaces(instances: InstanceNode[], job: Job): Promise<SurfaceFinding[]> {
  const out: { node: InstanceNode; finding: SurfaceFinding }[] = []
  const push = (node: InstanceNode, current: string, expected: string, screenWidth: number, inInstance: boolean) =>
    out.push({
      node,
      finding: { nodeId: node.id, name: node.name, current, expected, screenWidth: Math.round(screenWidth), inInstance, location: locationOf(node) }
    })
  for (const top of instances) {
    await job.tick()
    const width = screenWidthOf(top)
    if (width === null) continue
    const variant = variantOf(top)
    const expected = surfaceMismatch(variant, width)
    if (expected !== null && (await hasSurfaceValue(top, expected))) {
      push(top, variant?.[SURFACE_PROP] as string, expected, width, false)
      continue // içi bu kopyayla birlikte düzelir
    }
    for (const o of top.overrides) {
      if (o.id === top.id) continue
      const inner = await figma.getNodeByIdAsync(o.id)
      if (inner === null || inner.type !== 'INSTANCE' || !visibleUpTo(inner, top)) continue
      const innerVariant = variantOf(inner)
      const innerExpected = surfaceMismatch(innerVariant, width)
      if (innerExpected === null) continue
      const current = innerVariant?.[SURFACE_PROP] as string
      if ((await librarySurface(top, inner)) === current) continue
      if (await hasSurfaceValue(inner, innerExpected)) push(inner, current, innerExpected, width, true)
    }
  }
  const box = (n: SceneNode) => n.absoluteBoundingBox ?? { x: Infinity, y: Infinity }
  out.sort((a, b) => {
    const pa = box(a.node)
    const pb = box(b.node)
    return Math.abs(pa.y - pb.y) > 4 ? pa.y - pb.y : pa.x - pb.x
  })
  return out.map((o) => o.finding)
}

async function applySurfaces(
  items: { nodeId: string; value: string }[]
): Promise<{ done: string[]; skipped: { nodeId: string; reason: string }[] }> {
  const done: string[] = []
  const skipped: { nodeId: string; reason: string }[] = []
  for (const item of items) {
    const node = await figma.getNodeByIdAsync(item.nodeId)
    if (node === null || node.removed || node.type !== 'INSTANCE') {
      skipped.push({ nodeId: item.nodeId, reason: 'Katman artık yok ya da değişmiş.' })
      continue
    }
    try {
      node.setProperties({ [SURFACE_PROP]: item.value })
      done.push(item.nodeId)
    } catch (error) {
      skipped.push({ nodeId: item.nodeId, reason: `Varyant değiştirilemedi (${String(error)}).` })
    }
  }
  return { done, skipped }
}

// ---------- Geri bağlama ----------

/** Kökten katmana yol: ad + aynı adlı kardeşler arasındaki sıra. */
function pathOf(node: SceneNode, root: SceneNode): string {
  const steps: { name: string; nth: number }[] = []
  let current: BaseNode = node
  while (current !== root && current.parent !== null) {
    const parent: BaseNode & ChildrenMixin = current.parent as BaseNode & ChildrenMixin
    const same = parent.children.filter((c) => c.name === current.name)
    steps.unshift({ name: current.name, nth: same.indexOf(current as SceneNode) })
    current = parent
  }
  return pathKey(steps)
}

function descendants(root: SceneNode): SceneNode[] {
  return 'findAll' in root ? (root as FrameNode).findAll(() => true) : []
}

/** Metni yazar: içerik bir TEXT property'ye bağlıysa o property'yi taşıyan en yakın kopyadan. */
async function writeText(node: TextNode, value: string): Promise<void> {
  const ref = node.componentPropertyReferences?.characters
  if (ref !== undefined) {
    let current: BaseNode | null = node.parent
    while (current !== null && current.type !== 'PAGE') {
      if (current.type === 'INSTANCE' && ref in current.componentProperties) {
        current.setProperties({ [ref]: value })
        return
      }
      current = current.parent
    }
  }
  if (node.hasMissingFont) throw new Error('font eksik')
  await Promise.all(node.getRangeAllFontNames(0, node.characters.length).map((f) => figma.loadFontAsync(f)))
  node.characters = value
}

async function relinkOne(node: FrameNode, key: string): Promise<{ instance: InstanceNode; lostTexts: number }> {
  const component = await figma.importComponentByKeyAsync(key)
  const parent = node.parent
  if (parent === null || !('insertChild' in parent)) throw new Error('üst katman yok')
  const instance = component.createInstance()
  parent.insertChild(parent.children.indexOf(node), instance)
  instance.name = node.name

  const inAutoLayout = 'layoutMode' in parent && (parent as FrameNode).layoutMode !== 'NONE'
  const attempt = (fn: () => void) => {
    try {
      fn()
    } catch {
      // Bu düğümde geçerli olmayan ayar (ör. auto layout'suz kopyada HUG): atlanır.
    }
  }
  if (inAutoLayout) {
    attempt(() => (instance.layoutPositioning = node.layoutPositioning))
    attempt(() => (instance.layoutSizingHorizontal = node.layoutSizingHorizontal))
    attempt(() => (instance.layoutSizingVertical = node.layoutSizingVertical))
  }
  if (!inAutoLayout || node.layoutPositioning === 'ABSOLUTE') {
    attempt(() => (instance.constraints = node.constraints))
    instance.x = node.x
    instance.y = node.y
  }
  const fixedW = !inAutoLayout || instance.layoutSizingHorizontal === 'FIXED'
  const fixedH = !inAutoLayout || instance.layoutSizingVertical === 'FIXED'
  if ((fixedW && Math.abs(instance.width - node.width) > 0.5) || (fixedH && Math.abs(instance.height - node.height) > 0.5))
    attempt(() => instance.resize(fixedW ? node.width : instance.width, fixedH ? node.height : instance.height))

  // Aynı yoldaki katmanlar: görünürlük ve metin.
  const targets = new Map<string, SceneNode>()
  for (const n of descendants(instance)) targets.set(pathOf(n, instance), n)
  let lostTexts = 0
  for (const source of descendants(node)) {
    const target = targets.get(pathOf(source, node))
    if (target === undefined) {
      if (source.type === 'TEXT' && source.visible && source.characters.trim() !== '') lostTexts++
      continue
    }
    if (target.visible !== source.visible) attempt(() => (target.visible = source.visible))
    if (source.type === 'TEXT' && target.type === 'TEXT' && target.characters !== source.characters) {
      try {
        await writeText(target, source.characters)
      } catch {
        lostTexts++
      }
    }
  }

  node.remove()
  return { instance, lostTexts }
}

export async function relinkDetached(
  items: { nodeId: string; key: string }[],
  texts: TextStyleEdit[] = [],
  values: TokenEdit[] = [],
  surfaces: { nodeId: string; value: string }[] = []
): Promise<{ result: DetachedRelinkResult; instances: InstanceNode[] }> {
  const result: DetachedRelinkResult = {
    done: [],
    skipped: [],
    styled: [],
    styleSkipped: [],
    valuesUpdated: 0,
    valueSkipped: [],
    surfaced: [],
    surfaceSkipped: []
  }
  // Surface önce: geri bağlanacak frame'ler kopya değil, birbirine dokunmaz.
  const surfaced = await applySurfaces(surfaces)
  result.surfaced = surfaced.done
  result.surfaceSkipped = surfaced.skipped
  const instances: InstanceNode[] = []
  for (const item of items) {
    const node = await figma.getNodeByIdAsync(item.nodeId)
    if (node === null || node.removed || node.type !== 'FRAME') {
      result.skipped.push({ nodeId: item.nodeId, reason: 'Katman artık yok ya da değişmiş.' })
      continue
    }
    try {
      const { instance, lostTexts } = await relinkOne(node, item.key)
      instances.push(instance)
      result.done.push({ nodeId: item.nodeId, newId: instance.id, lostTexts })
    } catch (error) {
      result.skipped.push({ nodeId: item.nodeId, reason: `Bileşen getirilemedi (${String(error)}).` })
    }
  }
  // Metin stilleri bileşenlerden sonra: geri bağlanan frame'in içindeki metin artık yok, atlanır.
  const styles = await applyTextStyles(texts)
  result.styled = styles.styled
  result.styleSkipped = styles.skipped
  const bound = await applyTokens(values, false)
  result.valuesUpdated = bound.updated
  result.valueSkipped = bound.skipped
  figma.commitUndo()
  return { result, instances }
}
