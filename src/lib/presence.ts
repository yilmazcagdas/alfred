// Supabase Realtime presence durumu (Phoenix biçimi): anahtar → oturumlar (meta). Aynı kişi iki Figma penceresinde
// Alfred açtıysa tek anahtarda iki meta olur. Saf; canlı bağlantı src/data/realtime.ts.

export type Meta = { phx_ref: string } & Record<string, unknown>
export type PresenceMap = Record<string, Meta[]>

/** Sunucunun gönderdiği tam durum (katılınca, yeniden bağlanınca). */
export function presenceState(state: unknown): PresenceMap {
  const out: PresenceMap = {}
  if (state === null || typeof state !== 'object') return out
  for (const [key, value] of Object.entries(state as Record<string, { metas?: Meta[] }>)) {
    const metas = Array.isArray(value?.metas) ? value.metas : []
    if (metas.length > 0) out[key] = metas.slice()
  }
  return out
}

/** Değişiklik: önce katılanlar eklenir, sonra ayrılan oturumlar phx_ref ile çıkar (Phoenix sırası). */
export function presenceDiff(map: PresenceMap, diff: unknown): PresenceMap {
  const out: PresenceMap = {}
  for (const [k, v] of Object.entries(map)) out[k] = v.slice()
  const d = (diff ?? {}) as { joins?: unknown; leaves?: unknown }
  for (const [key, metas] of Object.entries(presenceState(d.joins))) {
    const have = out[key] ?? []
    const refs = new Set(have.map((m) => m.phx_ref))
    out[key] = [...have, ...metas.filter((m) => !refs.has(m.phx_ref))]
  }
  for (const [key, metas] of Object.entries(presenceState(d.leaves))) {
    const gone = new Set(metas.map((m) => m.phx_ref))
    const left = (out[key] ?? []).filter((m) => !gone.has(m.phx_ref))
    if (left.length > 0) out[key] = left
    else delete out[key]
  }
  return out
}

export type LobbyPlayer = { id: string; name: string; /** Süren maçın kimliği; boşta ise null */ match: string | null }

/** Alfred'i açık olan diğer kişiler. Kişinin oturumlarından biri maçtaysa maçta sayılır. */
export function lobbyPlayers(map: PresenceMap, me: string | null): LobbyPlayer[] {
  const out: LobbyPlayer[] = []
  for (const [key, metas] of Object.entries(map)) {
    if (key === me || metas.length === 0) continue
    const named = metas.find((m) => typeof m.name === 'string')
    const busy = metas.find((m) => typeof m.match === 'string')
    out.push({ id: key, name: typeof named?.name === 'string' ? named.name : 'Adı bilinmeyen', match: typeof busy?.match === 'string' ? busy.match : null })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'tr'))
}
