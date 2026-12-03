// Dosya temizliği: kurallar (saf mantık, Figma'ya dokunmaz).
//
// Dört tür unutulmuş öğe tek listede gösterilir; Alfred silmez, tasarımcı Seç ile bulup kendisi karar verir.
//   hidden   Gizli katman. Bileşen kopyalarının ve ana bileşenlerin içine bakılmaz (orada gizli katman property'nin işi).
//   empty    Boş frame / boş section. İçteki boş frame ancak görünür boyası yoksa sayılır (boyalı boş frame çizimdir).
//            Üst düzeyde tek düz renk (beyaz artboard) yine boş ekrandır; degrade/görsel/desen dolgusu, birden çok dolgu,
//            kenarlık ya da efekt bir görsel çizer (handoff için konan desen/arka plan örneği) → boş sayılmaz.
//   outside  Section dışında: sayfada section varken sayfanın doğrudan çocuğu olan section dışı öğe.
//   default  Üst düzey (sayfanın ya da bir section'ın doğrudan çocuğu) öğenin adı Figma'nın verdiği ad ("Frame 123").

import { isDraftPageName } from './libraries'

export type CleanupKind = 'hidden' | 'empty' | 'outside' | 'default-name'

/** Kapak sayfası: adında "cover" ya da "kapak" geçen sayfa (emoji ve süsler önemsiz). Bildirimler · Kapak da bunu kullanır. */
export function isCoverPageName(name: string): boolean {
  return /cover|kapak/i.test(name)
}

/**
 * Sayfa taramasında atlanan sayfa: kapakta Figma'nın küçük resim düzeni, taslakta deneme katmanları bilerek durur;
 * gizli/adsız/section dışı orada çöp değil. Seçimle taranırsa tasarımcı istemiştir, taranır.
 */
export function cleanupSkippedPage(name: string): 'cover' | 'draft' | null {
  if (isCoverPageName(name)) return 'cover'
  if (isDraftPageName(name)) return 'draft'
  return null
}

export interface CleanupNodeInfo {
  type: string
  name: string
  visible: boolean
  childCount: number
  /** Görünür dolgu, kenarlık ya da efekt var mı */
  hasPaint: boolean
  /** Tek düz renkten öte bir şey çiziyor mu: düz olmayan dolgu, birden çok dolgu, kenarlık ya da efekt */
  drawsArtwork: boolean
  /** Üst düğümün türü (PAGE, SECTION, FRAME…) */
  parentType: string
  /** Sayfanın doğrudan çocukları arasında en az bir SECTION var mı */
  pageHasSections: boolean
}

/** Figma'nın yeni katmana verdiği adlar; sondaki numara isteğe bağlı. */
const DEFAULT_NAME =
  /^(Frame|Group|Section|Rectangle|Ellipse|Vector|Line|Polygon|Star|Image|Component|Slice|Arrow|Union|Subtract|Intersect|Exclude)( \d+)?$/

export function isDefaultName(name: string): boolean {
  return DEFAULT_NAME.test(name.trim())
}

/** Akış kural setinde bilerek gizli tutulan frame'ler. */
const INTENTIONALLY_HIDDEN = /arka plan kayna[ğg][ıi]/i

const TOP_LEVEL_PARENTS = new Set(['PAGE', 'SECTION'])

export function cleanupKinds(n: CleanupNodeInfo): CleanupKind[] {
  const kinds: CleanupKind[] = []
  if (!n.visible && !INTENTIONALLY_HIDDEN.test(n.name)) kinds.push('hidden')
  const topLevel = TOP_LEVEL_PARENTS.has(n.parentType)
  if (n.childCount === 0 && (n.type === 'SECTION' || (n.type === 'FRAME' && (topLevel ? !n.drawsArtwork : !n.hasPaint)))) kinds.push('empty')
  if (n.parentType === 'PAGE' && n.pageHasSections && n.type !== 'SECTION') kinds.push('outside')
  if (topLevel && isDefaultName(n.name)) kinds.push('default-name')
  return kinds
}

/** İçine inilmeyen türler: bileşen kopyası ve ana bileşenlerin içi bileşenin kendi işi. */
export function skipsChildren(type: string): boolean {
  return type === 'INSTANCE' || type === 'COMPONENT' || type === 'COMPONENT_SET'
}

export function kindLabel(kind: CleanupKind, type: string): string {
  switch (kind) {
    case 'hidden':
      return 'Gizli'
    case 'empty':
      return type === 'SECTION' ? 'Boş section' : 'Boş frame'
    case 'outside':
      return 'Section dışında'
    case 'default-name':
      return 'Adsız'
  }
}
