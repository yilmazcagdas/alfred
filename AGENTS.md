# Alfred · yapay zekâ için kurulum ve çalışma rehberi

Bu dosya, depoyu açan kodlama yardımcısı içindir (Claude Code, Cursor, Codex ya da benzeri). Görevin: bu boş Alfred'i, karşındaki kişinin şirketi için kurmak. Karşındaki kişi büyük olasılıkla tasarımcıdır; terminal kullanmaz. Komutları sen koşarsın, ona yalnızca karar ve bilgi sorarsın.

## Temel kurallar

1. **Şirkete özgü hiçbir şey `src/` altına yazılmaz.** Yazacağın tek yer `company/` klasörüdür. Kod onu `scripts/configure.mjs` ile `src/config/generated.ts` dosyasına çevirir; o dosyayı elle düzenleme.
2. **`company/` depoya girmez** (`.gitignore`). Commit ve push yalnızca kişi isterse; öncesinde `npm run leak-check` sıfır bulgu vermeli.
3. **Gizli anahtar yazma.** `company/alfred.config.json` içindeki her şey derlenen pakete gömülür ve plugin'i açan herkes görebilir. Supabase için yalnızca *publishable* anahtar yazılır; `service_role` ya da `secret` anahtarı, Slack adresi, yapay zekâ API anahtarı buraya girmez (onlar Supabase secret'ıdır).
4. **Uydurma.** Kütüphane dosya kimliği, kütüphane adı, kişi adı gibi bilgileri tahmin etme; kişiden al ya da Figma'dan oku. Figma'daki adlar ekranda yazdığı gibi, birebir yazılır.
5. Plugin çalışırken yapay zekâ kullanmaz; mantık deterministiktir. Tek isteğe bağlı istisna obfedes · İkinci göz'dür ve Supabase üzerinden çalışır.
6. Gerçek kişi, şirket ya da ürün verisini örnek dosyalara (`company.example/`) koyma; örnekler kurgusaldır.
7. Arayüz ve yazım denetimi Türkçedir. Yeni arayüz metni yazarsan sade Türkçe yaz.

## Kurulum akışı

Sırayla ilerle; her adımın sonunda doğrulamayı yap, sonra devam et.

### 0. Hazırlık

**Çalıştığın yer.** Kurulum kişinin kendi bilgisayarında yapılır: Figma geliştirme plugin'ini yalnızca bilgisayardaki bir klasörden yükler. Komut koşamıyorsan ya da dosya yazamıyorsan (sohbet penceresi) veya bulutta çalışıyorsan kişiye açıkça söyle: "Bunu ancak bilgisayarında çalışan bir yapay zekâ aracıyla (Claude Code, Cursor, Codex) kurabilirim." Devam etme.

**Depo.** Kişi yalnızca bağlantıyı verdiyse depoyu indir ve o klasörde çalış:

```
git clone https://github.com/yilmazcagdas/alfred.git ~/Alfred
```

- Klasör zaten varsa yeniden indirme; içinde `git pull` koş.
- Mac'te git yoksa komut Apple'ın "komut satırı geliştirici araçları" penceresini açar. Kişiye **Yükle**'ye basmasını ve bitince haber vermesini söyle. Windows'ta git git-scm.com'dan kurulur.
- Git kurulamıyorsa ZIP yolunu tarif et: depo sayfası → yeşil **Code** → **Download ZIP** → ZIP'i aç → klasörü bu araçta aç.

**Node.js.** `node --version` 20 ya da üstü olmalı. Yoksa ya da eskiyse:
- Homebrew varsa (`brew --version`) `brew install node` ile kendin kur.
- Yoksa kişiye tarif et: nodejs.org → **LTS** sürümünü indir → kurulum dosyasını aç, adımları onayla → bu aracı kapatıp yeniden aç (yeni terminal Node'u görsün).
- Kişinin onayı olmadan yönetici parolası (`sudo`) isteyen komut koşma.

**Figma.** Kişiye baştan sor: Figma **masaüstü** uygulaması var mı (figma.com/downloads)? Tarayıcıdaki Figma geliştirme plugin'i yükleyemez; son adımda takılmasın.

Sonra:
- `npm install` koş.
- `npm test` ve `npm run build` koş: ikisi de temiz olmalı. Bu, depo sağlam demektir (henüz `company/` yok, plugin "kurulmamış" derlenir).

### 1. Şirket ve plugin
Sor: şirketin (ya da ürünün) adı; plugin Figma'da hangi adla görünsün (varsayılan "Alfred").

`company/alfred.config.json` yaz ([company.example/alfred.config.json](company.example/alfred.config.json) biçiminde):
- `company`: şirket adı. Boşsa plugin kurulmamış sayılır.
- `plugin.id`: geliştirme için herhangi bir benzersiz dizgi olur (`alfred-<şirket>`). Kişi plugin'i kuruluşunda yayınlayacaksa, Figma'nın verdiği kimliği yazar (Figma masaüstü → Plugins → Development → New plugin… adımında oluşan `manifest.json` içindeki `id`).
- `supabase`: şimdilik `null`.

Doğrula: `npm run configure` "Ayar: <şirket>" yazmalı.

### 2. Tasarım sistemi kütüphaneleri → [setup/tarifler/kutuphaneler.md](setup/tarifler/kutuphaneler.md)
Sihirli Sayı Bulucu, Detach Avcısı ve Karantina bununla açılır. Kişinin tasarım sistemi yoksa bu adımı atla; o araçlar "Kurulum gerekli" olarak kalır.

### 3. Yazım kuralları → [setup/tarifler/yazim-kurallari.md](setup/tarifler/yazim-kurallari.md)
obfedes kurulumsuz da çalışır (Türkçe yazım denetimi). Bu adım şirketin marka adlarını, kendi kelimelerini, kalıp ifadelerini ve yazım düzenini ekler.

### 4. Ekip → [setup/tarifler/ekip.md](setup/tarifler/ekip.md)
İsteğe bağlı: yöneticiler, ekip fotoğrafları, rehber karakter.

### 5. Veri Giriş Uzmanı → [setup/tarifler/veri-giris.md](setup/tarifler/veri-giris.md)
İsteğe bağlı: kartların şirketin kendi verisiyle (dosya, Google E-Tablolar, Airtable ya da Supabase) dolması. Sektör fark etmez: ürün, maç, otel, ilan, etkinlik kartı. Kişinin kendi tablosu ve kendi kart bileşeni kullanılır; ikisi de Alfred'e uydurulmaz. Ad, telefon, adres gibi alanlar kurulumsuz çalışır.

### 6. Supabase → [setup/tarifler/supabase.md](setup/tarifler/supabase.md)
İsteğe bağlı: ortak "Yoksay" listeleri, geri bildirim, kullanım sayımı, canlı XoX, İkinci göz. Tek kişilik kullanımda gerekmez.

### 7. Derle ve Figma'ya ekle
- `npm run build`. Hata verirse `scripts/configure.mjs` hangi dosyada neyin eksik olduğunu yazar; düzelt, yeniden derle.
- Kişiye söyle: Figma **masaüstü** uygulamasında bir dosya aç → **Plugins → Development → Import plugin from manifest…** → bu klasördeki `manifest.json`. Sonra Plugins → Development → Alfred.
- Her yeniden derlemeden sonra plugin'i Figma'da kapatıp açması yeterli.
- Dosya kartı, Açık Yorumlar ve kütüphane araçları için plugin içinden kendi Figma anahtarını bir kez girer (Bildirimler → Bağlan; hangi izinlerin seçileceği o ekranda yazar).

### 8. Ekibe dağıtma
Plugin açık dosyanın kimliğini (`figma.fileKey`) kullanır; bunun için manifest'te `enablePrivatePluginApi` açıktır. Denenmiş iki yol: geliştirme içe aktarması (yukarıdaki) ve **kuruluş içi yayın** (plugin'i yalnızca kendi kuruluşuna yayınlamak). Figma bu alanı kuruluşa özel plugin'ler için tanımlar; Community'ye herkese açık yayında dosya kimliği gelmeyebilir ve ona dayanan özellikler (dosya kartı, yorumlar, kütüphane araçları) çalışmaz. Yayınlamadan önce Figma'nın güncel plugin manifest dokümanına bak. Kuruluş içi yayında herkes aynı derlenmiş paketi kullanır; ayar değişince yeniden derleyip yeniden yayınlarsın.

## Kurulumdan sonra: kodda değişiklik

- Saf mantık `src/lib/*` (testli), Figma tarafı `src/scan/*` ve `src/notify/*`, arayüz `src/ui/*`, şirket ayarı `src/config/*`.
- Araç listesi ve hangi aracın ne kurulum istediği: `src/features.ts` (`FEATURES`, `setupNeeded`, `availability`).
- Yeni bir şirket bilgisi gerekiyorsa: `src/config/types.ts` tipine alan ekle, `scripts/company.mjs` içinde oku ve doğrula, `company.example/` profiline örneğini koy, kodda `config()` ile oku. Sabit olarak koda yazma.
- **Bir aracı şirketine göre değiştirmek** (kişi "şu alan dolmuyor", "bu kural bizde farklı" derse): aracın kuralı `src/lib/` altındaki saf dosyadadır (örnek: Veri Giriş Uzmanı alanları `fake-data.ts`, kartlar `card-map.ts`; fiyat `prices.ts`; tarih `dates.ts`). Önce o dosyanın testine kişinin örneğini ekle, sonra kuralı değiştir. Kural şirkete özgüyse koda değil ayara taşı (yukarıdaki madde).
- **Yeni araç eklemek:** `src/features.ts` içinde `FeatureId` ve `FEATURES` satırı (açıklama en fazla 45 karakter) + `availability` kuralı; ekran `src/ui/<Ad>Screen.tsx` ve `src/ui.tsx` içindeki yönlendirme; Figma'ya dokunan kısım `src/scan/`, saf mantık ve testi `src/lib/`. Mevcut bir aracı örnek al (Karakter Sayacı en küçüğü).
- Her değişiklikten sonra `npm test` ve `npm run build`. Kullanıcıya teslim edilen her turda `src/version.ts` içindeki `HISTORY` başına satır ekle ve `package.json` sürümünü aynı yap.
- `npm run leak-check`: depoya girecek dosyalarda anahtar, proje adresi ya da gömülü fotoğraf kalmadığını denetler.

## Bilinen sınırlar

- **Akışları Diz** (ekran adlandırma ve dizme) ve dosya kuralı bildirimleri (dosya adı, kapak, akış düzeni) bu sürümde yok; ana ekranda görünmezler (`shelved`). Şirketten şirkete tamamen değişen kurallara dayanırlar; veriyle tanımlanır hâle getirilmeleri sürüyor.
- Veri Giriş Uzmanı kartlar arası hesap yapmaz (sepet toplamı gibi); yalnızca eşlenen alanlara veri yazar.
- Yazım denetimi yalnızca Türkçe; tarih ve fiyat araçları Türkçe ay adlarını, gün-ay-yıl sırasını ve TL biçimini (1.299,90 TL) tanır.
- Bileşen Terzisi ve Son Kontrol rafta (`shelved`).
