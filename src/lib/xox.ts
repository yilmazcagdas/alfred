// XOX (tek kişilik): saf oyun mantığı. Kurallar (winningLine, legalMoves, play) Rakibin zekâsından
// (bestMoves, pickMove) ayrı durur; çok oyunculuya geçişte kurallar aynen kullanılır.

import { normalizePersonName, teamName } from '../team/team'

export type Mark = 'X' | 'O'
export type Cell = Mark | null
/** 9 hücre, soldan sağa, yukarıdan aşağı. */
export type Board = readonly Cell[]

export const EMPTY_BOARD: Board = [null, null, null, null, null, null, null, null, null]

const LINES: readonly (readonly number[])[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6]
]

export const other = (mark: Mark): Mark => (mark === 'X' ? 'O' : 'X')

/** Tamamlanmış üçlü (hücre sıraları) ya da null. */
export function winningLine(board: Board): readonly number[] | null {
  for (const line of LINES) {
    const [a, b, c] = line
    if (board[a] !== null && board[a] === board[b] && board[a] === board[c]) return line
  }
  return null
}

export function winner(board: Board): Mark | null {
  const line = winningLine(board)
  return line === null ? null : board[line[0]]
}

export function legalMoves(board: Board): number[] {
  if (winningLine(board) !== null) return []
  const out: number[] = []
  board.forEach((cell, i) => {
    if (cell === null) out.push(i)
  })
  return out
}

export const isOver = (board: Board): boolean => legalMoves(board).length === 0

export function play(board: Board, index: number, mark: Mark): Board {
  const next = board.slice()
  next[index] = mark
  return next
}

/** Oyun sonucu, `mark` oynayanın gözünden; oyun sürüyorsa null. */
export type Outcome = 'win' | 'draw' | 'loss'
export function outcome(board: Board, mark: Mark): Outcome | null {
  const w = winner(board)
  if (w !== null) return w === mark ? 'win' : 'loss'
  return isOver(board) ? 'draw' : null
}

// Rakibin zekâsı: tam oyun ağacı (negamax). Değer sıradaki oyuncunun gözünden: artı kazanır, 0 berabere, eksi
// kaybeder. Büyüklük oyunun ne kadar erken bittiğini taşır: erken galibiyet daha iyi, geç mağlubiyet daha az kötü
// (kaybedeceği oyunda da tehdidi keser, direnir).
const memo = new Map<string, number>()

function value(board: Board, turn: Mark): number {
  const w = winner(board)
  if (w !== null) {
    const size = 10 - board.filter((c) => c !== null).length
    return w === turn ? size : -size
  }
  const moves = legalMoves(board)
  if (moves.length === 0) return 0
  const key = board.map((c) => c ?? '-').join('') + turn
  const known = memo.get(key)
  if (known !== undefined) return known
  let best = -Infinity
  for (const m of moves) best = Math.max(best, -value(play(board, m, turn), other(turn)))
  memo.set(key, best)
  return best
}

/** En iyi hamleler (hepsi aynı sonucu aynı hızda verir) ve geri kalanlar. */
export function rankMoves(board: Board, mark: Mark): { best: number[]; rest: number[] } {
  const scored = legalMoves(board).map((m) => ({ m, v: -value(play(board, m, mark), other(mark)) }))
  const top = Math.max(...scored.map((s) => s.v))
  return { best: scored.filter((s) => s.v === top).map((s) => s.m), rest: scored.filter((s) => s.v !== top).map((s) => s.m) }
}

/**
 * Rakibin dalgınlık oranı: bu olasılıkla en iyi olmayan bir hamle seçer. Kullanıcı kararı (1.2.8): nadiren yenilsin,
 * çok zor olsun. Kusursuz oynayan rakip 0,02'de oyunların ~%6'sını kazanır (0,1'de ~%28'ini).
 */
export const BLUNDER_RATE = 0.02

/**
 * Rakibin hamlesi. Anında kazanacağı hamleyi hiç kaçırmaz; onun dışında BLUNDER_RATE olasılıkla dalar.
 * `rng` [0, 1) verir (Math.random); testlerde sabit. İlk çağrı dalgınlık zarı, ikincisi eşdeğer hamleler arası seçim.
 */
export function pickMove(board: Board, mark: Mark, rng: () => number): number {
  const moves = legalMoves(board)
  if (moves.length === 0) throw new Error('Oynanacak hücre yok')
  const any = (list: number[]) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
  const wins = moves.filter((m) => winner(play(board, m, mark)) === mark)
  if (wins.length > 0) return any(wins)
  const { best, rest } = rankMoves(board, mark)
  const blunder = rng() < BLUNDER_RATE && rest.length > 0
  return any(blunder ? rest : best)
}

// Skor: galibiyet 3, beraberlik 1, mağlubiyet 0.
export const POINTS: Record<Outcome, number> = { win: 3, draw: 1, loss: 0 }

/** Rakip alanları boş = makine; dolu = ekip arkadaşı (canlı maç). */
export type GameRow = {
  user_id: string | null
  user_name: string | null
  result: Outcome
  at: string
  opponent_id?: string | null
  opponent_name?: string | null
}
export type XoxPlayer = { key: string; name: string; win: number; draw: number; loss: number; games: number; points: number }

/** Kişi anahtarı: Figma kimliği; yoksa ad (kullanım istatistikleriyle aynı kalıp, src/lib/usage.ts summarize). */
export function playerKey(user_id: string | null, user_name: string | null): string {
  return user_id ?? (user_name ? `ad:${normalizePersonName(user_name)}` : 'anonim')
}

/** Kişi başına skor. Sıra: puan, sonra galibiyet, sonra ad. Görünen ad en son kayıttaki ad. */
export function summarizeScores(rows: readonly GameRow[]): XoxPlayer[] {
  const players = new Map<string, XoxPlayer & { last: number }>()
  for (const r of rows) {
    if (!(r.result in POINTS)) continue
    const key = playerKey(r.user_id, r.user_name)
    const at = Date.parse(r.at) || 0
    let p = players.get(key)
    if (!p) {
      p = { key, name: r.user_name ? teamName(r.user_name) : 'Adı bilinmeyen', win: 0, draw: 0, loss: 0, games: 0, points: 0, last: at }
      players.set(key, p)
    } else if (at >= p.last && r.user_name) {
      p.name = teamName(r.user_name)
      p.last = at
    }
    p[r.result]++
    p.games++
    p.points += POINTS[r.result]
  }
  return Array.from(players.values())
    .map(({ last: _last, ...p }) => p)
    .sort((a, b) => b.points - a.points || b.win - a.win || a.name.localeCompare(b.name, 'tr'))
}

/**
 * Sıralama numarası (sıralı listeye): puanı ve galibiyeti aynı olanlar aynı sırayı paylaşır, sonraki sıra atlanır (1, 1, 3).
 * Kişi filtresinden önce hesaplanır; tek kişi seçilince de ekipteki yeri görünür.
 */
export function rankScores<T extends Pick<XoxPlayer, 'points' | 'win'>>(players: readonly T[]): (T & { rank: number })[] {
  return players.map((p, i) => {
    let first = i
    while (first > 0 && players[first - 1].points === p.points && players[first - 1].win === p.win) first--
    return { ...p, rank: first + 1 }
  })
}

/** Satır ekip arkadaşına karşı mı (rakip alanı dolu)? */
export const isTeamGame = (r: Pick<GameRow, 'opponent_id' | 'opponent_name'>): boolean => Boolean(r.opponent_id || r.opponent_name)

export type Record3 = { win: number; draw: number; loss: number }

/** Ekip arası bir ikili: kaç maç, kaçı berabere. Adlar en son kayıttaki ad. */
export type TeamPair = { a: string; b: string; aName: string; bName: string; games: number; draws: number }

/**
 * Ekip maçlarını ikili başına sayar. Canlı maçta iki oyuncu da kendi satırını yazar; aynı maç iki kez sayılmasın diye
 * ikilinin maç sayısı iki taraftan çok yazanınki (biri yazamadıysa öbürü yeter). Çok oynayan ikili önce.
 */
export function teamPairs(rows: readonly GameRow[]): TeamPair[] {
  type Side = { games: number; draws: number }
  const pairs = new Map<string, TeamPair & { sides: Record<string, Side> }>()
  for (const r of rows) {
    if (!isTeamGame(r) || !(r.result in POINTS)) continue
    const me = playerKey(r.user_id, r.user_name)
    const opp = playerKey(r.opponent_id ?? null, r.opponent_name ?? null)
    const [a, b] = me < opp ? [me, opp] : [opp, me]
    const id = `${a}|${b}`
    let p = pairs.get(id)
    if (!p) {
      p = { a, b, aName: 'Adı bilinmeyen', bName: 'Adı bilinmeyen', games: 0, draws: 0, sides: {} }
      pairs.set(id, p)
    }
    const myName = r.user_name ? teamName(r.user_name) : null
    const oppName = r.opponent_name ? teamName(r.opponent_name) : null
    if (me === a) {
      if (myName) p.aName = myName
      if (oppName && p.bName === 'Adı bilinmeyen') p.bName = oppName
    } else {
      if (myName) p.bName = myName
      if (oppName && p.aName === 'Adı bilinmeyen') p.aName = oppName
    }
    const side = (p.sides[me] ??= { games: 0, draws: 0 })
    side.games++
    if (r.result === 'draw') side.draws++
  }
  return Array.from(pairs.values())
    .map(({ sides, ...p }) => {
      const list = Object.values(sides)
      return { ...p, games: Math.max(...list.map((s) => s.games)), draws: Math.max(...list.map((s) => s.draws)) }
    })
    .sort((x, y) => y.games - x.games || x.aName.localeCompare(y.aName, 'tr'))
}


/** `me` anahtarlı oyuncunun ekip arkadaşlarına karşı kaydı, rakip anahtarına göre (rakibin Figma kimliği; yoksa adı). */
export function headToHead(rows: readonly GameRow[], me: string): Record<string, Record3> {
  const out: Record<string, Record3> = {}
  for (const r of rows) {
    if (!isTeamGame(r) || !(r.result in POINTS) || playerKey(r.user_id, r.user_name) !== me) continue
    const key = playerKey(r.opponent_id ?? null, r.opponent_name ?? null)
    const rec = (out[key] ??= { win: 0, draw: 0, loss: 0 })
    rec[r.result]++
  }
  return out
}

export type XoxScores =
  | {
      state: 'ok'
      /** tek kişilik sıralama */
      players: XoxPlayer[]
      /** Ekip arası sıralama (canlı maçlar; her oyuncu kendi satırını yazar) */
      team: XoxPlayer[]
      /** Ekip arası ikililer (maç sayısı çift sayılmadan) */
      pairs: TeamPair[]
      /** Bu kullanıcının ekip arkadaşlarına karşı kaydı, rakip anahtarına göre */
      versus: Record<string, Record3>
      /** Bu kullanıcının anahtarı (satırını vurgulamak için) */
      me: string
    }
  | { state: 'error'; message: string }

// Canlı maç (ekip arkadaşına karşı). Davet eden X, davet edilen O; ilk oyunu davet eden başlatır, sonra sırayla.
// Sıra tahtadan çıkar (durum tutulmaz), iki uç aynı kuralla hesaplar.

/** `game`. oyunu (0'dan) başlatan işaret. */
export const starterMark = (game: number): Mark => (game % 2 === 0 ? 'X' : 'O')

/** Sıradaki işaret. */
export function turnOf(board: Board, game: number): Mark {
  const filled = board.filter((c) => c !== null).length
  return filled % 2 === 0 ? starterMark(game) : other(starterMark(game))
}

export const encodeBoard = (board: Board): string => board.map((c) => c ?? '-').join('')

export function decodeBoard(text: unknown): Board | null {
  if (typeof text !== 'string' || !/^[XO-]{9}$/.test(text)) return null
  return text.split('').map((c): Cell => (c === '-' ? null : (c as Mark)))
}

/**
 * Rakipten gelen tahta, bizdekinden tek geçerli hamleyle mi çıkıyor? Öyleyse hamlenin hücresi, değilse null
 * (sıra rakipte değil, oyun bitmiş, birden çok hücre değişmiş, dolu hücre ezilmiş).
 */
export function remoteMove(board: Board, next: Board, mark: Mark, game: number): number | null {
  if (turnOf(board, game) !== mark || legalMoves(board).length === 0) return null
  let index: number | null = null
  for (let i = 0; i < 9; i++) {
    if (board[i] === next[i]) continue
    if (index !== null || board[i] !== null || next[i] !== mark) return null
    index = i
  }
  return index
}
