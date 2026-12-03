import { describe, expect, it, vi } from 'vitest'

import { cleanOcrText, joinOcrLines, ocrSize, shapeOcr, stallGuard, toOcrGray } from './ocr'

describe('ocrSize', () => {
  it('küçük görseli büyütür (en fazla 2 kat)', () => {
    expect(ocrSize(400, 200)).toEqual({ width: 800, height: 400, scale: 2 })
    expect(ocrSize(1000, 500).width).toBe(1600)
  })
  it('orta boyu olduğu gibi bırakır, dev görseli küçültür', () => {
    expect(ocrSize(1440, 900).scale).toBe(1)
    expect(ocrSize(6000, 3000)).toEqual({ width: 3000, height: 1500, scale: 0.5 })
  })
})

describe('cleanOcrText', () => {
  it('satır sonlarını korur, sondaki boşlukları ve fazla boş satırları atar', () => {
    expect(cleanOcrText('Sepete Özel  \r\n1.299 TL\n\n\n\nÜcretsiz Kargo\n')).toBe('Sepete Özel\n1.299 TL\n\nÜcretsiz Kargo')
  })
})

const box = (text: string, x0: number, x1: number, confidence = 96, h = 20) => ({ text, confidence, bbox: { x0, x1, y0: 0, y1: h } })
type Word = ReturnType<typeof box>
/** Yerleşim konuma bakar: satırlar sırayla alt alta dizilir (satır aralığı en uzun kelimenin 1,4 katı). */
let nextY = 0
const stack = (words: Word[]) => {
  const h = Math.max(...words.map((w) => w.bbox.y1 - w.bbox.y0))
  const y = nextY
  nextY += Math.round(h * 1.4)
  return words.map((w) => ({ ...w, bbox: { ...w.bbox, y0: w.bbox.y0 + y, y1: w.bbox.y1 + y } }))
}
const block = (...lines: Word[][]) => ({ paragraphs: [{ lines: lines.map((words) => ({ words: stack(words) })) }] })
/** Elle konumlanmış satır (ızgara): kelimeler verilen y'de. */
const at = (y: number, words: Word[]) => words.map((w) => ({ ...w, bbox: { ...w.bbox, y0: y, y1: y + w.bbox.y1 } }))
const placed = (...paragraphs: Word[][][]) => ({ paragraphs: paragraphs.map((lines) => ({ lines: lines.map((words) => ({ words })) })) })
/** Kelimeleri soldan 10 px arayla, harf başına 10 px genişlikte dizer. */
const row = (text: string, x = 0) =>
  text.split(' ').map((t) => {
    const b = box(t, x, x + t.length * 10)
    x += t.length * 10 + 10
    return b
  })

describe('shapeOcr', () => {
  it('kenardaki ikon sembolünü atar, düşük güvenli kenar kelimesini şüpheli işaretler', () => {
    // Kargo kartı: logo güveni 0, chevron satırın sonunda.
    const words = [box('gswatkargo', 21, 84, 0), box('Sürat', 104, 159, 13), box('Kargo', 167, 226), box('-', 233, 239), box('Ücretsiz', 247, 329), box('Kargo', 337, 396), box('>', 656, 669)]
    const [line] = shapeOcr([block(words)])
    expect(line.words.map((w) => w.text)).toEqual(['gswatkargo', 'Sürat', 'Kargo', '-', 'Ücretsiz', 'Kargo'])
    expect(line.words.filter((w) => w.suspect).map((w) => w.text)).toEqual(['gswatkargo', 'Sürat'])
  })
  it('yakındaki ikonu da atar (başlık ikonu, Devamını Oku chevron\'u)', () => {
    const [head, link] = shapeOcr([block([box('—', 0, 10), box('Fİ?', 14, 40, 44, 30), box('Değerlendirme', 60, 190), box('Özeti', 200, 250)], [box('Devamını', 0, 80), box('Oku', 90, 120), box('>', 135, 145)])])
    expect(head.words.map((w) => w.text)).toEqual(['Fİ?', 'Değerlendirme', 'Özeti'])
    expect(head.words[0].suspect).toBe(true)
    expect(link.words.map((w) => w.text)).toEqual(['Devamını', 'Oku'])
  })
  it('satır içindeki sembole, kenardaki metin işaretine ve güvenli kenar kelimesine dokunmaz', () => {
    const [line] = shapeOcr([block([box('%20', 0, 30), box('>', 40, 46), box('indirim', 56, 120), box('(', 130, 134)])])
    expect(line.words.map((w) => w.text)).toEqual(['%20', '>', 'indirim', '('])
    expect(line.words.some((w) => w.suspect)).toBe(false)
  })
  it('paragraf başını işaretler', () => {
    const lines = shapeOcr([block([box('Bir', 0, 30)]), block([box('İki', 0, 30)], [box('Üç', 0, 30)])])
    expect(lines.map((l) => l.paragraphStart)).toEqual([false, true, false])
    expect(joinOcrLines(lines)).toBe('Bir\n\nİki\nÜç')
  })
  it('görselde kaymış paragraf satırlarını birleştirir', () => {
    const lines = shapeOcr([block(row('Ürün çok kaliteli, ertesi gün perdem bana'), row('ulaştı, vidalı yerine kancalı geldi'))])
    expect(joinOcrLines(lines)).toBe('Ürün çok kaliteli, ertesi gün perdem bana ulaştı, vidalı yerine kancalı geldi')
  })
  it('başlığı, büyük harfle başlayan satırı, kısa satırı ve cümle sonunu birleştirmez', () => {
    const text = (...rows: string[]) => joinOcrLines(shapeOcr([block(...rows.map((r) => row(r)))]))
    // Büyük harfle başlıyor (başlık → paragraf, kartta başlık → alt satır).
    expect(text('Değerlendirme Özeti çok güzel', 'Kaliteli malzemesi ve şık')).toBe('Değerlendirme Özeti çok güzel\nKaliteli malzemesi ve şık')
    // Kısa satır: sonraki kelime sığardı (liste).
    expect(text('ücretsiz kargo', 'hızlı teslimat ve kolay iade')).toBe('ücretsiz kargo\nhızlı teslimat ve kolay iade')
    // Üç noktayla bitiyor.
    expect(text('kullanıma hazır hale geliyor...', 'devamını oku')).toBe('kullanıma hazır hale geliyor...\ndevamını oku')
  })
})

describe('shapeOcr · sütunlar', () => {
  it('yan yana kutuları ayrı paragraf okur, sütun içinde kaymış satırı birleştirir', () => {
    // Üye Ol Kazan kartı (ölçüler kırpmadan): üç kutu, kutular arası 100+ px.
    const lines = shapeOcr([
      block(
        [box('Üye', 27, 71, 96, 16), box('Ol', 79, 103, 96, 16), box('Kazan!', 113, 190, 96, 16)],
        [box('k12', 102, 131, 96, 16), box('kuponlarıyla', 142, 251, 96, 16), box('indirimli', 264, 330, 96, 16), box('alışverişin', 338, 426, 96, 16), box('“Favorilerim”', 532, 661, 96, 16), box('dediğin', 668, 732, 96, 16), box('ürünler', 740, 804, 96, 16), box('olabilir,', 813, 871, 96, 16), box('Ni', 1128, 1147, 12, 16)],
        [box('keyfini', 102, 154, 96, 16), box('çıkar', 166, 206, 96, 16), box(':)', 222, 224, 96, 16), box('görmek', 532, 600, 96, 16), box('için;', 608, 636, 96, 16), box('Hemen', 1032, 1105, 96, 16), box('Giriş', 1112, 1158, 96, 16), box('Yap', 1165, 1202, 96, 16)]
      )
    ])
    expect(joinOcrLines(lines, (w) => !w.suspect)).toBe(
      'Üye Ol Kazan!\nk12 kuponlarıyla indirimli alışverişin keyfini çıkar :)\n\n“Favorilerim” dediğin ürünler olabilir, görmek için;\n\nHemen Giriş Yap'
    )
  })
  it('banner\'da fotoğraf parçalarını yazıdan ayırır (düşük güvenli, şüpheli)', () => {
    const lines = shapeOcr([
      block(
        [box('Banka', 905, 1090, 96, 47), box('Kampanyaları', 1116, 1528, 96, 47)],
        [box('AT', 80, 284, 46, 36), box('31', 1084, 1130, 96, 36), box('Ekim\'e', 1156, 1309, 96, 36), box('kadar', 1328, 1460, 96, 36)],
        [box('A', 171, 213, 9, 36), box('dü', 233, 336, 26, 36), box('bankalara', 994, 1224, 96, 36), box('özel', 1242, 1335, 96, 36), box('fırsatları', 1352, 1547, 96, 36)],
        [box('al)', 352, 396, 57, 36), box('keşfet', 1200, 1342, 96, 36)]
      )
    ])
    // Ortalanmış tek cümle görselde üç satıra kaymış: birleşir.
    expect(joinOcrLines(lines, (w) => !w.suspect)).toBe("Banka Kampanyaları\n31 Ekim'e kadar bankalara özel fırsatları keşfet")
  })
})

describe('toOcrGray', () => {
  const px = (...rgb: [number, number, number][]) => new Uint8ClampedArray(rgb.flatMap(([r, g, b]) => [r, g, b, 255]))
  it('renkli zeminde beyaz yazıyı koyu yazı + açık zemine çevirir', () => {
    // 9 pembe zemin pikseli + 1 beyaz yazı pikseli.
    const data = px(...Array<[number, number, number]>(9).fill([230, 60, 200]), [255, 255, 255])
    expect(toOcrGray(data)).toBe('colorful')
    expect(data[0]).toBe(255)
    expect(data[36]).toBe(0)
  })
  it('az renkli görselde parlaklık kullanır, saydamı beyaza oturtur', () => {
    const data = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255])
    expect(toOcrGray(data)).toBe('gray')
    expect([data[0], data[4], data[8]]).toEqual([0, 255, 255])
  })
})

describe('shapeOcr · çöp ayıklama', () => {
  it('güveni düşük yan sütunu sözlük kelimesi olsa da atar', () => {
    const lines = shapeOcr([
      block(
        [box('YARALAN', 80, 284, 0, 58), box('31', 1084, 1130, 96, 36), box('Ekim\'e', 1156, 1309, 96, 36)],
        [box('some', 200, 322, 29, 15), box('Hui', 670, 793, 37, 69), box('kadar', 1328, 1460, 96, 36)]
      )
    ])
    expect(joinOcrLines(lines)).toBe("31 Ekim'e kadar")
  })
  it('güveni düşük tek sütunlu paragrafı atar', () => {
    expect(shapeOcr([block([box('Tl', 0, 30, 20), box('NN', 40, 70, 30)])])).toEqual([])
  })
  it('kenarda düşük güvenli ve çok küçük parçayı atar', () => {
    const [line] = shapeOcr([block([box('Varan', 0, 60, 96, 41), box('İndirim', 70, 160, 91, 41), box('eser', 190, 240, 0, 13)])])
    expect(line.words.map((w) => w.text)).toEqual(['Varan', 'İndirim'])
  })
})

describe('shapeOcr · yerleşim', () => {
  it('2×2 ızgarayı satır satır okur, her hücre ayrı paragraf; üstteki ikon yazıyı yanına almaz', () => {
    // Tesseract iki sütunu tek satır okuyor, sol alttaki son satırı ayrı paragraf sayıyordu (ölçüler gerçek okumadan).
    const lines = shapeOcr([
      placed(
        [at(49, [box('(İ)', 138, 254, 15, 123), box('Cc),', 563, 690, 0, 135)])],
        [
          at(220, [box('Her', 94, 145, 96, 24), box('Alışverişte', 153, 304, 96, 31), box('Her', 536, 587, 96, 24), box('gün', 595, 649, 96, 31), box('Yeni', 659, 720, 96, 24)]),
          at(259, [box('Kupon', 84, 175, 96, 29), box('Fırsatları', 187, 313, 96, 25), box('Ürünler', 488, 599, 96, 29), box('ve', 607, 640, 96, 18), box('Fırsatlar', 650, 770, 96, 25)]),
          at(537, [box('Herkese', 89, 206, 96, 25), box('Uygun', 217, 308, 96, 31), box('Kolay', 496, 575, 96, 31), box('İade', 584, 645, 96, 30), box('ve', 653, 686, 96, 18), box('İptal', 697, 760, 96, 36)])
        ],
        [at(576, [box('Ödeme', 61, 166, 96, 28), box('Yöntemleri', 175, 334, 95, 24)])]
      )
    ])
    expect(joinOcrLines(lines)).toBe(
      'Her Alışverişte\nKupon Fırsatları\n\nHer gün Yeni\nÜrünler ve Fırsatlar\n\nHerkese Uygun\nÖdeme Yöntemleri\n\nKolay İade ve İptal'
    )
  })
  it('kenardaki uzun ikonu, kopuk fotoğraf parçasını ve tek başına & işaretini atar', () => {
    const words = (line: { words: { text: string }[] }) => line.words.map((w) => w.text)
    const [heart] = shapeOcr([block([box('NU', 472, 502, 70, 42), box('görmek', 532, 602, 96, 19), box('için;', 608, 642, 96, 19)])])
    expect(words(heart)).toEqual(['görmek', 'için;'])
    const [title] = shapeOcr([block([box('Team', 647, 800, 28, 47), box('Banka', 904, 1090, 96, 47), box('Kampanyaları', 1116, 1529, 94, 47)])])
    expect(words(title)).toEqual(['Banka', 'Kampanyaları'])
    const [party] = shapeOcr([block([box('&', 58, 113, 85), box('Tebrikler!', 149, 314), box('Kazandığın', 328, 518)])])
    expect(words(party)).toEqual(['Tebrikler!', 'Kazandığın'])
  })
})

describe('toOcrGray · koyu zeminli görsel', () => {
  it('zemini koyu görseli baştan çevirir: sık beyaz yazının olduğu yer de koyu yazı + açık zemin olur', () => {
    // 200×120 koyu gri baloncuk (60), her 3 satırdan biri beyaz yazı şeridi (bölüm seçiminde kesitin tamamı baloncuk).
    const w = 200
    const h = 120
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = y % 3 === 0 && x % 2 === 0 ? 255 : 60
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
    expect(toOcrGray(data, w)).toBe('gray')
    const at = (x: number, y: number) => data[(y * w + x) * 4]
    for (const [x, y] of [[100, 60], [10, 9], [190, 108]]) {
      expect(at(x, y)).toBe(0) // yazı koyu
      expect(at(x, y + 1)).toBeGreaterThan(128) // zemin açık
    }
  })
})

describe('toOcrGray · koyu alanlar', () => {
  /** Beyaz zeminli w×h görsel; `paint` siyaha boyanacak pikselleri seçer. */
  const image = (w: number, h: number, paint: (x: number, y: number) => number) => {
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([paint(x, y), paint(x, y), paint(x, y), 255], (y * w + x) * 4)
    return data
  }
  const at = (data: Uint8ClampedArray, w: number, x: number, y: number) => data[(y * w + x) * 4]
  it('siyah butondaki beyaz yazıyı koyu yazı + açık zemine çevirir, buton kenarını beyaza çeker', () => {
    // 160×80 siyah buton, ortasında beyaz yazı pikseli.
    const data = image(200, 120, (x, y) => (x === 100 && y === 60 ? 255 : x >= 20 && x < 180 && y >= 20 && y < 100 ? 0 : 255))
    toOcrGray(data, 200)
    expect(at(data, 200, 100, 60)).toBe(0)
    expect(at(data, 200, 60, 60)).toBe(255)
    expect(at(data, 200, 21, 60)).toBe(255)
    expect(at(data, 200, 5, 5)).toBe(255)
  })
  it('açık zemindeki kalın büyük harfi çevirmez', () => {
    const data = image(200, 120, (x, y) => (x >= 80 && x < 116 && y >= 40 && y < 76 ? 0 : 255))
    toOcrGray(data, 200)
    expect(at(data, 200, 98, 58)).toBe(0)
  })
})

describe('stallGuard', () => {
  const never = () => new Promise<string>(() => undefined)
  it('haber gelmeyen işi süre dolunca bırakır', async () => {
    vi.useFakeTimers()
    const p = stallGuard(never(), 60_000, () => new Error('takıldı'), () => 0)
    const seen = expect(p).rejects.toThrow('takıldı')
    await vi.advanceTimersByTimeAsync(61_000)
    await seen
    vi.useRealTimers()
  })
  it('haber geldikçe beklemeyi sürdürür, iş bitince sonucu verir', async () => {
    vi.useFakeTimers()
    let signal = 0
    let finish: (v: string) => void = () => undefined
    const p = stallGuard(new Promise<string>((r) => (finish = r)), 60_000, () => new Error('takıldı'), () => signal)
    await vi.advanceTimersByTimeAsync(50_000)
    signal = Date.now()
    await vi.advanceTimersByTimeAsync(50_000)
    finish('tamam')
    await expect(p).resolves.toBe('tamam')
    vi.useRealTimers()
  })
  it('işin kendi hatasını olduğu gibi iletir', async () => {
    await expect(stallGuard(Promise.reject(new Error('bozuk')), 60_000, () => new Error('takıldı'))).rejects.toThrow('bozuk')
  })
})
