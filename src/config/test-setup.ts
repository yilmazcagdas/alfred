// Testler her zaman depodaki örnek profille (company.example/) koşar; adopte edenin kendi ayarı testleri etkilemez.
import { loadCompany } from '../../scripts/company.mjs'
import { setConfig } from './index'
import type { CompanyConfig } from './types'

const { config, errors } = loadCompany('company.example')
if (errors.length > 0) throw new Error(`company.example hatalı:\n${errors.join('\n')}`)
setConfig(config as CompanyConfig)
