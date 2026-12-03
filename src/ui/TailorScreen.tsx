import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type { TailorFinding, TailorOp, TailorSection } from '../lib/component-tailor'
import type {
  ApplyTailorHandler,
  FocusNodeHandler,
  ScanTailorHandler,
  ScopeChangedHandler,
  TailorApplyResult,
  TailorAppliedHandler,
  TailorProgressHandler,
  TailorResultHandler,
  TailorScanResult,
  TextStyleEdit,
  TokenEdit,
  TokenFinding,
  TypeFinding
} from '../types'
import { Button, Collapse, DetailHeader, FindingRow, Footer, Notice, ScanProgress, SectionTitle } from './components'

// Bileşen Terzisi: seçilen yerel bileşeni sistem kütüphaneleri kalıbına getirir.
// Yalnızca seçim: seçim kalkınca ana ekrana dönmez, "Bileşen ya da varyant seti seç" der. Kesinler işaretli,
// öneriler işaretsiz gelir; adı tasarımcının vereceği değerde yalnızca Seç. Tekrar eden bulgu tek grup kartı.
// Düzeltmeler birbirine bağlı (adlar, sıra) olduğu için her uygulamadan sonra yeniden taranır; tek ⌘Z.

const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

const SECTIONS: { id: TailorSection | 'tokens' | 'typography'; title: string }[] = [
  { id: 'name', title: 'Ad' },
  { id: 'variants', title: 'Varyantlar' },
  { id: 'props', title: 'Property’ler' },
  { id: 'layers', title: 'Katmanlar' },
  { id: 'tokens', title: 'Token' },
  { id: 'typography', title: 'Metin stili' }
]

/** Ekrandaki bir satır: kurallardan gelen bulgu ya da Sihirli Sayı'nın token / metin stili grubu. */
interface Row {
  id: string
  section: (typeof SECTIONS)[number]['id']
  finding: TailorFinding
  tokens: TokenFinding[]
  texts: TypeFinding[]
}

function fieldLabel(field: string): string {
  if (field === 'itemSpacing' || field === 'counterAxisSpacing') return 'gap'
  if (field.startsWith('padding')) return 'padding'
  if (/radius/i.test(field)) return 'radius'
  if (field.startsWith('fills')) return 'dolgu'
  if (field.startsWith('strokes')) return 'çizgi rengi'
  if (/stroke/i.test(field)) return 'çizgi'
  return field
}

const tokenPair = (t: TokenFinding) => ({ before: `${fieldLabel(t.fields[0])} ${t.before}`, after: t.after ?? '—' })

/** Token ve metin stili bulgularını grup kartlarına çevirir (Kesin / Öneri ayrı). */
function valueRows(result: TailorScanResult): Row[] {
  const rows: Row[] = []
  const group = (
    id: string,
    section: Row['section'],
    title: string,
    certain: boolean,
    tokens: TokenFinding[],
    texts: TypeFinding[],
    note?: string
  ) => {
    const pairs = [...tokens.map(tokenPair), ...texts.map((t) => ({ before: t.title, after: t.styleName ?? '—' }))]
    if (pairs.length === 0) return
    rows.push({
      id,
      section,
      tokens,
      texts,
      finding: {
        id,
        section: 'layers',
        title,
        before: pairs[0].before,
        after: pairs[0].after,
        note,
        certain,
        count: pairs.length > 1 ? pairs.length : undefined,
        extra: pairs.slice(1),
        ops: [],
        focusId: tokens[0]?.nodeId ?? texts[0]?.nodeId ?? ''
      }
    })
  }
  const bindable = result.tokens.filter((t) => t.tokenKey !== null)
  group('tokens', 'tokens', 'Token verilmemiş değer', true, bindable.filter((t) => t.unsure !== true && t.near !== true), [])
  group(
    'tokens-guess',
    'tokens',
    'Token önerisi',
    false,
    bindable.filter((t) => t.unsure === true || t.near === true),
    [],
    'Birden çok token ya da en yakın renk; bak, sonra uygula.'
  )
  const loose = result.tokens.filter((t) => t.tokenKey === null)
  if (loose.length > 0)
    rows.push({
      id: 'tokens-none',
      section: 'tokens',
      tokens: [],
      texts: [],
      finding: {
        id: 'tokens-none',
        section: 'layers',
        title: 'Token karşılığı yok',
        before: tokenPair(loose[0]).before,
        after: null,
        note: 'Sistemde bu değerde token yok; değeri bir token’a yaklaştır.',
        certain: false,
        count: loose.length > 1 ? loose.length : undefined,
        extra: loose.slice(1).map((t) => ({ before: tokenPair(t).before, after: '' })),
        ops: [],
        focusId: loose[0].nodeId
      }
    })
  const styleable = result.typography.filter((t) => t.styleKey !== undefined)
  group('typography', 'typography', 'Metin stili yok', true, [], styleable.filter((t) => t.certain))
  group('typography-guess', 'typography', 'Metin stili önerisi', false, [], styleable.filter((t) => !t.certain), 'Font ve punto tutuyor, diğer değerler farklı.')
  return rows
}

export function TailorScreen({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<TailorScanResult | null>(null)
  const [progress, setProgress] = useState('Taranıyor…')
  const [scanning, setScanning] = useState(true)
  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  applyingRef.current = applying
  const [applied, setApplied] = useState<(TailorApplyResult & { rows: number }) | null>(null)
  // Varsayılan: Kesin işaretli, Öneri işaretsiz. Kullanıcının değiştirdikleri burada.
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map())
  const [fixing, setFixing] = useState<{ id: string; phase: 'pending' | 'done' | 'leaving' } | null>(null)
  const singleRef = useRef<string | null>(null)
  const countRef = useRef(0)
  const timersRef = useRef<number[]>([])
  const contentRef = useRef<HTMLDivElement>(null)
  const scrollToTop = () => contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })

  const scan = (quiet = false) => {
    if (!quiet) setScanning(true)
    emit<ScanTailorHandler>('SCAN_TAILOR')
  }

  useEffect(() => {
    const offProgress = on<TailorProgressHandler>('TAILOR_PROGRESS', setProgress)
    const offResult = on<TailorResultHandler>('TAILOR_RESULT', (r) => {
      setResult(r)
      setScanning(false)
    })
    const offApplied = on<TailorAppliedHandler>('TAILOR_APPLIED', (r) => {
      const id = singleRef.current
      singleRef.current = null
      setApplying(false)
      setToggled(new Map())
      if (id !== null && r.skipped.length === 0) {
        setFixing({ id, phase: 'done' })
        const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, ms))
        later(REDUCED ? 0 : 900, () => setFixing({ id, phase: 'leaving' }))
        later(REDUCED ? 0 : 1260, () => {
          setFixing(null)
          scan(true)
        })
        return
      }
      setFixing(null)
      setApplied({ ...r, rows: countRef.current })
      scrollToTop()
      scan()
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      if (applyingRef.current) return
      window.clearTimeout(timer)
      // Seçim kalkınca ana ekrana dönülmez: araç "Bileşen ya da varyant seti seç" der, yeni seçimde tarar.
      timer = window.setTimeout(() => {
        setApplied(null)
        setToggled(new Map())
        scrollToTop()
        scan()
      }, 150)
    })
    scan()
    return () => {
      offProgress()
      offResult()
      offApplied()
      offScope()
      window.clearTimeout(timer)
      timersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const target = result?.target ?? null
  const rows: Row[] =
    result === null
      ? []
      : [...result.findings.map((f) => ({ id: f.id, section: f.section, finding: f, tokens: [], texts: [] })), ...valueRows(result)]
  const fixable = (r: Row) => r.finding.ops.length > 0 || r.tokens.length > 0 || r.texts.length > 0
  const isChecked = (r: Row) => fixable(r) && (toggled.get(r.id) ?? r.finding.certain)
  const setChecked = (r: Row, v: boolean) => setToggled((m) => new Map(m).set(r.id, v))
  const selected = rows.filter(isChecked)
  const busy = scanning || applying || fixing !== null

  const apply = (list: Row[], one = false) => {
    if (target === null || list.length === 0) return
    singleRef.current = one ? list[0].id : null
    countRef.current = list.length
    if (one) setFixing({ id: list[0].id, phase: 'pending' })
    else setApplied(null)
    setApplying(true)
    const ops: TailorOp[] = list.flatMap((r) => r.finding.ops)
    const tokens: TokenEdit[] = list.flatMap((r) =>
      r.tokens.map((t) => ({ nodeId: t.nodeId, fields: t.fields, expected: t.expected, tokenKey: t.tokenKey as string }))
    )
    const texts: TextStyleEdit[] = list.flatMap((r) =>
      r.texts.map((t) => ({ nodeId: t.nodeId, styleKey: t.styleKey as string, styleId: t.styleId, ranges: t.ranges }))
    )
    emit<ApplyTailorHandler>('APPLY_TAILOR', target.id, ops, tokens, texts)
  }

  const focus = (id: string) => {
    if (id === '') return
    emit<FocusNodeHandler>('FOCUS_NODE', id)
  }

  const footerLabel = () => {
    if (applying) return 'Uygulanıyor…'
    if (selected.length === 1 && selected[0].finding.fixLabel === 'Birleştir') return 'Tek sette birleştir'
    if (selected.length === 1 && selected[0].finding.fixLabel === 'Ekle') return 'Eksik varyantı ekle'
    return `${selected.length} düzeltmeyi uygula`
  }

  const renderRow = (r: Row) => {
    const f = r.finding
    const mine = fixing !== null && fixing.id === r.id
    const done = mine && fixing.phase !== 'pending'
    const canFix = fixable(r)
    const extra = (
      <Fragment>
        {f.extra !== undefined && f.extra.length > 0 && (
          <span class="tailor-list t-caption">
            {f.extra.slice(0, 6).map((p) => (
              <span key={p.before + p.after}>
                <span class="fg-error">{p.before}</span>
                {p.after !== '' && (
                  <Fragment>
                    {' → '}
                    <span class="fg-success">{p.after}</span>
                  </Fragment>
                )}
              </span>
            ))}
            {f.extra.length > 6 && <span class="subtler">{f.extra.length - 6} tane daha</span>}
          </span>
        )}
        {canFix && !done && (
          <span class="cleanup-tags">
            <span class="pill pill--muted">{f.certain ? 'Kesin' : 'Öneri'}</span>
          </span>
        )}
      </Fragment>
    )
    return (
      <Collapse key={r.id} open={!(mine && fixing.phase === 'leaving')} space="var(--space-md)">
        <FindingRow
          title={f.title}
          oldValue={f.before === '' ? 'Yok' : f.before}
          oldTone={f.before === '' ? 'success' : undefined}
          newValue={f.after}
          note={f.note}
          count={f.count}
          location={target?.name ?? ''}
          checked={isChecked(r)}
          onCheck={canFix ? (v) => setChecked(r, v) : undefined}
          onFix={canFix ? () => apply([r], true) : undefined}
          fixLabel={f.count !== undefined && canFix ? 'Hepsini düzelt' : f.fixLabel}
          fixDisabled={busy}
          onLocate={() => focus(f.focusId)}
          fixed={done}
          extra={extra}
        />
      </Collapse>
    )
  }

  const kindLabel = target === null ? '' : target.kind === 'set' ? `${target.variantCount} varyant` : 'bileşen'

  return (
    <div class="screen">
      <DetailHeader title="Bileşen Terzisi" onBack={onBack} onRefresh={() => scan()} refreshDisabled={busy} />
      <div class="content" ref={contentRef}>
        {applied !== null && applied.fixed > 0 && (
          <Notice tone="success">
            {applied.rows} düzeltme yapıldı
            {applied.newName !== undefined && (
              <Fragment>
                : artık <span class="t-body-strong">{applied.newName}</span>
              </Fragment>
            )}
            .{applied.instances > 0 && ` ${applied.screens > 0 ? `${applied.screens} ekrandaki ` : ''}${applied.instances} kopya bağlı kaldı.`} Geri
            almak için ⌘Z.
          </Notice>
        )}
        {applied !== null && applied.skipped.length > 0 && (
          <Notice tone="error">
            {applied.skipped.length} düzeltme yapılamadı: {applied.skipped[0]}
          </Notice>
        )}
        {result === null || scanning ? (
          <ScanProgress text={progress} />
        ) : target === null ? (
          <Notice>{result.reason ?? 'Bileşen ya da varyant seti seç.'}</Notice>
        ) : (
          <Fragment>
            {result.tokenError !== null && (
              <Notice tone="error">Token’lar okunamadı ({result.tokenError}); değerlere bakılmadı.</Notice>
            )}
            {rows.length === 0 ? (
              <Notice tone="success">
                {target.name} · {kindLabel}. Sistem kalıbına uyuyor.
              </Notice>
            ) : (
              applied === null && (
                <Notice>
                  {target.name} · {kindLabel} · {rows.length} bulgu. Düzeltince ekranlardaki kopyalar bağlı kalır, metinleri korunur.
                </Notice>
              )
            )}
            {SECTIONS.map((s) => {
              const list = rows.filter((r) => r.section === s.id)
              if (list.length === 0) return null
              return (
                <div class="section" key={s.id}>
                  <SectionTitle title={s.title} meta={String(list.length)} metaFirst />
                  {list.map(renderRow)}
                </div>
              )
            })}
          </Fragment>
        )}
      </div>
      <Footer open={selected.length > 0 && !scanning && target !== null}>
        <Button kind="secondary" onClick={onBack}>
          Vazgeç
        </Button>
        <Button disabled={busy} onClick={() => apply(selected)}>
          {footerLabel()}
        </Button>
      </Footer>
    </div>
  )
}
