// Ana ekrandaki Dosya kartı: dosyayı oluşturan, son güncelleme, sürüm geçmişi ve tahmini oluşturulma tarihi.
//
// Plugin API bunların hiçbirini vermez; tasarımcının Figma token'ıyla REST'ten okunur (salt okuma):
//   GET /v1/files/:key/meta      → creator, last_touched_at, last_touched_by   (file_metadata:read)
//   GET /v1/files/:key/versions  → sürümler, en yeni önce, sayfa sayfa         (file_versions:read)
// Figma oluşturulma tarihini vermez. Tahmin: sürüm geçmişindeki en eski kayıt. Eski dosyada oraya ulaşmak çok
// sayfa ister; bu yüzden her oturumda en fazla MAX_PAGES sayfa geriye gidilir, kalınan yer ve bulunan en eski
// tarih bu bilgisayarda dosya başına saklanır (en eski kayıt değişmez), sonraki açılışta oradan devam edilir.

import type { FileInfo } from '../types'
import type { FileVersion } from '../lib/file-info'
import { ApiError, explain, fileMeta, getJson, getToken } from './folders'

const PAGE_SIZE = 50
/** Bir oturumda en eski kayda doğru gidilen en fazla sayfa (50'şer kayıt). */
const MAX_PAGES = 12
/** Listede gösterilen son kayıt sayısı (ilk sayfa). */
const HISTORY_SIZE = 50

type RawVersion = {
  id: string
  created_at: string
  label?: string | null
  description?: string | null
  user?: { handle?: string }
}
type VersionsPage = { versions?: RawVersion[]; pagination?: { next_page?: string | null } }

/** Dosya başına: bulunan en eski kayıt ve devam edilecek yer (null = en başa ulaşıldı). */
type CreatedCache = { oldestAt: string; cursor: string | null }
const cacheKey = (key: string) => `alfred.fileCreated.v1.${key}`

const toVersion = (v: RawVersion): FileVersion => ({
  id: String(v.id),
  at: v.created_at,
  label: v.label ?? null,
  description: v.description ?? null,
  user: v.user?.handle ?? 'Bilinmeyen'
})

async function versionsPage(token: string, key: string, before: string | null): Promise<{ versions: RawVersion[]; more: boolean }> {
  const query = `?page_size=${PAGE_SIZE}${before === null ? '' : `&before=${encodeURIComponent(before)}`}`
  const page = await getJson<VersionsPage>(token, `/files/${key}/versions${query}`)
  const versions = page.versions ?? []
  const more = versions.length > 0 && Boolean(page.pagination?.next_page)
  return { versions, more }
}

const older = (a: string, b: string) => (new Date(a).getTime() <= new Date(b).getTime() ? a : b)

/**
 * İki aşamada gönderir: önce meta + son kayıtlar (hızlı), sonra en eski kayda doğru ilerleyip tahmini tarih.
 * isCancelled: yenile ile yeni istek gelirse eskisi yarıda bırakılır.
 */
export async function loadFileInfo(send: (info: FileInfo) => void, isCancelled: () => boolean, force: boolean): Promise<void> {
  const token = await getToken()
  if (token === null) return send({ state: 'none' })
  const key = figma.fileKey
  if (key === undefined) return send({ state: 'error', message: 'Figma bu dosyanın kimliğini Alfred’e vermedi.' })

  let meta
  try {
    meta = await fileMeta(token, key, force)
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return send({ state: 'none' })
    return send({ state: 'error', message: explain(error).message })
  }
  if (isCancelled()) return

  const base = {
    state: 'ok' as const,
    creator: meta.creator?.handle ?? null,
    lastTouchedAt: meta.last_touched_at ?? null,
    lastTouchedBy: meta.last_touched_by?.handle ?? null
  }
  let info: Extract<FileInfo, { state: 'ok' }> = { ...base, versions: null, versionsError: null, created: null, createdPending: true }
  send(info)

  let first
  try {
    first = await versionsPage(token, key, null)
  } catch (error) {
    const message =
      error instanceof ApiError && error.status === 403
        ? 'Sürüm geçmişi için token’da file_versions:read izni yok.'
        : `Sürüm geçmişi okunamadı (${error instanceof ApiError ? `Figma ${error.status}` : 'bağlantı yok'}).`
    return send({ ...info, versionsError: message, createdPending: false })
  }
  if (isCancelled()) return
  const versions = first.versions.slice(0, HISTORY_SIZE).map(toVersion)
  const lastOfFirst = first.versions[first.versions.length - 1]

  // Tahmini oluşturulma: önce saklanan, yoksa ilk sayfanın en eskisi.
  const stored = (await figma.clientStorage.getAsync(cacheKey(key)).catch(() => undefined)) as CreatedCache | undefined
  let oldestAt = lastOfFirst?.created_at ?? null
  let cursor: string | null = first.more && lastOfFirst !== undefined ? String(lastOfFirst.id) : null
  if (stored !== undefined) {
    oldestAt = oldestAt === null ? stored.oldestAt : older(stored.oldestAt, oldestAt)
    // Saklanan yer ilk sayfadan daha geride; oradan devam edilir. İlk sayfa her şeyi kapsıyorsa (more yok) bitti.
    cursor = first.more ? stored.cursor : null
  }
  info = { ...info, versions, created: oldestAt === null ? null : { at: oldestAt, complete: cursor === null }, createdPending: cursor !== null }
  send(info)
  if (cursor === null) {
    if (oldestAt !== null) await figma.clientStorage.setAsync(cacheKey(key), { oldestAt, cursor: null }).catch(() => undefined)
    return
  }

  for (let page = 0; page < MAX_PAGES && cursor !== null; page++) {
    let next
    try {
      next = await versionsPage(token, key, cursor)
    } catch {
      break // 429 ya da ağ: bulunanla kal, sonraki açılışta devam
    }
    if (isCancelled()) return
    const last = next.versions[next.versions.length - 1]
    if (last !== undefined) oldestAt = oldestAt === null ? last.created_at : older(last.created_at, oldestAt)
    cursor = next.more && last !== undefined ? String(last.id) : null
  }
  if (oldestAt !== null) await figma.clientStorage.setAsync(cacheKey(key), { oldestAt, cursor }).catch(() => undefined)
  if (isCancelled()) return
  send({ ...info, created: oldestAt === null ? null : { at: oldestAt, complete: cursor === null }, createdPending: false })
}
