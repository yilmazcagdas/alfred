import { describe, expect, it } from 'vitest'

import {
  decodeBoard,
  EMPTY_BOARD,
  encodeBoard,
  headToHead,
  isTeamGame,
  remoteMove,
  starterMark,
  turnOf,
  legalMoves,
  rankScores,
  other,
  outcome,
  pickMove,
  play,
  rankMoves,
  summarizeScores,
  teamPairs,
  winner,
  winningLine,
  type Board,
  type Cell,
  type GameRow,
  type Mark
} from './xox'

/** "XO-/-X-/--X" → tahta */
const board = (s: string): Board => s.replace(/\//g, '').split('').map((c): Cell => (c === 'X' || c === 'O' ? c : null))

describe('kurallar', () => {
  it('kazanan üçlü: satır, sütun, çapraz', () => {
    expect(winningLine(board('XXX/OO-/---'))).toEqual([0, 1, 2])
    expect(winningLine(board('OX-/OX-/O--'))).toEqual([0, 3, 6])
    expect(winningLine(board('X-O/-XO/--X'))).toEqual([0, 4, 8])
    expect(winner(board('XO-/-O-/XO-'))).toBe('O')
    expect(winner(board('XO-/---/---'))).toBe(null)
  })
  it('oyun bitince hamle yok', () => {
    expect(legalMoves(board('XXX/OO-/---'))).toEqual([])
    expect(legalMoves(board('XO-/---/---'))).toEqual([2, 3, 4, 5, 6, 7, 8])
  })
  it('sonuç oynayanın gözünden', () => {
    expect(outcome(board('XXX/OO-/---'), 'X')).toBe('win')
    expect(outcome(board('XXX/OO-/---'), 'O')).toBe('loss')
    expect(outcome(board('XOX/XOO/OXX'), 'X')).toBe('draw')
    expect(outcome(board('XO-/---/---'), 'X')).toBe(null)
  })
})

describe('Makine', () => {
  /** Tasarımcı her hamleyi dener, makine her kusursuz hamleyi; makinenin kaybettiği oyun sayısı. */
  function losses(b: Board, turn: Mark, machine: Mark): number {
    const w = winner(b)
    if (w !== null) return w === machine ? 0 : 1
    const moves = turn === machine ? rankMoves(b, turn).best : legalMoves(b)
    let n = 0
    for (const m of moves) n += losses(play(b, m, turn), other(turn), machine)
    return n
  }

  it('dalmadıkça yenilmez: tasarımcı başlasa da, makine başlasa da', () => {
    expect(losses(EMPTY_BOARD, 'X', 'O')).toBe(0)
    expect(losses(EMPTY_BOARD, 'O', 'O')).toBe(0)
  })

  it('kazanan hamleyi oynar, tehdidi keser', () => {
    const never = () => 0.99
    expect(pickMove(board('XX-/OO-/---'), 'O', never)).toBe(5)
    expect(pickMove(board('X--/-O-/X--'), 'O', never)).toBe(3)
    // Kaybedeceği oyunda da keser
    expect(pickMove(board('XX-/O--/---'), 'O', never)).toBe(2)
  })

  it('dalgınken en iyi olmayan hamleyi seçer', () => {
    const b = board('X--/-O-/X--')
    const picked = pickMove(b, 'O', () => 0)
    expect(rankMoves(b, 'O').rest).toContain(picked)
  })

  it('dalgınken bile anında kazancı kaçırmaz', () => {
    expect(pickMove(board('XX-/OO-/X--'), 'O', () => 0)).toBe(5)
  })
})

describe('summarizeScores', () => {
  const row = (user_id: string | null, user_name: string | null, result: GameRow['result'], at = '2026-11-10T10:00:00Z'): GameRow => ({
    user_id,
    user_name,
    result,
    at
  })

  it('galibiyet 3, beraberlik 1; sıra puana göre', () => {
    const out = summarizeScores([
      row('1', 'Ayşe', 'draw'),
      row('1', 'Ayşe', 'loss'),
      row('2', 'Mehmet', 'win'),
      row('1', 'Ayşe', 'draw')
    ])
    expect(out).toEqual([
      { key: '2', name: 'Mehmet', win: 1, draw: 0, loss: 0, games: 1, points: 3 },
      { key: '1', name: 'Ayşe', win: 0, draw: 2, loss: 1, games: 3, points: 2 }
    ])
  })

  it('puan eşitse galibiyeti çok olan önce, sonra ad', () => {
    const out = summarizeScores([
      row('1', 'Zeynep', 'draw'),
      row('1', 'Zeynep', 'draw'),
      row('1', 'Zeynep', 'draw'),
      row('2', 'Ali', 'win'),
      row('3', 'Can', 'win')
    ])
    expect(out.map((p) => p.name)).toEqual(['Ali', 'Can', 'Zeynep'])
  })

  it('profil adı ekip adına çevrilir; kimlik yoksa adla gruplanır', () => {
    const out = summarizeScores([row(null, 'Husnu', 'draw'), row(null, 'husnu', 'draw')])
    expect(out).toHaveLength(1)
    expect(out[0].name).toBe('Hüsnü Özkan')
    expect(out[0].points).toBe(2)
  })
})

describe('rankScores', () => {
  it('puanı ve galibiyeti aynı olanlar aynı sırayı paylaşır, sonraki sıra atlanır', () => {
    const out = rankScores([
      { points: 6, win: 2 },
      { points: 6, win: 2 },
      { points: 6, win: 0 },
      { points: 1, win: 0 }
    ])
    expect(out.map((p) => p.rank)).toEqual([1, 1, 3, 4])
  })
})

describe('ekip arası', () => {
  const row = (user_id: string, result: GameRow['result'], opponent_id: string | null, opponent_name: string | null = null): GameRow => ({
    user_id,
    user_name: 'x',
    result,
    at: '2026-11-10T10:00:00Z',
    opponent_id,
    opponent_name
  })

  it('rakip alanı dolu satır ekip maçı', () => {
    expect(isTeamGame(row('1', 'win', null))).toBe(false)
    expect(isTeamGame(row('1', 'win', '2'))).toBe(true)
    expect(isTeamGame(row('1', 'win', null, 'Ayşe'))).toBe(true)
  })

  it('ikili kayıt yalnızca benim satırlarımdan, rakibe göre', () => {
    const out = headToHead(
      [row('1', 'win', '2'), row('1', 'loss', '2'), row('1', 'win', '3'), row('2', 'win', '1'), row('1', 'win', null)],
      '1'
    )
    expect(out).toEqual({ '2': { win: 1, draw: 0, loss: 1 }, '3': { win: 1, draw: 0, loss: 0 } })
  })
})

describe('teamPairs', () => {
  const row = (user_id: string, user_name: string, result: GameRow['result'], opponent_id: string, opponent_name: string): GameRow => ({
    user_id,
    user_name,
    result,
    at: '2026-11-10T10:00:00Z',
    opponent_id,
    opponent_name
  })

  it('iki tarafın yazdığı maç bir kez sayılır', () => {
    const out = teamPairs([
      row('1', 'Ayşe', 'win', '2', 'Ali'),
      row('2', 'Ali', 'loss', '1', 'Ayşe'),
      row('1', 'Ayşe', 'draw', '2', 'Ali'),
      row('2', 'Ali', 'draw', '1', 'Ayşe')
    ])
    expect(out).toEqual([{ a: '1', b: '2', aName: 'Ayşe', bName: 'Ali', games: 2, draws: 1 }])
  })

  it('yalnızca bir taraf yazdıysa o yeter; çok oynayan ikili önce', () => {
    const out = teamPairs([
      row('1', 'Ayşe', 'win', '3', 'Veli'),
      row('2', 'Ali', 'win', '1', 'Ayşe'),
      row('2', 'Ali', 'loss', '1', 'Ayşe'),
      row('1', 'Ayşe', 'win', '2', 'Ali')
    ])
    expect(out.map((p) => [p.a, p.b, p.games])).toEqual([
      ['1', '2', 2],
      ['1', '3', 1]
    ])
  })
})

describe('canlı maç', () => {
  it('ilk oyunu X (davet eden) başlatır, sonra sırayla', () => {
    expect(starterMark(0)).toBe('X')
    expect(starterMark(1)).toBe('O')
    expect(turnOf(EMPTY_BOARD, 0)).toBe('X')
    expect(turnOf(EMPTY_BOARD, 1)).toBe('O')
    expect(turnOf(board('X--/---/---'), 0)).toBe('O')
    expect(turnOf(board('O--/---/---'), 1)).toBe('X')
  })

  it('tahta metne ve geri', () => {
    const b = board('XO-/-X-/--O')
    expect(encodeBoard(b)).toBe('XO--X---O')
    expect(decodeBoard('XO--X---O')).toEqual(b)
    expect(decodeBoard('XO')).toBe(null)
    expect(decodeBoard(42)).toBe(null)
  })

  it('rakibin tek geçerli hamlesi kabul edilir', () => {
    expect(remoteMove(board('X--/---/---'), board('X--/-O-/---'), 'O', 0)).toBe(4)
  })

  it('sıra rakipte değilse, iki hücre değişmişse ya da dolu hücre ezilmişse reddedilir', () => {
    expect(remoteMove(EMPTY_BOARD, board('O--/---/---'), 'O', 0)).toBe(null)
    expect(remoteMove(board('X--/---/---'), board('XO-/-O-/---'), 'O', 0)).toBe(null)
    expect(remoteMove(board('X--/---/---'), board('O--/---/---'), 'O', 0)).toBe(null)
    expect(remoteMove(board('X--/---/---'), board('X--/---/---'), 'O', 0)).toBe(null)
  })

  it('biten oyunda hamle kabul edilmez', () => {
    expect(remoteMove(board('XXX/OO-/---'), board('XXX/OOO/---'), 'O', 0)).toBe(null)
  })
})
