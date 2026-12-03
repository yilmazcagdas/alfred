# Tarif: ekip ve rehber karakter

**Dosya:** `company/team.json` · Tamamı isteğe bağlı.

| Alan | Ne |
|---|---|
| `admins` | Kullanım ekranını ve geri bildirim gelen kutusunu görecek kişiler; Figma profil adlarıyla. Yalnızca Supabase bağlıyken anlamlıdır. Geri bildirim ekranında "alıcı" olarak bu adlar görünür |
| `profileNames` | Birinin Figma profil adı gerçek adından farklıysa: `{ "figma.profil.adi": "Gerçek Adı" }` |
| `members` | Ekip listesi: `{ "name": "…", "photo": "team/ad.png" }`. Fotoğraf isteğe bağlı; yolu `company/` klasörüne göredir |
| `mentor` | Rehber karakter: araçlarda iş temiz çıkınca kısa bir cümleyle konuşan, XoX'ta tek kişilik oyunda rakip olan kişi |

## Fotoğraflar

- `company/team/` altına koy. png, jpg ya da webp; **96×96 piksel, kare, 60 KB'tan küçük** (pakete gömülür). Büyükse küçült; küçültemiyorsan kişiden küçük hâlini iste.
- Fotoğrafı olmayan kişi baş harfleriyle görünür.
- Gerçek kişilerin adını ve fotoğrafını yalnızca kişinin onayıyla ekle. `company/` depoya girmediği için bunlar yayınlanmaz, ama derlenen plugin'i kullanan herkes görür.

## Rehber karakter

```json
"mentor": {
  "name": "Ada Yılmaz",
  "photo": "team/ada.png",
  "lines": { "text": "Metinler tertemiz.", "dates": "Tarihlerin hepsi güncel." },
  "game": { "open": ["Hazırsan başlayalım."], "win": ["Bu el senin."], "loss": ["Bu el benim."], "draw": ["Berabere."] }
}
```

- `lines` anahtarları araç kimliğidir: `text` (obfedes), `dates`, `tokens`, `detached`, `cleanup`, `imagediet`, `quarantine`. Cümle, o araçta hiç sorun kalmadığında çıkar. Yazılmayan araçta baloncuk çıkmaz.
- `game`: XoX'ta açılışta ve sonuca göre rastgele seçilen laflar (`win` = oyuncu kazandı). Boşsa rakip konuşmaz.
- Cümleleri kişi yazar ya da onaylar; ekibin kendi mizahı buraya girer. `mentor` hiç yazılmazsa baloncuk yoktur, XoX'ta rakibin adı "Alfred" olur.
