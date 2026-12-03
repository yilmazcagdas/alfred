import { describe, expect, it } from 'vitest'

import { FEATURES } from './features'

// Ana ekran kartı: açıklama 140 px genişlikte en fazla 2 satır. 46+ karakter 3 satıra taşıyor (Chrome'da Inter 12px ile ölçüldü).
describe('araç kartları', () => {
  it('açıklama 2 satıra sığacak kısalıkta', () => {
    for (const f of FEATURES) expect(f.description.length, f.title).toBeLessThanOrEqual(45)
  })
})
