// Sihirli Sayı Bulucu (Token kontrolü): main tarafı.
//
// 1) sistem token'ları her açılışta canlı okunur (kesin kural 4): teamLibrary'den sistemin Semantic koleksiyonu, değerler
//    importVariableByKeyAsync ile (alias zinciri çözülür). Liste yalnızca oturum boyu bellekte.
// 2) Kapsam (seçim ya da açık sayfa) taranır. Elle girilmiş renk/gap/padding/köşe/kenarlık kalınlığı, yanlış role
//    bağlanmış renk ve gap↔padding karışıklığı bulgudur. 0 ve Auto gap sayılmaz.
// 3) Bileşen kopyalarının içinde yalnızca tasarımcının elle değiştirdiği alanlar sayılır (`instance.overrides`);
//    değiştirilmemiş kopyanın içine hiç girilmez (büyük sayfada asıl kazanç bu).
// Uygula: önerilen sistem değişkeni tasarımcının KENDİ dosyasındaki katmana bağlanır; sisteme hiçbir şey yazılmaz.

import { config } from '../config'
import { currentFileKey, ignoreValue, isIgnoredValue, loadIgnoredValues, unignoreValue } from '../data/ignored-values'
import { libraryRole } from '../lib/libraries'
import { isLibraryFile } from '../notify/libraries'
import { isCapsule, radiusVerdict, type RadiusInput } from '../lib/radius'
import {
  formatNumber,
  gapPaddingSwap,
  panelSpacingFields,
  hex,
  roleSwap,
  suggestColor,
  suggestNumber,
  toByte,
  type Suggestion,
  type Token,
  type TokenField
} from '../lib/tokens'
import { gapIsIdle, IDLE_GAP_NOTE, type FindingKind } from '../lib/token-groups'
import type { TokenEdit, TokenFinding, TokensApplyResult, TokensScanResult, TokenSection, TypeFinding } from '../types'
import { isTypeCandidate, scanTypography, type TypeCandidate } from './typography'

// Devam 66: hiç token verilmemiş her sayı ve renk Sihirli Sayı Bulucu'nun işi (değeri bir token'a eşit
// olsa bile). Detach Avcısı yalnızca koparılmış bileşen ve stil bulur; 'detached' modunda değerlere hiç bakılmaz.
import { readingOrder } from './dates'
import { currentScope, locationOf } from './text'
import type { Job } from './work'

/** Ad listesinden büyük/küçük harf duyarsız eşleyici; liste boşsa hiçbir şeyle eşleşmez. */
function nameMatcher(base: string, extra: readonly string[]): RegExp {
  const parts = [base, ...extra.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))].filter((p) => p !== '')
  return parts.length > 0 ? new RegExp(parts.join('|'), 'i') : /$^/
}

/** Dışarıda bırakılan kütüphane bileşenleri (logolar, ödeme rozetleri, OS/tarayıcı parçaları) + ayardaki `skipComponents`.
 *  Ana bileşen ya da set adıyla. */
const excludedMatcher = () => nameMatcher('logo|chrome|payment|status ?bar|home indicator|address ?bar|keyboard|browser', config().system.skipComponents)

/** Tematik bileşenler (ayardaki `themedComponents`): renkleri bilerek elle seçilir, sistemde karşılığı yok. İçlerinde elle
 *  girilmiş renk bulgu sayılmaz; gap, padding, köşe, kalınlık ve yanlış rol bağı kontrolleri sürer. Ana bileşen ya da set adıyla. */
const themedMatcher = () => nameMatcher('', config().system.themedComponents)

const IMPORT_CONCURRENCY = 32

let tokensPromise: Promise<Token[]> | null = null

/** sistem token listesi; oturumda bir kez. Hata olursa bir sonraki taramada yeniden denenir. */
export function loadTokens(progress: (text: string) => void): Promise<Token[]> {
  if (tokensPromise === null) {
    tokensPromise = readTokens(progress).catch((error) => {
      tokensPromise = null
      throw error
    })
  }
  return tokensPromise
}

async function readTokens(progress: (text: string) => void): Promise<Token[]> {
  progress("Token'lar okunuyor…")
  const collections = (await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()).filter(
    (c) => libraryRole(c.libraryName) === 'tokens'
  )
  if (collections.length === 0) throw new Error('Token kütüphanesi bu dosyada ekli değil')
  // Öneriler Semantic'ten (Kullanım Rehberi: "önce Semantic değişken"); bileşen ve Core token'ları önerilmez.
  let sources = collections.filter((c) => /semantic/i.test(c.name))
  if (sources.length === 0) sources = collections.filter((c) => !/core|component/i.test(c.name))
  const listed: LibraryVariable[] = []
  for (const c of sources) {
    const vars = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)
    listed.push(...vars.filter((v) => v.resolvedType === 'COLOR' || v.resolvedType === 'FLOAT'))
  }
  const tokens: Token[] = []
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < listed.length) {
      const lv = listed[next++]
      try {
        const v = await figma.variables.importVariableByKeyAsync(lv.key)
        const value = await resolveValue(v, 0)
        const token: Token = { key: lv.key, name: v.name, type: lv.resolvedType as Token['type'], scopes: [...v.scopes] }
        if (typeof value === 'number') token.number = value
        else if (value !== null && typeof value === 'object' && 'r' in value) {
          const c = value as RGBA
          token.rgba = [toByte(c.r), toByte(c.g), toByte(c.b), toByte('a' in c ? c.a : 1)]
        }
        tokens.push(token)
      } catch {
        // Yayından gizlenmiş ya da erişilemeyen değişken: atlanır.
      }
      done++
      if (done % 20 === 0) progress(`Token'lar okunuyor · ${done}/${listed.length}`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(IMPORT_CONCURRENCY, listed.length) }, worker))
  return tokens
}

const defaultModes = new Map<string, string | null>()

/** Değişkenin varsayılan moddaki değeri; alias zinciri sonuna kadar çözülür. */
async function resolveValue(v: Variable, depth: number): Promise<VariableValue | null> {
  if (depth > 8) return null
  let mode = defaultModes.get(v.variableCollectionId)
  if (mode === undefined) {
    const collection = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId).catch(() => null)
    mode = collection?.defaultModeId ?? null
    defaultModes.set(v.variableCollectionId, mode)
  }
  const value = (mode !== null ? v.valuesByMode[mode] : undefined) ?? Object.values(v.valuesByMode)[0]
  if (value === undefined) return null
  if (typeof value === 'object' && value !== null && 'type' in value && value.type === 'VARIABLE_ALIAS') {
    const target = await figma.variables.getVariableByIdAsync(value.id).catch(() => null)
    return target === null ? null : resolveValue(target, depth + 1)
  }
  return value
}

// ---------- Tarama ----------

type Allowed = 'all' | Set<string>

const CORNERS = ['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius'] as const
const VECTOR_TYPES = new Set<NodeType>(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON'])

/**
 * İki araç aynı taramayı paylaşır, bulguları ayrı süzer:
 *  - 'detached' (Detach Avcısı): değeri bir sistem token'ıyla birebir aynı elle girilmiş renk/gap/padding/köşe/kalınlık
 *    ve değerleri bir sistem metin stiliyle birebir aynı stilsiz metin. Figma koparma izini tutmaz; değer eşliği,
 *    önce bağlıyken koparıldığının kanıtı sayılır.
 *  - 'magic' (Sihirli Sayı Bulucu): kalan her şey: eşleşen token'ı olmayan değer (hiç seçilmemiş), yanlış rol ve
 *    gap↔padding (yanlış seçilmiş), metin stili yalnızca kısmen tutan ya da hiç olmayan metin.
 */
export interface ScanHooks {
  /**
   * Kopya dışındaki her görünür düğümde, taranmadan önce. false: bu düğüm ve içi taranmaz. Detach Avcısı koparılmış
   * frame'leri aynı gezintide bulur (sayfa bir kez gezilir) ve geri bağlanacak frame'in içine inmez.
   */
  visit?: (node: SceneNode) => boolean
  /** Kapsam yerine bu kökler taranır (Bileşen Terzisi: seçilen varyantın seti). */
  roots?: readonly SceneNode[]
}

/** Ekran: section'ın ya da sayfanın doğrudan çocuğu olan frame (Akışları Diz ile aynı). Dar = 1000 px'ten dar. */
function screenOf(node: SceneNode): FrameNode | null {
  let n: BaseNode | null = node
  while (n !== null && n.type !== 'PAGE') {
    const parent: BaseNode | null = n.parent
    if (n.type === 'FRAME' && parent !== null && (parent.type === 'SECTION' || parent.type === 'PAGE')) return n
    n = parent
  }
  return null
}

const RADIUS_NODES = new Set<NodeType>(['FRAME', 'COMPONENT', 'INSTANCE', 'RECTANGLE'])

/** Kutu gibi görünüyor mu: görünür dolgu ya da kenarlık. Vurgu halkası, düzen çerçevesi iç içe kuralında dış kutu sayılmaz. */
function drawsBox(node: SceneNode): boolean {
  const visible = (paints: unknown) => Array.isArray(paints) && paints.some((p: Paint) => p.visible !== false && (p.opacity ?? 1) > 0)
  return ('fills' in node && visible(node.fills)) || ('strokes' in node && visible(node.strokes))
}

/**
 * Radius kuralının bağlamı: üstündeki ekran (mobil mi, kenardan kenara mı) ve içinde durduğu en yakın köşeli kutu.
 * Ekranın kendisi ve ekran dışı katman (kütüphane dosyası) için mobil/kenar kuralı yok.
 */
async function radiusContext(node: SceneNode): Promise<Pick<RadiusInput, 'names' | 'screen' | 'outer'>> {
  const names = [node.name]
  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync()
    if (main !== null) names.push(main.parent?.type === 'COMPONENT_SET' ? main.parent.name : main.name)
  }
  const screenNode = screenOf(node)
  let screen: RadiusInput['screen'] = null
  if (screenNode !== null && screenNode.id !== node.id) {
    const a = node.absoluteBoundingBox
    const b = screenNode.absoluteBoundingBox
    screen = {
      narrow: screenNode.width < 1000,
      edgeToEdge: a !== null && b !== null && Math.abs(a.x - b.x) < 1 && Math.abs(a.width - b.width) < 1
    }
  }
  let outer: RadiusInput['outer'] = null
  for (let p = node.parent; p !== null && p.type !== 'PAGE' && p.type !== 'SECTION'; p = p.parent) {
    const scene = p as SceneNode
    if (!RADIUS_NODES.has(scene.type) || !drawsBox(scene)) {
      if (screenNode !== null && p.id === screenNode.id) break
      continue
    }
    const shape = scene as RectangleNode
    const values = CORNERS.map((c) => shape[c])
    if (values.some((v) => typeof v !== 'number') || values[0] <= 0 || !values.every((v) => v === values[0])) {
      if (screenNode !== null && p.id === screenNode.id) break
      continue
    }
    outer = { value: values[0], pill: isCapsule({ value: values[0], w: shape.width, h: shape.height, allCorners: true }) }
    break
  }
  return { names, screen, outer }
}

export async function scanTokens(
  job: Job,
  progress: (text: string) => void,
  mode: 'magic' | 'detached' = 'magic',
  hooks: ScanHooks = {}
): Promise<TokensScanResult> {
  const scope = hooks.roots !== undefined ? { kind: 'selection' as const, roots: hooks.roots } : currentScope()
  // Yok sayılan değerler (ekip, Supabase) token okumasıyla birlikte gelir.
  const fileKey = mode === 'magic' ? currentFileKey() : null
  const ignoredLoad = fileKey === null ? Promise.resolve() : loadIgnoredValues(fileKey)
  let tokens: Token[] = []
  let libraryError: string | null = null
  try {
    // Detach Avcısı değerlere bakmaz (yalnızca bileşen ve stil koparması); token okumasına gerek yok.
    if (mode === 'magic') tokens = await loadTokens(progress)
    await job.tick()
  } catch (error) {
    if (job.cancelled) throw error
    libraryError = String(error instanceof Error ? error.message : error)
  }
  progress('Katmanlar taranıyor…')

  const names = new Map<string, string | null>()
  const nameOf = async (id: string): Promise<string | null> => {
    if (!names.has(id)) names.set(id, (await figma.variables.getVariableByIdAsync(id).catch(() => null))?.name ?? null)
    return names.get(id) ?? null
  }

  // Radius rol kuralı: canlı sistem'teki radius/* adları ve değerleri (src/lib/radius.ts).
  const radiusScale = new Map(tokens.filter((t) => /^radius\//.test(t.name) && t.number !== undefined).map((t) => [t.name, t.number as number]))
  const radiusToken = (name: string, unsure: boolean): Suggestion | null => {
    const token = tokens.find((t) => t.name === name)
    return token === undefined ? null : { token, unsure }
  }

  const found: {
    node: SceneNode
    f: Omit<TokenFinding, 'id' | 'nodeId' | 'location'>
  }[] = []
  const texts: TypeCandidate[] = []
  const add = (
    node: SceneNode,
    section: TokenSection,
    title: string,
    fields: string[],
    before: string,
    suggestion: Suggestion | Token | null,
    note?: string,
    removable = false,
    idle = false,
    reason?: string
  ) => {
    const token = suggestion === null ? null : 'token' in suggestion ? suggestion.token : suggestion
    found.push({
      node,
      f: {
        section,
        title,
        fields,
        expected: fieldState(node, fields),
        before,
        after: idle ? null : token?.name ?? null,
        tokenKey: idle ? null : token?.key ?? null,
        unsure: !idle && suggestion !== null && 'unsure' in suggestion ? suggestion.unsure : undefined,
        near: !idle && suggestion !== null && 'near' in suggestion && suggestion.near === true ? true : undefined,
        note: idle
          ? IDLE_GAP_NOTE
          : token !== null && reason !== undefined
            ? reason
            : token === null
            ? note ?? 'Eşleşen token yok'
            : suggestion !== null && 'near' in suggestion && suggestion.near === true
              ? token.rgba === undefined ? 'Birebir token yok · en yakını' : `Birebir token yok · en yakını ${hex([token.rgba[0], token.rgba[1], token.rgba[2]])}`
              : suggestion !== null && 'unsure' in suggestion && suggestion.unsure
                ? 'Tahmin: aynı değerde başka token da var'
                : undefined,
        removable: idle || (token === null && removable) ? true : undefined,
        kind: kindOf(fields[0]),
        idle: idle ? true : undefined
      }
    })
  }

  const checkNode = async (node: SceneNode, allowed: Allowed, insideInstance: boolean, themed: boolean) => {
    // Elle girilmiş değer: kopyada yalnızca o alanın kendisi değiştirildiyse. Bağ değişikliği ('boundVariables')
    // yalnızca bağa bakan kontrolleri (rol, gap–padding) açar; yoksa kütüphaneden gelen değerler de bulgu olur.
    const can = (field: string) => allowed === 'all' || allowed.has(field)
    const canBound = (field: string) => can(field) || (allowed !== 'all' && allowed.has('boundVariables'))
    const bound = (node as SceneNode & { boundVariables?: Record<string, VariableAlias | VariableAlias[] | undefined> })
      .boundVariables ?? {}
    const boundId = (field: string): string | null => {
      const b = bound[field]
      return b !== undefined && !Array.isArray(b) ? b.id : null
    }
    const isVector = VECTOR_TYPES.has(node.type)

    // Renkler
    const fillField: TokenField | null =
      node.type === 'TEXT'
        ? 'text-fill'
        : isVector
          ? insideInstance
            ? 'icon-fill'
            : null // sayfadaki serbest vektör: illüstrasyon, kapsam dışı
          : node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE'
            ? 'frame-fill'
            : node.type === 'RECTANGLE' || node.type === 'ELLIPSE'
              ? 'shape-fill'
              : null
    if (fillField !== null && canBound('fills') && 'fills' in node && Array.isArray(node.fills) && !hasStyle(node, 'fillStyleId')) {
      await checkPaints(node, node.fills as Paint[], 'fills', fillField, can('fills') && !themed)
    }
    // Varyant setinin mor kesik kenarlığını Figma kendisi çizer (#9747FF, 1); tasarımcının değeri değil, bakılmaz.
    const strokable =
      !isVector && node.type !== 'TEXT' && node.type !== 'COMPONENT_SET' && 'strokes' in node && Array.isArray(node.strokes)
    const visibleStrokes = strokable && (node as GeometryMixin).strokes.some((p) => p.visible !== false)
    if (strokable && canBound('strokes') && !hasStyle(node, 'strokeStyleId')) {
      await checkPaints(node, (node as GeometryMixin).strokes as Paint[], 'strokes', 'stroke-color', can('strokes') && !themed)
    }
    const WEIGHTS = ['strokeWeight', 'strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
    if (visibleStrokes && WEIGHTS.some(can) && 'strokeWeight' in node) {
      const w = node.strokeWeight
      // Panelden bağlanan kalınlık değişkeni dört kenara ayrı yazılır (strokeTopWeight …); biri bile bağlıysa bağlı sayılır.
      if (typeof w === 'number' && w > 0 && WEIGHTS.every((f) => boundId(f) === null)) {
        add(node, 'magic', 'Kenarlık kalınlığı elle girilmiş', ['strokeWeight'], formatNumber(w), suggestNumber('stroke-weight', w, tokens))
      }
    }

    // Auto layout: gap ve padding. Yalnızca panelde görünen alanlar (panelSpacingFields).
    // Varyant seti yalnızca varyantları dizen vitrin; gap/padding'i ekrana çıkmaz, bakılmaz (değer ne olursa olsun).
    if ('layoutMode' in node && node.type !== 'COMPONENT_SET') {
      const frame = node as FrameNode
      const visible = panelSpacingFields({
        layoutMode: frame.layoutMode as string,
        layoutWrap: frame.layoutWrap,
        primaryAxisAlignItems: frame.primaryAxisAlignItems,
        counterAxisAlignContent: frame.counterAxisAlignContent,
        counterAxisSpacing: frame.counterAxisSpacing,
        childCount: frame.children.length
      })
      // Etkisiz gap: düzende tek öğe varken gap hiçbir şeyi itmez (çoğu zaman auto layout açılırken kalmış değer).
      // Grid'de hücre izleri gap'le kaydığı için yalnızca yatay/dikey düzen.
      const idle =
        frame.layoutMode !== 'GRID' &&
        gapIsIdle(frame.children.map((c) => ({ absolute: 'layoutPositioning' in c && c.layoutPositioning === 'ABSOLUTE' })))
      for (const field of visible.gaps) {
        if (!canBound(field)) continue
        const value = frame[field] ?? 0
        const id = boundId(field)
        if (id === null) {
          if (value > 0 && can(field))
            add(node, 'magic', 'Gap elle girilmiş', [field], formatNumber(value), suggestNumber('gap', value, tokens), undefined, true, idle)
        } else {
          const name = await nameOf(id)
          const swap = name === null ? undefined : gapPaddingSwap('gap', name, tokens)
          if (swap !== undefined) add(node, 'gap-padding', "Gap'e padding token'ı bağlı", [field], name as string, swap, 'Aynı basamakta gap token\'ı yok')
        }
      }
      // Kenarlar aynı değerdeyse tek bulgu.
      const raw = new Map<number, string[]>()
      const wrong = new Map<string, string[]>()
      for (const side of visible.paddings) {
        if (!canBound(side)) continue
        const id = boundId(side)
        if (id === null) {
          const v = frame[side]
          if (v > 0 && can(side)) raw.set(v, [...(raw.get(v) ?? []), side])
        } else {
          const name = await nameOf(id)
          if (name !== null && /^gap\//.test(name)) wrong.set(name, [...(wrong.get(name) ?? []), side])
        }
      }
      for (const [v, sides] of Array.from(raw))
        add(node, 'magic', `Padding elle girilmiş${sideLabel(sides)}`, sides, formatNumber(v), suggestNumber('padding', v, tokens), undefined, true)
      for (const [name, sides] of Array.from(wrong))
        add(node, 'gap-padding', `Padding'e gap token'ı bağlı${sideLabel(sides)}`, sides, name, gapPaddingSwap('padding', name, tokens) ?? null, "Aynı basamakta padding token'ı yok")
    }

    // Köşeler (ikon, metin, çizgi, elips dışarıda)
    if (
      (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE' || node.type === 'RECTANGLE') &&
      CORNERS.some((c) => can(c) || can('cornerRadius'))
    ) {
      const shape = node as RectangleNode
      const values = CORNERS.map((c) => shape[c])
      const allCorners = values[0] > 0 && values.every((v) => v === values[0])
      const raw = new Map<number, string[]>()
      const boundBy = new Map<string, string[]>()
      for (const corner of CORNERS) {
        const v = shape[corner]
        if (v <= 0) continue
        const id = boundId(corner) ?? boundId('cornerRadius')
        if (id === null) {
          if (can(corner) || can('cornerRadius')) raw.set(v, [...(raw.get(v) ?? []), corner])
        } else if (canBound(corner) || canBound('cornerRadius')) {
          const name = await nameOf(id)
          // Bileşen token'ları (coupon/cta/radius, search-bubble/radius) skalanın dışında, kurala girmez.
          if (name !== null && /^radius\//.test(name)) boundBy.set(name, [...(boundBy.get(name) ?? []), corner])
        }
      }
      const context = mode === 'magic' && radiusScale.size > 0 ? await radiusContext(node) : null
      const verdictFor = (value: number, bound: string | null, corners: string[]) =>
        context === null
          ? null
          : radiusVerdict({ value, bound, w: shape.width, h: shape.height, allCorners: allCorners && corners.length === 4, scale: radiusScale, ...context })
      for (const [v, corners] of Array.from(raw)) {
        const verdict = verdictFor(v, null, corners)
        let s: Suggestion | null = verdict === null ? suggestNumber('radius', v, tokens) : radiusToken(verdict.target, verdict.unsure)
        // Kapsül/daire: değer kısa kenarın yarısına ulaşıyorsa pill.
        if (verdict === null && isCapsule({ value: v, w: shape.width, h: shape.height, allCorners: allCorners && corners.length === 4 }))
          s = radiusToken('radius/pill', false) ?? s
        else if (verdict === null && s === null && v >= Math.min(shape.width, shape.height) / 2) s = radiusToken('radius/pill', false)
        add(node, 'magic', `Köşe elle girilmiş${cornerLabel(corners)}`, corners, formatNumber(v), s, 'Skalada bu değer yok', true, false, verdict?.reason)
      }
      // Bağlı köşe: rol tablosuna göre doğru token mı (sistem 05 Radius).
      for (const [name, corners] of Array.from(boundBy)) {
        const verdict = verdictFor(Math.max(...corners.map((c) => shape[c as (typeof CORNERS)[number]])), name, corners)
        if (verdict === null) continue
        add(node, 'role', `Köşeye yanlış token bağlı${cornerLabel(corners)}`, corners, name, radiusToken(verdict.target, verdict.unsure), undefined, false, false, verdict.reason)
      }
    }
  }

  const checkPaints = async (node: SceneNode, paints: Paint[], prop: 'fills' | 'strokes', field: TokenField, rawAllowed: boolean) => {
    for (let i = 0; i < paints.length; i++) {
      const p = paints[i]
      if (p.type !== 'SOLID' || p.visible === false || (p.opacity ?? 1) === 0) continue
      const id = p.boundVariables?.color?.id
      const key = `${prop}:${i}`
      if (id === undefined) {
        if (!rawAllowed) continue
        const rgb: [number, number, number] = [toByte(p.color.r), toByte(p.color.g), toByte(p.color.b)]
        const opacity = p.opacity ?? 1
        const label = hex(rgb) + (opacity < 1 ? ` · %${Math.round(opacity * 100)}` : '')
        const title =
          prop === 'strokes' ? 'Kenarlık rengi elle girilmiş' : field === 'text-fill' ? 'Metin rengi elle girilmiş' : field === 'icon-fill' ? 'İkon rengi elle girilmiş' : 'Dolgu rengi elle girilmiş'
        add(node, 'magic', title, [key], label, suggestColor(field, rgb, tokens))
      } else if (field === 'text-fill' || field === 'icon-fill') {
        const name = await nameOf(id)
        const swap = name === null ? undefined : roleSwap(field, name, tokens)
        if (swap !== undefined)
          add(node, 'role', field === 'text-fill' ? "Metin zemin token'ına bağlı" : "İkon zemin token'ına bağlı", [key], name as string, swap, 'Karşılık gelen token yok')
      }
    }
  }

  // Kapsamı gez. Bileşen kopyasına girerken en dıştaki kopyanın override listesi taşınır.
  // Kütüphane dosyasında (sistem, bileşen kütüphanesi…) bileşenlerin yanında elle çizilmiş dokümantasyon durur; o kütüphanenin ürünü
  // değil, bulgu sayılmaz. Yalnızca ana bileşen ve varyant setlerinin içi taranır, dışı yalnızca gezilir.
  const libraryFile = isLibraryFile()
  let scanned = 0
  let lastReport = Date.now()
  const mainCache = new Map<string, boolean>()
  const themedCache = new Map<string, boolean>()
  const stack: {
    node: SceneNode
    overrides: Map<string, Set<string>> | null
    themed: boolean
    top: InstanceNode | null
    inComponent: boolean
  }[] = scope.roots
    .filter((n) => n.visible)
    .map((node) => ({ node, overrides: null, themed: false, top: null, inComponent: !libraryFile || insideComponent(node) }))
  while (stack.length > 0) {
    const { node, overrides: inherited, themed: inheritedThemed, top: inheritedTop, inComponent: inheritedComponent } = stack.pop() as (typeof stack)[number]
    if (!node.visible) continue
    await job.tick()
    const inComponent = inheritedComponent || node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'
    if (!inComponent) {
      // Dokümantasyon: içindeki bileşenleri bulmak için gezilir, kendisi taranmaz. Kopyanın içinde bileşen olmaz.
      if ('children' in node && node.type !== 'INSTANCE')
        for (const child of node.children) if (child.visible) stack.push({ node: child, overrides: null, themed: false, top: null, inComponent: false })
      continue
    }
    if (inherited === null && hooks.visit !== undefined && !hooks.visit(node)) continue
    let overrides = inherited
    if (node.type === 'INSTANCE' && overrides === null) {
      overrides = new Map(node.overrides.map((o) => [o.id, new Set<string>(o.overriddenFields)]))
      // Hiç değiştirilmemiş kopya: içi kütüphaneden gelir, tasarımcının bulgusu değil.
      if (overrides.size === 0) continue
      if (await isExcluded(node, mainCache)) continue
    }
    const themed = inheritedThemed || (node.type === 'INSTANCE' && (await matchesMain(node, themedMatcher(), themedCache)))
    const top = inheritedTop ?? (node.type === 'INSTANCE' ? node : null)
    scanned++
    if (Date.now() - lastReport > 250) {
      lastReport = Date.now()
      progress(`Katmanlar taranıyor · ${scanned.toLocaleString('tr-TR')} katman`)
    }
    if (node.type !== 'SECTION' && node.type !== 'GROUP') {
      const allowed: Allowed | null = overrides === null ? 'all' : overrides.get(node.id) ?? null
      if (allowed !== null && mode === 'magic') await checkNode(node, allowed, overrides !== null, themed)
      // Tipografi: kopyanın içinde yalnızca tasarımcının kopyada stili kopardığı metin.
      if (node.type === 'TEXT' && allowed !== null && (allowed === 'all' || allowed.has('textStyleId')) && isTypeCandidate(node))
        texts.push({ node, inInstance: overrides !== null, top: top ?? undefined })
    }
    if ('children' in node) {
      for (const child of node.children) if (child.visible) stack.push({ node: child, overrides, themed, top, inComponent })
    }
  }

  // Konum yalnızca bulgular için okunur; satırlar okuma sırasında.
  progress(`Bulgular sıralanıyor · ${scanned.toLocaleString('tr-TR')} katman tarandı`)
  // Önce bu modun bulguları ayrılır; konum ve okuma sırası yalnızca kalanlar için hesaplanır.
  // Yoksay: token karşılığı olmayan ya da yalnızca yakın rengi olan değer, kayıttaki değer hâlâ aynıysa bulgu değil.
  await ignoredLoad
  const isIgnored = (x: (typeof found)[number]) =>
    fileKey !== null && (x.f.tokenKey === null || x.f.near === true) && isIgnoredValue(fileKey, x.node.id, x.f.fields, x.f.expected)
  const kept = mode === 'detached' ? [] : found
  const byNode = new Map<string, typeof found>()
  for (const x of kept) byNode.set(x.node.id, [...(byNode.get(x.node.id) ?? []), x])
  const findings: TokenFinding[] = []
  const ignored: TokenFinding[] = []
  const remoteCache = new Map<string, boolean>()
  for (const node of readingOrder(Array.from(new Set(kept.map((x) => x.node))))) {
    const location = locationOf(node)
    // Kütüphaneden (sistem, bileşen kütüphanesi…) gelen bileşenin içindeyse düzeltme kopyada override olarak kalır: tasarımcı uyarılır,
    // satır toplu seçime işaretsiz gelir.
    const library = await inLibraryComponent(node, remoteCache)
    for (const x of byNode.get(node.id) ?? []) {
      const f = { ...x.f }
      if (library) {
        f.inLibrary = true
        f.note = [f.note, 'Kütüphane bileşeni: düzeltirsen kopyada override olur'].filter(Boolean).join(' · ')
      }
      ;(isIgnored(x) ? ignored : findings).push({ id: `${node.id}|${x.f.fields.join(',')}`, nodeId: node.id, location, ...f })
    }
    await job.tick()
  }
  const keepType = (certain: boolean) => certain === (mode === 'detached')
  const typeResult = await scanTypography(texts, job, progress, keepType)
  const textNodes = new Map(texts.map((t) => [t.node.id, t.node]))
  const typeById = new Map(typeResult.findings.map((t) => [t.nodeId, t]))
  const typography = { ...typeResult, findings: readingOrder(typeResult.findings.map((t) => textNodes.get(t.nodeId) as TextNode)).map((n) => typeById.get(n.id) as TypeFinding) }
  return {
    scope: scope.kind,
    scannedNodeCount: scanned,
    findings,
    typography: typography.findings,
    typographyUnavailable: typography.unavailable,
    libraryError,
    tokenCount: tokens.length,
    libraryFile: libraryFile || undefined,
    ignored: ignored.length > 0 ? ignored : undefined,
    canIgnore: fileKey !== null || undefined
  }
}

/** Yoksay'ı geri alır: kayıt ekip listesinden silinir, değer yeniden bulgu olur. */
export async function unignoreTokenValue(nodeId: string, fields: string[]): Promise<void> {
  const fileKey = currentFileKey()
  if (fileKey === null) return
  await unignoreValue(fileKey, nodeId, fields).catch((error) =>
    console.warn('Alfred: yok sayılan değer ekipten silinemedi', error)
  )
}

/** Yoksay: değeri ekip listesine yazar. Ağ hatasında yerel önbellekte kalır (bu oturumda yine yok sayılır). */
export async function ignoreTokenValue(nodeId: string, fields: string[], value: string): Promise<void> {
  const fileKey = currentFileKey()
  if (fileKey === null) return
  await ignoreValue(fileKey, nodeId, fields, value).catch((error) =>
    console.warn('Alfred: yok sayılan değer ekibe yazılamadı', error)
  )
}

/** Seçim bir ana bileşenin içinden başlıyorsa (kütüphane dosyasında) tarama baştan bileşen içinde sayılır. */
function insideComponent(node: SceneNode): boolean {
  for (let n: BaseNode | null = node; n !== null && n.type !== 'PAGE'; n = n.parent)
    if (n.type === 'COMPONENT' || n.type === 'COMPONENT_SET') return true
  return false
}

/** Düğüm kendisi ya da üstlerinden biri kütüphaneden gelen (remote) bir bileşenin kopyası mı. Kopya başına önbellekli. */
async function inLibraryComponent(node: SceneNode, cache: Map<string, boolean>): Promise<boolean> {
  for (let n: BaseNode | null = node; n !== null && n.type !== 'PAGE'; n = n.parent) {
    if (n.type !== 'INSTANCE') continue
    let remote = cache.get(n.id)
    if (remote === undefined) {
      const main = await (n as InstanceNode).getMainComponentAsync().catch(() => null)
      remote = main?.remote === true
      cache.set(n.id, remote)
    }
    if (remote) return true
  }
  return false
}

function isExcluded(instance: InstanceNode, cache: Map<string, boolean>): Promise<boolean> {
  return matchesMain(instance, excludedMatcher(), cache)
}

/** Kopyanın ana bileşen/set adı ya da kendi adı kalıba uyuyor mu (ana bileşen başına önbellekli). */
async function matchesMain(instance: InstanceNode, pattern: RegExp, cache: Map<string, boolean>): Promise<boolean> {
  const main = await instance.getMainComponentAsync().catch(() => null)
  if (main === null) return false
  const set = main.parent?.type === 'COMPONENT_SET' ? main.parent : null
  const id = (set ?? main).id
  let hit = cache.get(id)
  if (hit === undefined) {
    hit = pattern.test((set ?? main).name) || pattern.test(instance.name)
    cache.set(id, hit)
  }
  return hit
}

function hasStyle(node: SceneNode, prop: 'fillStyleId' | 'strokeStyleId'): boolean {
  const id = (node as unknown as Record<string, unknown>)[prop]
  // Karışık (figma.mixed) ya da dolu: stil bağlı, bu sürümde bulgu sayılmaz.
  return id !== '' && id !== undefined
}

const SIDE_NAMES: Record<string, string> = { paddingTop: 'üst', paddingRight: 'sağ', paddingBottom: 'alt', paddingLeft: 'sol' }
const sideLabel = (sides: string[]) => (sides.length === 4 ? '' : ` · ${sides.map((s) => SIDE_NAMES[s]).join(', ')}`)
const CORNER_NAMES: Record<string, string> = {
  topLeftRadius: 'sol üst',
  topRightRadius: 'sağ üst',
  bottomRightRadius: 'sağ alt',
  bottomLeftRadius: 'sol alt'
}
const cornerLabel = (corners: string[]) => (corners.length === 4 ? '' : ` · ${corners.map((c) => CORNER_NAMES[c]).join(', ')}`)

/** Filtre türü: bağlanan ilk alandan. */
function kindOf(field: string): FindingKind {
  if (field.startsWith('fills')) return 'color'
  if (field.startsWith('stroke')) return 'stroke'
  if (field.startsWith('padding')) return 'padding'
  if (/spacing|gap/i.test(field)) return 'gap'
  return 'radius'
}

/** Alanların o anki hâli (değer + bağlı değişken). Tarama ile uygulama arasında değişmiş mi diye bakılır. */
function fieldState(node: SceneNode, fields: string[]): string {
  const n = node as unknown as Record<string, unknown> & { boundVariables?: Record<string, unknown> }
  return JSON.stringify(
    fields.map((field) => {
      const [prop, index] = field.split(':')
      if (index !== undefined) {
        const paints = n[prop]
        if (!Array.isArray(paints)) return null
        const p = paints[Number(index)] as Paint | undefined
        if (p === undefined || p.type !== 'SOLID') return null
        return [hex([toByte(p.color.r), toByte(p.color.g), toByte(p.color.b)]), p.opacity ?? 1, p.boundVariables?.color?.id ?? null]
      }
      const b = n.boundVariables?.[prop] as VariableAlias | undefined
      return [n[prop], b?.id ?? null]
    })
  )
}

// ---------- Uygula ----------

export async function applyTokens(edits: TokenEdit[], commit = true): Promise<TokensApplyResult> {
  const result: TokensApplyResult = { updated: 0, skipped: [] }
  const variables = new Map<string, Variable>()
  for (const edit of edits) {
    const node = await figma.getNodeByIdAsync(edit.nodeId)
    if (node === null || node.type === 'PAGE' || node.type === 'DOCUMENT') {
      result.skipped.push({ nodeId: edit.nodeId, reason: 'Katman bulunamadı, silinmiş olabilir.' })
      continue
    }
    const scene = node as SceneNode
    if (fieldState(scene, edit.fields) !== edit.expected) {
      result.skipped.push({ nodeId: edit.nodeId, reason: 'Değer taramadan sonra değişmiş. Yeniden tara.' })
      continue
    }
    if (edit.remove === true) {
      // Token karşılığı yok: değeri 0'a çek (gap, padding, köşe).
      try {
        const holder = scene as unknown as Record<string, number>
        for (const field of edit.fields) holder[field] = 0
        result.removed = (result.removed ?? 0) + 1
      } catch (error) {
        result.skipped.push({ nodeId: edit.nodeId, reason: `Kaldırılamadı: ${String(error)}` })
      }
      continue
    }
    try {
      let variable = variables.get(edit.tokenKey)
      if (variable === undefined) {
        variable = await figma.variables.importVariableByKeyAsync(edit.tokenKey)
        variables.set(edit.tokenKey, variable)
      }
      for (const field of edit.fields) {
        const [prop, index] = field.split(':')
        if (index !== undefined) {
          const holder = scene as GeometryMixin
          const paints = [...(holder[prop as 'fills' | 'strokes'] as Paint[])]
          paints[Number(index)] = figma.variables.setBoundVariableForPaint(paints[Number(index)] as SolidPaint, 'color', variable)
          holder[prop as 'fills' | 'strokes'] = paints
        } else {
          ;(scene as SceneNode & { setBoundVariable: (f: VariableBindableNodeField, v: Variable) => void }).setBoundVariable(
            prop as VariableBindableNodeField,
            variable
          )
        }
      }
      result.updated++
    } catch (error) {
      result.skipped.push({ nodeId: edit.nodeId, reason: `Bağlanamadı: ${String(error)}` })
    }
  }
  // Tüm bağlamalar tek geri alma adımı (Detach Avcısı kendisi commit eder).
  if (commit) figma.commitUndo()
  return result
}
