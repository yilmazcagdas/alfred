import { describe, expect, it } from 'vitest'

import { correctMisspelling, correctTurkishChars, createDictionary, findTextIssues, ignoreKey, type TextIssue } from './text-rules'
import { EN_WORDS, SUFFIXES, TR_WORDS } from './tr-words'

const dict = createDictionary(TR_WORDS, EN_WORDS, SUFFIXES)

/** Bulguları uygulayınca çıkan metin. */
const fix = (text: string, issues: TextIssue[]) =>
  [...issues]
    .sort((a, b) => b.start - a.start)
    .reduce((t, i) => (i.replacement === null ? t : t.slice(0, i.start) + i.replacement + t.slice(i.end)), text)

describe('correctTurkishChars', () => {
  it('eksik Türkçe harfi tamamlar, büyük/küçük harf düzenini korur', () => {
    expect(correctTurkishChars('Kacmaz', dict)).toBe('Kaçmaz')
    expect(correctTurkishChars('ozel', dict)).toBe('özel')
    expect(correctTurkishChars('ALISVERIS', dict)).toBe('ALIŞVERİŞ')
  })
  it('büyük I noktasızsa İ yapar', () => {
    expect(correctTurkishChars('Indirim', dict)).toBe('İndirim')
    expect(correctTurkishChars('INDIRIM', dict)).toBe('İNDİRİM')
  })
  it('doğru kelimelere ve iki yazımı da doğru olanlara dokunmaz', () => {
    expect(correctTurkishChars('İndirim', dict)).toBeNull()
    expect(correctTurkishChars('sinir', dict)).toBeNull()
    expect(correctTurkishChars('sınır', dict)).toBeNull()
    expect(correctTurkishChars('Kargo', dict)).toBeNull()
  })
  it('yazılmış Türkçe harfi asla geri almaz', () => {
    expect(correctTurkishChars('Şişli', dict)).toBeNull()
    expect(correctTurkishChars('ŞİŞLİ', dict)).toBeNull()
    expect(correctTurkishChars('şişli', dict)).toBeNull()
    expect(correctTurkishChars('Kadıköy', dict)).toBeNull()
    expect(correctTurkishChars('Üsküdar', dict)).toBeNull()
  })
  it('bilinmeyen kelimeye (marka, İngilizce) dokunmaz', () => {
    expect(correctTurkishChars('Sale', dict)).toBeNull()
    expect(correctTurkishChars('Samsung', dict)).toBeNull()
    expect(correctTurkishChars('Super', dict)).toBeNull()
    expect(correctTurkishChars('Sort', dict)).toBeNull()
  })
  it('ek listedeki kelimeler bilinir', () => {
    expect(correctTurkishChars('Sepette', dict)).toBeNull()
    expect(correctTurkishChars('pesin', dict)).toBe('peşin')
  })
})

describe('correctMisspelling', () => {
  it('düşmüş Türkçe harfi bulur (Sana zel → Sana Özel)', () => {
    expect(correctMisspelling('zel', dict)).toEqual({ fixed: 'özel', unsure: false })
    expect(correctMisspelling('Zel', dict)?.fixed).toBe('Özel')
    expect(correctMisspelling('zellik', dict)?.fixed).toBe('özellik')
  })
  it('düşmüş başka harfi bulur; büyük harfle başlıyorsa tahmin sayar', () => {
    expect(correctMisspelling('ücretsz', dict)).toEqual({ fixed: 'ücretsiz', unsure: false })
    expect(correctMisspelling('Siparş', dict)).toEqual({ fixed: 'Sipariş', unsure: true })
    expect(correctMisspelling('Teslimt', dict)?.fixed).toBe('Teslimat')
  })
  it('doğru ama seyrek kelimelere ve kısaltmalara dokunmaz', () => {
    for (const w of ['ekli', 'oran', 'iste', 'kotası', 'onayları', 'Şişli', 'JSON', 'KVKK', 'siparişlerim', 'kuponlarım'])
      expect(correctMisspelling(w, dict)).toBeNull()
  })
})

describe('Zemberek ile temizlenmiş sözlük', () => {
  it('kısa kelimedeki eksik harfi bulur, cümle sonunda bağlaç önermez (va? → var?)', () => {
    const issues = findTextIssues('Yardıma mı ihtiyacın va?', dict)
    expect(issues.map((i) => `${i.kind}:${i.before}→${i.after}`)).toEqual(['misspelled:va→var'])
    expect(issues[0].unsure).toBeFalsy()
  })
  it('fazla, yanlış ve yer değiştirmiş harfi bulur', () => {
    expect(correctMisspelling('Korruma', dict)?.fixed).toBe('Koruma')
    expect(correctMisspelling('kampnaya', dict)?.fixed).toBe('kampanya')
    expect(correctMisspelling('ürnü', dict)?.fixed).toBe('ürünü')
    expect(correctMisspelling('teslimta', dict)?.fixed).toBe('teslimat')
  })
  it('uzun kelimede yer değiştirmiş harfi seyrek adayla da bulur; sondaki harf tahmindir', () => {
    expect(correctMisspelling('Baktıkalrım', dict)).toEqual({ fixed: 'Baktıklarım', unsure: true })
    expect(correctMisspelling('Mağazay', dict)).toEqual({ fixed: 'Mağazaya', unsure: true })
  })
  it('Lorem ipsum metnini parçalamaz, tek uyarı verir', () => {
    const t = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. Excepteur sint occaecat, sunt in culpa qui officia deserunt mollit anim id est laborum.  Airpods'
    const issues = findTextIssues(t, dict)
    expect(issues.map((i) => i.kind)).toEqual(['placeholder'])
  })
  it('büyük harfle başlayan marka ve model adlarına dokunmaz', () => {
    for (const w of ['Redmi', 'Bain', 'Asus', 'Pril', 'Pova', 'Fila', 'Xiaomi', 'Oppo', 'Realme', 'Tecno'])
      expect(correctMisspelling(w, dict)).toBeNull()
    expect(findTextIssues('Mac Kulaklık', dict)).toEqual([])
  })
  it('geçerli kelimeye, İngilizceye ve ekli seyrek kelimeye dokunmaz', () => {
    for (const w of ['oran', 'olan', 'iste', 'kotası', 'ekli', 'online', 'premium', 'store', 'kuponlarınızdan', 'yapabilirsiniz', 'öneki', 'yılsız', 'sistemce', 'Figma', 'go', 'sn'])
      expect(correctMisspelling(w, dict)).toBeNull()
  })
})

describe('Faz 1 kuralları', () => {
  it('sık yapılan yanlışları düzeltir', () => {
    const text = 'Herkez için birşey var, malesef şuanda orjinal ürün yok'
    expect(fix(text, findTextIssues(text, dict))).toBe('Herkes için bir şey var, maalesef şu anda orijinal ürün yok')
    expect(fix('Tabi ki hiç bir sorun yok', findTextIssues('Tabi ki hiç bir sorun yok', dict))).toBe('Tabii ki hiçbir sorun yok')
  })
  it('bitişik soru ekini ayırır, ünlü uyumuna bakar', () => {
    expect(fix('Stokta varmı?', findTextIssues('Stokta varmı?', dict))).toBe('Stokta var mı?')
    expect(fix('Geliyormusun', findTextIssues('Geliyormusun', dict))).toBe('Geliyor musun')
    for (const t of ['durumu', 'kimi', 'ilmi']) expect(findTextIssues(t, dict)).toEqual([])
  })
  it('noktalama boşluklarını ve tekrarını düzeltir', () => {
    expect(fix('Stokta var ?', findTextIssues('Stokta var ?', dict))).toBe('Stokta var?')
    expect(fix('Kargo,iade ve değişim', findTextIssues('Kargo,iade ve değişim', dict))).toBe('Kargo, iade ve değişim')
    expect(fix('Hemen al.Kargo bedava', findTextIssues('Hemen al.Kargo bedava', dict))).toBe('Hemen al. Kargo bedava')
    expect(fix('Kaçırma!!', findTextIssues('Kaçırma!!', dict))).toBe('Kaçırma!')
  })
  it('adres, fiyat, üç nokta ve kısaltmalara noktalama demez', () => {
    for (const t of ['www.k12.com', 'destek@k12.com', '1.299,90 TL', 'Devamı...', 'vb. ürünler', 'Saat 10:30'])
      expect(findTextIssues(t, dict).filter((i) => i.kind === 'punctuation')).toEqual([])
  })
})

describe('findTextIssues', () => {
  it('adres, e-posta, etiket ve marka yazımlarına bakmaz', () => {
    expect(findTextIssues('www.k12.com iPhone #firsat destek@k12.com', dict)).toEqual([])
  })

  it('kapalı listedeki kelimenin tekrarını siler, ikilemeye dokunmaz', () => {
    const text = 'en en uygun fiyat, yavaş yavaş, tek tek'
    const issues = findTextIssues(text, dict)
    expect(issues.map((i) => i.kind)).toEqual(['repeated-word'])
    expect(issues[0].before).toBe('en en')
    expect(fix(text, issues)).toBe('en uygun fiyat, yavaş yavaş, tek tek')
  })

  it('kelimeler arasındaki çift boşluğu teke indirir, komşu kelimelerle gösterir', () => {
    const text = 'Hızlı  Kargoda'
    const issues = findTextIssues(text, dict)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ kind: 'double-space', before: 'Hızlı  Kargoda', after: 'Hızlı Kargoda' })
    expect(fix(text, issues)).toBe('Hızlı Kargoda')
  })

  it('marka yazımını düzeltir, Türkçe karakter demez', () => {
    const issues = findTextIssues('Iphone 15 ve IPAD, K12 ile', dict)
    expect(issues.map((i) => `${i.kind}:${i.before}→${i.after}`)).toEqual([
      'brand:Iphone→iPhone',
      'brand:IPAD→iPad',
      'brand:K12→k12'
    ])
    expect(findTextIssues('iPhone 15 Pro, k12.com', dict)).toEqual([])
    expect(findTextIssues('YENİ IPHONE 15', dict)).toEqual([])
  })

  it('Lorem ipsum yalnızca bildirilir', () => {
    const issues = findTextIssues('Lorem ipsum dolor sit', dict)
    expect(issues[0]).toMatchObject({ kind: 'placeholder', replacement: null })
  })

  it('TL yazımına bakmaz (Fiyat Düzenleyici\'nin işi)', () => {
    expect(findTextIssues('Kazandığın 26,142 TL indirim', dict)).toEqual([])
    expect(findTextIssues('199TL', dict)).toEqual([])
  })

  it('yok sayılan kelimeye bakmaz; noktalama ve boşluk kuralları sürer', () => {
    const text = 'Redmi  Note,kampanyası Iphone'
    const all = findTextIssues(text, dict).map((i) => i.kind)
    expect(all).toContain('brand')
    const ignored = findTextIssues(text, dict, new Set(['iphone'])).map((i) => i.kind)
    // Marka yazımı yok sayılamaz: eski sözlükte "iphone" dursa da uyarı sürer.
    expect(ignored).toContain('brand')
    expect(ignored).toEqual(expect.arrayContaining(['double-space', 'punctuation']))
    expect(ignoreKey({ kind: 'brand', before: 'Iphone' })).toBeNull()
    expect(ignoreKey({ kind: 'turkish-chars', before: 'INDIRIM' })).toBe('indirim')
    expect(ignoreKey({ kind: 'punctuation', before: 'var ?' })).toBeNull()
  })

  it('bitişik yazılmış ayrı kelimeleri ayırır (sözlükte olsalar da)', () => {
    const after = (t: string) => findTextIssues(t, dict).map((i) => `${i.kind}:${i.after}`)
    expect(after('Hoşgeldiniz')).toEqual(['write-apart:Hoş geldiniz'])
    expect(after('Bunu farkettim')).toEqual(['write-apart:fark ettim'])
    expect(after('Sipariş iptaledildi')).toEqual(['write-apart:iptal edildi'])
    expect(after('birgün mutlaka')).toEqual(['write-apart:bir gün'])
    expect(after('birtek sen')).toEqual(['write-apart:bir tek'])
    expect(after('biliyorumki gelecek')).toEqual(['write-apart:biliyorum ki'])
    // Doğru yazımlara ve -ki sıfat ekine dokunmaz
    expect(findTextIssues('Hoş geldin, fark ettim, evdeki, şimdiki, belki, sanki, halbuki, kaybettim, hissettim', dict)).toEqual([])
    expect(findTextIssues('Halkidiki tatili', dict)).toEqual([])
  })

  it('ayrı yazılmış bitişik kelimeleri birleştirir, ekiyle birlikte', () => {
    const after = (t: string) => findTextIssues(t, dict).map((i) => `${i.kind}:${i.after}`)
    expect(after('Hiç birini seçmedin')).toEqual(['write-together:Hiçbirini'])
    expect(after('alış verişe başla')).toEqual(['write-together:alışverişe'])
    expect(after('bir çok ürün')).toEqual(['write-together:birçok'])
    // Başka kelime olabilenlere ek eklenmez: bir kaçış, her kesim
    expect(findTextIssues('bir kaçış planı, her kesim', dict)).toEqual([])
  })

  it('gülücüğü noktalama hatası saymaz', () => {
    for (const t of ['Kargoya çıkar :)', 'Tamam ;)', 'Olmadı :( yine dene', 'Harika :-)', 'Süper :D'])
      expect(findTextIssues(t, dict).filter((i) => i.kind === 'punctuation')).toEqual([])
    expect(findTextIssues('Bu ne ?', dict).map((i) => i.kind)).toContain('punctuation')
  })

  it('birden çok sorunu tek metinde bulur', () => {
    const text = 'Indirim  firsati 50 TL'
    expect(fix(text, findTextIssues(text, dict))).toBe('İndirim fırsatı 50 TL')
  })
})

describe('kalıp ifadeler', () => {
  const fixes = (text: string) =>
    findTextIssues(text, dict)
      .filter((i) => i.replacement !== null)
      .map((i) => [i.before, i.after, i.unsure === true])
  it('ifadenin yanlış kelimesini doğrusuyla düzeltir, harf düzenini korur', () => {
    expect(fixes('Sepete kle')).toEqual([['kle', 'ekle', false]])
    expect(fixes('Sepete Eekle')).toEqual([['Eekle', 'Ekle', false]])
    expect(fixes('SEPETE EKEL')).toEqual([['EKEL', 'EKLE', false]])
  })
  it('geçerli kelimeye dokunmaz', () => {
    expect(fixes('Sepete ekler')).toEqual([])
    expect(fixes('Kupon kullanın')).toEqual([])
    expect(fixes('Sepete ekle')).toEqual([])
  })
})

describe('gerçek metinlerden örnekler', () => {
  it('üç noktayla kesilmiş kelime ve "Ad Soyad" yanlış alarm vermez', () => {
    expect(findTextIssues('Soyadı (İsteğe Ba...)', dict)).toEqual([])
    expect(findTextIssues('Ad Soyad', dict)).toEqual([])
  })
  it('production dosyalarındaki gerçek hatalar bulunur', () => {
    const after = (t: string) => findTextIssues(t, dict).map((i) => i.after)
    expect(after('TP-Link Mini Wi-Fi Aklıllı Priz')).toContain('Akıllı')
    expect(after('Dijtal Kod')).toContain('Dijital')
    expect(after('Ticaret Ünvanı')).toContain('Unvanı')
  })
})

describe('e-posta alan adı', () => {
  const fixes = (t: string) => findTextIssues(t, dict).filter((i) => i.kind === 'email-domain').map((i) => i.after)
  it('bilinen sağlayıcının sık hatasını düzeltir', () => {
    expect(fixes('ayse.yilmaz@gmial.com')).toEqual(['ayse.yilmaz@gmail.com'])
    expect(fixes('E-posta: ali@hotmail.con adresine')).toEqual(['ali@hotmail.com'])
    expect(fixes('ali@hotmial.com.tr')).toEqual(['ali@hotmail.com.tr'])
  })
  it('doğru ya da bilinmeyen adrese dokunmaz', () => {
    expect(fixes('ali@gmail.com')).toEqual([])
    expect(fixes('destek@k12.com')).toEqual([])
    expect(fixes('ali@gmialcorp.com')).toEqual([])
    expect(fixes('ali@site.co')).toEqual([])
  })
})
