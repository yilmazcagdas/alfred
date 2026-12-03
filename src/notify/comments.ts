// Bildirimler · Açık yorumlar (main tarafı). Tasarımcının Figma token'ıyla REST:
//   GET  /v1/files/:key/comments                  → tüm yorumlar (file_comments:read)
//   POST /v1/files/:key/comments {message, comment_id} → köke "✅ Düzeltildi" yanıtı (file_comments:write)
// Yorumu çözen bir uç yok; Plugin API yorumları hiç görmez. Önbellek yok: Bildirimler açılınca, yenile ile ve
// pencere odağı dönüşünde canlı okunur (hafif tek istek).

import type { CommentReplied, CommentsResult } from '../types'
import { DONE_REPLY, openThreads, type DoneLog, type RawComment } from '../lib/comments'
import { ApiError, getJson, getToken, postJson } from './folders'

// Alfred'den Düzeltildi yazılan yorumlar (bu bilgisayarda, dosya başına): Figma yanıt metnini farklı döndürse de
// yorum "Düzeltildi yazıldı" sayılır; tasarımcı farkında olmadan ikinci kez yazmaz (2026-11-09).
const doneLogKey = (fileKey: string) => `alfred.commentsDone.v1.${fileKey}`
const readDoneLog = async (fileKey: string): Promise<DoneLog> =>
  ((await figma.clientStorage.getAsync(doneLogKey(fileKey)).catch(() => undefined)) as DoneLog | undefined) ?? {}
async function logDone(fileKey: string, id: string): Promise<void> {
  const log = await readDoneLog(fileKey)
  log[id] = Date.now()
  await figma.clientStorage.setAsync(doneLogKey(fileKey), log).catch(() => undefined)
}

const figmaSays = (error: ApiError) =>
  error.detail !== '' ? ` Figma’nın yanıtı: ${error.status} · ${error.detail}` : ` (Figma ${error.status})`

/** me: figma.currentUser.name (mention tespiti için). */
export async function loadComments(me: string | null): Promise<CommentsResult> {
  const token = await getToken()
  if (token === null) return { state: 'no-token', threads: [] }
  const key = figma.fileKey
  if (key === undefined)
    return { state: 'error', threads: [], message: 'Figma bu dosyanın kimliğini Alfred’e vermedi; yorumlar okunamıyor.' }
  try {
    const data = await getJson<{ comments?: RawComment[] }>(token, `/files/${key}/comments`)
    // Profil görseli alan adı manifest'teki allowedDomains'te olmalı; yeni bir alan çıkarsa konsoldan görülür.
    const hosts = new Set((data.comments ?? []).map((c) => c.user?.img_url?.replace(/^(https?:\/\/[^/]+).*$/, '$1') ?? ''))
    hosts.delete('')
    if (hosts.size > 0) console.log('Alfred: yorum avatar alan adları', Array.from(hosts))
    return { state: 'ok', threads: openThreads(data.comments ?? [], { me, doneLog: await readDoneLog(key) }) }
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) return { state: 'no-token', threads: [] }
      if (error.status === 403)
        return {
          state: 'no-scope',
          threads: [],
          message: `Figma token’ında file_comments:read izni yok. Bu izinle yeni token üret.${figmaSays(error)}`
        }
      if (error.status === 429) return { state: 'error', threads: [], message: 'Figma çok sık istek aldı. Biraz sonra yenile.' }
      return { state: 'error', threads: [], message: `Yorumlar okunamadı.${figmaSays(error)}` }
    }
    return { state: 'error', threads: [], message: 'Figma’ya ulaşılamadı. İnternet bağlantını kontrol edip yenile.' }
  }
}

/** Kök yoruma DONE_REPLY yanıtı yazar. Geri alınamaz; çağıran onayı almış olmalı. */
export async function replyDone(id: string): Promise<CommentReplied> {
  const token = await getToken()
  if (token === null) return { id, error: 'Figma bağlantısı gerekli.', noScope: false }
  const key = figma.fileKey
  if (key === undefined) return { id, error: 'Figma bu dosyanın kimliğini Alfred’e vermedi.', noScope: false }
  try {
    await postJson(token, `/files/${key}/comments`, { message: DONE_REPLY, comment_id: id })
    await logDone(key, id)
    return { id, error: null, noScope: false }
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 403)
        return { id, error: `Token’da file_comments:write izni yok. Bu izinle yeni token üret.${figmaSays(error)}`, noScope: true }
      if (error.status === 429) return { id, error: 'Figma çok sık istek aldı; kalanlar yazılmadı. Biraz sonra dene.', noScope: false }
      return { id, error: `Yanıt yazılamadı.${figmaSays(error)}`, noScope: false }
    }
    return { id, error: 'Figma’ya ulaşılamadı; yanıt yazılmadı.', noScope: false }
  }
}

/** Yanıt yazmayı durduran hata: izin eksik ya da istek sınırı (kalanlara aynı hata verilir). */
export const stopsReplying = (r: CommentReplied): boolean => r.noScope || /çok sık istek/.test(r.error ?? '')
