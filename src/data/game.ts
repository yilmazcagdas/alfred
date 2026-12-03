// XOX sonuçları (Supabase `game_results`). Her biten oyun bir satır: kim, sonuç, hamle sayısı, sürüm, zaman.
// Kalıp src/data/usage.ts ile aynı: kayıt oyunu bekletmez, gönderilemeyen satır kuyrukta kalır, sonraki açılışta gider.
// Rakip alanları boş = makine; dolu = ekip arkadaşıyla canlı maç (her oyuncu kendi satırını yazar). Tablo SQL'i: supabase/schema.sql

import { headers, rest, sbFetch, supabaseOn } from './supabase'
import { headToHead, isTeamGame, playerKey, summarizeScores, teamPairs, type GameRow, type Outcome, type XoxScores } from '../lib/xox'
import { VERSION } from '../version'

const QUEUE_KEY = 'alfred.gameQueue.v1'
/** Süren canlı maç: Alfred oyun ortasında kapanırsa bir sonraki açılışta mağlubiyet yazılır. */
const OPEN_MATCH_KEY = 'alfred.xoxOpenMatch.v1'
const QUEUE_MAX = 200
const TIMEOUT = 5000
const PAGE = 1000

type Event = GameRow & { game: 'xox'; moves: number; version: string }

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
      sbFetch(rest('game_results'), {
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

/** Biten oyunu kaydeder (kuyruktakilerle birlikte). Gönderim denemesi bitince çözülür; asla fırlatmaz. */
export type Opponent = { id: string; name: string }

export function logGame(result: Outcome, moves: number, opponent: Opponent | null = null): Promise<void> {
  if (!supabaseOn()) return Promise.resolve()
  const who = me()
  const event: Event = {
    game: 'xox',
    user_id: who.id,
    user_name: who.name,
    opponent_id: opponent?.id ?? null,
    opponent_name: opponent?.name ?? null,
    result,
    moves,
    version: VERSION,
    at: new Date().toISOString()
  }
  sending = sending.then(async () => {
    if (opponent !== null) await figma.clientStorage.deleteAsync(OPEN_MATCH_KEY).catch(() => undefined)
    const batch = [...(await readQueue()), event]
    const ok = await post(batch)
    await writeQueue(ok ? [] : batch)
  })
  return sending
}

/** Canlı maçta oyun başladı: sonucu yazılmadan Alfred kapanırsa açılışta mağlubiyet sayılır. */
export function openMatch(opponent: Opponent): void {
  if (!supabaseOn()) return
  void figma.clientStorage.setAsync(OPEN_MATCH_KEY, opponent).catch(() => undefined)
}

/** Yarıda kalmış canlı maç varsa mağlubiyet olarak yazar (Alfred açılışında). */
export async function settleOpenMatch(): Promise<void> {
  try {
    const open = (await figma.clientStorage.getAsync(OPEN_MATCH_KEY)) as Opponent | undefined
    if (open && typeof open.id === 'string') await logGame('loss', 0, { id: open.id, name: String(open.name ?? '') })
  } catch {
    // okunamazsa geç
  }
}

/** Kuyrukta kalanları gönderir (Alfred açılışında). */
export function flushGames(): void {
  if (!supabaseOn()) return
  sending = sending.then(async () => {
    const batch = await readQueue()
    if (batch.length > 0 && (await post(batch))) await writeQueue([])
  })
}

/** XoX sıralamaları: tek kişilik ve ekip arası, ayrıca bu kullanıcının ikili kayıtları. sinceDays null: tüm zamanlar. Kuyrukta bekleyen sonuçlar da sayılır. */
export async function loadGames(sinceDays: number | null): Promise<XoxScores> {
  // Süren gönderim bitsin: aynı oyun hem tabloda hem kuyrukta sayılmasın.
  await sending
  const who = me()
  try {
    const since = sinceDays === null ? null : Date.now() - sinceDays * 86_400_000
    const filter = since === null ? '' : `&at=gte.${new Date(since).toISOString()}`
    const rows: GameRow[] = []
    for (let from = 0; ; from += PAGE) {
      const res = await withTimeout(
        sbFetch(`${rest('game_results')}?select=user_id,user_name,opponent_id,opponent_name,result,at&game=eq.xox${filter}&order=id`, {
          headers: { ...headers(), Range: `${from}-${from + PAGE - 1}` }
        })
      )
      if (res.status === 404) return { state: 'error', message: 'Sıralama henüz kurulmadı (Supabase’de game_results tablosu yok).' }
      if (!res.ok) return { state: 'error', message: `Sıralama okunamadı (${res.status}).` }
      const page = (await res.json()) as GameRow[]
      rows.push(...page)
      if (page.length < PAGE) break
    }
    const queued = (await readQueue()).filter((e) => since === null || Date.parse(e.at) >= since)
    const all = [...rows, ...queued]
    const mine = playerKey(who.id, who.name)
    return {
      state: 'ok',
      players: summarizeScores(all.filter((r) => !isTeamGame(r))),
      team: summarizeScores(all.filter(isTeamGame)),
      pairs: teamPairs(all),
      versus: headToHead(all, mine),
      me: mine
    }
  } catch {
    return { state: 'error', message: 'Sıralamaya ulaşılamadı.' }
  }
}
