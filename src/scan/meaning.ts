// obfedes · İkinci göz: main tarafı. Kapsamdaki görünür metinleri ekran ekran toplar; salt okuma.
// Ekran = sayfanın ya da section'ın doğrudan çocuğu olan frame/bileşen (`isScreen`). Şapkalar (Flow Hats) ve ekran
// dışındaki metinler gönderilmez. Şablonlar section'ı (`000 · Şablonlar`) taranmaz: taslak metin orada bilerek durur.
// Kullanıcı yorum kartının (`Review Card`) metni gönderilmez (1.7.9).

import { isTemplateSectionName } from '../lib/names'
import { roleFromNames, worthAsking, type MeaningScreen } from '../lib/meaning'
import { readingOrder } from './dates'
import { collectVisibleText, currentScope, inSellerData, inCustomerCard, isScreen } from './text'
import type { Job } from './work'

const HAT = /flow hats?/i

function inTemplates(node: BaseNode): boolean {
  for (let p: BaseNode | null = node; p !== null && p.type !== 'PAGE'; p = p.parent) {
    if (p.type === 'SECTION' && isTemplateSectionName(p.name)) return true
  }
  return false
}

export async function collectMeaning(job: Job): Promise<MeaningScreen[]> {
  const scope = currentScope()
  const texts = await collectVisibleText(scope.roots, job)
  const byScreen = new Map<string, { node: SceneNode; texts: TextNode[] }>()
  const reviewCache = new Map<string, boolean>()
  for (const text of texts) {
    // Kullanıcı yorum kartı ve satıcı verisi (ürün/mağaza adı) gönderilmez: onların yazısı, düzeltilmez.
    if (inSellerData(text) || (await inCustomerCard(text, reviewCache))) continue
    let screen: BaseNode | null = text.parent
    while (screen !== null && screen.type !== 'PAGE' && !isScreen(screen)) screen = screen.parent
    if (screen === null || screen.type === 'PAGE' || HAT.test(screen.name) || inTemplates(screen)) continue
    let entry = byScreen.get(screen.id)
    if (entry === undefined) {
      entry = { node: screen as SceneNode, texts: [] }
      byScreen.set(screen.id, entry)
    }
    entry.texts.push(text)
    await job.tick()
  }
  const screens: MeaningScreen[] = []
  for (const { node, texts: list } of Array.from(byScreen.values())) {
    const ordered: TextNode[] = readingOrder<TextNode>(list).filter((t) => t.characters.trim().length > 1)
    const screen: MeaningScreen = {
      id: node.id,
      name: node.name,
      texts: ordered.map((t) => {
        const ancestors: string[] = []
        for (let p = t.parent; p !== null && p.id !== node.id && ancestors.length < 6; p = p.parent) ancestors.push(p.name)
        return { nodeId: t.id, characters: t.characters, role: roleFromNames(t.name, ancestors, false) }
      })
    }
    if (worthAsking(screen)) screens.push(screen)
    await job.tick()
  }
  return screens
}
