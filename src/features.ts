import { config } from './config'
import type { SelectionSummary } from './types'
import type { IconName } from './ui/icons'

// Ana ekrandaki araçlar.
// Yeni özellik = bu listeye yeni bir satır.
// Başlık tek satır (≈20 karakter), açıklama en fazla 2 satır, en fazla 45 karakter (140 px'te 46+ karakter 3 satıra taşıyor; features.test.ts kontrol eder). Bütün kartlarda açıklama alanı aynı: sabit 2 satır.
export type FeatureId = 'product-cards' | 'dates' | 'price' | 'text' | 'flows' | 'tokens' | 'charcount' | 'textgrab' | 'cleanup' | 'longtext' | 'detached' | 'tailor' | 'imagediet' | 'preflight' | 'quarantine'

export interface Feature {
  id: FeatureId
  title: string
  description: string
  icon: IconName
  /** Kodu yazıldı mı. Yazılmayanlar ana ekranda "Yakında" rozetiyle görünür, açılmaz. */
  ready: boolean
  /** Kartın sağ üstünde "Beta" etiketi */
  beta?: boolean
  /** Rafta: kodu duruyor ama ana ekranda görünmez (sonra devam edilecek). Açmak için satırı sil. */
  shelved?: boolean
}

export const FEATURES: Feature[] = [
  { id: 'preflight', title: 'Son Kontrol', description: 'Teslimden önce tüm kontrolleri yapar', icon: 'check-circle', ready: true, beta: true, shelved: true },
  { id: 'product-cards', title: 'Veri Giriş Uzmanı', description: 'Kart, ad, telefon ve adres doldurur', icon: 'stack', ready: true },
  { id: 'dates', title: 'Tarih Sayar', description: 'Geçmiş tarihleri bul ve güncelle', icon: 'calendar', ready: true },
  { id: 'price', title: 'Fiyat Düzenleyici', description: 'Fiyatları ve oranları anlamlı hale getirir', icon: 'tag', ready: true, beta: true },
  { id: 'text', title: 'obfedes', description: 'Yazım hatalarını bul ve düzelt', icon: 'pen', ready: true, beta: true },
  { id: 'charcount', title: 'Karakter Sayacı', description: 'Metnin karakter ve kelime sayısını gösterir', icon: 'hash', ready: true },
  { id: 'textgrab', title: 'Metni Ver', description: 'Eklediğin görseldeki metni verir', icon: 'scan', ready: true },
  { id: 'flows', title: 'Akışları Diz', description: 'Adlandır, numarala, kurala göre diz', icon: 'sort', ready: false, shelved: true },
  { id: 'tokens', title: 'Sihirli Sayı Bulucu', description: "Seçilmemiş ya da yanlış token'ları bulur", icon: 'ruler', ready: true },
  { id: 'cleanup', title: 'OKB Birey', description: 'Gizli, boş, unutulmuş katmanları bulur, siler', icon: 'broom', ready: true },
  { id: 'longtext', title: 'Min-Max Testi', description: 'Fiyat ve metnin hangi değerde taştığını bulur', icon: 'stretch', ready: true },
  { id: 'detached', title: 'Detach Avcısı', description: 'Koparılan bileşen ve stilleri geri bağlar', icon: 'link', ready: true },
  { id: 'quarantine', title: 'Karantina', description: 'Sistem dışı stil ve değişkenleri koparır', icon: 'shield', ready: true, beta: true },
  { id: 'imagediet', title: 'Fit Görsel', description: 'Ağır görselleri küçültür, sıkıştırır', icon: 'image', ready: true, beta: true },
  { id: 'tailor', title: 'Bileşen Terzisi', description: 'Bileşeni sisteme göre ad ve varyantıyla diker', icon: 'scissors', ready: true, beta: true, shelved: true }
]

export interface Availability {
  enabled: boolean
  /** Pasifken açıklama yerine yazılan neden */
  reason?: string
  /** Satırdaki sayaç; yoksa gösterilmez */
  count?: string
}

/**
 * Aracın çalışması için şirket ayarında eksik olan şey; eksik yoksa null. Eksikse kart açılmaz, açıklama yerine
 * bu cümle yazar (kart açıklamasıyla aynı sınır: en fazla 45 karakter).
 * Kurulum: AGENTS.md. Yeni araç ayar istiyorsa buraya bir satır eklenir.
 */
export function setupNeeded(id: FeatureId): string | null {
  const libraries = config().libraries
  switch (id) {
    case 'tokens':
      return libraries.some((l) => l.role === 'tokens') ? null : 'Kurulumda token kütüphanesini tanımla'
    case 'detached':
    case 'quarantine':
    case 'tailor':
      return libraries.length > 0 ? null : 'Kurulumda sistem kütüphanelerini tanımla'
    default:
      return null
  }
}

/** Seçime ve kuruluma göre araç durumu. */
export function availability(id: FeatureId, s: SelectionSummary | null): Availability {
  const setup = setupNeeded(id)
  if (setup !== null) return { enabled: false, reason: setup }
  if (s === null) return { enabled: true }
  const none = s.selectedCount === 0
  switch (id) {
    case 'product-cards':
      // Kart yoksa da açık: seçimdeki ad, telefon, sipariş no, boş görsel gibi alanları doldurur.
      return { enabled: true, count: !none && s.productCardCount > 0 ? `${s.productCardCount} kart` : undefined }
    case 'dates':
      if (!none && s.textLayerCount === 0) return { enabled: false, reason: 'Seçimde metin yok' }
      if (!none && s.dateCount === 0) return { enabled: false, reason: 'Seçimde tarih yok' }
      return { enabled: true, count: s.pastDateCount > 0 ? String(s.pastDateCount) : undefined }
    case 'price':
    case 'text':
    case 'longtext':
      if (!none && s.textLayerCount === 0) return { enabled: false, reason: 'Seçimde metin yok' }
      return { enabled: true }
    case 'flows':
      if (s.flowsAllowed) return { enabled: true }
      return {
        enabled: false,
        reason: s.isComponentPart
          ? 'Bileşenin bir parçası seçili. Seçimi kaldır ya da bir section seç.'
          : 'Seçimi kaldır ya da bir section seç.'
      }
    case 'tailor':
      // Yalnızca seçim: yerel bileşen / varyant seti (ya da onun bir parçası), veya / adlı tekil bileşenler.
      if (s.tailorTarget) return { enabled: true }
      return { enabled: false, reason: 'Bileşen ya da varyant seti seç' }
    case 'quarantine':
      // İş dosyasında, kütüphaneye taşımadan önce; sistem kütüphanesi dosyasına yazılmaz. Seçim yoksa "alan seç" der.
      if (s.libraryFile === true) return { enabled: false, reason: 'Kütüphane dosyasında çalışmaz' }
      return { enabled: true }
    case 'tokens':
    case 'charcount':
    case 'textgrab':
    case 'cleanup':
    case 'detached':
    case 'imagediet':
    case 'preflight':
      return { enabled: true }
  }
}
