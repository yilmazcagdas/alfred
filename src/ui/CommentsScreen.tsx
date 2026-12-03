import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { groupThreads, threadsInScope, type CommentScope, type CommentThread } from '../lib/comments'
import { shortTime } from '../lib/file-info'
import type {
  CheckCommentsHandler,
  CommentRepliedHandler,
  CommentsResult,
  FocusCommentHandler,
  ReplyCommentsHandler
} from '../types'
import { Button, Collapse, DetailHeader, Notice, Person, SectionTitle, Segment, SelectLink } from './components'
import { Icon } from './icons'

// Açık yorumlar: kendi ekranı. Başlıktaki yorum ikonundan açılır.
// Dosya kuralı değil, bilgi: zil sayacına, şeride, rehber baloncuğuna girmez. Seçimden bağımsız, seçim
// kalkınca ana ekrana dönmez. Liste açılışta, yenileyle ve pencere odağında (ui.tsx) canlı okunur.

export function CommentsScreen(props: {
  /** null: henüz sorulmadı */
  comments: CommentsResult | null
  /** Açık sayfa ("Bu sayfa" kapsamı) */
  pageId: string | null
  onBack: () => void
  onConnect: () => void
}) {
  const check = () => emit<CheckCommentsHandler>('CHECK_COMMENTS')
  useEffect(check, [])
  // Alfred'den "✅ Düzeltildi" yazılan yorumlar: sunucuya yeniden sormadan "Düzeltildi yazıldı" grubuna geçer;
  // yeni liste gelince sunucu zaten done der, yerel küme sıfırlanır.
  const [localDone, setLocalDone] = useState<Set<string>>(new Set())
  useEffect(() => setLocalDone(new Set()), [props.comments])
  // Bu sayfa: yalnızca bağlı katmanı açık sayfada olanlar (sayfa değişince liste kendiliğinden güncellenir). Tümü: dosyanın hepsi.
  const [scope, setScope] = useState<CommentScope>('page')

  const c = props.comments
  const threads = (c?.threads ?? []).map((t) =>
    localDone.has(t.id) && !t.done ? { ...t, done: true, replies: t.replies + 1 } : t
  )
  const isOpen = (t: CommentThread) => !t.done
  const pageThreads = threadsInScope(threads, 'page', props.pageId)
  const shownThreads = scope === 'page' ? pageThreads : threads
  const open = shownThreads.filter(isOpen).length
  const allOpen = threads.filter(isOpen).length

  let body
  if (c === null) body = <span class="t-body subtle">Yorumlar okunuyor…</span>
  else if (c.state === 'no-token')
    body = (
      <ActionNotice tone="info" text="Yorumları okumak için Figma bağlantısı gerekli." label="Bağlan" run={props.onConnect} />
    )
  else if (c.state === 'no-scope')
    body = <ActionNotice tone="error" text={c.message ?? ''} label="Token’ı değiştir" run={props.onConnect} />
  else if (c.state === 'error') body = <ActionNotice tone="error" text={c.message ?? ''} label="Yeniden dene" run={check} />
  else
    body = (
      <div class="comments-screen">
        {allOpen > 0 && (
          <Segment<CommentScope>
            options={[
              { value: 'page', label: `Bu sayfa · ${pageThreads.filter(isOpen).length}` },
              { value: 'all', label: `Tümü · ${allOpen}` }
            ]}
            value={scope}
            onChange={setScope}
          />
        )}
        {open === 0 && (
          <Notice tone="success">{allOpen === 0 ? 'Bu dosyada açık yorum yok.' : 'Bu sayfada açık yorum yok.'}</Notice>
        )}
        {shownThreads.length > 0 && (
          <CommentThreads
            threads={shownThreads}
            onDone={(id) => setLocalDone((prev) => new Set(prev).add(id))}
            onConnect={props.onConnect}
          />
        )}
      </div>
    )

  return (
    <div class="screen">
      <DetailHeader title="Açık Yorumlar" onBack={props.onBack} onRefresh={check} />
      <div class="content">{body}</div>
    </div>
  )
}

function ActionNotice(props: { tone: 'info' | 'error'; text: string; label: string; run: () => void }) {
  return (
    <div class="comments-screen">
      <Notice tone={props.tone}>{props.text}</Notice>
      <Button kind="secondary" onClick={props.run}>
        {props.label}
      </Button>
    </div>
  )
}

const COMMENTS_PER_PAGE = 20
/** Yerinde onay süresi: "Yazıldı" görünür, sonra satır kapanır (obfedes'teki Düzelt ile aynı). */
const REPLY_SHOW_MS = 900
const REPLY_CLOSE_MS = 1260
const REDUCED_MOTION = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

type ReplyPhase = { kind: 'pending' } | { kind: 'done' } | { kind: 'leaving' } | { kind: 'error'; message: string }
type CommentGroup = 'mine' | 'others'

/**
 * Açık yorumların listesi: "Sana" (mention) · "Diğerleri" · kapalı "Düzeltildi yazıldı". Her satırda Seç ve
 * "Düzeltildi yaz" (yoruma ✅ Düzeltildi yanıtı). Yazılınca satır yerinde yeşile döner, kapanır ve alttaki gruba geçer.
 * "Hepsine düzeltildi yaz" geri alınamaz yazma olduğu için iki adımlı: ilk tık sorar, ikinci tık yazar.
 */
function CommentThreads(props: { threads: readonly CommentThread[]; onDone: (id: string) => void; onConnect: () => void }) {
  const [phases, setPhases] = useState<Record<string, ReplyPhase>>({})
  const [shown, setShown] = useState<Record<CommentGroup | 'done', number>>({
    mine: COMMENTS_PER_PAGE,
    others: COMMENTS_PER_PAGE,
    done: COMMENTS_PER_PAGE
  })
  const [showDone, setShowDone] = useState(false)
  const [noScope, setNoScope] = useState(false)
  const [confirm, setConfirm] = useState<CommentGroup | null>(null)
  const timers = useRef<number[]>([])
  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms))
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])

  useEffect(
    () =>
      on<CommentRepliedHandler>('COMMENT_REPLIED', (r) => {
        if (r.error !== null) {
          // İzin eksikse satıra uzun Figma yanıtı yazılmaz; listenin üstünde tek kısa uyarı + Token'ı değiştir.
          if (r.noScope) {
            setNoScope(true)
            setPhases((p) => {
              const next = { ...p }
              delete next[r.id]
              return next
            })
            return
          }
          setPhases((p) => ({ ...p, [r.id]: { kind: 'error', message: r.error as string } }))
          return
        }
        setPhases((p) => ({ ...p, [r.id]: { kind: 'done' } }))
        later(REDUCED_MOTION ? 0 : REPLY_SHOW_MS, () => setPhases((p) => ({ ...p, [r.id]: { kind: 'leaving' } })))
        later(REDUCED_MOTION ? 0 : REPLY_CLOSE_MS, () => {
          props.onDone(r.id)
          setPhases((p) => {
            const next = { ...p }
            delete next[r.id]
            return next
          })
        })
      }),
    []
  )

  // Onay sorusu 3 sn açık kalır.
  useEffect(() => {
    if (confirm === null) return
    const t = window.setTimeout(() => setConfirm(null), 3000)
    return () => window.clearTimeout(t)
  }, [confirm])

  const reply = (ids: string[]) => {
    if (ids.length === 0) return
    setConfirm(null)
    setPhases((p) => {
      const next = { ...p }
      for (const id of ids) next[id] = { kind: 'pending' }
      return next
    })
    emit<ReplyCommentsHandler>('REPLY_COMMENTS', ids)
  }
  const busy = Object.values(phases).some((p) => p.kind !== 'error')
  const groups = groupThreads(props.threads)

  const section = (key: CommentGroup, title: string) => {
    const rows = groups[key]
    if (rows.length === 0) return null
    const limit = shown[key]
    // Daha önce Düzeltildi yazılmış (sonra yanıt gelmiş) yorumlara toplu yazma ikinci kez yazmaz; tek tek yazılabilir.
    const pendingIds = rows
      .filter((t) => !t.doneBefore && (phases[t.id] === undefined || phases[t.id].kind === 'error'))
      .map((t) => t.id)
    const bulk =
      rows.length >= 2
        ? {
            label: confirm === key ? `Emin misin? ${pendingIds.length} yoruma yazılır` : 'Hepsine düzeltildi yaz',
            onClick: () => (confirm === key ? reply(pendingIds) : setConfirm(key)),
            disabled: busy || pendingIds.length === 0
          }
        : undefined
    return (
      <div class="comment-group">
        <SectionTitle title={title} meta={String(rows.length)} metaFirst action={bulk} />
        <div class="comment-list">
          {rows.slice(0, limit).map((t) => {
            const phase = phases[t.id]
            return (
              <Collapse key={t.id} open={phase?.kind !== 'leaving'} space="var(--space-sm)">
                <CommentRow thread={t} phase={phase} onReply={() => reply([t.id])} disabled={busy} />
              </Collapse>
            )
          })}
          {rows.length > limit && (
            <Button kind="secondary" onClick={() => setShown({ ...shown, [key]: limit + COMMENTS_PER_PAGE })}>
              {Math.min(COMMENTS_PER_PAGE, rows.length - limit)} yorum daha göster ({rows.length - limit} kaldı)
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div class="comment-threads">
      {noScope && (
        <div class="comment-threads__note">
          <span class="t-caption fg-error">
            Yanıt yazmak için token’da file_comments:write izni gerekiyor. Bu izinle yeni token üret.
          </span>
          <button type="button" class="select-link t-caption" onClick={props.onConnect}>
            Token’ı değiştir
          </button>
        </div>
      )}
      {section('mine', 'Sana')}
      {section('others', 'Diğerleri')}
      {groups.done.length > 0 && (
        <div class="comment-group">
          <div class="comment-done-head">
            <span class="t-caption subtle">Düzeltildi yazıldı · {groups.done.length}</span>
            <button type="button" class="select-link t-caption" onClick={() => setShowDone((o) => !o)}>
              {showDone ? 'Gizle' : 'Göster'}
            </button>
          </div>
          <Collapse open={showDone} space="var(--space-sm)">
            <div class="comment-list">
              {groups.done.slice(0, shown.done).map((t) => (
                <CommentRow key={t.id} thread={t} />
              ))}
              {groups.done.length > shown.done && (
                <Button kind="secondary" onClick={() => setShown({ ...shown, done: shown.done + COMMENTS_PER_PAGE })}>
                  {Math.min(COMMENTS_PER_PAGE, groups.done.length - shown.done)} yorum daha göster
                </Button>
              )}
            </div>
          </Collapse>
        </div>
      )}
    </div>
  )
}

/** Bir yorum: yazar + zaman, tam metin (kesilmez), yanıt sayısı, Seç ve Düzeltildi yaz. Yazılınca yerinde "Yazıldı". */
function CommentRow(props: { thread: CommentThread; phase?: ReplyPhase; onReply?: () => void; disabled?: boolean }) {
  const t = props.thread
  const written = props.phase?.kind === 'done' || props.phase?.kind === 'leaving'
  const pending = props.phase?.kind === 'pending'
  return (
    <div class={`finding-row comment-row${written ? ' finding-row--fixed' : t.done ? ' comment-row--done' : ''}`}>
      <div class="finding-row__text">
        <div class="row-head">
          <Person name={t.author.name} img={t.author.img} />
          <span class="t-caption subtler comment-row__time" title={new Date(t.lastAt).toLocaleString('tr-TR')}>
            {shortTime(t.lastAt)}
          </span>
        </div>
        <span class="t-body comment-row__message">{t.message}</span>
        <div class="comment-row__foot">
          {t.done && !written ? (
            <span class="fixed-tag t-caption">
              <Icon name="check" size={14} />
              Düzeltildi yazıldı
            </span>
          ) : (
            <span class="t-caption subtler">{t.replies > 0 ? `${t.replies} yanıt` : ''}</span>
          )}
          {written ? (
            <span class="fixed-tag t-caption">
              <Icon name="check" size={14} />
              Yazıldı
            </span>
          ) : (
            <span class="row-actions">
              {t.nodeId !== null && (
                <SelectLink location="Yorumun gösterdiği katman" onClick={() => emit<FocusCommentHandler>('FOCUS_COMMENT', t.nodeId as string, t.pin)} />
              )}
              {props.onReply !== undefined && !t.done && (
                <button type="button" class="select-link t-caption" disabled={pending || props.disabled} onClick={props.onReply}>
                  {pending ? 'Yazılıyor…' : 'Düzeltildi yaz'}
                </button>
              )}
            </span>
          )}
        </div>
        {t.doneBefore && !written && (
          <span class="fixed-tag t-caption">
            <Icon name="check" size={14} />
            Düzeltildi yazılmıştı, sonra yeni yanıt geldi
          </span>
        )}
        {props.phase?.kind === 'error' && <span class="t-caption fg-error">{props.phase.message}</span>}
      </div>
    </div>
  )
}
