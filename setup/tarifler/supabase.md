# Tarif: Supabase (ekip özellikleri)

**Dosya:** `company/alfred.config.json` → `supabase` · İsteğe bağlı.

Açtıkları: obfedes ve Sihirli Sayı Bulucu'da ekipçe ortak "Yoksay" listesi (bağlı değilken liste yalnızca o cihazda tutulur), geri bildirim (megafon) ve gelen kutusu, kullanım sayımı, canlı XoX ve sıralama, obfedes · İkinci göz.

## Adımlar

1. Kişi [supabase.com](https://supabase.com) üzerinde bir proje açar (ücretsiz plan yeter). Senin Supabase bağlantın (MCP ya da CLI) varsa ve kişi izin verirse sonraki adımları sen yapabilirsin; yoksa kişiye adım adım söyle.
2. **SQL Editor**'de [supabase/schema.sql](../../supabase/schema.sql) dosyasının tamamını çalıştır. Tabloları, erişim kurallarını ve görüntü klasörünü kurar; tekrar çalıştırmak zararsızdır.
3. **Project Settings → API**: proje adresini (`https://<proje>.supabase.co`) ve **publishable** anahtarı al. `service_role` / `secret` anahtarını ASLA alma.
4. Ayara yaz:
   ```json
   "supabase": { "url": "https://<proje>.supabase.co", "key": "<publishable anahtar>" }
   ```
5. `npm run build`. Plugin'in bağlanabileceği adresler derleme anında belirlendiği için adres değişince yeniden derlemek gerekir.

## Kişiye açıkça söyle

- Publishable anahtar pakete gömülür ve gizli değildir. Koruma, şemadaki erişim kurallarıdır (RLS): bu anahtarla tablolar okunabilir ve satır eklenebilir. Tablolara hassas bilgi koymayın; daha sıkı kural isteniyorsa `schema.sql` içindeki `create policy` satırları daraltılır.
- Kullanım sayımı ve geri bildirim, kişinin Figma profil adını ve dosya adını bu projeye yazar. Ekibe bunu bildirmek kişinin sorumluluğundadır.

## İsteğe bağlı: İkinci göz

Ekran metinlerinin anlamına bir yapay zekâ modeliyle baktırır; yalnızca tasarımcı düğmeye basınca çalışır, metinler modele gider.

1. Supabase → Edge Functions → Secrets: `ANTHROPIC_API_KEY` (kişinin kendi anahtarı) ve `ALFRED_PUBLISHABLE_KEY` (ayardaki publishable anahtarla aynı).
2. `supabase/functions/claude/index.ts` dosyasını `claude` adıyla yayınla; "Verify JWT" kapalı.
3. Ara katman yalnızca tek bir küçük modele ve sınırlı uzunluğa izin verir; ücret kişinin API hesabına yazılır. Bunu kişiye söyle.

## İsteğe bağlı: yeni geri bildirimi Slack'e haber ver

`supabase/functions/slack-feedback/index.ts` dosyasının başındaki adımlar ve `schema.sql` sonundaki yorumlu blok. Slack adresi ve gizli dizgi yalnızca Supabase secret'ı olarak girilir; bu depoya ya da `company/` klasörüne yazılmaz.

## Doğrula

- `npm run configure` "Supabase var" yazmalı.
- Kişi plugin'i açar: araç ekranlarının başlığında megafon görünür; bir geri bildirim gönderir, Supabase'de `feedback` tablosunda satır oluşur.
