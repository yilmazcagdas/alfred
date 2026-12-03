// Son Kontrol: teslim öncesi tek tarama. Mevcut araç taramalarının sonucundan araç başına bulgu sayısı çıkarır.
// Sayım, her aracın kendi ekranında gösterdiği sayıyla aynıdır (obfedes: bulgular; Sihirli Sayı: bulgu + metin stili;
// Detach Avcısı: bileşen + metin stili + değer + Surface). Min-Max Testi burada yok: dosyayı değiştirir.

import type {
  CleanupScanResult,
  DatesScanResult,
  DetachedScanResult,
  ImageDietScanResult,
  PriceScanResult,
  TextScanResult,
  TokensScanResult
} from '../types'

export type PreflightTool = 'text' | 'dates' | 'price' | 'tokens' | 'detached' | 'cleanup' | 'imagediet'

/** Tarama ve liste sırası: hafif metin taramaları önce, kütüphane okuyanlar sonra. */
export const PREFLIGHT_TOOLS: readonly PreflightTool[] = ['text', 'dates', 'price', 'tokens', 'detached', 'cleanup', 'imagediet']

export type PreflightStep =
  /** partial: kütüphane ya da bağlantı okunamadı, sayı eksik olabilir */
  | { state: 'done'; count: number; partial: boolean }
  /** Araç yalnızca seçili alanı tarar, seçim yok */
  | { state: 'needs-selection' }
  | { state: 'error' }

export type PreflightResults = Partial<Record<PreflightTool, PreflightStep>>

const done = (count: number, partial = false): PreflightStep => ({ state: 'done', count, partial })

export const countText = (r: TextScanResult): PreflightStep => done(r.findings.length)
export const countDates = (r: DatesScanResult): PreflightStep => done(r.findings.length)
export const countPrices = (r: PriceScanResult): PreflightStep =>
  r.scope === 'none' ? { state: 'needs-selection' } : done(r.findings.length)
export const countTokens = (r: TokensScanResult): PreflightStep =>
  done(r.findings.length + r.typography.length, r.libraryError !== null || r.typographyUnavailable !== undefined)
export const countDetached = (r: DetachedScanResult): PreflightStep =>
  done(
    r.findings.length + r.typography.length + r.values.length + r.surfaces.length,
    r.noConnection || r.valuesError !== null || r.typographyUnavailable !== undefined
  )
export const countCleanup = (r: CleanupScanResult): PreflightStep => done(r.findings.length)
export const countImages = (r: ImageDietScanResult): PreflightStep => done(r.findings.length)

export type PreflightStatus = 'pending' | 'issue' | 'ok' | 'info'

/** Satırın durumu: sonucu gelmemiş araç bekliyor; bulgu varsa sorun; taranamayan (seçim yok, hata, eksik) bilgi. */
export function stepStatus(step: PreflightStep | undefined): PreflightStatus {
  if (step === undefined) return 'pending'
  if (step.state !== 'done') return 'info'
  if (step.count > 0) return 'issue'
  return step.partial ? 'info' : 'ok'
}

/** Satırın alt yazısı. */
export function stepMeta(step: PreflightStep | undefined): string {
  if (step === undefined) return 'Sırada'
  if (step.state === 'needs-selection') return 'Kontrol edilecek alanı seç'
  if (step.state === 'error') return 'Taranamadı'
  const partial = step.partial ? ' · bağlantı yok, eksik tarandı' : ''
  return step.count === 0 ? `Bulgu yok${partial}` : `${step.count} bulgu${partial}`
}

export interface PreflightSummary {
  /** Bütün araçların sonucu geldi */
  finished: boolean
  /** Bulgusu olan araç sayısı */
  withIssues: number
  /** Toplam bulgu */
  total: number
  /** Hepsi tarandı, eksik yok, bulgu yok (yalnızca seçim isteyen araç temiz sayılmaz ama engel de değildir) */
  clean: boolean
}

export function summarize(results: PreflightResults, tools: readonly PreflightTool[] = PREFLIGHT_TOOLS): PreflightSummary {
  let withIssues = 0
  let total = 0
  let finished = true
  let blocked = false
  for (const tool of tools) {
    const step = results[tool]
    if (step === undefined) {
      finished = false
      continue
    }
    if (step.state === 'error') blocked = true
    if (step.state !== 'done') continue
    if (step.partial) blocked = true
    if (step.count > 0) {
      withIssues++
      total += step.count
    }
  }
  return { finished, withIssues, total, clean: finished && !blocked && total === 0 }
}

/**
 * Liste sırası: bulgusu olanlar üstte, sonra bekleyen ve bilgi satırları, temizler altta; eşitlikte tarama sırası.
 * Bildirimler'deki sırayla aynı mantık.
 */
export function orderTools(results: PreflightResults, tools: readonly PreflightTool[] = PREFLIGHT_TOOLS): PreflightTool[] {
  const rank = (t: PreflightTool) => {
    const s = stepStatus(results[t])
    return s === 'issue' ? 0 : s === 'ok' ? 2 : 1
  }
  return tools
    .map((t, i) => ({ t, i, r: rank(t) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.t)
}
