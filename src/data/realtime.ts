// Supabase Realtime için küçük kanal istemcisi (UI iframe'inde; main'de WebSocket yok). Yalnızca Broadcast + Presence;
// veritabanına dokunmaz. Protokol Phoenix (vsn 1.0.0, JSON). @supabase/realtime-js yerine: paket büyük, ihtiyaç dar.
// Bağlantı koparsa artan aralıkla yeniden bağlanır; her katılışta sunucu presence durumunu baştan yollar.

import { socketUrl } from './supabase'
import { presenceDiff, presenceState, type PresenceMap } from '../lib/presence'

/** Yayınlanabilir (publishable) anahtar; diğer Supabase modülleriyle aynı. */
const HEARTBEAT_MS = 25_000
const RETRY_MS = [1000, 2000, 5000, 10_000]

export type ChannelHandlers = {
  onBroadcast: (event: string, payload: unknown) => void
  onPresence: (map: PresenceMap) => void
  /** Kanala katılındı (true) ya da bağlantı koptu (false). */
  onStatus: (online: boolean) => void
}

export type Channel = {
  send: (event: string, payload: unknown) => void
  /** Bu oturumun presence bilgisini yazar (değişince yeniden çağrılır; yeniden bağlanınca kendiliğinden tekrarlanır). */
  track: (meta: Record<string, unknown>) => void
  close: () => void
}

export function openChannel(name: string, presenceKey: string, handlers: ChannelHandlers): Channel {
  const topic = `realtime:${name}`
  let ws: WebSocket | null = null
  let ref = 0
  let joinRef = '0'
  let joined = false
  let closed = false
  let tries = 0
  let heartbeat: number | undefined
  let retry: number | undefined
  let meta: Record<string, unknown> | null = null
  let presence: PresenceMap = {}

  const raw = (t: string, event: string, payload: unknown, join: string | null = joinRef) => {
    if (ws?.readyState !== WebSocket.OPEN) return
    ref += 1
    ws.send(JSON.stringify({ topic: t, event, payload, ref: String(ref), join_ref: join }))
  }
  const sendTrack = () => {
    if (joined && meta !== null) raw(topic, 'presence', { type: 'presence', event: 'track', payload: meta })
  }
  const setOffline = () => {
    window.clearInterval(heartbeat)
    if (joined) {
      joined = false
      presence = {}
      handlers.onPresence(presence)
      handlers.onStatus(false)
    }
  }

  const connect = () => {
    if (closed) return
    const socket = new WebSocket(socketUrl())
    ws = socket
    socket.onopen = () => {
      ref += 1
      joinRef = String(ref)
      socket.send(
        JSON.stringify({
          topic,
          event: 'phx_join',
          payload: { config: { broadcast: { self: false, ack: false }, presence: { key: presenceKey }, postgres_changes: [], private: false } },
          ref: joinRef,
          join_ref: joinRef
        })
      )
      heartbeat = window.setInterval(() => raw('phoenix', 'heartbeat', {}, null), HEARTBEAT_MS)
    }
    socket.onmessage = (e) => {
      let msg: { topic?: string; event?: string; payload?: any; ref?: string }
      try {
        msg = JSON.parse(String(e.data))
      } catch {
        return
      }
      if (msg.topic !== topic) return
      if (msg.event === 'phx_reply' && msg.ref === joinRef) {
        if (msg.payload?.status !== 'ok') return socket.close()
        joined = true
        tries = 0
        handlers.onStatus(true)
        sendTrack()
      } else if (msg.event === 'presence_state') {
        presence = presenceState(msg.payload)
        handlers.onPresence(presence)
      } else if (msg.event === 'presence_diff') {
        presence = presenceDiff(presence, msg.payload)
        handlers.onPresence(presence)
      } else if (msg.event === 'broadcast' && typeof msg.payload?.event === 'string') {
        handlers.onBroadcast(msg.payload.event, msg.payload.payload)
      } else if (msg.event === 'phx_error' || msg.event === 'phx_close') {
        socket.close()
      }
    }
    socket.onclose = () => {
      if (ws !== socket) return
      ws = null
      setOffline()
      if (closed) return
      retry = window.setTimeout(connect, RETRY_MS[Math.min(tries, RETRY_MS.length - 1)])
      tries += 1
    }
    // onerror'dan sonra onclose da gelir; yeniden bağlanma orada.
    socket.onerror = () => undefined
  }

  connect()
  return {
    send: (event, payload) => {
      if (joined) raw(topic, 'broadcast', { type: 'broadcast', event, payload })
    },
    track: (next) => {
      meta = next
      sendTrack()
    },
    close: () => {
      closed = true
      window.clearTimeout(retry)
      setOffline()
      ws?.close()
      ws = null
    }
  }
}
