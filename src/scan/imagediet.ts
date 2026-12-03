// Fit Görsel: main tarafı. Tarama salt okuma; küçültme görseli tarayıcıda (UI) yeniden yazdırır, sonra
// aynı görseli taşıyan katmanların dolgusunu yenisine çevirir.
//
// Kütüphaneden gelen görsele dokunulmaz: bileşen kopyasının içindeki görsel yalnızca tasarımcı onu değiştirdiyse
// (fills override) listelenir; değiştirmediyse görsel ana bileşende (sistem/bileşen kütüphanesi) yaşar.

import { isTemplateSectionName } from '../lib/names'
import {
  combinedScale,
  displayScale,
  imageKind,
  MIN_BYTES,
  targetSize,
  worthIt,
  type ScaleMode,
  type Transform2D
} from '../lib/image-diet'
import type { ImageDietFinding, ImageDietOutcome, ImageDietScanResult, ImageEncodeRequest } from '../types'
import { currentScope, locationOf } from './text'
import type { Job } from './work'

/**
 * Bu oturumda Alfred'in yazdığı ve "zaten hafif" bulduğu görseller: yeniden taramada listelenmez
 * (aynı JPEG'i ikinci kez sıkıştırmak kaliteyi düşürür, hafif olanı her seferinde denemek boşuna).
 */
const dieted = new Set<string>()
const light = new Set<string>()

/** Alfred'in bırakılan görselden eklediği görsel: zaten küçültüldü, yeniden listelenmez. */
export function markDieted(hash: string): void {
  dieted.add(hash)
}

type Use = { node: SceneNode; layer: { width: number; height: number }; mode: ScaleMode; transform: Transform2D | null }

function imagePaints(node: SceneNode): ImagePaint[] {
  if (!('fills' in node) || !Array.isArray(node.fills)) return []
  return (node.fills as Paint[]).filter(
    (p): p is ImagePaint => p.type === 'IMAGE' && p.visible !== false && p.imageHash !== null && (p.opacity ?? 1) > 0
  )
}

export async function scanImages(job: Job, progress: (text: string) => void): Promise<ImageDietScanResult> {
  const scope = currentScope()
  const uses = new Map<string, Use[]>()
  let scanned = 0
  let lastReport = Date.now()

  /** fillOverrides: içinde bulunulan bileşen kopyalarında dolgusu değiştirilmiş katmanlar; kopya dışında null. */
  const visit = async (node: SceneNode, fillOverrides: Set<string> | null): Promise<void> => {
    scanned++
    await job.tick()
    if (Date.now() - lastReport > 250) {
      lastReport = Date.now()
      progress(`Katmanlar taranıyor · ${scanned} katman`)
    }
    if (!node.visible) return
    if (node.type === 'SECTION' && isTemplateSectionName(node.name)) return
    let overrides = fillOverrides
    if (node.type === 'INSTANCE') {
      overrides = new Set(fillOverrides ?? [])
      for (const o of node.overrides) if (o.overriddenFields.includes('fills')) overrides.add(o.id)
    }
    const editable = overrides === null || overrides.has(node.id)
    if (editable) {
      for (const paint of imagePaints(node)) {
        const list = uses.get(paint.imageHash as string) ?? []
        list.push({
          node,
          layer: { width: node.width, height: node.height },
          mode: paint.scaleMode,
          transform: paint.scaleMode === 'CROP' ? ((paint.imageTransform ?? null) as Transform2D | null) : null
        })
        uses.set(paint.imageHash as string, list)
      }
    }
    if ('children' in node) for (const child of node.children) await visit(child, overrides)
  }

  progress('Katmanlar taranıyor…')
  for (const root of scope.roots) await visit(root, null)

  const findings: ImageDietFinding[] = []
  let read = 0
  const hashes = Array.from(uses.keys()).filter((h) => !dieted.has(h) && !light.has(h))
  for (const hash of hashes) {
    await job.tick()
    read++
    progress(`Görseller okunuyor · ${read} / ${hashes.length}`)
    const image = figma.getImageByHash(hash)
    if (image === null) continue
    let size: { width: number; height: number }
    let bytes: Uint8Array
    try {
      size = await image.getSizeAsync()
      bytes = await image.getBytesAsync()
    } catch {
      continue
    }
    const kind = imageKind(bytes)
    if (kind !== 'png' && kind !== 'jpeg') continue // GIF hareketli olabilir
    if (bytes.length < MIN_BYTES) continue
    const list = uses.get(hash) as Use[]
    const scale = combinedScale(list.map((u) => displayScale(u.layer, size, u.mode, u.transform)))
    const target = targetSize(size, scale)
    const first = list[0].node
    findings.push({
      hash,
      nodeIds: list.map((u) => u.node.id),
      name: first.name,
      location: locationOf(first),
      kind,
      width: size.width,
      height: size.height,
      targetWidth: target.width,
      targetHeight: target.height,
      bytes: bytes.length
    })
  }
  if (job.cancelled) return { scope: scope.kind, findings: [] }

  findings.sort((a, b) => b.bytes - a.bytes)
  return { scope: scope.kind, findings }
}

export type EncodeRequest = Omit<ImageEncodeRequest, 'id'>

/**
 * Ön hesap: taramadan sonra her görsel büyükten küçüğe gerçekten yeniden yazdırılır (UI sonucu saklar, küçült
 * deyince yeniden yazmaz), satırda "1,1 MB → 240 KB · %78" görünür. %10'dan az kazandıran "zaten hafif" sayılır.
 * Yeni tarama ya da küçültme başlayınca durur (job iptal).
 */
export async function estimateImages(
  job: Job,
  findings: readonly ImageDietFinding[],
  encode: (request: EncodeRequest) => Promise<Uint8Array | null>
): Promise<void> {
  for (const f of findings) {
    await job.tick()
    const image = figma.getImageByHash(f.hash)
    if (image === null) continue
    let bytes: Uint8Array
    try {
      bytes = await image.getBytesAsync()
    } catch {
      continue
    }
    if (job.cancelled) return
    const out = await encode({ purpose: 'estimate', hash: f.hash, bytes, kind: f.kind, width: f.targetWidth, height: f.targetHeight })
    if (out !== null && !worthIt(bytes.length, out.length)) light.add(f.hash)
  }
}

/** Dolgularda eski görseli yenisiyle değiştirir; ölçek modu, kırpma ve filtreler aynı kalır. */
async function replaceImage(nodeIds: readonly string[], from: string, to: string): Promise<void> {
  for (const id of nodeIds) {
    const node = await figma.getNodeByIdAsync(id)
    if (node === null || node.removed || !('fills' in node) || !Array.isArray(node.fills)) continue
    const fills = node.fills as Paint[]
    if (!fills.some((p) => p.type === 'IMAGE' && p.imageHash === from)) continue
    ;(node as GeometryMixin).fills = fills.map((p) => (p.type === 'IMAGE' && p.imageHash === from ? { ...p, imageHash: to } : p))
  }
}

/**
 * Görselleri sırayla küçültür: baytlar UI'a gider, yeniden yazılmış hâli döner; en az %10 hafiflediyse katmanlara
 * yazılır. Geri alma adımını çağıran işler (tek commitUndo).
 */
export async function compressImages(
  findings: readonly ImageDietFinding[],
  encode: (request: EncodeRequest) => Promise<Uint8Array | null>,
  report: (outcome: ImageDietOutcome) => void
): Promise<ImageDietOutcome[]> {
  const outcomes: ImageDietOutcome[] = []
  for (const f of findings) {
    let outcome: ImageDietOutcome = { hash: f.hash, status: 'failed', before: f.bytes, after: f.bytes }
    try {
      const image = figma.getImageByHash(f.hash)
      if (image !== null) {
        const bytes = await image.getBytesAsync()
        outcome.before = outcome.after = bytes.length
        const out = await encode({ purpose: 'write', hash: f.hash, bytes, kind: f.kind, width: f.targetWidth, height: f.targetHeight })
        if (out !== null && worthIt(bytes.length, out.length)) {
          const next = figma.createImage(out)
          await replaceImage(f.nodeIds, f.hash, next.hash)
          dieted.add(next.hash)
          outcome = { hash: f.hash, status: 'done', before: bytes.length, after: out.length }
        } else if (out !== null) {
          light.add(f.hash)
          outcome.status = 'light'
        }
      }
    } catch (error) {
      console.error('Alfred: Fit Görsel', error)
    }
    outcomes.push(outcome)
    report(outcome)
  }
  return outcomes
}
