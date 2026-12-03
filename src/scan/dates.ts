// Tarihler: main tarafı. Tarama salt okuma; uygulama yalnızca kullanıcının onayladığı değişiklikleri yazar.

import { findDates, isPast, parseWritten, todayOf, toIso, writtenToday, type DateMatch, type WrittenDates } from '../lib/dates'
import { findingTitle } from '../lib/finding-title'
import type { DateEdit, DateFinding, DatesApplyResult, DatesScanResult } from '../types'
import { collectVisibleText, currentScope, locationOf, screenOf } from './text'
import type { Job } from './work'
import { writeReplacements } from './write'

function layerTitle(node: TextNode): string {
  // Figma metin katmanını içeriğiyle adlandırır; o durumda üst katmanın adı daha anlamlı.
  const auto = node.name.trim() === node.characters.trim() || node.autoRename
  if (auto && node.parent !== null && node.parent.type !== 'PAGE') return node.parent.name
  return node.name
}

/**
 * Alfred'in bugün yazdığı tarihler sayfaya not edilir (bkz. `WrittenDates`). Bileşen kopyasının içindeki katmana
 * not yazılamayabildiği için not katmanda değil sayfada durur.
 */
const WRITTEN_KEY = 'alfred.datesWritten'

function readWritten(today: ReturnType<typeof todayOf>): WrittenDates {
  let raw = ''
  try {
    raw = figma.currentPage.getPluginData(WRITTEN_KEY)
  } catch {
    // okunamazsa not yok sayılır
  }
  return parseWritten(raw, today)
}

/** Geçmişte kalmış ve Alfred'in bugün bilerek yazdığı bir tarih değil. */
function isStale(m: DateMatch, node: TextNode, characters: string, today: ReturnType<typeof todayOf>, written: WrittenDates): boolean {
  return isPast(m, today) && !writtenToday(written, node.id, characters, m)
}

/** Tüm tarih biçimlerinde gün rakamla yazılır; rakamsız metinde regex hiç çalıştırılmaz. */
const HAS_DIGIT = /\d/

/** Kapsamdaki tüm tarihler ve bunların geçmişte kalanları. Uzun listede Figma'ya sıra verir. */
export async function countDates(nodes: readonly TextNode[], job: Job): Promise<{ all: number; past: number }> {
  const today = todayOf(new Date())
  const written = readWritten(today)
  let all = 0
  let past = 0
  for (const node of nodes) {
    const characters = node.characters
    if (HAS_DIGIT.test(characters)) {
      for (const m of findDates(characters, today)) {
        all += 1
        if (isStale(m, node, characters, today, written)) past += 1
      }
    }
    await job.tick()
  }
  return { all, past }
}

/** Kanvastaki konum (sol üst köşe). */
function positionOf(node: SceneNode): { x: number; y: number } {
  const t = node.absoluteTransform
  return { x: t[0][2], y: t[1][2] }
}

/**
 * Okuma sırası: önce ekranlar (yukarıdan aşağı, soldan sağa), ekranın içinde katmanlar
 * (yukarıdan aşağı, aynı satırda soldan sağa), aynı katmanda metindeki sıra.
 * Sıralı modlar ("Yeniden eskiye" / "Eskiden yeniye") bu sıraya göre tarih dağıtır.
 */
export function readingOrder<T extends SceneNode>(nodes: readonly T[]): T[] {
  // Aynı satırdaki küçük dikey kaymalar (baseline farkı) sırayı bozmasın.
  const ROW_TOLERANCE = 4
  // Aynı ekrandaki katmanlar ekranın konumunu bir kez okutur.
  const screenPos = new Map<string, { x: number; y: number }>()
  const keyed = nodes.map((node) => {
    const screen = screenOf(node)
    const screenId = screen?.id ?? ''
    let sp = screenPos.get(screenId)
    if (sp === undefined) {
      sp = screen !== null && 'absoluteTransform' in screen ? positionOf(screen as SceneNode) : { x: 0, y: 0 }
      screenPos.set(screenId, sp)
    }
    return { node, screenId, sp, p: positionOf(node) }
  })
  const cmp = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.abs(a.y - b.y) > ROW_TOLERANCE ? a.y - b.y : a.x - b.x
  keyed.sort((a, b) => {
    if (a.screenId !== b.screenId) return cmp(a.sp, b.sp) || (a.screenId < b.screenId ? -1 : 1)
    return cmp(a.p, b.p)
  })
  return keyed.map((k) => k.node)
}

export async function scanDates(job: Job): Promise<DatesScanResult> {
  const today = todayOf(new Date())
  const written = readWritten(today)
  const scope = currentScope()
  const texts = await collectVisibleText(scope.roots, job)
  // Önce tarih ara, sonra yalnızca tarih bulunan katmanların konumunu/ekranını oku:
  // konum ve ata okumak pahalı, büyük sayfada metinlerin çok azında tarih var.
  const hits: { node: TextNode; characters: string; matches: DateMatch[] }[] = []
  for (const node of texts) {
    const characters = node.characters
    if (HAS_DIGIT.test(characters)) {
      const matches = findDates(characters, today).filter((m) => isStale(m, node, characters, today, written))
      if (matches.length > 0) hits.push({ node, characters, matches })
    }
    await job.tick()
  }
  const byNode = new Map(hits.map((h) => [h.node.id, h]))
  const findings: DateFinding[] = []
  for (const node of readingOrder(hits.map((h) => h.node))) {
    const { characters, matches } = byNode.get(node.id) as (typeof hits)[number]
    const screenId = screenOf(node)?.id ?? null
    const location = locationOf(node)
    const title = layerTitle(node)
    for (const match of matches) {
      findings.push({
        id: `${node.id}:${match.start}`,
        nodeId: node.id,
        title: findingTitle(characters, match.start, match.end, title),
        location,
        screenId,
        characters,
        match
      })
    }
    await job.tick()
  }
  return { todayIso: toIso(today), scope: scope.kind, scannedTextCount: texts.length, findings }
}

export async function applyDates(edits: DateEdit[]): Promise<DatesApplyResult> {
  const result: DatesApplyResult = { updatedDates: 0, updatedLayers: 0, skipped: [] }
  const written = readWritten(todayOf(new Date()))
  for (const edit of edits) {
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
      await writeReplacements(node, edit.replacements)
      result.updatedDates += edit.replacements.length
      result.updatedLayers += 1
      // Aynı gün aynı katmana ikinci yazım: önceki yazılanlar da Alfred'in, not birleşir.
      const prev = written.nodes[node.id]
      const kept = prev !== undefined && prev.text === edit.expected ? prev.dates : []
      written.nodes[node.id] = { text: node.characters, dates: [...kept, ...edit.replacements.map((r) => r.text)] }
    } catch (error) {
      result.skipped.push({ nodeId: node.id, title: node.name, reason: `Yazılamadı: ${String(error)}` })
    }
  }
  try {
    figma.currentPage.setPluginData(WRITTEN_KEY, JSON.stringify(written))
  } catch {
    // not yazılamazsa sıralı tarihler bir sonraki taramada yeniden listelenir; güncelleme yine geçerli
  }
  // Tüm değişiklikler tek geri alma adımı olsun.
  figma.commitUndo()
  return result
}
