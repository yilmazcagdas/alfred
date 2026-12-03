// Ana ekrandaki Dosya kartı: tarih biçimleri ve sürüm geçmişinin sadeleştirilmesi (saf mantık, test edilir).

export type FileVersion = {
  id: string
  /** ISO tarih */
  at: string
  /** Adlandırılmış sürümün adı; otomatik kayıtta null */
  label: string | null
  description: string | null
  user: string
}

/** Arka arkaya gelen, aynı kişinin aynı gündeki otomatik kayıtları tek satır olur. */
export type VersionGroup = {
  key: string
  /** Grubun en yeni kaydının tarihi */
  at: string
  label: string | null
  description: string | null
  user: string
  /** Gruptaki kayıt sayısı (adlandırılmış sürümde 1) */
  count: number
}

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** "12 Mart 2026" */
export function formatDay(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** "az önce", "5 dk önce", "3 saat önce", "dün 14:20", "4 gün önce", daha eskisi "12 Mart 2026". */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60000)
  if (minutes < 1) return 'az önce'
  if (minutes < 60) return `${minutes} dk önce`
  const hours = Math.floor(minutes / 60)
  if (hours < 24 && dayKey(d) === dayKey(now)) return `${hours} saat önce`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (dayKey(d) === dayKey(yesterday)) return `dün ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((today.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000)
  if (days < 7) return `${days} gün önce`
  return formatDay(iso)
}

/** Kayıt saati: "14:20" (bugün), "dün", bu yıl "12 Mart", eski yıl "12 Mart 2025". Sürüm listesinde kısa sütun. */
export function shortTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  if (dayKey(d) === dayKey(now)) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (dayKey(d) === dayKey(yesterday)) return 'dün'
  return d.getFullYear() === now.getFullYear() ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : formatDay(iso)
}

/** Sürümler en yeni önce gelir; sıra korunur. */
export function groupVersions(versions: readonly FileVersion[]): VersionGroup[] {
  const groups: VersionGroup[] = []
  for (const v of versions) {
    const named = v.label !== null && v.label.trim() !== ''
    const last = groups[groups.length - 1]
    if (
      !named &&
      last !== undefined &&
      last.label === null &&
      last.user === v.user &&
      dayKey(new Date(last.at)) === dayKey(new Date(v.at))
    ) {
      last.count++
      continue
    }
    groups.push({
      key: v.id,
      at: v.at,
      label: named ? (v.label as string).trim() : null,
      description: v.description !== null && v.description.trim() !== '' ? v.description.trim() : null,
      user: v.user,
      count: 1
    })
  }
  return groups
}
