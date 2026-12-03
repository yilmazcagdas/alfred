// Alfred sürümü ve sürüm geçmişi. Tek kaynak burası; package.json'daki "version" aynı tutulur (test kontrol eder).
//
// Biçim: MAJOR.MINOR.PATCH
//   MINOR  Tasarımcının gördüğü yeni yetenek: yeni araç ya da yeni kontrol. PATCH sıfırlanır.
//   PATCH  Düzeltme, yanlış alarm, metin, görünüm, hız.
// Geçmiş en yeni önce; her satır tasarımcının anlayacağı kısa Türkçe.

export type Release = { version: string; date: string; notes: string[] }

export const HISTORY: Release[] = [
  {
    version: '0.2.1',
    date: '2026-12-03',
    notes: ['Veri Giriş Uzmanı sektörden bağımsız: "Ürün kartları" yerine "Kartlar"; ürün, maç, otel, ilan kartı aynı yolla dolar', 'Kart doldururken 4,6 gibi ondalık değer, varyanttaki 4.6 seçeneğiyle eşleşir (Figma varyantında virgül olamaz)', 'Akışları Diz açık sürüm hazır olana kadar ana ekranda görünmez']
  },
  {
    version: '0.2.0',
    date: '2026-12-03',
    notes: ['Veri Giriş Uzmanı geldi: ad, telefon, adres, sipariş no ve yer tutucular kurulumsuz dolar', 'Ürün kartları şirketin kendi verisiyle dolar (dosya, Google E-Tablolar, Airtable ya da Supabase); kart Kartı tanıt ile kurulumda eşlenir']
  },
  {
    version: '0.1.2',
    date: '2026-12-03',
    notes: ['Logo jenerik: ortadaki marka işareti yerine Alfred papyonu (açılış animasyonu dahil)']
  },
  {
    version: '0.1.1',
    date: '2026-12-03',
    notes: ['Açılıştaki "RECHECK_UPDATES" hatası giderildi; kullanılmayan kütüphane güncelleme düğmesi kalktı', 'Figma anahtarı yokken zil ayrıca uyarı saymıyor, Dosya kartı zaten söylüyor']
  },
  {
    version: '0.1.0',
    date: '2026-12-03',
    notes: ['Açık sürümün ilk hâli: şirket bilgisi kurulumla gelir, kurulum istemeyen araçlar hemen çalışır']
  }
]

export const VERSION = HISTORY[0].version
