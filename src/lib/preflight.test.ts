import { describe, expect, it } from 'vitest'

import {
  countDetached,
  countPrices,
  countTokens,
  orderTools,
  PREFLIGHT_TOOLS,
  stepMeta,
  stepStatus,
  summarize,
  type PreflightResults
} from './preflight'
import type { DetachedScanResult, PriceScanResult, TokensScanResult } from '../types'

const tokens = (over: Partial<TokensScanResult> = {}): TokensScanResult => ({
  scope: 'page',
  scannedNodeCount: 10,
  findings: [],
  typography: [],
  libraryError: null,
  tokenCount: 100,
  ...over
})

const detached = (over: Partial<DetachedScanResult> = {}): DetachedScanResult =>
  ({
    scope: 'page',
    scannedNodeCount: 10,
    findings: [],
    surfaces: [],
    values: [],
    valuesError: null,
    typography: [],
    noConnection: false,
    ...over
  }) as DetachedScanResult

const list = (n: number) => Array.from({ length: n }, () => ({})) as never[]

describe('sayım', () => {
  it('Sihirli Sayı: bulgu + metin stili', () => {
    expect(countTokens(tokens({ findings: list(3), typography: list(2) }))).toEqual({ state: 'done', count: 5, partial: false })
  })
  it('Sihirli Sayı: sistem okunamadıysa eksik', () => {
    expect(countTokens(tokens({ libraryError: 'yok' }))).toEqual({ state: 'done', count: 0, partial: true })
    expect(countTokens(tokens({ typographyUnavailable: 'yok' }))).toMatchObject({ partial: true })
  })
  it('Detach Avcısı: dört liste toplanır', () => {
    const r = detached({ findings: list(1), typography: list(2), values: list(3), surfaces: list(4) })
    expect(countDetached(r)).toEqual({ state: 'done', count: 10, partial: false })
  })
  it('Detach Avcısı: bağlantı yoksa eksik', () => {
    expect(countDetached(detached({ noConnection: true }))).toMatchObject({ partial: true })
  })
  it('Fiyat: seçim yoksa taranmadı', () => {
    const none: PriceScanResult = { scope: 'none', scannedTextCount: 0, findings: [] }
    expect(countPrices(none)).toEqual({ state: 'needs-selection' })
    expect(countPrices({ scope: 'selection', scannedTextCount: 4, findings: list(2) })).toEqual({ state: 'done', count: 2, partial: false })
  })
})

describe('satır', () => {
  it('durum', () => {
    expect(stepStatus(undefined)).toBe('pending')
    expect(stepStatus({ state: 'done', count: 2, partial: false })).toBe('issue')
    expect(stepStatus({ state: 'done', count: 0, partial: false })).toBe('ok')
    expect(stepStatus({ state: 'done', count: 0, partial: true })).toBe('info')
    expect(stepStatus({ state: 'needs-selection' })).toBe('info')
    expect(stepStatus({ state: 'error' })).toBe('info')
  })
  it('alt yazı', () => {
    expect(stepMeta(undefined)).toBe('Sırada')
    expect(stepMeta({ state: 'done', count: 0, partial: false })).toBe('Bulgu yok')
    expect(stepMeta({ state: 'done', count: 7, partial: false })).toBe('7 bulgu')
    expect(stepMeta({ state: 'done', count: 7, partial: true })).toBe('7 bulgu · bağlantı yok, eksik tarandı')
    expect(stepMeta({ state: 'needs-selection' })).toBe('Kontrol edilecek alanı seç')
  })
})

describe('özet', () => {
  const all = (count: number): PreflightResults =>
    Object.fromEntries(PREFLIGHT_TOOLS.map((t) => [t, { state: 'done', count, partial: false }])) as PreflightResults

  it('hepsi temiz', () => {
    expect(summarize(all(0))).toEqual({ finished: true, withIssues: 0, total: 0, clean: true })
  })
  it('seçim isteyen araç temizliği bozmaz', () => {
    expect(summarize({ ...all(0), price: { state: 'needs-selection' } }).clean).toBe(true)
  })
  it('eksik tarama ya da hata temiz sayılmaz', () => {
    expect(summarize({ ...all(0), tokens: { state: 'done', count: 0, partial: true } }).clean).toBe(false)
    expect(summarize({ ...all(0), cleanup: { state: 'error' } }).clean).toBe(false)
  })
  it('süren tarama bitmiş sayılmaz', () => {
    const r = all(0)
    delete r.imagediet
    expect(summarize(r)).toMatchObject({ finished: false, clean: false })
  })
  it('bulgular toplanır', () => {
    const r = { ...all(0), text: { state: 'done', count: 3, partial: false }, cleanup: { state: 'done', count: 4, partial: false } } as PreflightResults
    expect(summarize(r)).toMatchObject({ withIssues: 2, total: 7, clean: false })
  })
})

describe('sıra', () => {
  it('bulgulu üstte, temiz altta, gerisi tarama sırasında', () => {
    const r: PreflightResults = {
      text: { state: 'done', count: 0, partial: false },
      dates: { state: 'done', count: 2, partial: false },
      price: { state: 'needs-selection' },
      cleanup: { state: 'done', count: 1, partial: false }
    }
    expect(orderTools(r)).toEqual(['dates', 'cleanup', 'price', 'tokens', 'detached', 'imagediet', 'text'])
  })
})
