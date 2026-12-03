import { describe, expect, it } from 'vitest'
import { findDesigner, initials, normalizePersonName } from './team'
import { isAdmin } from '../lib/usage'

const list = [{ name: 'Çağla Yıldız' }, { name: 'Süleyman Aktan' }]

describe('team', () => {
  it('Türkçe harf ve büyük/küçük harf önemsiz eşleşir', () => {
    expect(findDesigner(list, 'CAGLA  YILDIZ')?.name).toBe('Çağla Yıldız')
    expect(findDesigner(list, 'süleyman aktan')?.name).toBe('Süleyman Aktan')
    // macOS dosya adları NFD gelebilir
    expect(findDesigner(list, 'Süleyman Aktan'.normalize('NFD'))?.name).toBe('Süleyman Aktan')
    expect(findDesigner(list, 'Başka Biri')).toBeNull()
    expect(findDesigner(list, null)).toBeNull()
  })

  it('normalize', () => {
    expect(normalizePersonName(' İpek  Işık ')).toBe('ipek isik')
  })

  it('baş harfler', () => {
    expect(initials('Çağla Yıldız')).toBe('ÇY')
    expect(initials('Kevser Değirmencioğlu')).toBe('KD')
    expect(initials('İpek')).toBe('İ')
  })
  it('Figma profil adı farklı olan ekip üyesini bulur', () => {
    const team = [{ name: 'Hüsnü Özkan' }, { name: 'Deniz Aktan' }]
    expect(findDesigner(team, 'Husnu')?.name).toBe('Hüsnü Özkan')
    expect(findDesigner(team, 'deniz.aktan')?.name).toBe('Deniz Aktan')
    expect(isAdmin('Husnu')).toBe(true)
    expect(isAdmin('deniz.aktan')).toBe(false)
  })
})
