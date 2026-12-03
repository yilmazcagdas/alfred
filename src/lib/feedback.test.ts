import { describe, expect, it } from 'vitest'

import {
  canSend,
  cleanMessage,
  exportScale,
  figmaLink,
  fitScale,
  imagePath,
  MAX_MESSAGE,
  maxId,
  replierFirstName,
  repliesOf,
  timeAgo,
  unreadReplies,
  unseenCount,
  visibleReplies,
  type FeedbackReply
} from './feedback'

const rows = [
  { id: 1, status: 'acik' as const },
  { id: 4, status: 'cozuldu' as const },
  { id: 3, status: 'acik' as const },
  { id: 7, status: 'acik' as const }
]

describe('geri bildirim', () => {
  it('boş mesaj gönderilmez, fazlası kesilir', () => {
    expect(canSend('   \n ')).toBe(false)
    expect(canSend(' Fiyat yanlış ')).toBe(true)
    expect(cleanMessage(' a ')).toBe('a')
    expect(cleanMessage('x'.repeat(MAX_MESSAGE + 10))).toHaveLength(MAX_MESSAGE)
  })

  it('okunmamış = son görülenden yeni ve açık', () => {
    expect(unseenCount(rows, 0)).toBe(3)
    expect(unseenCount(rows, 3)).toBe(1)
    expect(unseenCount(rows, 7)).toBe(0)
    expect(maxId(rows)).toBe(7)
  })

  it('Figma bağlantısı', () => {
    expect(figmaLink(null, ['1:2'])).toBeNull()
    expect(figmaLink('ABC', null)).toBe('https://www.figma.com/design/ABC')
    expect(figmaLink('ABC', ['12:345', '1:2'])).toBe('https://www.figma.com/design/ABC?node-id=12-345')
  })

  it('görüntü ölçeği', () => {
    expect(fitScale(800, 600)).toBe(1)
    expect(fitScale(3200, 1000)).toBe(0.5)
    expect(exportScale(375, 667)).toBe(2)
    expect(exportScale(1440, 3200)).toBe(0.5)
    expect(exportScale(0, 0)).toBe(1)
  })

  it('dosya yolu ay klasöründe', () => {
    expect(imagePath(new Date('2026-11-09T10:00:00Z'), 'abc', 'png')).toBe('2026-11/abc.png')
  })

  it('zaman', () => {
    const now = new Date('2026-11-09T12:00:00Z')
    expect(timeAgo('2026-11-09T11:59:40Z', now)).toBe('şimdi')
    expect(timeAgo('2026-11-09T11:15:00Z', now)).toBe('45 dk önce')
    expect(timeAgo('2026-11-09T07:00:00Z', now)).toBe('5 sa önce')
    expect(timeAgo('2026-11-08T10:00:00Z', now)).toBe('dün')
    expect(timeAgo('2026-11-05T10:00:00Z', now)).toBe('4 gün önce')
  })
})

const reply = (id: number, read_at: string | null, feedback_id = 1): FeedbackReply => ({
  id,
  feedback_id,
  message: `cevap ${id}`,
  by_id: 'u1',
  by_name: 'Husnu',
  at: '2026-11-18T10:00:00Z',
  read_at
})

describe('visibleReplies', () => {
  it('yalnızca okunmamışlar, en yeni üstte; kendi mesajı ve aracı eklenir', () => {
    const list = visibleReplies([
      { feature: 'imagediet', kind: 'sorun', message: 'donuyor', feedback_replies: [reply(1, '2026-11-17T09:00:00Z'), reply(3, null)] },
      { feature: 'text', kind: 'oneri', message: 'öneri', feedback_replies: [reply(2, null, 2)] },
      { feature: 'text', kind: 'sorun', message: 'y', feedback_replies: null },
      { feature: 'text', kind: 'sorun', message: 'z' }
    ])
    expect(list.map((r) => r.id)).toEqual([3, 2])
    expect(list[0]).toMatchObject({ feature: 'imagediet', kind: 'sorun', original: 'donuyor' })
    expect(unreadReplies(list)).toBe(2)
  })
})

describe('replierFirstName', () => {
  it('profil adını ekipteki ada çevirip ilk kelimeyi alır', () => {
    expect(replierFirstName('Husnu')).toBe('Hüsnü')
    expect(replierFirstName('Çağla Yıldız')).toBe('Çağla')
    expect(replierFirstName(null)).toBe('Alfred ekibi')
  })
})

describe('repliesOf', () => {
  it('eskiden yeniye', () => {
    expect(repliesOf({ feedback_replies: [reply(5, null), reply(2, null)] }).map((r) => r.id)).toEqual([2, 5])
    expect(repliesOf({})).toEqual([])
  })
})
