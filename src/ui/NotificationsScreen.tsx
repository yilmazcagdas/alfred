import { emit } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type { CheckNotificationsHandler, GetMyRepliesHandler, NotificationsResult } from '../types'
import { replierFirstName, timeAgo, type MyReply } from '../lib/feedback'
import { featureTitle } from '../lib/usage'
import { teamName } from '../team/team'
import { Avatar, Button, Collapse, DetailHeader, EmptyState } from './components'
import { Icon, type IconName } from './icons'

// Bildirimler: Figma bağlantısının durumu ve geri bildirimlerine gelen cevaplar.
// Şirketin dosya kuralları (dosya adı, kapak, kütüphaneler, akış düzeni) kurulumla gelen kural setiyle buraya eklenecek.

/** Anahtar yoksa ya da çalışmıyorsa en üstte bağlantı kartı. Bağlantı sağlamsa null. */
function connectionCard(
  r: NotificationsResult,
  connect: () => void,
  retry: () => void
): { title: string; description: string; action: { label: string; run: () => void } } | null {
  switch (r.connection.state) {
    case 'ok':
      return null
    case 'none':
      return {
        title: 'Figma bağlantısı yok',
        description: 'Dosya bilgisi, açık yorumlar ve kütüphane içerikleri için Figma anahtarını bir kez girmen yeterli.',
        action: { label: 'Bağlan', run: connect }
      }
    case 'invalid':
      return { title: 'Figma bağlantısı çalışmıyor', description: r.connection.message ?? '', action: { label: 'Yeniden bağlan', run: connect } }
    case 'offline':
      return { title: 'Figma’ya ulaşılamadı', description: r.connection.message ?? '', action: { label: 'Yeniden dene', run: retry } }
  }
}

export function NotificationsScreen(props: {
  result: NotificationsResult | null
  /** Kişinin geri bildirimlerine gelen cevaplar (okunmamış önce) */
  replies: MyReply[]
  onReadReply: (id: number) => void
  onBack: () => void
  onConnect: () => void
}) {
  const { result } = props
  const recheck = () => emit<CheckNotificationsHandler>('CHECK_NOTIFICATIONS')
  const refreshAll = () => {
    recheck()
    emit<GetMyRepliesHandler>('GET_MY_REPLIES')
  }
  useEffect(() => {
    refreshAll()
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [])

  const connection = result === null ? null : connectionCard(result, props.onConnect, recheck)
  const quiet = result !== null && connection === null && props.replies.every((r) => r.read_at !== null)
  return (
    <div class="screen">
      <DetailHeader title="Bildirimler" onBack={props.onBack} onRefresh={refreshAll} />
      <div class="content">
        <ReplyCards replies={props.replies} onRead={props.onReadReply} />
        {connection !== null && <AlertCard icon="key" title={connection.title} description={connection.description} action={connection.action} />}
        {quiet && <EmptyState icon="check-circle" title="Yeni bildirim yok" text="Figma bağlantın çalışıyor." />}
        {result !== null && connection === null && (
          <button type="button" class="connection-link t-caption subtle" onClick={props.onConnect}>
            <Icon name="key" size={14} />
            <span>Figma bağlantısı · Bağlı</span>
            <span class="connection-link__action">Anahtarı değiştir</span>
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Geri bildirime gelen cevaplar: ekranın en üstünde, diğer her şeyin üstünde.
 * Kart tıklanınca yerinde açılır, kendi mesajın soluk alıntı, altında cevap; açılınca okundu sayılır.
 * Okunan kart bu ziyarette yerinde kalır (okurken kaybolmasın), Bildirimler'den çıkınca kalkar.
 *
 */
function ReplyCards(props: { replies: MyReply[]; onRead: (id: number) => void }) {
  const [open, setOpen] = useState<number | null>(null)
  // Bu ziyarette okunmamış görülenler: okundu olsa da ekrandan çıkana kadar kalır.
  const seenUnread = useRef(new Set<number>())
  for (const r of props.replies) if (r.read_at === null) seenUnread.current.add(r.id)
  const shown = props.replies.filter((r) => seenUnread.current.has(r.id)).sort((a, b) => b.id - a.id)
  if (shown.length === 0) return null
  const now = new Date()
  return (
    <div class="reply-list">
      {shown.map((r) => {
        const expanded = open === r.id
        const unread = r.read_at === null
        const name = r.by_name ? teamName(r.by_name) : 'Alfred ekibi'
        return (
          <div key={r.id} class="feedback-item">
            <button
              type="button"
              class="feedback-item__head"
              aria-expanded={expanded}
              onClick={() => {
                setOpen(expanded ? null : r.id)
                if (!expanded && unread) props.onRead(r.id)
              }}
            >
              <Avatar name={name} size="md" />
              <span class="feedback-item__text">
                <span class="feedback-item__meta">
                  <span class="t-body-strong">{replierFirstName(r.by_name)} sana cevap verdi</span>
                  <span class="t-caption subtle">
                    {featureTitle(r.feature)} · {timeAgo(r.at, now)}
                  </span>
                </span>
              </span>
              {unread && <span class="reply-new t-caption">Yeni</span>}
            </button>
            <Collapse open={expanded} space="0px">
              <div class="feedback-item__body">
                <span class="reply-quote t-caption subtle">{r.original}</span>
                <span class="t-body reply-message">{r.message}</span>
              </div>
            </Collapse>
          </div>
        )
      })}
    </div>
  )
}

function AlertCard(props: {
  icon: IconName
  title: string
  description: string
  action: { label: string; run: () => void } | null
}) {
  return (
    <div class="alert-card">
      <div class="alert-card__head">
        <span class="alert-card__icon">
          <Icon name={props.icon} />
        </span>
        <div class="alert-card__text">
          <span class="t-body-strong">{props.title}</span>
          <span class="t-caption subtle">{props.description}</span>
        </div>
      </div>
      {props.action !== null && (
        <div class="alert-card__actions">
          <Button onClick={props.action.run}>{props.action.label}</Button>
        </div>
      )}
    </div>
  )
}

/**
 * Başlıktaki zil sayacı: uyarı veren kart sayısı. Anahtar hiç eklenmemişse sayılmaz: ana ekrandaki Dosya kartı
 * zaten "Token’ı ekle" diyor, aynı uyarı iki yerde yazılmaz. Anahtar çalışmıyorsa sayılır.
 */
export function countNotifications(result: NotificationsResult | null): number {
  if (result === null) return 0
  return result.connection.state === 'ok' || result.connection.state === 'none' ? 0 : 1
}
