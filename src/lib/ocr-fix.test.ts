import { describe, expect, it } from 'vitest'

import type { OcrLine } from './ocr'
import { finishOcr } from './ocr-fix'
import { createDictionary } from './text-rules'
import { EN_WORDS, SUFFIXES, TR_WORDS } from './tr-words'

const dict = createDictionary(TR_WORDS, EN_WORDS, SUFFIXES)
const line = (text: string, suspect: string[] = [], paragraphStart = false): OcrLine => ({
  words: text.split(' ').map((t) => ({ text: t, suspect: suspect.includes(t) })),
  paragraphStart,
  continues: false
})

describe('finishOcr', () => {
  it('eksik Türkçe harfleri tamamlar', () => {
    const lines = [line('Sürat Kargo - Ucretsiz Kargo'), line('Tahmini Teslimat: 25 Agustos Carsamba')]
    expect(finishOcr(lines, dict)).toBe('Sürat Kargo - Ücretsiz Kargo\nTahmini Teslimat: 25 Ağustos Çarşamba')
  })
  it('sözlükte olmayan şüpheli kenar kelimesini atar, sözlükte olanı tutar', () => {
    expect(finishOcr([line('gswatkargo Sürat Kargo', ['gswatkargo'])], dict)).toBe('Sürat Kargo')
    expect(finishOcr([line('Fİ? Değerlendirme Özeti', ['Fİ?'])], dict)).toBe('Değerlendirme Özeti')
    expect(finishOcr([line('Sürat Kargo', ['Sürat'])], dict)).toBe('Sürat Kargo')
    expect(finishOcr([line('Free shipping', ['Free'])], dict)).toBe('Free shipping')
  })
  it('paragrafları boş satırla ayırır, İngilizce metne dokunmaz', () => {
    const lines = [line('Free shipping on orders over $50'), line('Add to Basket', [], true)]
    expect(finishOcr(lines, dict)).toBe('Free shipping on orders over $50\n\nAdd to Basket')
  })
  it('kelimenin ortasına karışmış büyük harfi küçültür, bilerek karışık ve tamamı büyük yazıma dokunmaz', () => {
    expect(finishOcr([line('SÜrat Kargo - KArgo')], dict)).toBe('Sürat Kargo - Kargo')
    expect(finishOcr([line('MacBook ve KARGO')], dict)).toBe('MacBook ve KARGO')
  })
})
