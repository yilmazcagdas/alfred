// Şirket ayarı: Alfred'in şirkete özgü bildiği her şey bu tipte durur.
// Kaynağı `company/` klasörü; `scripts/configure.mjs` onu `generated.ts`'e çevirir. Elle doldurulmaz.

/** Kütüphanenin sistemdeki görevi. `tokens`: değişken ve metin stilleri; `components`: bileşenler; `utilities`: yardımcı bileşenler. */
export type LibraryRole = 'tokens' | 'components' | 'utilities'

export interface LibraryConfig {
  role: LibraryRole
  /** Figma'daki dosya adı (birebir). Değişken kütüphaneleri bu adla tanınır. */
  name: string
  /** Arayüzde görünen kısa ad. */
  label: string
  /** Figma dosya kimliği (bağlantıdaki /design/<kimlik>/). */
  fileKey: string
  /** Değişken yayınlıyor mu. Yayınlıyorsa iş dosyasında ekli olması beklenir (varsayılan: yalnızca `tokens` rolünde evet). */
  variables: boolean
}

export interface SupabaseConfig {
  /** https://<proje>.supabase.co */
  url: string
  /** Publishable (anon) anahtar. Pakete gömülür; satır güvenliği (RLS) açık olmalı. */
  key: string
}

export interface MentorConfig {
  name: string
  /** data:image/…;base64,… ya da boş (baş harfler gösterilir). */
  avatar: string
  /** Ekran başına övgü cümlesi; anahtar araç kimliği. Boşsa o ekranda baloncuk çıkmaz. */
  lines: Record<string, string>
  /** XoX: açılış lafları ve oyuncunun sonucuna göre laflar (win: oyuncu kazandı). Boşsa laf atmaz. */
  game: { open: string[]; win: string[]; loss: string[]; draw: string[] }
}

export interface TeamConfig {
  /** İstatistik ve gelen kutusunu görenler; Figma profil adıyla karşılaştırılır. */
  admins: string[]
  /** Figma profil adı ekipteki addan farklıysa: profil adı → ekipteki ad. */
  profileNames: Record<string, string>
  members: { name: string; avatar: string }[]
  mentor: MentorConfig | null
}

export interface WritingConfig {
  /** Yazımı sabit marka adları (olduğu gibi yazılmalı). */
  brands: string[]
  /** Sözlükte olmayan ama şirkette doğru sayılan kelimeler (küçük harf). */
  extraWords: string[]
  /** Arayüzün kalıp ifadeleri (küçük harf, "sepete ekle"): bir kelimesi tek harf farkla yanlışsa doğrusu önerilir. */
  phrases: string[]
  /** Yazım düzeni kuralları; kapalı olan kural hiç bakmaz. */
  style: {
    /** Kullanıcıya "sen" denir; "siz" hitabı bulgu olur. */
    informalAddress: boolean
    /** Düğmeler Her Kelime Büyük (bağlaçlar küçük). */
    buttonTitleCase: boolean
    /** Boş durum ve mesaj başlıkları cümle düzeninde. */
    messageSentenceCase: boolean
  }
  /** İkinci göz için: ürünün tek cümlelik tanımı ("Türkiye'de bir e-ticaret sitesi"). */
  product: string
  /** İkinci göz için: şirketin gerçek arayüz metinlerinden örnekler (dil ve üslup). */
  examples: string[]
}

/** Tasarım sisteminin denetlenen kuralları. Kapalı olan kural hiç bakmaz (varsayılan: hepsi kapalı). */
export interface SystemConfig {
  /**
   * Köşe (radius) rol kuralları: emekli token, kenardan kenara yüzey, kapsül, mobilde üst sınır, iç içe köşe.
   * Token adlarının `radius/none|small|default|medium|large|pill` olmasını bekler (src/lib/radius.ts).
   */
  radiusRules: boolean
  /** Metin ya da ikon bir zemin token'ına (`feedback/*`) bağlıysa doğru role (`foreground/feedback/*`) çevir. */
  roleRules: boolean
  /** Bileşenlerde `Surface` varyantı (Desktop / Small Devices) ekran genişliğine uymalı. */
  surfaceRule: boolean
  /** Token denetiminin hiç bakmadığı bileşenler (adında geçen parça; logo, tarayıcı çubuğu gibi genel olanlar zaten dışarıda). */
  skipComponents: string[]
  /** Renkleri bilerek elle seçilen tematik bileşenler: içlerindeki elle renk bulgu sayılmaz. */
  themedComponents: string[]
}

/** Ürün verisinin geldiği yer. Kurulumda biri seçilir; hiçbiri seçilmezse ürün kartı doldurma kapalıdır. */
export type DataSource =
  /** company/products.csv: derlemede plugin'e gömülür. */
  | { kind: 'file'; csv: string }
  /** Herkese açık CSV adresi (Google E-Tablolar "Web'de yayınla → CSV" bağlantısı ya da herhangi bir CSV). */
  | { kind: 'csv-url'; url: string }
  /** Airtable tablosu. Anahtar pakete gömülür: yalnızca bu tabloyu okuyabilen dar anahtar kullanılır. */
  | { kind: 'airtable'; baseId: string; table: string; view: string; token: string }
  /** Supabase tablosu (alfred.config.json'daki Supabase projesinden, publishable anahtarla okunur). */
  | { kind: 'supabase'; table: string }

/** Alfred'in tanıdığı ürün alanları → kaynaktaki sütun adı. Eşlenmeyen alan boş kalır. */
export interface DataColumns {
  name: string
  seller: string
  price: string
  oldPrice: string
  image: string
  imageWide: string
  category: string
  rating: string
  reviewCount: string
}

export interface DataConfig {
  source: DataSource | null
  columns: DataColumns
  /** Ürün görsellerinin indirildiği adresler (https://cdn.ornek.com). Figma bunları derlemede ister. */
  imageDomains: string[]
  /** Uzaktan okunan veri bu kadar saat önbellekte tutulur (çağrı sınırı olan servisler için). */
  cacheHours: number
}

/** Ad, telefon, sipariş no gibi üretilen alanların şirkete göre biçimi. */
export interface FieldsConfig {
  /** Sipariş numarası kalıbı: # rakam, diğer karakterler olduğu gibi ("2#######42#"). Boşsa 12 haneli rastgele. */
  orderNumber: string
  /** Kupon kodunun kelime kısmı ("YENI", "SEPET"); sonuna tutar eklenir. */
  couponWords: string[]
}

/** Karttaki bir hedef: bir katman ya da bir bileşen özelliği. */
export interface CardTarget {
  /** Katman adı (kartın içinde, birebir; büyük/küçük harf ve kütüphane öneki önemsiz). */
  layer?: string
  /** Bileşen özelliği adı (TEXT, VARIANT ya da BOOLEAN; kartın kendisinde ya da içindeki kopyalarda). */
  property?: string
  /** Yazılacak metin kalıbı; {} değerin yeri ("{} TL", "({})"). */
  template?: string
  /** Değerin biçimi: price 1.299,90 · number 1.240 · rating 4,5 · text olduğu gibi. */
  format?: 'text' | 'price' | 'number' | 'rating'
  /** Değer boşsa katman gizlenir (eski fiyat yoksa üstü çizili fiyat görünmesin). */
  hideWhenEmpty?: boolean
  /** VARIANT özelliğinde değer çevirisi ("4.5" → "4,5 Yıldız"). */
  map?: Record<string, string>
}

export interface CardMapping {
  /** Kartın ana bileşeninin (ya da varyant setinin) Figma'daki adı. */
  component: string
  /** Ürün alanı (DataColumns anahtarı ya da kaynaktaki herhangi bir sütun adı) → karttaki hedef(ler). */
  fields: Record<string, CardTarget[]>
}

export interface CompanyConfig {
  /** Şirketin adı. Boşsa plugin kurulmamış sayılır. */
  company: string
  plugin: { id: string; name: string }
  supabase: SupabaseConfig | null
  libraries: LibraryConfig[]
  system: SystemConfig
  writing: WritingConfig
  team: TeamConfig
  data: DataConfig
  fields: FieldsConfig
  cards: CardMapping[]
}

export const EMPTY_CONFIG: CompanyConfig = {
  company: '',
  plugin: { id: 'alfred-open', name: 'Alfred' },
  supabase: null,
  libraries: [],
  system: { radiusRules: false, roleRules: false, surfaceRule: false, skipComponents: [], themedComponents: [] },
  writing: {
    brands: [],
    extraWords: [],
    phrases: [],
    style: { informalAddress: false, buttonTitleCase: false, messageSentenceCase: false },
    product: '',
    examples: []
  },
  team: { admins: [], profileNames: {}, members: [], mentor: null },
  data: {
    source: null,
    columns: { name: '', seller: '', price: '', oldPrice: '', image: '', imageWide: '', category: '', rating: '', reviewCount: '' },
    imageDomains: [],
    cacheHours: 24
  },
  fields: { orderNumber: '', couponWords: [] },
  cards: []
}
