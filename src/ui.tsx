import { supabaseOn } from './data/supabase'
import '!./ui/theme.css'

import { render } from '@create-figma-plugin/ui'
import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type { FeatureId } from './features'
import type { FileInfo, FileInfoHandler, GetFileInfoHandler } from './types'
import type {
  CheckLibrariesHandler,
  CheckNotificationsHandler,
  CheckCommentsHandler,
  CommentsResult,
  CommentsPageHandler,
  CommentsResultHandler,
  LibraryUpdatesHandler,
  LibrariesResult,
  LibrariesResultHandler,
  NotificationsResult,
  NotificationsResultHandler,
  ScopeChangedHandler,
  ScreenChangedHandler,
  SelectionChangedHandler,
  SelectionSummary,
  UiReadyHandler,
  AdminHandler,
  ScreenOpenedHandler,
  FeedbackUnseenHandler,
  GetMyRepliesHandler,
  MarkReplyReadHandler,
  MyRepliesHandler,
  GetXoxScoresHandler,
  XoxMeHandler,
  XoxScoresHandler
} from './types'
import type { XoxScores } from './lib/xox'
import { unreadReplies, type MyReply } from './lib/feedback'
import { DatesScreen } from './ui/DatesScreen'
import { HomeScreen } from './ui/HomeScreen'
import { countNotifications, NotificationsScreen } from './ui/NotificationsScreen'
import { ConnectionsScreen } from './ui/ConnectionsScreen'
import { Icon } from './ui/icons'
import { CommentsScreen } from './ui/CommentsScreen'
import { TextScreen } from './ui/TextScreen'
import { CharCountScreen } from './ui/CharCountScreen'
import { TextGrabScreen } from './ui/TextGrabScreen'
import { TokensScreen } from './ui/TokensScreen'
import { PriceScreen } from './ui/PriceScreen'
import { ProductCardsScreen } from './ui/ProductCardsScreen'
import { CleanupScreen } from './ui/CleanupScreen'
import { QuarantineScreen } from './ui/QuarantineScreen'
import { ImageDietScreen } from './ui/ImageDietScreen'
import { DetachedScreen } from './ui/DetachedScreen'
import { TailorScreen } from './ui/TailorScreen'
import { LongTextScreen } from './ui/LongTextScreen'
import { PreflightScreen } from './ui/PreflightScreen'
import type { PreflightTool } from './lib/preflight'
import { UsageScreen } from './ui/UsageScreen'
import { onXoxMessage, sendXox, setLobbyMatch, startLobby, type Envelope, type XoxMatch } from './data/lobby'
import { XoxInvite } from './ui/XoxInvite'
import { XoxScreen } from './ui/XoxScreen'
import { FeedbackSheet } from './ui/FeedbackScreen'
import { FeedbackInboxScreen } from './ui/FeedbackInboxScreen'
import { FeedbackContext } from './ui/components'
import { Splash } from './ui/logo'
import { FEATURES } from './features'

// Navigasyon: ana ekran + detay. Detay açıkken seçim değişse de ekran kapanmaz.

// Türkçe büyük harf kuralı: text-transform: uppercase lang="tr" olmadan "Seçim"i "SEÇIM" yapar (İ yerine I).
document.documentElement.lang = 'tr'

type Screen = 'home' | 'notifications' | 'comments' | 'connections' | 'usage' | 'feedback-inbox' | 'xox' | FeatureId
type Direction = 'forward' | 'back'

/** Ana ekrana dönüşte animasyon süresi (theme.css'teki en uzun animasyonla aynı). */
const TRANSITION_MS = 420

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Geçiş: çıkan ekranın DOM'u kopyalanıp (ghost) ayrı bir katmanda animasyonla çıkarılır,
 * yeni ekran canlı katmanda animasyonla girer. Çıkan bileşen hemen kapanır; eski ekran olay dinlemeye,
 * tarama başlatmaya devam etmez. Ghost katmanı Preact'in yönetmediği bir kapta durur.
 */
/** toolOrder: main'den açılışta gelen kişisel araç sırası (src/data/tool-order.ts). */
function Plugin(props: { toolOrder?: FeatureId[] }) {
  const [summary, setSummary] = useState<SelectionSummary | null>(null)
  const [screen, setScreen] = useState<Screen>('home')
  // Açılış animasyonu: her açılışta bir kez. 3,1 sn'de sönmeye başlar, 3,6 sn'de kalkar; uygulama arkada yüklenir.
  const [splash, setSplash] = useState<'on' | 'leaving' | 'off'>('on')
  useEffect(() => {
    const leave = window.setTimeout(() => setSplash('leaving'), 3100)
    const off = window.setTimeout(() => setSplash('off'), 3600)
    return () => { window.clearTimeout(leave); window.clearTimeout(off) }
  }, [])
  const [direction, setDirection] = useState<Direction | null>(null)
  const [notifications, setNotifications] = useState<NotificationsResult | null>(null)
  const [comments, setComments] = useState<CommentsResult | null>(null)
  const [commentsPage, setCommentsPage] = useState<string | null>(null)
  // Bağlantılar'ın geri oku açıldığı ekrana döner (Bildirimler, Açık Yorumlar ya da ana ekran).
  const [connectionsFrom, setConnectionsFrom] = useState<Screen>('notifications')
  // Son Kontrol'den açılan araç: geri oku özete döner, özet yalnızca o aracı yeniden tarar.
  const [preflightTool, setPreflightTool] = useState<PreflightTool | null>(null)
  const preflightToolRef = useRef<PreflightTool | null>(null)
  preflightToolRef.current = preflightTool
  // "Buraya da uğra" popover'ı: Alfred açılışındaki tarama bitince, uyarı varsa ana ekranda bir kez çıkar.
  const [nudge, setNudge] = useState<'idle' | 'shown' | 'leaving' | 'done'>('idle')
  const [scanTimedOut, setScanTimedOut] = useState(false)
  const [fileInfo, setFileInfo] = useState<FileInfo>({ state: 'loading' })
  const [admin, setAdmin] = useState(false)
  // Geri bildirim sayfası hangi araç için açık (aracın üstünde; araç altta açık kalır).
  const [feedbackFor, setFeedbackFor] = useState<FeatureId | null>(null)
  const [feedbackUnseen, setFeedbackUnseen] = useState(0)
  // Kişinin geri bildirimlerine admin cevapları (Bildirimler'de kart, okunmamışlar zil sayacında).
  const [myReplies, setMyReplies] = useState<MyReply[]>([])
  // XoX skorları (tüm zamanlar): ana ekrandaki kartta ve oyun ekranının başlığında oyuncunun kendi skoru. Her oyun sonunda main yeniler.
  const [xoxScores, setXoxScores] = useState<XoxScores | null>(null)
  // Canlı XoX (src/data/lobby.ts): süren maç ve gelen davet. Lobi Alfred açıkken hep bağlı; davet her ekranda görünür.
  const [xoxMatch, setXoxMatch] = useState<XoxMatch | null>(null)
  const xoxMatchRef = useRef<XoxMatch | null>(null)
  xoxMatchRef.current = xoxMatch
  const [xoxInvite, setXoxInvite] = useState<Envelope | null>(null)
  const myIdRef = useRef<string | null>(null)
  // Token kaydedilince ana ekranda kısa "Figma’ya bağlandın" bildirimi.
  const [connectedToast, setConnectedToast] = useState(false)
  useEffect(() => {
    if (!connectedToast) return
    const t = window.setTimeout(() => setConnectedToast(false), 2600)
    return () => window.clearTimeout(t)
  }, [connectedToast])
  // Ana ekrandaki yenile: istenen kontrollerin hepsi dönene kadar ikon döner. Hata yolunda sonuç gelmeyebilir,
  // 45 sn'de kendiliğinden durur; hızlı bitse de en az bir tur döner (titreyip kaybolmasın).
  const [refreshing, setRefreshing] = useState(false)
  const refreshPending = useRef(new Set<string>())
  const refreshStarted = useRef(0)
  const refreshTimer = useRef<number | undefined>(undefined)
  const stopRefresh = () => {
    window.clearTimeout(refreshTimer.current)
    refreshPending.current.clear()
    const left = Math.max(0, 700 - (Date.now() - refreshStarted.current))
    refreshTimer.current = window.setTimeout(() => setRefreshing(false), left)
  }
  const settleRefresh = (key: string) => {
    if (refreshPending.current.delete(key) && refreshPending.current.size === 0) stopRefresh()
  }
  const startRefresh = () => {
    window.clearTimeout(refreshTimer.current)
    refreshPending.current = new Set(['notify', 'file', 'comments'])
    refreshStarted.current = Date.now()
    setRefreshing(true)
    refreshTimer.current = window.setTimeout(stopRefresh, 45_000)
  }
  const screenRef = useRef<Screen>('home')
  const liveRef = useRef<HTMLDivElement>(null)
  const ghostHostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const offSummary = on<SelectionChangedHandler>('SELECTION_CHANGED', setSummary)
    const offNotify = on<NotificationsResultHandler>('NOTIFICATIONS_RESULT', (r) => {
      setNotifications(r)
      settleRefresh('notify')
    })
    const offComments = on<CommentsResultHandler>('COMMENTS_RESULT', (r) => {
      setComments(r)
      settleRefresh('comments')
    })
    const offCommentsPage = on<CommentsPageHandler>('COMMENTS_PAGE', setCommentsPage)
    const offFileInfo = on<FileInfoHandler>('FILE_INFO', (info) => {
      setFileInfo(info)
      if (info.state !== 'loading') settleRefresh('file')
    })
    const offAdmin = on<AdminHandler>('ADMIN', setAdmin)
    const offUnseen = on<FeedbackUnseenHandler>('FEEDBACK_UNSEEN', setFeedbackUnseen)
    const offReplies = on<MyRepliesHandler>('MY_REPLIES', setMyReplies)
    const offXox = on<XoxScoresHandler>('XOX_SCORES', (scores, sinceDays) => {
      if (sinceDays === null) setXoxScores(scores)
    })
    const offXoxMe = on<XoxMeHandler>('XOX_ME', (me) => {
      if (me === null) return
      myIdRef.current = me.id
      // Canlı lobi yalnızca Supabase bağlıyken.
      if (supabaseOn()) startLobby(me)
    })
    const offXoxMessage = onXoxMessage((m) => {
      const myId = myIdRef.current
      if (m.type === 'invite' && m.to === myId) {
        // Maçtayken gelen davet sessizce geri çevrilir (davet eden "başka bir oyunda" görür).
        if (xoxMatchRef.current !== null) sendXox(m.from, { type: 'answer', match: m.match, accept: false, busy: true })
        else setXoxInvite(m)
      } else if (m.type === 'cancel' && m.to === myId) {
        setXoxInvite((cur) => (cur?.match === m.match ? null : cur))
      } else if (m.type === 'answer' && m.from === myId) {
        // Başka bir Alfred pencerem cevap verdi.
        setXoxInvite((cur) => (cur?.match === m.match ? null : cur))
      }
    })
    const onFocus = () => {
      // Yorumlar Figma'da yanıtlanmış ya da çözülmüş olabilir: tek hafif istek.
      emit<CheckCommentsHandler>('CHECK_COMMENTS')
      // Admin bu arada geri bildirime cevap yazmış olabilir.
      emit<GetMyRepliesHandler>('GET_MY_REPLIES')
    }
    window.addEventListener('focus', onFocus)
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', (hasSelection) => {
      if (hasSelection) return
      // Detay ekranından ana ekrana dönülürken eski seçimin bilgisi bir an bile görünmesin.
      setSummary((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              context: null,
              selectedCount: 0,
              pending: false,
              productCardCount: 0,
              textLayerCount: 0,
              pastDateCount: 0,
              dateCount: 0,
              isComponentPart: false,
              flowsAllowed: true,
              tailorTarget: false
            }
      )
    })
    emit<UiReadyHandler>('UI_READY')
    emit<GetFileInfoHandler>('GET_FILE_INFO', false)
    emit<CheckCommentsHandler>('CHECK_COMMENTS')
    emit<GetXoxScoresHandler>('GET_XOX_SCORES', null)
    return () => {
      offXox()
      offXoxMe()
      offXoxMessage()
      offFileInfo()
      offAdmin()
      offUnseen()
      offReplies()
      offSummary()
      offNotify()
      offComments()
      offCommentsPage()
      window.removeEventListener('focus', onFocus)
      offScope()
    }
  }, [])

  const go = (next: Screen, dir: Direction) => {
    if (next === screenRef.current) return
    // Kullanım istatistiği: yalnızca ana ekrandan açılış sayılır (geri dönüş, Bağlantılar sayılmaz).
    if (screenRef.current === 'home') emit<ScreenOpenedHandler>('SCREEN_OPENED', next)
    screenRef.current = next
    emit<ScreenChangedHandler>('SCREEN_CHANGED', next === 'home' ? 'home' : 'detail')
    const live = liveRef.current
    const host = ghostHostRef.current
    if (live !== null && host !== null && !reduceMotion()) {
      host.replaceChildren()
      const ghost = live.cloneNode(true) as HTMLElement
      ghost.className = `stage__layer stage__ghost exit-${dir}`
      host.appendChild(ghost)
      // cloneNode kaydırma konumunu taşımaz; ekran yerinden zıplamasın.
      const from = live.querySelectorAll<HTMLElement>('.content')
      ghost.querySelectorAll<HTMLElement>('.content').forEach((el, i) => {
        el.scrollTop = from[i]?.scrollTop ?? 0
      })
      const remove = () => ghost.remove()
      ghost.addEventListener('animationend', (e) => {
        if (e.target === ghost) remove()
      })
      window.setTimeout(remove, TRANSITION_MS + 150)
      setDirection(dir)
    } else {
      setDirection(null)
    }
    setScreen(next)
  }

  useEffect(() => setLobbyMatch(xoxMatch?.id ?? null), [xoxMatch?.id])

  const acceptXox = () => {
    const inv = xoxInvite
    setXoxInvite(null)
    if (inv === null) return
    sendXox(inv.from, { type: 'answer', match: inv.match, accept: true })
    setXoxMatch({ id: inv.match, host: false, opponent: { id: inv.from, name: inv.fromName } })
    go('xox', 'forward')
  }
  const declineXox = () => {
    const inv = xoxInvite
    setXoxInvite(null)
    if (inv !== null) sendXox(inv.from, { type: 'answer', match: inv.match, accept: false })
  }

  // Araç Son Kontrol'den açıldıysa geri oku özete döner (seçim kalkınca kendiliğinden dönen araçlar da).
  const back = () => {
    if (preflightToolRef.current !== null && screenRef.current === preflightToolRef.current) return go('preflight', 'back')
    setPreflightTool(null)
    go('home', 'back')
  }
  const openConnections = () => {
    setConnectionsFrom(screenRef.current)
    go('connections', 'forward')
  }

  const dismissNudge = () => {
    setNudge((n) => (n === 'shown' ? 'leaving' : n))
    window.setTimeout(() => setNudge('done'), reduceMotion() ? 0 : 180)
  }

  // Tarama bitti = dosya kuralları + kütüphane kontrolü + güncelleme araması geldi. Bir adım takılırsa
  // (hata, bağlantı yok) 20 sn sonra eldeki sayıyla karar verilir.
  useEffect(() => {
    const timer = window.setTimeout(() => setScanTimedOut(true), 20000)
    return () => window.clearTimeout(timer)
  }, [])
  const notificationCount = countNotifications(notifications) + unreadReplies(myReplies)
  const scanDone = notifications !== null || scanTimedOut
  useEffect(() => {
    if (nudge !== 'idle') return
    // Tasarımcı Bildirimler'e kendisi gittiyse davet gereksiz.
    if (screen === 'notifications') return setNudge('done')
    if (!scanDone) return
    if (notificationCount === 0) setNudge('done')
    else if (screen === 'home') setNudge('shown')
  }, [nudge, scanDone, notificationCount, screen])
  // Kendiliğinden kapanır; ana ekrandan çıkılınca da (zile basıldı ya da araç açıldı) bir daha çıkmaz.
  useEffect(() => {
    if (nudge !== 'shown') return
    if (screen !== 'home') {
      setNudge('done')
      return
    }
    const timer = window.setTimeout(dismissNudge, 9000)
    return () => window.clearTimeout(timer)
  }, [nudge, screen])

  // Zil sayacı: ana ekran her göründüğünde dosya kuralları yeniden kontrol edilir (dosya adı değişmiş olabilir).
  // Geçiş animasyonu bitince çalışır; kontrol hafif (dosya adı + kapak sayfası).
  useEffect(() => {
    if (screen !== 'home') return
    const timer = window.setTimeout(() => emit<CheckNotificationsHandler>('CHECK_NOTIFICATIONS'), TRANSITION_MS + 80)
    return () => window.clearTimeout(timer)
  }, [screen])

  let content
  if (screen === 'product-cards') content = <ProductCardsScreen onBack={back} />
  else if (screen === 'dates') content = <DatesScreen onBack={back} />
  else if (screen === 'price') content = <PriceScreen onBack={back} />
  else if (screen === 'text') content = <TextScreen onBack={back} />
  else if (screen === 'charcount') content = <CharCountScreen onBack={back} />
  else if (screen === 'textgrab') content = <TextGrabScreen onBack={back} />
  else if (screen === 'tokens') content = <TokensScreen onBack={back} />
  else if (screen === 'cleanup') content = <CleanupScreen onBack={back} />
  else if (screen === 'imagediet') content = <ImageDietScreen onBack={back} />
  else if (screen === 'longtext') content = <LongTextScreen onBack={back} />
  else if (screen === 'detached') content = <DetachedScreen onBack={back} onConnect={openConnections} />
  else if (screen === 'quarantine') content = <QuarantineScreen onBack={back} onConnect={openConnections} />
  else if (screen === 'tailor') content = <TailorScreen onBack={back} />
  else if (screen === 'preflight')
    content = (
      <PreflightScreen
        returnedFrom={preflightTool}
        onOpen={(tool) => {
          setPreflightTool(tool)
          go(tool, 'forward')
        }}
        onBack={back}
      />
    )
  else if (screen === 'notifications')
    content = (
      <NotificationsScreen
        result={notifications}
        replies={myReplies}
        onReadReply={(id) => {
          // Hemen okundu say (nokta söner, sayaç düşer); kayıt arkada.
          setMyReplies((list) => list.map((r) => (r.id === id ? { ...r, read_at: new Date().toISOString() } : r)))
          emit<MarkReplyReadHandler>('MARK_REPLY_READ', [id])
        }}
        onBack={back}
        onConnect={openConnections}
      />
    )
  else if (screen === 'usage') content = <UsageScreen onBack={back} />
  else if (screen === 'xox')
    content = <XoxScreen scores={xoxScores} onBack={back} match={xoxMatch} onMatch={setXoxMatch} />
  else if (screen === 'feedback-inbox') content = <FeedbackInboxScreen onBack={back} />
  else if (screen === 'comments') content = <CommentsScreen comments={comments} pageId={commentsPage} onBack={back} onConnect={openConnections} />
  else if (screen === 'connections')
    content = (
      <ConnectionsScreen
        connection={notifications?.connection ?? null}
        onBack={() => go(connectionsFrom, 'back')}
        onConnected={() => {
          go('home', 'back')
          setConnectedToast(true)
        }}
      />
    )
  else
    content = (
      <HomeScreen
        summary={summary}
        toolOrder={props.toolOrder}
        onOpen={(id) => {
          setPreflightTool(null)
          go(id, 'forward')
        }}
        refreshing={refreshing}
        onRefresh={() => {
          if (refreshing) return
          startRefresh()
          emit<UiReadyHandler>('UI_READY')
          emit<CheckNotificationsHandler>('CHECK_NOTIFICATIONS')
          emit<GetFileInfoHandler>('GET_FILE_INFO', true)
          emit<CheckCommentsHandler>('CHECK_COMMENTS')
        }}
        fileInfo={fileInfo}
        onConnect={openConnections}
        onNotifications={() => go('notifications', 'forward')}
        notificationCount={notificationCount}
        openComments={comments?.state === 'ok' ? comments.threads.filter((t) => !t.done).length : 0}
        onComments={() => go('comments', 'forward')}
        nudge={nudge === 'shown' || nudge === 'leaving' ? nudge : null}
        onDismissNudge={dismissNudge}
        onUsage={admin ? () => go('usage', 'forward') : undefined}
        onFeedbackInbox={admin ? () => go('feedback-inbox', 'forward') : undefined}
        feedbackUnseen={feedbackUnseen}
        onXox={() => go('xox', 'forward')}
        xoxPoints={xoxScores?.state === 'ok' ? (xoxScores.players.find((p) => p.key === xoxScores.me)?.points ?? null) : null}
      />
    )

  // Geri bildirim ikonu yalnızca araç ekranlarında.
  const isTool = FEATURES.some((f) => f.id === screen)

  return (
    <div class="stage">
      <div key={screen} ref={liveRef} class={`stage__layer${direction ? ` enter-${direction}` : ''}`}>
        <FeedbackContext.Provider value={isTool && supabaseOn() ? () => setFeedbackFor(screen as FeatureId) : null}>{content}</FeedbackContext.Provider>
      </div>
      <div ref={ghostHostRef} class="stage__ghosts" />
      {feedbackFor !== null && (
        <FeedbackSheet feature={feedbackFor} onClose={() => setFeedbackFor(null)} />
      )}
      {xoxInvite !== null && (
        <XoxInvite key={xoxInvite.match} from={xoxInvite.fromName} onAccept={acceptXox} onDecline={declineXox} onExpire={() => setXoxInvite(null)} />
      )}
      {connectedToast && (
        <div class="snackbar snackbar--long t-body-strong" role="status">
          <Icon name="check" size={16} />
          Figma’ya bağlandın
        </div>
      )}
      {splash !== 'off' && <Splash leaving={splash === 'leaving'} />}
    </div>
  )
}

export default render(Plugin)
