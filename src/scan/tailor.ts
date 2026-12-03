// Bileşen Terzisi · Figma tarafı: seçimden yerel bileşeni bulur, özetini çıkarır (src/lib/component-tailor.ts kuralları
// için), token/metin stili bulgularını Sihirli Sayı Bulucu taramasından alır ve düzeltmeleri tek ⌘Z'de uygular.
// Sözlük: sistem kütüphaneleri yayındaki varyant adları (REST, Detach Avcısı ile aynı liste; oturum boyu). Figma token'ı
// yoksa ya da okunamazsa kural tablosu (BASE_VOCABULARY) kullanılır.

import {
  applyVariantEdits,
  BASE_VOCABULARY,
  buildVocabulary,
  DEFAULT_LAYER,
  mergeVocabulary,
  tailorFindings,
  type BoundLayer,
  type PropType,
  type TailorLayer,
  type TailorOp,
  type TailorProp,
  type TailorTarget,
  type VariantEdit,
  type Vocabulary
} from '../lib/component-tailor'
import { approvedLibraryEntries, isLibraryFile, kindsOf } from '../notify/libraries'
import { tailorRootOf } from '../selection'
import type { TailorApplyResult, TailorScanResult, TextStyleEdit, TokenEdit } from '../types'
import { currentScope, screenOf } from './text'
import { applyTokens, scanTokens } from './tokens'
import { applyTextStyles } from './typography'
import type { Job } from './work'

let vocabRequest: Promise<Vocabulary | null> | null = null

function loadVocabulary(): Promise<Vocabulary | null> {
  if (vocabRequest === null) {
    const request = (async () => {
      const lists = await approvedLibraryEntries()
      if (lists === null) return null
      const variants: { setKey: string; name: string }[] = []
      for (const kind of kindsOf('tokens', 'components')) {
        const entries = await lists.get(kind)
        for (const e of entries ?? []) if (!e.isSet && e.setKey !== undefined) variants.push({ setKey: e.setKey, name: e.name })
      }
      return variants.length > 0 ? buildVocabulary(variants) : null
    })()
    vocabRequest = request
    // Hata ya da token yoksa bir sonraki taramada yeniden denenir (ör. tasarımcı token'ı sonradan bağladı).
    request.then(
      (v) => {
        if (v === null && vocabRequest === request) vocabRequest = null
      },
      () => {
        if (vocabRequest === request) vocabRequest = null
      }
    )
  }
  return vocabRequest
}

type Root = ComponentSetNode | ComponentNode

/** Seçimden hedef: tek bir bileşen/set, ya da birden çok `/` adlı tekil bileşen. */
function resolve(roots: readonly SceneNode[]): { node: Root; group?: ComponentNode[] } | { reason: string } {
  const found = roots.map(tailorRootOf)
  if (found.length === 0 || found.some((r) => r === null)) return { reason: 'Bileşen ya da varyant seti seç.' }
  const unique = Array.from(new Map(found.map((r) => [(r as Root).id, r as Root])).values())
  if (unique.length === 1) return { node: unique[0] }
  if (unique.every((r) => r.type === 'COMPONENT' && r.name.includes('/'))) return { node: unique[0], group: unique as ComponentNode[] }
  return { reason: 'Tek bir bileşen ya da varyant seti seç.' }
}

/** Tekil `/` adlı bileşenin aynı yerde duran, aynı baş ve segment sayısındaki kardeşleri (kendisi dahil). */
function slashSiblings(node: ComponentNode): ComponentNode[] {
  const parent = node.parent
  if (parent === null || !('children' in parent)) return [node]
  const segs = (n: string) => n.split('/').map((s) => s.trim().toLocaleLowerCase('tr-TR'))
  const mine = segs(node.name)
  if (mine.length < 2) return [node]
  return (parent.children as readonly SceneNode[]).filter((c): c is ComponentNode => {
    if (c.type !== 'COMPONENT') return false
    const s = segs(c.name)
    return s.length === mine.length && s[0] === mine[0]
  })
}

function propName(key: string, type: PropType): string {
  return type === 'VARIANT' ? key : key.replace(/#[^#]*$/, '')
}

function boundLayer(n: SceneNode): BoundLayer {
  const parent = n.parent
  const siblings = parent !== null && 'children' in parent ? (parent.children as readonly SceneNode[]) : [n]
  const i = siblings.indexOf(n)
  return {
    id: n.id,
    name: n.name,
    first: i === 0 && siblings.length > 1,
    last: i === siblings.length - 1 && siblings.length > 1,
    characters: n.type === 'TEXT' ? n.characters : undefined
  }
}

const LAYER_TYPES = new Set(['FRAME', 'GROUP', 'RECTANGLE', 'ELLIPSE', 'VECTOR', 'LINE', 'TEXT'])

async function summarize(node: Root, group: ComponentNode[] | undefined, job: Job): Promise<TailorTarget> {
  const isSet = node.type === 'COMPONENT_SET'
  const variants = isSet ? node.children.filter((c): c is ComponentNode => c.type === 'COMPONENT') : []
  const defs = node.componentPropertyDefinitions
  const roots: SceneNode[] = isSet ? variants : [node]

  const bound = new Map<string, BoundLayer>()
  const layers = new Map<string, TailorLayer>()
  const walk = async (n: SceneNode, path: string) => {
    const refs = n.componentPropertyReferences
    if (refs) for (const key of Object.values(refs)) if (key !== undefined && key in defs && !bound.has(key)) bound.set(key, boundLayer(n))
    if (path !== '' && LAYER_TYPES.has(n.type) && (n.type === 'TEXT' || DEFAULT_LAYER.test(n.name.trim()))) {
      const parent = n.parent as (BaseNode & ChildrenMixin & Partial<AutoLayoutMixin> & { width?: number; height?: number }) | null
      const siblings = parent !== null && 'children' in parent ? (parent.children as readonly SceneNode[]) : [n]
      const index = siblings.indexOf(n)
      const kids = 'children' in n ? (n.children as readonly SceneNode[]) : []
      const prev = layers.get(path)
      if (prev !== undefined) {
        prev.ids.push(n.id)
        if (n.type === 'TEXT' && prev.texts !== undefined && !prev.texts.includes(n.characters)) prev.texts.push(n.characters)
      } else
        layers.set(path, {
          ids: [n.id],
          path,
          name: n.name,
          type: n.type,
          childTypes: kids.map((c) => c.type),
          iconChild: kids.some((c) => c.type === 'INSTANCE' && (/^icons?\b/i.test(c.name) || (c.width <= 32 && c.height <= 32))),
          index,
          siblings: siblings.length,
          parentHorizontal: parent?.layoutMode === 'HORIZONTAL',
          fillsParent:
            index === 0 && parent?.width !== undefined && Math.abs(n.width - parent.width) < 1 && Math.abs(n.height - (parent.height ?? 0)) < 1,
          thin: n.width <= 2 || n.height <= 2,
          texts: n.type === 'TEXT' ? [n.characters] : undefined
        })
    }
    await job.tick()
    if (n.type === 'INSTANCE' || !('children' in n)) return
    for (const c of n.children) await walk(c, path === '' ? c.name : `${path}/${c.name}`)
  }
  for (const r of roots) {
    const kids = 'children' in r ? r.children : []
    const refs = r.componentPropertyReferences
    if (refs) for (const key of Object.values(refs)) if (key !== undefined && key in defs && !bound.has(key)) bound.set(key, boundLayer(r))
    for (const c of kids) await walk(c, c.name)
  }

  const props: TailorProp[] = Object.entries(defs).map(([key, d]) => ({
    key,
    name: propName(key, d.type),
    type: d.type,
    options: d.type === 'VARIANT' ? d.variantOptions : undefined,
    layer: bound.get(key)
  }))

  let slashGroup: { id: string; name: string }[] | undefined
  if (!isSet) {
    const list = group ?? slashSiblings(node)
    if (list.length > 1) slashGroup = list.map((c) => ({ id: c.id, name: c.name }))
  }
  return {
    kind: isSet ? 'set' : 'component',
    id: node.id,
    name: node.name,
    variants: variants.map((v) => ({ id: v.id, name: v.name })),
    props,
    layers: Array.from(layers.values()),
    slashGroup
  }
}

export async function scanTailor(job: Job, progress: (text: string) => void): Promise<TailorScanResult> {
  const empty = (reason: string): TailorScanResult => ({
    target: null,
    reason,
    findings: [],
    tokens: [],
    typography: [],
    tokenError: null,
    vocabularyFallback: false
  })
  // Kural 2: sistem ve bileşen kütüphanesi kütüphanelerine asla yazılmaz.
  if (isLibraryFile()) return empty('Bileşen Terzisi sistem kütüphanelerinde çalışmaz; kendi dosyanda bir bileşen seç.')
  const scope = currentScope()
  if (scope.kind === 'page') return empty('Bileşen ya da varyant seti seç.')
  const r = resolve(scope.roots)
  if ('reason' in r) return empty(r.reason)
  const { node, group } = r

  progress('Kütüphanedeki adlar okunuyor…')
  const live = await loadVocabulary().catch(() => null)
  await job.tick()
  const vocab = live === null ? BASE_VOCABULARY : mergeVocabulary(live, BASE_VOCABULARY)

  progress('Bileşen inceleniyor…')
  const target = await summarize(node, group, job)
  const findings = tailorFindings(target, vocab)

  // Birleştirme önerisi varken token taraması beklemez: önce yapı, sonra yeniden tarama.
  let tokens: TailorScanResult['tokens'] = []
  let typography: TailorScanResult['typography'] = []
  let tokenError: string | null = null
  if (!findings.some((f) => f.id === 'merge')) {
    const res = await scanTokens(job, progress, 'magic', { roots: [node] })
    // Yalnızca bileşenin kendi katmanları: kopyaların içi (`I…`) ve set çerçevesi değil.
    const own = (id: string) => !id.startsWith('I') && id !== node.id
    tokens = res.findings.filter((f) => own(f.nodeId))
    typography = res.typography.filter((t) => own(t.nodeId))
    tokenError = res.libraryError
  }
  return {
    target: { id: node.id, name: node.name, kind: target.kind, variantCount: target.variants.length },
    findings,
    tokens,
    typography,
    tokenError,
    vocabularyFallback: live === null
  }
}

const PHASE: Record<TailorOp['op'], number> = {
  'add-variant': 0,
  variants: 1,
  'rename-prop': 2,
  'rename-node': 3,
  unwrap: 4,
  merge: 5
}

/** Birleştirilen sette varyantları dörderli satırlara dizer (boşluk 20). */
function layoutSet(set: ComponentSetNode): void {
  const kids = set.children as readonly SceneNode[]
  const w = Math.max(...kids.map((k) => k.width))
  const h = Math.max(...kids.map((k) => k.height))
  const cols = Math.min(4, kids.length)
  kids.forEach((k, i) => {
    k.x = 20 + (i % cols) * (w + 20)
    k.y = 20 + Math.floor(i / cols) * (h + 20)
  })
  const rows = Math.ceil(kids.length / cols)
  set.resizeWithoutConstraints(40 + cols * w + (cols - 1) * 20, 40 + rows * h + (rows - 1) * 20)
}

/** Düzeltmeler; çağıran commitUndo yapar. Sıra: token/stil, eksik varyant, varyant adları, property, katman/ad, set yapısı. */
export async function applyTailor(
  targetId: string,
  ops: TailorOp[],
  tokenEdits: TokenEdit[],
  texts: TextStyleEdit[]
): Promise<TailorApplyResult & { rootId: string | null }> {
  const skipped: string[] = []
  let fixed = 0
  let rootId: string | null = targetId
  let newName: string | undefined
  const get = async <T extends BaseNode>(id: string): Promise<T | null> => (await figma.getNodeByIdAsync(id)) as T | null
  const attempt = async (what: string, fn: () => Promise<void> | void) => {
    try {
      await fn()
      fixed++
    } catch (error) {
      skipped.push(`${what}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (tokenEdits.length > 0) {
    const r = await applyTokens(tokenEdits, false)
    fixed += r.updated
    skipped.push(...r.skipped.map((s) => s.reason))
  }
  if (texts.length > 0) {
    const r = await applyTextStyles(texts)
    fixed += r.styled.length
    skipped.push(...r.skipped.map((s) => s.reason))
  }

  const sorted = [...ops].sort((a, b) => PHASE[a.op] - PHASE[b.op])
  const variantEdits = new Map<string, VariantEdit[]>()
  for (const op of sorted) {
    if (op.op === 'add-variant')
      await attempt('Eksik varyant', async () => {
        const set = await get<ComponentSetNode>(op.setId)
        const source = await get<ComponentNode>(op.sourceId)
        if (set === null || source === null) throw new Error('bileşen bulunamadı')
        const clone = source.clone()
        set.appendChild(clone)
        clone.name = op.name
        if (set.layoutMode === 'NONE') {
          const bottom = Math.max(...(set.children as readonly SceneNode[]).filter((c) => c !== clone).map((c) => c.y + c.height))
          clone.x = source.x
          clone.y = bottom + 20
          if (clone.y + clone.height + 20 > set.height) set.resizeWithoutConstraints(set.width, clone.y + clone.height + 20)
        }
      })
    else if (op.op === 'variants') variantEdits.set(op.setId, [...(variantEdits.get(op.setId) ?? []), op.edit])
  }
  for (const [setId, edits] of Array.from(variantEdits))
    await attempt('Varyant adları', async () => {
      const set = await get<ComponentSetNode>(setId)
      if (set === null) throw new Error('set bulunamadı')
      const kids = set.children.filter((c): c is ComponentNode => c.type === 'COMPONENT')
      const names = applyVariantEdits(
        kids.map((k) => k.name),
        edits
      )
      kids.forEach((k, i) => {
        if (k.name !== names[i]) k.name = names[i]
      })
    })
  for (const op of sorted) {
    if (op.op === 'rename-prop')
      await attempt(`Property ${op.key.replace(/#[^#]*$/, '')}`, async () => {
        const owner = await get<ComponentSetNode | ComponentNode>(op.ownerId)
        if (owner === null) throw new Error('bileşen bulunamadı')
        owner.editComponentProperty(op.key, { name: op.name })
      })
    else if (op.op === 'rename-node')
      await attempt(`Ad (${op.name})`, async () => {
        const n = await get<SceneNode>(op.nodeId)
        if (n === null) throw new Error('katman bulunamadı')
        n.name = op.name
        if (op.nodeId === targetId) newName = op.name
      })
    else if (op.op === 'unwrap')
      await attempt('Tek varyantlı set', async () => {
        const set = await get<ComponentSetNode>(op.setId)
        const parent = set?.parent
        if (set === null || parent === null || parent === undefined || !('children' in parent)) throw new Error('set bulunamadı')
        const comp = set.children[0] as ComponentNode
        const { x, y } = set
        const index = (parent.children as readonly BaseNode[]).indexOf(set)
        ;(parent as BaseNode & ChildrenMixin).insertChild(index, comp)
        comp.x = x
        comp.y = y
        comp.name = op.name
        if (!set.removed) set.remove()
        rootId = comp.id
        newName = op.name
      })
    else if (op.op === 'merge')
      await attempt('Birleştirme', async () => {
        const nodes = (await Promise.all(op.componentIds.map((id) => get<ComponentNode>(id)))).filter((n): n is ComponentNode => n !== null)
        const parent = nodes[0]?.parent
        if (nodes.length < 2 || parent === null || parent === undefined) throw new Error('bileşenler bulunamadı')
        const x = Math.min(...nodes.map((n) => n.x))
        const y = Math.min(...nodes.map((n) => n.y))
        nodes.forEach((n) => {
          n.name = op.variantNames[op.componentIds.indexOf(n.id)]
        })
        const set = figma.combineAsVariants(nodes, parent as BaseNode & ChildrenMixin)
        set.name = op.setName
        layoutSet(set)
        set.x = x
        set.y = y
        rootId = set.id
        newName = op.setName
      })
  }

  // Kopyalar: düzeltilen bileşenin dosyadaki kopyaları bağlı mı (sayı ve ekran).
  let instances = 0
  const screens = new Set<string>()
  const root = rootId === null ? null : await get<Root>(rootId)
  const comps = root === null ? [] : root.type === 'COMPONENT_SET' ? root.children.filter((c): c is ComponentNode => c.type === 'COMPONENT') : [root]
  for (const c of comps) {
    const list = await c.getInstancesAsync().catch(() => [] as InstanceNode[])
    instances += list.length
    for (const i of list) {
      const s = screenOf(i)
      if (s !== null) screens.add(s.id)
    }
  }
  return { fixed, instances, screens: screens.size, newName, skipped, rootId }
}
