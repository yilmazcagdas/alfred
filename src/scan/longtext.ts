// Min-Max Testi: main tarafı (eski adı Uzun metin testi; olay adları LONG_TEXT_* kaldı).
//
// Soru: "Bu alan hangi değerde kırılır?" Seçili alandaki her fiyat/sayı ve metin TEK TEK büyütülür:
//   - sayı içeren metinde yalnızca sayı: şu anki basamakta en geniş değer (hepsi 9), sonra basamak basamak 99.999.999'a kadar;
//   - düz metin karakter karakter (ikili arama), kendi uzunluğu kadar (en az 20) eke kadar.
// Her adımda yazılır ve ölçülür; asıl hâlde olmayan yeni bir sorun (kesilme, taşma, çakışma, yanındakini itme/sıkıştırma)
// çıktığı ilk değer kırılma noktasıdır. Bir alan ölçülürken diğerleri asıl hâlindedir. Ölçüm bitince her şey asıl
// hâline döner; ekrandaki Asıl / Min / Max seçicisi alanları kanvasta en kısa ya da sığan en büyük hâle getirir.

import { emit, on } from '@create-figma-plugin/utilities'

import { findingTitle } from '../lib/finding-title'
import {
  charLength,
  digitSteps,
  exceeds,
  extend,
  findNumber,
  isLengthenable,
  overlaps,
  shortest,
  textCeiling,
  withMaxNumber,
  withMinNumber,
  type Box,
  type LongTextIssueKind,
  type NumberSlot
} from '../lib/long-text'
import { stripLibraryPrefix } from '../lib/names'
import type {
  EndLongTextHandler,
  LongTextFinding,
  LongTextPeekedHandler,
  LongTextProgressHandler,
  LongTextResult,
  LongTextResultHandler,
  LongTextView,
  LongTextViewedHandler,
  PeekLongTextHandler,
  RunLongTextHandler,
  ViewLongTextHandler
} from '../types'
import { collectVisibleText, currentScope, isScreen, locationOf } from './text'
import { Cancelled, latestOnly, type Job } from './work'
import { writeReplacements } from './write'

const MARK = 'alfred.longText'
/** Bir testte en fazla bu kadar alan ölçülür (her alan birkaç kez yazılıp ölçülür). */
const MAX_TEXTS = 150
/** Bir alan için izlenen komşu katman üst sınırı. */
const MAX_WATCH = 300
const FRAMEISH = new Set<NodeType>(['FRAME', 'INSTANCE', 'COMPONENT'])
const ORDER: LongTextIssueKind[] = ['truncated', 'clipped', 'overflow-self', 'overflow', 'collides', 'pushed', 'squeezed']

interface Target {
  text: TextNode
  owner: InstanceNode | null
  ref?: string
  original: string
  title: string
  slot: NumberSlot | null
  /** Alfred'in en son yazdığı değer (tasarımcı o arada değiştirdiyse dokunulmaz) */
  last: string
  min: string
  max: string
}

interface Issue {
  kind: LongTextIssueKind
  reason: string
}

/** Son testin alanları: Asıl / Min / Max görünümü için. */
let tested: Target[] = []

function display(name: string): string {
  return stripLibraryPrefix(name).trim() || name
}

/** Testin ölçü kökü: seçimi içeren ekran (yoksa sayfaya en yakın ata). Varyant setinde varyantın kendisi. */
function hostOf(node: SceneNode): SceneNode {
  let host: SceneNode = node
  let n: BaseNode | null = node
  let below: SceneNode = node
  while (n !== null && n.type !== 'PAGE') {
    if (isScreen(n)) {
      host = n as SceneNode
      break
    }
    host = n as SceneNode
    below = n as SceneNode
    n = n.parent
  }
  if (host.type === 'COMPONENT_SET') {
    let v: BaseNode | null = node
    while (v !== null && v.parent !== host) v = v.parent
    return (v as SceneNode | null) ?? below
  }
  return host
}

function boundsOf(node: SceneNode): Box | null {
  const r = 'absoluteRenderBounds' in node ? node.absoluteRenderBounds : null
  return r ?? node.absoluteBoundingBox
}

/** En yakın kutunun dışına çıkıyor mu; çıktığı kutulardan biri içeriği kırpıyorsa "kırpılıyor". */
function containerIssue(node: SceneNode, root: SceneNode): { kind: 'overflow' | 'clipped'; container: SceneNode } | null {
  const box = boundsOf(node)
  if (box === null) return null
  let first: SceneNode | null = null
  let clipper: SceneNode | null = null
  let n: BaseNode | null = node.parent
  while (n !== null && n.type !== 'PAGE') {
    if (FRAMEISH.has(n.type)) {
      const frame = n as FrameNode
      const outer = frame.absoluteBoundingBox
      if (outer !== null && exceeds(box, outer)) {
        if (first === null) first = frame
        if (clipper === null && frame.clipsContent) clipper = frame
      }
    }
    if (n.id === root.id) break
    n = n.parent
  }
  if (first === null) return null
  return clipper !== null ? { kind: 'clipped', container: clipper } : { kind: 'overflow', container: first }
}

/** Kutusu sabit metnin doğal yüksekliği kutuyu aşıyor mu (geçici bir ölçü kopyasıyla). */
function overflowsOwnBox(t: TextNode): boolean {
  const fixed = t.textAutoResize === 'NONE' || t.textAutoResize === 'TRUNCATE' || t.maxLines !== null
  if (!fixed) return false
  let probe: TextNode | null = null
  try {
    probe = t.clone()
    figma.currentPage.appendChild(probe)
    probe.textTruncation = 'DISABLED'
    probe.maxLines = null
    probe.textAutoResize = 'HEIGHT'
    return probe.height > t.height + 1
  } catch {
    return false
  } finally {
    if (probe !== null && !probe.removed) probe.remove()
  }
}

function isFreeLayout(node: SceneNode): boolean {
  const parent = node.parent
  if (parent === null || parent.type === 'PAGE') return false
  if ('layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE') return true
  return !('layoutMode' in parent) || parent.layoutMode === 'NONE'
}

/** Büyüyen metnin yolundaki kapların diğer çocukları: buton, ikon, komşu metin itilebilir ya da sıkışabilir. */
function watchList(target: TextNode, root: SceneNode): SceneNode[] {
  const list: SceneNode[] = []
  let n: BaseNode | null = target.parent
  while (n !== null && n.type !== 'PAGE' && list.length < MAX_WATCH) {
    if ('children' in n) {
      for (const child of n.children as readonly SceneNode[]) {
        if (child.id === target.id || !child.visible) continue
        list.push(child)
      }
    }
    if (n.id === root.id) break
    n = n.parent
  }
  return list
}

interface Probe {
  target: Target
  watch: SceneNode[]
  root: SceneNode
  widths: Map<string, number>
  base: Map<string, Issue>
}

/** Bu anki sorunlar (anahtar → sorun). Genişlikler verilirse daralan komşu da sorun. */
function issuesNow(p: Probe, widths: Map<string, number> | null): Map<string, Issue> {
  const out = new Map<string, Issue>()
  const node = p.target.text
  if (overflowsOwnBox(node)) {
    const truncated = node.textTruncation === 'ENDING'
    out.set(`self:${node.id}`, {
      kind: truncated ? 'truncated' : 'overflow-self',
      reason: truncated ? '… ile kesiliyor' : 'kutusuna sığmıyor, alta taşıyor'
    })
  }
  const c = containerIssue(node, p.root)
  if (c !== null)
    out.set(`${c.kind}:${node.id}:${c.container.id}`, {
      kind: c.kind,
      reason: c.kind === 'clipped' ? `${display(c.container.name)} içinde kırpılıyor` : `${display(c.container.name)} dışına taşıyor`
    })
  if (isFreeLayout(node) && node.parent !== null && 'children' in node.parent) {
    const a = boundsOf(node)
    for (const other of node.parent.children) {
      if (other.id === node.id || other.type !== 'TEXT' || !other.visible) continue
      const b = boundsOf(other)
      if (a === null || b === null || !overlaps(a, b)) continue
      out.set(`collides:${other.id}`, {
        kind: 'collides',
        reason: `“${findingTitle(other.characters, 0, 0, other.name)}” ile üst üste biniyor`
      })
    }
  }
  for (const w of p.watch) {
    if (w.removed) continue
    const wc = containerIssue(w, p.root)
    if (wc !== null)
      out.set(`pushed:${w.id}:${wc.container.id}`, {
        kind: 'pushed',
        reason: `${display(w.name)} ${wc.kind === 'clipped' ? 'kırpılıyor' : `${display(wc.container.name)} dışına itiliyor`}`
      })
    const before = widths?.get(w.id)
    if (before !== undefined && w.width < before - 1)
      out.set(`squeezed:${w.id}`, { kind: 'squeezed', reason: `${display(w.name)} sıkışıyor` })
  }
  return out
}

/** Asıl hâlde olmayan ilk (en ağır) sorun; yoksa null. */
function newIssue(p: Probe): Issue | null {
  let worst: Issue | null = null
  for (const [key, issue] of Array.from(issuesNow(p, p.widths))) {
    if (p.base.has(key)) continue
    if (worst === null || ORDER.indexOf(issue.kind) < ORDER.indexOf(worst.kind)) worst = issue
  }
  return worst
}

function propertyOwner(node: SceneNode, ref: string): InstanceNode | null {
  let current: BaseNode | null = node.parent
  while (current !== null && current.type !== 'PAGE') {
    if (current.type === 'INSTANCE' && ref in current.componentProperties) return current
    current = current.parent
  }
  return null
}

function propValue(owner: InstanceNode, ref: string): string | null {
  const v = owner.componentProperties[ref]?.value
  return typeof v === 'string' ? v : null
}

function currentValue(t: Target): string | null {
  if (t.text.removed) return null
  if (t.owner !== null && t.ref !== undefined) return t.owner.removed ? null : propValue(t.owner, t.ref)
  return t.text.characters
}

async function put(t: Target, value: string): Promise<void> {
  if (t.owner !== null && t.ref !== undefined) {
    t.owner.setProperties({ [t.ref]: value })
  } else {
    const from = t.text.characters
    let p = 0
    while (p < from.length && p < value.length && from[p] === value[p]) p++
    await writeReplacements(t.text, [{ start: p, end: from.length, text: value.slice(p) }])
  }
  t.last = value
}

/** Alanları asıl / en kısa / sığan en büyük hâle getirir; tasarımcının o arada değiştirdiğine dokunmaz. */
async function view(which: LongTextView): Promise<number> {
  let count = 0
  for (const t of tested) {
    try {
      if (currentValue(t) !== t.last) continue
      const value = which === 'min' ? t.min : which === 'max' ? t.max : t.original
      if (value === t.last) continue
      await put(t, value)
      count++
    } catch {
      // Silinmiş / kilitli katman atlanır.
    }
  }
  if (count > 0) figma.commitUndo()
  return count
}

async function testNumber(t: Target, p: Probe, slot: NumberSlot, job: Job): Promise<LongTextFinding> {
  let fits: string | null = null
  for (const digits of digitSteps(slot)) {
    const value = withMaxNumber(t.original, slot, digits)
    await put(t, value)
    const issue = newIssue(p)
    await job.tick()
    if (issue !== null) {
      t.max = fits ?? t.original
      return base(t, { kind: 'number', breaks: true, fits, breakAt: value.trim(), reason: issue.reason })
    }
    fits = value.trim()
  }
  t.max = fits === null ? t.original : withMaxNumber(t.original, slot, digitSteps(slot).slice(-1)[0])
  return base(t, { kind: 'number', breaks: false, fits })
}

async function testText(t: Target, p: Probe, job: Job): Promise<LongTextFinding> {
  const len = charLength(t.original)
  const ceiling = textCeiling(t.original)
  const at = async (extra: number): Promise<Issue | null> => {
    await put(t, extend(t.original, extra))
    const issue = newIssue(p)
    await job.tick()
    return issue
  }
  const top = await at(ceiling)
  if (top === null) {
    t.max = extend(t.original, ceiling)
    return base(t, { kind: 'text', breaks: false, fits: `${len + ceiling} karakter`, length: len })
  }
  let lo = 0
  let hi = ceiling
  let reason = top.reason
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    const issue = await at(mid)
    if (issue === null) lo = mid
    else {
      hi = mid
      reason = issue.reason
    }
  }
  t.max = extend(t.original, lo)
  return base(t, {
    kind: 'text',
    breaks: true,
    fits: `${len + lo} karakter`,
    breakAt: `${len + hi} karakter`,
    reason,
    length: len
  })
}

function base(t: Target, rest: Omit<LongTextFinding, 'id' | 'nodeId' | 'title' | 'location'>): LongTextFinding {
  return { id: t.text.id, nodeId: t.text.id, title: t.title, location: locationOf(t.text), ...rest }
}

async function run(job: Job, progress: (text: string) => void): Promise<LongTextResult> {
  // Yeniden test: önceki testin Min/Max görünümü açık kalmışsa önce asıl hâle (yoksa büyütülmüş hâl "asıl" sanılır).
  await view('original')
  tested = []
  const result: LongTextResult = { state: 'done', tested: 0, skipped: 0, capped: false, findings: [] }

  const scope = currentScope()
  let roots: SceneNode[] = scope.kind === 'selection' ? scope.roots.filter((n) => !n.removed) : []
  if (roots.length === 0) return { ...result, state: 'none' }
  roots = roots.flatMap((r) => (r.type === 'COMPONENT_SET' ? [...r.children] : [r]))

  progress('Alanlar toplanıyor')
  const all = await collectVisibleText(roots, job)
  const seenProp = new Set<string>()
  let targets: Target[] = []
  for (const text of all) {
    const ref = text.componentPropertyReferences?.characters
    const owner = ref === undefined ? null : propertyOwner(text, ref)
    if (owner !== null && ref !== undefined) {
      // Aynı property'ye bağlı iki metin tek alan.
      const key = `${owner.id}|${ref}`
      if (seenProp.has(key)) continue
      seenProp.add(key)
    }
    const original = owner !== null && ref !== undefined ? (propValue(owner, ref) ?? text.characters) : text.characters
    const slot = findNumber(original)
    if (slot === null && !isLengthenable(original)) continue
    if (text.hasMissingFont) {
      result.skipped++
      continue
    }
    targets.push({
      text,
      owner,
      ref: owner === null ? undefined : ref,
      original,
      title: findingTitle(original, 0, 0, text.name),
      slot,
      last: original,
      min: slot !== null ? withMinNumber(original, slot) : shortest(original),
      max: original
    })
  }
  if (targets.length > MAX_TEXTS) {
    targets = targets.slice(0, MAX_TEXTS)
    result.capped = true
  }
  if (targets.length === 0) return result

  try {
    await Promise.all(
      targets.flatMap((t) => t.text.getRangeAllFontNames(0, t.text.characters.length)).map((f) => figma.loadFontAsync(f))
    )
  } catch {
    // Tek tek yüklenemeyen font yazarken hata verir, o alan atlanır.
  }

  tested = targets
  const findings: LongTextFinding[] = []
  let done = 0
  try {
    for (const t of targets) {
      done++
      progress(`Sınırlar ölçülüyor · ${done}/${targets.length}`)
      const root = hostOf(t.text)
      const watch = watchList(t.text, root)
      const probe: Probe = { target: t, watch, root, widths: new Map(), base: new Map() }
      for (const w of watch) probe.widths.set(w.id, w.width)
      probe.base = issuesNow(probe, null)
      try {
        findings.push(t.slot !== null ? await testNumber(t, probe, t.slot, job) : await testText(t, probe, job))
        result.tested++
      } catch (error) {
        if (error instanceof Cancelled) throw error
        result.skipped++
      } finally {
        if (t.last !== t.original) await put(t, t.original)
      }
      await job.tick()
    }
  } catch (error) {
    await view('original')
    throw error
  }
  // Kırılanlar önce; sonra ekrandaki sıra.
  result.findings = findings.filter((f) => f.breaks).concat(findings.filter((f) => !f.breaks))
  figma.commitUndo()
  return result
}

export function registerLongText(): void {
  // Eski sürümün (sağdaki test kopyası) yarıda kalmış kopyaları.
  for (const n of figma.currentPage.children) if (n.getPluginData(MARK) === '1') n.remove()

  const jobs = latestOnly()
  on<PeekLongTextHandler>('PEEK_LONG_TEXT', () => {
    const scope = currentScope()
    emit<LongTextPeekedHandler>('LONG_TEXT_PEEKED', scope.kind === 'selection' && scope.roots.length > 0)
  })
  on<RunLongTextHandler>('RUN_LONG_TEXT', () => {
    const job = jobs.start()
    run(job, (text) => {
      if (!job.cancelled) emit<LongTextProgressHandler>('LONG_TEXT_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<LongTextResultHandler>('LONG_TEXT_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: Min-Max testi', error)
        emit<LongTextResultHandler>('LONG_TEXT_RESULT', {
          state: 'error',
          tested: 0,
          skipped: 0,
          capped: false,
          findings: [],
          error: String(error)
        })
      })
  })
  on<ViewLongTextHandler>('VIEW_LONG_TEXT', (which) => {
    void view(which).then((count) => emit<LongTextViewedHandler>('LONG_TEXT_VIEWED', which, count))
  })
  // Ekrandan çıkış, Bitti ya da test sürerken Vazgeç: ölçüm durur, alanlar asıl hâline döner (test tasarımı değiştirmez).
  on<EndLongTextHandler>('END_LONG_TEXT', () => {
    jobs.cancel()
    void view('original')
  })
}
