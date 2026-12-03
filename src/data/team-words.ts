// Metin · ekip sözlüğü (Supabase `ignored_words`). Yoksay'a basılan kelime buraya da yazılır; ekipteki herkes,
// bütün dosyalarda o kelime için uyarı görmez.
//
// Anahtar herkese açık "publishable" anahtardır (gizli değil). Tablonun kuralları (RLS) bu anahtarla yalnızca
// okuma, ekleme ve son 24 saatte eklenen satırı silmeye izin verir. Eski satırı silmek Supabase panelinden yapılır.
// `service_role` / `secret` anahtar asla buraya yazılmaz.

import { headers, rest, sbFetch, supabaseOn } from './supabase'


/** Ağ yokken ya da proje uykudayken son bilinen liste kullanılır. */
const CACHE_KEY = 'alfred.teamWords.v1'
const MAX_AGE = 5 * 60_000
const TIMEOUT = 3000
/** Tablodaki silme kuralıyla aynı: kendi eklediğin kelimeyi 24 saat içinde geri alabilirsin. */
const UNDO_WINDOW = 24 * 60 * 60_000

/** `byId` = ekleyenin Figma kullanıcı kimliği (ad değişse de aynı kalır); eski satırlarda yok, o zaman ada bakılır. */
export type TeamWord = { word: string; by: string | null; byId?: string | null; at: number }

let words = new Map<string, TeamWord>()
let fetchedAt = 0
let loaded = false
let inflight: Promise<void> | null = null

const withTimeout = <T>(p: Promise<T>): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Supabase zaman aşımı')), TIMEOUT))])

function me(): { name: string | null; id: string | null } {
  try {
    return { name: figma.currentUser?.name ?? null, id: figma.currentUser?.id ?? null }
  } catch {
    return { name: null, id: null }
  }
}

/** Kelimeyi bu tasarımcı mı ekledi? Kimlik varsa yalnızca kimlik, yoksa (eski satır) ad. */
function mine(w: TeamWord, who: ReturnType<typeof me>): boolean {
  if (w.byId) return w.byId === who.id
  return w.by !== null && w.by === who.name
}

async function fromCache(): Promise<void> {
  if (loaded) return
  loaded = true
  try {
    const raw = (await figma.clientStorage.getAsync(CACHE_KEY)) as TeamWord[] | undefined
    if (Array.isArray(raw)) words = new Map(raw.map((w) => [w.word, w]))
  } catch {
    // önbellek yoksa boş liste
  }
}

async function refresh(): Promise<void> {
  // `*`: added_by_id kolonu henüz eklenmemiş tabloda da çalışsın.
  const res = await withTimeout(sbFetch(`${rest('ignored_words')}?select=*&limit=10000`, { headers: headers() }))
  if (!res.ok) throw new Error(`Supabase ${res.status}`)
  const rows = (await res.json()) as { word: string; added_by: string | null; added_by_id?: string | null; added_at: string }[]
  words = new Map(
    rows.map((r) => [r.word, { word: r.word, by: r.added_by, byId: r.added_by_id ?? null, at: Date.parse(r.added_at) }])
  )
  fetchedAt = Date.now()
  await saveCache()
}

/** Ağ yokken eklenen/silinen kelime de bir sonraki açılışta hatırlansın. */
async function saveCache(): Promise<void> {
  await figma.clientStorage.setAsync(CACHE_KEY, Array.from(words.values())).catch(() => undefined)
}

/** Listeyi tazeler (5 dk'dan eskiyse). Hata olursa son bilinen listeyle devam eder, asla fırlatmaz. */
export async function loadTeamWords(force = false): Promise<void> {
  await fromCache()
  if (!supabaseOn()) return
  if (!force && Date.now() - fetchedAt < MAX_AGE) return
  inflight ??= refresh()
    .catch((error) => console.warn('Alfred: ekip sözlüğü okunamadı, son bilinen liste kullanılıyor', error))
    .finally(() => {
      inflight = null
    })
  await inflight
}

export function teamWords(): string[] {
  return Array.from(words.keys())
}

/** Tasarımcının geri alamayacağı ekip kelimeleri: başkası eklemiş ya da 24 saati geçmiş. */
export function lockedTeamWords(): string[] {
  const who = me()
  const now = Date.now()
  return Array.from(words.values())
    .filter((w) => !(mine(w, who) && now - w.at < UNDO_WINDOW))
    .map((w) => w.word)
}

export async function addTeamWord(word: string): Promise<void> {
  if (words.has(word)) return
  const who = me()
  words.set(word, { word, by: who.name, byId: who.id, at: Date.now() })
  await saveCache()
  // Supabase bağlı değilse liste yalnızca bu cihazda tutulur.
  if (!supabaseOn()) return
  const post = (body: object) =>
    withTimeout(
      sbFetch(`${rest('ignored_words')}?on_conflict=word`, {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(body)
      })
    )
  let res = await post({ word, added_by: who.name, added_by_id: who.id })
  // Kolon henüz eklenmemişse (PGRST204) kimliksiz yaz; kelime yine ekibe gider.
  if (res.status === 400) res = await post({ word, added_by: who.name })
  if (!res.ok) throw new Error(`Supabase ${res.status}`)
}

export async function removeTeamWord(word: string): Promise<void> {
  if (!words.has(word)) return
  words.delete(word)
  await saveCache()
  // Supabase bağlı değilse liste yalnızca bu cihazda tutulur.
  if (!supabaseOn()) return
  const res = await withTimeout(
    sbFetch(`${rest('ignored_words')}?word=eq.${encodeURIComponent(word)}`, { method: 'DELETE', headers: headers() })
  )
  if (!res.ok) throw new Error(`Supabase ${res.status}`)
}
