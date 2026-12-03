# Alfred

Tasarımcının alet çantası: Figma dosyasındaki bayat ya da hatalı bilgiyi bulur ve düzeltir.

Alfred bir şirketin tasarım ekibi için yazıldı. Bu depo onun **içi boş** hâlidir: şirkete özgü hiçbir şey (kütüphaneler, yazım kuralları, ekip, bağlantılar) kodda durmaz. Hepsi `company/` klasöründeki birkaç dosyadan okunur ve o dosyaları **senin yapay zekân** (Claude Code, Cursor, Codex…) seninle konuşarak doldurur.

> **English:** Alfred is a Figma plugin that finds and fixes stale or wrong content in design files (dates, prices, typos, unbound tokens, detached components, heavy images…). This repository ships empty: everything company-specific lives in a `company/` folder that your own AI coding agent fills in by following [AGENTS.md](AGENTS.md). The interface and the spell checker are Turkish for now.

## Kurulum

1. Bilgisayarında çalışan bir yapay zekâ aracı aç: **Claude Code**, **Cursor** ya da **Codex**. Sohbet pencereleri (ChatGPT, Claude sohbeti) olmaz; plugin senin bilgisayarına kurulmalı.
2. Ona şunu yaz: **"https://github.com/yilmazcagdas/alfred deposundaki AGENTS.md'yi oku ve Alfred'i şirketim için kur."** Depoyu kendisi indirir.
3. Sorduğu soruları yanıtla. Gerekirse Node.js kurdurur. İşi bitince plugin'i derler ve Figma **masaüstü** uygulamasına nasıl ekleyeceğini söyler.

Git ile uğraşmak istemezsen: bu sayfada yeşil **Code** → **Download ZIP**, ZIP'i aç, klasörü yapay zekâ aracında aç ve 2. adımdaki cümleyi yaz.

Yapay zekâ kullanmadan denemek için: `npm install && npm run build`, sonra Figma masaüstü uygulamasında **Plugins → Development → Import plugin from manifest…** ile `manifest.json` dosyasını seç. Kurulum istemeyen araçlar hemen çalışır.

## Araçlar

| Araç | Ne yapar | Kurulum |
|---|---|---|
| Tarih Sayar | Geçmişte kalmış tarihleri bulur, günceller | Gerekmez |
| Fiyat Düzenleyici | Toplam, indirim, eski fiyat ve TL yazımını düzeltir | Gerekmez |
| obfedes | Türkçe yazım denetimi, aynı metnin farklı yazımları | Gerekmez · şirket kuralları `writing-rules.json` |
| Karakter Sayacı | Seçili metnin karakter, kelime, satır sayısı | Gerekmez |
| Metni Ver | Görseldeki metni cihazda okur | Gerekmez |
| OKB Birey | Gizli, boş, adsız, section dışı katmanlar | Gerekmez |
| Min-Max Testi | Metin ve sayının hangi değerde taştığını bulur | Gerekmez |
| Fit Görsel | Ağır görselleri küçültür, sıkıştırır | Gerekmez |
| Sihirli Sayı Bulucu | Token'a bağlı olmayan renk ve ölçüleri bağlar | `libraries.json` |
| Detach Avcısı | Koparılmış bileşen ve metin stillerini geri bağlar | `libraries.json` |
| Karantina | Sistem dışı stil, değişken ve bileşen bağlarını koparır | `libraries.json` |
| Veri Giriş Uzmanı | Ad, telefon, adres, sipariş no ve yer tutucuları doldurur; kartları (ürün, maç, otel, ilan…) şirketin kendi verisiyle doldurur | Alanlar: gerekmez · Kartlar: `data.json` + `cards.json` (dosya, Google E-Tablolar, Airtable ya da Supabase) |

Dosya kartı ve Açık Yorumlar, tasarımcının kendi Figma anahtarıyla çalışır (plugin içinden girilir). Ekip özellikleri (ortak "Yoksay" listesi, geri bildirim, kullanım sayımı, canlı XoX, obfedes · İkinci göz) isteğe bağlıdır ve bir Supabase projesi ister.

## Geliştirme

```
npm install
npm test          # testler company.example/ profiliyle koşar
npm run build     # company/ varsa onunla, yoksa kurulmamış derler
npm run leak-check
```

- Şirket ayarının biçimi: [src/config/types.ts](src/config/types.ts); örnek: [company.example/](company.example/).
- `company/` depoya girmez (`.gitignore`). İçindeki anahtarlar derlenen pakete gömülür; yalnızca herkese açık (publishable) anahtar kullan.

## Lisans

Kod MIT ([LICENSE](LICENSE)). `assets/words/` altındaki kelime listeleri ve onlardan üretilen dosya CC BY-SA 4.0 ([assets/words/LICENSE](assets/words/LICENSE)).
