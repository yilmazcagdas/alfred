// `company/` (ya da verilen klasör) → doğrulanmış şirket ayarı. configure.mjs, manifest üretimi ve testler ortak kullanır.
// Klasör yoksa boş ayar döner: plugin "kurulmamış" derlenir, ayar isteyen araçlar kapalı gelir.
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

export const EMPTY = {
  company: '',
  plugin: { id: 'alfred-open', name: 'Alfred' },
  supabase: null,
  libraries: [],
  system: { radiusRules: false, roleRules: false, surfaceRule: false, skipComponents: [], themedComponents: [] },
  writing: { brands: [], extraWords: [], phrases: [], style: { informalAddress: false, buttonTitleCase: false, messageSentenceCase: false }, product: '', examples: [] },
  team: { admins: [], profileNames: {}, members: [], mentor: null },
  data: {
    source: null,
    columns: { name: '', seller: '', price: '', oldPrice: '', image: '', imageWide: '', category: '', rating: '', reviewCount: '' },
    imageDomains: [],
    cacheHours: 24
  },
  fields: { orderNumber: '', couponWords: [] },
  cards: []
}

const COLUMN_KEYS = ['name', 'seller', 'price', 'oldPrice', 'image', 'imageWide', 'category', 'rating', 'reviewCount']
const FORMATS = ['text', 'price', 'number', 'rating']
/** Gömülen CSV için üst sınır: plugin paketi şişmesin. */
const MAX_CSV = 2_000_000

/** Adresin kökü (https://cdn.ornek.com); geçersizse null. */
function origin(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' ? `${u.protocol}//${u.host}` : null
  } catch {
    return null
  }
}

/** Metindeki https adreslerinin kökleri (gömülü CSV'deki görsel adresleri). */
function originsIn(text) {
  return Array.from(new Set((text.match(/https:\/\/[^\s"',;<>]+/g) ?? []).map(origin).filter(Boolean)))
}

function loadData(dir, config, errors) {
  const data = readJson(dir, 'data.json', errors)
  if (data === null) return
  const cols = data.columns ?? {}
  for (const key of COLUMN_KEYS) config.data.columns[key] = str(cols[key])
  for (const key of Object.keys(cols)) if (!COLUMN_KEYS.includes(key)) errors.push(`data.json: columns içinde bilinmeyen alan "${key}" (olabilecekler: ${COLUMN_KEYS.join(', ')})`)
  config.data.cacheHours = Number.isFinite(data.cacheHours) && data.cacheHours >= 0 ? data.cacheHours : 24
  const domains = new Set()
  for (const d of list(data.imageDomains)) {
    const o = origin(d)
    if (o === null) errors.push(`data.json: imageDomains "${d}" https:// ile başlayan bir adres olmalı`)
    else domains.add(o)
  }
  const f = data.fields ?? {}
  config.fields = { orderNumber: str(f.orderNumber), couponWords: list(f.couponWords).map((w) => w.toLocaleUpperCase('tr')) }
  if (config.fields.orderNumber !== '' && !config.fields.orderNumber.includes('#')) errors.push('data.json: fields.orderNumber kalıbında en az bir # olmalı ("2#######42#")')

  const src = data.source
  if (src == null) {
    config.data.imageDomains = Array.from(domains)
    return
  }
  const kind = str(src.kind)
  if (kind === 'file') {
    const path = join(dir, str(src.file) || 'products.csv')
    if (!existsSync(path)) errors.push(`data.json: kaynak dosyası bulunamadı (${str(src.file) || 'products.csv'})`)
    else {
      const csv = readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
      if (csv.length > MAX_CSV) errors.push('products.csv 2 MB’tan büyük; ürün sayısını azalt ya da uzak kaynak kullan')
      else {
        config.data.source = { kind: 'file', csv }
        for (const o of originsIn(csv)) domains.add(o)
      }
    }
  } else if (kind === 'csv-url') {
    const url = str(src.url)
    if (origin(url) === null) errors.push('data.json: source.url https:// ile başlayan bir CSV adresi olmalı')
    else config.data.source = { kind: 'csv-url', url }
  } else if (kind === 'airtable') {
    const s = { kind: 'airtable', baseId: str(src.baseId), table: str(src.table), view: str(src.view), token: str(src.token) }
    if (!/^app[A-Za-z0-9]{14}$/.test(s.baseId)) errors.push('data.json: source.baseId Airtable taban kimliği olmalı (app ile başlar)')
    else if (s.table === '') errors.push('data.json: source.table boş (tablo adı ya da tbl… kimliği)')
    else if (s.token === '') errors.push('data.json: source.token boş (yalnızca bu tabloyu okuyabilen Airtable anahtarı)')
    else config.data.source = s
  } else if (kind === 'supabase') {
    const table = str(src.table)
    if (config.supabase === null) errors.push('data.json: Supabase kaynağı için önce alfred.config.json içinde supabase bağlantısı gerekli')
    else if (!/^[a-z_][a-z0-9_]*$/.test(table)) errors.push('data.json: source.table geçerli bir Supabase tablo adı olmalı')
    else config.data.source = { kind: 'supabase', table }
  } else errors.push('data.json: source.kind file, csv-url, airtable ya da supabase olmalı')
  if (config.data.source !== null && config.data.columns.name === '') errors.push('data.json: columns.name boş; her satırın başlığının (ürün adı, maç, otel adı…) hangi sütunda olduğunu yaz')
  config.data.imageDomains = Array.from(domains)
}

function loadCards(dir, config, errors) {
  const raw = readJson(dir, 'cards.json', errors)
  if (raw === null) return
  for (const [i, card] of (raw.cards ?? []).entries()) {
    const at = `cards.json: ${i + 1}. kart`
    const component = str(card.component)
    if (component === '') {
      errors.push(`${at}: component boş`)
      continue
    }
    const fields = {}
    for (const [field, value] of Object.entries(card.fields ?? {})) {
      const targets = (Array.isArray(value) ? value : [value]).map((t) => ({
        ...(str(t?.layer) ? { layer: str(t.layer) } : {}),
        ...(str(t?.property) ? { property: str(t.property) } : {}),
        ...(typeof t?.template === 'string' ? { template: t.template } : {}),
        ...(str(t?.format) ? { format: str(t.format) } : {}),
        ...(t?.hideWhenEmpty === true ? { hideWhenEmpty: true } : {}),
        ...(t?.map && typeof t.map === 'object' ? { map: Object.fromEntries(Object.entries(t.map).map(([k, v]) => [String(k), String(v)])) } : {})
      }))
      for (const t of targets) {
        if (!t.layer && !t.property) errors.push(`${at} · ${field}: layer ya da property gerekli`)
        if (t.format && !FORMATS.includes(t.format)) errors.push(`${at} · ${field}: format ${FORMATS.join(' / ')} olmalı`)
        if (t.template !== undefined && !t.template.includes('{}')) errors.push(`${at} · ${field}: template içinde değerin yeri {} olmalı`)
      }
      fields[field] = targets
    }
    if (Object.keys(fields).length === 0) errors.push(`${at}: fields boş`)
    config.cards.push({ component, fields })
  }
  if (config.cards.length > 0 && config.data.source === null) errors.push('cards.json var ama data.json içinde veri kaynağı yok; kartlar neyle dolacağını bilemez')
}


const ROLES = ['tokens', 'components', 'utilities']
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }

function readJson(dir, file, errors) {
  const path = join(dir, file)
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    errors.push(`${file}: JSON okunamadı (${error.message})`)
    return null
  }
}

const str = (v) => (typeof v === 'string' ? v.trim() : '')
const list = (v) => (Array.isArray(v) ? v.map(str).filter((s) => s !== '') : [])

/** Fotoğraf yolu (company/ içinde) → data URI. 96×96 kare önerilir; büyük dosya paketi şişirir. */
function photo(dir, path, who, errors) {
  const rel = str(path)
  if (rel === '') return ''
  const full = join(dir, rel)
  const mime = MIME[extname(full).toLowerCase()]
  if (mime === undefined) return errors.push(`team.json: ${who} fotoğrafı png, jpg ya da webp olmalı`), ''
  if (!existsSync(full)) return errors.push(`team.json: ${who} fotoğrafı bulunamadı (${rel})`), ''
  const bytes = readFileSync(full)
  if (bytes.length > 60_000) errors.push(`team.json: ${who} fotoğrafı 60 KB'tan büyük; 96×96 piksele küçült`)
  return `data:${mime};base64,${bytes.toString('base64')}`
}

/** @returns {{ config: typeof EMPTY, errors: string[], found: boolean }} */
export function loadCompany(dir = 'company') {
  const errors = []
  if (!existsSync(join(dir, 'alfred.config.json'))) return { config: structuredClone(EMPTY), errors, found: false }

  const base = readJson(dir, 'alfred.config.json', errors) ?? {}
  const config = structuredClone(EMPTY)
  config.company = str(base.company)
  if (config.company === '') errors.push('alfred.config.json: "company" boş')
  config.plugin = { id: str(base.plugin?.id) || EMPTY.plugin.id, name: str(base.plugin?.name) || EMPTY.plugin.name }

  if (base.supabase != null) {
    const url = str(base.supabase.url).replace(/\/+$/, '')
    const key = str(base.supabase.key)
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) errors.push('alfred.config.json: supabase.url "https://<proje>.supabase.co" biçiminde olmalı')
    else if (key === '') errors.push('alfred.config.json: supabase.key boş')
    else if (/service_role|^sb_secret_/.test(key)) errors.push('alfred.config.json: supabase.key gizli anahtar olamaz; publishable (anon) anahtarı yaz')
    else config.supabase = { url, key }
  }

  const libraries = readJson(dir, 'libraries.json', errors)
  for (const [i, lib] of (libraries?.libraries ?? []).entries()) {
    const entry = { role: str(lib.role), name: str(lib.name), label: str(lib.label) || str(lib.name), fileKey: str(lib.fileKey), variables: typeof lib.variables === 'boolean' ? lib.variables : str(lib.role) === 'tokens' }
    if (!ROLES.includes(entry.role)) errors.push(`libraries.json: ${i + 1}. kütüphanenin rolü ${ROLES.join(' / ')} olmalı`)
    else if (entry.name === '' || entry.fileKey === '') errors.push(`libraries.json: ${i + 1}. kütüphanede name ve fileKey gerekli`)
    else if (config.libraries.some((l) => l.label === entry.label)) errors.push(`libraries.json: "${entry.label}" adı iki kütüphanede kullanılmış; label farklı olmalı`)
    else config.libraries.push(entry)
  }

  const rules = libraries?.rules ?? {}
  config.system = {
    radiusRules: rules.radiusRules === true,
    roleRules: rules.roleRules === true,
    surfaceRule: rules.surfaceRule === true,
    skipComponents: list(rules.skipComponents),
    themedComponents: list(rules.themedComponents)
  }

  const writing = readJson(dir, 'writing-rules.json', errors)
  if (writing !== null) {
    const lower = (v) => list(v).map((w) => w.toLocaleLowerCase('tr'))
    const style = writing.style ?? {}
    config.writing = {
      brands: list(writing.brands),
      extraWords: lower(writing.extraWords),
      phrases: lower(writing.phrases).map((p) => p.replace(/\s+/g, ' ')),
      style: { informalAddress: style.informalAddress === true, buttonTitleCase: style.buttonTitleCase === true, messageSentenceCase: style.messageSentenceCase === true },
      product: str(writing.product),
      examples: list(writing.examples)
    }
  }

  loadData(dir, config, errors)
  loadCards(dir, config, errors)

  const team = readJson(dir, 'team.json', errors)
  if (team !== null) {
    config.team.admins = list(team.admins)
    config.team.profileNames = Object.fromEntries(Object.entries(team.profileNames ?? {}).map(([k, v]) => [str(k), str(v)]).filter(([k, v]) => k && v))
    config.team.members = (team.members ?? [])
      .map((m) => ({ name: str(m.name), avatar: photo(dir, m.photo, str(m.name), errors) }))
      .filter((m) => m.name !== '')
    if (team.mentor != null && str(team.mentor.name) !== '') {
      const g = team.mentor.game ?? {}
      config.team.mentor = {
        name: str(team.mentor.name),
        avatar: photo(dir, team.mentor.photo, 'rehber', errors),
        lines: Object.fromEntries(Object.entries(team.mentor.lines ?? {}).map(([k, v]) => [k, str(v)]).filter(([, v]) => v)),
        game: { open: list(g.open), win: list(g.win), loss: list(g.loss), draw: list(g.draw) }
      }
    }
  }
  return { config, errors, found: true }
}

/** Plugin'in bağlanacağı adresler (Figma bunları derleme anında ister). */
export function allowedDomains(config) {
  const domains = [
    'https://api.figma.com',
    'https://s3-alpha.figma.com',
    'https://www.figma.com',
    'https://fonts.googleapis.com',
    'https://fonts.gstatic.com',
    'https://cdn.jsdelivr.net'
  ]
  if (config.supabase !== null) domains.push(config.supabase.url, config.supabase.url.replace(/^https:/, 'wss:'))
  const source = config.data?.source ?? null
  if (source?.kind === 'airtable') domains.push('https://api.airtable.com')
  if (source?.kind === 'csv-url') {
    const o = origin(source.url)
    if (o !== null) domains.push(o)
    // Google E-Tablolar yayın adresi, içeriği googleusercontent.com alt alan adına yönlendirir.
    if (o === 'https://docs.google.com') domains.push('https://*.googleusercontent.com')
  }
  for (const d of config.data?.imageDomains ?? []) domains.push(d)
  return Array.from(new Set(domains))
}

export function networkReasoning(config) {
  const parts = [
    'api.figma.com: dosyanın sürüm geçmişi, kütüphane içerikleri ve açık yorumlar (tasarımcının kendi anahtarıyla).',
    's3-alpha.figma.com ve www.figma.com: yorum yazanların profil görselleri.',
    'Google Fonts: arayüz fontları.',
    'jsDelivr: görseldeki metni okuyan motor ve dil verisi; görsel cihazda okunur, dışarı gönderilmez.'
  ]
  if (config.supabase !== null) parts.push('Supabase: ekibin ortak sözlüğü, kullanım sayımı, geri bildirim ve oyun bağlantısı.')
  if ((config.data?.source ?? null) !== null) parts.push('Veri kaynağı ve görsel adresleri: Veri Giriş Uzmanı kartları şirketin kendi verisiyle doldurur.')
  return parts.join(' ')
}
