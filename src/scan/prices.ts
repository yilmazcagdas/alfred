// Fiyat Düzenleyici: main tarafı. Tarama salt okuma; uygulama yalnızca onaylanan düzeltmeleri yazar.
// Kurallar saf `src/lib/prices.ts`'te; burada metin katmanları konum, üstü çizili ve kap bilgisiyle toplanır.

import { findPriceIssues, type PriceText } from '../lib/prices'
import type { DateEdit, PriceApplyResult, PriceFinding, PriceScanResult } from '../types'
import { collectVisibleText, currentScope, isScreen, locationOf } from './text'
import type { Job } from './work'
import { writeReplacements } from './write'

/** Fiyat kuralı ilgilenmeyeceği uzun metinler (paragraf, açıklama) atlanır. */
const MAX_LEN = 80

export async function scanPrices(job: Job): Promise<PriceScanResult> {
  // Yalnızca seçili alan taranır: hızlı, tutarlı ve tasarımcı neye bakıldığını bilir.
  const scope = currentScope()
  if (scope.kind === 'page') return { scope: 'none', scannedTextCount: 0, findings: [] }
  const texts = await collectVisibleText(scope.roots, job)
  const items: PriceText[] = []
  const nodes = new Map<string, TextNode>()
  for (const node of texts) {
    const text = node.characters
    if (text.length === 0 || text.length > MAX_LEN) continue
    const box = node.absoluteBoundingBox
    if (box === null) continue
    const hasDigit = /\d/.test(text)
    items.push({
      id: node.id,
      text,
      x: box.x,
      y: box.y,
      w: box.width,
      h: box.height,
      strike: hasDigit && isStruck(node),
      ancestors: ancestorsOf(node),
      // İndirim satırında işaret de olur: "- 444,91" + ayrı "TL" katmanı (Order Summary).
      tlNeighbor: hasDigit && /^\s*(?:[-−–]\s*)?[\d.,]+\s*$/.test(text) && hasTlSibling(node),
      role: hasDigit ? priceRole(node) : undefined
    })
    nodes.set(node.id, node)
    await job.tick()
  }
  const issues = findPriceIssues(items)
  const findings: PriceFinding[] = []
  for (const issue of issues) {
    const anchor = nodes.get(issue.anchor) as TextNode
    const byNode = new Map<string, DateEdit>()
    for (const e of issue.edits) {
      let edit = byNode.get(e.id)
      if (edit === undefined) {
        edit = { nodeId: e.id, expected: (nodes.get(e.id) as TextNode).characters, replacements: [] }
        byNode.set(e.id, edit)
      }
      edit.replacements.push({ start: e.start, end: e.end, text: e.text })
    }
    findings.push({
      id: `${issue.kind}:${issue.anchor}`,
      kind: issue.kind,
      nodeId: issue.anchor,
      location: locationOf(anchor),
      before: issue.before,
      after: issue.after,
      note: issue.note,
      edits: Array.from(byNode.values())
    })
    await job.tick()
  }
  return { scope: 'selection', scannedTextCount: texts.length, findings }
}

/** Metnin bir kısmı bile üstü çiziliyse (tutar ile TL ayrı stilde olabilir). */
function isStruck(node: TextNode): boolean {
  const deco = node.textDecoration
  if (deco !== figma.mixed) return deco === 'STRIKETHROUGH'
  return node.getStyledTextSegments(['textDecoration']).some((s) => s.textDecoration === 'STRIKETHROUGH')
}

/** En yakın kaptan ekrana kadar (ekran dahil). Ekran yoksa sayfanın çocuğuna kadar. */
function ancestorsOf(node: SceneNode): string[] {
  const ids: string[] = []
  let current: BaseNode | null = node.parent
  while (current !== null && current.type !== 'PAGE' && current.type !== 'DOCUMENT') {
    ids.push(current.id)
    if (isScreen(current)) break
    current = current.parent
  }
  return ids
}

const OLD_NAME = /old price|eski fiyat|üstü çizili/i
const NEW_NAME = /new price|yeni fiyat|indirimli fiyat/i

/** Katman ya da hemen üstündeki kap adından fiyat rolü (bileşen kütüphanesi: `Old Price` metni, `Atoms / Old Price with TL`). */
function priceRole(node: TextNode): 'old' | 'new' | undefined {
  const names = [node.name, node.parent?.name ?? '']
  if (names.some((n) => OLD_NAME.test(n))) return 'old'
  if (names.some((n) => NEW_NAME.test(n))) return 'new'
  return undefined
}

/** bileşen kütüphanesi kartlarında tutar ile "TL" ayrı katman: aynı kapta "TL" yazan kardeş var mı. */
function hasTlSibling(node: TextNode): boolean {
  const parent = node.parent
  if (parent === null || !('children' in parent)) return false
  return parent.children.some((c) => c.id !== node.id && c.type === 'TEXT' && /^\s*(TL|₺)\s*$/.test(c.characters))
}

export async function applyPrices(edits: DateEdit[]): Promise<PriceApplyResult> {
  const result: PriceApplyResult = { updated: 0, skipped: [] }
  // Aynı katmana birden çok bulgu yazıyorsa birleştirilir (aralıklar çakışmaz, kural motoru bunu sağlar).
  const merged = new Map<string, DateEdit>()
  for (const e of edits) {
    const prev = merged.get(e.nodeId)
    if (prev === undefined) merged.set(e.nodeId, { ...e, replacements: [...e.replacements] })
    else prev.replacements.push(...e.replacements)
  }
  for (const edit of Array.from(merged.values())) {
    const node = await figma.getNodeByIdAsync(edit.nodeId)
    if (node === null || node.type !== 'TEXT') {
      result.skipped.push({ nodeId: edit.nodeId, title: edit.nodeId, reason: 'Katman bulunamadı, silinmiş olabilir.' })
      continue
    }
    if (node.characters !== edit.expected) {
      result.skipped.push({ nodeId: node.id, title: node.name, reason: 'Metin taramadan sonra değişmiş. Yeniden tara.' })
      continue
    }
    if (node.hasMissingFont) {
      result.skipped.push({ nodeId: node.id, title: node.name, reason: 'Katmanın fontu bu bilgisayarda yok.' })
      continue
    }
    try {
      // Metin bir bileşen property'sine bağlıysa (bileşen kütüphanesi kartındaki New Price gibi) property'den yazılır.
      const ref = node.componentPropertyReferences?.characters
      const owner = ref === undefined ? null : propertyOwner(node, ref)
      if (owner !== null && ref !== undefined) {
        let text = node.characters
        for (const r of [...edit.replacements].sort((a, b) => b.start - a.start)) text = text.slice(0, r.start) + r.text + text.slice(r.end)
        await Promise.all(node.getRangeAllFontNames(0, node.characters.length).map((f) => figma.loadFontAsync(f)))
        owner.setProperties({ [ref]: text })
      } else {
        await writeReplacements(node, edit.replacements)
      }
      result.updated += 1
    } catch (error) {
      result.skipped.push({ nodeId: node.id, title: node.name, reason: `Yazılamadı: ${String(error)}` })
    }
  }
  figma.commitUndo()
  return result
}

export function propertyOwner(node: SceneNode, ref: string): InstanceNode | null {
  let current: BaseNode | null = node.parent
  while (current !== null && current.type !== 'PAGE') {
    if (current.type === 'INSTANCE' && ref in current.componentProperties) return current
    current = current.parent
  }
  return null
}
