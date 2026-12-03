import { describe, expect, it } from 'vitest'

import { parseCsv, parseCsvCells } from './csv'

describe('parseCsv', () => {
  it('virgül, tırnaklı alan, alan içinde virgül ve satır sonu, "" kaçışı', () => {
    const rows = parseCsv('Ad,Açıklama,Fiyat\n"Kupa, 4\'lü","Çift ""cidarlı""\nbulaşık makinesinde yıkanır",279.90\n')
    expect(rows).toEqual([{ Ad: "Kupa, 4'lü", Açıklama: 'Çift "cidarlı"\nbulaşık makinesinde yıkanır', Fiyat: '279.90' }])
  })
  it('Türkçe Excel: noktalı virgül ayırıcı, BOM, CRLF', () => {
    const rows = parseCsv('﻿Ürün Adı;Fiyat\r\nTermos;1.249,90\r\n\r\nLamba;459\r\n')
    expect(rows).toEqual([
      { 'Ürün Adı': 'Termos', Fiyat: '1.249,90' },
      { 'Ürün Adı': 'Lamba', Fiyat: '459' }
    ])
  })
  it('sekmeyle ayrılmış', () => {
    expect(parseCsvCells('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
  })
  it('eksik hücre boş, boş dosya boş liste', () => {
    expect(parseCsv('a,b,c\n1')).toEqual([{ a: '1', b: '', c: '' }])
    expect(parseCsv('')).toEqual([])
  })
})
