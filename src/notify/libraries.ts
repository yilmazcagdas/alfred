// Sistem kütüphanelerinin yayındaki içeriği: bileşenler, setler, stiller.
//
// Hangi dosyaların sistem kütüphanesi olduğu şirket ayarından gelir (company/libraries.json). İÇERİK koda yazılmaz,
// her oturumda bu dosyalardan okunur (`GET /v1/files/:key/components`, `/component_sets`, `/styles`; izin
// `library_content:read`). İstek sayısı dosyanın büyüklüğünden bağımsızdır. Listeler oturum boyu bellekte.

import { config } from '../config'
import { ApiError, getJson, getToken } from './folders'

export type KindName = string

interface Approved {
  /** Kısa ad (ayardaki `label`) */
  kind: KindName
  name: string
  fileKey: string
  role: 'tokens' | 'components' | 'utilities'
  variables: boolean
}

const approved = (): Approved[] => config().libraries.map((l) => ({ kind: l.label, name: l.name, fileKey: l.fileKey, role: l.role, variables: l.variables }))

/** Açık dosya sistem kütüphanelerinden biri mi. Orada dokümantasyon sayfaları da durur; araçlar yazmaz. */
export function isLibraryFile(): boolean {
  const key = figma.fileKey
  return key !== undefined && approved().some((lib) => lib.fileKey === key)
}

class ScopeMissing extends Error {}
class RateLimited extends Error {}
class TokenInvalid extends Error {}

async function lookup<T>(token: string, path: string): Promise<T | null> {
  try {
    return await getJson<T>(token, path)
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 404) return null
      if (error.status === 401) throw new TokenInvalid(error.detail)
      if (error.status === 403) throw new ScopeMissing(error.detail)
      if (error.status === 429) throw new RateLimited()
    }
    throw error
  }
}

// ---------- Yayındaki bileşenler ----------

let perLibrary: Map<KindName, Promise<Set<string>>> | null = null

/** Yayındaki bir bileşen ya da set (REST listesinden; Detach Avcısı adla eşler). */
export interface LibraryEntry {
  key: string
  name: string
  kind: KindName
  isSet: boolean
  /** Varyantın set'i (yalnızca varyant bileşenlerde) */
  setKey?: string
  setName?: string
}

interface RestComponent {
  key: string
  name: string
  node_id?: string
  containing_frame?: { containingComponentSet?: { nodeId?: string; name?: string } | null }
}

let perLibraryEntries: Map<KindName, Promise<LibraryEntry[]>> | null = null

function libraryEntries(token: string): Map<KindName, Promise<LibraryEntry[]>> {
  if (perLibraryEntries !== null) return perLibraryEntries
  const lists = new Map<KindName, Promise<LibraryEntry[]>>()
  for (const lib of approved()) {
    const one = (path: string) =>
      lookup<{ meta?: { components?: RestComponent[]; component_sets?: RestComponent[] } }>(token, path).then(
        (data) => [...(data?.meta?.components ?? []), ...(data?.meta?.component_sets ?? [])]
      )
    lists.set(
      lib.kind,
      Promise.all([one(`/files/${lib.fileKey}/components`), one(`/files/${lib.fileKey}/component_sets`)]).then(
        ([components, sets]) => {
          const setByNode = new Map(sets.filter((s) => s.node_id).map((s) => [s.node_id as string, s]))
          const entries: LibraryEntry[] = sets.map((s) => ({ key: s.key, name: s.name, kind: lib.kind, isSet: true }))
          for (const c of components) {
            const parent = c.containing_frame?.containingComponentSet ?? null
            const set = parent?.nodeId ? setByNode.get(parent.nodeId) : undefined
            entries.push({
              key: c.key,
              name: c.name,
              kind: lib.kind,
              isSet: false,
              setKey: set?.key,
              setName: set?.name ?? parent?.name ?? undefined
            })
          }
          return entries
        }
      )
    )
  }
  perLibraryEntries = lists
  Promise.all(lists.values()).catch(() => {
    if (perLibraryEntries === lists) perLibraryEntries = null
  })
  return lists
}

let tokenTextStylesRequest: Promise<{ key: string; name: string }[]> | null = null

/**
 * Token kütüphanelerinin yayındaki metin stilleri. Yalnızca ad + key; değerler import ile okunur.
 * Oturum boyu; hata olursa bir sonraki çağrı yeniden dener. Anahtar ya da token kütüphanesi yoksa null.
 */
export async function tokenTextStyles(): Promise<{ key: string; name: string }[] | null> {
  const token = await getToken()
  const sources = approved().filter((lib) => lib.role === 'tokens')
  if (token === null || sources.length === 0) return null
  if (tokenTextStylesRequest === null) {
    const request = Promise.all(
      sources.map((lib) => lookup<{ meta?: { styles?: { key: string; name: string; style_type: string }[] } }>(token, `/files/${lib.fileKey}/styles`))
    ).then((lists) => lists.flatMap((data) => (data?.meta?.styles ?? []).filter((s) => s.style_type === 'TEXT').map(({ key, name }) => ({ key, name }))))
    tokenTextStylesRequest = request
    request.catch(() => {
      if (tokenTextStylesRequest === request) tokenTextStylesRequest = null
    })
  }
  return tokenTextStylesRequest
}

let approvedStylesRequest: Promise<Set<string>> | null = null

/**
 * Karantina: sistem kütüphanelerinin yayındaki TÜM stillerinin key'leri (dolgu, metin, efekt, ızgara;
 * `GET /v1/files/:key/styles`, `library_content:read`). Oturum boyu; hata olursa bir sonraki çağrı yeniden dener.
 * Token yoksa null. Hata `libraryErrorMessage` ile okunur.
 */
export async function approvedStyleKeys(): Promise<Set<string> | null> {
  const token = await getToken()
  if (token === null) return null
  if (approvedStylesRequest === null) {
    const request = Promise.all(
      approved().map((lib) =>
        lookup<{ meta?: { styles?: { key: string }[] } }>(token, `/files/${lib.fileKey}/styles`).then((data) => {
          // Kütüphane dosyası bulunamadıysa (404) liste eksik kalır: güvenli tarafta kalmak için hata.
          if (data === null) throw new Error(`${lib.name} okunamadı`)
          return (data.meta?.styles ?? []).map((s) => s.key)
        })
      )
    ).then((lists) => new Set(lists.flat()))
    approvedStylesRequest = request
    request.catch(() => {
      if (approvedStylesRequest === request) approvedStylesRequest = null
    })
  }
  return approvedStylesRequest
}

/** Karantina: sistem kütüphanelerinin yayındaki bileşen ve set key'leri tek kümede. Token yoksa null. */
export async function approvedComponentKeys(): Promise<Set<string> | null> {
  const token = await getToken()
  if (token === null) return null
  const keys = new Set<string>()
  for (const [kind, request] of Array.from(libraryLists(token))) {
    const list = await request
    // Boş liste = kütüphane okunamadı (404 sessizce boş döner); o kütüphanenin kopyaları yabancı sanılmasın.
    if (list.size === 0) throw new Error(`${approved().find((lib) => lib.kind === kind)?.name ?? kind} okunamadı`)
    for (const key of Array.from(list)) keys.add(key)
  }
  return keys
}

/**
 * Karantina: teamLibrary'deki kütüphane adı bir sistem kütüphanesinin BİREBİR adı mı. Bağ koparan araç yalnızca tam
 * adla tanır; kütüphane yeniden adlandırılırsa "ekli değil" der ve dokunmaz (güvenli taraf).
 */
export function approvedKindByName(name: string): KindName | null {
  const n = name.trim().toLocaleLowerCase('tr-TR')
  return approved().find((lib) => lib.name.toLocaleLowerCase('tr-TR') === n)?.kind ?? null
}

/** Değişken yayınlayan sistem kütüphaneleri: iş dosyasında ekli olmaları beklenir. */
export function variableLibraries(): { kind: KindName; name: string }[] {
  return approved().filter((lib) => lib.variables)
}

/** Verilen rollerdeki sistem kütüphanelerinin kısa adları. */
export function kindsOf(...roles: Approved['role'][]): KindName[] {
  return approved().filter((lib) => roles.includes(lib.role)).map((lib) => lib.kind)
}

/** Kütüphane listesi isteğinin hatası, tasarımcının anlayacağı tek cümle. */
export function libraryErrorMessage(error: unknown): string {
  if (error instanceof TokenInvalid) return 'Figma anahtarı geçersiz. Bağlantılar’dan yeni anahtar ekle.'
  if (error instanceof ScopeMissing) return 'Figma anahtarında library_content:read izni yok. Bu izinle yeni bir anahtar üret.'
  if (error instanceof RateLimited) return 'Figma çok sık istek aldı. Bir dakika sonra yenile.'
  if (error instanceof Error && !(error instanceof ApiError) && error.message.endsWith('okunamadı')) return `${error.message}.`
  return describe(error)
}

/** Detach Avcısı: sistem kütüphanelerinin yayındaki bileşen ve setleri. Token yoksa null. */
export async function approvedLibraryEntries(): Promise<Map<KindName, Promise<LibraryEntry[]>> | null> {
  const token = await getToken()
  if (token === null) return null
  return libraryEntries(token)
}

function libraryLists(token: string): Map<KindName, Promise<Set<string>>> {
  if (perLibrary !== null) return perLibrary
  const lists = new Map<KindName, Promise<Set<string>>>()
  for (const [kind, request] of Array.from(libraryEntries(token)))
    lists.set(
      kind,
      request.then((entries) => new Set(entries.map((e) => e.key)))
    )
  perLibrary = lists
  Promise.all(lists.values()).catch(() => {
    if (perLibrary === lists) perLibrary = null
  })
  return lists
}

/** Hata metni: neyin olduğunu söyler; ağ hatası değilse "internet" demez. */
function describe(error: unknown): string {
  if (error instanceof ApiError) return `Figma isteği yanıtlamadı (${error.status}${error.detail !== '' ? ` · ${error.detail}` : ''}). Biraz sonra yeniden dene.`
  return `Figma’ya ulaşılamadı (${String(error)}).`
}

