# Tarif: Veri Giriş Uzmanı (veri ve kartlar)

**Dosyalar:** `company/data.json`, isteğe bağlı `company/products.csv`, `company/cards.json`
**Açtığı şey:** kartların şirketin kendi verisiyle dolması

"Kart" bir tablonun tek satırını gösteren bileşen: e-ticarette ürün kartı, bahiste maç kartı, seyahatte otel kartı, ilan sitesinde ilan kartı. Sektör fark etmez; tablodaki sütun karttaki katmana yazılır.

Kurulumsuz da çalışan kısım: ad, telefon, adres, e-posta, sipariş no, kargo, kupon, vergi no gibi alanlar ve "Chip Text" / "Lorem ipsum" gibi yer tutucular. Bunları Alfred kendisi üretir; dış veri gerekmez. Bu tarif yalnızca kartlar için.

İki iş var. Sırayla yap:

1. **Veri:** kayıtlar nerede, hangi sütun ne?
2. **Kart:** şirketin kart bileşeninde hangi veri hangi katmana gider?

## 1. Veri kaynağı

Kişiye sor: "Kartlarına gelecek veri nerede duruyor?" Kaynağı ve kayıt sayısını öğren. Örnek liste yoksa, örnek profildeki gibi ([company.example/products.csv](../../company.example/products.csv)) kurgusal bir CSV'yi onunla birlikte hazırla.

| Kaynak | `source` | Kişiden ne alınır |
|---|---|---|
| Elindeki dosya (Excel, CSV) | `{ "kind": "file", "file": "products.csv" }` | Dosyayı CSV olarak kaydetsin (Excel: Farklı Kaydet → CSV UTF-8). `company/products.csv` olarak koy. 2 MB'a kadar; plugin'e gömülür, ağ gerekmez. |
| Google E-Tablolar | `{ "kind": "csv-url", "url": "…" }` | Dosya → Paylaş → **Web'de yayınla** → ilgili sayfa → **Virgülle ayrılmış değerler (.csv)** → Yayınla. Çıkan bağlantı `url` olur. Bu bağlantıyı bilen herkes tabloyu okuyabilir; kişiye söyle. |
| Başka bir CSV adresi | `{ "kind": "csv-url", "url": "…" }` | https ile başlayan, doğrudan CSV dönen adres. |
| Airtable | `{ "kind": "airtable", "baseId": "app…", "table": "Ürünler", "view": "", "token": "pat…" }` | Taban ve tablo adı (bağlantıdaki `app…` ve `tbl…`). Anahtar: airtable.com/create/tokens → izin yalnızca `data.records:read`, erişim yalnızca bu taban. **Anahtar plugin paketine gömülür**; geniş yetkili anahtar verme. Ücretsiz planda aylık çağrı sınırı var; `cacheHours` (varsayılan 24) çağrıyı azaltır. |
| Supabase | `{ "kind": "supabase", "table": "urunler" }` | Önce [supabase.md](supabase.md) ile bağlantı. Tabloda publishable anahtarla okumaya izin veren kural olmalı: `create policy "oku" on public.urunler for select to anon using (true);` |

### Sütunlar

Kaynağın başlık satırını gör: dosyayı oku ya da kişiden ilk birkaç satırı iste. Uzak bir adresi kendin okuyabiliyorsan, önce kişiden izin al. Sonra Alfred'in alanlarını **kişinin kendi sütun adlarıyla** eşle. Tabloyu değiştirtme.

| Alan | Ne | Not |
|---|---|---|
| `name` | Satırın başlığı (ürün adı, maç, otel adı…) | Zorunlu; başlığı boş satır atlanır |
| `seller` | Satıcı / mağaza | Mağaza alanlarını da besler |
| `price` | Güncel fiyat | "1.299,90", "1299.90", "₺1.299" hepsi okunur |
| `oldPrice` | Üstü çizili eski fiyat | Fiyattan büyük değilse "indirim yok" sayılır |
| `image` | Kare görsel adresi | Airtable ek alanı da olur |
| `imageWide` | Yatay görsel adresi | Yoksa boş bırak |
| `category` | Kategori | Ekranda kategori seçimi bundan çıkar |
| `rating` | Puan (0–5) | |
| `reviewCount` | Yorum sayısı | |

`name` dışındakiler isteğe bağlı; karşılığı yoksa boş bırak (fiyat, eski fiyat, puan, yorum sayısı e-ticaret içindir). Eşlenmeyen sütunlar kaybolmaz: kart eşlemesinde sütunun kendi adıyla kullanılır. Örnek, bahis sitesi: `name` → "Maç", `category` → "Lig"; "Oran 1", "Oran X", "Oran 2", "Saat" sütunları kart eşlemesinde kendi adlarıyla yazılır.

### Görsel adresleri

Figma, plugin'in görsel indirebileceği adresleri derlemede ister.

- `file` kaynağında adresleri betik CSV'den kendisi çıkarır.
- Uzak kaynakta bir örnek görsel adresine bak, kökünü (`https://cdn.ornek.com`) `imageDomains` listesine yaz. Görseller birden çok yerden geliyorsa hepsini yaz.

### Şirkete göre biçimler (isteğe bağlı)

```json
"fields": { "orderNumber": "7########", "couponWords": ["HOSGELDIN", "SEPET"] }
```

- `orderNumber`: şirketin sipariş numarası kalıbı. `#` bir rakam, diğer karakterler olduğu gibi kalır. Kişiye gerçek bir sipariş numarası sor ve kalıba çevir. Boşsa 12 haneli rastgele numara üretilir ve yalnızca "Sipariş no" etiketli alanlar tanınır.
- `couponWords`: kupon kodlarının kelime kısmı.

### Örnek `company/data.json`

```json
{
  "source": { "kind": "csv-url", "url": "https://docs.google.com/spreadsheets/d/e/…/pub?output=csv" },
  "columns": { "name": "Ürün", "seller": "Mağaza", "price": "Fiyat", "oldPrice": "Liste Fiyatı", "image": "Görsel", "category": "Kategori", "rating": "Puan", "reviewCount": "Yorum" },
  "imageDomains": ["https://cdn.ornek.com"],
  "cacheHours": 24,
  "fields": { "orderNumber": "", "couponWords": [] }
}
```

**Doğrula:** `npm run configure` hatasız bitmeli. Ardından `npm run build`; kişi plugin'i kapatıp açar.

## 2. Kart eşlemesi

1. Kişi Figma'da kendi kartının **bir kopyasını** seçer, Veri Giriş Uzmanı'nı açar ve **Kartı tanıt**'a basar.
2. Çıkan metni (bileşen adı, özellikler ve seçenekleri, katman yolları) kopyalayıp sana yapıştırır.
3. Sen `company/cards.json` yazarsın.

Figma bağlantın (MCP) varsa 1. ve 2. adımlar yerine kartı kendin okuyabilirsin.

```json
{
  "cards": [
    {
      "component": "Product Card",
      "fields": {
        "name": { "layer": "Title" },
        "price": { "layer": "Price", "template": "{} TL" },
        "oldPrice": { "layer": "Old Price", "template": "{} TL", "hideWhenEmpty": true },
        "image": { "layer": "Image" },
        "rating": { "property": "Rating" },
        "reviewCount": { "layer": "Review Count", "template": "({})" },
        "Kargo": { "property": "Free Shipping" }
      }
    }
  ]
}
```

| Alan | Kural |
|---|---|
| `component` | "Kartı tanıt" çıktısındaki `component` değeri, birebir. Varyant setinin adı yeter. |
| `fields` anahtarı | Alfred alanı (`name`, `price`…) ya da kaynaktaki bir sütunun adı. |
| `layer` | Çıktıdaki katman yolunun **son parçası** (katman adı). Kartta aynı adlı birden çok katman varsa: metin için metin katmanı, görsel için şekil seçilir. Katman bir kopya ya da kapsa içindeki ilk görünür metne yazılır. |
| `property` | Çıktıdaki `properties` adı. TEXT özelliğe metin yazılır. VARIANT özelliğe değer seçeneklerden biriyle aynıysa yazılır (büyük/küçük harf önemsiz; Figma varyantında virgül olamadığı için 4,5 ile 4.5 aynı sayılır); değilse `map` ile çevir: `"map": { "Ücretsiz Kargo": "Ücretsiz" }`. BOOLEAN özellik değer doluysa (ya da evet/var/true) açılır. |
| `template` | Değerin etrafındaki sabit yazı; `{}` değerin yeri. Kartta "TL" ayrı bir katmansa template kullanma. |
| `format` | `price` (1.299,90), `number` (1.240), `rating` (4,5), `text`. Fiyat, puan ve yorum sayısında kendiliğinden seçilir. |
| `hideWhenEmpty` | Değer boşsa katman gizlenir, doluysa yeniden görünür. Eski fiyat ve rozetler için. |

Bir alan birden çok yere yazılabilir: hedefleri liste olarak ver (`"price": [{ … }, { … }]`). Kartın birden çok türü varsa (liste kartı, sepet satırı…) her biri için ayrı bir `cards` girdisi yaz. Kartın içindeki bir bilgi veride yoksa o alanı eşleme; o katman olduğu gibi kalır.

**Doğrula:**

1. `npm run configure && npm run build`. Kişi plugin'i kapatıp açar.
2. Kişi kartlı bir ekranı seçer: Veri Giriş Uzmanı "Kartlar · N kart" demeli.
3. **Doldur.** "Doldurulanlar" listesinde her kartın altında yazılamayan alan varsa nedeni yazar: katman bulunamadı, seçenek yok... Eşlemeyi ona göre düzelt.

## Bilinen sınırlar

- Kart eşlemesi "bu alana bu veriyi yaz" işini yapar. Kartlar arası hesap yapmaz: sepet toplamı, sipariş özetinde kalemlerin toplamı gibi. Toplamları Fiyat Düzenleyici düzeltir.
- Birden çok kartlı bir ekranda her karta farklı kayıt gelir. Kayıt sayısı kart sayısından azsa kayıtlar baştan tekrar eder. Aynı tohumla masaüstü ve mobil ekranlar aynı kayıtları alır.
- Kurulumsuz alanlar bir metin katmanında tek bilgi bekler. Telefon ile e-posta aynı katmanda alt alta duruyorsa ("Telefon: …" ↵ "E-posta: …") o katman dolmaz. Şirketin kartları böyleyse `src/lib/fake-data.ts` içindeki `detectField` satır satır bakacak şekilde genişletilebilir.
