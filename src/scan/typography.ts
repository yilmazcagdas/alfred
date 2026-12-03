// Detach Avcısı · tipografi: metin stili koparılmış (ya da hiç bağlanmamış) metin katmanları. Main tarafı.
//
// Aday: görünür, boş olmayan TEXT; stili yok (`textStyleId === ''`) ya da bir parçası stilsiz (karışık). Adayları
// Sihirli Sayı Bulucu'nun taraması toplar (`scanTokens`): kopyanın içinde yalnızca tasarımcının kopyada stili kopardığı
// metin (en dıştaki kopyanın `overrides`'ında `textStyleId`). Kesin eşleşenler Detach Avcısı'nda, kalanlar Sihirli'de.
//
// sistem metin stilleri her taramada canlı (kesin kural 4): adlar + key REST'ten (`tokenTextStyles`), değerler
// `importStyleByKeyAsync` ile, oturum boyu bellekte. Yalnızca aday metin varsa import edilir (dosyaya iz bırakmasın).
// Uygula: stilsiz parçalar önerilen sistem stiline bağlanır (`setRangeTextStyleIdAsync`), tek ⌘Z (çağıran commit eder).

import { findingTitle } from '../lib/finding-title'
import { describeSpec, fullKey, matchTextStyle, type StyleSpec, type TypeSpec } from '../lib/typography'
import { tokenTextStyles } from '../notify/libraries'
import type { TypeFinding } from '../types'
import { locationOf } from './text'
import type { Job } from './work'

const CONCURRENCY = 8
const FIELDS = ['textStyleId', 'fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration'] as const

export interface TypeCandidate {
  node: TextNode
  inInstance: boolean
  /** En dıştaki kopya (kopyanın içindeyse): ana bileşendeki karşılığın stili okunur */
  top?: InstanceNode
}

/** Kopya dışındaki metin: stilsiz ya da karışıksa aday. */
export function isTypeCandidate(node: TextNode): boolean {
  return node.textStyleId !== '' ? node.textStyleId === figma.mixed : node.characters.trim() !== ''
}

/**
 * Kopyadaki katmanın ana bileşendeki karşılığı: en dıştaki kopyadan katmana giden çocuk sırası ana bileşende izlenir.
 * (Kütüphane bileşeninde alt katman kimlikleri kopyanınkinden türetilemiyor; MCP ile görüldü.)
 */
export async function counterpart(node: SceneNode, top: InstanceNode): Promise<SceneNode | null> {
  const main = await top.getMainComponentAsync().catch(() => null)
  if (main === null) return null
  const path: number[] = []
  let current: BaseNode = node
  while (current.id !== top.id) {
    const parent: BaseNode | null = current.parent
    if (parent === null || !('children' in parent)) return null
    path.unshift((parent.children as readonly BaseNode[]).indexOf(current))
    current = parent
  }
  let target: SceneNode = main
  for (const i of path) {
    if (!('children' in target) || target.children[i] === undefined) return null
    target = target.children[i]
  }
  return target
}

async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await run(items[next++])
    })
  )
}

function specOf(t: {
  fontName: FontName
  fontSize: number
  lineHeight: LineHeight
  letterSpacing: LetterSpacing
  textCase: TextCase
  textDecoration: TextDecoration
}): TypeSpec {
  return {
    family: t.fontName.family,
    style: t.fontName.style,
    size: t.fontSize,
    lineHeight: t.lineHeight.unit === 'AUTO' ? { unit: 'AUTO' } : { unit: t.lineHeight.unit, value: t.lineHeight.value },
    letterSpacing: { unit: t.letterSpacing.unit, value: t.letterSpacing.value },
    textCase: t.textCase,
    textDecoration: t.textDecoration
  }
}

let stylesRequest: Promise<StyleSpec[]> | null = null

/** sistem metin stillerinin değerleri. Token yoksa null; okunamazsa hata fırlatır. */
async function loadSystemStyles(): Promise<StyleSpec[] | null> {
  const list = await tokenTextStyles()
  if (list === null) return null
  if (stylesRequest === null) {
    const request = (async () => {
      const out: StyleSpec[] = []
      await pool(list, CONCURRENCY, async ({ key, name }) => {
        try {
          const style = await figma.importStyleByKeyAsync(key)
          if (style.type === 'TEXT') out.push({ key, name, ...specOf(style) })
        } catch {
          // Gizli/silinmiş stil: atlanır.
        }
      })
      return out
    })()
    stylesRequest = request
    request.then(
      (styles) => {
        if (styles.length === 0 && stylesRequest === request) stylesRequest = null
      },
      () => {
        if (stylesRequest === request) stylesRequest = null
      }
    )
  }
  return stylesRequest
}

/** Uygulama öncesi stilleri ısıtır (Detach Avcısı taramayla aynı anda başlatır). Hata sessiz. */
export function prefetchSystemStyles(): void {
  loadSystemStyles().catch(() => undefined)
}

/** Tek tip (karışık olmayan) stilsiz metin: değerler doğrudan düğümden, segment çağrısı yok. */
function uniformSpec(node: TextNode): TypeSpec | null {
  const { fontName, fontSize, lineHeight, letterSpacing, textCase, textDecoration } = node
  if (
    node.textStyleId !== '' ||
    fontName === figma.mixed ||
    fontSize === figma.mixed ||
    lineHeight === figma.mixed ||
    letterSpacing === figma.mixed ||
    textCase === figma.mixed ||
    textDecoration === figma.mixed
  )
    return null
  return specOf({ fontName, fontSize, lineHeight, letterSpacing, textCase, textDecoration })
}

/**
 * `keep`: bulgu yalnızca bu true dönerse kurulur (başlık ve konum okunur). Detach Avcısı yalnızca kesinleri,
 * Sihirli kalanları tutar; atılacak metin için konum hiç hesaplanmaz.
 */
export async function scanTypography(
  candidates: TypeCandidate[],
  job: Job,
  progress: (text: string) => void,
  keep: (certain: boolean) => boolean = () => true
): Promise<{ findings: TypeFinding[]; unavailable?: string }> {
  if (candidates.length === 0) return { findings: [] }
  progress(`Metin stilleri karşılaştırılıyor · ${candidates.length} metin`)
  // sistem stilleri okunamasa da kopyadaki koparma (ana bileşenle karşılaştırma) yine bulunur.
  let styles: StyleSpec[] | null = null
  let unavailable: string | undefined
  try {
    styles = await loadSystemStyles()
    if (styles === null) unavailable = 'Figma bağlantısı yok: kopya dışındaki metin stilleri kontrol edilmedi.'
    else if (styles.length === 0) unavailable = 'Metin stilleri okunamadı.'
  } catch (error) {
    unavailable = `Metin stilleri okunamadı (${String(error)}).`
  }

  const findings: TypeFinding[] = []
  for (const { node, inInstance, top } of candidates) {
    await job.tick()
    if (node.removed) continue
    // Kopyadaki metin: ana bileşende bir stile bağlıysa tasarımcı stili kopyada koparmış (en sağlam kanıt).
    // Öneri o stil, değerler değişmiş olsa bile kesin.
    if (top !== undefined) {
      const cp = await counterpart(node, top)
      const styleId = cp !== null && cp.type === 'TEXT' && typeof cp.textStyleId === 'string' ? cp.textStyleId : ''
      const style = styleId === '' ? null : await figma.getStyleByIdAsync(styleId).catch(() => null)
      if (style !== null && style.type === 'TEXT') {
        if (!keep(true)) continue
        const spec = uniformSpec(node)
        findings.push({
          nodeId: node.id,
          title: findingTitle(node.characters, 0, 0, node.name),
          spec: spec !== null ? describeSpec(spec) : 'Karışık değerler',
          styleName: style.name,
          styleKey: style.key,
          styleId: style.id,
          certain: true,
          inInstance,
          ranges: [{ start: 0, end: node.characters.length }],
          location: locationOf(node)
        })
        continue
      }
    }
    if (styles === null || styles.length === 0) continue
    const uniform = uniformSpec(node)
    if (uniform !== null) {
      const match = matchTextStyle(uniform, styles)
      if (!keep(match?.certain === true)) continue
      findings.push({
        nodeId: node.id,
        title: findingTitle(node.characters, 0, 0, node.name),
        spec: describeSpec(uniform),
        styleName: match?.style.name,
        styleKey: match?.style.key,
        certain: match?.certain === true,
        inInstance,
        ranges: [{ start: 0, end: node.characters.length }],
        location: locationOf(node)
      })
      continue
    }
    const segments = node.getStyledTextSegments([...FIELDS])
    // Stilsiz parçalar değerlerine göre gruplanır; en uzun grup bulgu olur (kalanlar düzeltmeden sonra çıkar).
    const groups = new Map<string, { spec: TypeSpec; ranges: { start: number; end: number }[]; length: number }>()
    for (const s of segments) {
      if (s.textStyleId !== '' || s.characters.trim() === '') continue
      const spec = specOf(s)
      const key = fullKey(spec)
      const g = groups.get(key) ?? { spec, ranges: [], length: 0 }
      g.ranges.push({ start: s.start, end: s.end })
      g.length += s.end - s.start
      groups.set(key, g)
    }
    const group = Array.from(groups.values()).sort((a, b) => b.length - a.length)[0]
    if (group === undefined) continue
    const match = matchTextStyle(group.spec, styles)
    if (!keep(match?.certain === true)) continue
    findings.push({
      nodeId: node.id,
      title: findingTitle(node.characters, 0, 0, node.name),
      spec: describeSpec(group.spec),
      styleName: match?.style.name,
      styleKey: match?.style.key,
      certain: match?.certain === true,
      inInstance,
      ranges: group.ranges,
      location: locationOf(node)
    })
  }
  return { findings, unavailable }
}

export async function applyTextStyles(
  texts: { nodeId: string; styleKey: string; styleId?: string; ranges: { start: number; end: number }[] }[]
): Promise<{ styled: string[]; skipped: { nodeId: string; reason: string }[] }> {
  const styled: string[] = []
  const skipped: { nodeId: string; reason: string }[] = []
  for (const item of texts) {
    const node = await figma.getNodeByIdAsync(item.nodeId)
    if (node === null || node.removed || node.type !== 'TEXT') {
      skipped.push({ nodeId: item.nodeId, reason: 'Katman artık yok.' })
      continue
    }
    if (node.hasMissingFont) {
      skipped.push({ nodeId: item.nodeId, reason: 'Metnin fontu bu bilgisayarda yok.' })
      continue
    }
    try {
      const local = item.styleId !== undefined ? await figma.getStyleByIdAsync(item.styleId).catch(() => null) : null
      const style = local ?? (await figma.importStyleByKeyAsync(item.styleKey))
      if (style.type !== 'TEXT') throw new Error('metin stili değil')
      await figma.loadFontAsync(style.fontName)
      await Promise.all(node.getRangeAllFontNames(0, node.characters.length).map((f) => figma.loadFontAsync(f)))
      let changed = false
      for (const r of item.ranges) {
        // Tarama anından beri değiştiyse (metin kısaldı, parça stillendi) dokunulmaz.
        if (r.end > node.characters.length || node.getRangeTextStyleId(r.start, r.end) !== '') continue
        await node.setRangeTextStyleIdAsync(r.start, r.end, style.id)
        changed = true
      }
      if (changed) styled.push(item.nodeId)
      else skipped.push({ nodeId: item.nodeId, reason: 'Metin taramadan sonra değişmiş.' })
    } catch (error) {
      skipped.push({ nodeId: item.nodeId, reason: `Stil bağlanamadı (${String(error)}).` })
    }
  }
  return { styled, skipped }
}
