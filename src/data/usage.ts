// Kullanım istatistikleri (Supabase `usage_events`). Her araç açılışı bir satır: araç, kim, sürüm, zaman.
// Aynı publishable anahtar (src/data/team-words.ts). Tablonun kuralları (RLS) yalnızca ekleme ve okuma verir.
// Kayıt araç açılışını asla bekletmez; gönderilemeyen satırlar kuyrukta kalır, sonraki açılışta gider.
// Tablo SQL'i:

import { headers, rest, sbFetch, supabaseOn } from './supabase'
import { summarize, type UsageResult, type UsageRow } from '../lib/usage'
import { VERSION } from '../version'

const QUEUE_KEY = 'alfred.usageQueue.v1'
const QUEUE_MAX = 200
const TIMEOUT = 5000
/** Supabase tek istekte en fazla 1.000 satır döndürür; sayfalayarak okunur. */
const PAGE = 1000

type Event = { feature: string; user_id: string | null; user_name: string | null; version: string; at: string }

const withTimeout = <T>(p: Promise<T>): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Supabase zaman aşımı')), TIMEOUT))])

function me(): { name: string | null; id: string | null } {
  try {
    return { name: figma.currentUser?.name ?? null, id: figma.currentUser?.id ?? null }
  } catch {
    return { name: null, id: null }
  }
}

async function readQueue(): Promise<Event[]> {
  try {
    const raw = (await figma.clientStorage.getAsync(QUEUE_KEY)) as Event[] | undefined
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

async function writeQueue(events: Event[]): Promise<void> {
  await figma.clientStorage.setAsync(QUEUE_KEY, events.slice(-QUEUE_MAX)).catch(() => undefined)
}

async function post(events: Event[]): Promise<boolean> {
  try {
    const res = await withTimeout(
      sbFetch(rest('usage_events'), {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(events)
      })
    )
    return res.ok
  } catch {
    return false
  }
}

let sending: Promise<void> = Promise.resolve()

/** Araç açılışını kaydeder (kuyruktaki eski satırlarla birlikte). Asla fırlatmaz. */
export function logUsage(feature: string): void {
  if (!supabaseOn()) return
  const who = me()
  const event: Event = { feature, user_id: who.id, user_name: who.name, version: VERSION, at: new Date().toISOString() }
  // Sırayla: iki hızlı açılış kuyruğu birbirinin üstüne yazmasın.
  sending = sending.then(async () => {
    const batch = [...(await readQueue()), event]
    const ok = await post(batch)
    await writeQueue(ok ? [] : batch)
  })
}

/** Kuyrukta kalanları gönderir (Alfred açılışında). */
export function flushUsage(): void {
  if (!supabaseOn()) return
  sending = sending.then(async () => {
    const batch = await readQueue()
    if (batch.length > 0 && (await post(batch))) await writeQueue([])
  })
}

export type { UsageResult } from '../lib/usage'

/** sinceDays null: tüm zamanlar. */
export async function loadUsage(sinceDays: number | null): Promise<UsageResult> {
  try {
    const filter = sinceDays === null ? '' : `&at=gte.${new Date(Date.now() - sinceDays * 86_400_000).toISOString()}`
    const rows: UsageRow[] = []
    for (let from = 0; ; from += PAGE) {
      const res = await withTimeout(
        sbFetch(`${rest('usage_events')}?select=feature,user_id,user_name,at${filter}&order=id`, {
          headers: { ...headers(), Range: `${from}-${from + PAGE - 1}` }
        })
      )
      if (res.status === 404) return { state: 'error', message: 'Supabase\'de usage_events tablosu yok.' }
      if (!res.ok) return { state: 'error', message: `Supabase okunamadı (${res.status}).` }
      const page = (await res.json()) as UsageRow[]
      rows.push(...page)
      if (page.length < PAGE) break
    }
    return { state: 'ok', features: summarize(rows) }
  } catch {
    return { state: 'error', message: 'Supabase\'e ulaşılamadı.' }
  }
}
