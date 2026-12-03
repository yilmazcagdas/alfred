// Sistem kütüphaneleri: şirket ayarından (company/libraries.json). Saf mantık, test edilir.
//
// Kütüphane ADLA tanınır (Figma'daki dosya adı). Türü, ayardaki kısa adıdır (`label`); sistem dışı olan 'other'.

import { config, type LibraryConfig, type LibraryRole } from '../config'

/** Sistem kütüphanesinin kısa adı (ayardaki `label`) ya da sistem dışı için 'other'. */
export type LibraryKind = string

/** "[Library]" öneki, emoji, noktalama ve büyük/küçük harf atılır: "[Library] bileşen kütüphanesi - Web" → "bileşen kütüphanesi web" */
function normalize(name: string): string {
  return name
    .replace(/\[library\]/gi, ' ')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9ğüşöç]+/g, ' ')
    .trim()
}

/**
 * Taslak sayfası mı: tasarımcı burada deneme yapıp eski kütüphanelerden bileşen çekmiş olabilir.
 * "🚧 Drafts", "Draft", "Taslaklar" gibi adlar.
 */
export function isDraftPageName(name: string): boolean {
  return /draft|taslak/i.test(name)
}

/** Ad bir sistem kütüphanesinin adı mı (sonuna sürüm eklenmiş olabilir: "Tokens v2"). */
export function systemLibrary(name: string): LibraryConfig | null {
  const n = normalize(name)
  if (n === '') return null
  return config().libraries.find((lib) => {
    const own = normalize(lib.name)
    return own !== '' && (n === own || n.startsWith(`${own} `))
  }) ?? null
}

export function libraryKind(name: string): LibraryKind {
  return systemLibrary(name)?.label ?? 'other'
}

export function libraryRole(name: string): LibraryRole | null {
  return systemLibrary(name)?.role ?? null
}

export interface LibraryUsage {
  /** Kütüphane dosyasının adı (Figma'daki gibi) */
  name: string
  /** Kütüphane dosyasının kimliği. Kütüphanesi bulunamayanlar için "unknown". */
  fileKey: string
  /** Dosyadaki bileşen kopyası sayısı */
  count: number
}

const familyOf = (name: string): string | null => {
  const i = name.indexOf('/')
  return i > 0 ? normalize(name.slice(0, i)) : null
}

/**
 * Hiçbir kütüphanede yayında olmayan bileşen bir sistem kütüphanesinden mi kaldırılmış : adının ailesi ("Store & Seller / …") sistem kütüphanesinde
 * yayındaysa oradan kaldırılmış sayılır. Yerine: aynı adla ya da bu adla başlayan yayındaki bileşen
 * ("Authorized" → "Authorized Dealer"); birden çok varsa en kısa adlı. `published`: set ve tek bileşen adları
 * (varyant adları değil), sistem kütüphanelerinin sırasıyla.
 */
export function removedFrom(
  name: string,
  published: { name: string; kind: LibraryKind }[]
): { kind: LibraryKind; replacement?: string } | null {
  const family = familyOf(name)
  if (family === null) return null
  const own = normalize(name)
  const sameFamily = published.filter((p) => familyOf(p.name) === family)
  if (sameFamily.length === 0) return null
  const exact = sameFamily.find((p) => normalize(p.name) === own)
  const longer = sameFamily
    .filter((p) => normalize(p.name).startsWith(`${own} `))
    .sort((a, b) => a.name.length - b.name.length)[0]
  const match = exact ?? longer
  return match !== undefined ? { kind: match.kind, replacement: match.name.trim() } : { kind: sameFamily[0].kind }
}
