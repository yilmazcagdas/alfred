import type { FindingKind } from './lib/token-groups'
import type { OcrLine } from './lib/ocr'
import type { CropRect } from './lib/ocr-crop'
import type { EventHandler } from '@create-figma-plugin/utilities'

import type { DateMatch } from './lib/dates'
import type { TextIssueKind } from './lib/text-rules'
import type { TailorFinding, TailorOp } from './lib/component-tailor'
import type { PreflightStep, PreflightTool } from './lib/preflight'
import type { QuarantineKind } from './lib/quarantine'

/** Seçimin nerede olduğu. Her liste tekrarsız, kanvastaki seçim sırasıyla. */
export interface SelectionContext {
  /** Seçilen section'lar ve seçilen ekran/katmanların içinde durduğu en yakın section */
  sections: string[]
  /** Seçilen ekranlar ve seçilen katmanların içinde durduğu ekran (sayfanın ya da section'ın doğrudan çocuğu olan FRAME) */
  screens: string[]
  /** Aynı konumda duran bileşen kopyaları (INSTANCE); ekran sayılmaz */
  components: string[]
  /** Aynı konumda duran ana bileşenler ve varyant setleri */
  mainComponents: string[]
  /** Ne section ne ekran/bileşen olan seçili düğümler (bunların içindeki parçalar) */
  layers: string[]
}

export interface SelectionSummary {
  /** Seçim yoksa null */
  context: SelectionContext | null
  pageName: string
  selectedCount: number
  /**
   * Sayılar (metin, tarih, kart) henüz hesaplanmadı. Seçim değişince önce bu hafif özet gider,
   * sayılar parça parça hesaplanıp ardından gelir. Seçim yoksa hep false (sayfa taranmaz).
   */
  pending: boolean
  /** Seçimde ya da seçimin atalarında bulunan Product Card instance'ları */
  productCardCount: number
  /** Seçimdeki görünür TEXT katmanı (instance içleri dahil). Seçim yoksa 0: sayfa araç açılınca taranır. */
  textLayerCount: number
  /** Kapsamdaki geçmişte kalmış tarih sayısı (ana ekrandaki Tarihler sayacı) */
  pastDateCount: number
  /** Kapsamdaki tüm tarihler (geçmiş ya da değil). 0 ise seçimde Tarihler kapalı. */
  dateCount: number
  /** Seçimin bir parçası bileşen içinde mi (ata INSTANCE ya da id `I` ile başlıyor) */
  isComponentPart: boolean
  /** Akışları diz için uygun mu: seçim yok, ya da yalnızca SECTION / section'ın doğrudan çocuğu olan frame'ler */
  flowsAllowed: boolean
  /** Bileşen Terzisi: seçim tek bir yerel bileşen / varyant seti (ya da onun bir parçası), veya `/` adlı tekil bileşenler */
  tailorTarget: boolean  /** Açık dosya sistem kütüphanelerinden biri (sistem, bileşen kütüphanesi, yardımcı kütüphane): Karantina orada çalışmaz */
  libraryFile?: boolean
}

export interface DateFinding {
  /** `nodeId:start` */
  id: string
  nodeId: string
  title: string
  location: string
  /** İçinde durduğu ekran. Sıralı modlarda dizi her ekranda yeniden başlar. Ekran dışındaysa null. */
  screenId: string | null
  /** Tarama anındaki metnin tamamı; uygularken değişmiş mi diye bakılır */
  characters: string
  match: DateMatch
}

export interface DatesScanResult {
  todayIso: string
  /** "Seçtiğin alanda" ya da "Bu sayfada" */
  scope: 'selection' | 'page'
  scannedTextCount: number
  findings: DateFinding[]
}

export interface DateEdit {
  nodeId: string
  expected: string
  replacements: { start: number; end: number; text: string }[]
}

export interface DatesApplyResult {
  updatedDates: number
  updatedLayers: number
  skipped: { nodeId: string; title: string; reason: string }[]
}

export interface UiReadyHandler extends EventHandler {
  name: 'UI_READY'
  handler: () => void
}

/** UI hangi ekranda. Detay ekranı açıkken main ana ekran özetini hesaplamaz (çift iş olmasın). */
export interface ScreenChangedHandler extends EventHandler {
  name: 'SCREEN_CHANGED'
  handler: (screen: 'home' | 'detail') => void
}

export interface SelectionChangedHandler extends EventHandler {
  name: 'SELECTION_CHANGED'
  handler: (summary: SelectionSummary) => void
}

/** Kullanıcı kanvasta seçimi ya da sayfayı değiştirdi. Açık detay ekranı kendi taramasını yeniler. */
export interface ScopeChangedHandler extends EventHandler {
  name: 'SCOPE_CHANGED'
  /** hasSelection false: seçim kaldırıldı (ya da yeni sayfada seçim yok). Detay ekranı ana ekrana döner. */
  handler: (hasSelection: boolean) => void
}

export interface ScanDatesHandler extends EventHandler {
  name: 'SCAN_DATES'
  handler: () => void
}

export interface DatesResultHandler extends EventHandler {
  name: 'DATES_RESULT'
  handler: (result: DatesScanResult) => void
}

export interface ApplyDatesHandler extends EventHandler {
  name: 'APPLY_DATES'
  handler: (edits: DateEdit[]) => void
}

export interface DatesAppliedHandler extends EventHandler {
  name: 'DATES_APPLIED'
  handler: (result: DatesApplyResult) => void
}

/** Karakter sayacı: seçimdeki metin katmanlarının metni (seçimde metin katmanı yoksa null). */
export interface GetSelectedTextHandler extends EventHandler {
  name: 'GET_SELECTED_TEXT'
  handler: () => void
}
export interface SelectedTextHandler extends EventHandler {
  name: 'SELECTED_TEXT'
  handler: (text: string | null) => void
}

/** Metin yakala: seçimdeki ilk görsel dolgulu katman. `withBytes` false ise yalnızca var mı diye sorulur. */
export interface GetSelectedImageHandler extends EventHandler {
  name: 'GET_SELECTED_IMAGE'
  handler: (withBytes: boolean) => void
}
export interface SelectedImage {
  name: string
  bytes: Uint8Array | null
  /** Kanvasta görünen kesit (Crop / Fill); tamamı görünüyorsa null. */
  region: CropRect | null
}
export interface SelectedImageHandler extends EventHandler {
  name: 'SELECTED_IMAGE'
  handler: (image: SelectedImage | null) => void
}

/** Metin yakala: UI'da okunan satırlar main'de sözlükle temizlenir (`finishOcr`). */
export interface FinishOcrHandler extends EventHandler {
  name: 'FINISH_OCR'
  handler: (id: number, lines: OcrLine[]) => void
}
export interface OcrFinishedHandler extends EventHandler {
  name: 'OCR_FINISHED'
  handler: (id: number, text: string) => void
}

export interface FocusNodeHandler extends EventHandler {
  name: 'FOCUS_NODE'
  handler: (nodeId: string) => void
}
/** Açık Yorumlar · Seç: yorum iğnesinin altındaki katmanı seçer ve iğneye yakınlaşır (pin: node_offset). */
export interface FocusCommentHandler extends EventHandler {
  name: 'FOCUS_COMMENT'
  handler: (nodeId: string, pin: { x: number; y: number } | null) => void
}
/** Birden çok katmanı birlikte seçer (grup kartındaki Seç). */
export interface FocusNodesHandler extends EventHandler {
  name: 'FOCUS_NODES'
  handler: (nodeIds: string[]) => void
}

// ---------- Metin ----------

export interface TextFinding {
  /** `nodeId:start` */
  id: string
  nodeId: string
  kind: TextIssueKind
  location: string
  /** Tarama anındaki metnin tamamı; uygularken değişmiş mi diye bakılır */
  characters: string
  start: number
  end: number
  /** null: yalnızca bildirilir, düzeltilemez (ör. Lorem ipsum) */
  replacement: string | null
  before: string
  after: string | null
  /** Tahmin: satır işaretsiz gelir */
  unsure?: boolean
}

export interface TextScanResult {
  scope: 'selection' | 'page'
  scannedTextCount: number
  /** Okuma sırasında */
  findings: TextFinding[]
  /** Yok sayılan kelimeler (tasarımcının + dosyanın + ekibin sözlüğü), alfabetik */
  ignored: string[]
  /** Ekip sözlüğünde olup bu tasarımcının geri alamayacakları (başkası eklemiş ya da 24 saat geçmiş) */
  lockedIgnored: string[]
}

export interface TextApplyResult {
  updated: number
  skipped: { nodeId: string; title: string; reason: string }[]
}

export interface ScanTextHandler extends EventHandler {
  name: 'SCAN_TEXT'
  handler: () => void
}

/** Kelimeyi yok sayar (tasarımcının ve dosyanın sözlüğüne yazar); anahtar `ignoreKey` ile. */
export interface IgnoreWordHandler extends EventHandler {
  name: 'IGNORE_WORD'
  handler: (key: string) => void
}
/** Yok saymayı geri alır, sonra yeniden taranır. */
export interface UnignoreWordHandler extends EventHandler {
  name: 'UNIGNORE_WORD'
  handler: (key: string) => void
}

export interface TextResultHandler extends EventHandler {
  name: 'TEXT_RESULT'
  handler: (result: TextScanResult) => void
}

export interface ApplyTextHandler extends EventHandler {
  name: 'APPLY_TEXT'
  /** Tarihler'le aynı biçim: katman başına beklenen metin + değişiklikler */
  handler: (edits: DateEdit[]) => void
}

export interface TextAppliedHandler extends EventHandler {
  name: 'TEXT_APPLIED'
  handler: (result: TextApplyResult) => void
}

/** obfedes · İkinci göz: kapsamdaki ekranların metinlerini toplar (salt okuma). */
export interface CollectMeaningHandler extends EventHandler {
  name: 'COLLECT_MEANING'
  handler: () => void
}

export interface MeaningScreensHandler extends EventHandler {
  name: 'MEANING_SCREENS'
  handler: (screens: import('./lib/meaning').MeaningScreen[]) => void
}

// ---------- Ürün Kartları ----------

export interface CardFillResult {
  cardId: string
  location: string
  productName: string
  ok: boolean
  /** Kart dolduruldu ama bazı alanlar yazılamadıysa nedenleri */
  issues: string[]
}

// ---------- Bildirimler (dosya kuralları) ----------

/** Figma REST bağlantısı (tasarımcının kendi token'ı). */
export interface FigmaConnection {
  /** none: token yok · ok: çalışıyor · invalid: token reddedildi · offline: istek gitmedi */
  state: 'none' | 'ok' | 'invalid' | 'offline'
  message?: string
  /** Açık dosyanın Figma klasörü (bağlıyken, `file_metadata:read`) */
  folderName?: string | null
}

export interface NotificationsResult {
  fileName: string
  connection: FigmaConnection
}

export interface SaveFigmaTokenHandler extends EventHandler {
  name: 'SAVE_FIGMA_TOKEN'
  handler: (token: string) => void
}

export interface FigmaTokenSavedHandler extends EventHandler {
  name: 'FIGMA_TOKEN_SAVED'
  /** Hata yoksa null */
  handler: (error: string | null) => void
}

export interface ClearFigmaTokenHandler extends EventHandler {
  name: 'CLEAR_FIGMA_TOKEN'
  handler: () => void
}

export interface CheckNotificationsHandler extends EventHandler {
  name: 'CHECK_NOTIFICATIONS'
  handler: () => void
}

export interface NotificationsResultHandler extends EventHandler {
  name: 'NOTIFICATIONS_RESULT'
  handler: (result: NotificationsResult) => void
}

export interface GoToCoverHandler extends EventHandler {
  name: 'GO_TO_COVER'
  handler: () => void
}

export interface SetThumbnailHandler extends EventHandler {
  name: 'SET_THUMBNAIL'
  handler: (nodeId: string) => void
}

export interface ThumbnailSetHandler extends EventHandler {
  name: 'THUMBNAIL_SET'
  /** Hata yoksa null */
  handler: (error: string | null) => void
}

export interface OpenUrlHandler extends EventHandler {
  name: 'OPEN_URL'
  handler: (url: string) => void
}

/**
 * Bildirimler · Kütüphaneler (src/notify/libraries.ts).
 * ok: bileşenlerin kütüphaneleri okundu · no-token: Figma bağlantısı yok · no-scope: token'da library_assets:read yok
 * · error: istek gitmedi. `enabled` her durumda dolu (teamLibrary, token gerekmez).
 */
export interface LibrariesResult {
  state: 'ok' | 'no-token' | 'no-scope' | 'error'
  enabled: string[]
  usage: import('./lib/libraries').LibraryUsage[] | null
  /** Taranan kütüphane bileşeni kopyası sayısı */
  instances: number
  message?: string
  /** Açık dosya sistem kütüphanelerinden biriyse türü (sistem, bileşen kütüphanesi…): iş türü notu çıkmaz, bileşen kütüphanesi dosyası kendi türünü alır */
  own?: Exclude<import('./lib/libraries').LibraryKind, 'other'>
  /** Set'i yayında ama varyantı kütüphaneden kaldırılmış kopyalar (en çok olan önce) */
  removed?: RemovedVariant[]
}

/** Kütüphanenin sildiği varyant: güncellemeyle düzelmez, yayındaki setten karşılığı seçilmeli. */
export interface RemovedVariant {
  /** Varyantın key'i (Seç bununla çalışır) */
  key: string
  kind: Exclude<import('./lib/libraries').LibraryKind, 'other'>
  /** Dosyadaki set adı ve varyant adı */
  setName: string
  name: string
  /** Set'in kütüphanedeki güncel adı */
  replacement?: string
  count: number
  pages: { id: string; name: string; count: number }[]
}

export interface CheckLibrariesHandler extends EventHandler {
  name: 'CHECK_LIBRARIES'
  /** quiet: Bildirimler açılışındaki sessiz kontrol; kontrol sürüyorsa ya da az önce bittiyse yeniden başlatılmaz */
  handler: (quiet?: boolean) => void
}

export interface LibrariesResultHandler extends EventHandler {
  name: 'LIBRARIES_RESULT'
  handler: (result: LibrariesResult) => void
}

/** "Detay": diğer kütüphanelerin adları (en çok kullanılan 30 bileşenden). `rest`: adına bakılmayan bileşen sayısı. */
export interface LibraryDetailsResult {
  state: 'ok' | 'error'
  /** pages: kopyaların bulunduğu sayfalar, en çok olan önce */
  items: {
    name: string
    /** Bileşenler bu sistem kütüphanesinden silinmiş (ör. "sistemde", cümlede kullanılır): kirlilik değil, yayındaki karşılığıyla değiştirilmeli */
    removed?: string
    count: number
    pages: { name: string; count: number }[]
    /** Bu kütüphaneden gelen bileşenler, en çok kullanılan önce; her sayfa ayrı seçilir. `replacement`: yerine geçecek yayındaki bileşen */
    components: {
      key: string
      name: string
      replacement?: string
      count: number
      pages: { id: string; name: string; count: number }[]
    }[]
  }[]
  rest: number
  message?: string
}

/** Detay · Seç: bileşenin (set/bileşen key'i) o sayfadaki kopyalarını kanvasta seçer. */
export interface SelectLibraryComponentHandler extends EventHandler {
  name: 'SELECT_LIBRARY_COMPONENT'
  handler: (key: string, pageId: string) => void
}

export interface ResolveLibraryDetailsHandler extends EventHandler {
  name: 'RESOLVE_LIBRARY_DETAILS'
  handler: () => void
}

export interface LibraryDetailsHandler extends EventHandler {
  name: 'LIBRARY_DETAILS'
  handler: (result: LibraryDetailsResult) => void
}

/** Güncellemesi bekleyen sistem kütüphaneleri (src/notify/updates.ts). done: false iken arama sürüyor. */
export interface LibraryUpdates {
  kinds: Exclude<import('./lib/libraries').LibraryKind, 'other'>[]
  done: boolean
  /** Kütüphane başına ilk bulunan bayat öğe (ad · tür · yer) */
  samples: Partial<Record<Exclude<import('./lib/libraries').LibraryKind, 'other'>, string>>
}
export interface LibraryUpdatesHandler extends EventHandler {
  name: 'LIBRARY_UPDATES'
  handler: (updates: LibraryUpdates) => void
}

export interface LibrariesProgressHandler extends EventHandler {
  name: 'LIBRARIES_PROGRESS'
  handler: (text: string) => void
}

/**
 * Bildirimler · Açık yorumlar (src/notify/comments.ts, REST `GET /v1/files/:key/comments`).
 * ok: liste okundu · no-token: Figma bağlantısı yok ya da geçersiz · no-scope: token'da file_comments:read yok
 * · error: istek gitmedi (message dolu). Yalnızca bilgi: zil sayacına ve şeride girmez.
 */
export interface CommentsResult {
  state: 'ok' | 'no-token' | 'no-scope' | 'error'
  threads: import('./lib/comments').CommentThread[]
  message?: string
}

/** Açık sayfanın id'si: Açık Yorumlar'ın "Bu sayfa" kapsamı için (yorumlarla ve her sayfa değişiminde gelir). */
export interface CommentsPageHandler extends EventHandler {
  name: 'COMMENTS_PAGE'
  handler: (pageId: string) => void
}

export interface CheckCommentsHandler extends EventHandler {
  name: 'CHECK_COMMENTS'
  handler: () => void
}

export interface CommentsResultHandler extends EventHandler {
  name: 'COMMENTS_RESULT'
  handler: (result: CommentsResult) => void
}

/** Kök yorumlara sırayla "✅ Düzeltildi" yanıtı yazar (file_comments:write); her biri için COMMENT_REPLIED gelir. */
export interface ReplyCommentsHandler extends EventHandler {
  name: 'REPLY_COMMENTS'
  handler: (ids: string[]) => void
}

export interface CommentReplied {
  id: string
  /** null: yazıldı */
  error: string | null
  /** Token'da file_comments:write yok: "Token'ı değiştir" gösterilir */
  noScope: boolean
}

export interface CommentRepliedHandler extends EventHandler {
  name: 'COMMENT_REPLIED'
  handler: (result: CommentReplied) => void
}

// ---------- Akışları diz ----------

// ---------- Sihirli Sayı Bulucu (Token kontrolü) ----------

export type TokenSection = 'magic' | 'role' | 'gap-padding'

export interface TokenFinding {
  /** `nodeId|alanlar` */
  id: string
  nodeId: string
  section: TokenSection
  /** Satır başlığı ("Gap elle girilmiş") */
  title: string
  location: string
  /** Bağlanacak alanlar: `itemSpacing`, `paddingLeft`…, `fills:0`, `strokes:1` */
  fields: string[]
  /** Tarama anındaki durum; uygularken değişmiş mi diye bakılır */
  expected: string
  /** Ekranda eski değer: "#1C1C1E", "16", "padding/medium" */
  before: string
  /** Önerilen token adı; yoksa null (yalnızca listelenir) */
  after: string | null
  tokenKey: string | null
  /** Öneri belirsiz (aynı değerde birden çok token): satır işaretsiz gelir */
  unsure?: boolean
  /** Birebir aynı renk token'ı yok; öneri alanın ailesinden göze en yakın renk (Yoksay da açık) */
  near?: boolean
  /** Satırın altındaki kısa not ("Eşleşen token yok") */
  note?: string
  /** Token karşılığı olmayan gap/padding/köşe: Kaldır ile 0'a çekilebilir */
  removable?: boolean
  /** Kütüphaneden gelen bileşenin içinde: düzeltme kopyada override olur, toplu seçime işaretsiz gelir */
  inLibrary?: boolean  /** Filtre için tür: renk, kenarlık, gap, padding, köşe */
  kind?: FindingKind
  /** Etkisiz gap: kutuda düzende tek öğe var; kaldırılınca görünüm değişmez, toplu seçime işaretli gelir */
  idle?: boolean
}

export interface TokensScanResult {
  scope: 'selection' | 'page'
  scannedNodeCount: number
  findings: TokenFinding[]
  /** Metin stili seçilmemiş metinler (Sihirli: yalnızca kısmen tutan ya da stili olmayan) */
  typography: TypeFinding[]
  typographyUnavailable?: string
  /** sistem okunamadıysa nedeni; bulgular yine gelir ama öneri yok */
  libraryError: string | null
  /** Canlı okunan sistem token sayısı */
  tokenCount: number
  /** Açık dosya bir kütüphane: yalnızca bileşenler tarandı, dokümantasyon sayılmadı */
  libraryFile?: boolean
  /** Ekipçe yok sayılan değerler (bulgu değil; ayrı bölümde, Geri al ile) */
  ignored?: TokenFinding[]
  /** Figma dosya kimliğini verdi: token karşılığı olmayan satırda Yoksay gösterilir */
  canIgnore?: boolean
}

export interface TokenEdit {
  nodeId: string
  fields: string[]
  expected: string
  tokenKey: string
  /** true: token bağlamak yerine değeri 0'a çeker (tokenKey boş) */
  remove?: boolean
}

export interface TextStyleEdit {
  nodeId: string
  styleKey: string
  styleId?: string
  ranges: { start: number; end: number }[]
}

export interface TokensApplyResult {
  updated: number
  /** 0'a çekilen (Kaldır) değer sayısı */
  removed?: number
  skipped: { nodeId: string; reason: string }[]
}

export interface ScanTokensHandler extends EventHandler {
  name: 'SCAN_TOKENS'
  handler: () => void
}
export interface TextProgressHandler extends EventHandler {
  name: 'TEXT_PROGRESS'
  handler: (text: string) => void
}
export interface TokensProgressHandler extends EventHandler {
  name: 'TOKENS_PROGRESS'
  handler: (text: string) => void
}
export interface TokensResultHandler extends EventHandler {
  name: 'TOKENS_RESULT'
  handler: (result: TokensScanResult) => void
}
export interface ApplyTokensHandler extends EventHandler {
  name: 'APPLY_TOKENS'
  handler: (edits: TokenEdit[], texts?: TextStyleEdit[]) => void
}
export interface IgnoreTokenValueHandler extends EventHandler {
  name: 'IGNORE_TOKEN_VALUE'
  handler: (nodeId: string, fields: string[], value: string) => void
}
export interface UnignoreTokenValueHandler extends EventHandler {
  name: 'UNIGNORE_TOKEN_VALUE'
  handler: (nodeId: string, fields: string[]) => void
}
export interface TokensAppliedHandler extends EventHandler {
  name: 'TOKENS_APPLIED'
  handler: (result: TokensApplyResult) => void
}

// Ana ekrandaki Dosya kartı (REST: meta + sürüm geçmişi; src/notify/file-info.ts)
export type FileInfo =
  | { state: 'loading' }
  /** Token yok ya da geçersiz: kart bağlantı ister (bağlantı ayrıntısı Bildirimler'de). */
  | { state: 'none' }
  | { state: 'error'; message: string }
  | {
      state: 'ok'
      creator: string | null
      lastTouchedAt: string | null
      lastTouchedBy: string | null
      /** Son kayıtlar, en yeni önce; null = yükleniyor */
      versions: import('./lib/file-info').FileVersion[] | null
      versionsError: string | null
      /** Tahmini oluşturulma: bulunan en eski kayıt. complete false ise dosya bundan da eski olabilir. */
      created: { at: string; complete: boolean } | null
      createdPending: boolean
    }

export interface GetFileInfoHandler extends EventHandler {
  name: 'GET_FILE_INFO'
  /** force: meta önbelleğini atla (yenile) */
  handler: (force: boolean) => void
}

export interface FileInfoHandler extends EventHandler {
  name: 'FILE_INFO'
  handler: (info: FileInfo) => void
}

// ---------- Fiyat Düzenleyici ----------

export interface PriceFinding {
  id: string
  kind: import('./lib/prices').PriceIssueKind
  /** Seç'in götürdüğü katman */
  nodeId: string
  location: string
  before: string
  after: string
  note?: string
  /** Katman başına beklenen metin + değişiklikler (Tarihler/Metin'le aynı biçim) */
  edits: DateEdit[]
}

export interface PriceScanResult {
  /** none: seçim yok, taranmadı (araç yalnızca seçili alanı tarar) */
  scope: 'selection' | 'none'
  scannedTextCount: number
  findings: PriceFinding[]
}

export interface PriceApplyResult {
  updated: number
  skipped: { nodeId: string; title: string; reason: string }[]
}

export interface ScanPricesHandler extends EventHandler {
  name: 'SCAN_PRICES'
  handler: () => void
}
export interface PricesResultHandler extends EventHandler {
  name: 'PRICES_RESULT'
  handler: (result: PriceScanResult) => void
}
export interface ApplyPricesHandler extends EventHandler {
  name: 'APPLY_PRICES'
  handler: (edits: DateEdit[]) => void
}
export interface PricesAppliedHandler extends EventHandler {
  name: 'PRICES_APPLIED'
  handler: (result: PriceApplyResult) => void
}

// Dosya temizliği (src/scan/cleanup.ts): salt okuma, yalnızca listeler.
export interface CleanupFinding {
  nodeId: string
  name: string
  /** Figma düğüm türü (FRAME, SECTION…) */
  type: string
  kinds: import('./lib/cleanup').CleanupKind[]
  location: string
}

export interface CleanupScanResult {
  scope: 'selection' | 'page'
  scannedNodeCount: number
  findings: CleanupFinding[]
  /** Açık sayfa kapak ya da taslak: sayfa taranmadı (seçimle taranır) */
  skippedPage?: 'cover' | 'draft'
}

export interface ScanCleanupHandler extends EventHandler {
  name: 'SCAN_CLEANUP'
  handler: () => void
}
export interface CleanupProgressHandler extends EventHandler {
  name: 'CLEANUP_PROGRESS'
  handler: (text: string) => void
}
export interface CleanupResultHandler extends EventHandler {
  name: 'CLEANUP_RESULT'
  handler: (result: CleanupScanResult) => void
}

// ---------- Karantina (src/scan/quarantine.ts) ----------
// Seçimdeki sistem dışı (sistem, yardımcı kütüphane, bileşen kütüphanesi dışından) stil, değişken ve bileşen kopyalarını koparır. Ayrıntı yok, yalnızca sayılar.

export interface QuarantineScanResult {
  /** none: seçim yok (araç yalnızca seçimde çalışır) */
  scope: 'selection' | 'none'
  /** no-token: Figma bağlantısı yok; error: sistem listeleri okunamadı (hiçbir şeye dokunulmaz) */
  state: 'ok' | 'no-token' | 'error'
  message?: string
  /** Farklı sistem dışı stil sayısı */
  styles: number
  /** Farklı sistem dışı değişken sayısı */
  variables: number
  /** Sistem dışı koleksiyon için açık değişken modu */
  modes: number
  /** Koparılacak sistem dışı bileşen kopyaları */
  instances: number
  /** Etkilenen katmanlar (Seç) */
  nodeIds: string[]
  /** Başka bir bileşenin içindeki sistem dışı kopyalar: koparılamaz (üst bileşen de kopar), elle değiştirilir */
  nestedIds: string[]
  scannedNodeCount: number
}

export interface QuarantineApplyResult {
  styles: number
  variables: number
  modes: number
  instances: number
  /** Seçildiği hâlde başka tür kapalı olduğu için kalanlar (stilin içindeki değişken, altında bağ kalan mod) */
  heldBack?: { variables: number; modes: number }
  /** Koparılamayan bağ sayısı ve ilk neden */
  failed: number
  error?: string
}

export interface ScanQuarantineHandler extends EventHandler {
  name: 'SCAN_QUARANTINE'
  handler: () => void
}
export interface QuarantineProgressHandler extends EventHandler {
  name: 'QUARANTINE_PROGRESS'
  handler: (text: string) => void
}
export interface QuarantineResultHandler extends EventHandler {
  name: 'QUARANTINE_RESULT'
  handler: (result: QuarantineScanResult) => void
}
export interface ApplyQuarantineHandler extends EventHandler {
  name: 'APPLY_QUARANTINE'
  /** Koparılacak türler (ekranda açık bırakılan kutucuklar) */
  handler: (kinds: QuarantineKind[]) => void
}
export interface QuarantineAppliedHandler extends EventHandler {
  name: 'QUARANTINE_APPLIED'
  handler: (result: QuarantineApplyResult) => void
}

// ---------- Min-Max Testi (eski adı Uzun metin testi) ----------

export interface LongTextFinding {
  id: string
  /** Seç'in götürdüğü katman (test edilen metin) */
  nodeId: string
  /** Satır başlığı: metnin asıl hâli */
  title: string
  kind: 'number' | 'text'
  /** Tavanda da sığıyorsa false */
  breaks: boolean
  /** Sığan en büyük hâl: sayıda metnin kendisi ("99.999 TL"), düz metinde "24 karakter" */
  fits: string | null
  /** İlk kırılan hâl: sayıda metnin kendisi, düz metinde "25 karakter" */
  breakAt?: string
  /** Kırılma nedeni + sınırı (ör. "Ödemeye Geç butonunu dışarı itiyor") */
  reason?: string
  /** Asıl hâlin karakter sayısı (düz metin) */
  length?: number
  location: string
}

export type LongTextView = 'original' | 'min' | 'max'

export interface LongTextResult {
  /** none: seçim yok (araç yalnızca seçili alanı test eder) */
  state: 'none' | 'done' | 'error'
  /** Test edilen alan sayısı */
  tested: number
  /** Fontu eksik ya da yazılamadığı için test edilemeyen */
  skipped: number
  /** Üst sınır aşıldı, yalnızca ilk N metin test edildi */
  capped: boolean
  findings: LongTextFinding[]
  error?: string
}

export interface PeekLongTextHandler extends EventHandler {
  name: 'PEEK_LONG_TEXT'
  handler: () => void
}
export interface LongTextPeekedHandler extends EventHandler {
  name: 'LONG_TEXT_PEEKED'
  handler: (hasSelection: boolean) => void
}
export interface RunLongTextHandler extends EventHandler {
  name: 'RUN_LONG_TEXT'
  handler: () => void
}
export interface LongTextProgressHandler extends EventHandler {
  name: 'LONG_TEXT_PROGRESS'
  handler: (text: string) => void
}
export interface LongTextResultHandler extends EventHandler {
  name: 'LONG_TEXT_RESULT'
  handler: (result: LongTextResult) => void
}
export interface EndLongTextHandler extends EventHandler {
  name: 'END_LONG_TEXT'
  handler: () => void
}
/** Test edilen alanları kanvasta asıl / en kısa / sığan en büyük hâle getirir. */
export interface ViewLongTextHandler extends EventHandler {
  name: 'VIEW_LONG_TEXT'
  handler: (view: LongTextView) => void
}
export interface LongTextViewedHandler extends EventHandler {
  name: 'LONG_TEXT_VIEWED'
  /** Yazılan alan sayısı */
  handler: (view: LongTextView, count: number) => void
}

export interface CleanupDeleteResult {
  deleted: string[]
  skipped: { nodeId: string; reason: string }[]
}
export interface DeleteCleanupHandler extends EventHandler {
  name: 'DELETE_CLEANUP'
  handler: (nodeIds: string[]) => void
}
export interface CleanupDeletedHandler extends EventHandler {
  name: 'CLEANUP_DELETED'
  handler: (result: CleanupDeleteResult) => void
}
export interface SelectCleanupHandler extends EventHandler {
  name: 'SELECT_CLEANUP'
  handler: (nodeIds: string[]) => void
}

// ---------- Detach Avcısı (src/scan/detached.ts) ----------

export interface DetachedFinding {
  nodeId: string
  /** Koparılmış frame'in adı */
  name: string
  /** Önerilen bileşenin adı (set varsa set adı) */
  componentName: string
  /** Varyant adı (Type=Primary, State=Default…); bileşen tek ise boş */
  variantName?: string
  /** 'sistem', 'bileşen kütüphanesi'…; bağlantı yoksa boş */
  library?: string
  /** Figma kaynağını yazmış (kesin) ya da yalnızca ad/yapı benzerliği (tahmin) */
  certain: boolean
  /** Geri bağlanacak bileşenin key'i; yoksa (yapısı değişmiş tahmin) yalnızca listelenir */
  relinkKey?: string
  location: string
}

/** Metin stili bağsız katman (tipografi). */
export interface TypeFinding {
  nodeId: string
  /** Metnin kendisi (tek satır) ya da katman adı */
  title: string
  /** Stilsiz parçanın değerleri: "Open Sans Bold · 15/20" */
  spec: string
  /** Önerilen sistem stili; yoksa metin stili yok, yalnızca listelenir */
  styleName?: string
  styleKey?: string
  /** Ana bileşendeki stil (kopyada koparılmış); varsa uygularken önce bu kullanılır */
  styleId?: string
  /** Değerler stille birebir aynı (stil koparılmış) ya da yalnızca font + punto tutuyor (tahmin) */
  certain: boolean
  /** Bileşen kopyasının içinde, tasarımcı stili kopyada koparmış */
  inInstance: boolean
  /** Stilsiz parçalar (karışık stilli metinde birden çok); uygularken yalnızca bunlar bağlanır */
  ranges: { start: number; end: number }[]
  location: string
}

/** Ekran genişliğine uymayan Surface varyantı (375 ekranda Surface=Desktop ya da tersi). */
export interface SurfaceFinding {
  nodeId: string
  /** Kopyanın adı */
  name: string
  /** Şu anki değer ("Desktop") */
  current: string
  /** Ekranın beklediği değer */
  expected: string
  /** Ekranın genişliği (px) */
  screenWidth: number
  /** Başka bir bileşenin içinde, tasarımcı varyantı orada değiştirmiş */
  inInstance: boolean
  location: string
}

export interface DetachedScanResult {
  scope: 'selection' | 'page'
  scannedNodeCount: number
  findings: DetachedFinding[]
  /** Ekrana uymayan Surface varyantları */
  surfaces: SurfaceFinding[]
  /** Değeri bir sistem token'ıyla birebir aynı elle girilmiş renk/gap/padding/köşe/kalınlık */
  values: TokenFinding[]
  /** Token'lar okunamadıysa nedeni */
  valuesError: string | null
  /** Değerleri bir sistem stiliyle birebir aynı stilsiz metinler */
  typography: TypeFinding[]
  /** Metin stili kontrolü yapılamadı (bağlantı yok, sistem stilleri okunamadı) */
  typographyUnavailable?: string
  /** Figma bağlantısı yok: kütüphane adı ve adla eşleme yapılamadı */
  noConnection: boolean
}

export interface DetachedRelinkResult {
  done: { nodeId: string; newId: string; lostTexts: number }[]
  skipped: { nodeId: string; reason: string }[]
  /** Metin stili bağlanan katmanlar */
  styled: string[]
  styleSkipped: { nodeId: string; reason: string }[]
  /** Token'a yeniden bağlanan değerler */
  valuesUpdated: number
  valueSkipped: { nodeId: string; reason: string }[]
  /** Surface'i düzeltilen kopyalar */
  surfaced: string[]
  surfaceSkipped: { nodeId: string; reason: string }[]
}

export interface ScanDetachedHandler extends EventHandler {
  name: 'SCAN_DETACHED'
  handler: () => void
}
export interface DetachedProgressHandler extends EventHandler {
  name: 'DETACHED_PROGRESS'
  handler: (text: string) => void
}
export interface DetachedResultHandler extends EventHandler {
  name: 'DETACHED_RESULT'
  handler: (result: DetachedScanResult) => void
}
export interface RelinkDetachedHandler extends EventHandler {
  name: 'RELINK_DETACHED'
  handler: (
    items: { nodeId: string; key: string }[],
    texts: TextStyleEdit[],
    values: TokenEdit[],
    surfaces: { nodeId: string; value: string }[]
  ) => void
}
export interface DetachedRelinkedHandler extends EventHandler {
  name: 'DETACHED_RELINKED'
  handler: (result: DetachedRelinkResult) => void
}

// ---------- Veri Giriş Uzmanı · diğer alanlar (src/scan/fakedata.ts) ----------

// ---------- Veri Giriş Uzmanı ----------
// Ürün kartları (src/scan/cards.ts) ve diğer alanlar (src/scan/fakedata.ts). Hepsi tek ⌘Z.

export interface ProductsLoaded {
  products: import('./lib/products').Product[]
  fetchedAt: number
  cached: boolean
  /** Kaynağın arayüzdeki adı (Dosya, Google E-Tablolar, Airtable…); kaynak yoksa boş */
  source: string
  /** Yüklenemediyse kullanıcıya gösterilecek neden */
  error?: string
}

export interface LoadProductsHandler extends EventHandler {
  name: 'LOAD_PRODUCTS'
  /** force: önbelleği atla, kaynaktan yeniden oku */
  handler: (force: boolean) => void
}

export interface ProductsLoadedHandler extends EventHandler {
  name: 'PRODUCTS_LOADED'
  handler: (data: ProductsLoaded) => void
}

export interface CardsScanResult {
  /** Seçimdeki eşlenmiş kartlar, okuma sırasında */
  cards: { id: string; name: string; location: string }[]
  /** Seçili tek bir bileşen kopyası eşlemede yoksa: "Kartı tanıt" önerilir */
  unmapped: { id: string; name: string } | null
}

export interface ScanCardsHandler extends EventHandler {
  name: 'SCAN_CARDS'
  handler: () => void
}

export interface CardsResultHandler extends EventHandler {
  name: 'CARDS_RESULT'
  handler: (result: CardsScanResult) => void
}

export interface CardFillResult {
  cardId: string
  location: string
  productName: string
  ok: boolean
  /** Kart dolduruldu ama bazı alanlar yazılamadıysa nedenleri */
  issues: string[]
}

export interface FillCardsHandler extends EventHandler {
  name: 'FILL_CARDS'
  handler: (
    assignments: { cardId: string; product: import('./lib/products').Product }[],
    edits: DateEdit[],
    images: { nodeId: string; url: string; hideChildren?: boolean }[],
    /** Yer tutucudan doldurulan katmanlar ("Başka veri" yeniden değiştirebilsin) */
    marks: { nodeId: string; kind: import('./lib/fake-data').FakeKind }[]
  ) => void
}

export interface CardsFilledHandler extends EventHandler {
  name: 'CARDS_FILLED'
  handler: (cards: CardFillResult[], fields: FakeApplyResult) => void
}

export interface FakeTextField {
  /** nodeId + başlangıç */
  id: string
  nodeId: string
  kind: import('./lib/fake-data').FakeKind
  location: string
  /** Değişecek değer ve yenisi (etiketli metinde yalnızca değer kısmı) */
  before: string
  after: string
  edit: DateEdit
}

export interface FakeImageField {
  id: string
  nodeId: string
  location: string
  url: string
  productName: string
  /** İçindeki yer tutucu ikon doldururken gizlenir */
  hideChildren: boolean
}

export interface FakeScanResult {
  /** none: seçim yok, taranmadı */
  scope: 'selection' | 'none'
  texts: FakeTextField[]
  images: FakeImageField[]
}

export interface FakeApplyResult {
  updated: number
  skipped: { nodeId: string; title: string; reason: string }[]
}

export interface ScanFakeHandler extends EventHandler {
  name: 'SCAN_FAKE'
  /** products: yüklü ürün verisi (mağaza, ürün adı, kategori ve boş görseller için); yoksa boş */
  handler: (seed: number, category: string | null, products: import('./lib/products').Product[]) => void
}

export interface FakeResultHandler extends EventHandler {
  name: 'FAKE_RESULT'
  handler: (result: FakeScanResult) => void
}

/** Kartı tanıt: seçili kartın katmanlarını ve özelliklerini kurulum için metin olarak verir. */
export interface DescribeCardHandler extends EventHandler {
  name: 'DESCRIBE_CARD'
  handler: () => void
}

export interface CardDescribedHandler extends EventHandler {
  name: 'CARD_DESCRIBED'
  handler: (result: { text: string; name: string } | { error: string }) => void
}

// Kullanım istatistikleri (src/data/usage.ts). Ana ekrandan araç açılışı sayılır; admin ekranı araç × kişi tablosu.
export interface ScreenOpenedHandler extends EventHandler {
  name: 'SCREEN_OPENED'
  handler: (screen: string) => void
}

/** Main, UI_READY'de bu kullanıcının istatistik ekranını görüp göremeyeceğini söyler. */
export interface AdminHandler extends EventHandler {
  name: 'ADMIN'
  handler: (admin: boolean) => void
}

export interface GetUsageHandler extends EventHandler {
  name: 'GET_USAGE'
  /** null: tüm zamanlar */
  handler: (sinceDays: number | null) => void
}

export interface UsageResultHandler extends EventHandler {
  name: 'USAGE_RESULT'
  handler: (result: import('./lib/usage').UsageResult) => void
}

// Geri bildirim (src/data/feedback.ts)

/** UI → main: seçimin PNG'lerini iste (geri bildirim sayfası açılınca). */
export interface ExportFeedbackSelectionHandler extends EventHandler {
  name: 'EXPORT_FEEDBACK_SELECTION'
  handler: () => void
}

export type FeedbackShot = { nodeId: string; name: string; bytes: Uint8Array }

export interface FeedbackSelectionHandler extends EventHandler {
  name: 'FEEDBACK_SELECTION'
  handler: (shots: FeedbackShot[]) => void
}

export interface SendFeedbackHandler extends EventHandler {
  name: 'SEND_FEEDBACK'
  handler: (draft: import('./data/feedback').FeedbackDraft) => void
}

export interface FeedbackSentHandler extends EventHandler {
  name: 'FEEDBACK_SENT'
  handler: (result: 'sent' | 'queued') => void
}

export interface GetFeedbackHandler extends EventHandler {
  name: 'GET_FEEDBACK'
  handler: () => void
}

export interface FeedbackListHandler extends EventHandler {
  name: 'FEEDBACK_LIST'
  handler: (result: import('./data/feedback').FeedbackListResult) => void
}

export interface SetFeedbackStatusHandler extends EventHandler {
  name: 'SET_FEEDBACK_STATUS'
  handler: (id: number, status: import('./lib/feedback').FeedbackStatus) => void
}

export interface FeedbackStatusSetHandler extends EventHandler {
  name: 'FEEDBACK_STATUS_SET'
  handler: (id: number, status: import('./lib/feedback').FeedbackStatus, ok: boolean) => void
}

/** UI → main: bu kişinin geri bildirimlerine gelen cevapları oku (açılış, odak, Bildirimler). */
export interface GetMyRepliesHandler extends EventHandler {
  name: 'GET_MY_REPLIES'
  handler: () => void
}

export interface MyRepliesHandler extends EventHandler {
  name: 'MY_REPLIES'
  handler: (replies: import('./lib/feedback').MyReply[]) => void
}

/** UI → main: gönderen cevabı açtı. */
export interface MarkReplyReadHandler extends EventHandler {
  name: 'MARK_REPLY_READ'
  handler: (ids: number[]) => void
}

/** UI → main (admin): gelen kutusundan cevap yaz. */
export interface SendReplyHandler extends EventHandler {
  name: 'SEND_REPLY'
  handler: (feedbackId: number, message: string) => void
}

export interface ReplySentHandler extends EventHandler {
  name: 'REPLY_SENT'
  handler: (feedbackId: number, reply: import('./lib/feedback').FeedbackReply | null) => void
}

/** Main → UI (yalnızca admin): görülmemiş açık geri bildirim sayısı. */
export interface FeedbackUnseenHandler extends EventHandler {
  name: 'FEEDBACK_UNSEEN'
  handler: (count: number) => void
}

// XOX (src/lib/xox.ts, src/data/game.ts)

/**
 * UI → main: oyun bitti; sonuç tasarımcının gözünden. Rakip null = makine. Main kaydeder ve güncel sıralamayı
 * XOX_SCORES ile yollar.
 */
export interface XoxResultHandler extends EventHandler {
  name: 'XOX_RESULT'
  handler: (result: import('./lib/xox').Outcome, moves: number, opponent: import('./data/game').Opponent | null) => void
}

/** UI → main: canlı maçta oyun başladı; sonuç gelmeden Alfred kapanırsa açılışta mağlubiyet yazılır. */
export interface XoxMatchOpenHandler extends EventHandler {
  name: 'XOX_MATCH_OPEN'
  handler: (opponent: import('./data/game').Opponent) => void
}

/** Main → UI: canlı XoX için kimlik (Figma kullanıcısı). null: currentUser okunamadı, oyuncu bulunamaz. */
export interface XoxMeHandler extends EventHandler {
  name: 'XOX_ME'
  handler: (me: import('./data/game').Opponent | null) => void
}

export interface GetXoxScoresHandler extends EventHandler {
  name: 'GET_XOX_SCORES'
  /** null: tüm zamanlar */
  handler: (sinceDays: number | null) => void
}

/** sinceDays isteğin dönemi: oyun ekranı ve ana ekran null'ı, Kullanım ekranı kendi dönemini dinler. */
export interface XoxScoresHandler extends EventHandler {
  name: 'XOX_SCORES'
  handler: (scores: import('./lib/xox').XoxScores, sinceDays: number | null) => void
}

// ── Bileşen Terzisi ──────────────────────────────────────────────────────────

export interface TailorScanResult {
  /** Seçimden çıkan bileşen; yoksa null (reason) */
  target: { id: string; name: string; kind: 'set' | 'component'; variantCount: number } | null
  reason?: string
  findings: TailorFinding[]
  /** Sihirli Sayı Bulucu taraması, bileşenin kendi katmanlarıyla sınırlı */
  tokens: TokenFinding[]
  typography: TypeFinding[]
  /** Token'lar okunamadıysa nedeni */
  tokenError: string | null
  /** Sözlük kütüphaneden okunamadı (Figma token'ı yok ya da hata): kural tablosuyla çalışıldı */
  vocabularyFallback: boolean
}

export interface TailorApplyResult {
  fixed: number
  /** Düzeltme sonrası bileşenin dosyadaki kopyaları ve durdukları ekran sayısı */
  instances: number
  screens: number
  /** Yeni ad (set ya da bileşen), değiştiyse */
  newName?: string
  skipped: string[]
}

export interface ScanTailorHandler extends EventHandler {
  name: 'SCAN_TAILOR'
  handler: () => void
}
export interface TailorProgressHandler extends EventHandler {
  name: 'TAILOR_PROGRESS'
  handler: (text: string) => void
}
export interface TailorResultHandler extends EventHandler {
  name: 'TAILOR_RESULT'
  handler: (result: TailorScanResult) => void
}
export interface ApplyTailorHandler extends EventHandler {
  name: 'APPLY_TAILOR'
  handler: (targetId: string, ops: TailorOp[], tokens: TokenEdit[], texts: TextStyleEdit[]) => void
}
export interface TailorAppliedHandler extends EventHandler {
  name: 'TAILOR_APPLIED'
  handler: (result: TailorApplyResult) => void
}

// ---------- Fit Görsel (src/scan/imagediet.ts, src/lib/image-diet.ts) ----------

/** Bir görsel (imageHash): aynı görsel birçok katmanda olabilir, bir kez küçültülür, hepsinde değişir. */
export interface ImageDietFinding {
  hash: string
  /** Bu görseli taşıyan, Alfred'in değiştirebileceği katmanlar (kütüphaneden gelen kopyalar hariç) */
  nodeIds: string[]
  /** İlk katmanın adı */
  name: string
  location: string
  kind: 'png' | 'jpeg'
  width: number
  height: number
  targetWidth: number
  targetHeight: number
  bytes: number
}

export interface ImageDietScanResult {
  scope: 'selection' | 'page'
  findings: ImageDietFinding[]
}

export interface ScanImagesHandler extends EventHandler {
  name: 'SCAN_IMAGES'
  handler: () => void
}
/** UI → main: ekrandan çıkıldı, ön hesap dursun (küçültme sürüyorsa o sürer). */
export interface StopImagesHandler extends EventHandler {
  name: 'STOP_IMAGES'
  handler: () => void
}
export interface ImagesProgressHandler extends EventHandler {
  name: 'IMAGES_PROGRESS'
  handler: (text: string) => void
}
export interface ImagesResultHandler extends EventHandler {
  name: 'IMAGES_RESULT'
  handler: (result: ImageDietScanResult) => void
}
/** UI → main: işaretli görselleri sırayla küçült (tek ⌘Z). */
export interface CompressImagesHandler extends EventHandler {
  name: 'COMPRESS_IMAGES'
  handler: (findings: ImageDietFinding[]) => void
}
/** main → UI: bu görseli tarayıcıda yeniden boyutla ve sıkıştır. */
export interface ImageToEncodeHandler extends EventHandler {
  name: 'IMAGE_TO_ENCODE'
  handler: (request: ImageEncodeRequest) => void
}
/** estimate: taramadan sonra ön hesap (satırda yeni boyut); write: küçültme. UI sonucu saklar, ikinci kez yazmaz. */
export type ImageEncodeRequest = {
  id: number
  purpose: 'estimate' | 'write'
  hash: string
  bytes: Uint8Array
  kind: 'png' | 'jpeg'
  width: number
  height: number
}
/** UI → main: sıkıştırılmış baytlar; okunamadıysa null. */
export interface ImageEncodedHandler extends EventHandler {
  name: 'IMAGE_ENCODED'
  handler: (id: number, bytes: Uint8Array | null) => void
}
export type ImageDietOutcome = { hash: string; status: 'done' | 'light' | 'failed'; before: number; after: number }
export interface ImageDietedHandler extends EventHandler {
  name: 'IMAGE_DIETED'
  handler: (outcome: ImageDietOutcome) => void
}
export interface ImageDietDoneHandler extends EventHandler {
  name: 'IMAGE_DIET_DONE'
  handler: (outcomes: ImageDietOutcome[]) => void
}

/** Bilgisayardan bırakılıp küçültülen görsel: Figma'ya kendi piksel boyutunda dikdörtgen olarak eklenir. */
export type PlacedImage = { name: string; bytes: Uint8Array; width: number; height: number }
/** UI → main: bırakılan görselleri görünen alanın ortasına yan yana ekle, seç (tek ⌘Z). */
export interface PlaceImagesHandler extends EventHandler {
  name: 'PLACE_IMAGES'
  handler: (images: PlacedImage[]) => void
}
/** main → UI: kaç görsel eklendi. */
export interface ImagesPlacedHandler extends EventHandler {
  name: 'IMAGES_PLACED'
  handler: (count: number) => void
}
/** UI → main: bırakılan görseller indirildi (yalnızca kullanım sayımı). */
export interface ImagesDownloadedHandler extends EventHandler {
  name: 'IMAGES_DOWNLOADED'
  handler: () => void
}

// Son Kontrol: teslim öncesi tek tarama (src/scan/preflight.ts, src/lib/preflight.ts).
/** UI → main: verilen araçları sırayla tara (ilk açılışta hepsi, araçtan dönüşte yalnızca o araç ve yarım kalanlar). */
export interface ScanPreflightHandler extends EventHandler {
  name: 'SCAN_PREFLIGHT'
  handler: (tools: PreflightTool[]) => void
}
/** UI → main: ekrandan çıkıldı, tarama dursun. */
export interface StopPreflightHandler extends EventHandler {
  name: 'STOP_PREFLIGHT'
  handler: () => void
}
/** UI → main: özetten bir araca geçildi (yalnızca kullanım sayımı). */
export interface OpenFromPreflightHandler extends EventHandler {
  name: 'OPEN_FROM_PREFLIGHT'
  handler: () => void
}
/** main → UI: sıradaki aracın taraması başladı (text null) ya da ilerliyor. */
export interface PreflightProgressHandler extends EventHandler {
  name: 'PREFLIGHT_PROGRESS'
  handler: (tool: PreflightTool, text: string | null) => void
}
export interface PreflightStepHandler extends EventHandler {
  name: 'PREFLIGHT_STEP'
  handler: (tool: PreflightTool, step: PreflightStep) => void
}
export interface PreflightDoneHandler extends EventHandler {
  name: 'PREFLIGHT_DONE'
  handler: (scope: 'selection' | 'page') => void
}
