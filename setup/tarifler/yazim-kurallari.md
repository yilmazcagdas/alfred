# Tarif: yazım kuralları

**Dosya:** `company/writing-rules.json` · **Etkilediği araç:** obfedes (ve bağlıysa İkinci göz)

obfedes bu dosya olmadan da Türkçe yazım denetimi yapar. Buradaki her alan isteğe bağlıdır; bilmediğini boş bırak.

## Kişiye sor (ya da kaynaklardan çıkar)

Kişinin yazım rehberi, ürün metinleri ya da ekran görüntüleri varsa onları iste ve alanları oradan doldur; sonra çıkardıklarını kişiye onaylat.

| Alan | Ne | Örnek |
|---|---|---|
| `product` | Ürünün tek cümlelik tanımı (İkinci göz için) | "Türkiye'de bir market alışverişi uygulaması" |
| `brands` | Yazımı sabit marka ve ürün adları, doğru yazımıyla. Yanlış büyük/küçük harf bulgu olur; bu kelimelere Türkçe harf önerilmez | `["ÖrnekPay"]` |
| `extraWords` | Sözlükte olmayıp şirkette doğru sayılan kelimeler (küçük harf, yalnızca harf) | `["taksit"]` |
| `phrases` | Düğme ve sekmelerde hep aynı geçen kalıp ifadeler (küçük harf). Bir kelimesi tek harf yanlışsa doğrusu önerilir | `["sepete ekle"]` |
| `style.informalAddress` | Kullanıcıya "sen" mi denir? true ise "siz" hitabı bulgu olur | `true` |
| `style.buttonTitleCase` | Düğmeler Her Kelime Büyük mü yazılır? | `true` |
| `style.messageSentenceCase` | Boş durum ve mesaj başlıkları cümle düzeninde mi? | `true` |
| `examples` | 5–20 gerçek arayüz metni (İkinci göz'e üslup örneği) | `["Kupon kodunu gir"]` |

Yazım düzeni kurallarında emin değilsen `false` bırak: yanlış açılmış bir kural, her düğmede yanlış alarm demektir.

## Doğrula

1. `npm run configure` hatasız bitmeli.
2. Kişiden bilerek yanlış yazılmış birkaç metin içeren bir frame seçip obfedes'i açmasını iste (bir marka adı yanlış büyük harfle, bir kalıp ifade tek harf eksik). Bulgular beklediği gibi mi, yanlış alarm var mı sor; yanlış alarm veren kelimeyi `extraWords` ya da `brands` alanına ekle.
