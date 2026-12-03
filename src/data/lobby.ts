// XoX lobisi (UI tarafı): Alfred'i o an açık olan herkes `alfred-lobby` kanalına presence ile katılır. Davet, cevap,
// hamle ve rövanş aynı kanalda hedefli broadcast'tir (alıcı `to` kendisi değilse yok sayar). Ekip küçük; tek kanal yeter.
// Alfred kapalıysa kanalda değildir: davet ulaşmaz, listede görünmez.

import { lobbyPlayers, type LobbyPlayer, type PresenceMap } from '../lib/presence'
import type { Opponent } from './game'
import { openChannel, type Channel } from './realtime'

export type XoxMessage =
  | { type: 'invite'; match: string }
  | { type: 'cancel'; match: string }
  | { type: 'answer'; match: string; accept: boolean; busy?: boolean }
  | { type: 'move'; match: string; game: number; board: string }
  | { type: 'rematch'; match: string; game: number }
  | { type: 'leave'; match: string }

/** Kabul edilmiş maç. host: daveti açan (X, ilk oyunu başlatır). */
export type XoxMatch = { id: string; host: boolean; opponent: Opponent }

export type Envelope = XoxMessage & { from: string; fromName: string; to: string }

type State = { me: Opponent | null; online: boolean; players: LobbyPlayer[] }

let channel: Channel | null = null
let state: State = { me: null, online: false, players: [] }
let presence: PresenceMap = {}
let myMatch: string | null = null
const stateListeners = new Set<(s: State) => void>()
const messageListeners = new Set<(m: Envelope) => void>()

const publish = () => stateListeners.forEach((l) => l(state))
const track = () => channel?.track({ name: state.me?.name ?? null, match: myMatch })

/** Lobiye katılır (Alfred açılışında bir kez; kimlik main'den XOX_ME ile gelir). */
export function startLobby(me: Opponent): void {
  if (channel !== null) return
  state = { ...state, me }
  channel = openChannel('alfred-lobby', me.id, {
    onStatus: (online) => {
      state = { ...state, online }
      publish()
    },
    onPresence: (map) => {
      presence = map
      state = { ...state, players: lobbyPlayers(presence, me.id) }
      publish()
    },
    onBroadcast: (event, payload) => {
      if (event !== 'xox' || payload === null || typeof payload !== 'object') return
      const m = payload as Envelope
      // Kendime gelen, ya da benim başka Alfred penceremden giden (aynı daveti orada kapatmak için).
      if (m.to !== me.id && m.from !== me.id) return
      messageListeners.forEach((l) => l(m))
    }
  })
  track()
}

export function lobbyState(): State {
  return state
}

export function onLobby(listener: (s: State) => void): () => void {
  stateListeners.add(listener)
  return () => stateListeners.delete(listener)
}

export function onXoxMessage(listener: (m: Envelope) => void): () => void {
  messageListeners.add(listener)
  return () => messageListeners.delete(listener)
}

export function sendXox(to: string, message: XoxMessage): void {
  if (state.me === null) return
  channel?.send('xox', { ...message, from: state.me.id, fromName: state.me.name, to })
}

/** Lobide "Oyunda" görünmek için süren maç (yoksa null). */
export function setLobbyMatch(match: string | null): void {
  if (myMatch === match) return
  myMatch = match
  track()
}

export const newMatchId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
