// Dosya temizliği: main tarafı. Salt okuma; Alfred hiçbir şeyi silmez, yalnızca listeler (Seç ile bulunur).
// Kapsam seçim ya da açık sayfa. Bileşen kopyalarının ve ana bileşenlerin içine inilmez (büyük sayfada asıl kazanç),
// gizli katmanın altına inilmez (en üstteki gizli katman yeter).

import { cleanupKinds, cleanupSkippedPage, skipsChildren } from '../lib/cleanup'
import type { CleanupFinding, CleanupScanResult } from '../types'
import { currentScope, locationOf } from './text'
import type { Job } from './work'

function visiblePaints(paints: unknown): Paint[] {
  return Array.isArray(paints) ? paints.filter((p: Paint) => p.visible !== false && (p.opacity ?? 1) > 0) : []
}

/** Boya özeti: görünür boya var mı; tek düz renkten öte bir çizim var mı (desen, degrade, görsel, kenarlık, efekt). */
function paintOf(node: SceneNode): { hasPaint: boolean; drawsArtwork: boolean } {
  const fills = 'fills' in node ? visiblePaints(node.fills) : []
  const strokes = 'strokes' in node ? visiblePaints(node.strokes) : []
  const effects = 'effects' in node && Array.isArray(node.effects) && node.effects.some((e) => e.visible)
  const extra = strokes.length > 0 || effects
  return {
    hasPaint: fills.length > 0 || extra,
    drawsArtwork: extra || fills.length > 1 || fills.some((p) => p.type !== 'SOLID')
  }
}

export async function scanCleanup(job: Job, progress: (text: string) => void): Promise<CleanupScanResult> {
  const scope = currentScope()
  const page = figma.currentPage
  const skippedPage = scope.kind === 'page' ? cleanupSkippedPage(page.name) : null
  if (skippedPage !== null) return { scope: 'page', scannedNodeCount: 0, findings: [], skippedPage }
  const pageHasSections = page.children.some((n) => n.type === 'SECTION')
  const found: { node: SceneNode; finding: CleanupFinding }[] = []
  let scanned = 0
  let lastReport = Date.now()

  const visit = async (node: SceneNode): Promise<void> => {
    scanned++
    await job.tick()
    if (Date.now() - lastReport > 250) {
      lastReport = Date.now()
      progress(`Katmanlar taranıyor · ${scanned} katman`)
    }
    const children = 'children' in node ? node.children : []
    const kinds = cleanupKinds({
      type: node.type,
      name: node.name,
      visible: node.visible,
      childCount: children.length,
      ...paintOf(node),
      parentType: node.parent?.type ?? 'PAGE',
      pageHasSections
    })
    if (kinds.length > 0) {
      found.push({
        node,
        finding: { nodeId: node.id, name: node.name, type: node.type, kinds, location: locationOf(node) }
      })
    }
    if (!node.visible || skipsChildren(node.type)) return
    for (const child of children) await visit(child)
  }

  progress('Katmanlar taranıyor…')
  for (const root of scope.roots) await visit(root)

  // Kanvastaki okuma sırası: yukarıdan aşağı, soldan sağa.
  const box = (n: SceneNode) => n.absoluteBoundingBox ?? { x: Infinity, y: Infinity }
  found.sort((a, b) => {
    const pa = box(a.node)
    const pb = box(b.node)
    return Math.abs(pa.y - pb.y) > 4 ? pa.y - pb.y : pa.x - pb.x
  })

  return { scope: scope.kind, scannedNodeCount: scanned, findings: found.map((f) => f.finding) }
}
