// Detach Avcısı · tipografi: metin stili koparılmış katmanlar. Saf yardımcılar, Figma API'sine dokunmaz.
//
// Figma metin stilinin koparıldığını (Detach style) yazmaz. Ama koparılan metin stilin değerlerini olduğu gibi
// taşır: font ailesi + kalınlık, punto, satır yüksekliği, harf aralığı, büyük/küçük harf ve alt/üstü çizgi birebir
// bir sistem stiliyle aynıysa stil koparılmış demektir (kesin). Yalnızca font + kalınlık + punto tutuyorsa en yakın
// stil tahmindir. Hiçbirine uymuyorsa metin stili yok: listelenir, önerilecek stil yok.

export interface TypeSpec {
  family: string
  style: string
  size: number
  /** { unit: 'AUTO' } ya da PIXELS / PERCENT */
  lineHeight: { unit: string; value?: number }
  letterSpacing: { unit: string; value: number }
  textCase: string
  textDecoration: string
}

export interface StyleSpec extends TypeSpec {
  key: string
  name: string
}

const round = (n: number) => Math.round(n * 100) / 100

function lineKey(l: TypeSpec['lineHeight']): string {
  return l.unit === 'AUTO' ? 'AUTO' : `${l.unit}:${round(l.value ?? 0)}`
}

/** Sıfır harf aralığı birimden bağımsız (sistemde bazı stiller %0, bazıları 0 px). */
function spacingKey(s: TypeSpec['letterSpacing']): string {
  return round(s.value) === 0 ? '0' : `${s.unit}:${round(s.value)}`
}

/** Fontun ağırlığı yazım farkından bağımsız: "Semi Bold" = "SemiBold". */
function weightKey(style: string): string {
  return style.replace(/[\s-]/g, '').toLowerCase()
}

function baseKey(t: TypeSpec): string {
  return `${t.family.trim().toLowerCase()}|${weightKey(t.style)}|${round(t.size)}`
}

export function fullKey(t: TypeSpec): string {
  return `${baseKey(t)}|${lineKey(t.lineHeight)}|${spacingKey(t.letterSpacing)}|${t.textCase}|${t.textDecoration}`
}

export interface StyleMatch {
  style: StyleSpec
  certain: boolean
}

/**
 * Metnin değerlerine uyan sistem stili. Birebir uyan varsa kesin (birden çok uyarsa adı en kısa olan: "normal",
 * "normal-strikethrough"tan önce). Yalnızca font + kalınlık + punto uyuyorsa satır yüksekliği en yakın olan tahmin.
 */
export function matchTextStyle(spec: TypeSpec, styles: StyleSpec[]): StyleMatch | null {
  const key = fullKey(spec)
  const exact = styles.filter((s) => fullKey(s) === key).sort((a, b) => a.name.length - b.name.length)
  if (exact.length > 0) return { style: exact[0], certain: true }
  const base = baseKey(spec)
  const near = styles.filter(
    (s) => baseKey(s) === base && s.textCase === spec.textCase && s.textDecoration === spec.textDecoration
  )
  if (near.length === 0) return null
  const px = (t: TypeSpec) =>
    t.lineHeight.unit === 'PIXELS'
      ? t.lineHeight.value ?? 0
      : t.lineHeight.unit === 'PERCENT'
        ? ((t.lineHeight.value ?? 0) * t.size) / 100
        : t.size * 1.36
  const target = px(spec)
  near.sort((a, b) => Math.abs(px(a) - target) - Math.abs(px(b) - target) || a.name.length - b.name.length)
  return { style: near[0], certain: false }
}

/** Satırda gösterilen kısa tarif: "Open Sans Bold · 15/20". */
export function describeSpec(t: TypeSpec): string {
  const line =
    t.lineHeight.unit === 'AUTO'
      ? 'Auto'
      : t.lineHeight.unit === 'PERCENT'
        ? `%${round(t.lineHeight.value ?? 0)}`
        : String(round(t.lineHeight.value ?? 0))
  return `${t.family} ${t.style} · ${round(t.size)}/${line}`
}
