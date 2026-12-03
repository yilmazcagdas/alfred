// obfedes · İkinci göz (Beta): ekran metinlerini Claude Haiku'ya okutur. Saf mantık: talimat, rol, istek gövdesi,
// cevabı metinlere eşleme. Ağ çağrısı src/ui/meaning-client.ts'de; Figma tarafı src/scan/meaning.ts'de.
// Ölçüm (2026-11-15, 7 gerçek ekran, 8 ekilmiş hata): medium 6/8 doğru yerde, temiz ekranlarda 3 gerçek bulgu, 1 boş uyarı.

import { config } from '../config'

export const MEANING_MODEL = 'claude-haiku-5-5'
export const MEANING_EFFORT = 'medium' as const

/** Bir ekrandaki metin (yukarıdan aşağıya okuma sırasıyla). */
export interface MeaningText {
  nodeId: string
  characters: string
  role: MeaningRole
}

export interface MeaningScreen {
  /** Ekranın (frame) katman id'si ve adı; satırda konum olarak yazılır. */
  id: string
  name: string
  texts: MeaningText[]
}

export type MeaningRole = 'düğme' | 'başlık' | 'boş durum başlığı' | 'alan etiketi' | 'alt menü' | 'veri' | 'metin'

export type MeaningKind = 'baglam' | 'tutarlilik' | 'hitap' | 'celiski' | 'yer_tutucu' | 'yarim' | 'yazim_baglam' | 'uzun'

export const MEANING_TITLES: Record<MeaningKind, string> = {
  baglam: 'Ekrana uymuyor',
  tutarlilik: 'Farklı adlandırılmış',
  hitap: 'Hitap karışık',
  celiski: 'Çelişen bilgi',
  yer_tutucu: 'Taslak metin kalmış',
  yarim: 'Yarım cümle',
  yazim_baglam: 'Yazım (anlama göre)',
  uzun: 'Gereksiz uzun'
}

/** Ekranda gösterilecek bulgu. `suggestion` boşsa Düzelt yok, yalnızca Seç. */
export interface MeaningFinding {
  id: string
  nodeId: string
  screenId: string
  screenName: string
  kind: MeaningKind
  characters: string
  problem: string
  suggestion: string | null
}

const BUTTON = /button|buton|\bcta\b/i
const NOT_BUTTON = /radio|checkbox|toggle|switch/i
const DATA = /^(product name|name|address|address title|phone|seller name|store name|mağaza adı|list name|value|price|old price|new price|total|limit|points|count|quantity|variant info|rating|score|date)$/i

/** Rol katman adından ve en yakın atalarından (obfedes'in `roleOf` adlarıyla aynı aile). */
export function roleFromNames(name: string, ancestors: readonly string[], cardData: boolean): MeaningRole {
  const n = name.trim()
  if (cardData || DATA.test(n)) return 'veri'
  if (n === 'Item Name' && ancestors.some((a) => /tabbar/i.test(a))) return 'alt menü'
  if (/^(button( text)?|cta text)$/i.test(n) || ancestors.slice(0, 3).some((a) => BUTTON.test(a) && !NOT_BUTTON.test(a))) return 'düğme'
  if (/empty state|no result title|feedback title/i.test(n)) return 'boş durum başlığı'
  if (/title/i.test(n)) return 'başlık'
  if (/input|label|radio|checkbox|placeholder/i.test(n)) return 'alan etiketi'
  return 'metin'
}

/** İkinci göz'ün sistem istemi: genel görev + şirketin ayardaki yazım düzeni ve örnek metinleri. */
export function meaningSystem(): string {
  const { company, writing } = config()
  const who = company !== '' ? `${company} ürününün${writing.product !== '' ? ` (${writing.product})` : ''}` : 'bir dijital ürünün'
  const style: string[] = []
  if (writing.style.buttonTitleCase) style.push('- Düğmeler Her Kelime Büyük; bağlaçlar (ve, ile, veya, de, da, mi) küçük.')
  if (writing.style.messageSentenceCase) style.push('- Boş durum ve mesaj başlıkları cümle düzeninde.')
  if (writing.brands.length > 0) style.push(`- Marka adları olduğu gibi yazılır: ${writing.brands.join(', ')}.`)
  if (writing.style.informalAddress) style.push('- Kısa, samimi, net. Hitap "sen".')
  const address = writing.style.informalAddress ? '\n- hitap: kullanıcıya "sen" diye hitap edilir; ekranda "siz" karışmış' : ''
  const styleBlock = style.length > 0 ? `\nYazım düzeni:\n${style.join('\n')}\n` : ''
  const examples =
    writing.examples.length > 0 ? `\n\nGerçek metin örnekleri (dil ve üslup için):\n${writing.examples.map((t) => '- ' + t).join('\n')}` : ''
  return `Sen ${who} arayüz metni editörüsün. Bir tasarımcının Figma'daki tek bir ekranının metinlerini okuyacaksın.

Görevin metinlerin ANLAMINA bakmak. Şu türden sorunları bul:
- baglam: metin bu ekrana ya da bulunduğu yere uymuyor (başka akıştan kopyalanmış metin)
- tutarlilik: aynı ekranda aynı şey farklı adla anılıyor; özellikle başlık bir ad, ekranın geri kalanı başka ad kullanıyorsa${address}
- celiski: iki metin birbirini yalanlıyor (ör. alan İsteğe Bağlı ama metin zorunlu diyor)
- yer_tutucu: unutulmuş taslak metin (Başlık buraya, Lorem ipsum, Text, açıklama metni gelecek)
- yarim: yarım kalmış ya da anlamsız cümle
- yazim_baglam: yalnızca bağlamla anlaşılan yazım hatası (de/da, ki, mi ayrı yazımı; "Sende mi" → "Sen de mi")
- uzun: düğme metni gereksiz uzun (düğmeler 1-3 kelime) ya da cümle gereksiz dolambaçlı
${styleBlock}
Kurallar:
- Sessiz ol. Yalnızca gerçekten düzeltilmesi gereken sorunları yaz. Emin değilsen yazma. Temiz ekran için boş liste döndür.
- Tek harflik yazım hatalarını, büyük/küçük harf düzenini ve fiyat biçimini YAZMA: onlara başka bir araç bakıyor.
- Genişliğe bakarak "sığmıyor" deme: tasarım metne göre boyutlanmış olabilir.
- "veri" rolündeki metinler (ürün adı, fiyat, adres, kişi adı, liste adı) gerçek kullanıcı verisini temsil eder; içeriklerini eleştirme, ama çelişki için bağlam olarak kullanabilirsin.
- "alt menü" sabittir; ona bakma.
- Her bulguda "metin" alanına sorunlu metni AYNEN kopyala; "id" o metnin numarası.
- "sorun" tek kısa cümle, sade Türkçe, teknik terim yok. "oneri" metnin yerine konacak hazır metin; hazır metin veremiyorsan boş bırak.${examples}`
}

export const MEANING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['bulgular'],
  properties: {
    bulgular: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'metin', 'tur', 'sorun', 'oneri'],
        properties: {
          id: { type: 'integer' },
          metin: { type: 'string' },
          tur: { type: 'string', enum: Object.keys(MEANING_TITLES) },
          sorun: { type: 'string' },
          oneri: { type: 'string' }
        }
      }
    }
  }
} as const

/** Ekranın kullanıcı mesajı. Alt menü gönderilmez (ekran başına aynı 5 metin, bilgi taşımaz). */
export function meaningPrompt(screen: MeaningScreen): string {
  const lines = screen.texts.map((t, i) => `${i} | ${t.role} | "${t.characters.replace(/\s*\n\s*/g, ' ')}"`)
  return `Ekran adı: ${screen.name}\nMetinler yukarıdan aşağıya sırayla (id | rol | metin):\n${lines.join('\n')}`
}

/** Taranmaya değer ekran: anlamı olan en az 2 metin (veri ve alt menü dışında). */
export function worthAsking(screen: MeaningScreen): boolean {
  return screen.texts.filter((t) => t.role !== 'veri' && t.role !== 'alt menü' && /[A-Za-zÇĞİÖŞÜçğıöşü]{2}/.test(t.characters)).length >= 2
}

interface RawFinding {
  id?: unknown
  metin?: unknown
  tur?: unknown
  sorun?: unknown
  oneri?: unknown
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr')

/**
 * Cevabı ekranın metinlerine eşler. Önce alıntı (metin aynen), sonra id: testte model doğru öneriyi yanlış id'ye
 * bağlayabildi (hitap bulgusu düğmeye). Alıntı tutmazsa ve id'deki metin alıntıyı içermiyorsa bulgu atılır.
 * Alt menü, veri ve önerisi metnin aynısı olan bulgu atılır; aynı katman + tür bir kez.
 */
export function matchFindings(screen: MeaningScreen, raw: unknown): MeaningFinding[] {
  const list = (raw as { bulgular?: unknown })?.bulgular
  if (!Array.isArray(list)) return []
  const out: MeaningFinding[] = []
  const seen = new Set<string>()
  for (const item of list as RawFinding[]) {
    const kind = typeof item.tur === 'string' && item.tur in MEANING_TITLES ? (item.tur as MeaningKind) : null
    const quote = typeof item.metin === 'string' ? norm(item.metin) : ''
    if (kind === null || typeof item.sorun !== 'string' || item.sorun.trim() === '') continue
    let index = quote === '' ? -1 : screen.texts.findIndex((t) => norm(t.characters) === quote)
    if (index < 0 && typeof item.id === 'number' && screen.texts[item.id] !== undefined) {
      const byId = norm(screen.texts[item.id].characters)
      if (quote === '' || byId.includes(quote) || quote.includes(byId)) index = item.id
    }
    if (index < 0 && quote.length >= 6) index = screen.texts.findIndex((t) => norm(t.characters).includes(quote))
    if (index < 0) continue
    const text = screen.texts[index]
    if (text.role === 'alt menü' || (text.role === 'veri' && kind !== 'celiski')) continue
    const key = `${text.nodeId}|${kind}`
    if (seen.has(key)) continue
    seen.add(key)
    const suggestion = typeof item.oneri === 'string' ? item.oneri.trim() : ''
    out.push({
      id: `${screen.id}:${text.nodeId}:${kind}`,
      nodeId: text.nodeId,
      screenId: screen.id,
      screenName: screen.name,
      kind,
      characters: text.characters,
      problem: item.sorun.trim(),
      suggestion: suggestion === '' || norm(suggestion) === norm(text.characters) ? null : suggestion
    })
  }
  return out
}
