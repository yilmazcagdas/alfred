// Metin: yok sayılan kelimeler (marka, ürün adı, terim). Tek kaynak ekip sözlüğü (Supabase, `src/data/team-words.ts`):
// ekipteki herkes, bütün dosyalar. Ağ yokken son bilinen liste (clientStorage önbelleği) kullanılır.
//
// Eskiden kelime ayrıca tasarımcının kişisel sözlüğüne (clientStorage `alfred.ignoredWords`) ve dosyanın sözlüğüne
// (root sharedPluginData `alfred`/`ignoredWords`) yazılıyordu. Ekipten silinen kelime oralarda kalıp yok sayılmaya devam
// ediyordu (v0.11.7). İkisi artık okunmaz; ilk açılışta temizlenir.

import { addTeamWord, lockedTeamWords, loadTeamWords, removeTeamWord, teamWords } from '../data/team-words'

const LEGACY_STORAGE_KEY = 'alfred.ignoredWords'
const LEGACY_NS = 'alfred'
const LEGACY_FILE_KEY = 'ignoredWords'

let cleaned = false

async function cleanLegacy(): Promise<void> {
  if (cleaned) return
  cleaned = true
  try {
    if ((await figma.clientStorage.getAsync(LEGACY_STORAGE_KEY)) !== undefined) {
      await figma.clientStorage.deleteAsync(LEGACY_STORAGE_KEY)
    }
    if (figma.root.getSharedPluginData(LEGACY_NS, LEGACY_FILE_KEY) !== '') {
      figma.root.setSharedPluginData(LEGACY_NS, LEGACY_FILE_KEY, '')
    }
  } catch (error) {
    console.warn('Alfred: eski yok sayma listeleri temizlenemedi', error)
  }
}

/** Yok sayılan kelimeler (ekip sözlüğü), alfabetik; `locked` = tasarımcının geri alamayacağı ekip kelimeleri. */
export async function ignoredWords(): Promise<{ words: string[]; locked: string[] }> {
  await cleanLegacy()
  await loadTeamWords()
  const words = teamWords().sort((a, b) => a.localeCompare(b, 'tr'))
  return { words, locked: lockedTeamWords() }
}

export async function ignoreWord(key: string): Promise<void> {
  await addTeamWord(key).catch((error) => console.warn('Alfred: kelime ekip sözlüğüne yazılamadı', error))
}

export async function unignoreWord(key: string): Promise<void> {
  await removeTeamWord(key).catch((error) => console.warn('Alfred: kelime ekip sözlüğünden silinemedi', error))
}
