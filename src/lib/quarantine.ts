// Karantina: saf mantık (src/scan/quarantine.ts kullanır, test edilir).
//
// Kural: sistem, yardımcı kütüphane , bileşen kütüphanesi ve bileşen kütüphanesi'nun yayındaki key'leri "sistem"dir, bağı kalır. Geri kalan her
// stil, değişken ve bileşen kopyası sistem dışıdır ve koparılır: başka kütüphane, iş dosyasının yerel stili/değişkeni
// (kütüphaneye taşınınca orada yerel olarak çoğalır), kütüphanesinden kaldırılmış olan.

export interface SystemLists {
  styles: ReadonlySet<string>
  variables: ReadonlySet<string>
  /** Sistem değişken koleksiyonlarının key'leri (yayından gizlenmiş ama sistemde duran değişken için) */
  collections: ReadonlySet<string>
  components: ReadonlySet<string>
}

/** Stil sistemden mi: yalnızca kütüphaneden gelen (remote) ve sistem listesinde olan. Bulunamayan stil sistem dışı. */
export function isSystemStyle(style: { remote: boolean; key: string } | null, lists: SystemLists): boolean {
  return style !== null && style.remote && lists.styles.has(style.key)
}

/** Değişken sistemden mi: kütüphaneden gelen ve kendisi ya da koleksiyonu sistem listesinde olan. */
export function isSystemVariable(
  variable: { remote: boolean; key: string } | null,
  collection: { remote: boolean; key: string } | null,
  lists: SystemLists
): boolean {
  if (variable === null || !variable.remote) return false
  if (lists.variables.has(variable.key)) return true
  return collection !== null && collection.remote && lists.collections.has(collection.key)
}

/** Koleksiyon sistemden mi (açık değişken modu için). */
export function isSystemCollection(collection: { remote: boolean; key: string } | null, lists: SystemLists): boolean {
  return collection !== null && collection.remote && lists.collections.has(collection.key)
}

/** Bileşen kopyası sistemden mi: ana bileşen kütüphaneden ve kendisi ya da set'i sistem listesinde. Yerel ana bileşen sistem dışı. */
export function isSystemComponent(
  main: { remote: boolean; key: string } | null,
  setKey: string | null,
  lists: SystemLists
): boolean {
  if (main === null || !main.remote) return false
  return lists.components.has(main.key) || (setKey !== null && lists.components.has(setKey))
}

/**
 * Sistem stili bağlıyken o alanın değişkenlerine bakılmaz: değişkenler stilin kendi boyalarından gelir, boyayı
 * değiştirmek stili de koparır. Stil alanı → aynı boyayı taşıyan değişken alanları.
 */
export const STYLE_GUARDS: Record<string, readonly string[]> = {
  fillStyleId: ['fills', 'textRangeFills'],
  strokeStyleId: ['strokes'],
  effectStyleId: ['effects'],
  gridStyleId: ['layoutGrids'],
  textStyleId: ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'letterSpacing', 'lineHeight', 'paragraphSpacing', 'paragraphIndent']
}

/** Sistem stili bağlı alanların korunan değişken alanları. */
export function guardedVariableFields(systemStyleFields: readonly string[]): Set<string> {
  const guarded = new Set<string>()
  for (const field of systemStyleFields) for (const v of STYLE_GUARDS[field] ?? []) guarded.add(v)
  return guarded
}

export interface QuarantineCounts {
  styles: number
  variables: number
  modes: number
  instances: number
}

export type QuarantineKind = 'styles' | 'variables' | 'modes' | 'instances'

/** Sıfır olmayan türler, ekrandaki sırayla (stil, değişken, değişken modu, bileşen). Kutucuklar ve özet buradan. */
export function quarantineParts(c: QuarantineCounts): { kind: QuarantineKind; count: number; label: string }[] {
  const all: { kind: QuarantineKind; count: number; label: string }[] = [
    { kind: 'styles', count: c.styles, label: 'stil' },
    { kind: 'variables', count: c.variables, label: 'değişken' },
    { kind: 'modes', count: c.modes, label: 'değişken modu' },
    { kind: 'instances', count: c.instances, label: 'bileşen' }
  ]
  return all.filter((p) => p.count > 0)
}

/** "3 stil · 5 değişken · 2 bileşen"; boşsa "". */
export function quarantineSummary(c: QuarantineCounts): string {
  return quarantineParts(c)
    .map((p) => `${p.count} ${p.label}`)
    .join(' · ')
}

/** Kopar'a gidecek türler: ekranda olan (sayısı sıfır olmayan) ve tasarımcının kutucuğunu kapatmadığı türler. */
export function chosenKinds(c: QuarantineCounts, off: ReadonlySet<QuarantineKind>): QuarantineKind[] {
  return quarantineParts(c)
    .map((p) => p.kind)
    .filter((k) => !off.has(k))
}

/**
 * Bu turda yerinde kalacak stil mi: sistem stili hep kalır; sistem dışı stil yalnızca stiller koparılmıyorsa kalır.
 * Kalan stilin alanındaki değişkenlere dokunulmaz: boyayı değiştirmek stili de koparırdı.
 */
export function styleStays(system: boolean, breakingStyles: boolean): boolean {
  return system || !breakingStyles
}

/**
 * Seçilen tür başka bir tür kapalı olduğu için kopmadıysa tek not (Kopar sessizce hiçbir şey yapmamış görünmesin).
 * variables: koparılmayan sistem dışı stilin içindeki değişkenler; modes: altında hâlâ sistem dışı bağ kaldığı için kalan modlar.
 */
export function heldBackNote(held: { variables: number; modes: number }): string {
  const parts: string[] = []
  if (held.variables > 0) parts.push(`${held.variables} değişken koparmadığın stillerin içinde kaldı; onlar için Stil kutucuğunu da aç.`)
  if (held.modes > 0)
    parts.push('Değişken modu kaldı: altındaki sistem dışı değişken ya da bileşen hâlâ bu moddan değer alıyor; onların kutucuğunu da aç.')
  return parts.join(' ')
}
