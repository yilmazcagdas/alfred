// İsim tabanlı eşleme için saf yardımcılar. Figma API'sine dokunmaz, test edilebilir.
//
// Şirkete özgü ad listeleri burada yazılı değil. Ürün kartı setleri kart eşlemesinden (company/cards.json) gelir;
// müşteri/satıcı verisi alanları ve şablon bölümü için henüz ayar yok, o sorular "hayır" döner.

import { config } from '../config'
import { mappingFor } from './card-map'

/** Atomik tasarım önekleri; ad karşılaştırmasında atılır. */
const LIBRARY_PREFIXES = ['Atoms / ', 'Molecules / ', 'Organisms / ']

/** `Atoms / Seller Name` → `Seller Name`. Önek yoksa adı olduğu gibi döner. */
export function stripLibraryPrefix(name: string): string {
  const trimmed = name.trim()
  for (const prefix of LIBRARY_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length).trim()
    }
  }
  return trimmed
}

/** Figma component property anahtarındaki `#id` ekini atar: `Title#15:0` → `Title`. */
export function cleanPropertyKey(key: string): string {
  const hash = key.lastIndexOf('#')
  return hash === -1 ? key : key.slice(0, hash)
}

/** Karşılaştırma için normalize: büyük/küçük harf ve fazla boşluk farkını yok sayar. */
export function normalizeName(name: string): string {
  return stripLibraryPrefix(name).replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR')
}

/** Veri doldurulan ürün kartı seti mi: şirketin kart eşlemesinde (company/cards.json) var mı. */
export function isProductCardSetName(setName: string): boolean {
  return mappingFor(setName, config().cards) !== null
}

/** Müşterinin kendi yazdığı veriyi gösteren kart mı (yorum, adres): yazım denetimi bakmaz. */
export function isCustomerCardName(_name: string): boolean {
  return false
}

/** Satıcının yazdığı veri alanı mı (ürün adı, mağaza adı): yazım denetimi bakmaz. */
export function isSellerDataName(_name: string): boolean {
  return false
}

/** Şablonların durduğu bölüm mü: araçlar içine bakmaz. */
export function isTemplateSectionName(_name: string): boolean {
  return false
}
