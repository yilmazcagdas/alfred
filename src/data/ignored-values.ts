// Sihirli Sayı Bulucu · yok sayılan değerler (Supabase `ignored_values`). Token karşılığı olmayan ama bilerek bırakılan
// değer (ör. Tooltip'teki 5 px padding) Yoksay ile buraya yazılır; ekipte herkes o dosyada o değer için uyarı görmez.
//
// Anahtar: dosya + katman + alanlar. Yanında taramadaki değer (`expected`) tutulur: değer sonradan değişirse kayıt
// geçersiz sayılır, Alfred yeniden uyarır. Katmana yazılmaz (kütüphane dosyalarına yazmak yasak, kesin kural 2).
// Anahtar herkese açık publishable anahtardır; RLS okuma, ekleme, güncelleme ve silme (Geri al) verir.

import { headers, rest, sbFetch, supabaseOn } from './supabase'


const CACHE_KEY = 'alfred.ignoredValues.v1'
const MAX_AGE = 60_000
const TIMEOUT = 3000

type Row = { node_id: string; fields: string; value: string }

/** Dosya anahtarı → (katman|alanlar → değer) */
let byFile = new Map<string, Map<string, string>>()
const fetchedAt = new Map<string, number>()
let loaded = false

const withTimeout = <T>(p: Promise<T>): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Supabase zaman aşımı')), TIMEOUT))])

const rowKey = (nodeId: string, fields: string[]) => `${nodeId}|${fields.join(',')}`

/** Figma dosya kimliği; vermezse Yoksay kullanılamaz. */
export function currentFileKey(): string | null {
  try {
    return figma.fileKey ?? null
  } catch {
    return null
  }
}

async function fromCache(): Promise<void> {
  if (loaded) return
  loaded = true
  try {
    const raw = (await figma.clientStorage.getAsync(CACHE_KEY)) as [string, [string, string][]][] | undefined
    if (Array.isArray(raw)) byFile = new Map(raw.map(([file, rows]) => [file, new Map(rows)]))
  } catch {
    // önbellek yoksa boş
  }
}

async function saveCache(): Promise<void> {
  const raw = Array.from(byFile.entries()).map(([file, rows]) => [file, Array.from(rows.entries())])
  await figma.clientStorage.setAsync(CACHE_KEY, raw).catch(() => undefined)
}

/** Açık dosyanın listesini tazeler; hata olursa son bilinen listeyle devam eder, asla fırlatmaz. */
export async function loadIgnoredValues(fileKey: string): Promise<void> {
  await fromCache()
  if (!supabaseOn()) return
  if (Date.now() - (fetchedAt.get(fileKey) ?? 0) < MAX_AGE) return
  try {
    const res = await withTimeout(
      sbFetch(`${rest('ignored_values')}?select=node_id,fields,value&file_key=eq.${encodeURIComponent(fileKey)}&limit=10000`, {
        headers: headers()
      })
    )
    if (!res.ok) throw new Error(`Supabase ${res.status}`)
    const rows = (await res.json()) as Row[]
    byFile.set(fileKey, new Map(rows.map((r) => [`${r.node_id}|${r.fields}`, r.value])))
    fetchedAt.set(fileKey, Date.now())
    await saveCache()
  } catch (error) {
    console.warn('Alfred: yok sayılan değerler okunamadı, son bilinen liste kullanılıyor', error)
  }
}

/** Değer yok sayılmış mı? Kayıttaki değer şimdikinden farklıysa hayır (değer değişti, yeniden uyar). */
export function isIgnoredValue(fileKey: string, nodeId: string, fields: string[], value: string): boolean {
  return byFile.get(fileKey)?.get(rowKey(nodeId, fields)) === value
}

export async function ignoreValue(fileKey: string, nodeId: string, fields: string[], value: string): Promise<void> {
  await fromCache()
  const rows = byFile.get(fileKey) ?? new Map<string, string>()
  rows.set(rowKey(nodeId, fields), value)
  byFile.set(fileKey, rows)
  await saveCache()
  // Supabase bağlı değilse liste yalnızca bu cihazda tutulur.
  if (!supabaseOn()) return
  let who: { name: string | null; id: string | null } = { name: null, id: null }
  try {
    who = { name: figma.currentUser?.name ?? null, id: figma.currentUser?.id ?? null }
  } catch {
    // kullanıcı bilgisi yoksa adsız yazılır
  }
  const res = await withTimeout(
    sbFetch(`${rest('ignored_values')}?on_conflict=file_key,node_id,fields`, {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        file_key: fileKey,
        node_id: nodeId,
        fields: fields.join(','),
        value,
        added_by: who.name,
        added_by_id: who.id
      })
    })
  )
  if (!res.ok) throw new Error(`Supabase ${res.status}`)
}

export async function unignoreValue(fileKey: string, nodeId: string, fields: string[]): Promise<void> {
  await fromCache()
  byFile.get(fileKey)?.delete(rowKey(nodeId, fields))
  await saveCache()
  // Supabase bağlı değilse liste yalnızca bu cihazda tutulur.
  if (!supabaseOn()) return
  const q = `file_key=eq.${encodeURIComponent(fileKey)}&node_id=eq.${encodeURIComponent(nodeId)}&fields=eq.${encodeURIComponent(fields.join(','))}`
  const res = await withTimeout(sbFetch(`${rest('ignored_values')}?${q}`, { method: 'DELETE', headers: headers() }))
  if (!res.ok) throw new Error(`Supabase ${res.status}`)
}
