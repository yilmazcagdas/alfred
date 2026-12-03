// Detach Avcısı (koparılmış bileşen bulucu): saf yardımcılar. Figma API'sine dokunmaz, test edilebilir.
//
// İki kaynak:
//  1. Kesin: Figma koparılan (Detach) frame'e kaynağını yazar (`detachedInfo`, kütüphane bileşeninde key).
//  2. Tahmin: adı bir sistem bileşeninin (sistem, yardımcı kütüphane , bileşen kütüphanesi) adıyla birebir aynı frame
//     (başka dosyadan yapıştırılmış ya da Figma'nın kaynak yazmadığı eski bir kopma). Tek kelimelik adlar
//     ("Header", "Card") yalnızca yapısı da bir varyantla aynıysa sayılır; yoksa her frame alarm verirdi.

/** Karşılaştırma için ad: büyük/küçük harf, fazla boşluk ve "/" çevresindeki boşluk farkı yok. */
export function componentNameKey(name: string): string {
  return name
    .trim()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('tr-TR')
}

/** "Molecules / Product Card" gibi yollu ad mı (tek kelimelik genel addan daha güvenilir). */
export function hasPath(name: string): boolean {
  return name.includes('/')
}

/** Yapı karşılaştırması için sade ağaç. */
export interface ShapeNode {
  type: string
  name: string
  children?: ShapeNode[]
}

function typeClass(type: string): string {
  switch (type) {
    case 'TEXT':
      return 'T'
    case 'INSTANCE':
      return 'I'
    case 'FRAME':
    case 'COMPONENT':
    case 'GROUP':
      return 'F'
    default:
      return 'V'
  }
}

/**
 * Yapı imzası: çocukların tür sınıfı + adı, en fazla `depth` kat. Kök düğümün türü ve adı sayılmaz
 * (koparılan frame FRAME, varyant COMPONENT; ad tasarımcı tarafından değiştirilmiş olabilir).
 * Kopyaların içine inilmez: kopma iç kopyaları kopya olarak bırakır, içleri zaten aynı.
 */
export function shapeSignature(node: ShapeNode, depth = 3): string {
  const walk = (n: ShapeNode, d: number): string => {
    const kids = n.children ?? []
    if (d === 0 || kids.length === 0 || n.type === 'INSTANCE') return ''
    return `[${kids.map((c) => `${typeClass(c.type)}:${c.name.trim()}${walk(c, d - 1)}`).join(',')}]`
  }
  return walk(node, depth)
}

/** Yapısı aynı varyantlardan boyutu en yakın olanı; yapısı aynı varyant yoksa null. */
export function bestVariant<T extends { signature: string; width: number; height: number }>(
  target: { signature: string; width: number; height: number },
  variants: T[]
): T | null {
  let best: T | null = null
  let bestDiff = Infinity
  for (const v of variants) {
    if (v.signature !== target.signature) continue
    const diff = Math.abs(v.width - target.width) + Math.abs(v.height - target.height)
    if (diff < bestDiff) {
      best = v
      bestDiff = diff
    }
  }
  return best
}

/**
 * Katmanın kökten yolu: her basamakta ad + aynı adlı kardeşler arasındaki sırası. Geri bağlarken koparılmış
 * frame'deki metin, yeni kopyada aynı yoldaki metne taşınır.
 */
export function pathKey(steps: { name: string; nth: number }[]): string {
  return steps.map((s) => `${s.name.trim()}#${s.nth}`).join('/')
}
