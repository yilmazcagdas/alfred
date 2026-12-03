// assets/words/* → src/lib/tr-words.ts (gömülü kelime tabloları, Metin aracı için).
//
// Kaynaklar:
// - assets/words/tr_valid.tsv: hermitdave/FrequencyWords tr_full (OpenSubtitles 2018, CC BY-SA 4.0) içinde en az 3 kez
//   geçen kelimeler, Zemberek-NLP ile çözümlenmiş ("kelime<TAB>sıklık<TAB>tür"; tür ok / prop / no).
//   Üretmek için: scripts/zemberek/README.md. Altyazı listesindeki çöpler (va, zel, bişey) "no" çıkar ve listeye girmez.
// - assets/words/ek.txt: arayüz metinlerinde sık geçen genel kelimeler (sık kelime sayılır). Şirkete özgü kelimeler
//   buraya girmez; company/writing-rules.json `extraWords` ile çalışma anında eklenir.
// - assets/words/en_50k.txt: FrequencyWords en_50k (CC BY-SA 4.0); en sık İngilizce kelimeler, Türkçe değilse dokunulmaz.
//
// Biçim: sıklık sınıfı (log2 sıklık) başına bir satır, "sınıf|kelimeler", sık olan önce. Satır içinde kelimeler
// alfabetik ve ön ek sıkıştırmalı: "3ler" = önceki kelimenin ilk 3 harfi + "ler" (dosya yarıya iner).
// Değiştirince: `npm run words`, sonra `npm run build`.
import { readFileSync, writeFileSync } from 'node:fs'

const OUT = 'src/lib/tr-words.ts'
const WORD = /^[a-zçğıöşüâîû]{2,}$/

const freq = new Map()
let dropped = 0
const props = new Set()
for (const line of readFileSync('assets/words/tr_valid.tsv', 'utf8').split('\n')) {
  const [w, f, kind] = line.trim().split('\t')
  if (!w) continue
  const word = w.normalize('NFC')
  // Özel ad/kısaltma yalnızca 3 harf ve üstünde geçerli (Şişli evet; "na", "tl" gibi kısaltmalar hayır).
  const valid = kind === 'ok' || (kind === 'prop' && word.length >= 3)
  // Bitişik soru eki özel ad sanılabiliyor ("varmı" bir ad olarak çözümleniyor): özel ad listesine alınmaz.
  if (!valid || !WORD.test(word) || (kind === 'prop' && /m[iıuü]$/.test(word))) {
    dropped++
    continue
  }
  freq.set(word, Math.max(freq.get(word) ?? 0, Number(f) || 0))
  if (kind === 'prop') props.add(word)
}
// Ek liste: sık kelime sayılır (en az 2048 ≈ sınıf 11), yanlış alarm vermesin.
for (const line of readFileSync('assets/words/ek.txt', 'utf8').split('\n')) {
  const w = line.trim().normalize('NFC')
  if (w === '' || w.startsWith('#')) continue
  freq.set(w, Math.max(freq.get(w) ?? 0, 2048))
}

// İngilizce: en sık 20 bin içinde, 3 harf ve üstü. Yalnızca özel ad diye çözümlenen İngilizce kelimeler (english, disc,
// john) Türkçe listeden çıkar; yoksa DISK → DİSK gibi Türkçe harf önerisi çıkar.
const enTop = readFileSync('assets/words/en_50k.txt', 'utf8')
  .split('\n')
  .slice(0, 20000)
  .map((l) => l.trim().split(' ')[0])
  .filter((w) => w && /^[a-z]{3,}$/.test(w))
for (const w of enTop) if (props.has(w)) freq.delete(w)

// Sık ekler: listedeki kelimelerin kök (≥ 3 harf, listede) + ek ayrımlarından, en az 200 farklı kökte görülen ekler.
// Altyazıda geçmeyen ekli kelimeler (öneki, yılsız, sistemce) bunlarla geçerli sayılır. Tek harfli ek yalnızca ünlü.
const suffixCount = new Map()
for (const w of freq.keys()) {
  for (let i = 3; i <= w.length - 1; i++) {
    const tail = w.slice(i)
    if (tail.length > 10 || (tail.length === 1 && !/[aeıiouöü]/.test(tail))) continue
    if (freq.has(w.slice(0, i))) suffixCount.set(tail, (suffixCount.get(tail) ?? 0) + 1)
  }
}
const suffixes = [...suffixCount].filter(([, c]) => c >= 200).map(([t]) => t).sort()

const byClass = new Map()
for (const [w, f] of freq) {
  const c = Math.max(1, Math.floor(Math.log2(f)))
  const list = byClass.get(c) ?? []
  list.push(w)
  byClass.set(c, list)
}
const compress = (words) => {
  let prev = ''
  return words
    .sort()
    .map((w) => {
      let i = 0
      while (i < 9 && i < prev.length && i < w.length && prev[i] === w[i]) i++
      prev = w
      return i >= 2 ? `${i}${w.slice(i)}` : w
    })
    .join(' ')
}
const lines = [...byClass.keys()].sort((a, b) => b - a).map((c) => `${c}|${compress(byClass.get(c))}`)

// İngilizce: 3 harf ve üstü (Türkçede de geçenler dahil: idea, inter). Yazım kuralı Türkçe olmayanlara dokunmaz; metnin
// çoğu İngilizceyse Türkçe harf kuralı çalışmaz (Open → Öpen önerilmez), karışık metinde öneri tahmin olur (One → Öne).
const english = enTop

writeFileSync(
  OUT,
  `// Üretilen dosya, elle düzenleme: scripts/words.mjs (npm run words).\n` +
    `// TR_WORDS: her satır "sıklık sınıfı (log2)|kelimeler", sık olan önce, ön ek sıkıştırmalı.\n` +
    `// EN_WORDS: Türkçe olmayan sık İngilizce kelimeler, boşlukla ayrılmış.\n` +
    `export const TR_WORDS = ${JSON.stringify(lines.join('\n'))}\n` +
    `export const EN_WORDS = ${JSON.stringify(english.sort().join(' '))}\n` +
    `// SUFFIXES: kök + ek çözümlemesinde kullanılan sık ekler.\n` +
    `export const SUFFIXES = ${JSON.stringify(suffixes.join(' '))}\n`
)
console.log(`${freq.size} Türkçe kelime (${dropped} çözümlenemeyen atıldı), ${english.length} İngilizce, ${suffixes.length} ek → ${OUT}`)
