// Sızıntı denetimi: depoya girecek dosyalarda ve build/ çıktısında şirkete özel ya da gizli hiçbir şey kalmamalı.
// Her commit ve push öncesi: `npm run leak-check`. Sıfır bulgu şart; bulgu varsa süreç 1 ile çıkar.
//
// Üç katman:
//  1. Genel kalıplar (her kurulumda çalışır): anahtar biçimleri, Supabase proje adresi, gömülü büyük görseller.
//  2. Yasak yollar: depoya girmemesi gereken dosyalar.
//  3. Özel liste (isteğe bağlı, depoda DURMAZ): ALFRED_LEAK_LIST dosyasındaki dizgiler (satır başına bir tane;
//     `re:` ile başlayan satır düzenli ifade) ve ALFRED_PRIVATE_SOURCE klasöründen kendiliğinden çıkarılan kimlikler.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const PRIVATE = process.env.ALFRED_PRIVATE_SOURCE ?? '../Alfred'
const LIST = process.env.ALFRED_LEAK_LIST ?? '../alfred-leak-list.txt'
const SELF = 'scripts/leak-check.mjs'

const tracked = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean)
const built = existsSync('build') ? readdirSync('build').map((f) => join('build', f)) : []
const files = [...tracked, ...built].filter((f) => f !== SELF && existsSync(f) && statSync(f).isFile())

/** app/tbl + 14 karakter; içinde hem rakam hem büyük harf olmalı (approvedStyleKeys gibi adlar sayılmaz). */
const AIRTABLE_ID = /\b(?:app|tbl)(?=[A-Za-z0-9]{0,13}[0-9])(?=[A-Za-z0-9]{0,13}[A-Z])[A-Za-z0-9]{14}\b/

const GENERIC = [
  { name: 'Supabase anahtarı', re: /sb_(?:publishable|secret)_[A-Za-z0-9_-]{20,}/ },
  { name: 'JWT', re: /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'Airtable anahtarı', re: /pat[A-Za-z0-9]{14}\.[a-f0-9]{40,}/ },
  { name: 'Figma anahtarı', re: /figd_[A-Za-z0-9_-]{20,}/ },
  { name: 'Anthropic anahtarı', re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'Slack webhook', re: /hooks\.slack\.com\/(?:services|triggers)\/[A-Za-z0-9/]{10,}/ },
  { name: 'Supabase proje adresi', re: /[a-z0-9]{20}\.supabase\.co/ },
  { name: 'Airtable kimliği', re: AIRTABLE_ID }
]
const FORBIDDEN_PATHS = [/^Docs\//, /^CLAUDE-arsiv/, /airtable-token/, /^assets\/(avatars|categories|corpus)\//, /team\/avatars\.ts$/, /category-images\.ts$/, /^company\//]
/** Gömülü görsel: kaynakta 4 KB'tan büyük base64 veri adresi (fotoğraf, kategori görseli). build/ bunun dışında. */
const BIG_DATA_URI = /data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]{4000,}/

const needles = []
if (existsSync(LIST)) {
  for (const line of readFileSync(LIST, 'utf8').split('\n')) {
    const t = line.trim()
    if (t === '' || t.startsWith('#')) continue
    needles.push(t.startsWith('re:') ? { name: t, re: new RegExp(t.slice(3)) } : { name: t, text: t })
  }
}
if (existsSync(PRIVATE)) {
  const read = (p) => (existsSync(join(PRIVATE, p)) ? readFileSync(join(PRIVATE, p), 'utf8') : '')
  const add = (label, values) => {
    for (const v of new Set(values)) if (v && v.length >= 6) needles.push({ name: `${label} (özel kaynaktan)`, text: v })
  }
  const all = ['src/data/airtable-token.ts', 'src/data/source.ts', 'src/data/team-words.ts', 'src/notify/libraries.ts', 'Docs/sql/feedback_slack.sql', 'CLAUDE.md', 'package.json']
    .map(read)
    .join('\n')
  add('anahtar', all.match(/['"`][A-Za-z0-9_.-]{32,}['"`]/g)?.map((s) => s.slice(1, -1)) ?? [])
  add('Supabase', all.match(/[a-z0-9]{20}(?=\.supabase\.co)/g) ?? [])
  add('Airtable', all.match(new RegExp(AIRTABLE_ID.source, 'g')) ?? [])
  add('Figma dosyası', all.match(/\b(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[a-z])(?=[A-Za-z0-9]*[A-Z])[A-Za-z0-9]{22}\b/g) ?? [])
  add('plugin kimliği', all.match(/\b\d{19}\b/g) ?? [])
  const avatars = join(PRIVATE, 'assets/avatars')
  if (existsSync(avatars)) add('kişi', readdirSync(avatars).filter((f) => !f.startsWith('.')).map((f) => f.replace(/\.[a-z]+$/i, '').normalize('NFC')))
}

const findings = []
for (const file of files) {
  if (FORBIDDEN_PATHS.some((re) => re.test(file))) findings.push(`${file}: bu yol depoda olmamalı`)
  const text = readFileSync(file, 'utf8').normalize('NFC')
  const at = (index) => text.slice(0, index).split('\n').length
  for (const g of GENERIC) {
    const m = g.re.exec(text)
    if (m) findings.push(`${file}:${at(m.index)}: ${g.name}`)
  }
  if (!file.startsWith('build/')) {
    const m = BIG_DATA_URI.exec(text)
    if (m) findings.push(`${file}:${at(m.index)}: gömülü büyük görsel`)
  }
  // Kilit dosyasındaki bütünlük özetleri rastgele harf dizisidir; özel dizgi araması yanlış alarm verir.
  if (file === 'package-lock.json') continue
  for (const n of needles) {
    const index = n.re ? (n.re.exec(text)?.index ?? -1) : text.indexOf(n.text)
    if (index >= 0) findings.push(`${file}:${at(index)}: ${n.name}`)
  }
}

console.log(`${files.length} dosya tarandı · ${needles.length} özel dizgi${existsSync(PRIVATE) ? '' : ' (özel kaynak yok)'}`)
if (findings.length > 0) {
  console.error(`\n${findings.length} sızıntı bulundu:\n` + findings.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log('Sızıntı yok.')
