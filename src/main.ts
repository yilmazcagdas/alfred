import { supabaseOn } from './data/supabase'
import { emit, on, showUI, type EventHandler } from '@create-figma-plugin/utilities'

import { loadTeamWords } from './data/team-words'
import { flushUsage, loadUsage, logUsage } from './data/usage'
import { loadToolOrder, recordToolUse } from './data/tool-order'
import { flushGames, loadGames, logGame, openMatch, settleOpenMatch } from './data/game'
import {
  flushFeedback,
  loadFeedback,
  loadMyReplies,
  markFeedbackSeen,
  markRepliesRead,
  sendFeedback,
  sendReply,
  setFeedbackStatus,
  unseenFeedback
} from './data/feedback'
import { exportScale, MAX_IMAGES } from './lib/feedback'
import { isAdmin, USE_EVENTS } from './lib/usage'
import { applyDates, scanDates } from './scan/dates'
import { ignoreWord, unignoreWord } from './scan/ignored'
import { applyText, dict as textDictionary, scanText } from './scan/textcheck'
import { collectMeaning } from './scan/meaning'
import { applyTokens, ignoreTokenValue, scanTokens, unignoreTokenValue } from './scan/tokens'
import { applyPrices, scanPrices } from './scan/prices'
import { applyFake, scanFake } from './scan/fakedata'
import { describeCard, fillCards, scanCards } from './scan/cards'
import { loadProducts } from './data/source'
import { registerLongText } from './scan/longtext'
import { scanCleanup } from './scan/cleanup'
import { applyQuarantine, scanQuarantine } from './scan/quarantine'
import { runPreflight } from './scan/preflight'
import { compressImages, estimateImages, markDieted, scanImages, type EncodeRequest } from './scan/imagediet'
import { relinkDetached, scanDetached } from './scan/detached'
import { applyTailor, scanTailor } from './scan/tailor'
import { applyTextStyles } from './scan/typography'
import { finishOcr } from './lib/ocr-fix'
import { visibleImageRect } from './lib/ocr-crop'
import { setUserScopeProvider } from './scan/text'
import { fullSummary, quickSummary } from './selection'
import { backgroundJob, Cancelled, ignoreCancelled, latestOnly } from './scan/work'
import { checkNotifications } from './notify/check'
import { clearToken, saveToken } from './notify/folders'
import { loadFileInfo } from './notify/file-info'
import { loadComments, replyDone, stopsReplying } from './notify/comments'
import { pinTarget } from './lib/comments'
import type {
  CardDescribedHandler,
  CardsFilledHandler,
  CardsResultHandler,
  DescribeCardHandler,
  FakeResultHandler,
  FillCardsHandler,
  LoadProductsHandler,
  ProductsLoadedHandler,
  ScanCardsHandler,
  ScanFakeHandler,
  ApplyTailorHandler,
  ScanTailorHandler,
  TailorAppliedHandler,
  TailorProgressHandler,
  TailorResultHandler,
  CleanupDeleteResult,
  ScanCleanupHandler,
  DeleteCleanupHandler,
  CleanupDeletedHandler,
  SelectCleanupHandler,
  CleanupProgressHandler,
  CompressImagesHandler,
  ImageDietDoneHandler,
  ImagesPlacedHandler,
  PlaceImagesHandler,
  ImageDietedHandler,
  ImageEncodedHandler,
  ImagesProgressHandler,
  ImagesResultHandler,
  ImageToEncodeHandler,
  ScanImagesHandler,
  StopImagesHandler,
  CleanupResultHandler,
  ScanQuarantineHandler,
  QuarantineProgressHandler,
  QuarantineResultHandler,
  ApplyQuarantineHandler,
  QuarantineAppliedHandler,
  ScanDetachedHandler,
  DetachedProgressHandler,
  DetachedResultHandler,
  RelinkDetachedHandler,
  DetachedRelinkedHandler,
  ApplyPricesHandler,
  PricesAppliedHandler,
  PricesResultHandler,
  ScanPricesHandler,
  ScanPreflightHandler,
  StopPreflightHandler,
  PreflightProgressHandler,
  PreflightStepHandler,
  PreflightDoneHandler,
  FinishOcrHandler,
  OcrFinishedHandler,
  GetSelectedTextHandler,
  GetSelectedImageHandler,
  SelectedImageHandler,
  SelectedTextHandler,
  CheckNotificationsHandler,
  ClearFigmaTokenHandler,
  FigmaTokenSavedHandler,
  SaveFigmaTokenHandler,
  GoToCoverHandler,
  CheckLibrariesHandler,
  CheckCommentsHandler,
  FocusCommentHandler,
  CommentsPageHandler,
  CommentsResultHandler,
  ReplyCommentsHandler,
  CommentRepliedHandler,
  LibrariesResultHandler,
  LibrariesProgressHandler,
  LibraryUpdatesHandler,
  ResolveLibraryDetailsHandler,
  LibraryDetailsHandler,
  SelectLibraryComponentHandler,
  NotificationsResultHandler,
  OpenUrlHandler,
  SetThumbnailHandler,
  ThumbnailSetHandler,
  ApplyDatesHandler,
  DatesAppliedHandler,
  DatesResultHandler,
  FocusNodeHandler,
  FocusNodesHandler,
  ScanDatesHandler,
  IgnoreWordHandler,
  ScanTextHandler,
  UnignoreWordHandler,
  TextProgressHandler,
  TextResultHandler,
  ApplyTextHandler,
  TextAppliedHandler,
  CollectMeaningHandler,
  MeaningScreensHandler,
  ScopeChangedHandler,
  ScreenChangedHandler,
  SelectionChangedHandler,
  UiReadyHandler,
  AdminHandler,
  ScreenOpenedHandler,
  GetUsageHandler,
  UsageResultHandler,
  XoxResultHandler,
  GetXoxScoresHandler,
  XoxScoresHandler,
  XoxMatchOpenHandler,
  XoxMeHandler,
  ExportFeedbackSelectionHandler,
  FeedbackSelectionHandler,
  FeedbackShot,
  SendFeedbackHandler,
  FeedbackSentHandler,
  GetFeedbackHandler,
  FeedbackListHandler,
  SetFeedbackStatusHandler,
  FeedbackStatusSetHandler,
  FeedbackUnseenHandler,
  GetMyRepliesHandler,
  MyRepliesHandler,
  MarkReplyReadHandler,
  SendReplyHandler,
  ReplySentHandler,
  GetFileInfoHandler,
  FileInfoHandler,
  ScanTokensHandler,
  TokensProgressHandler,
  TokensResultHandler,
  ApplyTokensHandler,
  IgnoreTokenValueHandler,
  UnignoreTokenValueHandler,
  TokensAppliedHandler
} from './types'

/** UI'daki ekran geçiş animasyonunun süresi (ui.tsx TRANSITION_MS ile aynı). */
const TRANSITION_MS = 420

export default async function () {
  // Gizli instance katmanlarını taramalarda hiç görme (hem hız hem doğruluk).
  figma.skipInvisibleInstanceChildren = true

  // Pencere 400×920 sabit: ana ekrandaki 6 aracın hepsi kaydırmadan görünür. themeColors: Figma temasına göre html'e figma-light / figma-dark sınıfı eklenir.
  // Ana ekrandaki araç sırası kişiye göre (src/data/tool-order.ts); pencere açılmadan bilinir, oturum boyu sabit.
  const toolOrder = await loadToolOrder()
  showUI({ width: 400, height: 920, title: 'Alfred', themeColors: true }, { toolOrder })

  // Uzun metin testi: kendi olaylarını bağlar, kalmış test kopyalarını temizler (src/scan/longtext.ts).
  registerLongText()

  // Seçim özeti iki aşamalı:
  // 1) Hafif özet (seçimin kendisi + ataları) hemen gider: seçim kartı ve Akışları diz anında güncellenir.
  // 2) Sayılar (metin, tarih, kart) kısa bir beklemeden sonra parça parça hesaplanır; arada Figma'ya sıra verilir,
  //    yeni seçim gelirse eski hesap iptal olur. Seçim yoksa sayfa hiç taranmaz (araç açılınca taranır).
  // Detay ekranı açıkken özet hesaplanmaz: ekran zaten kendi taramasını yapıyor. Ana ekrana dönünce yenilenir.
  const summaryJobs = latestOnly()
  let homeVisible = true
  let summaryStale = false
  let quickTimer: number | undefined
  let fullTimer: number | undefined
  const stopSummary = () => {
    clearTimeout(quickTimer)
    clearTimeout(fullTimer)
    summaryJobs.cancel()
  }
  /** fullDelay: sayıları hesaplamadan önce beklenen süre (ekran geçiş animasyonu takılmasın diye). */
  const pushSummary = (fullDelay: number) => {
    stopSummary()
    summaryStale = false
    // Fare ile alan seçerken selectionchange art arda gelir; bir karelik bekleme bunları birleştirir.
    quickTimer = setTimeout(() => {
      const quick = quickSummary()
      emit<SelectionChangedHandler>('SELECTION_CHANGED', quick)
      if (!quick.pending) return
      fullTimer = setTimeout(() => {
        const job = summaryJobs.start()
        fullSummary(job)
          .then((full) => {
            if (!job.cancelled) emit<SelectionChangedHandler>('SELECTION_CHANGED', full)
          })
          .catch(ignoreCancelled)
      }, fullDelay)
    }, 16)
  }

  on<UiReadyHandler>('UI_READY', () => pushSummary(0))

  // Kullanım istatistikleri (src/data/usage.ts): açılışta kuyrukta kalanlar gider; istatistik ekranı yalnızca adminde.
  flushUsage()
  on<UiReadyHandler>('UI_READY', () => {
    let name: string | null = null
    try {
      name = figma.currentUser?.name ?? null
    } catch {
      // currentuser izni yoksa admin değil
    }
    // Kullanım ve gelen kutusu Supabase'den okur; bağlı değilse yönetici ekranları da yok.
    const admin = supabaseOn() && isAdmin(name)
    emit<AdminHandler>('ADMIN', admin)
    if (admin) void unseenFeedback().then((n) => emit<FeedbackUnseenHandler>('FEEDBACK_UNSEEN', n))
  })
  // Kullanım = araçta iş yapmak, açmak değil. Bir ziyarette her araç en fazla 1 kez
  // sayılır (obfedes'te 20 Düzelt = 1 kullanım). Ziyaret ana ekrandan bir ekrana girişle başlar.
  let usedThisVisit = new Set<string>()
  const markUsed = (feature: string) => {
    if (usedThisVisit.has(feature)) return
    usedThisVisit.add(feature)
    logUsage(feature)
    recordToolUse(feature)
  }
  on<ScreenOpenedHandler>('SCREEN_OPENED', () => {
    usedThisVisit = new Set()
  })
  for (const [event, feature] of USE_EVENTS) on<EventHandler>(event, () => markUsed(feature))
  on<GetUsageHandler>('GET_USAGE', async (sinceDays) => {
    emit<UsageResultHandler>('USAGE_RESULT', await loadUsage(sinceDays))
  })

  // XOX (src/data/game.ts): biten oyun kaydedilir, ardından güncel sıralama döner. Araç kullanımı sayılmaz.
  flushGames()
  // Canlı maç ortasında kapanmış Alfred: o maç mağlubiyet.
  void settleOpenMatch()
  on<XoxResultHandler>('XOX_RESULT', async (result, moves, opponent) => {
    await logGame(result, moves, opponent)
    emit<XoxScoresHandler>('XOX_SCORES', await loadGames(null), null)
  })
  on<XoxMatchOpenHandler>('XOX_MATCH_OPEN', openMatch)
  on<UiReadyHandler>('UI_READY', () => {
    let me: { id: string; name: string } | null = null
    try {
      const u = figma.currentUser
      if (u?.id) me = { id: u.id, name: u.name }
    } catch {
      // currentuser izni yoksa canlı oyun yok
    }
    emit<XoxMeHandler>('XOX_ME', me)
  })
  on<GetXoxScoresHandler>('GET_XOX_SCORES', async (sinceDays) => {
    emit<XoxScoresHandler>('XOX_SCORES', await loadGames(sinceDays), sinceDays)
  })

  // Geri bildirim (src/data/feedback.ts): gönderilemeyenler açılışta gider; seçimin görüntüsü sayfa açılınca alınır.
  flushFeedback()
  on<ExportFeedbackSelectionHandler>('EXPORT_FEEDBACK_SELECTION', async () => {
    const shots: FeedbackShot[] = []
    for (const node of figma.currentPage.selection.slice(0, MAX_IMAGES)) {
      if (!('exportAsync' in node) || !('width' in node)) continue
      try {
        const scale = exportScale(node.width, node.height)
        const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale } })
        shots.push({ nodeId: node.id, name: node.name, bytes })
      } catch {
        // Dışa aktarılamayan düğüm (boş, çok büyük) atlanır.
      }
    }
    emit<FeedbackSelectionHandler>('FEEDBACK_SELECTION', shots)
  })
  on<SendFeedbackHandler>('SEND_FEEDBACK', async (draft) => {
    emit<FeedbackSentHandler>('FEEDBACK_SENT', await sendFeedback(draft))
  })
  on<GetFeedbackHandler>('GET_FEEDBACK', async () => {
    const result = await loadFeedback()
    emit<FeedbackListHandler>('FEEDBACK_LIST', result)
    if (result.state === 'ok') {
      await markFeedbackSeen(result.rows)
      emit<FeedbackUnseenHandler>('FEEDBACK_UNSEEN', 0)
    }
  })
  on<SetFeedbackStatusHandler>('SET_FEEDBACK_STATUS', async (id, status) => {
    emit<FeedbackStatusSetHandler>('FEEDBACK_STATUS_SET', id, status, await setFeedbackStatus(id, status))
  })
  // Cevaplar: admin gelen kutusundan yazar, gönderen Bildirimler'de okur. Kullanım sayılmaz.
  const pushMyReplies = async () => emit<MyRepliesHandler>('MY_REPLIES', await loadMyReplies())
  on<UiReadyHandler>('UI_READY', () => void pushMyReplies())
  on<GetMyRepliesHandler>('GET_MY_REPLIES', () => void pushMyReplies())
  on<MarkReplyReadHandler>('MARK_REPLY_READ', (ids) => void markRepliesRead(ids))
  on<SendReplyHandler>('SEND_REPLY', async (feedbackId, message) => {
    emit<ReplySentHandler>('REPLY_SENT', feedbackId, await sendReply(feedbackId, message))
  })
  on<ScreenChangedHandler>('SCREEN_CHANGED', (screen) => {
    homeVisible = screen === 'home'
    if (!homeVisible) {
      // Yarım kalan hesap iptal olur; dönüşte baştan hesaplanır.
      stopSummary()
      summaryStale = true
      return
    }
    // Ana ekran animasyonla gelirken ağır iş yapma.
    if (summaryStale) pushSummary(TRANSITION_MS)
  })

  // SCOPE_CHANGED yalnızca kullanıcının kendi seçim/sayfa değişikliğinde gider (güncelleme sonrası gitmez),
  // açık detay ekranı buna bakıp yeniden tarar.
  // "Kanvasta göster" başka sayfaya geçerse bu kullanıcının kendi değişikliği sayılmaz.
  let focusing = false
  // Alfred'in kendi seçtiği katmanlar ("Seç") kapsam değişikliği sayılmaz: açık ekran yeniden taramaz.
  // Kullanıcı o seçimden taramanın kapsamına geri dönerse (ör. Esc ile seçimi kaldırırsa) de sessiz kalır.
  const selectionKey = () => figma.currentPage.id + ':' + figma.currentPage.selection.map((n) => n.id).sort().join(',')
  let userScope = selectionKey()
  let focusKey: string | null = null
  // Kullanıcının kendi seçimi (düğüm referansları; sayfa değişse de geçerli). Alfred'in seçimi sürerken taramalar buna bakar.
  let userPage = figma.currentPage
  let userSelection: readonly SceneNode[] = figma.currentPage.selection
  setUserScopeProvider(() => {
    if (focusKey === null || selectionKey() !== focusKey) return null
    const alive = userSelection.filter((n) => !n.removed)
    if (alive.length > 0) return { kind: 'selection', roots: alive }
    return userPage.removed ? null : { kind: 'page', roots: userPage.children }
  })
  const onScopeChange = () => {
    const hasSelection = figma.currentPage.selection.length > 0
    const key = selectionKey()
    const silent = focusing || key === focusKey || (focusKey !== null && key === userScope)
    if (!silent) {
      userScope = key
      focusKey = null
      userPage = figma.currentPage
      userSelection = figma.currentPage.selection
      emit<ScopeChangedHandler>('SCOPE_CHANGED', hasSelection)
    }
    if (homeVisible) pushSummary(120)
    else {
      stopSummary()
      summaryStale = true
    }
  }
  figma.on('selectionchange', onScopeChange)
  figma.on('currentpagechange', onScopeChange)

  /** Katmanları seçer ve kanvasta gösterir; açık detay ekranı bunu kendi seçimi saymaz. */
  const selectSilently = (nodes: SceneNode[]) => {
    figma.currentPage.selection = nodes
    focusKey = selectionKey()
    figma.viewport.scrollAndZoomIntoView(nodes)
  }

  // Detay taramaları: yalnızca son istenen biter, eskisi yarıda bırakılır.
  const datesJobs = latestOnly()
  on<ScanDatesHandler>('SCAN_DATES', () => {
    const job = datesJobs.start()
    scanDates(job)
      .then((result) => {
        if (!job.cancelled) emit<DatesResultHandler>('DATES_RESULT', result)
      })
      .catch(ignoreCancelled)
  })

  on<ApplyDatesHandler>('APPLY_DATES', async (edits) => {
    const result = await applyDates(edits)
    emit<DatesAppliedHandler>('DATES_APPLIED', result)
    summaryStale = true
  })

  // Metin: Tarihler'le aynı kalıp (yalnızca son tarama biter, uygulama tek geri alma adımı).
  const textJobs = latestOnly()
  on<ScanTextHandler>('SCAN_TEXT', () => {
    const job = textJobs.start()
    scanText(job, (text) => {
      if (!job.cancelled) emit<TextProgressHandler>('TEXT_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<TextResultHandler>('TEXT_RESULT', result)
      })
      .catch(ignoreCancelled)
  })

  // obfedes · İkinci göz: metinleri ekran ekran toplar; Claude'a istek UI tarafında (src/ui/meaning-client.ts).
  const meaningJobs = latestOnly()
  on<CollectMeaningHandler>('COLLECT_MEANING', () => {
    const job = meaningJobs.start()
    collectMeaning(job)
      .then((screens) => {
        if (!job.cancelled) emit<MeaningScreensHandler>('MEANING_SCREENS', screens)
      })
      .catch(ignoreCancelled)
  })

  // Ekip sözlüğü açılışta arka planda iner; Metin'in ilk taraması ağı beklemesin.
  setTimeout(() => void loadTeamWords(), 500)

  on<IgnoreWordHandler>('IGNORE_WORD', (key) => {
    ignoreWord(key).catch((error) => console.error('Alfred: kelime yok sayılamadı', error))
  })
  on<UnignoreWordHandler>('UNIGNORE_WORD', async (key) => {
    await unignoreWord(key).catch((error) => console.error('Alfred: yok sayma geri alınamadı', error))
    const job = textJobs.start()
    scanText(job, (text) => {
      if (!job.cancelled) emit<TextProgressHandler>('TEXT_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<TextResultHandler>('TEXT_RESULT', result)
      })
      .catch(ignoreCancelled)
  })

  on<ApplyTextHandler>('APPLY_TEXT', async (edits) => {
    const result = await applyText(edits)
    emit<TextAppliedHandler>('TEXT_APPLIED', result)
    summaryStale = true
  })

  // Sihirli Sayı Bulucu: Metin'le aynı kalıp. sistem token'ları oturumda bir kez canlı okunur.
  const tokenJobs = latestOnly()
  on<ScanTokensHandler>('SCAN_TOKENS', () => {
    const job = tokenJobs.start()
    scanTokens(job, (text) => {
      if (!job.cancelled) emit<TokensProgressHandler>('TOKENS_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<TokensResultHandler>('TOKENS_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: token taraması', error)
        emit<TokensResultHandler>('TOKENS_RESULT', {
          scope: 'page',
          scannedNodeCount: 0,
          findings: [],
          typography: [],
          libraryError: `Tarama yarıda kaldı (${String(error)}).`,
          tokenCount: 0
        })
      })
  })
  on<IgnoreTokenValueHandler>('IGNORE_TOKEN_VALUE', (nodeId, fields, value) => {
    void ignoreTokenValue(nodeId, fields, value)
  })
  on<UnignoreTokenValueHandler>('UNIGNORE_TOKEN_VALUE', (nodeId, fields) => {
    void unignoreTokenValue(nodeId, fields)
  })
  on<ApplyTokensHandler>('APPLY_TOKENS', async (edits, texts) => {
    const result = await applyTokens(edits, false)
    // Metin stili seçilmemiş metinler aynı geri alma adımında.
    const styles = await applyTextStyles(texts ?? [])
    result.updated += styles.styled.length
    result.skipped.push(...styles.skipped)
    figma.commitUndo()
    emit<TokensAppliedHandler>('TOKENS_APPLIED', result)
    summaryStale = true
  })

  // Dosya temizliği: salt okuma, yalnızca listeler.
  const cleanupJobs = latestOnly()
  on<ScanCleanupHandler>('SCAN_CLEANUP', () => {
    const job = cleanupJobs.start()
    scanCleanup(job, (text) => {
      if (!job.cancelled) emit<CleanupProgressHandler>('CLEANUP_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<CleanupResultHandler>('CLEANUP_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: dosya temizliği', error)
        emit<CleanupResultHandler>('CLEANUP_RESULT', { scope: 'page', scannedNodeCount: 0, findings: [] })
      })
  })

  // Seçilen satırların katmanlarını kanvasta birlikte seçer.
  on<SelectCleanupHandler>('SELECT_CLEANUP', async (ids) => {
    const nodes: SceneNode[] = []
    for (const id of ids) {
      const node = await figma.getNodeByIdAsync(id)
      if (node !== null && 'visible' in node && !node.removed) nodes.push(node as SceneNode)
    }
    if (nodes.length > 0) selectSilently(nodes)
  })
  // Siler; hepsi tek ⌘Z. Silinen katman seçimdeyse seçimden düşürülür ve bu Alfred'in değişikliği sayılır
  // (açık ekran kapsam değişti sanıp yeniden taramasın).
  on<DeleteCleanupHandler>('DELETE_CLEANUP', async (ids) => {
    const result: CleanupDeleteResult = { deleted: [], skipped: [] }
    for (const id of ids) {
      const node = await figma.getNodeByIdAsync(id)
      // Üst katmanla birlikte zaten silinmiş olabilir.
      if (node === null || node.removed) {
        result.deleted.push(id)
        continue
      }
      try {
        ;(node as SceneNode).remove()
        result.deleted.push(id)
      } catch (error) {
        result.skipped.push({ nodeId: id, reason: String(error) })
      }
    }
    figma.commitUndo()
    const alive = figma.currentPage.selection.filter((n) => !n.removed)
    if (alive.length !== figma.currentPage.selection.length) figma.currentPage.selection = alive
    if (focusKey === null) userSelection = alive
    focusKey = selectionKey()
    summaryStale = true
    emit<CleanupDeletedHandler>('CLEANUP_DELETED', result)
  })

  // Karantina: seçimdeki sistem dışı stil, değişken ve bileşen kopyalarını koparır; hepsi tek ⌘Z.
  const quarantineJobs = latestOnly()
  const emptyQuarantine = { styles: 0, variables: 0, modes: 0, instances: 0, nodeIds: [], nestedIds: [], scannedNodeCount: 0 }
  on<ScanQuarantineHandler>('SCAN_QUARANTINE', () => {
    const job = quarantineJobs.start()
    scanQuarantine(job, (text) => {
      if (!job.cancelled) emit<QuarantineProgressHandler>('QUARANTINE_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<QuarantineResultHandler>('QUARANTINE_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: Karantina', error)
        emit<QuarantineResultHandler>('QUARANTINE_RESULT', { scope: 'selection', state: 'error', message: String(error), ...emptyQuarantine })
      })
  })
  on<ApplyQuarantineHandler>('APPLY_QUARANTINE', async (kinds) => {
    quarantineJobs.cancel()
    try {
      const { result, roots } = await applyQuarantine(backgroundJob(), kinds, (text) => emit<QuarantineProgressHandler>('QUARANTINE_PROGRESS', text))
      figma.commitUndo()
      // Seçili kopya detach edildiyse seçim yeni frame'e geçer; bu Alfred'in değişikliği, ekran kapsam değişti sanmasın.
      // Seç ile seçilmiş kopyalar da detach olmuş olabilir: seçimin yeni hâli de Alfred'in, kapsam kullanıcınınki kalır.
      if (roots !== null && roots.length > 0) {
        figma.currentPage.selection = roots
        userSelection = roots
      }
      focusKey = selectionKey()
      summaryStale = true
      emit<QuarantineAppliedHandler>('QUARANTINE_APPLIED', result)
    } catch (error) {
      figma.commitUndo()
      console.error('Alfred: Karantina uygulama', error)
      emit<QuarantineAppliedHandler>('QUARANTINE_APPLIED', { styles: 0, variables: 0, modes: 0, instances: 0, failed: 1, error: String(error) })
    }
  })

  // Fit Görsel: tarama salt okuma; küçültme sırayla, görsel UI'da yeniden yazılır; hepsi tek ⌘Z.
  const imageJobs = latestOnly()
  const pendingEncodes = new Map<number, (bytes: Uint8Array | null) => void>()
  let nextEncodeId = 0
  on<ImageEncodedHandler>('IMAGE_ENCODED', (id, bytes) => {
    pendingEncodes.get(id)?.(bytes)
  })
  const encodeInUi = (request: EncodeRequest) =>
    new Promise<Uint8Array | null>((resolve) => {
      const id = nextEncodeId++
      // UI kapanırsa ya da görsel çözülemezse takılmasın: 30 sn sonra atlanır.
      const timer = setTimeout(() => finish(null), 30_000)
      const finish = (bytes: Uint8Array | null) => {
        clearTimeout(timer)
        pendingEncodes.delete(id)
        resolve(bytes)
      }
      pendingEncodes.set(id, finish)
      emit<ImageToEncodeHandler>('IMAGE_TO_ENCODE', { ...request, id })
    })
  on<ScanImagesHandler>('SCAN_IMAGES', () => {
    const job = imageJobs.start()
    scanImages(job, (text) => {
      if (!job.cancelled) emit<ImagesProgressHandler>('IMAGES_PROGRESS', text)
    })
      .then(async (result) => {
        if (job.cancelled) return
        emit<ImagesResultHandler>('IMAGES_RESULT', result)
        await estimateImages(job, result.findings, encodeInUi)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: Fit Görsel', error)
        emit<ImagesResultHandler>('IMAGES_RESULT', { scope: 'page', findings: [] })
      })
  })
  on<StopImagesHandler>('STOP_IMAGES', () => imageJobs.cancel())
  on<CompressImagesHandler>('COMPRESS_IMAGES', async (findings) => {
    imageJobs.cancel()
    const outcomes = await compressImages(
      findings,
      encodeInUi,
      (outcome) => emit<ImageDietedHandler>('IMAGE_DIETED', outcome)
    )
    figma.commitUndo()
    summaryStale = true
    emit<ImageDietDoneHandler>('IMAGE_DIET_DONE', outcomes)
  })
  // Bilgisayardan bırakılan görseller: görünen alanın ortasına yan yana, kendi piksel boyutunda (Figma'ya sürükleyip
  // bırakmak gibi). Seçim Alfred'in seçimi sayılır, açık ekran yeniden taramaz.
  on<PlaceImagesHandler>('PLACE_IMAGES', (images) => {
    const GAP = 40
    const total = images.reduce((sum, i) => sum + i.width, 0) + GAP * Math.max(0, images.length - 1)
    const tallest = Math.max(0, ...images.map((i) => i.height))
    let x = Math.round(figma.viewport.center.x - total / 2)
    const y = Math.round(figma.viewport.center.y - tallest / 2)
    const placed: SceneNode[] = []
    for (const item of images) {
      try {
        const image = figma.createImage(item.bytes)
        const rect = figma.createRectangle()
        rect.name = item.name
        rect.resize(item.width, item.height)
        rect.fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: image.hash }]
        rect.x = x
        rect.y = y
        markDieted(image.hash)
        placed.push(rect)
        x += item.width + GAP
      } catch (error) {
        console.error('Alfred: Fit Görsel ekleme', error)
      }
    }
    if (placed.length > 0) {
      figma.currentPage.selection = placed
      focusKey = selectionKey()
    }
    figma.commitUndo()
    emit<ImagesPlacedHandler>('IMAGES_PLACED', placed.length)
  })

  // Detach Avcısı: tarama salt okuma; geri bağlama tek ⌘Z.
  const detachedJobs = latestOnly()
  on<ScanDetachedHandler>('SCAN_DETACHED', () => {
    const job = detachedJobs.start()
    scanDetached(job, (text) => {
      if (!job.cancelled) emit<DetachedProgressHandler>('DETACHED_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<DetachedResultHandler>('DETACHED_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: kopuk bileşen taraması', error)
        emit<DetachedResultHandler>('DETACHED_RESULT', {
          scope: 'page',
          scannedNodeCount: 0,
          findings: [],
          surfaces: [],
          values: [],
          valuesError: null,
          typography: [],
          noConnection: false
        })
      })
  })
  on<RelinkDetachedHandler>('RELINK_DETACHED', async (items, texts, values, surfaces) => {
    const { result } = await relinkDetached(items, texts ?? [], values ?? [], surfaces ?? [])
    // Kaldırılan frame seçimdeyse seçimden düşer; Alfred'in değişikliği sayılır (ekran baştan taramasın).
    const alive = figma.currentPage.selection.filter((n) => !n.removed)
    if (alive.length !== figma.currentPage.selection.length) figma.currentPage.selection = alive
    if (focusKey === null) userSelection = alive
    focusKey = selectionKey()
    summaryStale = true
    emit<DetachedRelinkedHandler>('DETACHED_RELINKED', result)
  })

  // Bileşen Terzisi: tarama salt okuma; düzeltmeler tek ⌘Z.
  const tailorJobs = latestOnly()
  on<ScanTailorHandler>('SCAN_TAILOR', () => {
    const job = tailorJobs.start()
    scanTailor(job, (text) => {
      if (!job.cancelled) emit<TailorProgressHandler>('TAILOR_PROGRESS', text)
    })
      .then((result) => {
        if (!job.cancelled) emit<TailorResultHandler>('TAILOR_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: Bileşen Terzisi taraması', error)
        emit<TailorResultHandler>('TAILOR_RESULT', {
          target: null,
          reason: `Tarama yarıda kaldı (${String(error)}).`,
          findings: [],
          tokens: [],
          typography: [],
          tokenError: null,
          vocabularyFallback: false
        })
      })
  })
  on<ApplyTailorHandler>('APPLY_TAILOR', async (targetId, ops, tokens, texts) => {
    const { rootId, ...result } = await applyTailor(targetId, ops, tokens ?? [], texts ?? [])
    figma.commitUndo()
    // Set kalktıysa (tek varyant → bileşen) ya da yeni set kurulduysa onu seç; Alfred'in değişikliği sayılır.
    const root = rootId === null ? null : await figma.getNodeByIdAsync(rootId)
    if (root !== null && 'type' in root && root.type !== 'PAGE' && root.type !== 'DOCUMENT' && rootId !== targetId) {
      figma.currentPage.selection = [root as SceneNode]
      userSelection = [root as SceneNode]
      userPage = figma.currentPage
    }
    focusKey = selectionKey()
    summaryStale = true
    emit<TailorAppliedHandler>('TAILOR_APPLIED', result)
  })

  // Son Kontrol: mevcut taramalar sırayla, kendi işiyle (araç ekranlarının taramalarını iptal etmez).
  const preflightJobs = latestOnly()
  on<ScanPreflightHandler>('SCAN_PREFLIGHT', (tools) => {
    const job = preflightJobs.start()
    runPreflight(job, tools, {
      start: (tool) => emit<PreflightProgressHandler>('PREFLIGHT_PROGRESS', tool, null),
      progress: (tool, text) => emit<PreflightProgressHandler>('PREFLIGHT_PROGRESS', tool, text),
      step: (tool, step) => emit<PreflightStepHandler>('PREFLIGHT_STEP', tool, step)
    })
      .then((scope) => {
        if (!job.cancelled) emit<PreflightDoneHandler>('PREFLIGHT_DONE', scope)
      })
      .catch(ignoreCancelled)
  })
  on<StopPreflightHandler>('STOP_PREFLIGHT', () => preflightJobs.cancel())

  // Fiyat Düzenleyici: Metin'le aynı kalıp.
  const priceJobs = latestOnly()
  on<ScanPricesHandler>('SCAN_PRICES', () => {
    const job = priceJobs.start()
    scanPrices(job)
      .then((result) => {
        if (!job.cancelled) emit<PricesResultHandler>('PRICES_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: fiyat taraması', error)
        emit<PricesResultHandler>('PRICES_RESULT', { scope: 'selection', scannedTextCount: 0, findings: [] })
      })
  })
  on<ApplyPricesHandler>('APPLY_PRICES', async (edits) => {
    const result = await applyPrices(edits)
    emit<PricesAppliedHandler>('PRICES_APPLIED', result)
    summaryStale = true
  })

  // Veri Giriş Uzmanı: ürün kartları + diğer alanlar (ad, telefon, boş görsel…). Yalnızca seçim; hepsi tek ⌘Z.
  on<LoadProductsHandler>('LOAD_PRODUCTS', async (force) => {
    emit<ProductsLoadedHandler>('PRODUCTS_LOADED', await loadProducts(force))
  })

  const fakeJobs = latestOnly()
  on<ScanFakeHandler>('SCAN_FAKE', (seed, category, products) => {
    const job = fakeJobs.start()
    scanFake(job, seed, category, products)
      .then((result) => {
        if (!job.cancelled) emit<FakeResultHandler>('FAKE_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: alan taraması', error)
        emit<FakeResultHandler>('FAKE_RESULT', { scope: 'selection', texts: [], images: [] })
      })
  })

  const cardsJobs = latestOnly()
  on<ScanCardsHandler>('SCAN_CARDS', () => {
    const job = cardsJobs.start()
    scanCards(job)
      .then((result) => {
        if (!job.cancelled) emit<CardsResultHandler>('CARDS_RESULT', result)
      })
      .catch((error) => {
        if (error instanceof Cancelled) return
        console.error('Alfred: kart taraması', error)
        emit<CardsResultHandler>('CARDS_RESULT', { cards: [], unmapped: null })
      })
  })

  on<FillCardsHandler>('FILL_CARDS', async (assignments, edits, images, marks) => {
    // Kart doldurma bir alanın yazısını da değiştirirse nedeni doğru söylensin (elle değişiklik değil).
    const before = new Map<string, string>()
    for (const e of edits) {
      const node = await figma.getNodeByIdAsync(e.nodeId)
      if (node !== null && node.type === 'TEXT') before.set(e.nodeId, node.characters)
    }
    const cards = await fillCards(assignments)
    const changedByCards = new Set<string>()
    for (const [id, text] of Array.from(before.entries())) {
      const node = await figma.getNodeByIdAsync(id)
      if (node !== null && node.type === 'TEXT' && node.characters !== text) changedByCards.add(id)
    }
    // applyFake sonda commitUndo yapar: kartlar ve alanlar tek geri alma adımı.
    const fields = await applyFake(edits, images, marks)
    for (const s of fields.skipped) {
      if (changedByCards.has(s.nodeId)) s.reason = 'Kart doldurulurken bu yazı kartın verisine göre değişti, üstüne yazılmadı.'
      else if (/taramadan sonra değişmiş/.test(s.reason)) s.reason = 'Yazı tarandıktan sonra değişti. Yenile ile yeniden tara.'
    }
    emit<CardsFilledHandler>('CARDS_FILLED', cards, fields)
    summaryStale = true
  })

  on<DescribeCardHandler>('DESCRIBE_CARD', async () => {
    try {
      emit<CardDescribedHandler>('CARD_DESCRIBED', await describeCard())
    } catch (error) {
      emit<CardDescribedHandler>('CARD_DESCRIBED', { error: `Kart okunamadı (${String(error)}).` })
    }
  })

  // Bildirimler: dosya düzeyinde, seçimden bağımsız. Hafif (dosya adı + kapak sayfası).
  const notifyJobs = latestOnly()
  on<CheckNotificationsHandler>('CHECK_NOTIFICATIONS', async () => {
    const job = notifyJobs.start()
    try {
      const result = await checkNotifications()
      if (!job.cancelled) emit<NotificationsResultHandler>('NOTIFICATIONS_RESULT', result)
    } catch (error) {
      console.error('Alfred: bildirim kontrolü', error)
    }
  })

  // Açık yorumlar: Bildirimler açılınca, yenileyle ve odak dönüşünde tek hafif REST isteği (önbellek yok).
  const commentJobs = latestOnly()
  on<CheckCommentsHandler>('CHECK_COMMENTS', async () => {
    const job = commentJobs.start()
    const result = await loadComments(figma.currentUser?.name ?? null)
    if (job.cancelled) return
    // "Bu sayfa" ayrımı: REST sayfa vermez; bağlı katmanın sayfası Plugin API'den (aynı katman bir kez sorulur).
    const pageOf = new Map<string, string | null>()
    for (const t of result.threads) {
      if (t.nodeId === null) continue
      if (!pageOf.has(t.nodeId)) {
        let n: BaseNode | null = await figma.getNodeByIdAsync(t.nodeId).catch(() => null)
        while (n !== null && n.type !== 'PAGE') n = n.parent
        pageOf.set(t.nodeId, n === null ? null : n.id)
      }
      t.pageId = pageOf.get(t.nodeId) ?? null
    }
    if (job.cancelled) return
    emit<CommentsPageHandler>('COMMENTS_PAGE', figma.currentPage.id)
    emit<CommentsResultHandler>('COMMENTS_RESULT', result)
  })
  figma.on('currentpagechange', () => emit<CommentsPageHandler>('COMMENTS_PAGE', figma.currentPage.id))
  // "✅ Düzeltildi" yanıtı: sırayla (istek sınırı); izin yoksa ya da sınıra takılınca kalanlara aynı hata yazılır.
  on<ReplyCommentsHandler>('REPLY_COMMENTS', async (ids) => {
    for (let i = 0; i < ids.length; i++) {
      const r = await replyDone(ids[i])
      emit<CommentRepliedHandler>('COMMENT_REPLIED', r)
      if (stopsReplying(r)) {
        for (const rest of ids.slice(i + 1)) emit<CommentRepliedHandler>('COMMENT_REPLIED', { ...r, id: rest })
        break
      }
    }
  })

  const runNotifications = async () => {
    const job = notifyJobs.start()
    const result = await checkNotifications()
    if (!job.cancelled) emit<NotificationsResultHandler>('NOTIFICATIONS_RESULT', result)
  }

  on<SaveFigmaTokenHandler>('SAVE_FIGMA_TOKEN', async (token) => {
    const error = await saveToken(token)
    emit<FigmaTokenSavedHandler>('FIGMA_TOKEN_SAVED', error)
    if (error === null) {
      runFileInfo(true)
      await runNotifications()
    }
  })

  on<ClearFigmaTokenHandler>('CLEAR_FIGMA_TOKEN', async () => {
    await clearToken()
    runFileInfo(true)
    await runNotifications()
  })

  on<OpenUrlHandler>('OPEN_URL', (url) => figma.openExternal(url))

  // Dosya kartı: UI açılınca ve yenilemede ister. Yalnızca ağ; Figma'yı bekletmez.
  const fileInfoJobs = latestOnly()
  const runFileInfo = (force: boolean) => {
    const job = fileInfoJobs.start()
    loadFileInfo(
      (info) => {
        if (!job.cancelled) emit<FileInfoHandler>('FILE_INFO', info)
      },
      () => job.cancelled,
      force
    ).catch((error) => {
      console.error('Alfred: dosya bilgisi', error)
      if (!job.cancelled) emit<FileInfoHandler>('FILE_INFO', { state: 'error', message: 'Dosya bilgisi okunamadı.' })
    })
  }
  on<GetFileInfoHandler>('GET_FILE_INFO', runFileInfo)

  // Karakter sayacı: yalnızca doğrudan seçilen metin katmanları (frame seçiliyse içindeki metinler toplanmaz).
  on<GetSelectedTextHandler>('GET_SELECTED_TEXT', () => {
    const texts = figma.currentPage.selection.filter((n): n is TextNode => n.type === 'TEXT')
    // Karakter Sayacı'nın işi sayım göstermek: metin seçiliyken açık olması kullanım sayılır.
    if (texts.length > 0) markUsed('charcount')
    emit<SelectedTextHandler>('SELECTED_TEXT', texts.length === 0 ? null : texts.map((t) => t.characters).join('\n'))
  })

  // Metin yakala: doğrudan seçilen ilk görünür görsel dolgulu katman. Baytlar yalnızca istenince gönderilir
  // (seçim değiştikçe yalnızca "görsel var mı" sorulur; dev görseli boşuna taşımayalım).
  on<GetSelectedImageHandler>('GET_SELECTED_IMAGE', async (withBytes) => {
    for (const node of figma.currentPage.selection) {
      if (!('fills' in node) || node.fills === figma.mixed) continue
      const paint = [...node.fills].reverse().find((p): p is ImagePaint => p.type === 'IMAGE' && p.visible !== false && p.imageHash !== null)
      if (paint === undefined) continue
      if (!withBytes) return emit<SelectedImageHandler>('SELECTED_IMAGE', { name: node.name, bytes: null, region: null })
      const image = figma.getImageByHash(paint.imageHash as string)
      if (image === null) return emit<SelectedImageHandler>('SELECTED_IMAGE', null)
      const [bytes, size] = await Promise.all([image.getBytesAsync(), image.getSizeAsync()])
      // Kanvasta görünen kesit okunur (Crop / Fill'de taşan kenarlar görünmez).
      const region = 'width' in node ? visibleImageRect(paint, node.width, node.height, size.width, size.height) : null
      return emit<SelectedImageHandler>('SELECTED_IMAGE', { name: node.name, bytes, region })
    }
    emit<SelectedImageHandler>('SELECTED_IMAGE', null)
  })

  // Metin yakala: şüpheli logo parçalarını sözlükle ayıkla, eksik Türkçe harfleri tamamla.
  on<FinishOcrHandler>('FINISH_OCR', (id, lines) => {
    emit<OcrFinishedHandler>('OCR_FINISHED', id, finishOcr(lines, textDictionary()))
  })

  on<FocusNodeHandler>('FOCUS_NODE', async (nodeId) => {
    const node = await figma.getNodeByIdAsync(nodeId)
    if (node === null || !('visible' in node)) return
    // Başka sayfadaysa oraya geç (dynamic-page'de async).
    let page: BaseNode | null = node
    while (page !== null && page.type !== 'PAGE') page = page.parent
    if (page !== null && page.id !== figma.currentPage.id) {
      focusing = true
      try {
        await figma.setCurrentPageAsync(page as PageNode)
      } finally {
        focusing = false
      }
    }
    selectSilently([node as SceneNode])
  })
  // Açık Yorumlar · Seç: Plugin API yorumu göremez/seçemez. Figma yorumu çoğunlukla section'a bağlar; iğnenin
  // noktasındaki en derin anlamlı katman seçilir ve görünüm iğneye ortalanır (yakınlık en fazla %100).
  on<FocusCommentHandler>('FOCUS_COMMENT', async (nodeId, pin) => {
    const node = await figma.getNodeByIdAsync(nodeId)
    if (node === null || !('visible' in node)) return
    let page: BaseNode | null = node
    while (page !== null && page.type !== 'PAGE') page = page.parent
    if (page !== null && page.id !== figma.currentPage.id) {
      focusing = true
      try {
        await figma.setCurrentPageAsync(page as PageNode)
      } finally {
        focusing = false
      }
    }
    const scene = node as SceneNode
    const box = scene.absoluteBoundingBox
    if (pin === null || box === null) {
      selectSilently([scene])
      return
    }
    const point = { x: box.x + pin.x, y: box.y + pin.y }
    const target = pinTarget(scene, point)
    console.log('Alfred: yorum Seç', { nodeId, pin, point, target: `${target.type} · ${target.name}` })
    selectSilently([target])
    if (figma.viewport.zoom > 1) figma.viewport.zoom = 1
    figma.viewport.center = point
  })
  // Grup kartındaki Seç: gruptaki tüm katmanlar (taranan alan tek sayfada).
  on<FocusNodesHandler>('FOCUS_NODES', async (ids) => {
    const nodes: SceneNode[] = []
    for (const id of ids) {
      const node = await figma.getNodeByIdAsync(id)
      if (node !== null && 'visible' in node) nodes.push(node as SceneNode)
    }
    const here = nodes.filter((n) => {
      let p: BaseNode | null = n
      while (p !== null && p.type !== 'PAGE') p = p.parent
      return p !== null && p.id === figma.currentPage.id
    })
    if (here.length > 0) selectSilently(here)
  })
}
