import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { FEATURES } from '../features'
import { canSend, cleanMessage, fitScale, MAX_IMAGES, MAX_PNG_BYTES, type FeedbackKind } from '../lib/feedback'
import { admins, featureTitle } from '../lib/usage'
import type { ExportFeedbackSelectionHandler, FeedbackSelectionHandler, FeedbackSentHandler, SendFeedbackHandler } from '../types'
import { Avatar, Button, Footer } from './components'
import { Icon, type IconName } from './icons'

// Geri bildirim sayfası. Aracın üstünde alttan açılır; araç altta açık kalır,
// tarama sonucu kaybolmaz. Seçim varsa görüntüsü kendiliğinden eklenir; yapıştır, sürükle ya da seç ile eklenir.
// Düzen: kime gittiği kartı, iki seçim kartı, tek yazma kutusu (görüntüler
// kutunun alt şeridinde), gönderince ortada onay.

type Shot = { key: string; url: string; bytes: Uint8Array; ext: 'png' | 'jpg'; nodeId: string | null }
type Phase = 'edit' | 'sending' | 'sent' | 'queued'

const KINDS: { value: FeedbackKind; label: string; hint: string; icon: IconName }[] = [
  { value: 'sorun', label: 'Sorun', hint: 'Bir şey yanlış çalışıyor', icon: 'warning' },
  { value: 'oneri', label: 'Öneri', hint: 'Daha iyi olabilir', icon: 'bulb' }
]

/** Alıcılar: şirket ayarındaki yöneticiler (yalnızca ilk ad). Tanımlı değilse "Alfred ekibi". */
const recipients = (): string[] => admins()
const recipientNames = (): string => recipients().map((n) => n.split(' ')[0]).join(' ve ') || 'Alfred ekibi'

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const CLOSE_MS = 240

let nextKey = 0

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))

/** Görüntüyü hafifletir: uzun kenar ≤1600 px; PNG büyükse JPEG. Okunamazsa null. */
async function prepare(blob: Blob, nodeId: string | null): Promise<Shot | null> {
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = url
    })
    const scale = fitScale(img.naturalWidth, img.naturalHeight)
    const plainOk = scale === 1 && (blob.type === 'image/png' || blob.type === 'image/jpeg') && blob.size <= MAX_PNG_BYTES
    let out: Blob = blob
    let ext: 'png' | 'jpg' = blob.type === 'image/jpeg' ? 'jpg' : 'png'
    if (!plainOk) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      let encoded = await toBlob(canvas, 'image/png')
      ext = 'png'
      if (encoded === null || encoded.size > MAX_PNG_BYTES) {
        // JPEG şeffaf alanı siyaha boyar; önce beyaz zemin.
        ctx.globalCompositeOperation = 'destination-over'
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        encoded = await toBlob(canvas, 'image/jpeg', 0.85)
        ext = 'jpg'
      }
      if (encoded === null) return null
      out = encoded
    }
    URL.revokeObjectURL(url)
    return { key: `s${nextKey++}`, url: URL.createObjectURL(out), bytes: new Uint8Array(await out.arrayBuffer()), ext, nodeId }
  } catch {
    URL.revokeObjectURL(url)
    return null
  }
}

function Recipients() {
  return (
    <span class="usage-stack feedback-recipients">
      {recipients().map((name) => (
        <Avatar key={name} name={name} size="md" />
      ))}
    </span>
  )
}

export function FeedbackSheet(props: { feature: string; onClose: () => void }) {
  const [kind, setKind] = useState<FeedbackKind>('sorun')
  const [text, setText] = useState('')
  const [shots, setShots] = useState<Shot[]>([])
  const [loadingSelection, setLoadingSelection] = useState(true)
  const [phase, setPhase] = useState<Phase>('edit')
  const [leaving, setLeaving] = useState(false)
  const [dragging, setDragging] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const shotsRef = useRef<Shot[]>([])
  shotsRef.current = shots

  const feature = FEATURES.find((f) => f.id === props.feature)
  const title = featureTitle(props.feature)

  const close = () => {
    if (leaving) return
    setLeaving(true)
    window.setTimeout(props.onClose, reduceMotion() ? 0 : CLOSE_MS)
  }

  const add = async (blobs: { blob: Blob; nodeId: string | null }[]) => {
    for (const { blob, nodeId } of blobs) {
      if (shotsRef.current.length >= MAX_IMAGES) return
      const shot = await prepare(blob, nodeId)
      if (shot === null) continue
      shotsRef.current = [...shotsRef.current, shot].slice(0, MAX_IMAGES)
      setShots(shotsRef.current)
    }
  }

  const remove = (key: string) => {
    const shot = shots.find((s) => s.key === key)
    if (shot) URL.revokeObjectURL(shot.url)
    setShots(shots.filter((s) => s.key !== key))
  }

  // Seçimin görüntüsü (main dışa aktarır).
  useEffect(() => {
    const off = on<FeedbackSelectionHandler>('FEEDBACK_SELECTION', (list) => {
      void add(list.map((s) => ({ blob: new Blob([new Uint8Array(s.bytes)], { type: 'image/png' }), nodeId: s.nodeId }))).then(() =>
        setLoadingSelection(false)
      )
    })
    emit<ExportFeedbackSelectionHandler>('EXPORT_FEEDBACK_SELECTION')
    // Sayfa kayarak gelirken odak kaydırmayı bozmasın.
    const timer = window.setTimeout(() => areaRef.current?.focus(), reduceMotion() ? 0 : 320)
    return () => {
      off()
      window.clearTimeout(timer)
      for (const s of shotsRef.current) URL.revokeObjectURL(s.url)
    }
  }, [])

  // Panodan görüntü yapıştırma; Esc kapatır; ⌘↵ gönderir.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.items ?? [])
        .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => f !== null)
      if (files.length === 0) return
      e.preventDefault()
      void add(files.map((blob) => ({ blob, nodeId: null })))
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send()
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('keydown', onKey)
    }
  })

  useEffect(
    () =>
      on<FeedbackSentHandler>('FEEDBACK_SENT', (result) => {
        setPhase(result)
        if (result === 'sent') window.setTimeout(close, 1800)
      }),
    [leaving]
  )

  // Alan içeriğe göre uzar (kompakt giriş alanı).
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 120), 280)}px`
  }, [text])

  function send() {
    if (!canSend(text) || phase !== 'edit') return
    setPhase('sending')
    emit<SendFeedbackHandler>('SEND_FEEDBACK', {
      feature: props.feature,
      kind,
      message: cleanMessage(text),
      images: shots.map((s) => ({ bytes: s.bytes, ext: s.ext })),
      nodeIds: shots.map((s) => s.nodeId).filter((id): id is string => id !== null)
    })
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'))
    void add(files.map((blob) => ({ blob, nodeId: null })))
  }

  const done = phase === 'sent' || phase === 'queued'
  const full = shots.length >= MAX_IMAGES

  return (
    <div class={`sheet${leaving ? ' sheet--leaving' : ''}`} role="dialog" aria-label="Geri bildirim">
      <div
        class="screen"
        onDragOver={(e) => {
          e.preventDefault()
          if (!done) setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={onDrop}
      >
        <div class="header">
          <span class="t-heading header__title">Geri Bildirim</span>
          <button class="icon-button" onClick={close} aria-label="Kapat" title="Kapat (Esc)">
            <Icon name="close" />
          </button>
        </div>

        {done ? (
          <div class="content feedback-done" role="status">
            <span class={`feedback-done__badge${phase === 'queued' ? ' feedback-done__badge--queued' : ''}`}>
              <Icon name={phase === 'sent' ? 'check' : 'clock'} size={28} />
            </span>
            <span class="t-heading">{phase === 'sent' ? 'Gönderildi' : 'Sırada bekliyor'}</span>
            <span class="t-body subtle feedback-done__text">
              {phase === 'sent'
                ? `${recipientNames()} görecek. Teşekkürler!`
                : 'Şu an bağlantı yok. Alfred bir sonraki açılışta kendisi gönderecek.'}
            </span>
            {phase === 'sent' && <Recipients />}
            {phase === 'queued' && (
              <Button kind="secondary" onClick={close}>
                Kapat
              </Button>
            )}
          </div>
        ) : (
          <div class="content feedback-form">
            <div class="feedback-to">
              <span class="tool-tile__icon">
                <Icon name={feature?.icon ?? 'info'} />
              </span>
              <span class="feedback-to__text">
                <span class="t-body-strong">{title}</span>
                <span class="t-caption subtle">Alıcı: {recipientNames()}</span>
              </span>
              <Recipients />
            </div>

            <div class="feedback-kinds" role="radiogroup" aria-label="Tür">
              {KINDS.map((k) => (
                <button
                  key={k.value}
                  role="radio"
                  aria-checked={kind === k.value}
                  class={`feedback-kind${kind === k.value ? ' feedback-kind--selected' : ''}`}
                  onClick={() => setKind(k.value)}
                >
                  <span class="feedback-kind__icon">
                    <Icon name={k.icon} size={18} />
                  </span>
                  <span class="feedback-kind__text">
                    <span class="t-body-strong">{k.label}</span>
                    <span class="t-caption feedback-kind__hint">{k.hint}</span>
                  </span>
                </button>
              ))}
            </div>

            <div class={`feedback-box${dragging ? ' feedback-box--dragging' : ''}`}>
              <textarea
                ref={areaRef}
                class="feedback-box__area t-body"
                placeholder={kind === 'sorun' ? 'Ne oldu, ne bekliyordun?' : 'Ne daha iyi olurdu?'}
                value={text}
                onInput={(e) => setText(e.currentTarget.value)}
              />
              {(shots.length > 0 || loadingSelection) && (
                <div class="feedback-box__shots">
                  {shots.map((s) => (
                    <div key={s.key} class="feedback-thumb">
                      <img src={s.url} alt="" />
                      <button class="feedback-thumb__remove" onClick={() => remove(s.key)} aria-label="Görüntüyü kaldır" title="Kaldır">
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                  ))}
                  {loadingSelection && <span class="feedback-thumb feedback-thumb--loading" aria-label="Seçimin görüntüsü alınıyor" />}
                </div>
              )}
              <div class="feedback-box__bar">
                <button
                  class="feedback-box__attach t-caption"
                  onClick={() => fileRef.current?.click()}
                  disabled={full}
                  title={full ? `En fazla ${MAX_IMAGES} görüntü` : 'Görüntü ekle'}
                >
                  <Icon name="image" size={16} />
                  {full ? `${MAX_IMAGES} görüntü eklendi` : 'Görüntü ekle'}
                </button>
                {!full && (
                  <span class="t-caption subtler feedback-box__hint">
                    ya da <kbd>⌘V</kbd>
                  </span>
                )}
              </div>
              {dragging && (
                <div class="feedback-box__drop">
                  <Icon name="image" />
                  <span class="t-body-strong">Bırak, eklensin</span>
                </div>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? [])
                  e.currentTarget.value = ''
                  void add(files.map((blob) => ({ blob, nodeId: null })))
                }}
              />
            </div>
          </div>
        )}

        <Footer open={!done}>
          <Button disabled={!canSend(text) || phase === 'sending'} onClick={send}>
            {phase === 'sending' ? 'Gönderiliyor…' : 'Gönder'}
          </Button>
        </Footer>
      </div>
    </div>
  )
}
