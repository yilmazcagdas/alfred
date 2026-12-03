import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type {
  DetachedFinding,
  DetachedProgressHandler,
  DetachedRelinkedHandler,
  DetachedRelinkResult,
  DetachedResultHandler,
  DetachedScanResult,
  FocusNodeHandler,
  RelinkDetachedHandler,
  ScanDetachedHandler,
  ScopeChangedHandler,
  SurfaceFinding,
  TokenFinding,
  TypeFinding
} from '../types'
import { Button, Checkbox, Collapse, DetailHeader, FindingRow, Footer, MentorBubble, Notice, ScanProgress, SectionTitle, SelectLink } from './components'

// Detach Avcısı: koparılmış (Detach) sistem / yardımcı kütüphane  / bileşen kütüphanesi bileşenleri. Kesin olanlar (Figma
// kaynağını yazmış) önce ve işaretli gelir; adı ya da yapısı benzeyen tahminler işaretsiz. Satırda Bağla ve Seç;
// toplu bağlama tek ⌘Z. Tek satır bağlanınca yerinde yeşile döner ve kapanır. OKB Birey gibi seçim kalkınca ana
// ekrana dönmez, açık sayfayı tarar; Alfred'e dönünce (pencere odağı) liste sessizce yenilenir.
// Devam 66: yalnızca koparılmış bileşen ve stil. Metin stili koparılmış: kopyada ana bileşendeki stil
// koparılmış ya da değerleri bir sistem stiliyle birebir aynı. Elle girilmiş sayı ve renkler Sihirli Sayı Bulucu'da.

const ROWS_PER_PAGE = 60
const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

type Phase = 'pending' | 'done' | 'leaving'

export function DetachedScreen({ onBack, onConnect }: { onBack: () => void; onConnect: () => void }) {
  const [result, setResult] = useState<DetachedScanResult | null>(null)
  const [progress, setProgress] = useState('Taranıyor…')
  const [scanning, setScanning] = useState(true)
  const [shown, setShown] = useState(ROWS_PER_PAGE)
  const [typeShown, setTypeShown] = useState(ROWS_PER_PAGE)
  const [valueShown, setValueShown] = useState(ROWS_PER_PAGE)
  const [surfaceShown, setSurfaceShown] = useState(ROWS_PER_PAGE)
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  const [checkedGuess, setCheckedGuess] = useState<Set<string>>(new Set())
  const [relinking, setRelinking] = useState(false)
  const relinkingRef = useRef(false)
  relinkingRef.current = relinking
  const [relinked, setRelinked] = useState<DetachedRelinkResult | null>(null)
  const [single, setSingle] = useState<{ id: string; phase: Phase; lost: number } | null>(null)
  const singleRef = useRef<string | null>(null)
  const timersRef = useRef<number[]>([])
  const contentRef = useRef<HTMLDivElement>(null)

  const scan = (quiet = false) => {
    if (!quiet) {
      setScanning(true)
      setShown(ROWS_PER_PAGE)
      setTypeShown(ROWS_PER_PAGE)
      setValueShown(ROWS_PER_PAGE)
      setSurfaceShown(ROWS_PER_PAGE)
      contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    }
    emit<ScanDetachedHandler>('SCAN_DETACHED')
  }

  useEffect(() => {
    const offProgress = on<DetachedProgressHandler>('DETACHED_PROGRESS', setProgress)
    const offResult = on<DetachedResultHandler>('DETACHED_RESULT', (r) => {
      setResult(r)
      setScanning(false)
    })
    const offRelinked = on<DetachedRelinkedHandler>('DETACHED_RELINKED', (r) => {
      const id = singleRef.current
      singleRef.current = null
      setRelinking(false)
      const done = r.done.find((d) => d.nodeId === id)
      const styledOne =
        id !== null && (r.styled.includes(id) || r.surfaced.includes(id) || (id.includes('|') && r.valuesUpdated > 0))
      if (id !== null && (done !== undefined || styledOne)) {
        const lost = done?.lostTexts ?? 0
        setSingle({ id, phase: 'done', lost })
        const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, ms))
        // Taşınamayan metin varsa okunacak cümle var: daha uzun kalır.
        const hold = REDUCED ? 0 : lost > 0 ? 2200 : 900
        later(hold, () => setSingle({ id, phase: 'leaving', lost }))
        later(hold + (REDUCED ? 0 : 360), () => {
          setResult((prev) =>
            prev === null
              ? prev
              : {
                  ...prev,
                  findings: prev.findings.filter((f) => f.nodeId !== id),
                  surfaces: prev.surfaces.filter((x) => x.nodeId !== id),
                  values: prev.values.filter((v) => v.id !== id),
                  typography: prev.typography.filter((t) => t.nodeId !== id)
                }
          )
          setSingle(null)
          scan(true)
        })
        return
      }
      setSingle(null)
      setRelinked(r)
      scan()
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      if (relinkingRef.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setRelinked(null)
        scan()
      }, 150)
    })
    const onFocus = () => {
      if (!relinkingRef.current) scan(true)
    }
    window.addEventListener('focus', onFocus)
    scan()
    return () => {
      offProgress()
      offResult()
      offRelinked()
      offScope()
      window.clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
      timersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const findings = result?.findings ?? []
  const typography = result?.typography ?? []
  const values = result?.values ?? []
  const surfaces = result?.surfaces ?? []
  const linkable = findings.filter((f) => f.relinkKey !== undefined)
  const styleable = typography.filter((t) => t.styleKey !== undefined)
  // Kesinler işaretli gelir (kullanıcı kaldırabilir), tahminler işaretsiz.
  const checkedRow = (id: string, certain: boolean) => (certain ? !unchecked.has(id) : checkedGuess.has(id))
  const isChecked = (f: DetachedFinding) => f.relinkKey !== undefined && checkedRow(f.nodeId, f.certain)
  const isTypeChecked = (t: TypeFinding) => t.styleKey !== undefined && checkedRow(t.nodeId, t.certain)
  const setChecked = (f: { nodeId: string; certain: boolean }, value: boolean) => {
    const update = (set: Set<string>, add: boolean) => {
      const next = new Set(set)
      if (add) next.add(f.nodeId)
      else next.delete(f.nodeId)
      return next
    }
    if (f.certain) setUnchecked((s) => update(s, !value))
    else setCheckedGuess((s) => update(s, value))
  }
  const selected = linkable.filter(isChecked)
  const selectedTypes = styleable.filter(isTypeChecked)
  const isValueChecked = (v: TokenFinding) => v.tokenKey !== null && checkedRow(v.id, v.unsure !== true)
  const setValueChecked = (v: TokenFinding, value: boolean) => setChecked({ nodeId: v.id, certain: v.unsure !== true }, value)
  const bindable = values.filter((v) => v.tokenKey !== null)
  const selectedValues = bindable.filter(isValueChecked)
  const allValuesChecked = bindable.length > 0 && selectedValues.length === bindable.length
  // Surface uyumsuzluğu kesin: işaretli gelir.
  const isSurfaceChecked = (x: SurfaceFinding) => checkedRow(x.nodeId, true)
  const selectedSurfaces = surfaces.filter(isSurfaceChecked)
  const allSurfacesChecked = surfaces.length > 0 && selectedSurfaces.length === surfaces.length
  const selectedCount = selected.length + selectedTypes.length + selectedValues.length + selectedSurfaces.length
  const allChecked = linkable.length > 0 && selected.length === linkable.length
  const allTypesChecked = styleable.length > 0 && selectedTypes.length === styleable.length
  const certainCount = findings.filter((f) => f.certain).length
  const where = result?.scope === 'selection' ? 'Seçtiğin alanda' : 'Bu sayfada'
  const busy = scanning || relinking || single !== null

  const relink = (
    rows: DetachedFinding[],
    types: TypeFinding[] = [],
    vals: TokenFinding[] = [],
    one = false,
    surfs: SurfaceFinding[] = []
  ) => {
    const first = rows[0]?.nodeId ?? types[0]?.nodeId ?? vals[0]?.id ?? surfs[0]?.nodeId
    singleRef.current = one ? first : null
    if (one) setSingle({ id: first, phase: 'pending', lost: 0 })
    else setRelinked(null)
    setRelinking(true)
    emit<RelinkDetachedHandler>(
      'RELINK_DETACHED',
      rows.map((f) => ({ nodeId: f.nodeId, key: f.relinkKey as string })),
      types.map((t) => ({ nodeId: t.nodeId, styleKey: t.styleKey as string, styleId: t.styleId, ranges: t.ranges })),
      vals.map((v) => ({ nodeId: v.nodeId, fields: v.fields, expected: v.expected, tokenKey: v.tokenKey as string })),
      surfs.map((x) => ({ nodeId: x.nodeId, value: x.expected }))
    )
  }
  const totalFound = findings.length + typography.length + values.length + surfaces.length

  const lostTotal = relinked?.done.reduce((n, d) => n + d.lostTexts, 0) ?? 0

  return (
    <div class="screen">
      <DetailHeader title="Detach Avcısı" onBack={onBack} onRefresh={() => scan()} refreshDisabled={busy} />
      <div class="content" ref={contentRef}>
        {result !== null &&
          !scanning &&
          !result.noConnection &&
          result.typographyUnavailable === undefined &&
          result.valuesError === null &&
          totalFound === 0 && (
          <MentorBubble line="detached" />
        )}
        {relinked !== null && relinked.done.length > 0 && (
          <Notice tone="success">
            {relinked.done.length} bileşen geri bağlandı. Geri almak için ⌘Z.
            {lostTotal > 0 && ` ${lostTotal} metin bileşende karşılığı olmadığı için taşınamadı.`}
          </Notice>
        )}
        {relinked !== null && relinked.skipped.length > 0 && (
          <Notice tone="error">
            {relinked.skipped.length} katman bağlanamadı: {relinked.skipped[0].reason}
          </Notice>
        )}
        {relinked !== null && relinked.surfaced.length > 0 && (
          <Notice tone="success">
            {relinked.surfaced.length} bileşenin Surface'i ekrana göre düzeltildi. Geri almak için ⌘Z.
          </Notice>
        )}
        {relinked !== null && relinked.surfaceSkipped.length > 0 && (
          <Notice tone="error">
            {relinked.surfaceSkipped.length} bileşen düzeltilemedi: {relinked.surfaceSkipped[0].reason}
          </Notice>
        )}
        {relinked !== null && relinked.valuesUpdated > 0 && (
          <Notice tone="success">{relinked.valuesUpdated} değer yeniden token'a bağlandı. Geri almak için ⌘Z.</Notice>
        )}
        {relinked !== null && relinked.valueSkipped.length > 0 && (
          <Notice tone="error">
            {relinked.valueSkipped.length} değer bağlanamadı: {relinked.valueSkipped[0].reason}
          </Notice>
        )}
        {relinked !== null && relinked.styled.length > 0 && (
          <Notice tone="success">{relinked.styled.length} metin sistem stiline bağlandı. Geri almak için ⌘Z.</Notice>
        )}
        {relinked !== null && relinked.styleSkipped.length > 0 && (
          <Notice tone="error">
            {relinked.styleSkipped.length} metne stil bağlanamadı: {relinked.styleSkipped[0].reason}
          </Notice>
        )}
        {result !== null && !scanning && result.noConnection && (
          <div class="section">
            <Notice>
              Figma bağlantısı yok: yalnızca Figma'nın koparıldı diye işaretlediği katmanlar bulundu, kütüphane adı
              yazılmadı, metin stillerine bakılmadı.
            </Notice>
            <Button kind="secondary" onClick={onConnect}>
              Bağlan
            </Button>
          </div>
        )}

        {result !== null && !scanning && !result.noConnection && result.typographyUnavailable !== undefined && (
          <Notice tone="error">{result.typographyUnavailable}</Notice>
        )}
        {result !== null && !scanning && result.valuesError !== null && (
          <Notice tone="error">Token'lar okunamadı ({result.valuesError}); koparılmış değerlere bakılmadı.</Notice>
        )}

        {result === null || scanning ? (
          <ScanProgress text={progress} />
        ) : totalFound === 0 ? (
          <Notice tone="success">
            {where} koparılmış bileşen{result.typographyUnavailable === undefined && ', metin stili'} ya da ekrana uymayan
            Surface yok.{' '}
            {result.scannedNodeCount} katman tarandı.
          </Notice>
        ) : (
          relinked === null &&
          findings.length > 0 && (
            <Notice>
              {where} {findings.length} koparılmış bileşen
              {findings.length > certainCount && `: ${certainCount} kesin · ${findings.length - certainCount} tahmin`}.
              Geri bağlayınca metinler korunur, elle yapılan diğer değişiklikler bileşenin değerine döner.
            </Notice>
          )
        )}

        {!scanning && findings.length > 0 && (
          <div class="section">
            <SectionTitle
              title="Koparılmışlar"
              meta={String(findings.length)}
              metaFirst
              action={
                linkable.length < 2
                  ? undefined
                  : {
                      label: allChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                      onClick: () => linkable.forEach((f) => setChecked(f, !allChecked)),
                      disabled: busy
                    }
              }
            />
            {findings.slice(0, shown).map((f) => {
              const mine = single !== null && single.id === f.nodeId
              const done = mine && single.phase !== 'pending'
              const target = f.componentName === '' ? 'Kaynak bileşen bulunamadı' : f.componentName
              return (
                <Collapse key={f.nodeId} open={!(mine && single.phase === 'leaving')} space="var(--space-md)">
                  <div
                    class={`finding-row${done ? ' finding-row--fixed' : ''}`}
                  >
                    {!done && f.relinkKey !== undefined && (
                      <Checkbox checked={isChecked(f)} onChange={(v) => setChecked(f, v)} label={f.name} />
                    )}
                    <div class="finding-row__text">
                      <div class="row-head">
                        <span class="t-body-strong cleanup-name">{f.name}</span>
                        {done ? (
                          <span class="fixed-tag t-caption">✓ Bağlandı</span>
                        ) : (
                          <span class="row-actions">
                            {f.relinkKey !== undefined && (
                              <button class="select-link t-caption" onClick={() => relink([f], [], [], true)} disabled={busy}>
                                Bağla
                              </button>
                            )}
                            <SelectLink
                              location={f.location}
                              onClick={() => {
                                emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)
                              }}
                            />
                          </span>
                        )}
                      </div>
                      <span class="t-caption fg-subtle cleanup-name">
                        → {target}
                        {f.variantName !== undefined && ` · ${f.variantName}`}
                      </span>
                      {done && single !== null && single.lost > 0 && (
                        <span class="t-caption fg-subtle">
                          {single.lost} metin bileşende karşılığı olmadığı için taşınamadı.
                        </span>
                      )}
                      {!done && f.relinkKey === undefined && f.componentName !== '' && (
                        <span class="t-caption fg-subtle">Yapısı bileşenden farklı; bileşeni elle koy.</span>
                      )}
                      <span class="cleanup-tags">
                        <span class="pill pill--muted">{f.certain ? 'Kesin' : 'Tahmin'}</span>
                        {f.library !== undefined && <span class="pill pill--muted">{f.library}</span>}
                      </span>
                    </div>
                  </div>
                </Collapse>
              )
            })}
            {findings.length > shown && (
              <Button kind="secondary" onClick={() => setShown(shown + ROWS_PER_PAGE)}>
                {Math.min(ROWS_PER_PAGE, findings.length - shown)} katman daha göster ({findings.length - shown} kaldı)
              </Button>
            )}
          </div>
        )}

        {!scanning && surfaces.length > 0 && (
          <div class="section">
            <SectionTitle
              title="Ekrana uymayan Surface"
              meta={String(surfaces.length)}
              metaFirst
              action={
                surfaces.length < 2
                  ? undefined
                  : {
                      label: allSurfacesChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                      onClick: () => surfaces.forEach((x) => setChecked({ nodeId: x.nodeId, certain: true }, !allSurfacesChecked)),
                      disabled: busy
                    }
              }
            />
            {surfaces.slice(0, surfaceShown).map((x) => {
              const mine = single !== null && single.id === x.nodeId
              const done = mine && single.phase !== 'pending'
              return (
                <Collapse key={x.nodeId} open={!(mine && single.phase === 'leaving')} space="var(--space-md)">
                  <div
                    class={`finding-row${done ? ' finding-row--fixed' : ''}`}
                  >
                    {!done && (
                      <Checkbox
                        checked={isSurfaceChecked(x)}
                        onChange={(v) => setChecked({ nodeId: x.nodeId, certain: true }, v)}
                        label={x.name}
                      />
                    )}
                    <div class="finding-row__text">
                      <div class="row-head">
                        <span class="t-body-strong cleanup-name">{x.name}</span>
                        {done ? (
                          <span class="fixed-tag t-caption">✓ Düzeltildi</span>
                        ) : (
                          <span class="row-actions">
                            <button class="select-link t-caption" onClick={() => relink([], [], [], true, [x])} disabled={busy}>
                              Düzelt
                            </button>
                            <SelectLink
                              location={x.location}
                              onClick={() => {
                                emit<FocusNodeHandler>('FOCUS_NODE', x.nodeId)
                              }}
                            />
                          </span>
                        )}
                      </div>
                      <span class="t-caption fg-subtle cleanup-name">
                        {x.current} → {x.expected} · {x.screenWidth} px ekran
                      </span>
                      {x.inInstance && (
                        <span class="cleanup-tags">
                          <span class="pill pill--muted">Bileşen içinde</span>
                        </span>
                      )}
                    </div>
                  </div>
                </Collapse>
              )
            })}
            {surfaces.length > surfaceShown && (
              <Button kind="secondary" onClick={() => setSurfaceShown(surfaceShown + ROWS_PER_PAGE)}>
                {Math.min(ROWS_PER_PAGE, surfaces.length - surfaceShown)} bileşen daha göster ({surfaces.length - surfaceShown}{' '}
                kaldı)
              </Button>
            )}
          </div>
        )}

        {!scanning && typography.length > 0 && (
          <div class="section">
            <SectionTitle
              title="Koparılmış metin stilleri"
              meta={String(typography.length)}
              metaFirst
              action={
                styleable.length < 2
                  ? undefined
                  : {
                      label: allTypesChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                      onClick: () => styleable.forEach((t) => setChecked(t, !allTypesChecked)),
                      disabled: busy
                    }
              }
            />
            {typography.slice(0, typeShown).map((t) => {
              const mine = single !== null && single.id === t.nodeId
              const done = mine && single.phase !== 'pending'
              return (
                <Collapse key={t.nodeId} open={!(mine && single.phase === 'leaving')} space="var(--space-md)">
                  <div
                    class={`finding-row${done ? ' finding-row--fixed' : ''}`}
                  >
                    {!done && t.styleKey !== undefined && (
                      <Checkbox checked={isTypeChecked(t)} onChange={(v) => setChecked(t, v)} label={t.title} />
                    )}
                    <div class="finding-row__text">
                      <div class="row-head">
                        <span class="t-body-strong cleanup-name">{t.title}</span>
                        {done ? (
                          <span class="fixed-tag t-caption">✓ Bağlandı</span>
                        ) : (
                          <span class="row-actions">
                            {t.styleKey !== undefined && (
                              <button class="select-link t-caption" onClick={() => relink([], [t], [], true)} disabled={busy}>
                                Bağla
                              </button>
                            )}
                            <SelectLink
                              location={t.location}
                              onClick={() => {
                                emit<FocusNodeHandler>('FOCUS_NODE', t.nodeId)
                              }}
                            />
                          </span>
                        )}
                      </div>
                      <span class="t-caption fg-subtle cleanup-name">
                        {t.spec}
                        {t.styleName !== undefined ? ` → ${t.styleName}` : ''}
                      </span>
                      {t.styleName === undefined && (
                        <span class="t-caption fg-subtle">Bu değerlerde sistem stili yok; uygun stili elle seç.</span>
                      )}
                      <span class="cleanup-tags">
                        <span class="pill pill--muted">
                          {t.styleName === undefined ? 'Stil yok' : t.certain ? 'Kesin' : 'Tahmin'}
                        </span>
                        {t.inInstance && <span class="pill pill--muted">Bileşen içinde</span>}
                      </span>
                    </div>
                  </div>
                </Collapse>
              )
            })}
            {typography.length > typeShown && (
              <Button kind="secondary" onClick={() => setTypeShown(typeShown + ROWS_PER_PAGE)}>
                {Math.min(ROWS_PER_PAGE, typography.length - typeShown)} metin daha göster ({typography.length - typeShown}{' '}
                kaldı)
              </Button>
            )}
          </div>
        )}
      </div>
      <Footer open={selectedCount > 0}>
        <Button kind="secondary" onClick={onBack}>
          Vazgeç
        </Button>
        <Button disabled={busy} onClick={() => relink(selected, selectedTypes, selectedValues, false, selectedSurfaces)}>
          {relinking
            ? 'Bağlanıyor…'
            : selectedCount === selected.length
              ? `${selected.length} bileşeni geri bağla`
              : selectedCount === selectedTypes.length
                ? `${selectedTypes.length} metne stil bağla`
                : selectedCount === selectedValues.length
                  ? `${selectedValues.length} değeri yeniden bağla`
                  : selectedCount === selectedSurfaces.length
                    ? `${selectedSurfaces.length} bileşenin Surface'ini düzelt`
                    : `${selectedCount} düzeltmeyi uygula`}
        </Button>
      </Footer>
    </div>
  )
}

