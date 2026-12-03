import { supabaseOn } from '../data/supabase'
import { emit } from '@create-figma-plugin/utilities'
import { Fragment, h, type ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { lobbyState, newMatchId, onLobby, onXoxMessage, sendXox, type XoxMatch } from '../data/lobby'
import type { LobbyPlayer } from '../lib/presence'
import {
  decodeBoard,
  EMPTY_BOARD,
  encodeBoard,
  other,
  outcome,
  pickMove,
  play,
  POINTS,
  remoteMove,
  turnOf,
  winningLine,
  type Board,
  type Mark,
  type Outcome,
  type Record3,
  type XoxPlayer,
  type XoxScores
} from '../lib/xox'
import { designers, mentor, mentorAvatar, mentorFirstName } from '../team/roster'
import { findDesigner, teamName } from '../team/team'
import type { XoxMatchOpenHandler, XoxResultHandler } from '../types'
import { Avatar, Button, DetailHeader, Footer, MentorBubble, Notice, Person, Segment } from './components'

// XoX: araç değil, oyun. İki kip: tek kişilik (makine) ve Oyuncu bul (Alfred'i o an açık
// ekip arkadaşına karşı, canlı). Biten oyun main'e bildirilir; skor ui.tsx'ten gelir (her oyun sonunda yenilenir).
// Oyun ekranında yalnızca oyuncunun kendi skoru (başlıkta); ekip sıralaması Kullanım ekranında.
// Seçimi izlemez: kanvasta seçim değişse de oyun yerinde kalır.

const ME: Mark = 'X'
const RIVAL: Mark = 'O'
/** Rakibin "düşünme" süresi; reduced-motion'da beklemez. */
const THINK_MS = 600
/** Davet bu kadar cevapsız kalırsa düşer (iki uçta da). */
export const INVITE_MS = 60_000
/** Rakibin bağlantısı koparsa bu kadar beklenir; dönmezse galibiyet kalanın. */
const AWAY_MS = 30_000

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
/** Rastgele laf; bir önceki laf varsa onu atlar, aynısı üst üste gelmez. */
const pick = (lines: readonly string[], previous?: string) => {
  const pool = lines.length > 1 ? lines.filter((l) => l !== previous) : lines
  return pool[Math.floor(Math.random() * pool.length)]
}
export const firstName = (name: string) => {
  const shown = teamName(name).trim()
  return shown.split(/\s+/)[0] || shown
}

type Mode = 'mentor' | 'team'

export function XoxScreen(props: {
  scores: XoxScores | null
  onBack: () => void
  /** Süren canlı maç (davet kabul edilince ui.tsx'te tutulur; lobide "Oyunda" görünmek ve gelen daveti geri çevirmek için). */
  match: XoxMatch | null
  onMatch: (match: XoxMatch | null) => void
}) {
  const [mode, setMode] = useState<Mode>(props.match !== null ? 'team' : 'mentor')
  useEffect(() => {
    if (props.match !== null) setMode('team')
  }, [props.match?.id])

  // Oyuncu bulmak canlı bağlantı ister: Supabase bağlı değilse yalnızca tek kişilik oyun.
  const tabs =
    props.match === null && supabaseOn() ? (
      <Segment
        options={[
          { value: 'mentor', label: 'Tek kişilik' },
          { value: 'team', label: 'Oyuncu bul' }
        ]}
        value={mode}
        onChange={setMode}
      />
    ) : null

  let body
  if (mode === 'mentor') body = <MentorGame top={tabs} />
  else if (props.match !== null)
    body = <Versus key={props.match.id} match={props.match} onEnd={() => props.onMatch(null)} />
  else body = <Players top={tabs} scores={props.scores} onMatch={props.onMatch} />

  return (
    <div class="screen">
      <DetailHeader title="XoX" onBack={props.onBack} end={<MyScore scores={props.scores} team={mode === 'team'} />} />
      {body}
    </div>
  )
}

function MentorGame(props: { top: ComponentChildren }) {
  const [round, setRound] = useState(0)
  const [board, setBoard] = useState<Board>(EMPTY_BOARD)
  const [turn, setTurn] = useState<Mark>(ME)
  const [line, setLine] = useState(() => pick(lines().open))

  const result = outcome(board, ME)

  // Rakibin hamlesi
  useEffect(() => {
    if (turn !== RIVAL || result !== null) return
    const timer = window.setTimeout(
      () => {
        setBoard(play(board, pickMove(board, RIVAL, Math.random), RIVAL))
        setTurn(ME)
      },
      reduceMotion() ? 0 : THINK_MS
    )
    return () => window.clearTimeout(timer)
  }, [turn, board, result])

  // Oyun bitti: sonucu kaydet, rehber konuşsun. result yeni oyunda null'a döner, her oyun bir kez bildirilir.
  useEffect(() => {
    if (result === null) return
    emit<XoxResultHandler>('XOX_RESULT', result, board.filter((c) => c !== null).length, null)
    setLine((prev) => pick(lines()[result], prev))
  }, [result])

  const move = (index: number) => {
    if (result !== null || turn !== ME || board[index] !== null) return
    setBoard(play(board, index, ME))
    setTurn(RIVAL)
  }

  const again = () => {
    const next = round + 1
    setRound(next)
    setBoard(EMPTY_BOARD)
    setTurn(next % 2 === 0 ? ME : RIVAL)
    setLine((prev) => pick(lines().open, prev))
  }

  const status = result !== null ? statusText(result) : turn === ME ? 'Sıra sende' : `${mentorFirstName()} düşünüyor…`

  return (
    <Fragment>
      <div class="content">
        {props.top}
        <MentorBubble key={line} message={line} />
        <XoxBoard
          id={round}
          board={board}
          mine={ME}
          canPlay={result === null && turn === ME}
          onMove={move}
          result={result}
          theirAvatar={mentorAvatar()}
          theirName={mentorFirstName()}
          status={status}
        />
      </div>
      <Footer open={result !== null}>
        <Button onClick={again}>Yeniden oyna</Button>
      </Footer>
    </Fragment>
  )
}

/** Tahta + durum satırı. Benim taşım X çizgisi; rakibin taşı avatarı (yoksa O). */
function XoxBoard(props: {
  id: number
  board: Board
  mine: Mark
  canPlay: boolean
  onMove: (index: number) => void
  result: Outcome | null
  theirAvatar: string | null
  theirName: string
  status: string | null
}) {
  const { board, mine } = props
  const won = winningLine(board)
  const lineClass = props.result === 'win' ? ' xox-cell--win' : ' xox-cell--lost'
  return (
    <div class="xox">
      <div class="xox-board" role="group" aria-label="XoX tahtası">
        {board.map((cell, i) => (
          <button
            key={`${props.id}-${i}`}
            class={`xox-cell${won?.includes(i) ? lineClass : ''}`}
            disabled={cell !== null || !props.canPlay}
            onClick={() => props.onMove(i)}
            aria-label={`${Math.floor(i / 3) + 1}. satır ${(i % 3) + 1}. sütun: ${cell === null ? 'boş' : cell === mine ? 'sen' : props.theirName}`}
          >
            {cell === mine && (
              <svg class="xox-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true">
                <path d="M5 5l14 14M19 5L5 19" />
              </svg>
            )}
            {cell !== null &&
              cell !== mine &&
              (props.theirAvatar !== null ? (
                <img class="xox-mark xox-mark--avatar" src={props.theirAvatar} alt="" />
              ) : (
                <svg class="xox-mark xox-mark--o" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
                  <circle cx="12" cy="12" r="8" />
                </svg>
              ))}
          </button>
        ))}
      </div>
      {props.status !== null && (
        <span class="t-body-strong xox-status" role="status" aria-live="polite">
          {props.status}
        </span>
      )}
    </div>
  )
}

function useLobby() {
  const [state, setState] = useState(lobbyState())
  useEffect(() => {
    setState(lobbyState())
    return onLobby(setState)
  }, [])
  return state
}

/** Oyuncu bul: Alfred'i o an açık ekip arkadaşları; birine savaş açılır, cevap beklenir. */
function Players(props: { top: ComponentChildren; scores: XoxScores | null; onMatch: (match: XoxMatch) => void }) {
  const lobby = useLobby()
  const me = lobby.me
  const [waiting, setWaitingState] = useState<{ match: string; to: LobbyPlayer } | null>(null)
  const waitingRef = useRef(waiting)
  const setWaiting = (w: typeof waiting) => {
    waitingRef.current = w
    setWaitingState(w)
  }
  const [note, setNote] = useState<string | null>(null)

  useEffect(
    () =>
      onXoxMessage((m) => {
        if (m.type !== 'answer' || m.to !== lobbyState().me?.id) return
        const w = waitingRef.current
        if (w === null || w.match !== m.match || w.to.id !== m.from) {
          // Vazgeçtikten ya da süre dolduktan sonra gelen kabul: karşı taraf boşuna beklemesin.
          if (m.accept) sendXox(m.from, { type: 'leave', match: m.match })
          return
        }
        setWaiting(null)
        if (m.accept) props.onMatch({ id: w.match, host: true, opponent: { id: w.to.id, name: w.to.name } })
        else setNote(m.busy ? `${firstName(w.to.name)} şu an başka bir oyunda.` : `${firstName(w.to.name)} şimdi oynayamıyor.`)
      }),
    []
  )

  // Davet cevapsız kalırsa düşer.
  useEffect(() => {
    if (waiting === null) return
    const timer = window.setTimeout(() => {
      sendXox(waiting.to.id, { type: 'cancel', match: waiting.match })
      setWaiting(null)
      setNote(`${firstName(waiting.to.name)} cevap vermedi.`)
    }, INVITE_MS)
    return () => window.clearTimeout(timer)
  }, [waiting])

  // Davet edilen Alfred'i kapattı.
  useEffect(() => {
    if (waiting === null || !lobby.online || lobby.players.some((p) => p.id === waiting.to.id)) return
    setWaiting(null)
    setNote(`${firstName(waiting.to.name)} Alfred’i kapattı.`)
  }, [lobby.players, lobby.online, waiting])

  // Ekrandan çıkınca bekleyen davet geri çekilir.
  useEffect(
    () => () => {
      const w = waitingRef.current
      if (w !== null) sendXox(w.to.id, { type: 'cancel', match: w.match })
    },
    []
  )

  const invite = (p: LobbyPlayer) => {
    const match = newMatchId()
    setNote(null)
    setWaiting({ match, to: p })
    sendXox(p.id, { type: 'invite', match })
  }
  const cancel = () => {
    if (waiting !== null) sendXox(waiting.to.id, { type: 'cancel', match: waiting.match })
    setWaiting(null)
  }

  const versus = props.scores?.state === 'ok' ? props.scores.versus : {}
  const record = (p: LobbyPlayer) => {
    if (p.match !== null) return 'Oyunda'
    const r = versus[p.id]
    return r === undefined ? 'Henüz kapışmadınız' : `Aranızda ${r.win} G · ${r.draw} B · ${r.loss} M`
  }

  let body
  if (me === null) body = <Notice tone="error">Figma hesabın okunamadı; oyuncu bulunamıyor.</Notice>
  else if (waiting !== null)
    body = (
      <div class="card xox-wait">
        <Avatar name={teamName(waiting.to.name)} size="md" />
        <span class="t-body">{firstName(waiting.to.name)} cevap verene kadar bekliyoruz…</span>
      </div>
    )
  else if (!lobby.online) body = <span class="t-body subtle">Bağlanıyor…</span>
  else if (lobby.players.length === 0)
    body = <span class="t-body subtle">Şu an Alfred’i açık kimse yok. Biri açınca burada belirir.</span>
  else
    body = (
      <div class="card usage-list">
        {lobby.players.map((p) => (
          <div key={p.id} class="usage-row xox-player">
            <span class="xox-rank-row__who">
              <Person name={teamName(p.name)} size="md" />
              <span class="t-caption subtle xox-record">{record(p)}</span>
            </span>
            <button class="button button--secondary xox-challenge" disabled={p.match !== null} onClick={() => invite(p)}>
              Savaş aç
            </button>
          </div>
        ))}
      </div>
    )

  return (
    <Fragment>
      <div class="content">
        {props.top}
        {note !== null && <Notice>{note}</Notice>}
        {body}
      </div>
      <Footer open={waiting !== null}>
        <Button kind="secondary" onClick={cancel}>
          Vazgeç
        </Button>
      </Footer>
    </Fragment>
  )
}

/**
 * Canlı maç. Davet eden X, davet edilen O; ilk oyunu davet eden başlatır, sonra sırayla (sıra tahtadan çıkar, iki uç aynı
 * hesaplar). Her hamle tahtanın tamamını yollar; alan tek geçerli hamle mi diye bakar. Her oyuncu kendi sonucunu yazar.
 * Oyun ortasında çıkan (geri, Alfred'i kapatma, 30 sn dönmeyen bağlantı) kaybeder; oyunlar arasında çıkmak serbest.
 */
function Versus(props: { match: XoxMatch; onEnd: () => void }) {
  const { match } = props
  const opp = match.opponent
  const first = firstName(opp.name)
  const mine: Mark = match.host ? 'X' : 'O'
  const theirs = other(mine)
  const lobby = useLobby()
  const myId = lobby.me?.id ?? ''

  const [game, setGame] = useState(0)
  const [board, setBoardState] = useState<Board>(EMPTY_BOARD)
  const [series, setSeries] = useState<Record3>({ win: 0, draw: 0, loss: 0 })
  // Rövanşa hazır olunan oyun numarası (iki taraf da game + 1'e hazırsa yeni oyun başlar).
  const [ready, setReady] = useState({ me: 0, them: 0 })
  const [ended, setEndedState] = useState<string | null>(null)
  const [seen, setSeen] = useState(false)

  const result = outcome(board, mine)
  const turn = turnOf(board, game)
  const moves = board.filter((c) => c !== null).length

  const boardRef = useRef(board)
  const gameRef = useRef(game)
  const endedRef = useRef(ended)
  const playingRef = useRef(true)
  const droppedRef = useRef(false)
  gameRef.current = game
  playingRef.current = ended === null && result === null
  const setBoard = (b: Board) => {
    boardRef.current = b
    setBoardState(b)
  }
  const setEnded = (note: string) => {
    endedRef.current = note
    setEndedState(note)
  }

  /** Seri bitti. Oyun ortasındaysa: bağlantısı kopan bensem mağlubiyet, değilsem galibiyet. */
  const finish = (left: 'leave' | 'away') => {
    if (endedRef.current !== null) return
    const n = boardRef.current.filter((c) => c !== null).length
    if (!playingRef.current) return setEnded(`${first} oyunu bitirdi.`)
    if (droppedRef.current) {
      emit<XoxResultHandler>('XOX_RESULT', 'loss', n, opp)
      setSeries((s) => ({ ...s, loss: s.loss + 1 }))
      return setEnded('Bağlantın koptu; bu oyun yenilgi sayıldı.')
    }
    emit<XoxResultHandler>('XOX_RESULT', 'win', n, opp)
    setSeries((s) => ({ ...s, win: s.win + 1 }))
    setEnded(left === 'leave' ? `${first} oyundan çıktı. Galibiyet senin.` : `${first} geri dönmedi. Galibiyet senin.`)
  }

  // Oyun başladı: sonucu yazılmadan Alfred kapanırsa açılışta mağlubiyet yazılır.
  useEffect(() => {
    emit<XoxMatchOpenHandler>('XOX_MATCH_OPEN', opp)
    droppedRef.current = false
  }, [game])

  // Oyun bitti: sonucu kaydet.
  useEffect(() => {
    if (result === null || endedRef.current !== null) return
    emit<XoxResultHandler>('XOX_RESULT', result, moves, opp)
    setSeries((s) => ({ ...s, [result]: s[result] + 1 }))
  }, [result])

  // Rakipten gelenler
  useEffect(
    () =>
      onXoxMessage((m) => {
        if (m.from !== opp.id || m.to !== lobbyState().me?.id || m.match !== match.id) return
        if (m.type === 'move') {
          if (m.game !== gameRef.current) return
          const next = decodeBoard(m.board)
          if (next !== null && remoteMove(boardRef.current, next, theirs, m.game) !== null) setBoard(next)
        } else if (m.type === 'rematch') setReady((r) => ({ ...r, them: Math.max(r.them, m.game) }))
        else if (m.type === 'leave') finish('leave')
      }),
    []
  )

  // İkisi de hazırsa yeni oyun.
  useEffect(() => {
    if (ended !== null || result === null || ready.me !== game + 1 || ready.them < game + 1) return
    setGame(game + 1)
    setBoard(EMPTY_BOARD)
  }, [ready, result, ended])

  // Rakibin bağlantısı: lobide bu maçla görünüyor mu? Benim bağlantım kopukken karar verilmez.
  const present = lobby.players.find((p) => p.id === opp.id)
  const presence = present === undefined ? 'absent' : present.match === match.id ? 'here' : 'elsewhere'
  useEffect(() => {
    if (!lobby.online) {
      if (playingRef.current) droppedRef.current = true
      return
    }
    if (ended !== null) return
    if (presence === 'here') {
      if (!seen) setSeen(true)
      droppedRef.current = false
      // Kopukken kaybolmuş olabilecek son hamlemi ve rövanş isteğimi yeniden yolla (alan tekrarı yok sayar).
      const b = boardRef.current
      if (b.some((c) => c !== null) && turnOf(b, gameRef.current) === theirs)
        sendXox(opp.id, { type: 'move', match: match.id, game: gameRef.current, board: encodeBoard(b) })
      if (ready.me > gameRef.current) sendXox(opp.id, { type: 'rematch', match: match.id, game: ready.me })
      return
    }
    // Lobide başka bir hâlde: Alfred'i kapatıp açmış ya da maçtan çıkmış.
    if (presence === 'elsewhere' && seen) return finish('leave')
    const timer = window.setTimeout(() => finish('away'), AWAY_MS)
    return () => window.clearTimeout(timer)
  }, [presence, lobby.online, ended, seen])

  // Ekrandan çıkış: oyun ortasındaysa mağlubiyet; her durumda rakibe haber verilir.
  useEffect(
    () => () => {
      if (endedRef.current === null) {
        sendXox(opp.id, { type: 'leave', match: match.id })
        if (playingRef.current) emit<XoxResultHandler>('XOX_RESULT', 'loss', boardRef.current.filter((c) => c !== null).length, opp)
      }
      props.onEnd()
    },
    []
  )

  const move = (index: number) => {
    if (result !== null || ended !== null || turn !== mine || board[index] !== null) return
    const next = play(board, index, mine)
    setBoard(next)
    sendXox(opp.id, { type: 'move', match: match.id, game, board: encodeBoard(next) })
  }
  const rematch = () => {
    const n = game + 1
    setReady((r) => ({ ...r, me: n }))
    sendXox(opp.id, { type: 'rematch', match: match.id, game: n })
  }
  const quit = () => {
    if (endedRef.current === null) sendXox(opp.id, { type: 'leave', match: match.id })
    endedRef.current = 'quit'
    props.onEnd()
  }

  const away = seen && presence !== 'here' && ended === null
  let status: string | null
  if (ended !== null) status = null
  else if (!lobby.online) status = 'Bağlantı koptu, yeniden bağlanıyor…'
  else if (away) status = `${first} koptu, bekleniyor…`
  else if (result === 'win') status = `Kazandın · ${POINTS.win} puan`
  else if (result === 'draw') status = `Berabere · ${POINTS.draw} puan`
  else if (result === 'loss') status = `${first} kazandı`
  else status = turn === mine ? 'Sıra sende' : `${first} oynuyor…`

  const waitingThem = ready.me === game + 1
  const theyWant = ready.them === game + 1

  return (
    <Fragment>
      <div class="content">
        {ended !== null && <Notice>{ended}</Notice>}
        <div class="xox-versus">
          <span class="xox-versus__side">
            <Avatar name={teamName(lobby.me?.name ?? 'Sen')} size="md" />
            <span class="t-body-strong">Sen</span>
          </span>
          <span class="xox-versus__score">
            <span class="t-heading xox-record">
              {series.win} – {series.loss}
            </span>
            {series.draw > 0 && <span class="t-caption subtle">{series.draw} berabere</span>}
          </span>
          <span class="xox-versus__side xox-versus__side--end">
            <span class="t-body-strong">{first}</span>
            <Avatar name={teamName(opp.name)} size="md" />
          </span>
        </div>
        <XoxBoard
          id={game}
          board={board}
          mine={mine}
          canPlay={myId !== '' && ended === null && result === null && turn === mine && lobby.online}
          onMove={move}
          result={result}
          theirAvatar={findDesigner(designers(), opp.name)?.avatar ?? null}
          theirName={first}
          status={status}
        />
      </div>
      <Footer open={ended !== null || result !== null}>
        {ended !== null ? (
          <Button onClick={props.onEnd}>Başka oyuncu bul</Button>
        ) : (
          <Fragment>
            <Button kind="secondary" onClick={quit}>
              Bitir
            </Button>
            <Button onClick={rematch} disabled={waitingThem}>
              {waitingThem ? `${first} bekleniyor…` : theyWant ? `Rövanş · ${first} hazır` : 'Rövanş'}
            </Button>
          </Fragment>
        )}
      </Footer>
    </Fragment>
  )
}

/** Başlığın sağında oyuncunun kendi skoru (tek kişilik ya da ekip arası); hiç oynamadıysa ya da okunamadıysa görünmez. */
function MyScore(props: { scores: XoxScores | null; team: boolean }) {
  const { scores } = props
  if (scores === null || scores.state !== 'ok') return null
  const p = (props.team ? scores.team : scores.players).find((x) => x.key === scores.me)
  if (p === undefined) return null
  return (
    <span class="xox-score">
      <span class="t-caption subtle xox-record" title={`${p.win} galibiyet · ${p.draw} beraberlik · ${p.loss} mağlubiyet`}>
        {p.win} G · {p.draw} B · {p.loss} M
      </span>
      <span class="pill">{p.points} puan</span>
    </span>
  )
}

/** Sıralama satırı: sıra · kişi (altında oyun sayısı ve G · B · M) · puan. Kullanım ekranındaki XoX bölümü kullanır. */
export function ScoreRow(props: { player: XoxPlayer; rank: number }) {
  const p = props.player
  return (
    <div class="usage-row xox-rank-row">
      <span class={`xox-rank t-body-strong${props.rank <= 3 ? ' xox-rank--medal' : ' subtle'}`} aria-label={`${props.rank}. sıra`}>
        {MEDALS[props.rank - 1] ?? props.rank}
      </span>
      <span class="xox-rank-row__who">
        <Person name={p.name} size="md" />
        <span class="t-caption subtle xox-record" title={`${p.win} galibiyet · ${p.draw} beraberlik · ${p.loss} mağlubiyet`}>
          {p.games} oyun · {p.win} G · {p.draw} B · {p.loss} M
        </span>
      </span>
      <span class={`pill${props.rank === 1 ? '' : ' pill--muted'}`}>{p.points} puan</span>
    </div>
  )
}

const MEDALS = ['🥇', '🥈', '🥉']

const statusText = (result: Outcome): string =>
  result === 'win' ? `Kazandın · ${POINTS.win} puan` : result === 'draw' ? `Berabere · ${POINTS.draw} puan` : `${mentorFirstName()} kazandı`

// Rehberin lafları şirket ayarından (team.json `mentor.game`). Her durumda biri rastgele, aynısı üst üste gelmez; yoksa laf atmaz.
const NO_LINES = { open: [], win: [], loss: [], draw: [] }
const lines = (): Record<'open' | Outcome, readonly string[]> => mentor()?.game ?? NO_LINES
