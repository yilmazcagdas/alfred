// src/workers/png-worker.ts'i tek dosyalık betiğe paketler ve UI'ın Blob'dan Worker açabilmesi için
// metin olarak src/ui/png-worker-code.ts'e yazar. `npm run build` her seferinde çağırır.
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'

const result = await build({
  entryPoints: ['src/workers/png-worker.ts'],
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2017',
  write: false
})
const code = result.outputFiles[0].text
writeFileSync(
  'src/ui/png-worker-code.ts',
  `// Üretilmiş dosya (scripts/png-worker.mjs); elle değiştirme.\nexport const PNG_WORKER_CODE = ${JSON.stringify(code)}\n`
)
console.log(`png-worker: ${Math.round(code.length / 1024)} KB`)
