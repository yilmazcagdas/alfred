// Figma REST bağlantısı: tasarımcının kendi Figma anahtarıyla (PAT) dosyanın bilgisi okunur.
// Anahtar yalnızca bu bilgisayarda (clientStorage) durur. Yanıtlar oturum boyu bellekte.

import type { FigmaConnection } from '../types'

const TOKEN_KEY = 'alfred.figmaToken'
const API = 'https://api.figma.com/v1'

export async function getToken(): Promise<string | null> {
  const token = (await figma.clientStorage.getAsync(TOKEN_KEY)) as string | undefined
  return token !== undefined && token !== '' ? token : null
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** Figma'nın kendi hata metni (ör. "Invalid scope") */
    readonly detail: string
  ) {
    super(`Figma API ${status}: ${detail}`)
  }
}

export async function getJson<T>(token: string, path: string): Promise<T> {
  return request<T>(token, path)
}

/** JSON gövdeli POST (yorum yanıtı gibi yazan istekler). Hata ayrıştırması GET ile aynı. */
export async function postJson<T>(token: string, path: string, body: unknown): Promise<T> {
  return request<T>(token, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
}

async function request<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...((init.headers as Record<string, string> | undefined) ?? {}), 'X-Figma-Token': token }
  })
  if (!res.ok) {
    let detail = ''
    try {
      const body = (await res.json()) as { err?: string; message?: string }
      detail = body.err ?? body.message ?? ''
    } catch {
      // gövde JSON değil
    }
    throw new ApiError(res.status, detail)
  }
  return (await res.json()) as T
}

/** `GET /v1/files/:key/meta` yanıtının kullandığımız kısmı. */
export type FileMeta = {
  name?: string
  folder_name?: string
  last_touched_at?: string
  creator?: { handle?: string; id?: string; img_url?: string }
  last_touched_by?: { handle?: string; id?: string; img_url?: string }
}

/** Oturum boyu önbellek: fileKey → dosyanın meta bilgisi (klasör + Dosya kartı aynı isteği paylaşır). */
const folderCache = new Map<string, Promise<FileMeta>>()

/** force: son güncelleme bilgisi için önbelleği atlar (yenile). */
export function fileMeta(token: string, key: string, force = false): Promise<FileMeta> {
  const cached = folderCache.get(key)
  if (cached !== undefined && !force) return cached
  const request = getJson<{ file?: FileMeta } & FileMeta>(token, `/files/${key}/meta`).then((data) => data.file ?? data)
  folderCache.set(key, request)
  request.catch(() => {
    if (folderCache.get(key) === request) folderCache.delete(key)
  })
  return request
}

async function folderOf(token: string, key: string): Promise<string | null> {
  return (await fileMeta(token, key)).folder_name ?? null
}

export function explain(error: unknown): { state: FigmaConnection['state']; message: string } {
  if (error instanceof ApiError) {
    const figmaSays = error.detail !== '' ? ` Figma’nın yanıtı: ${error.status} · ${error.detail}` : ` (Figma ${error.status})`
    if (error.status === 401)
      return { state: 'invalid', message: `Token geçersiz: Figma’da silinmiş ya da süresi dolmuş. Yeni token üretip bağlan.${figmaSays}` }
    if (error.status === 403)
      return { state: 'invalid', message: `Token’da file_metadata:read izni yok. Bu izinle yeni token üret.${figmaSays}` }
    if (error.status === 404)
      return { state: 'invalid', message: `Figma bu dosyayı bulamadı ya da bu hesap dosyayı göremiyor.${figmaSays}` }
    if (error.status === 429) return { state: 'offline', message: 'Figma çok sık istek aldı. Biraz sonra yenile.' }
  }
  return { state: 'offline', message: 'Figma’ya bağlanılamadı. İnternet bağlantını kontrol edip yenile.' }
}

/** Figma bağlantısının durumu ve (bağlıysa) açık dosyanın klasörü. */
export async function checkConnection(): Promise<FigmaConnection> {
  const token = await getToken()
  if (token === null) return { state: 'none' }
  const key = figma.fileKey
  if (key === undefined) return { state: 'offline', message: 'Figma bu dosyanın kimliğini Alfred’e vermedi.' }
  try {
    return { state: 'ok', folderName: await folderOf(token, key) }
  } catch (error) {
    return explain(error)
  }
}

/** Token'ı açık dosyanın bilgisini okuyarak dener, geçerse kaydeder. Hata yoksa null. */
export async function saveToken(raw: string): Promise<string | null> {
  const token = raw.trim()
  if (token === '') return 'Token boş.'
  const key = figma.fileKey
  if (key === undefined) return 'Figma bu dosyanın kimliğini Alfred’e vermedi; token denenemedi.'
  folderCache.clear()
  try {
    await folderOf(token, key)
  } catch (error) {
    folderCache.clear()
    return explain(error).message
  }
  await figma.clientStorage.setAsync(TOKEN_KEY, token)
  return null
}

export async function clearToken(): Promise<void> {
  folderCache.clear()
  await figma.clientStorage.deleteAsync(TOKEN_KEY)
}
