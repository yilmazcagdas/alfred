// company/ → src/config/generated.ts. `npm run build` ve `npm test` öncesinde kendiliğinden koşar.
// company/ yoksa boş ayar yazılır (kurulmamış plugin). Ayar hatalıysa derleme durur ve hatalar listelenir.
import { mkdirSync, writeFileSync } from 'node:fs'

import { loadCompany } from './company.mjs'

const { config, errors, found } = loadCompany('company')
if (errors.length > 0) {
  console.error(`Şirket ayarında ${errors.length} sorun var:\n` + errors.map((e) => `  - ${e}`).join('\n'))
  process.exit(1)
}
mkdirSync('src/config', { recursive: true })
writeFileSync(
  'src/config/generated.ts',
  `// Üretildi: scripts/configure.mjs. Elle düzenleme; kaynak company/ klasörü.\n` +
    `import type { CompanyConfig } from './types'\n\n` +
    `export const GENERATED: CompanyConfig = ${JSON.stringify(config, null, 2)}\n`
)
console.log(found ? `Ayar: ${config.company} (${config.libraries.length} kütüphane, Supabase ${config.supabase ? 'var' : 'yok'})` : 'Ayar: company/ yok, plugin kurulmamış derleniyor')
