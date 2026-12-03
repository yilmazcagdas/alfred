import { describe, expect, it } from 'vitest'

import { countText } from './charcount'

describe('countText', () => {
  it('boş metin', () => expect(countText('')).toEqual({ chars: 0, words: 0, lines: 0 }))
  it('boşluklar karakter sayılır, kelime sayılmaz', () =>
    expect(countText('Sana  özel  fırsat')).toEqual({ chars: 18, words: 3, lines: 1 }))
  it('satırlar ve yumuşak satır sonu', () => expect(countText('Bir\nİki' + String.fromCharCode(0x2028) + 'Üç').lines).toBe(3))
  it('emoji ve Türkçe harf tek karakter', () => expect(countText('Selam 👋🏻 ş').chars).toBe(9))
  it('yalnızca noktalama kelime değil', () => expect(countText('Merhaba — dünya !').words).toBe(2))
})
