// create-figma-plugin, package.json'daki bilmediği manifest alanlarını atar; bunları burada ekliyoruz.
// Plugin kimliği, adı ve bağlanılacak adresler şirket ayarından gelir (company/alfred.config.json).
// enablePrivatePluginApi: `figma.fileKey` dolu gelsin (geliştirme içe aktarmasında ve kuruluş içi yayında çalışır).
import { allowedDomains, loadCompany, networkReasoning } from './scripts/company.mjs'

export default function (manifest) {
  const { config } = loadCompany('company')
  return {
    ...manifest,
    id: config.plugin.id,
    name: config.plugin.name,
    networkAccess: { allowedDomains: allowedDomains(config), reasoning: networkReasoning(config) },
    enablePrivatePluginApi: true
  }
}
