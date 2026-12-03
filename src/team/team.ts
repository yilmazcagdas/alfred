// Ekipteki tasarımcılar. Liste ve fotoğraflar şirket ayarından gelir (src/team/roster.ts).

import { config } from '../config'

export type Designer = {
  /** Plugin'de görünen ad, avatar dosyasının adı. */
  name: string
  /** data:image/png;base64,… (kare; yuvarlaklık CSS'te). */
  avatar: string
}

/** Karşılaştırma için: Türkçe harf, büyük/küçük harf ve fazla boşluk önemsiz. */
export function normalizePersonName(name: string): string {
  return name
    .normalize('NFC')
    .toLocaleLowerCase('tr')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Figma profil adı ekipteki addan farklı olanlar şirket ayarında durur (team.json `profileNames`). */
let aliases: { source: Record<string, string>; map: Map<string, string> } | null = null
function aliasMap(): Map<string, string> {
  const source = config().team.profileNames
  if (aliases === null || aliases.source !== source)
    aliases = { source, map: new Map(Object.entries(source).map(([alias, name]) => [normalizePersonName(alias), name])) }
  return aliases.map
}

/** Figma profil adını ekipteki ada çevirir ("Husnu" → "Hüsnü Özkan"); eşleme yoksa adın kendisi. */
export function teamName(name: string): string {
  return aliasMap().get(normalizePersonName(name)) ?? name
}

/** Karşılaştırma anahtarı: profil adı eşlemesi + Türkçe harf/büyük harf farkı önemsiz. */
export function personKey(name: string): string {
  return normalizePersonName(teamName(name))
}

/** Adı (ör. figma.currentUser.name) listeyle eşleştirir; bulamazsa null. */
export function findDesigner<T extends { name: string }>(list: readonly T[], name: string | null | undefined): T | null {
  if (!name) return null
  const key = personKey(name)
  return list.find((d) => personKey(d.name) === key) ?? null
}

/** Avatar yoksa gösterilecek baş harfler: "Çağla Yıldız" → "ÇY". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const pick = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts.slice(0, 1)
  return pick.map((p) => p.charAt(0).toLocaleUpperCase('tr')).join('')
}
