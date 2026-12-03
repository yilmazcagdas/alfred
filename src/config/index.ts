// Şirket ayarına tek giriş. Kodun hiçbir yerinde şirkete özgü sabit yazılmaz; hepsi buradan okunur.
// Ayar `company/` klasöründen üretilir (scripts/configure.mjs). Klasör yoksa boş ayar gelir ve ayar isteyen araçlar
// "Kurulum gerekli" gösterir. Testler `company.example/` profiliyle koşar (src/config/test-setup.ts).

import { GENERATED } from './generated'
import type { CompanyConfig, LibraryConfig, LibraryRole } from './types'

export type { CardMapping, CardTarget, DataColumns, DataConfig, DataSource, FieldsConfig } from './types'
export type { CompanyConfig, LibraryConfig, LibraryRole, MentorConfig, SupabaseConfig, SystemConfig, TeamConfig } from './types'
export { EMPTY_CONFIG } from './types'

let current: CompanyConfig = GENERATED

/** Geçerli ayar. Modül yüklenirken değil, kullanılacağı anda çağır (testler ayarı değiştirir). */
export function config(): CompanyConfig {
  return current
}

/** Yalnızca testler için. */
export function setConfig(next: CompanyConfig): void {
  current = next
}

export function isConfigured(): boolean {
  return current.company.trim() !== ''
}

export function hasSupabase(): boolean {
  return current.supabase !== null
}

export function librariesOf(role: LibraryRole): LibraryConfig[] {
  return current.libraries.filter((l) => l.role === role)
}

export function hasLibraries(): boolean {
  return current.libraries.length > 0
}
