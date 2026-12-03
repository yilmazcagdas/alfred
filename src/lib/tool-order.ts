// Ana ekrandaki araç sırası kişiye göre: tasarımcının en çok kullandığı araç başta.
// Kullanım = araçta iş yapmak (src/lib/usage.ts USE_EVENTS; ziyaret başına en fazla 1). Eski kullanım zamanla
// ağırlığını yitirir (yarı ömür 30 gün): alışkanlık değişince sıra da birkaç haftada değişir.
// Sıra açılışta bir kez hesaplanır, oturum boyu kıpırdamaz (tasarımcı fark etmesin).

export type ToolScores = Record<string, { score: number; at: number }>

const DAY = 86_400_000
export const HALF_LIFE_DAYS = 30

function decayed(entry: { score: number; at: number }, now: number): number {
  const age = Math.max(0, now - entry.at) / DAY
  return entry.score * Math.pow(0.5, age / HALF_LIFE_DAYS)
}

/** Bir kullanım ekler (yeni nesne döner). */
export function bump(scores: ToolScores, id: string, now: number): ToolScores {
  const prev = scores[id]
  return { ...scores, [id]: { score: (prev ? decayed(prev, now) : 0) + 1, at: now } }
}

/** Supabase geçmişinden ilk puanlar (bu bilgisayarda hiç kayıt yokken bir kez). */
export function scoresFromHistory(rows: readonly { feature: string; at: string }[], now: number): ToolScores {
  const sorted = rows
    .map((r) => ({ feature: r.feature, at: Date.parse(r.at) }))
    .filter((r) => Number.isFinite(r.at))
    .sort((a, b) => a.at - b.at)
  let scores: ToolScores = {}
  for (const r of sorted) scores = bump(scores, r.feature, Math.min(r.at, now))
  return scores
}

/**
 * Varsayılan sıradaki kimlikleri puana göre dizer. Puan tam sayıya yuvarlanır (iki araç birbirine çok yakınken her
 * açılışta yer değiştirmesin); eşitlikte ve hiç kullanılmayanlarda varsayılan sıra korunur.
 */
export function orderByUse<T extends string>(defaults: readonly T[], scores: ToolScores, now: number): T[] {
  const rank = (id: T) => {
    const e = scores[id]
    return e ? Math.round(decayed(e, now)) : 0
  }
  return defaults
    .map((id, i) => ({ id, i, r: rank(id) }))
    .sort((a, b) => b.r - a.r || a.i - b.i)
    .map((x) => x.id)
}
