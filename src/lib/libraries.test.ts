import { describe, expect, it } from 'vitest'

import { isDraftPageName, libraryKind, libraryRole, removedFrom } from './libraries'

describe('isDraftPageName', () => {
  it('taslak sayfaları', () => {
    expect(isDraftPageName('     🚧 Drafts')).toBe(true)
    expect(isDraftPageName('Taslaklar')).toBe(true)
    expect(isDraftPageName('🚧 Drafts [Do Not Use]')).toBe(true)
    expect(isDraftPageName('     ↳ Happy Coding...')).toBe(false)
    expect(isDraftPageName('🛑 Not for Coding')).toBe(false)
  })
})

describe('libraryKind', () => {
  it('ayardaki kütüphaneleri adından tanır (örnek profil)', () => {
    expect(libraryKind('[Library] Temel')).toBe('Temel')
    expect(libraryKind('temel')).toBe('Temel')
    expect(libraryKind('[Library] Temel v2')).toBe('Temel')
    expect(libraryKind('[Library] Kit - Web')).toBe('Kit – Web')
    expect(libraryRole('[Library] Temel')).toBe('tokens')
    expect(libraryRole('[Library] Kit - Web')).toBe('components')
  })
  it('diğerleri sistem dışı', () => {
    expect(libraryKind('Temelli Kit')).toBe('other')
    expect(libraryKind('Material 3')).toBe('other')
    expect(libraryRole('')).toBeNull()
  })
})

describe('removedFrom', () => {
  const published = [
    { name: 'Store & Seller / Official Store', kind: 'system' as const },
    { name: 'Store & Seller / Verified', kind: 'system' as const },
    { name: 'Button', kind: 'components-web' as const }
  ]
  it('sistem ailesinden silinmiş ikon: sistem + yerine geçen', () => {
    expect(removedFrom('Store & Seller / Official', published)).toEqual({ kind: 'system', replacement: 'Store & Seller / Official Store' })
  })
  it('aile var, karşılık yok: yalnızca kütüphane', () => {
    expect(removedFrom('Store & Seller / Gone', published)).toEqual({ kind: 'system' })
  })
  it('aile yoksa ya da adda aile yoksa null', () => {
    expect(removedFrom('Other / Official', published)).toBeNull()
    expect(removedFrom('Button', published)).toBeNull()
  })
})
