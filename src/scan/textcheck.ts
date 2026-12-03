// Metin: main tarafı. Tarama salt okuma; uygulama yalnızca kullanıcının onayladığı düzeltmeleri yazar.

import { config } from '../config'
import { createDictionary, findTextIssues, type Dictionary } from '../lib/text-rules'
import { EN_WORDS, SUFFIXES, TR_WORDS } from '../lib/tr-words'
import type { DateEdit, TextApplyResult, TextFinding, TextScanResult } from '../types'
import { isProductCardSetName, normalizeName } from '../lib/names'
import { consistencyRole, findInconsistencies, inconsistencyCandidates } from '../lib/text-consistency'
import { apostropheIssues, caseIssues, type TextRole } from '../lib/text-style'
import { getComponentSetName } from '../selection'
import { readingOrder } from './dates'
import { ignoredWords } from './ignored'
import { collectVisibleText, currentScope, inSellerData, inCustomerCard, locationOf } from './text'
import type { Job } from './work'
import { writeReplacements } from './write'

// Sözlük ilk taramada bir kez kurulur, plugin açık kaldıkça tekrar kullanılır.
let dictionary: Dictionary | null = null
/** Şirketin kendi kelimeleri (writing-rules.json `extraWords`) sık kelime sayılır: yanlış alarm vermesin. */
const companyWords = () => {
  const words = config().writing.extraWords.filter((w) => /^[a-zçğıöşüâîû]{2,}$/.test(w))
  return words.length > 0 ? `\n11|${words.join(' ')}` : ''
}
export const dict = () => (dictionary ??= createDictionary(TR_WORDS + companyWords(), EN_WORDS, SUFFIXES))

export async function scanText(job: Job, progress: (text: string) => void = () => {}): Promise<TextScanResult> {
  const scope = currentScope()
  progress('Metinler toplanıyor…')
  // Kullanıcı yorum kartlarının metni (yorum, gizli ad…) ve satıcı verisi (ürün adı, mağaza adı) hiç taranmaz:
  // gerçek kullanıcı ya da satıcı öyle yazmış olabilir, düzeltmeye çalışmayız; tutarlılıkta oy da vermez.
  const reviewCache = new Map<string, boolean>()
  const texts: TextNode[] = []
  for (const node of await collectVisibleText(scope.roots, job)) {
    if (!inSellerData(node) && !(await inCustomerCard(node, reviewCache))) texts.push(node)
    await job.tick()
  }
  const total = texts.length.toLocaleString('tr-TR')
  progress(`Yazım denetleniyor · 0/${total} metin`)
  const d = dict()
  const { words: ignored, locked: lockedIgnored } = await ignoredWords()
  const ignore = new Set(ignored)
  // Önce sorun ara, konumu yalnızca sorun bulunan katmanlar için oku (büyük sayfada pahalı).
  const hits = new Map<string, { characters: string; issues: ReturnType<typeof findTextIssues> }>()
  const hitNodes: TextNode[] = []
  let checked = 0
  for (const node of texts) {
    const characters = node.characters
    const issues = findTextIssues(characters, d, ignore, roleOf(node))
    if (issues.length > 0) {
      hits.set(node.id, { characters, issues })
      hitNodes.push(node)
    }
    checked++
    if (checked % 25 === 0) progress(`Yazım denetleniyor · ${checked.toLocaleString('tr-TR')}/${total} metin`)
    await job.tick()
  }
  progress(`Tutarlılık karşılaştırılıyor · ${total} metin`)
  // Ürün kartının veri alanları sayılmaz (ad, mağaza, fiyat, puan…): veri Airtable'dan gelir, hata varsa kaynakta
  // düzeltilir. Kartın sabit yazıları (Sepete ekle butonu) taranır. Bileşen kopyasında tasarımcının değiştirmediği metin de sayılmaz: bileşenin kendi yer tutucusudur
  // ("Cat Name"), tasarımcı yazmadı. Yalnızca sorun bulunan katmanların ataları sorulur (büyük sayfada pahalı).
  const cardCache = new Map<string, boolean>()
  const overrideCache = new Map<string, Set<string>>()
  const outside: TextNode[] = []
  for (const node of hitNodes) {
    if (!(await rawComponentText(node, overrideCache)) && !(await productCardData(node, cardCache))) outside.push(node)
    await job.tick()
  }
  const findings: TextFinding[] = []
  // Dosya içi tutarlılık: aynı kısa metin farklı yazılmış. Sorunu olan katman önce kendi sorunuyla düzelir
  // (iki düzeltme aynı yeri değiştirmesin); ürün kartı ve bileşen yer tutucusu burada da sayılmaz.
  const byId = new Map(texts.map((n) => [n.id, n]))
  const candidateIds = inconsistencyCandidates(texts.map((n) => ({ id: n.id, characters: n.characters, role: consistencyRole(nearNames(n)) })))
  // Bileşenin değiştirilmemiş yazısı (ör. butonun kendi "Sepete Ekle"si) çoğunluğa oy verir ama bulgu olmaz.
  const voters: TextNode[] = []
  for (const id of Array.from(candidateIds)) {
    const node = byId.get(id) as TextNode
    if (!(await productCardData(node, cardCache))) voters.push(node)
    await job.tick()
  }
  const inconsistent = new Map(
    findInconsistencies(
      voters.map((n) => ({
        id: n.id,
        characters: n.characters,
        role: consistencyRole(nearNames(n)),
        offStyle: caseIssues(n.characters, roleOf(n)).length > 0
      }))
    )
      .filter((x) => !hits.has(x.id))
      .map((x) => [x.id, x])
  )
  for (const node of voters) {
    const x = inconsistent.get(node.id)
    if (x === undefined || (await rawComponentText(node, overrideCache))) continue
    outside.push(node)
    hits.set(node.id, {
      characters: node.characters,
      issues: [{ kind: 'inconsistent', start: 0, end: node.characters.length, replacement: x.after, before: x.before, after: x.after, unsure: x.unsure }]
    })
  }
  // Kesme işareti aynı metin içinde tek tip (' ya da ’); bileşenin kendi yazısı ve ürün kartı verisi bulgu olmaz.
  const quoted: TextNode[] = []
  for (const node of texts) {
    if (!/['’]/.test(node.characters) || (await productCardData(node, cardCache))) continue
    quoted.push(node)
    await job.tick()
  }
  const apostrophes = apostropheIssues(quoted.map((n) => ({ id: n.id, characters: n.characters })))
  for (const node of quoted) {
    const issues = apostrophes.get(node.id)
    if (issues === undefined || hits.has(node.id) || (await rawComponentText(node, overrideCache))) continue
    outside.push(node)
    hits.set(node.id, { characters: node.characters, issues })
  }
  progress(`Bulgular sıralanıyor · ${total} metin tarandı`)
  for (const node of readingOrder(outside)) {
    const { characters, issues } = hits.get(node.id) as { characters: string; issues: ReturnType<typeof findTextIssues> }
    const location = locationOf(node)
    for (const issue of issues) {
      findings.push({ id: `${node.id}:${issue.start}`, nodeId: node.id, location, characters, ...issue })
    }
    await job.tick()
  }
  return { scope: scope.kind, scannedTextCount: texts.length, findings, ignored, lockedIgnored }
}

/** Katmanın ve 4 atasının adı (tutarlılıkta rol için; Figma'ya istek yok). */
function nearNames(node: TextNode): string[] {
  const names = [node.name]
  let current: BaseNode | null = node.parent
  while (current !== null && current.type !== 'PAGE' && current.type !== 'DOCUMENT' && names.length < 5) {
    names.push(current.name)
    current = current.parent
  }
  return names
}

const BUTTON = /button|buton|\bcta\b/i
const NOT_BUTTON = /radio|checkbox|toggle|switch/i
const MESSAGE_TITLE = /empty state|no result title|feedback title/i
const QUOTE = /mesaj|message|chat|soru|question|yorum|comment|review|blog|article/i

/**
 * Metnin arayüzdeki rolü, katman ve ata adlarından (Figma'ya istek yok, ucuz).
 * Buton: 4 ata içinde adında Button geçen kopya ya da katmanın kendi adı "Button"/"CTA Text".
 * Mesaj başlığı: boş durum ve bildirim başlığı katmanları (bileşen kütüphanesi/sistem adları, gerçek metinler).
 * Alıntı: satıcı/kullanıcı mesajı, yorum, blog; hitap kuralı bakmaz (orada "siz" denebilir).
 */
function roleOf(node: TextNode): TextRole {
  const role: TextRole = {}
  if (/^(button( text)?|cta text)$/i.test(node.name.trim())) role.button = true
  if (MESSAGE_TITLE.test(node.name)) role.messageTitle = true
  let current: BaseNode | null = node.parent
  for (let depth = 0; current !== null && current.type !== 'PAGE' && current.type !== 'DOCUMENT' && depth < 8; depth++) {
    if (depth < 4 && current.type === 'INSTANCE' && BUTTON.test(current.name) && !NOT_BUTTON.test(current.name)) role.button = true
    if (QUOTE.test(current.name)) role.quote = true
    current = current.parent
  }
  if (QUOTE.test(node.name)) role.quote = true
  return role
}

/**
 * Metin bir bileşen kopyasının içinde ve tasarımcı metni değiştirmemiş mi.
 * İki yol var: (1) metin katmanına doğrudan yazılmışsa en dıştaki kopyanın `overrides`'ında `characters` görünür
 * (iç içe kopyaların değişiklikleri de orada, Sihirli Sayı Bulucu ile aynı); (2) metin bir TEXT property'sine bağlıysa
 * (System Buttons `Button Text`) değişiklik `characters` olarak görünmez: property'nin değeri ana bileşendeki
 * varsayılandan farklıysa değiştirilmiş sayılır.
 */
async function rawComponentText(node: TextNode, cache: Map<string, Set<string>>): Promise<boolean> {
  let outer: InstanceNode | null = null
  let current = node.parent
  while (current !== null && current.type !== 'PAGE' && current.type !== 'DOCUMENT') {
    if (current.type === 'INSTANCE') outer = current
    current = current.parent
  }
  if (outer === null) return false
  let edited = cache.get(outer.id)
  if (edited === undefined) {
    edited = new Set(outer.overrides.filter((o) => o.overriddenFields.includes('characters')).map((o) => o.id))
    cache.set(outer.id, edited)
  }
  if (edited.has(node.id)) return false
  return !(await editedByProperty(node))
}

/** Metnin bağlı olduğu TEXT property'si kopyada varsayılandan farklı bir değer taşıyor mu. */
async function editedByProperty(node: TextNode): Promise<boolean> {
  const key = node.componentPropertyReferences?.characters
  if (key === undefined) return false
  let owner = node.parent
  while (owner !== null && owner.type !== 'PAGE' && owner.type !== 'DOCUMENT') {
    if (owner.type === 'INSTANCE' && owner.componentProperties[key] !== undefined) break
    owner = owner.parent
  }
  if (owner === null || owner.type !== 'INSTANCE') return false
  try {
    const main = await owner.getMainComponentAsync()
    if (main === null) return false
    const definitions = main.parent?.type === 'COMPONENT_SET' ? main.parent.componentPropertyDefinitions : main.componentPropertyDefinitions
    const fallback = definitions[key]?.defaultValue
    return fallback !== undefined && owner.componentProperties[key].value !== fallback
  } catch {
    return false
  }
}

/**
 * Veri Giriş Uzmanı'nın doldurduğu alanlar (katman ya da kartla metin arasındaki parça adı, kütüphane öneki atılmış).
 * Bunların içindeki metin kartın verisidir; kartın geri kalanı (buton, etiket) sabit yazıdır ve taranır.
 */
const CARD_DATA_PARTS = new Set<string>()

/** Metin bir ürün kartının (`isProductCardSetName`) veri alanında mı. */
async function productCardData(node: BaseNode, cache: Map<string, boolean>): Promise<boolean> {
  let data = CARD_DATA_PARTS.has(normalizeName(node.name))
  let current = node.parent
  while (current !== null && current.type !== 'PAGE' && current.type !== 'DOCUMENT') {
    if (current.type === 'INSTANCE') {
      let card = cache.get(current.id)
      if (card === undefined) {
        const name = await getComponentSetName(current)
        card = name !== null && isProductCardSetName(name)
        cache.set(current.id, card)
      }
      if (card) return data
    }
    if (CARD_DATA_PARTS.has(normalizeName(current.name))) data = true
    current = current.parent
  }
  return false
}

export async function applyText(edits: DateEdit[]): Promise<TextApplyResult> {
  const result: TextApplyResult = { updated: 0, skipped: [] }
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
      result.updated += edit.replacements.length
    } catch (error) {
      result.skipped.push({ nodeId: node.id, title: node.name, reason: `Yazılamadı: ${String(error)}` })
    }
  }
  // Tüm düzeltmeler tek geri alma adımı olsun.
  figma.commitUndo()
  return result
}
