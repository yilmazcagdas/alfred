# Tarif: tasarım sistemi kütüphaneleri

**Dosya:** `company/libraries.json` · **Açtığı araçlar:** Sihirli Sayı Bulucu, Detach Avcısı, Karantina

## Kişiye sor

Tasarım sisteminizin Figma kütüphane dosyalarının bağlantılarını iste. Her biri için:

1. **Bağlantı** (`https://www.figma.com/design/<kimlik>/<ad>`). `fileKey`, bağlantıdaki `<kimlik>` kısmıdır.
2. **Dosyanın Figma'daki adı**, birebir (ör. `[Library] Temel`). Değişken kütüphaneleri bu adla tanınır; bir harf farkı "ekli değil" demektir.
3. **Görevi** (`role`):
   - `tokens`: renk, boşluk, köşe gibi değişkenleri ve metin stillerini yayınlayan dosya. Sihirli Sayı Bulucu önerilerini buradan alır.
   - `components`: bileşen kütüphanesi (birden çok olabilir: web, mobil…).
   - `utilities`: kapak, akış başlığı gibi yardımcı bileşenler.
4. **Kısa adı** (`label`): arayüzde görünecek ad (ör. `Temel`). Her kütüphanede farklı olmalı.

Figma MCP bağlantın varsa adı ve kimliği kişiden istemek yerine bağlantıdan kendin okuyabilirsin; yine de rolü kişiye doğrulat.

## Yaz

```json
{
  "libraries": [
    { "role": "tokens", "name": "[Library] Temel", "label": "Temel", "fileKey": "…" },
    { "role": "components", "name": "[Library] Kit - Web", "label": "Kit – Web", "fileKey": "…" }
  ]
}
```

`variables` (isteğe bağlı, true/false): kütüphane değişken yayınlıyor mu. Varsayılan: `tokens` rolünde true, diğerlerinde false. Değişken yayınlayan bir `components` ya da `utilities` kütüphanesi varsa true yaz; Karantina, değişken yayınlayan her sistem kütüphanesinin iş dosyasında ekli olmasını bekler ve eksikse hiçbir şeye dokunmaz.

## Kurallar (isteğe bağlı)

Aynı dosyaya `rules` eklenebilir. Hepsi varsayılan olarak **kapalıdır**; yalnızca şirketin tasarım sistemi gerçekten böyle çalışıyorsa aç, yoksa araç şirketin kuralı olmayan şeyleri bulgu diye gösterir.

```json
"rules": {
  "radiusRules": false,
  "roleRules": false,
  "surfaceRule": false,
  "skipComponents": [],
  "themedComponents": []
}
```

| Alan | Açıkken |
|---|---|
| `radiusRules` | Köşe bağlı olsa da doğru token mı diye bakar (kenardan kenara yüzey, kapsül, mobilde üst sınır, iç içe köşe, emekli token). Token adları `radius/none`, `small`, `default`, `medium`, `large`, `pill` olmalı; kural ayrıntısı `src/lib/radius.ts` |
| `roleRules` | Metin ya da ikon `feedback/…` zemin token'ına bağlıysa `foreground/feedback/…` ya da `icon/color/feedback/…` önerir |
| `surfaceRule` | Bileşenin `Surface` varyantı (`Desktop` / `Small Devices`) ekran genişliğine uymuyorsa Detach Avcısı bildirir |
| `skipComponents` | Token denetiminin hiç bakmayacağı bileşen adları (adında geçmesi yeter). Logo, ödeme rozeti, durum çubuğu, klavye, tarayıcı çubuğu zaten dışarıdadır |
| `themedComponents` | Renkleri bilerek elle seçilen bileşenler (kampanya vitrini gibi): içlerindeki elle renk bulgu sayılmaz |

Kişiye her birini tek cümleyle anlat ve "sizde böyle mi?" diye sor; emin değilse kapalı bırak.

## Bilmen gerekenler

- Kütüphanenin **içeriği** (bileşenler, stiller, değişkenler) dosyaya yazılmaz; plugin her açılışta Figma'dan canlı okur. Bunun için tasarımcının plugin içinden girdiği Figma anahtarında `library_content:read` izni gerekir.
- Sihirli Sayı Bulucu önerilerini `tokens` kütüphanesinin adında "Semantic" geçen değişken koleksiyonundan alır; yoksa adında "Core" ya da "Component" geçmeyenlerden. Token adlarının `gap/…`, `padding/…`, `radius/…`, `stroke/size/…`, `foreground/…`, `icon/…`, `stroke/color/…`, `background|surface|bg/…` ile başlaması beklenir (`src/lib/tokens.ts`). Şirketin adlandırması farklıysa bunu kişiye söyle: araç çalışır ama daha az öneri verir.
- Plugin sistem kütüphanesi dosyalarının kendisine asla yazmaz; orada açılırsa araçlar yalnızca okur ya da hiç çalışmaz.

## Doğrula

1. `npm run configure` kütüphane sayısını yazmalı; hata varsa hangi satırda olduğunu söyler.
2. `npm run build`, kişi plugin'i yeniden açar: üç aracın kartındaki "Kurulum gerekli" kalkmış olmalı.
3. Kişi, token kütüphanesi ekli bir iş dosyasında Sihirli Sayı Bulucu'yu açar. "Token kütüphanesi bu dosyada ekli değil" derse `name` Figma'daki adla birebir aynı değildir.
