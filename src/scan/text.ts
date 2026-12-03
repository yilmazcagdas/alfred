// Kapsamdaki görünür metin katmanlarını toplar. Seçim varsa seçim, yoksa açık sayfa.

import { isCustomerCardName, isSellerDataName } from '../lib/names'
import type { Job } from './work'

export type Scope = { kind: 'selection'; roots: readonly SceneNode[] } | { kind: 'page'; roots: readonly SceneNode[] }

/**
 * Kullanıcının kendi kapsamı. Alfred "Seç" ile bir katman seçince Figma'nın seçimi o katmana daralır; tarama yine
 * kullanıcının seçtiği alana bakmalı (yoksa düzeltmeden sonraki taramada liste tek katmana düşer). main.ts bağlar.
 */
let userScope: (() => Scope | null) | null = null
export function setUserScopeProvider(fn: () => Scope | null): void {
  userScope = fn
}

export function currentScope(): Scope {
  const own = userScope?.()
  if (own) return own
  const selection = figma.currentPage.selection
  return selection.length > 0
    ? { kind: 'selection', roots: selection }
    : { kind: 'page', roots: figma.currentPage.children }
}

/**
 * Görünürlük denetleyicisi. Aynı ataları binlerce kez yürümemek için sonuçlar düğüm id'siyle saklanır:
 * kardeş katmanlar ortak atalarını bir kez okutur. Tek tarama boyunca geçerli; taramalar arasında paylaşılmaz.
 */
export function visibilityChecker(): (node: BaseNode) => boolean {
  const cache = new Map<string, boolean>()
  return (node) => {
    const chain: string[] = []
    let result = true
    let current: BaseNode | null = node
    while (current !== null && current.type !== 'PAGE' && current.type !== 'DOCUMENT') {
      const known = cache.get(current.id)
      if (known !== undefined) {
        result = known
        break
      }
      chain.push(current.id)
      if ('visible' in current && !current.visible) {
        result = false
        break
      }
      current = current.parent
    }
    for (const id of chain) cache.set(id, result)
    return result
  }
}

/**
 * Görünür TEXT katmanları, instance içleri dahil. Aynı katman iki kez gelmez.
 * Kökün her çocuğu ayrı aranır ve aralarda Figma'ya sıra verilir: tek dev bir frame seçiliyken de kanvas donmaz.
 * Gizli çocuğun altına hiç inilmez.
 */
export async function collectVisibleText(roots: readonly SceneNode[], job: Job): Promise<TextNode[]> {
  const isVisible = visibilityChecker()
  const seen = new Set<string>()
  const result: TextNode[] = []
  const add = (node: TextNode) => {
    if (seen.has(node.id) || !isVisible(node)) return
    seen.add(node.id)
    result.push(node)
  }
  const searchIn = (node: SceneNode) => {
    if (node.type === 'TEXT') add(node)
    else if ('findAllWithCriteria' in node) {
      for (const text of node.findAllWithCriteria({ types: ['TEXT'] })) add(text)
    }
  }
  for (const root of roots) {
    if (!isVisible(root)) continue
    if (root.type === 'TEXT' || !('children' in root)) {
      searchIn(root)
      continue
    }
    for (const child of root.children) {
      if (!child.visible) continue
      searchIn(child)
      await job.tick()
    }
  }
  return result
}

/** Bulgu satırındaki konum: `Ekran › Üst katman › Katman` */
export function locationOf(node: SceneNode): string {
  const parts: string[] = []
  let top: SceneNode | null = null
  let current: BaseNode | null = node.parent
  while (current !== null && current.type !== 'PAGE') {
    top = current as SceneNode
    current = current.parent
  }
  if (top !== null) parts.push(top.name)
  const parent = node.parent
  if (parent !== null && parent.type !== 'PAGE' && parent.id !== top?.id) parts.push(parent.name)
  parts.push(node.name)
  return parts.join(' › ')
}

const SCREEN_TYPES = new Set<NodeType>(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'])

/**
 * Üst düğüm: sayfanın ya da bir section'ın doğrudan çocuğu olan frame, bileşen ya da instance.
 * Tarih dizisi bunun içinde yeniden başlar. Seçim kartında yalnızca FRAME "Ekran" diye yazılır.
 */
export function isScreen(node: BaseNode): boolean {
  const parentType = node.parent?.type
  return SCREEN_TYPES.has(node.type) && (parentType === 'PAGE' || parentType === 'SECTION')
}

/** Düğümün içinde durduğu ekran (kendisi ekransa kendisi). */
export function screenOf(node: BaseNode): BaseNode | null {
  let current: BaseNode | null = node
  while (current !== null && current.type !== 'PAGE') {
    if (isScreen(current)) return current
    current = current.parent
  }
  return null
}

/** Metin satıcı verisi mi (`isSellerDataName`): katmanın kendisi ya da 4 atası içinde ürün/mağaza adı. */
export function inSellerData(node: BaseNode): boolean {
  let current: BaseNode | null = node
  for (let depth = 0; current !== null && current.type !== 'PAGE' && current.type !== 'DOCUMENT' && depth < 5; depth++) {
    if (isSellerDataName(current.name)) return true
    current = current.parent
  }
  return false
}

/**
 * Metin alıcının yazdığı kartta mı (yorum ya da adres kartı, `isCustomerCardName`): obfedes ve İkinci göz bu metne bakmaz.
 * Kart ya katman adından ya da kopyanın ana bileşeninin (set) adından tanınır; ana bileşen sorusu kopya başına bir kez.
 */
export async function inCustomerCard(node: BaseNode, cache: Map<string, boolean>): Promise<boolean> {
  for (let p = node.parent; p !== null && p.type !== 'PAGE' && p.type !== 'DOCUMENT'; p = p.parent) {
    if (isCustomerCardName(p.name)) return true
    if (p.type !== 'INSTANCE') continue
    let review = cache.get(p.id)
    if (review === undefined) {
      review = false
      try {
        const main = await p.getMainComponentAsync()
        if (main !== null) review = isCustomerCardName(main.parent?.type === 'COMPONENT_SET' ? main.parent.name : main.name)
      } catch {
        review = false
      }
      cache.set(p.id, review)
    }
    if (review) return true
  }
  return false
}
