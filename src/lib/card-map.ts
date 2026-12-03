// Kart eşlemesi: saf mantık. Şirketin kart bileşenini (company/cards.json) ve bir ürünü alır; karttaki hangi katmana
// ya da özelliğe ne yazılacağını söyler. Figma'ya dokunmaz; yazma işi src/scan/cards.ts'te.

import type { CardMapping, CardTarget } from '../config/types'
import { formatPrice, type Product } from './products'

/** Karta yapılacak tek iş. `hide`: değer boş ve hedef "boşsa gizle" diyor. */
export interface CardWrite {
  field: string
  layer?: string
  property?: string
  value: string
  hide: boolean
  /** hideWhenEmpty olan hedefe değer yazılıyor: daha önce gizlendiyse yeniden görünür olmalı. */
  show: boolean
}

/** Karşılaştırma: büyük/küçük harf, fazla boşluk ve ı/i farkı önemsiz. */
export function normalizeName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr-TR').replace(/ı/g, 'i')
}

/** Adın son parçası ("Molecules / Product Card" → "product card"). */
const lastSegment = (name: string) => normalizeName(name.split('/').pop() ?? name)

/** Bileşen adı bu eşlemenin kartı mı. Tam ad ya da "/" ile ayrılmış son parçası tutmalı. */
export function matchesCard(componentName: string, mapping: CardMapping): boolean {
  const wanted = normalizeName(mapping.component)
  const name = normalizeName(componentName)
  return name === wanted || lastSegment(componentName) === wanted || name === lastSegment(mapping.component)
}

export function mappingFor(componentName: string, mappings: readonly CardMapping[]): CardMapping | null {
  return mappings.find((m) => matchesCard(componentName, m)) ?? null
}

/** Katman ya da özellik adı karşılaştırması: "Price#12:3" → "price", kütüphane öneki atılır. */
export function sameLayerName(actual: string, wanted: string): boolean {
  const clean = (s: string) => normalizeName(s.replace(/#[^#]*$/, ''))
  return clean(actual) === clean(wanted) || lastSegment(actual.replace(/#[^#]*$/, '')) === clean(wanted)
}

const STANDARD = new Set(['name', 'seller', 'price', 'oldPrice', 'image', 'imageWide', 'category', 'rating', 'reviewCount'])

/** Alanın ham değeri: Alfred'in alanıysa üründen, değilse kaynaktaki aynı adlı sütundan. */
export function rawValue(product: Product, field: string): string | number | null {
  if (STANDARD.has(field)) {
    const v = product[field as keyof Product]
    if (v === null || v === undefined) return null
    return typeof v === 'number' || typeof v === 'string' ? v : null
  }
  const exact = product.raw[field]
  if (exact !== undefined) return exact
  const key = Object.keys(product.raw).find((k) => normalizeName(k) === normalizeName(field))
  return key === undefined ? null : product.raw[key]
}

const DEFAULT_FORMAT: Record<string, CardTarget['format']> = { price: 'price', oldPrice: 'price', rating: 'rating', reviewCount: 'number' }

/** Değeri hedefin biçimine çevirir. Boş değer boş metin. */
export function formatValue(value: string | number | null, format: CardTarget['format']): string {
  if (value === null || value === '') return ''
  const n = typeof value === 'number' ? value : null
  switch (format) {
    case 'price':
      return n !== null ? formatPrice(n) : String(value)
    case 'number':
      return n !== null ? Math.round(n).toLocaleString('tr-TR') : String(value)
    case 'rating':
      return n !== null ? (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',')) : String(value)
    default:
      return typeof value === 'number' ? String(value).replace('.', ',') : value
  }
}

/** Bir ürünün bu karta yazılacakları, eşlemedeki sırayla. */
export function cardWrites(mapping: CardMapping, product: Product): CardWrite[] {
  const writes: CardWrite[] = []
  for (const [field, targets] of Object.entries(mapping.fields)) {
    const raw = rawValue(product, field)
    for (const t of targets) {
      const formatted = formatValue(raw, t.format ?? DEFAULT_FORMAT[field] ?? 'text')
      const empty = formatted === ''
      let value = empty ? '' : t.template !== undefined ? t.template.split('{}').join(formatted) : formatted
      if (!empty && t.map !== undefined) value = t.map[formatted] ?? t.map[String(raw)] ?? value
      writes.push({
        field,
        ...(t.layer !== undefined ? { layer: t.layer } : {}),
        ...(t.property !== undefined ? { property: t.property } : {}),
        value,
        hide: empty && t.hideWhenEmpty === true,
        show: !empty && t.hideWhenEmpty === true
      })
    }
  }
  return writes
}

/** BOOLEAN özelliğe yazılacak değer: "evet", "var", "1", "true" ve dolu metin açık; "hayır", "yok", "0", boş kapalı. */
export function truthy(value: string): boolean {
  const v = normalizeName(value)
  if (v === '' || ['false', '0', 'hayir', 'hayır', 'yok', 'no', 'kapali', 'kapalı', '-'].includes(v)) return false
  return true
}

/** Değer bir görsel adresi mi (katman metin değilse görsel dolgusu olarak yazılır). */
/**
 * Değere uyan varyant seçeneği. Büyük/küçük harf önemsiz. Figma varyant değerinde virgül olamaz (özellik ayırıcı),
 * bu yüzden ondalık virgül noktayla da eşleşir: "4,6" → "4.6".
 */
export function variantOption(options: readonly string[], value: string): string | undefined {
  const key = (s: string) => s.trim().toLocaleLowerCase('tr').replace(/(\d),(\d)/g, '$1.$2')
  const wanted = key(value)
  return options.find((o) => key(o) === wanted)
}

export const isImageUrl = (value: string): boolean => /^https:\/\/\S+$/i.test(value.trim())
