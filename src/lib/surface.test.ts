import { describe, expect, it } from 'vitest'

import { expectedSurface, surfaceMismatch } from './surface'

describe('expectedSurface', () => {
  it('genişliğe göre', () => {
    expect(expectedSurface(1440)).toBe('Desktop')
    expect(expectedSurface(1000)).toBe('Desktop')
    expect(expectedSurface(375)).toBe('Small Devices')
    expect(expectedSurface(500)).toBe('Small Devices')
    expect(expectedSurface(768)).toBeNull()
  })
})

describe('surfaceMismatch', () => {
  it('375 ekranda Desktop varyantı', () => {
    expect(surfaceMismatch({ Surface: 'Desktop', 'Billing Type': 'Individual' }, 375)).toBe('Small Devices')
  })
  it('masaüstünde Small Devices', () => {
    expect(surfaceMismatch({ Surface: 'Small Devices' }, 1440)).toBe('Desktop')
  })
  it('uyan varyant bulgu değil', () => {
    expect(surfaceMismatch({ Surface: 'Desktop' }, 1440)).toBeNull()
    expect(surfaceMismatch({ Surface: 'small devices' }, 375)).toBeNull()
  })
  it('Surface yoksa ya da genişlik belirsizse bakılmaz', () => {
    expect(surfaceMismatch({ Size: 'Large' }, 375)).toBeNull()
    expect(surfaceMismatch(null, 375)).toBeNull()
    expect(surfaceMismatch({ Surface: 'Desktop' }, 768)).toBeNull()
  })
})
