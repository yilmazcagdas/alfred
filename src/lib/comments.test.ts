import { describe, expect, it } from 'vitest'

import { DONE_REPLY, groupThreads, mentions, openThreads, pinTarget, threadsInScope, type PinNode, type RawComment } from './comments'

const ME = 'Çağla Yıldız'

const root = (id: string, at: string, extra: Partial<RawComment> = {}): RawComment => ({
  id,
  created_at: at,
  message: `Yorum ${id}`,
  user: { handle: 'Sakine Kenar', img_url: 'https://img/s.png' },
  client_meta: { node_id: `1:${id}` },
  ...extra
})
const reply = (id: string, parent: string, at: string, message: string): RawComment => ({
  id,
  parent_id: parent,
  created_at: at,
  message,
  user: { handle: 'Derin Polat' }
})

describe('openThreads', () => {
  it('çözülmüş kök ve yanıtları listeye girmez', () => {
    const raw = [
      root('1', '2026-11-01T10:00:00Z', { resolved_at: '2026-11-02T10:00:00Z' }),
      reply('1a', '1', '2026-11-01T11:00:00Z', 'tamam'),
      root('2', '2026-11-03T10:00:00Z')
    ]
    expect(openThreads(raw, { me: ME }).map((t) => t.id)).toEqual(['2'])
  })

  it('yanıtlar köke sayılır, son etkinlik son yanıttır', () => {
    const raw = [
      root('1', '2026-11-01T10:00:00Z'),
      reply('1a', '1', '2026-11-01T11:00:00Z', 'bakıyorum'),
      reply('1b', '1', '2026-11-04T09:00:00Z', 'bir de şu var')
    ]
    const [t] = openThreads(raw, { me: ME })
    expect(t.replies).toBe(2)
    expect(t.lastAt).toBe('2026-11-04T09:00:00Z')
    expect(t.createdAt).toBe('2026-11-01T10:00:00Z')
  })

  it('kökü olmayan yanıt atlanır', () => {
    const raw = [reply('9a', '9', '2026-11-01T11:00:00Z', 'kayıp kök'), root('2', '2026-11-03T10:00:00Z')]
    expect(openThreads(raw, { me: ME }).map((t) => t.id)).toEqual(['2'])
  })

  it('son yanıt "✅ Düzeltildi" ise thread bitmiş sayılır; sonrasına yanıt gelince yeniden açılır', () => {
    const base = [root('1', '2026-11-01T10:00:00Z'), reply('1a', '1', '2026-11-02T10:00:00Z', `${DONE_REPLY}  `)]
    expect(openThreads(base, { me: ME })[0].done).toBe(true)
    // Varyasyon seçicisiz emoji de aynı
    const bare = [root('2', '2026-11-01T10:00:00Z'), reply('2a', '2', '2026-11-02T10:00:00Z', '✅ Düzeltildi')]
    expect(openThreads(bare, { me: ME })[0].done).toBe(true)
    const reopened = [...base, reply('1b', '1', '2026-11-03T10:00:00Z', 'hâlâ duruyor')]
    expect(openThreads(reopened, { me: ME })[0].done).toBe(false)
  })

  it('son etkinliği yeni olan önce gelir', () => {
    const raw = [
      root('old', '2026-11-01T10:00:00Z'),
      root('mid', '2026-11-02T10:00:00Z'),
      reply('olda', 'old', '2026-11-05T10:00:00Z', 'yeni yanıt'),
      root('new', '2026-11-03T10:00:00Z')
    ]
    expect(openThreads(raw, { me: ME }).map((t) => t.id)).toEqual(['old', 'new', 'mid'])
  })

  it('kanvasa sabitli yorumda katman yok, yazar bilgisi taşınır', () => {
    const raw = [root('1', '2026-11-01T10:00:00Z', { client_meta: null })]
    const [t] = openThreads(raw, { me: ME })
    expect(t.nodeId).toBeNull()
    expect(t.author).toEqual({ name: 'Sakine Kenar', img: 'https://img/s.png' })
  })

  it('mention kökte ya da yanıtta olabilir', () => {
    const raw = [
      root('1', '2026-11-01T10:00:00Z', { message: '@Cagla Yildiz buna bakar mısın' }),
      root('2', '2026-11-01T10:00:00Z'),
      reply('2a', '2', '2026-11-02T10:00:00Z', 'çağla yıldız ne dersin'),
      root('3', '2026-11-01T10:00:00Z', { message: 'Sakine bakacak' })
    ]
    const byId = Object.fromEntries(openThreads(raw, { me: ME }).map((t) => [t.id, t.mentionsMe]))
    expect(byId).toEqual({ '1': true, '2': true, '3': false })
  })
})

describe('mentions', () => {
  it('Türkçe harf ve büyük/küçük harf önemsiz, ek almış ad sayılmaz, ad yoksa hiç eşleşmez', () => {
    expect(mentions('@Çağla Yıldız bak', ME)).toBe(true)
    expect(mentions('CAGLA  YILDIZ', ME)).toBe(true)
    expect(mentions('Çağla Yıldıza sor', ME)).toBe(false)
    expect(mentions('Çağla bak', ME)).toBe(false)
    expect(mentions('Çağla Yıldız', null)).toBe(false)
  })
})

describe('groupThreads ve özet', () => {
  const threads = openThreads(
    [
      root('1', '2026-11-01T10:00:00Z', { message: '@Çağla Yıldız boşluk fazla' }),
      root('2', '2026-11-01T10:00:00Z', { message: '@Çağla Yıldız renk' }),
      root('3', '2026-11-01T10:00:00Z'),
      root('4', '2026-11-01T10:00:00Z'),
      root('5', '2026-11-01T10:00:00Z'),
      root('6', '2026-11-01T10:00:00Z', { message: '@Çağla Yıldız eski' }),
      reply('6a', '6', '2026-11-02T10:00:00Z', DONE_REPLY)
    ],
    { me: ME }
  )

  it('sana / diğerleri / düzeltildi yazıldı ayrılır', () => {
    const g = groupThreads(threads)
    expect(g.mine.map((t) => t.id).sort()).toEqual(['1', '2'])
    expect(g.others.map((t) => t.id).sort()).toEqual(['3', '4', '5'])
    expect(g.done.map((t) => t.id)).toEqual(['6'])
  })
})

describe('threadsInScope', () => {
  const t = (id: string, pageId: string | null) =>
    ({ id, nodeId: pageId === null ? null : 'n' + id, pageId, author: { name: 'a', img: null }, createdAt: '', lastAt: '', message: '', replies: 0, mentionsMe: false, done: false, doneBefore: false })
  const list = [t('1', 'p1'), t('2', 'p2'), t('3', null)]
  it('Bu sayfa yalnızca açık sayfadakiler; sayfası bilinmeyen yalnızca Tümü', () => {
    expect(threadsInScope(list, 'page', 'p1').map((x) => x.id)).toEqual(['1'])
    expect(threadsInScope(list, 'all', 'p1').map((x) => x.id)).toEqual(['1', '2', '3'])
    expect(threadsInScope(list, 'page', null)).toEqual([])
  })
})

describe('Düzeltildi tanıma', () => {
  const r = (id: string, at: string, message = 'kök'): RawComment => ({ id, created_at: at, message, user: { handle: 'a' } })
  const y = (id: string, parent: string, at: string, message: string): RawComment => ({ ...r(id, at, message), parent_id: parent })
  it('Figma metni farklı döndürse de tanır', () => {
    for (const m of [':white_check_mark: Düzeltildi', 'düzeltildi.', '✅ DÜZELTİLDİ', '✅️ Düzeltildi'])
      expect(openThreads([r('1', '2026-11-01T10:00:00Z'), y('1a', '1', '2026-11-02T10:00:00Z', m)], { me: null })[0].done).toBe(true)
    expect(openThreads([r('1', '2026-11-01T10:00:00Z'), y('1a', '1', '2026-11-02T10:00:00Z', 'düzeltildi mi?')], { me: null })[0].done).toBe(false)
  })
  it('Alfred kaydı: metin tanınmasa da bitmiş; sonra yeni yanıt gelirse açık ama doneBefore', () => {
    const at = Date.parse('2026-11-02T10:00:00Z')
    const base = [r('1', '2026-11-01T10:00:00Z'), y('1a', '1', '2026-11-02T10:00:05Z', '??')]
    expect(openThreads(base, { me: null, doneLog: { '1': at } })[0]).toMatchObject({ done: true, doneBefore: false })
    const later = [...base, y('1b', '1', '2026-11-03T10:00:00Z', 'bir şey daha')]
    expect(openThreads(later, { me: null, doneLog: { '1': at } })[0]).toMatchObject({ done: false, doneBefore: true })
  })
})

describe('pinTarget', () => {
  const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
  const icon: PinNode = { type: 'VECTOR', absoluteBoundingBox: box(110, 110, 10, 10) }
  const label: PinNode = { type: 'TEXT', absoluteBoundingBox: box(130, 105, 60, 20) }
  const button: PinNode = { type: 'INSTANCE', absoluteBoundingBox: box(100, 100, 100, 30), children: [icon, label] }
  const bg: PinNode = { type: 'RECTANGLE', absoluteBoundingBox: box(0, 0, 375, 800) }
  const screen: PinNode = { type: 'FRAME', absoluteBoundingBox: box(0, 0, 375, 800), children: [bg, button] }
  const hidden: PinNode = { type: 'FRAME', visible: false, absoluteBoundingBox: box(0, 0, 375, 800) }
  const section: PinNode = { type: 'SECTION', absoluteBoundingBox: box(-100, -100, 1000, 1200), children: [screen, hidden] }

  it('section yerine iğnenin altındaki bileşen kopyası, içine girilmez', () => {
    expect(pinTarget(section, { x: 112, y: 112 })).toBe(button)
  })
  it('bileşen dışındaysa şekli değil ekranı seçer', () => {
    expect(pinTarget(section, { x: 300, y: 600 })).toBe(screen)
  })
  it('iki ekran arasındaki boşlukta en yakın ekran', () => {
    expect(pinTarget(section, { x: 420, y: 300 })).toBe(screen)
  })
  it('hiçbir katmana yakın değilse bağlı katman kalır', () => {
    expect(pinTarget(section, { x: 880, y: 1050 })).toBe(section)
  })
})
