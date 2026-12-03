// Bileşen Terzisi: tasarımcının yerel bileşenini (COMPONENT / COMPONENT_SET) sistem kütüphaneleri kalıbına getirir.
// Saf mantık: Figma tarafı (src/scan/tailor.ts) bileşenin özetini çıkarır, burası bulgu ve düzeltme işlemlerini üretir.
// Kurallar ve kanıt sayıları: .
// Main es2017'ye derlenir: regex'lerde \p{L} ve lookbehind yok.
// Deterministik; anlam tahmin edilmez, yapıdan karar verilir. Kesin = işaretli gelir, Öneri = işaretsiz.

export type PropType = 'VARIANT' | 'BOOLEAN' | 'TEXT' | 'INSTANCE_SWAP' | 'SLOT'

/** Property'nin bağlı olduğu katman (ilk varyanttaki): Leading/Trailing ve Swap eşi bulmak için. */
export interface BoundLayer {
  id: string
  name: string
  /** Kardeşleri arasında ilk / son mu */
  first: boolean
  last: boolean
  characters?: string
}

export interface TailorProp {
  /** Figma anahtarı; VARIANT dışındakilerde `#id` ekli */
  key: string
  /** Görünen ad (`#id` olmadan) */
  name: string
  type: PropType
  /** Yalnızca VARIANT */
  options?: string[]
  layer?: BoundLayer
}

export interface TailorVariant {
  id: string
  name: string
}

/** Bir katman; varyantlarda aynı yoldaki katmanlar tek kayıt (ids hepsi). */
export interface TailorLayer {
  ids: string[]
  /** Varyant kökünden itibaren ad yolu (eşlemek için) */
  path: string
  name: string
  type: string
  /** Doğrudan çocukların türleri (TEXT, INSTANCE, FRAME…) */
  childTypes: string[]
  /** Çocuklardan biri ikon gibi duran kopya mı (adı Icon… ya da ≤ 32 px kare) */
  iconChild: boolean
  index: number
  siblings: number
  parentHorizontal: boolean
  /** İlk çocuk ve ebeveyni kaplıyor (arka plan dikdörtgeni) */
  fillsParent: boolean
  /** İnce çizgi (yükseklik ya da genişlik ≤ 2) */
  thin: boolean
  /** TEXT: varyantlardaki metinler (tekilleştirilmiş) */
  texts?: string[]
}

export interface TailorTarget {
  kind: 'set' | 'component'
  id: string
  name: string
  /** Yalnızca set */
  variants: TailorVariant[]
  props: TailorProp[]
  layers: TailorLayer[]
  /** Yalnızca tekil bileşen: yanında `/` adıyla matris kuran kardeşleri (kendisi dahil) */
  slashGroup?: { id: string; name: string }[]
}

/** Kütüphanedeki varyant property adları: kaç sette geçiyor, hangi değerlerle. */
export interface Vocabulary {
  props: Map<string, { sets: number; values: Map<string, number> }>
}

export type TailorSection = 'name' | 'variants' | 'props' | 'layers'

/** Varyant adları üzerinden yapılan düzenleme. Property adları taramadaki (eski) adlardır; uygulama sırayla çevirir. */
export interface VariantEdit {
  drop?: string[]
  rename?: Record<string, string>
  values?: Record<string, Record<string, string>>
  /** İstenen property sırası (eski adlarla); listede olmayanlar sonda, sıraları korunur */
  order?: string[]
}

export type TailorOp =
  | { op: 'rename-node'; nodeId: string; name: string }
  | { op: 'variants'; setId: string; edit: VariantEdit }
  | { op: 'rename-prop'; ownerId: string; key: string; name: string }
  | { op: 'unwrap'; setId: string; name: string }
  | { op: 'merge'; componentIds: string[]; variantNames: string[]; setName: string }
  | { op: 'add-variant'; setId: string; sourceId: string; name: string }

export interface TailorFinding {
  id: string
  section: TailorSection
  title: string
  before: string
  /** null: yalnızca bildirilir (adı tasarımcı verir) */
  after: string | null
  note?: string
  certain: boolean
  /** Grup kartı: kaç yerde */
  count?: number
  /** Grup kartında ilk satırdan sonraki eşlemeler */
  extra?: { before: string; after: string }[]
  /** Boş: yalnızca bildirilir */
  ops: TailorOp[]
  /** Seç'in seçeceği katman */
  focusId: string
  /** Düzelt düğmesinin etiketi (ör. Ekle) */
  fixLabel?: string
}

// ── Ad biçimi ────────────────────────────────────────────────────────────────

const LOWER_WORD = /^[a-zçğıöşü][a-zçğıöşü-]*$/

/** Tamamı küçük harf olan kelimenin baş harfi büyür; iOS, k12, 2'li gibi kelimeler olduğu gibi kalır. */
export function titleWord(word: string, context = word): string {
  if (!LOWER_WORD.test(word)) return word
  // i → İ yalnızca Türkçe kelimede (ilan → İlan); İngilizce kelimede I (in → In, illustration → Illustration).
  const first = word.charAt(0) === 'i' && !/[çğıöşü]/.test(context) ? 'I' : word.charAt(0).toLocaleUpperCase('tr-TR')
  return first + word.slice(1)
}

/**
 * Yalnızca ilk kelimenin baş harfi: sistem adlarında bağlaçlar küçük ("Star Group for Everywhere", "Title and
 * Description"); her kelimeyi büyütmek iyi kütüphanede 20 yanlış alarm veriyordu (2026-11-15 ölçümü).
 */
export function capitalizeFirst(text: string): string {
  const i = text.indexOf(' ')
  return i < 0 ? titleWord(text) : titleWord(text.slice(0, i), text) + text.slice(i)
}

export function titleCase(text: string): string {
  return text
    .split(' ')
    .map((w) => titleWord(w))
    .join(' ')
}

/**
 * Set / bileşen adı: baştaki işaretler (↓, emoji) atılır, boşluklar kırpılır, ayraç her zaman boşluklu ` / `
 * (iyi örnekte 189/189), her parçanın ilk kelimesi büyük harfle. Gizli parça öneki `_` ve `.` korunur.
 */
export function normalizeComponentName(name: string): string {
  let n = name.replace(/\s+/g, ' ').trim()
  n = n.replace(/^[^A-Za-z0-9ÇĞİÖŞÜçğıöşüÂÎÛâîû_.]+/, '')
  const parts = n
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p !== '')
  return parts.map((p) => capitalizeFirst(p)).join(' / ')
}

/** Varyant property adı: tire/alt çizgi boşluk olur, kelimeler büyük harfle (`Shipping-options` → `Shipping Options`). */
export function normalizePropName(name: string): string {
  const n = name.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return titleCase(n)
}

// ── Varyant adı ayrıştırma ───────────────────────────────────────────────────

export function parseVariantName(name: string): [string, string][] {
  return name
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.includes('='))
    .map((part) => {
      const i = part.indexOf('=')
      return [part.slice(0, i).trim(), part.slice(i + 1).trim()] as [string, string]
    })
}

export function formatVariantName(pairs: [string, string][]): string {
  return pairs.map(([k, v]) => `${k}=${v}`).join(', ')
}

/**
 * Düzenlemeleri sırayla uygular. Her düzenleme taramadaki (eski) adlarla yazılır; önceki düzenlemelerin yeniden
 * adlandırmaları takip edilir (Property 3 → Type olduysa sonraki düzenlemenin Property 3'ü Type'a gider).
 */
export function applyVariantEdits(names: string[], edits: VariantEdit[]): string[] {
  let rows = names.map(parseVariantName)
  const alias = new Map<string, string>()
  const cur = (prop: string) => alias.get(prop) ?? prop
  for (const edit of edits) {
    const drop = new Set((edit.drop ?? []).map(cur))
    if (drop.size > 0) rows = rows.map((pairs) => pairs.filter(([k]) => !drop.has(k)))
    for (const [prop, map] of Object.entries(edit.values ?? {})) {
      const p = cur(prop)
      rows = rows.map((pairs) => pairs.map(([k, v]) => (k === p && map[v] !== undefined ? [k, map[v]] : [k, v])))
    }
    for (const [from, to] of Object.entries(edit.rename ?? {})) {
      const p = cur(from)
      rows = rows.map((pairs) => pairs.map(([k, v]) => (k === p ? [to, v] : [k, v])))
      alias.set(from, to)
      for (const [orig, now] of Array.from(alias)) if (now === p) alias.set(orig, to)
    }
    if (edit.order !== undefined) {
      const wanted = edit.order.map(cur)
      rows = rows.map((pairs) => {
        const head = wanted.map((w) => pairs.find(([k]) => k === w)).filter((x): x is [string, string] => x !== undefined)
        const rest = pairs.filter(([k]) => !wanted.includes(k))
        return [...head, ...rest]
      })
    }
  }
  return rows.map(formatVariantName)
}

// ── Sözlük ───────────────────────────────────────────────────────────────────

const BOOL_TRUE = new Set(['true', 'yes', 'on', 'evet', 'açık'])
const BOOL_FALSE = new Set(['false', 'no', 'off', 'hayır', 'kapalı'])

function normValue(v: string): string {
  const l = v.trim().toLocaleLowerCase('tr-TR')
  if (BOOL_TRUE.has(l)) return 'true'
  if (BOOL_FALSE.has(l)) return 'false'
  return l
}

/** Kütüphane varyant adlarından (`Size=Large, State=Hover`) sözlük. Her set bir kez sayılır. */
export function buildVocabulary(variants: { setKey: string; name: string }[]): Vocabulary {
  const perSet = new Map<string, Map<string, Set<string>>>()
  for (const v of variants) {
    let props = perSet.get(v.setKey)
    if (props === undefined) perSet.set(v.setKey, (props = new Map()))
    for (const [k, val] of parseVariantName(v.name)) {
      let vals = props.get(k)
      if (vals === undefined) props.set(k, (vals = new Set()))
      vals.add(val)
    }
  }
  const out: Vocabulary = { props: new Map() }
  for (const props of Array.from(perSet.values()))
    for (const [k, vals] of Array.from(props)) {
      if (/^property \d+$/i.test(k)) continue
      let entry = out.props.get(k)
      if (entry === undefined) out.props.set(k, (entry = { sets: 0, values: new Map() }))
      entry.sets++
      for (const v of Array.from(vals)) entry.values.set(v, (entry.values.get(v) ?? 0) + 1)
    }
  return out
}

/**
 * Kütüphane okunamazsa kullanılan kural tablosu (keşif sayıları; kütüphane verisi değil, kalıp kuralı).
 * Canlı sözlük varsa ona eklenir.
 */
export const BASE_VOCABULARY: Vocabulary = buildVocabulary([
  ...['X-Large', 'Large', 'Medium', 'Small', 'X-Small'].map((v) => ({ setKey: 'size', name: `Size=${v}` })),
  ...['Enabled', 'Hover', 'Pressed', 'Focused', 'Disabled', 'Error', 'Success'].map((v) => ({ setKey: 'state', name: `State=${v}` })),
  ...['Desktop', 'Small Devices'].map((v) => ({ setKey: 'surface', name: `Surface=${v}` })),
  ...['False', 'True'].map((v) => ({ setKey: 'selected', name: `Selected=${v}` }))
])

/** Değerleri en çok örtüşen kütüphane property adı. Örtüşme değerlerin en az yarısı olmalı. */
export function suggestPropName(options: string[], vocab: Vocabulary, taken: Set<string>): string | null {
  const ours = new Set(options.map(normValue))
  let best: { name: string; overlap: number; sets: number } | null = null
  for (const [name, entry] of Array.from(vocab.props)) {
    if (taken.has(name)) continue
    const theirs = new Set(Array.from(entry.values.keys()).map(normValue))
    let overlap = 0
    for (const v of Array.from(ours)) if (theirs.has(v)) overlap++
    if (overlap === 0 || overlap * 2 < ours.size) continue
    if (best === null || overlap > best.overlap || (overlap === best.overlap && entry.sets > best.sets))
      best = { name, overlap, sets: entry.sets }
  }
  return best?.name ?? null
}

export function mergeVocabulary(a: Vocabulary, b: Vocabulary): Vocabulary {
  const out: Vocabulary = { props: new Map() }
  for (const src of [a, b])
    for (const [k, e] of Array.from(src.props)) {
      let entry = out.props.get(k)
      if (entry === undefined) out.props.set(k, (entry = { sets: 0, values: new Map() }))
      entry.sets += e.sets
      for (const [v, n] of Array.from(e.values)) entry.values.set(v, (entry.values.get(v) ?? 0) + n)
    }
  return out
}

// ── Kurallar ─────────────────────────────────────────────────────────────────

const DEFAULT_PROP = /^property\s?\d+$/i
/** Figma'nın kendi verdiği değer adları (ve yazım hatalı hâli). */
const DEFAULT_VALUE = /^(variant|vairant|state|property|select|selected|completed)\s?\d+$/i
/** Değerden bağımsız, ada taşınmaya değmeyen sabitler. */
const GENERIC_VALUE = /^(default|true|false|yes|no|on|off|\d+)$/i
const SURFACE_DESKTOP = new Set(['web', 'desktop'])
const SURFACE_SMALL = new Set(['mobile', 'mobil', 'app', 'mweb', 'small devices', 'small device'])

export const DEFAULT_LAYER = /^(frame|group|rectangle|ellipse|vector|line|polygon|star|union|subtract|intersect|exclude)( copy)?( \d+)?$/i

function variantOptions(target: TailorTarget): TailorProp[] {
  return target.props.filter((p) => p.type === 'VARIANT' && p.options !== undefined)
}

/** Seçilen bileşenin bulguları. Sıra: ad, varyantlar, property'ler, katmanlar. */
export function tailorFindings(target: TailorTarget, vocab: Vocabulary): TailorFinding[] {
  if (target.kind === 'component' && target.slashGroup !== undefined && target.slashGroup.length > 1) {
    const merge = mergeFinding(target, vocab)
    if (merge !== null) return [merge]
  }
  const out: TailorFinding[] = []
  const nameNorm = normalizeComponentName(target.name)
  const vprops = variantOptions(target)
  const nonVariant = target.props.filter((p) => p.type !== 'VARIANT')

  // Tek varyantlı set: düz bileşen (iyi örnekte 0/252). Varyant dışı property'si varsa set kalır.
  if (target.kind === 'set' && target.variants.length === 1 && nonVariant.length === 0) {
    out.push({
      id: 'unwrap',
      section: 'name',
      title: 'Tek varyantlı set',
      before: `${target.name} · ${target.variants[0].name}`,
      after: nameNorm,
      note: 'Tek varyant için set gerekmez; düz bileşen olur.',
      certain: true,
      ops: [{ op: 'unwrap', setId: target.id, name: nameNorm }],
      focusId: target.id
    })
    out.push(...layerFindings(target))
    return out
  }

  // Ad + değişmeyen property'ler (tek değerli varyant property: iyi örnekte 0/528).
  const constant = target.kind === 'set' && target.variants.length > 1 ? vprops.filter((p) => p.options?.length === 1) : []
  if (constant.length > 0) {
    const segments = nameNorm.split(' / ').map((s) => s.toLocaleLowerCase('tr-TR'))
    const moved: string[] = []
    for (const p of constant) {
      const v = (p.options as string[])[0]
      const title = capitalizeFirst(v.trim())
      if (GENERIC_VALUE.test(v.trim())) continue
      if (segments.includes(title.toLocaleLowerCase('tr-TR'))) continue
      moved.push(title)
      segments.push(title.toLocaleLowerCase('tr-TR'))
    }
    const newName = [nameNorm, ...moved].filter((s) => s !== '').join(' / ')
    const ops: TailorOp[] = [{ op: 'variants', setId: target.id, edit: { drop: constant.map((p) => p.name) } }]
    if (newName !== target.name) ops.push({ op: 'rename-node', nodeId: target.id, name: newName })
    out.push({
      id: 'constant',
      section: 'name',
      title: moved.length > 0 ? 'Adın parçası varyanta gömülmüş' : 'Değişmeyen property',
      before: moved.length > 0 ? target.name : constant.map((p) => `${p.name}=${(p.options as string[])[0]}`).join(' · '),
      after: moved.length > 0 ? newName : 'Kaldır',
      note:
        moved.length > 0
          ? `${listTr(constant.map((p) => p.name))} her varyantta aynı; ada taşınır, ${constant.length > 1 ? 'hepsi' : 'property'} silinir.`
          : 'Her varyantta aynı değer; bir şey ayırt etmiyor.',
      certain: true,
      ops,
      focusId: target.id
    })
  } else if (nameNorm !== target.name && nameNorm !== '') {
    out.push({
      id: 'name',
      section: 'name',
      title: 'Ad biçimi',
      before: target.name,
      after: nameNorm,
      note: 'Ayraç boşluklu “ / ”, kelimeler büyük harfle.',
      certain: true,
      ops: [{ op: 'rename-node', nodeId: target.id, name: nameNorm }],
      focusId: target.id
    })
  }

  if (target.kind === 'set') out.push(...variantFindings(target, vprops.filter((p) => !constant.includes(p)), vocab))
  out.push(...propFindings(target))
  out.push(...layerFindings(target))
  return out
}

function variantFindings(target: TailorTarget, vprops: TailorProp[], vocab: Vocabulary): TailorFinding[] {
  const out: TailorFinding[] = []
  const taken = new Set(vprops.map((p) => p.name))
  const finalName = new Map<string, string>(vprops.map((p) => [p.name, p.name]))

  for (const p of vprops) {
    const options = p.options as string[]
    const lower = options.map((o) => o.trim().toLocaleLowerCase('tr-TR'))

    // Surface: Web/Mobile, System/Size'a yazılmış platform (iyi örnekte Surface hep Desktop | Small Devices).
    const isPlatform =
      options.length >= 2 && lower.every((v) => SURFACE_DESKTOP.has(v) || SURFACE_SMALL.has(v)) && lower.some((v) => SURFACE_DESKTOP.has(v))
    if (isPlatform) {
      const map: Record<string, string> = {}
      for (const o of options) {
        const target2 = SURFACE_DESKTOP.has(o.trim().toLocaleLowerCase('tr-TR')) ? 'Desktop' : 'Small Devices'
        if (o !== target2) map[o] = target2
      }
      const collide = new Set(Object.values(map).concat(options.filter((o) => map[o] === undefined))).size < options.length
      if (!collide && (p.name !== 'Surface' || Object.keys(map).length > 0) && !(p.name !== 'Surface' && taken.has('Surface'))) {
        const edit: VariantEdit = { values: { [p.name]: map } }
        if (p.name !== 'Surface') edit.rename = { [p.name]: 'Surface' }
        out.push({
          id: `surface:${p.name}`,
          section: 'variants',
          title: 'Platform property’si',
          before: `${p.name} = ${options.join(' · ')}`,
          after: `Surface = ${options.map((o) => map[o] ?? o).join(' · ')}`,
          note: 'Sistemde platform Surface ile söylenir.',
          certain: true,
          ops: [{ op: 'variants', setId: target.id, edit }],
          focusId: target.id
        })
        finalName.set(p.name, 'Surface')
        taken.add('Surface')
        continue
      }
    }

    // Figma'nın verdiği property adı (iyi örnekte 0/528).
    if (DEFAULT_PROP.test(p.name)) {
      const suggestion = suggestPropName(options, vocab, taken)
      if (suggestion !== null) {
        taken.add(suggestion)
        finalName.set(p.name, suggestion)
        out.push({
          id: `prop:${p.name}`,
          section: 'variants',
          title: 'Property adı',
          before: p.name,
          after: suggestion,
          note: `Değerleri ${listTr(options.slice(0, 3))}${options.length > 3 ? '…' : ''}; kütüphanede bu değerler ${suggestion} adıyla.`,
          certain: false,
          ops: [{ op: 'variants', setId: target.id, edit: { rename: { [p.name]: suggestion } } }],
          focusId: target.id
        })
      } else {
        out.push({
          id: `prop:${p.name}`,
          section: 'variants',
          title: 'Property adı',
          before: p.name,
          after: null,
          note: 'Figma’nın verdiği ad; değerlerine bakıp adını sen ver.',
          certain: false,
          ops: [],
          focusId: target.id
        })
      }
    } else {
      // Yalnızca tire/alt çizgili ya da küçük harfle başlayan ad (Hover or Selected gibi sistem adlarına dokunulmaz).
      const norm = normalizePropName(p.name)
      if ((/[-_]/.test(p.name) || /^[a-zçğıöşü]/.test(p.name)) && norm !== p.name && !taken.has(norm)) {
        taken.add(norm)
        finalName.set(p.name, norm)
        out.push({
          id: `propname:${p.name}`,
          section: 'variants',
          title: 'Property adı biçimi',
          before: p.name,
          after: norm,
          certain: true,
          ops: [{ op: 'variants', setId: target.id, edit: { rename: { [p.name]: norm } } }],
          focusId: target.id
        })
      }
    }

    // Açık/kapalı değerleri (iyi örnekte 54/54 False | True).
    if (options.length === 2 && lower.every((v) => BOOL_TRUE.has(v) || BOOL_FALSE.has(v)) && !lower.every((v) => v === 'true' || v === 'false')) {
      const map: Record<string, string> = {}
      for (const o of options) map[o] = BOOL_TRUE.has(o.trim().toLocaleLowerCase('tr-TR')) ? 'True' : 'False'
      if (new Set(Object.values(map)).size === 2) {
        out.push({
          id: `bool:${p.name}`,
          section: 'variants',
          title: 'Açık/kapalı değerleri',
          before: options.join(' · '),
          after: options.map((o) => map[o]).join(' · '),
          note: `${finalName.get(p.name)}: kütüphanede iki değerli property hep False · True.`,
          certain: true,
          ops: [{ op: 'variants', setId: target.id, edit: { values: { [p.name]: map } } }],
          focusId: target.id
        })
        continue
      }
    }

    // True/False'a başka durum karışmış: bildirilir.
    const hasBool = lower.includes('true') && lower.includes('false')
    if (hasBool && options.length > 2) {
      const extra = options.filter((o) => !['true', 'false'].includes(o.trim().toLowerCase()))
      out.push({
        id: `boolmix:${p.name}`,
        section: 'variants',
        title: 'Açık/kapalı değerine başka durum karışmış',
        before: `${finalName.get(p.name)} = ${options.join(' · ')}`,
        after: null,
        note: `${listTr(extra)} ayrı bir property olmalı (ör. State=Disabled).`,
        certain: false,
        ops: [],
        focusId: target.id
      })
    }

    // Dinlenme hâli Enabled.
    if (finalName.get(p.name) === 'State' || p.name === 'State') {
      const map: Record<string, string> = {}
      let sure = true
      const has = (v: string) => lower.includes(v)
      if (has('default') && !has('enabled')) map[options[lower.indexOf('default')]] = 'Enabled'
      if (has('active') && !has('enabled') && !has('default')) {
        map[options[lower.indexOf('active')]] = 'Enabled'
        sure = false
      }
      if (has('passive') && !has('disabled')) {
        map[options[lower.indexOf('passive')]] = 'Disabled'
        sure = false
      }
      const keys = Object.keys(map)
      if (keys.length > 0) {
        out.push({
          id: `state:${p.name}`,
          section: 'variants',
          title: 'Durum adları',
          before: keys.join(' · '),
          after: keys.map((k) => map[k]).join(' · '),
          note: 'Sistemde dinlenme hâli Enabled.',
          certain: sure,
          ops: [{ op: 'variants', setId: target.id, edit: { values: { [p.name]: map } } }],
          focusId: target.id
        })
        continue
      }
    }

    // Küçük harfle başlayan değer (iyi örnekte yalnızca özel adlar).
    const caseMap: Record<string, string> = {}
    for (const o of options) {
      const t = capitalizeFirst(o.trim())
      if (t !== o && !options.includes(t)) caseMap[o] = t
    }
    if (Object.keys(caseMap).length > 0) {
      const keys = Object.keys(caseMap)
      out.push({
        id: `case:${p.name}`,
        section: 'variants',
        title: 'Değer biçimi',
        before: keys.join(' · '),
        after: keys.map((k) => caseMap[k]).join(' · '),
        note: `${finalName.get(p.name)}: değerler büyük harfle başlar.`,
        certain: true,
        ops: [{ op: 'variants', setId: target.id, edit: { values: { [p.name]: caseMap } } }],
        focusId: target.id
      })
    }

    // Figma'nın verdiği ya da kopyadan kalmış değer adı: bildirilir, adı tasarımcı verir.
    for (const o of options) {
      const t = o.trim()
      const base = t.replace(/\s?\d+$/, '').trim()
      const copied = base !== t && base !== '' && !/^\d+$/.test(t) && options.some((x) => x.trim() === base)
      if (DEFAULT_VALUE.test(t) || copied) {
        const variant = target.variants.find((v) => parseVariantName(v.name).some(([k, val]) => k === p.name && val === o))
        out.push({
          id: `value:${p.name}:${o}`,
          section: 'variants',
          title: 'Değer adı',
          before: t,
          after: null,
          note: copied ? `Sondaki sayı kopyadan kalmış gibi; adını sen ver.` : 'Figma’nın verdiği ad; adını sen ver.',
          certain: false,
          ops: [],
          focusId: variant?.id ?? target.id
        })
      }
    }
  }

  // Size, State'ten önce (iyi örnekte 6/6).
  const names = vprops.map((p) => p.name)
  const sizeOld = vprops.find((p) => finalName.get(p.name) === 'Size')?.name
  const stateOld = vprops.find((p) => finalName.get(p.name) === 'State')?.name
  if (sizeOld !== undefined && stateOld !== undefined && names.indexOf(stateOld) < names.indexOf(sizeOld)) {
    const order = names.filter((n) => n !== sizeOld)
    order.splice(order.indexOf(stateOld), 0, sizeOld)
    out.push({
      id: 'order',
      section: 'variants',
      title: 'Property sırası',
      before: names.map((n) => finalName.get(n)).join(', '),
      after: order.map((n) => finalName.get(n)).join(', '),
      note: 'Kütüphanede Size, State’ten önce gelir.',
      certain: true,
      ops: [{ op: 'variants', setId: target.id, edit: { order } }],
      focusId: target.id
    })
  }

  out.push(...missingVariants(target, vprops))
  return out
}

/**
 * Eksik kombinasyon. Kütüphanede de 78 çok property'li setin 22'sinde boşluk var (bilinçli): yalnızca küçük
 * matriste (≤ 32 kombinasyon, ≤ 2 eksik) öneri olarak gelir. En yakın varyantın kopyası eklenir.
 */
function missingVariants(target: TailorTarget, vprops: TailorProp[]): TailorFinding[] {
  const multi = vprops.filter((p) => (p.options?.length ?? 0) > 1)
  if (multi.length < 2) return []
  const total = multi.reduce((n, p) => n * (p.options as string[]).length, 1)
  if (total > 32) return []
  const present = target.variants.map((v) => new Map(parseVariantName(v.name)))
  const combos: Map<string, string>[] = [new Map()]
  for (const p of multi) {
    const next: Map<string, string>[] = []
    for (const c of combos) for (const o of p.options as string[]) next.push(new Map(c).set(p.name, o))
    combos.splice(0, combos.length, ...next)
  }
  const missing = combos.filter((c) => !present.some((v) => multi.every((p) => v.get(p.name) === c.get(p.name))))
  if (missing.length === 0 || missing.length > 2) return []
  return missing.map((c, i) => {
    // En az farklı olan; eşitlikte farkı en sondaki property'de olan (baştaki property'ler aynı kalsın).
    let best = 0
    let bestScore = Infinity
    present.forEach((v, j) => {
      const differing = multi.map((p, k) => (v.get(p.name) !== c.get(p.name) ? k : -1)).filter((k) => k >= 0)
      const score = differing.length * 100 - (differing[0] ?? 0)
      if (score < bestScore) {
        bestScore = score
        best = j
      }
    })
    const source = target.variants[best]
    const sourcePairs = parseVariantName(source.name)
    const name = formatVariantName(sourcePairs.map(([k, v]) => [k, c.get(k) ?? v]))
    return {
      id: `missing:${i}`,
      section: 'variants' as const,
      title: 'Eksik varyant',
      before: '',
      after: formatVariantName(multi.map((p) => [p.name, c.get(p.name) as string])),
      note: `${formatVariantName(multi.map((p) => [p.name, new Map(sourcePairs).get(p.name) as string]))} kopyalanır; görünümünü sen ver.`,
      certain: false,
      ops: [{ op: 'add-variant' as const, setId: target.id, sourceId: source.id, name }],
      focusId: target.id,
      fixLabel: 'Ekle'
    }
  })
}

/** Varyant dışı property adları: emoji/Show atılır, numaralı ikon Leading/Trailing, Text1 → Text, Swap eşi. */
function propFindings(target: TailorTarget): TailorFinding[] {
  const props = target.props.filter((p) => p.type !== 'VARIANT')
  if (props.length === 0) return []
  const renames = new Map<string, { to: string; sure: boolean }>()
  const clean = (n: string) =>
    n
      .replace(/^[^A-Za-z0-9ÇĞİÖŞÜçğıöşüÂÎÛâîû]+/, '')
      .replace(/^(show|has|is|göster)\s+/i, '')
      .replace(/\?+$/, '')
      .replace(/\s+/g, ' ')
      .trim()
  const byLayerOrder = (a: TailorProp, b: TailorProp) =>
    Number(b.layer?.first === true) - Number(a.layer?.first === true) || Number(a.layer?.last === true) - Number(b.layer?.last === true)

  // BOOLEAN: numaralı aynı kök iki tane → soldaki Leading, sağdaki Trailing (sistem: Leading 10, Trailing 9 set).
  const bools = props.filter((p) => p.type === 'BOOLEAN')
  const groups = new Map<string, TailorProp[]>()
  for (const p of bools) {
    const c = clean(p.name)
    const base = c.replace(/\s?\d+$/, '').trim()
    if (base !== c) groups.set(base, [...(groups.get(base) ?? []), p])
    else if (c !== p.name && c !== '') renames.set(p.key, { to: titleCase(c), sure: true })
  }
  for (const [base, list] of Array.from(groups)) {
    if (list.length === 2 && list.every((p) => p.layer !== undefined)) {
      const [a, b] = [...list].sort(byLayerOrder)
      if (a.layer?.first === true || b.layer?.last === true) {
        renames.set(a.key, { to: 'Leading', sure: true })
        renames.set(b.key, { to: 'Trailing', sure: true })
        continue
      }
    }
    if (list.length === 1) renames.set(list[0].key, { to: titleCase(base), sure: true })
  }

  // TEXT: Text1/Text 2/Enter Value → ilki Text, diğerleri bağlı katmanın adıyla.
  const texts = props.filter((p) => p.type === 'TEXT' && /^(text\s?\d*|enter value|value\s?\d*)$/i.test(clean(p.name)))
  const sortedTexts = [...texts].sort(byLayerOrder)
  sortedTexts.forEach((p, i) => {
    if (i === 0) {
      if (p.name !== 'Text') renames.set(p.key, { to: 'Text', sure: true })
      return
    }
    const layer = p.layer?.name ?? ''
    const meaningful = layer !== '' && !DEFAULT_LAYER.test(layer) && !/^text\s?\d*$/i.test(layer) && layer !== p.layer?.characters
    if (meaningful) renames.set(p.key, { to: `${titleCase(clean(layer))} Text`, sure: false })
  })
  for (const p of props.filter((x) => x.type === 'TEXT' && !texts.includes(x))) {
    const c = clean(p.name)
    if (c !== p.name && c !== '') renames.set(p.key, { to: titleCase(c), sure: true })
  }

  // INSTANCE_SWAP: aynı katmanın görünürlüğünü yöneten BOOLEAN'ın adıyla `Swap X` (sistem 13/14).
  for (const p of props.filter((x) => x.type === 'INSTANCE_SWAP')) {
    const pair = bools.find((b) => b.layer !== undefined && b.layer.id === p.layer?.id)
    if (pair === undefined) continue
    const boolName = renames.get(pair.key)?.to ?? pair.name
    const want = `Swap ${boolName}`
    if (want !== p.name) renames.set(p.key, { to: want, sure: renames.get(pair.key)?.sure ?? true })
  }

  // Çakışan adlar düşer.
  const finalNames = new Map(props.map((p) => [p.key, renames.get(p.key)?.to ?? p.name]))
  const counts = new Map<string, number>()
  for (const n of Array.from(finalNames.values())) counts.set(n, (counts.get(n) ?? 0) + 1)
  const out: TailorFinding[] = []
  for (const sure of [true, false]) {
    const items = props.filter((p) => {
      const r = renames.get(p.key)
      return r !== undefined && r.sure === sure && (counts.get(r.to) ?? 0) === 1
    })
    if (items.length === 0) continue
    const pairs = items.map((p) => ({ before: p.name, after: (renames.get(p.key) as { to: string }).to }))
    out.push({
      id: sure ? 'props' : 'props-guess',
      section: 'props',
      title: 'Property adları',
      before: pairs[0].before,
      after: pairs[0].after,
      note: sure ? propNote(items[0], pairs[0].after) : 'Bağlı katmanın adından.',
      certain: sure,
      count: items.length > 1 ? items.length : undefined,
      extra: pairs.slice(1),
      ops: items.map((p) => ({ op: 'rename-prop' as const, ownerId: target.id, key: p.key, name: (renames.get(p.key) as { to: string }).to })),
      focusId: target.id
    })
  }
  return out
}

function propNote(p: TailorProp, after: string): string | undefined {
  if (after === 'Leading') return 'Parça solda; sistemde soldaki parça Leading.'
  if (after === 'Trailing') return 'Parça sağda; sistemde sağdaki parça Trailing.'
  if (/^swap /i.test(after)) return 'Aynı yuvanın görünürlüğüyle eş ad.'
  if (p.type === 'BOOLEAN') return 'Kütüphanede görünürlük property’si düz ad (Leading, Title).'
  return undefined
}

/** Katman rolü: yapıdan. Bilinmiyorsa null (öneri yok). */
export function layerRole(l: TailorLayer): string | null {
  if (l.type === 'RECTANGLE' || l.type === 'ELLIPSE' || l.type === 'VECTOR' || l.type === 'LINE') {
    if (l.thin) return 'Divider'
    if (l.index === 0 && l.fillsParent && l.siblings > 1) return 'Background'
    return null
  }
  if (l.type !== 'FRAME' && l.type !== 'GROUP') return null
  if (l.parentHorizontal && l.iconChild && l.siblings > 1 && l.index === 0) return 'Leading'
  if (l.parentHorizontal && l.iconChild && l.siblings > 1 && l.index === l.siblings - 1) return 'Trailing'
  if (l.childTypes.length > 0 && l.childTypes.every((t) => t === 'TEXT')) return l.childTypes.length === 1 ? 'Label' : 'Texts'
  if (l.childTypes.length === 1) return 'Wrapper'
  if (l.childTypes.length > 1) return 'Content'
  return null
}

/** İçerik gibi duran metin katmanı adı: birden çok kelime, Türkçe harf, iki nokta ya da sondaki sayı. */
function contentLike(name: string): boolean {
  return /\s/.test(name.trim()) || /[çğıöşüÇĞİÖŞÜ:]/.test(name) || /\d+$/.test(name)
}

function layerFindings(target: TailorTarget): TailorFinding[] {
  const out: TailorFinding[] = []
  const unnamed: { l: TailorLayer; role: string }[] = []
  for (const l of target.layers) {
    if (!DEFAULT_LAYER.test(l.name.trim())) continue
    const role = layerRole(l)
    if (role !== null) unnamed.push({ l, role })
  }
  if (unnamed.length > 0) {
    out.push({
      id: 'layers',
      section: 'layers',
      title: 'Adsız katman',
      before: unnamed[0].l.name,
      after: unnamed[0].role,
      certain: false,
      count: unnamed.length > 1 ? unnamed.length : undefined,
      extra: unnamed.slice(1).map((u) => ({ before: u.l.name, after: u.role })),
      ops: unnamed.flatMap((u) => u.l.ids.map((id) => ({ op: 'rename-node' as const, nodeId: id, name: u.role }))),
      focusId: unnamed[0].l.ids[0]
    })
  }

  // Metin katmanının adı içerikten kalmış ve bir varyantta metinden farklı: rol adı Label.
  const mismatched = target.layers.filter(
    (l) =>
      l.type === 'TEXT' &&
      l.texts !== undefined &&
      l.name !== 'Label' &&
      (contentLike(l.name) || l.texts.some((t) => t.trim() === l.name.trim())) &&
      l.texts.some((t) => t.trim() !== l.name.trim())
  )
  if (mismatched.length > 0) {
    const first = mismatched[0]
    const differs = (first.texts as string[]).find((t) => t.trim() !== first.name.trim()) ?? ''
    out.push({
      id: 'text-layers',
      section: 'layers',
      title: 'Katman adı metinden farklı',
      before: first.name,
      after: 'Label',
      note: `Metin “${differs.length > 40 ? differs.slice(0, 40) + '…' : differs}”; katman adı rolünü söylesin.`,
      certain: false,
      count: mismatched.length > 1 ? mismatched.length : undefined,
      extra: mismatched.slice(1).map((l) => ({ before: l.name, after: 'Label' })),
      ops: mismatched.flatMap((l) => l.ids.map((id) => ({ op: 'rename-node' as const, nodeId: id, name: 'Label' }))),
      focusId: first.ids[0]
    })
  }
  return out
}

/**
 * `/` adlı tekil bileşenler bir varyant seti gibi duruyor (`Tag/Small/False/On` ×8; iyi örnekte 0). Ortak baş
 * set adı olur, kalan segmentler property; adları sözlükten, bulunamazsa Property N (sonraki taramada sorulur).
 */
function mergeFinding(target: TailorTarget, vocab: Vocabulary): TailorFinding | null {
  const group = target.slashGroup as { id: string; name: string }[]
  const split = group.map((g) => g.name.split('/').map((s) => s.trim()))
  const len = split[0].length
  if (len < 2 || split.some((s) => s.length !== len)) return null
  let prefix = 0
  while (prefix < len - 1 && split.every((s) => s[prefix].toLocaleLowerCase('tr-TR') === split[0][prefix].toLocaleLowerCase('tr-TR'))) prefix++
  if (prefix === 0) return null
  const positions = Array.from({ length: len - prefix }, (_, i) => i + prefix)
  const taken = new Set<string>()
  let allNamed = true
  const propNames = positions.map((pos, i) => {
    const values = Array.from(new Set(split.map((s) => s[pos])))
    const name = suggestPropName(values, vocab, taken)
    if (name === null) {
      allNamed = false
      return `Property ${i + 1}`
    }
    taken.add(name)
    return name
  })
  // Tek segment değişiyorsa değerler varyant gibi olmalı (Large/Small, On/Off, 48 px). Değilse ayrı bileşenler
  // (Web / PDP / Product Info, Web / PDP / Image): birleştirme önerilmez.
  const varying = positions.filter((pos) => new Set(split.map((s) => s[pos].toLocaleLowerCase('tr-TR'))).size > 1)
  if (varying.length === 0) return null
  if (varying.length === 1) {
    const i = positions.indexOf(varying[0])
    const values = split.map((s) => s[varying[0]].toLocaleLowerCase('tr-TR'))
    const variantLike = values.every((v) => BOOL_TRUE.has(v) || BOOL_FALSE.has(v) || /^\d+(\s?px)?$/.test(v))
    if (!variantLike && /^Property \d+$/.test(propNames[i])) return null
  }
  const value = (v: string) => {
    const l = v.toLocaleLowerCase('tr-TR')
    if (BOOL_TRUE.has(l)) return 'True'
    if (BOOL_FALSE.has(l)) return 'False'
    return capitalizeFirst(v)
  }
  const variantNames = split.map((s) => formatVariantName(positions.map((pos, i) => [propNames[i], value(s[pos])])))
  if (new Set(variantNames).size !== variantNames.length) return null
  const setName = normalizeComponentName(split[0].slice(0, prefix).join('/'))
  return {
    id: 'merge',
    section: 'name',
    title: 'Varyant yerine ayrı bileşenler',
    before: `${group[0].name} · ${group.length} bileşen`,
    after: `${setName} · ${propNames.join(', ')}`,
    note: allNamed
      ? 'Tek sette birleşir; ekranlardaki kopyalar bağlı kalır.'
      : 'Tek sette birleşir; adı bulunamayan property’leri sonra sen adlandır.',
    certain: false,
    ops: [{ op: 'merge', componentIds: group.map((g) => g.id), variantNames, setName }],
    focusId: target.id,
    fixLabel: 'Birleştir'
  }
}

function listTr(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} ve ${items[items.length - 1]}`
}
