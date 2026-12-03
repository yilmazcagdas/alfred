// Kişiye göre araç sırası (saf mantık src/lib/tool-order.ts). Puanlar yalnızca bu bilgisayarda (clientStorage).
// Bu bilgisayarda hiç kayıt yoksa kişinin geçmişi Supabase `usage_events`'ten bir kez okunur (tek istek) ve
// sonraki açılışta sıraya yansır; açılışı asla bekletmez.

import { headers, rest, sbFetch, supabaseOn } from './supabase'
import { FEATURES, type FeatureId } from '../features'
import { bump, orderByUse, scoresFromHistory, type ToolScores } from '../lib/tool-order'

const STORE_KEY = 'alfred.toolOrder.v1'
const TIMEOUT = 5000
/** Açılışta clientStorage okuması bundan uzun sürerse varsayılan sıra (pencere beklemesin). */
const READ_LIMIT = 400

const TOOL_IDS = new Set<string>(FEATURES.map((f) => f.id))
const DEFAULT_ORDER: FeatureId[] = FEATURES.map((f) => f.id)

let scores: ToolScores | null = null
let writing: Promise<void> = Promise.resolve()

function race<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))])
}

async function read(): Promise<ToolScores | null> {
  try {
    const raw = (await figma.clientStorage.getAsync(STORE_KEY)) as ToolScores | undefined
    return raw && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
}

async function seedFromHistory(): Promise<void> {
  let id: string | null = null
  try {
    id = figma.currentUser?.id ?? null
  } catch {
    id = null
  }
  if (id === null || !supabaseOn()) return
  try {
    const res = await Promise.race([
      sbFetch(`${rest('usage_events')}?select=feature,at&user_id=eq.${encodeURIComponent(id)}&order=id&limit=1000`, {
        headers: headers()
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('zaman aşımı')), TIMEOUT))
    ])
    if (!res.ok) return
    const rows = ((await res.json()) as { feature: string; at: string }[]).filter((r) => TOOL_IDS.has(r.feature))
    const seeded = scoresFromHistory(rows, Date.now())
    // Bu arada kullanılan araçlar varsa onlar da kalsın.
    if (scores !== null) for (const [k, v] of Object.entries(scores)) if (!(k in seeded) || seeded[k].at < v.at) seeded[k] = v
    scores = seeded
    await figma.clientStorage.setAsync(STORE_KEY, scores).catch(() => undefined)
  } catch {
    // Ağ yoksa bir sonraki açılışta yeniden denenir (kayıt yazılmadı).
  }
}

/** Açılışta bir kez: kişinin araç sırası. Hiç kayıt yoksa varsayılan sıra + arka planda geçmişten tohum. */
export async function loadToolOrder(): Promise<FeatureId[]> {
  const stored = await race(read(), READ_LIMIT, null)
  if (stored === null) {
    scores = {}
    void seedFromHistory()
    return DEFAULT_ORDER
  }
  scores = stored
  return orderByUse(DEFAULT_ORDER, stored, Date.now())
}

/** Araç kullanıldı (markUsed): puan artar, sıra bir sonraki açılışta değişir. */
export function recordToolUse(feature: string): void {
  if (!TOOL_IDS.has(feature)) return
  writing = writing.then(async () => {
    scores = bump(scores ?? (await read()) ?? {}, feature, Date.now())
    await figma.clientStorage.setAsync(STORE_KEY, scores).catch(() => undefined)
  })
}
