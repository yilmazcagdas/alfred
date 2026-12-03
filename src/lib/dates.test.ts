import { describe, expect, it } from 'vitest'

import { findDates, formatDmy, formatLong, parseUserDate, parseWritten, isPast, rewrite, gapFor, sequenceDates, targetStart, weekdayName, writtenToday, type SimpleDate } from './dates'

const today: SimpleDate = { y: 2026, m: 11, d: 7 } // Cumartesi
const plus7 = targetStart({ kind: 'plus', days: 7 }, today) // 14 Kasım 2026

function one(text: string) {
  const found = findDates(text, today)
  expect(found).toHaveLength(1)
  return found[0]
}

describe('bulma', () => {
  it('ay adlı tarih', () => {
    const m = one('Kampanya 31 Ekim 2026 tarihinde biter')
    expect(m.text).toBe('31 Ekim 2026')
    expect(m.from.date).toEqual({ y: 2026, m: 10, d: 31 })
  })
  it('yılsız tarih bugünün yılını alır', () => {
    expect(one('31 Ekim’e kadar').from.date).toEqual({ y: 2026, m: 10, d: 31 })
  })
  it('büyük harf ve noktasız I', () => {
    expect(one('SON GÜN 31 EKİM').from.date.m).toBe(10)
    expect(one('SON GÜN 31 EKIM').from.date.m).toBe(10)
    expect(one('3 KASIM').from.date.m).toBe(11)
  })
  it('kısaltılmış ay', () => {
    expect(one('3 Kas').from.date.m).toBe(11)
    expect(one('3 Eki.').text).toBe('3 Eki.')
  })
  it('sayısal tarih', () => {
    expect(one('Son: 25.10.2026').from.date).toEqual({ y: 2026, m: 10, d: 25 })
    expect(one('25/10/26').from.date).toEqual({ y: 2026, m: 10, d: 25 })
  })
  it('aynı ay aralığı', () => {
    const m = one('20-27 Ekim')
    expect(m.shape).toBe('same-month-range')
    expect(m.from.date.d).toBe(20)
    expect(m.to?.date.d).toBe(27)
  })
  it('iki ay arası aralık, yıl sondan alınır', () => {
    const m = one('20 Aralık - 3 Ocak 2027')
    expect(m.shape).toBe('range')
    expect(m.from.date).toEqual({ y: 2026, m: 12, d: 20 })
  })
  it('sayısal aralık', () => {
    expect(one('20.10.2026 - 27.10.2026').shape).toBe('range')
  })
  it('gün adı tarihe dahil edilir', () => {
    expect(one('7 Kasım 2026, Cumartesi').text).toBe('7 Kasım 2026, Cumartesi')
    expect(one('Pazartesi, 2 Kasım').text).toBe('Pazartesi, 2 Kasım')
  })
  it('tarih olmayanları atlar', () => {
    expect(findDates('4.645,33 TL', today)).toHaveLength(0)
    expect(findDates('1.234.567 adet', today)).toHaveLength(0)
    expect(findDates('3 Martı kuşu', today)).toHaveLength(0)
    expect(findDates('31.02.2026', today)).toHaveLength(0)
    expect(findDates('Sürüm 1.2.3', today)).toHaveLength(0)
    expect(findDates('45 Ekim', today)).toHaveLength(0)
  })
  it('bir metinde birden çok tarih', () => {
    expect(findDates('1 Ekim ve 5 Ekim arası, 3.11.2026 sonrası', today)).toHaveLength(3)
  })
})

describe('geçmişte mi', () => {
  it('bugünden önce geçmiş, bugün geçmiş değil', () => {
    expect(isPast(one('6 Kasım 2026'), today)).toBe(true)
    expect(isPast(one('7 Kasım 2026'), today)).toBe(false)
  })
  it('aralık bitişine bakılır', () => {
    expect(isPast(one('1-10 Kasım'), today)).toBe(false)
    expect(isPast(one('20-27 Ekim'), today)).toBe(true)
  })
})

describe('yeniden yazma (tasarımdaki örnekler: 7 gün sonra)', () => {
  it('31 Ekim 2026 → 14 Kasım 2026', () => {
    expect(rewrite(one('31 Ekim 2026'), plus7, today)).toBe('14 Kasım 2026')
  })
  it('25.10.2026 → 14.11.2026', () => {
    expect(rewrite(one('25.10.2026'), plus7, today)).toBe('14.11.2026')
  })
  it('20-27 Ekim → 14-21 Kasım', () => {
    expect(rewrite(one('20-27 Ekim'), plus7, today)).toBe('14-21 Kasım')
  })
})

describe('yeniden yazma: biçim korunur', () => {
  it('büyük harf ve kısaltma', () => {
    expect(rewrite(one('31 EKİM'), plus7, today)).toBe('14 KASIM')
    expect(rewrite(one('31 Eki.'), plus7, today)).toBe('14 Kas.')
  })
  it('sıfır dolgusu ve 2 haneli yıl', () => {
    expect(rewrite(one('05/10/26'), { y: 2026, m: 12, d: 1 }, today)).toBe('01/12/26')
    expect(rewrite(one('5.10.2026'), { y: 2026, m: 12, d: 1 }, today)).toBe('1.12.2026')
  })
  it('gün adı yeniden hesaplanır', () => {
    expect(rewrite(one('31 Ekim 2026, Cumartesi'), plus7, today)).toBe('14 Kasım 2026, Cumartesi')
    expect(rewrite(one('Cumartesi, 31 Ekim'), { y: 2026, m: 11, d: 9 }, today)).toBe('Pazartesi, 9 Kasım')
  })
  it('aralık ay değiştirirse iki ay yazılır', () => {
    expect(rewrite(one('20-27 Ekim'), { y: 2026, m: 11, d: 28 }, today)).toBe('28 Kasım - 5 Aralık')
  })
  it('yılsız tarih başka yıla geçerse yıl eklenir', () => {
    expect(rewrite(one('31 Ekim'), { y: 2027, m: 1, d: 2 }, today)).toBe('2 Ocak 2027')
  })
  it('sayısal aralığın süresi korunur', () => {
    expect(rewrite(one('20.10.2026 - 27.10.2026'), plus7, today)).toBe('14.11.2026 - 21.11.2026')
  })
  it('bugüne çek', () => {
    expect(rewrite(one('1 Ekim 2026'), targetStart({ kind: 'today' }, today), today)).toBe('7 Kasım 2026')
  })
})

describe('yardımcılar', () => {
  it('gün adı ve uzun biçim', () => {
    expect(weekdayName(today)).toBe('Cumartesi')
    expect(formatLong(today)).toBe('7 Kasım 2026, Cumartesi')
  })
})

describe('sıralı tarihler', () => {
  const keys = ['a:0', 'b:0', 'c:0', 'd:0', 'e:0']
  const ms = (d: SimpleDate) => Date.UTC(d.y, d.m - 1, d.d)
  it('yeniden eskiye: ilk öğe en yeni tarih, sonrakiler gerçekçi aralıklarla geriye', () => {
    const dates = sequenceDates(keys, today, 'newest-first')
    expect(dates[0]).toEqual(today)
    for (let i = 1; i < dates.length; i++) {
      const gap = (ms(dates[i - 1]) - ms(dates[i])) / 86400000
      expect(gap).toBe(gapFor(keys[i]))
      expect(gap).toBeGreaterThanOrEqual(1)
      expect(gap).toBeLessThanOrEqual(11)
    }
  })
  it('eskiden yeniye: son öğe en yeni, sıra artan', () => {
    const dates = sequenceDates(keys, today, 'oldest-first')
    expect(dates[dates.length - 1]).toEqual(today)
    for (let i = 1; i < dates.length; i++) expect(ms(dates[i])).toBeGreaterThan(ms(dates[i - 1]))
  })
  it('aynı anahtarlar her seferinde aynı tarihleri verir', () => {
    expect(sequenceDates(keys, today, 'newest-first')).toEqual(sequenceDates(keys, today, 'newest-first'))
  })
  it('aynı sıradaki anahtarlar farklı ekranlarda aynı tarihleri verir (desktop = responsive)', () => {
    const pos = Array.from({ length: 6 }, (_, i) => `pos:${i}`)
    const desktop = sequenceDates(pos, today, 'newest-first')
    const responsive = sequenceDates([...pos], today, 'newest-first')
    expect(responsive).toEqual(desktop)
  })
  it('aralıklar hep aynı değil', () => {
    const gaps = new Set(Array.from({ length: 30 }, (_, i) => gapFor(`node${i}:0`)))
    expect(gaps.size).toBeGreaterThan(2)
  })
})

describe('kullanıcının yazdığı tarih', () => {
  const read = (s: string) => {
    const d = parseUserDate(s, today)
    return d === null ? null : formatDmy(d)
  }
  it('farklı ayırıcılar gün.ay.yıl biçimine döner', () => {
    expect(read('20/11/2026')).toBe('20.11.2026')
    expect(read('20-11-2026')).toBe('20.11.2026')
    expect(read(' 20 11 2026 ')).toBe('20.11.2026')
    expect(read('20.11.2026')).toBe('20.11.2026')
    expect(read('5.1.26')).toBe('05.01.2026')
    expect(read('20112026')).toBe('20.11.2026')
  })
  it('yılsız ve yıl başta', () => {
    expect(read('20.11')).toBe('20.11.2026')
    expect(read('2026-11-20')).toBe('20.11.2026')
  })
  it('ay adıyla', () => {
    expect(read('20 Kasım 2026')).toBe('20.11.2026')
    expect(read('20 kas')).toBe('20.11.2026')
    expect(read('Cuma, 20 Kasım')).toBe('20.11.2026')
  })
  it('anlamsız ya da geçersiz', () => {
    expect(read('')).toBeNull()
    expect(read('31.02.2026')).toBeNull()
    expect(read('11/20/2026')).toBeNull()
    expect(read('yarın')).toBeNull()
  })
})

describe('Alfred\'in bugün yazdığı tarihler', () => {
  const text = 'Sipariş tarihi: 2 Kasım 2026'
  const [match] = findDates(text, today)
  const note = JSON.stringify({ day: '2026-11-07', nodes: { '1:2': { text, dates: ['2 Kasım 2026'] } } })

  it('sıralı modda geçmişe yazılan tarih aynı gün bayat sayılmaz', () => {
    expect(isPast(match, today)).toBe(true)
    expect(writtenToday(parseWritten(note, today), '1:2', text, match)).toBe(true)
  })

  it('ertesi gün not geçersiz', () => {
    expect(writtenToday(parseWritten(note, { y: 2026, m: 11, d: 8 }), '1:2', text, match)).toBe(false)
  })

  it('metin elle değişmişse ya da başka katmansa not geçersiz', () => {
    const w = parseWritten(note, today)
    expect(writtenToday(w, '1:2', text + ' ', findDates(text + ' ', today)[0])).toBe(false)
    expect(writtenToday(w, '9:9', text, match)).toBe(false)
  })

  it('bozuk not yok sayılır', () => {
    expect(parseWritten('{bozuk', today).nodes).toEqual({})
    expect(parseWritten('', today).nodes).toEqual({})
  })
})
