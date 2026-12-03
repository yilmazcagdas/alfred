// Karantina: seçimdeki sistem dışı stil, değişken ve bileşen kopyalarını koparır (kural `src/lib/quarantine.ts`).
//
// Yalnızca iş dosyasında ve yalnızca seçimde: tasarımcı frame'i sistem/bileşen kütüphanesi taşımadan önce temizler (kesin kural 2:
// kütüphane dosyasına yazılmaz). Değerler olduğu gibi kalır, yalnızca bağ kopar.
//
// Güvenli taraf (fail-closed): sistem listelerinden biri okunamazsa (bağlantı yok, izin yok, sistem/yardımcı kütüphane ekli değil, istek
// düştü) hiçbir şeye dokunulmaz. Liste eksikken sistem bağı da yabancı sanılıp koparılırdı.
//
// Tarama ve uygulama aynı fonksiyondan geçer (`processNode`): hepsi açıkken ekranın saydığı ile Kopar'ın kopardığı aynı.
// Uygulama üç adım, tek ⌘Z: (1) en dıştaki sistem dışı kopyalar detach, açılanlar için tekrar; (2) bağlar yeniden
// taranıp kimlikle taze okunan katmanlarda koparılır; (3) en sonda sistem dışı koleksiyonların açık modları kaldırılır
// (önce kaldırılsaydı alt katmandaki değişken varsayılan moda döner, koparılınca yanlış değer kalırdı).
// Tasarımcı kutucuklarla türleri seçer; yalnızca seçilen türler koparılır (kalan stilin alanındaki değişkene dokunulmaz).

import {
  isSystemCollection,
  isSystemComponent,
  isSystemStyle,
  isSystemVariable,
  STYLE_GUARDS,
  styleStays,
  type QuarantineKind,
  type SystemLists
} from '../lib/quarantine'
import { approvedComponentKeys, approvedKindByName, approvedStyleKeys, isLibraryFile, libraryErrorMessage, variableLibraries } from '../notify/libraries'
import type { QuarantineApplyResult, QuarantineScanResult } from '../types'
import { currentScope } from './text'
import type { Job } from './work'

// ---------- Sistem listeleri ----------

let variableListsRequest: Promise<{ variables: Set<string>; collections: Set<string> }> | null = null

/** Sistem kütüphanelerinin değişkenleri (teamLibrary; sistem ve yardımcı kütüphane değişken yayınlar). Oturum boyu. */
function systemVariables(): Promise<{ variables: Set<string>; collections: Set<string> }> {
  if (variableListsRequest === null) {
    const request = (async () => {
      const all = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()
      const system = all.filter((c) => approvedKindByName(c.libraryName) !== null)
      const expected = variableLibraries()
      if (expected.length === 0) throw new Error('Sistem kütüphaneleri tanımlı değil. Kurulumda kütüphaneleri ekle.')
      const missing = expected.filter((lib) => !system.some((c) => approvedKindByName(c.libraryName) === lib.kind)).map((lib) => lib.kind)
      if (missing.length > 0) throw new Error(`${missing.join(' ve ')} bu dosyada ekli değil. Kütüphanelerden ekle, sonra yenile.`)
      const variables = new Set<string>()
      for (const c of system) for (const v of await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)) variables.add(v.key)
      return { variables, collections: new Set(system.map((c) => c.key)) }
    })()
    variableListsRequest = request
    request.catch(() => {
      if (variableListsRequest === request) variableListsRequest = null
    })
  }
  return variableListsRequest
}

type Lists = { state: 'ok'; lists: SystemLists } | { state: 'no-token' } | { state: 'error'; message: string }

async function loadLists(): Promise<Lists> {
  try {
    const [styles, components, vars] = await Promise.all([approvedStyleKeys(), approvedComponentKeys(), systemVariables()])
    if (styles === null || components === null) return { state: 'no-token' }
    return { state: 'ok', lists: { styles, components, variables: vars.variables, collections: vars.collections } }
  } catch (error) {
    // teamLibrary hatası düz Error: metni zaten cümle.
    const message = error instanceof Error && /ekli değil/.test(error.message) ? error.message : libraryErrorMessage(error)
    return { state: 'error', message }
  }
}

// ---------- Sınıflandırma (tarama boyu önbellek) ----------

interface Classifier {
  style(id: string): Promise<boolean>
  variable(id: string): Promise<boolean>
  collection(id: string): Promise<boolean>
}

function classifier(lists: SystemLists): Classifier {
  const styles = new Map<string, boolean>()
  const variables = new Map<string, boolean>()
  const collections = new Map<string, boolean>()
  const readCollection = (id: string) => figma.variables.getVariableCollectionByIdAsync(id).catch(() => null)
  return {
    async style(id) {
      let system = styles.get(id)
      if (system === undefined) {
        const style = await figma.getStyleByIdAsync(id).catch(() => null)
        system = isSystemStyle(style, lists)
        styles.set(id, system)
      }
      return system
    },
    async variable(id) {
      let system = variables.get(id)
      if (system === undefined) {
        const variable = await figma.variables.getVariableByIdAsync(id).catch(() => null)
        const collection = variable !== null ? await readCollection(variable.variableCollectionId) : null
        system = isSystemVariable(variable, collection, lists)
        variables.set(id, system)
      }
      return system
    },
    async collection(id) {
      let system = collections.get(id)
      if (system === undefined) {
        system = isSystemCollection(await readCollection(id), lists)
        collections.set(id, system)
      }
      return system
    }
  }
}

// ---------- Tek katman: say ya da kopar ----------

interface Found {
  styles: Set<string>
  variables: Set<string>
  /** Sistem dışı koleksiyonların kimlikleri (açık mod) */
  modes: string[]
}

const STYLE_FIELDS = ['fillStyleId', 'strokeStyleId', 'effectStyleId', 'gridStyleId', 'textStyleId'] as const
type StyleField = (typeof STYLE_FIELDS)[number]
const TEXT_FIELDS = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'letterSpacing', 'lineHeight', 'paragraphSpacing', 'paragraphIndent'] as const
/** Ayrı ele alınan bağlar: boya/efekt/ızgara dizileri, metin aralıkları, bileşen özellikleri (desteklenmiyor) */
const NOT_SCALAR = new Set<string>(['fills', 'strokes', 'effects', 'layoutGrids', 'textRangeFills', 'componentProperties', ...TEXT_FIELDS])

type AnyNode = SceneNode & Record<string, unknown>

async function clearStyle(node: SceneNode, field: StyleField): Promise<void> {
  const n = node as unknown as Record<string, (id: string) => Promise<void>>
  const setter = { fillStyleId: 'setFillStyleIdAsync', strokeStyleId: 'setStrokeStyleIdAsync', effectStyleId: 'setEffectStyleIdAsync', gridStyleId: 'setGridStyleIdAsync', textStyleId: 'setTextStyleIdAsync' }[field]
  await n[setter].call(node, '')
}

async function loadFonts(node: TextNode): Promise<void> {
  if (node.hasMissingFont) throw new Error(`“${node.name}” metninin fontu bu bilgisayarda yok`)
  const fonts = node.characters.length > 0 ? node.getRangeAllFontNames(0, node.characters.length) : node.fontName !== figma.mixed ? [node.fontName] : []
  await Promise.all(fonts.map((f) => figma.loadFontAsync(f)))
}

/** Düz renk boyalardaki sistem dışı değişkenleri bulur; write ise bağsız kopyalarını döner (değişmediyse null). */
async function paintsWithout(paints: readonly Paint[], c: Classifier, found: Found, write: boolean): Promise<Paint[] | null> {
  let changed = false
  const next: Paint[] = []
  for (const paint of paints) {
    const alias = paint.type === 'SOLID' ? paint.boundVariables?.color : undefined
    if (alias !== undefined && !(await c.variable(alias.id))) {
      found.variables.add(alias.id)
      if (write) {
        next.push(figma.variables.setBoundVariableForPaint(paint as SolidPaint, 'color', null))
        changed = true
        continue
      }
    }
    next.push(paint)
  }
  return changed ? next : null
}

/** Uygulamada hangi türler koparılıyor; tarama (yalnızca sayma) null. */
type Write = { styles: boolean; variables: boolean } | null

/** Bu turda kalacak stil (sistem stili ya da koparılmayan sistem dışı stil): alanındaki değişkenlere dokunulmaz. Taramada yalnızca sistem stili. */
const stays = (system: boolean, write: Write) => (write === null ? system : styleStays(system, write.styles))

async function textRanges(node: TextNode, c: Classifier, found: Found, write: Write): Promise<void> {
  const segments = node.getStyledTextSegments(['textStyleId', 'fillStyleId', 'fills', 'boundVariables'])
  const mixedText = node.textStyleId === figma.mixed
  const mixedFill = node.fillStyleId === figma.mixed
  const writeVariables = write?.variables === true
  for (const seg of segments) {
    let textKept = false
    if (seg.textStyleId !== '') {
      const system = await c.style(seg.textStyleId)
      textKept = stays(system, write)
      // Tek stilli metinde stil katman düzeyinde ele alındı; burada yalnızca karışık aralıklar.
      if (!system && mixedText) {
        found.styles.add(seg.textStyleId)
        if (write?.styles === true) await node.setRangeTextStyleIdAsync(seg.start, seg.end, '')
      }
    }
    let fillKept = false
    if (seg.fillStyleId !== '') {
      const system = await c.style(seg.fillStyleId)
      fillKept = stays(system, write)
      if (!system && mixedFill) {
        found.styles.add(seg.fillStyleId)
        if (write?.styles === true) await node.setRangeFillStyleIdAsync(seg.start, seg.end, '')
      }
    }
    if (!fillKept) {
      const next = await paintsWithout(seg.fills, c, found, writeVariables)
      if (next !== null) node.setRangeFills(seg.start, seg.end, next)
    }
    if (!textKept) {
      for (const field of TEXT_FIELDS) {
        const alias = seg.boundVariables?.[field]
        if (alias === undefined || (await c.variable(alias.id))) continue
        found.variables.add(alias.id)
        if (writeVariables) node.setRangeBoundVariable(seg.start, seg.end, field, null)
      }
    }
  }
}

/**
 * Katmanın kendi bağları: sistem dışı olanları sayar, write ise koparır. Açık modlar yalnızca bulunur (en sonda kaldırılır).
 * Sistem stili bağlı alanın değişkenlerine dokunulmaz (boyayı değiştirmek stili de koparır; `STYLE_GUARDS`).
 */
async function processNode(node: SceneNode, c: Classifier, write: Write): Promise<Found> {
  const found: Found = { styles: new Set(), variables: new Set(), modes: [] }
  const n = node as AnyNode
  const isText = node.type === 'TEXT'
  const writeVariables = write?.variables === true
  if (isText && (write?.styles === true || writeVariables)) await loadFonts(node)

  const guarded = new Set<string>()
  for (const field of STYLE_FIELDS) {
    if (!(field in node)) continue
    const id = n[field]
    if (typeof id !== 'string' || id === '') continue // boş ya da karışık (metin aralıklarında)
    const system = await c.style(id)
    if (stays(system, write)) for (const g of STYLE_GUARDS[field]) guarded.add(g)
    if (system) continue
    found.styles.add(id)
    if (write?.styles === true) await clearStyle(node, field)
  }

  if (isText) await textRanges(node, c, found, write)
  else if ('fills' in node && !guarded.has('fills') && Array.isArray(n.fills)) {
    const next = await paintsWithout(n.fills as Paint[], c, found, writeVariables)
    if (next !== null) (node as GeometryMixin).fills = next
  }
  if ('strokes' in node && !guarded.has('strokes') && Array.isArray(n.strokes)) {
    const next = await paintsWithout(n.strokes as Paint[], c, found, writeVariables)
    if (next !== null) (node as GeometryMixin).strokes = next
  }
  if ('effects' in node && !guarded.has('effects') && Array.isArray(n.effects)) {
    let changed = false
    const next: Effect[] = []
    for (let effect of n.effects as Effect[]) {
      const bound = (('boundVariables' in effect ? effect.boundVariables : undefined) ?? {}) as Record<string, VariableAlias | undefined>
      for (const [field, alias] of Object.entries(bound)) {
        if (alias === undefined || (await c.variable(alias.id))) continue
        found.variables.add(alias.id)
        if (writeVariables) {
          effect = figma.variables.setBoundVariableForEffect(effect, field as VariableBindableEffectField, null)
          changed = true
        }
      }
      next.push(effect)
    }
    if (changed) (node as BlendMixin).effects = next
  }
  if ('layoutGrids' in node && !guarded.has('layoutGrids') && Array.isArray(n.layoutGrids)) {
    let changed = false
    const next: LayoutGrid[] = []
    for (let grid of n.layoutGrids as LayoutGrid[]) {
      const bound = (grid.boundVariables ?? {}) as Record<string, VariableAlias | undefined>
      for (const [field, alias] of Object.entries(bound)) {
        if (alias === undefined || (await c.variable(alias.id))) continue
        found.variables.add(alias.id)
        if (writeVariables) {
          grid = figma.variables.setBoundVariableForLayoutGrid(grid, field as VariableBindableLayoutGridField, null)
          changed = true
        }
      }
      next.push(grid)
    }
    if (changed) (node as BaseFrameMixin).layoutGrids = next
  }

  // Tekil alanlar: boyut, boşluk, köşe, kalınlık, görünürlük, opaklık, metin içeriği…
  for (const [field, value] of Object.entries(node.boundVariables ?? {})) {
    if (NOT_SCALAR.has(field) || value === undefined || Array.isArray(value)) continue
    const alias = value as VariableAlias
    if (await c.variable(alias.id)) continue
    found.variables.add(alias.id)
    if (writeVariables) node.setBoundVariable(field as VariableBindableNodeField, null)
  }

  for (const collectionId of Object.keys(node.explicitVariableModes ?? {}))
    if (!(await c.collection(collectionId))) found.modes.push(collectionId)
  return found
}

const isEmpty = (f: Found) => f.styles.size === 0 && f.variables.size === 0 && f.modes.length === 0

// ---------- Gezinti ----------

/** overrides: sistem kopyasının içindeyse tasarımcının override ettiği katmanlar (yalnızca onlara bakılır), dışındaysa null. */
interface Context {
  overrides: Set<string> | null
  inside: boolean
  /** Detach edilecek sistem dışı kopyanın içi: koparılınca serbest katman olur */
  freed?: boolean
}
const FREE: Context = { overrides: null, inside: false }
const FREED: Context = { overrides: null, inside: false, freed: true }

const overrideIds = (instance: InstanceNode) => new Set(instance.overrides.map((o) => o.id))

/** Seçilen katman bir kopyanın içindeyse en dıştaki kopyanın override'ları. */
function rootContext(node: SceneNode): Context {
  let top: InstanceNode | null = null
  for (let p = node.parent; p !== null && p.type !== 'PAGE' && p.type !== 'DOCUMENT'; p = p.parent) if (p.type === 'INSTANCE') top = p
  return top === null ? FREE : { overrides: overrideIds(top), inside: true }
}

interface Walk {
  hits: Map<string, Found>
  /** En dıştaki (detach edilebilir) sistem dışı kopyalar */
  instances: string[]
  /** Başka bir kopyanın içindeki sistem dışı kopyalar: detach üst kopyayı da koparır, elle değiştirilir */
  nested: string[]
  scanned: number
}

/**
 * instancesOnly: yalnızca detach edilecek en dıştaki sistem dışı kopyaları toplar, içlerine inmez (uygulamanın 1. adımı).
 * Aksi hâlde sistem dışı kopyanın içi de serbest katman gibi taranır: detach edilince içindeki bağlar onun olur.
 */
async function walk(
  roots: readonly SceneNode[],
  c: Classifier,
  lists: SystemLists,
  job: Job,
  progress: (text: string) => void,
  instancesOnly: boolean
): Promise<Walk> {
  const result: Walk = { hits: new Map(), instances: [], nested: [], scanned: 0 }
  let lastReport = Date.now()

  const check = async (node: SceneNode, overrides: Set<string> | null) => {
    if (instancesOnly || (overrides !== null && !overrides.has(node.id))) return
    const found = await processNode(node, c, null)
    if (!isEmpty(found)) result.hits.set(node.id, found)
  }

  const visit = async (node: SceneNode, ctx: Context): Promise<void> => {
    result.scanned++
    await job.tick()
    if (Date.now() - lastReport > 250) {
      lastReport = Date.now()
      progress(`Katmanlar taranıyor · ${result.scanned} katman`)
    }
    if (node.type === 'INSTANCE') {
      const main = await node.getMainComponentAsync().catch(() => null)
      const set = main?.parent?.type === 'COMPONENT_SET' ? main.parent : null
      if (!isSystemComponent(main, set?.key ?? null, lists)) {
        if (ctx.inside || (node.id.startsWith('I') && ctx.freed !== true)) {
          if (!instancesOnly) result.nested.push(node.id)
          return
        }
        result.instances.push(node.id)
        if (instancesOnly) return
        await check(node, null)
        for (const child of node.children) await visit(child, FREED)
        return
      }
      const inner = ctx.overrides ?? overrideIds(node)
      await check(node, inner)
      for (const child of node.children) await visit(child, { overrides: inner, inside: true })
      return
    }
    await check(node, ctx.overrides)
    if ('children' in node) for (const child of node.children) await visit(child, ctx)
  }

  for (const root of roots) await visit(root, rootContext(root))
  return result
}

// ---------- Tarama ----------

const EMPTY = { styles: 0, variables: 0, modes: 0, instances: 0, nodeIds: [], nestedIds: [], scannedNodeCount: 0 }

function libraryFileResult(): QuarantineScanResult {
  return {
    scope: 'selection',
    state: 'error',
    message: 'Karantina kütüphane dosyalarında çalışmaz. Frame’i kendi dosyanda temizle, sonra taşı.',
    ...EMPTY
  }
}

export async function scanQuarantine(job: Job, progress: (text: string) => void): Promise<QuarantineScanResult> {
  if (isLibraryFile()) return libraryFileResult()
  const scope = currentScope()
  if (scope.kind === 'page') return { scope: 'none', state: 'ok', ...EMPTY }
  progress('Kütüphaneler okunuyor…')
  const loaded = await loadLists()
  if (loaded.state === 'no-token') return { scope: 'selection', state: 'no-token', ...EMPTY }
  if (loaded.state === 'error') return { scope: 'selection', state: 'error', message: loaded.message, ...EMPTY }
  progress('Katmanlar taranıyor…')
  const w = await walk(scope.roots, classifier(loaded.lists), loaded.lists, job, progress, false)
  const styles = new Set<string>()
  const variables = new Set<string>()
  const modes = new Set<string>()
  for (const f of Array.from(w.hits.values())) {
    f.styles.forEach((id) => styles.add(id))
    f.variables.forEach((id) => variables.add(id))
    f.modes.forEach((id) => modes.add(id))
  }
  const nodeIds = Array.from(new Set([...w.instances, ...Array.from(w.hits.keys())]))
  return {
    scope: 'selection',
    state: 'ok',
    styles: styles.size,
    variables: variables.size,
    modes: modes.size,
    instances: w.instances.length,
    nodeIds,
    nestedIds: w.nested,
    scannedNodeCount: w.scanned
  }
}

// ---------- Uygulama ----------

/** kinds: tasarımcının ekranda açık bıraktığı türler; yalnızca onlar koparılır. */
export async function applyQuarantine(
  job: Job,
  kinds: readonly QuarantineKind[],
  progress: (text: string) => void
): Promise<{ result: QuarantineApplyResult; roots: SceneNode[] | null }> {
  const result: QuarantineApplyResult = { styles: 0, variables: 0, modes: 0, instances: 0, failed: 0 }
  if (isLibraryFile()) return { result: { ...result, error: libraryFileResult().message }, roots: null }
  const scope = currentScope()
  if (scope.kind === 'page') return { result, roots: null }
  const loaded = await loadLists()
  if (loaded.state !== 'ok')
    return { result: { ...result, error: loaded.state === 'error' ? loaded.message : 'Figma bağlantısı yok.' }, roots: null }
  const lists = loaded.lists
  const c = classifier(lists)
  let roots: SceneNode[] = [...scope.roots]
  let rootsChanged = false
  const fail = (error: unknown) => {
    result.failed++
    if (result.error === undefined) result.error = error instanceof Error ? error.message : String(error)
  }

  const chosen = new Set(kinds)
  const write: Write = { styles: chosen.has('styles'), variables: chosen.has('variables') }

  // 1. Sistem dışı kopyalar: en dıştakiler detach; açılan frame'in içindeki sistem dışı kopyalar bir sonraki turda.
  // Bileşen seçilmediyse kopyalar kalır; içlerindeki bağlar 2. adımda kopyanın üstünde (override) koparılır.
  if (chosen.has('instances')) progress('Bileşenler koparılıyor…')
  for (let round = 0; chosen.has('instances') && round < 20; round++) {
    const { instances } = await walk(roots, c, lists, job, progress, true)
    if (instances.length === 0) break
    let progressed = false
    for (const id of instances) {
      const node = await figma.getNodeByIdAsync(id)
      if (node === null || node.removed || node.type !== 'INSTANCE') continue
      const isRoot = roots.some((r) => r.id === id)
      try {
        const frame = node.detachInstance()
        result.instances++
        progressed = true
        if (isRoot) {
          roots = roots.map((r) => (r.id === id ? frame : r))
          rootsChanged = true
        }
      } catch (error) {
        fail(error)
      }
    }
    if (!progressed) break
  }

  // 2. Bağlar: yeniden taranır (detach kimlikleri değiştirdi), her katman kimlikle taze okunur.
  // Yalnızca Bileşen seçildiyse bağ adımı yok.
  const bindings = write.styles || write.variables || chosen.has('modes')
  if (bindings) progress('Bağlar koparılıyor…')
  const { hits } = bindings ? await walk(roots, c, lists, job, progress, false) : { hits: new Map<string, Found>() }
  const styles = new Set<string>()
  const variables = new Set<string>()
  /** Taramada sayılan sistem dışı değişkenler: yazılanla farkı, kalan stilin içinde kalanlar */
  const counted = new Set<string>()
  hits.forEach((f) => f.variables.forEach((v) => counted.add(v)))
  const modes: { nodeId: string; collectionId: string }[] = []
  for (const id of Array.from(hits.keys())) {
    await job.tick()
    const node = await figma.getNodeByIdAsync(id)
    if (node === null || node.removed || !('visible' in node)) continue
    try {
      const found = await processNode(node as SceneNode, c, write)
      if (write.styles) found.styles.forEach((s) => styles.add(s))
      if (write.variables) found.variables.forEach((v) => variables.add(v))
      if (chosen.has('modes')) for (const collectionId of found.modes) modes.push({ nodeId: id, collectionId })
    } catch (error) {
      fail(error)
    }
  }

  // 3. Açık modlar en sonda: alt katmanlardaki değişkenler doğru moddaki değerle koparılmış olsun. Bağlar yeniden
  // taranır; altında hâlâ sistem dışı değişken (seçilmedi, stille kaldı ya da koparılamadı) veya sistem dışı kopya kalan
  // katmanda mod kalır: onlar hâlâ bu moddan değer okuyor, mod kalkınca görünüm değişirdi.
  const keepsMode = new Set<string>()
  if (modes.length > 0) {
    const fresh: SceneNode[] = []
    for (const r of roots) {
      const node = await figma.getNodeByIdAsync(r.id)
      if (node !== null && !node.removed && 'visible' in node) fresh.push(node as SceneNode)
    }
    const left = await walk(fresh, c, lists, job, progress, false)
    const readers = [...left.instances, ...left.nested]
    left.hits.forEach((f, id) => {
      if (f.variables.size > 0) readers.push(id)
    })
    for (const id of readers) {
      for (let p: BaseNode | null = await figma.getNodeByIdAsync(id); p !== null && p.type !== 'PAGE'; p = p.parent) keepsMode.add(p.id)
    }
  }
  const cleared = new Set<string>()
  for (const { nodeId, collectionId } of modes) {
    if (keepsMode.has(nodeId)) continue
    const node = await figma.getNodeByIdAsync(nodeId)
    const collection = await figma.variables.getVariableCollectionByIdAsync(collectionId).catch(() => null)
    if (node === null || node.removed || collection === null) continue
    try {
      ;(node as SceneNode).clearExplicitVariableModeForCollection(collection)
      cleared.add(collectionId)
    } catch (error) {
      fail(error)
    }
  }

  result.styles = styles.size
  result.variables = variables.size
  result.modes = cleared.size
  const heldVariables = write.variables && !write.styles ? Array.from(counted).filter((v) => !variables.has(v)).length : 0
  const heldModes = new Set(modes.map((m) => m.collectionId).filter((id) => !cleared.has(id))).size
  if (heldVariables > 0 || heldModes > 0) result.heldBack = { variables: heldVariables, modes: heldModes }
  return { result, roots: rootsChanged ? roots.filter((r) => !r.removed) : null }
}
