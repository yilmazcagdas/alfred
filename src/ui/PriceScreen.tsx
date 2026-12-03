import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { PRICE_ISSUE_TITLES, type PriceIssueKind } from '../lib/prices'
import type {
  ApplyPricesHandler,
  FocusNodeHandler,
  PriceApplyResult,
  PriceFinding,
  PricesAppliedHandler,
  PricesResultHandler,
  PriceScanResult,
  ScanPricesHandler,
  ScopeChangedHandler
} from '../types'
import { Button, Collapse, DetailHeader, FindingRow, Footer, Notice, ScanProgress, SectionTitle } from './components'
import { Icon } from './icons'

// Fiyat Düzenleyici. Metin / Sihirli Sayı Bulucu kalıbı: seçimi izler, onaylı düzeltmeler tek ⌘Z,
// tek satır Düzelt yerinde yeşile döner ve kapanır. Düzeltmeler birbirine bağlı (kampanya satırı → kazanç → ödenecek)
// olduğu için tek düzeltmeden sonra yeniden taranır.

const ROWS_PER_PAGE = 60

const GROUPS: { title: string; kinds: PriceIssueKind[] }[] = [
  { title: 'Hesap tutmuyor', kinds: ['total', 'campaign', 'percent'] },
  { title: 'Kart fiyatları', kinds: ['old-low', 'placeholder'] },
  { title: 'Fiyat yazımı', kinds: ['format'] }
]

const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

export function PriceScreen({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<PriceScanResult | null>(null)
  const [scanning, setScanning] = useState(true)
  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  applyingRef.current = applying
  const [applied, setApplied] = useState<PriceApplyResult | null>(null)
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState<Record<string, number>>({})
  const [fixing, setFixing] = useState<{ id: string; phase: 'pending' | 'done' | 'leaving' } | null>(null)
  const singleRef = useRef<PriceFinding | null>(null)
  const timersRef = useRef<number[]>([])
  const contentRef = useRef<HTMLDivElement>(null)
  const scrollToTop = () => contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  const scan = () => {
    setScanning(true)
    emit<ScanPricesHandler>('SCAN_PRICES')
  }

  useEffect(() => {
    const offResult = on<PricesResultHandler>('PRICES_RESULT', (r) => {
      setResult(r)
      // Kullanıcının kaldırdığı işaretler aynı bulgu yeniden gelirse korunur.
      setUnchecked((prev) => new Set(r.findings.filter((f) => prev.has(f.id)).map((f) => f.id)))
      setScanning(false)
    })
    const offApplied = on<PricesAppliedHandler>('PRICES_APPLIED', (r) => {
      const row = singleRef.current
      singleRef.current = null
      setApplying(false)
      if (row !== null && r.updated > 0 && r.skipped.length === 0) {
        setFixing({ id: row.id, phase: 'done' })
        const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, ms))
        later(REDUCED ? 0 : 900, () => setFixing({ id: row.id, phase: 'leaving' }))
        later(REDUCED ? 0 : 1260, () => {
          setResult((prev) => (prev === null ? prev : { ...prev, findings: prev.findings.filter((f) => f.id !== row.id) }))
          setFixing(null)
          scan()
        })
        return
      }
      setFixing(null)
      setApplied(r)
      setShown({})
      scrollToTop()
      scan()
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', (hasSelection) => {
      if (applyingRef.current) return
      window.clearTimeout(timer)
      // Seçim kalkınca ana ekrana dönülmez: araç "bir alan seç" der, yeni seçimde kendiliğinden tarar.
      timer = window.setTimeout(() => {
        setFixing(null)
        setApplied(null)
        scrollToTop()
        scan()
      }, 150)
    })
    scan()
    return () => {
      offResult()
      offApplied()
      offScope()
      window.clearTimeout(timer)
      timersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const findings = result?.findings ?? []
  const selected = findings.filter((f) => !unchecked.has(f.id))

  const apply = (rows: PriceFinding[] = selected, single = false) => {
    singleRef.current = single ? rows[0] : null
    if (single) setFixing({ id: rows[0].id, phase: 'pending' })
    else setApplied(null)
    setApplying(true)
    emit<ApplyPricesHandler>('APPLY_PRICES', rows.flatMap((f) => f.edits))
  }

  const setChecked = (rows: PriceFinding[], checked: boolean) => {
    const next = new Set(unchecked)
    for (const f of rows) {
      if (checked) next.delete(f.id)
      else next.add(f.id)
    }
    setUnchecked(next)
  }

  const noSelection = result?.scope === 'none'

  return (
    <div class="screen">
      <DetailHeader title="Fiyat Düzenleyici" onBack={onBack} onRefresh={scan} refreshDisabled={scanning || applying || noSelection} />
      <div class="content" ref={contentRef}>
        {applied !== null && applied.updated > 0 && (
          <Notice tone="success">{applied.updated} fiyat katmanı düzeltildi. Geri almak için ⌘Z.</Notice>
        )}
        {applied !== null && applied.skipped.length > 0 && (
          <Notice tone="error">
            {applied.skipped.length} katman düzeltilemedi: {applied.skipped[0].reason}
          </Notice>
        )}

        {result === null || (scanning && findings.length === 0 && !noSelection) ? (
          <ScanProgress text="Fiyatlar okunuyor" />
        ) : noSelection ? (
          <div class="select-hint">
            <span class="select-hint__icon">
              <Icon name="tag" size={22} />
            </span>
            <span class="t-heading">Kontrol edilecek alanı seç</span>
            <span class="t-body subtle">
              Sipariş özeti, ürün kartları ya da bir ekran seç. Alfred yalnızca seçtiğin alandaki fiyatlara bakar.
            </span>
          </div>
        ) : findings.length === 0 ? (
          applied === null && (
            <Notice tone="success">
              Seçtiğin alanda fiyatlar tutarlı. {result.scannedTextCount} metin katmanı tarandı.
            </Notice>
          )
        ) : (
          applied === null && <Notice>Seçtiğin alanda {findings.length} fiyat sorunu var.</Notice>
        )}

        {GROUPS.map((group) => {
          const rows = findings.filter((f) => group.kinds.includes(f.kind))
          if (rows.length === 0) return null
          const limit = shown[group.title] ?? ROWS_PER_PAGE
          const allChecked = rows.every((f) => !unchecked.has(f.id))
          return (
            <div class="section" key={group.title}>
              <SectionTitle
                title={group.title}
                meta={String(rows.length)}
                metaFirst
                action={
                  rows.length < 2
                    ? undefined
                    : {
                        label: allChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                        onClick: () => setChecked(rows, !allChecked),
                        disabled: applying
                      }
                }
              />
              {rows.slice(0, limit).map((f) => {
                const mine = fixing !== null && fixing.id === f.id
                return (
                  <Collapse key={f.id} open={!(mine && fixing.phase === 'leaving')} space="var(--space-md)">
                    <FindingRow
                      title={PRICE_ISSUE_TITLES[f.kind]}
                      oldValue={f.before}
                      newValue={f.after}
                      location={f.location}
                      note={f.note}
                      checked={!unchecked.has(f.id)}
                      onCheck={(v) => setChecked([f], v)}
                      onLocate={() => emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)}
                      onFix={() => apply([f], true)}
                      fixDisabled={scanning || applying || fixing !== null}
                      fixed={mine && fixing.phase !== 'pending'}
                    />
                  </Collapse>
                )
              })}
              {rows.length > limit && (
                <Button kind="secondary" onClick={() => setShown({ ...shown, [group.title]: limit + ROWS_PER_PAGE })}>
                  {Math.min(ROWS_PER_PAGE, rows.length - limit)} sorun daha göster ({rows.length - limit} kaldı)
                </Button>
              )}
            </div>
          )
        })}
      </div>
      <Footer open={!((findings.length === 0 && result !== null && !scanning) || noSelection)}>
        <Button kind="secondary" onClick={onBack}>
          Vazgeç
        </Button>
        <Button disabled={selected.length === 0 || scanning || applying} onClick={() => apply()}>
          {applying ? 'Düzeltiliyor…' : `${selected.length} düzeltmeyi uygula`}
        </Button>
      </Footer>
    </div>
  )
}
