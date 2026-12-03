import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type { FeedbackListResult } from '../data/feedback'
import {
  canSend,
  cleanMessage,
  figmaLink,
  KIND_LABEL,
  replierFirstName,
  repliesOf,
  timeAgo,
  type FeedbackFilter,
  type FeedbackStatus
} from '../lib/feedback'
import { featureTitle } from '../lib/usage'
import { teamName } from '../team/team'
import type {
  FeedbackListHandler,
  FeedbackStatusSetHandler,
  GetFeedbackHandler,
  OpenUrlHandler,
  ReplySentHandler,
  SendReplyHandler,
  SetFeedbackStatusHandler
} from '../types'
import { Avatar, Button, Collapse, DetailHeader, Notice, Segment } from './components'
import { Icon } from './icons'

// Geri bildirim gelen kutusu (yalnızca admin). Tek liste, en yeni üstte; satır yerinde açılır.
// Çözüldü/Yeniden aç herkes için ortak (Supabase).

const openUrl = (url: string) => emit<OpenUrlHandler>('OPEN_URL', url)

export function FeedbackInboxScreen(props: { onBack: () => void }) {
  const [filter, setFilter] = useState<FeedbackFilter>('acik')
  const [result, setResult] = useState<FeedbackListResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<number | null>(null)
  // Durumu değişen satır: önce yeşil onay, sonra listeden kayarak çıkar.
  const [settled, setSettled] = useState<Record<number, 'done' | 'gone'>>({})
  const [failed, setFailed] = useState(false)
  // Cevap yazma: aynı anda tek satırda kutu açık. Gönderince kutu kapanır, satırda kısa yeşil onay.
  const [composing, setComposing] = useState<number | null>(null)
  const [replyText, setReplyText] = useState('')
  const [replySending, setReplySending] = useState(false)
  const [replyFailed, setReplyFailed] = useState(false)
  const [replied, setReplied] = useState<number | null>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const filterRef = useRef(filter)
  filterRef.current = filter

  const load = () => {
    setLoading(true)
    emit<GetFeedbackHandler>('GET_FEEDBACK')
  }

  useEffect(() => {
    const offList = on<FeedbackListHandler>('FEEDBACK_LIST', (res) => {
      setResult(res)
      setSettled({})
      setLoading(false)
    })
    const offStatus = on<FeedbackStatusSetHandler>('FEEDBACK_STATUS_SET', (id, status, ok) => {
      if (!ok) {
        setFailed(true)
        return
      }
      setFailed(false)
      setResult((prev) =>
        prev?.state === 'ok' ? { ...prev, rows: prev.rows.map((r) => (r.id === id ? { ...r, status } : r)) } : prev
      )
      setSettled((s) => ({ ...s, [id]: 'done' }))
      // Tümü'nde satır yerinde kalır, yalnızca onay söner; diğer filtrelerde kayarak çıkar.
      const keep = filterRef.current === 'all'
      window.setTimeout(
        () =>
          setSettled((s) => {
            const next = { ...s }
            if (keep) delete next[id]
            else next[id] = 'gone'
            return next
          }),
        700
      )
    })
    const offReply = on<ReplySentHandler>('REPLY_SENT', (feedbackId, reply) => {
      setReplySending(false)
      if (reply === null) {
        setReplyFailed(true)
        return
      }
      setReplyFailed(false)
      setResult((prev) =>
        prev?.state === 'ok'
          ? { ...prev, rows: prev.rows.map((r) => (r.id === feedbackId ? { ...r, feedback_replies: [...(r.feedback_replies ?? []), reply] } : r)) }
          : prev
      )
      setComposing(null)
      setReplyText('')
      setReplied(feedbackId)
      window.setTimeout(() => setReplied((cur) => (cur === feedbackId ? null : cur)), 1200)
    })
    load()
    return () => {
      offList()
      offStatus()
      offReply()
    }
  }, [])

  // Yazma kutusu içeriğe göre uzar (kompakt giriş alanı); açılınca odaklanır.
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 72), 200)}px`
  }, [replyText, composing])
  useEffect(() => {
    if (composing !== null) window.setTimeout(() => areaRef.current?.focus(), 60)
  }, [composing])

  const startReply = (id: number) => {
    setReplyFailed(false)
    if (composing !== id) setReplyText('')
    setComposing(id)
  }
  const closeReply = () => {
    setComposing(null)
    setReplyFailed(false)
  }
  const sendReply = (id: number) => {
    if (!canSend(replyText) || replySending) return
    setReplySending(true)
    setReplyFailed(false)
    emit<SendReplyHandler>('SEND_REPLY', id, cleanMessage(replyText))
  }

  const setStatus = (id: number, status: FeedbackStatus) => emit<SetFeedbackStatusHandler>('SET_FEEDBACK_STATUS', id, status)

  const rows = result?.state === 'ok' ? result.rows : []
  // Durumu yeni değişen satır, kayarak çıkana kadar eski filtrede kalır.
  const shown = rows
    .filter((r) => filter === 'all' || r.status === filter || settled[r.id] !== undefined)
    .sort((a, b) => b.id - a.id)
  const now = new Date()

  let body
  if (result === null) body = <span class="t-body subtle">Okunuyor…</span>
  else if (result.state === 'error')
    body = (
      <div class="section">
        <Notice tone="error">{result.message}</Notice>
        <Button kind="secondary" onClick={load}>
          Yeniden dene
        </Button>
      </div>
    )
  else if (shown.length === 0)
    body = <span class="t-body subtle">{filter === 'acik' ? 'Açık geri bildirim yok.' : filter === 'cozuldu' ? 'Çözülmüş geri bildirim yok.' : 'Henüz geri bildirim yok.'}</span>
  else
    body = (
      <div class={`feedback-list${loading ? ' is-pending' : ''}`}>
        {shown.map((r) => {
          const expanded = open === r.id
          const name = r.user_name ? teamName(r.user_name) : 'Adı bilinmeyen'
          const link = figmaLink(r.file_key, r.node_ids)
          const state = settled[r.id]
          const thread = repliesOf(r)
          const writing = composing === r.id
          return (
            <Collapse key={r.id} open={state !== 'gone'} space="var(--space-md)">
              <div class={`feedback-item${state === 'done' || replied === r.id ? ' feedback-item--done' : ''}`}>
                <button class="feedback-item__head" onClick={() => setOpen(expanded ? null : r.id)} aria-expanded={expanded}>
                  <Avatar name={name} size="md" />
                  <span class="feedback-item__text">
                    <span class="feedback-item__meta">
                      <span class="t-body-strong">{name}</span>
                      <span class="t-caption subtle">{featureTitle(r.feature)} · {timeAgo(r.at, now)}</span>
                    </span>
                    <span class={`t-body${expanded ? '' : ' feedback-item__clamp'}`}>{r.message}</span>
                  </span>
                  <span class="pill pill--muted t-caption">{KIND_LABEL[r.kind]}</span>
                  {(state === 'done' || replied === r.id) && (
                    <span class="feedback-item__check">
                      <Icon name="check" />
                    </span>
                  )}
                </button>
                <Collapse open={expanded} space="0px">
                  <div class="feedback-item__body">
                    {r.images && r.images.length > 0 && (
                      <div class="feedback-shots">
                        {r.images.map((url) => (
                          <button key={url} class="feedback-shot" onClick={() => openUrl(url)} title="Tarayıcıda büyük aç">
                            <img src={url} alt="" />
                          </button>
                        ))}
                      </div>
                    )}
                    <span class="t-caption subtle">
                      {[r.file_name, r.version ? `Alfred ${r.version}` : null].filter(Boolean).join(' · ')}
                    </span>
                    {thread.length > 0 && (
                      <div class="reply-thread">
                        {thread.map((c) => (
                          <div key={c.id} class="reply-thread__item">
                            <span class="t-caption subtle">
                              {[replierFirstName(c.by_name), timeAgo(c.at, now), c.read_at ? 'Okundu' : null].filter(Boolean).join(' · ')}
                            </span>
                            <span class="t-body reply-quote">{c.message}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {r.user_id === null && <span class="t-caption subtle">Gönderen bilinmiyor, cevap ulaşmaz.</span>}
                    <Collapse open={writing} space="var(--space-md)">
                      <div class="feedback-box reply-compose">
                        <textarea
                          ref={writing ? areaRef : undefined}
                          class="feedback-box__area t-body"
                          placeholder={`${name.split(/\s+/)[0]} Bildirimler'de görecek`}
                          value={writing ? replyText : ''}
                          onInput={(e) => setReplyText(e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') closeReply()
                            else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendReply(r.id)
                          }}
                        />
                        <div class="feedback-box__bar reply-compose__bar">
                          <Button kind="ghost" onClick={closeReply}>
                            Vazgeç
                          </Button>
                          <Button disabled={!canSend(replyText) || replySending} onClick={() => sendReply(r.id)}>
                            {replySending ? 'Gönderiliyor…' : 'Gönder'}
                          </Button>
                        </div>
                      </div>
                    </Collapse>
                    <Collapse open={writing && replyFailed} space="var(--space-md)">
                      <Notice tone="error">Cevap gönderilemedi. Bağlantıyı kontrol edip tekrar dene.</Notice>
                    </Collapse>
                    <div class="feedback-item__actions feedback-item__actions--wrap">
                      {link && (
                        <Button kind="secondary" onClick={() => openUrl(link)}>
                          Figma'da aç
                        </Button>
                      )}
                      {r.user_id !== null && !writing && (
                        <Button kind="secondary" onClick={() => startReply(r.id)}>
                          Cevapla
                        </Button>
                      )}
                      {r.status === 'acik' ? (
                        <Button onClick={() => setStatus(r.id, 'cozuldu')}>Çözüldü</Button>
                      ) : (
                        <Button kind="secondary" onClick={() => setStatus(r.id, 'acik')}>
                          Yeniden aç
                        </Button>
                      )}
                    </div>
                  </div>
                </Collapse>
              </div>
            </Collapse>
          )
        })}
      </div>
    )

  return (
    <div class="screen">
      <DetailHeader title="Geri Bildirimler" onBack={props.onBack} onRefresh={load} refreshDisabled={loading} />
      <div class="content">
        <Segment
          options={[
            { value: 'acik', label: 'Açık' },
            { value: 'cozuldu', label: 'Çözüldü' },
            { value: 'all', label: 'Tümü' }
          ]}
          value={filter}
          onChange={(f) => {
            setFilter(f)
            setSettled({})
          }}
        />
        <Collapse open={failed} space="var(--space-xl)">
          <Notice tone="error">Durum değiştirilemedi. Bağlantıyı kontrol edip tekrar dene.</Notice>
        </Collapse>
        {body}
      </div>
    </div>
  )
}
