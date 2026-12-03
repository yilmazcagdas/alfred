import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type {
  ApplyTokensHandler,
  FocusNodeHandler,
  FocusNodesHandler,
  ScanTokensHandler,
  ScopeChangedHandler,
  TokenFinding,
  TokenSection,
  IgnoreTokenValueHandler,
  UnignoreTokenValueHandler,
  TokensAppliedHandler,
  TokensApplyResult,
  TokensProgressHandler,
  TokensResultHandler,
  TokensScanResult,
  TypeFinding
} from '../types'
import { groupFindings, KIND_LABELS, presentKinds, type FindingGroup, type FindingKind } from '../lib/token-groups'
import { Button, Collapse, DetailHeader, FindingRow, Footer, MentorBubble, Notice, ScanProgress, SectionTitle, Segment } from './components'
import { Chips } from './components'

// Metin ekranıyla aynı kalıp: seçimi izler, onaylı bağlamalar tek ⌘Z,
// tek satır Düzelt yerinde yeşile döner ve kapanır.
// Devam 66: token verilmemiş her sayı ve renk (değeri bir token'a eşit olsa bile) ve yanlış seçilmiş token burada.
// Metin stili: hiç stili olmamış metin (kısmen tutan tahmin işaretsiz). Koparılmış bileşen ve stil Detach Avcısı'nda.

const ROWS_PER_PAGE = 60

const GROUPS: { id: TokenSection; title: string }[] = [
  { id: 'magic', title: 'Sihirli sayılar' },
  { id: 'role', title: 'Yanlış rol bağları' },
  { id: 'gap-padding', title: 'Gap – padding karışıklığı' }
]

const typeId = (t: TypeFinding) => `type:${t.nodeId}`

/** Filtre: bulgu türü ya da metin stili. Boş = hepsi. */
type Filter = FindingKind | 'type'

const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

export function TokensScreen({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<TokensScanResult | null>(null)
  const [progress, setProgress] = useState('Taranıyor…')
  const [scanning, setScanning] = useState(true)
  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  applyingRef.current = applying
  const [applied, setApplied] = useState<TokensApplyResult | null>(null)
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState<Record<string, number>>({})
  /** Tek satır düzeltmesi: yeşil onay → kapan → listeden çık (yeniden tarama gerekmez, diğer bulgular bağımsız). */
  const [fixing, setFixing] = useState<{ id: string; phase: 'pending' | 'done' | 'leaving' } | null>(null)
  /** Yerinde düzeltilen satır ya da grup: `rowIds` listeden çıkar. */
  const singleRef = useRef<{ id: string; rowIds: string[] } | null>(null)
  /** Metin stili satırları tahmin: işaretsiz gelir, kullanıcı işaretler. */
  const [checkedTypes, setCheckedTypes] = useState<Set<string>>(new Set())
  /** Yoksay: satır önce yerinde "Yok sayıldı" der (`ignoring`), sonra kapanır (`hiding`) ve listeden çıkar. */
  const [ignoring, setIgnoring] = useState<Set<string>>(new Set())
  const [hiding, setHiding] = useState<Set<string>>(new Set())
  const [showIgnored, setShowIgnored] = useState(false)
  const [filter, setFilter] = useState<Filter | null>(null)
  /** Gruplu: tekrar edenler tek kart. Tek tek: her bulgu kendi satırı (gruplamadan önceki liste). Ekran boyu kalır. */
  const [view, setView] = useState<'grouped' | 'single'>('grouped')
  /** Açılmış grup kartları ("Tek tek gör") */
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const timersRef = useRef<number[]>([])
  const contentRef = useRef<HTMLDivElement>(null)
  const scrollToTop = () => contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  const scan = () => {
    setScanning(true)
    emit<ScanTokensHandler>('SCAN_TOKENS')
  }

  useEffect(() => {
    const offProgress = on<TokensProgressHandler>('TOKENS_PROGRESS', setProgress)
    const offResult = on<TokensResultHandler>('TOKENS_RESULT', (r) => {
      setResult(r)
      // Tahminler ve kütüphane bileşeni içindekiler (düzeltme override olur) işaretsiz gelir.
      // Kaldır (0'a çekme) satırları da işaretsiz gelir; Tümünü Seç ile topluca kaldırılır.
      setUnchecked(
        new Set(
          r.findings
            .filter((f) => f.unsure === true || f.inLibrary === true || (isRemovable(f) && f.idle !== true))
            .map((f) => f.id)
        )
      )
      setCheckedTypes(new Set())
      setShown({})
      setOpenGroups(new Set())
      // Seçili filtre yeni taramada yoksa hepsine dön.
      setFilter((prev) =>
        prev === null || (prev === 'type' ? r.typography.length > 0 : r.findings.some((f) => f.kind === prev)) ? prev : null
      )
      setScanning(false)
    })
    const offApplied = on<TokensAppliedHandler>('TOKENS_APPLIED', (r) => {
      const row = singleRef.current
      singleRef.current = null
      setApplying(false)
      if (row !== null && r.updated + (r.removed ?? 0) > 0 && r.skipped.length === 0) {
        setFixing({ id: row.id, phase: 'done' })
        const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, ms))
        later(REDUCED ? 0 : 900, () => setFixing({ id: row.id, phase: 'leaving' }))
        later(REDUCED ? 0 : 1260, () => {
          setResult((prev) =>
            prev === null
              ? prev
              : {
                  ...prev,
                  findings: prev.findings.filter((f) => !row.rowIds.includes(f.id)),
                  typography: prev.typography.filter((t) => !row.rowIds.includes(typeId(t)))
                }
          )
          setFixing(null)
        })
        return
      }
      setFixing(null)
      setApplied(r)
      scrollToTop()
      scan()
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', (hasSelection) => {
      if (applyingRef.current) return
      window.clearTimeout(timer)
      if (!hasSelection) {
        onBackRef.current()
        return
      }
      timer = window.setTimeout(() => {
        setFixing(null)
        setApplied(null)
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

  const allFindings = result?.findings ?? []
  const allTypography = result?.typography ?? []
  // Filtre seçiliyse ekran ve alttaki toplu düğme yalnızca o türe bakar.
  const findings = filter === null ? allFindings : filter === 'type' ? [] : allFindings.filter((f) => f.kind === filter)
  const typography = filter === null || filter === 'type' ? allTypography : []
  const hasGroups = GROUPS.some((g) => groupFindings(findings.filter((f) => f.section === g.id)).some((x) => 'group' in x))
  const filterOptions = [
    ...presentKinds(allFindings).map((k) => ({ value: k, label: `${KIND_LABELS[k]} ${allFindings.filter((f) => f.kind === k).length}` })),
    ...(allTypography.length > 0 ? [{ value: 'type', label: `Metin stili ${allTypography.length}` }] : [])
  ]
  const fixableRows = findings.filter((f) => f.tokenKey !== null || isRemovable(f))
  const selected = fixableRows.filter((f) => !unchecked.has(f.id) && !ignoring.has(f.id))
  const fixableTypes = typography.filter((t) => t.styleKey !== undefined)
  const selectedTypes = fixableTypes.filter((t) => checkedTypes.has(t.nodeId))
  const selectedCount = selected.length + selectedTypes.length
  const onlyRemovals = selected.length > 0 && selectedTypes.length === 0 && selected.every(isRemovable)
  const total = allFindings.length + allTypography.length

  /** `single`: satır ya da grup yerinde düzeltilir; grup için anahtarı (string). */
  const apply = (rows: TokenFinding[] = selected, types: TypeFinding[] = selectedTypes, single: boolean | string = false, remove = false) => {
    const first = typeof single === 'string' ? single : rows.length > 0 ? rows[0].id : typeId(types[0])
    singleRef.current = single !== false ? { id: first, rowIds: [...rows.map((f) => f.id), ...types.map(typeId)] } : null
    // Önceki sonucun notu bir kez görünür; sonraki işte (tek satır dahil) kalkar.
    setApplied(null)
    if (single !== false) setFixing({ id: first, phase: 'pending' })
    setApplying(true)
    emit<ApplyTokensHandler>(
      'APPLY_TOKENS',
      rows.map((f) => ({ nodeId: f.nodeId, fields: f.fields, expected: f.expected, tokenKey: f.tokenKey ?? '', remove: remove || isRemovable(f) || undefined })),
      types.map((t) => ({ nodeId: t.nodeId, styleKey: t.styleKey as string, ranges: t.ranges }))
    )
  }
  const ignore = (f: TokenFinding) => {
    setApplied(null)
    emit<IgnoreTokenValueHandler>('IGNORE_TOKEN_VALUE', f.nodeId, f.fields, f.expected)
    const without = (prev: Set<string>) => {
      const next = new Set(prev)
      next.delete(f.id)
      return next
    }
    setIgnoring((prev) => new Set(prev).add(f.id))
    timersRef.current.push(
      window.setTimeout(() => setHiding((prev) => new Set(prev).add(f.id)), IGNORE_SHOW_MS),
      window.setTimeout(() => {
        setResult((prev) =>
          prev === null
            ? prev
            : {
                ...prev,
                findings: prev.findings.filter((x) => x.id !== f.id),
                ignored: [...(prev.ignored ?? []), f]
              }
        )
        setIgnoring(without)
        setHiding(without)
      }, IGNORE_SHOW_MS + (REDUCED ? 0 : 380))
    )
  }
  /** Geri al: kayıt ekipten silinir, satır bulgulara döner. */
  const unignore = (f: TokenFinding) => {
    emit<UnignoreTokenValueHandler>('UNIGNORE_TOKEN_VALUE', f.nodeId, f.fields)
    setResult((prev) =>
      prev === null
        ? prev
        : { ...prev, findings: [...prev.findings, f], ignored: (prev.ignored ?? []).filter((x) => x.id !== f.id) }
    )
    if (isRemovable(f)) setUnchecked((prev) => new Set(prev).add(f.id))
  }
  const toggleType = (id: string, checked: boolean) => {
    const next = new Set(checkedTypes)
    if (checked) next.add(id)
    else next.delete(id)
    setCheckedTypes(next)
  }

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(unchecked)
    if (checked) next.delete(id)
    else next.add(id)
    setUnchecked(next)
  }
  const setAll = (rows: TokenFinding[], checked: boolean) => {
    const next = new Set(unchecked)
    for (const f of rows) {
      if (checked) next.delete(f.id)
      else next.add(f.id)
    }
    setUnchecked(next)
  }

  const renderRow = (f: TokenFinding) => {
    const mine = fixing !== null && fixing.id === f.id
    const fixable = f.tokenKey !== null
    const removable = isRemovable(f)
    const isIgnoring = ignoring.has(f.id)
    return (
      <Collapse key={f.id} open={!(mine && fixing.phase === 'leaving') && !hiding.has(f.id)} space="var(--space-md)">
        <FindingRow
          title={f.title}
          oldValue={f.before}
          newValue={removable ? '0' : f.after}
          location={f.location}
          note={f.note}
          checked={!unchecked.has(f.id)}
          onCheck={fixable || removable ? (v) => toggle(f.id, v) : undefined}
          onLocate={() => emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)}
          onFix={fixable ? () => apply([f], [], true) : undefined}
          onRemove={removable ? () => apply([f], [], true, true) : undefined}
          onIgnore={result?.canIgnore === true && f.idle !== true && (!fixable || f.near === true) ? () => ignore(f) : undefined}
          ignored={isIgnoring}
          fixDisabled={scanning || applying || fixing !== null || isIgnoring}
          fixed={mine && fixing.phase !== 'pending'}
        />
      </Collapse>
    )
  }

  const renderGroup = (g: FindingGroup<TokenFinding>) => {
    const id = `group:${g.key}`
    const mine = fixing !== null && fixing.id === id
    const first = g.rows[0]
    const fixable = first.tokenKey !== null
    const removable = isRemovable(first)
    const open = openGroups.has(g.key)
    const toggleOpen = () => {
      const next = new Set(openGroups)
      if (open) next.delete(g.key)
      else next.add(g.key)
      setOpenGroups(next)
    }
    return (
      <Collapse key={id} open={!(mine && fixing.phase === 'leaving')} space="var(--space-md)">
        <FindingRow
          title={g.title}
          count={g.rows.length}
          oldValue={g.before}
          newValue={removable ? '0' : g.after}
          location=""
          note={g.note}
          checked={g.rows.every((f) => !unchecked.has(f.id))}
          onCheck={fixable || removable ? (v) => setAll(g.rows, v) : undefined}
          onLocate={() => emit<FocusNodesHandler>('FOCUS_NODES', g.rows.map((f) => f.nodeId))}
          onFix={fixable ? () => apply(g.rows, [], id) : undefined}
          fixLabel="Hepsini düzelt"
          onRemove={removable ? () => apply(g.rows, [], id, true) : undefined}
          removeLabel="Hepsini kaldır"
          fixDisabled={scanning || applying || fixing !== null}
          fixed={mine && fixing.phase !== 'pending'}
          extra={
            !(mine && fixing.phase !== 'pending') && (
              <Fragment>
                <button class="select-link group-toggle t-caption" onClick={toggleOpen}>
                  {open ? 'Gizle' : 'Tek tek gör'}
                </button>
                <Collapse open={open} space="var(--space-sm)">
                  <div class="group-rows">{open && g.rows.map(renderRow)}</div>
                </Collapse>
              </Fragment>
            )
          }
        />
      </Collapse>
    )
  }

  const where = result?.scope === 'selection' ? 'Seçtiğin alanda' : 'Bu sayfada'
  const ignoredRows = result?.ignored ?? []

  return (
    <div class="screen">
      <DetailHeader title="Sihirli Sayı Bulucu" onBack={onBack} onRefresh={() => { setApplied(null); scan() }} refreshDisabled={scanning || applying} />
      <div class="content" ref={contentRef}>
        {result !== null && !scanning && total === 0 && !result.libraryError && !result.typographyUnavailable && (
          <MentorBubble line="tokens" />
        )}
        {applied !== null && applied.updated > 0 && (
          <Notice tone="success">{applied.updated} değer token'a bağlandı. Geri almak için ⌘Z.</Notice>
        )}
        {applied !== null && (applied.removed ?? 0) > 0 && (
          <Notice tone="success">{applied.removed} değer kaldırıldı (0). Geri almak için ⌘Z.</Notice>
        )}
        {applied !== null && applied.skipped.length > 0 && (
          <Notice tone="error">
            {applied.skipped.length} değer bağlanamadı: {applied.skipped[0].reason}
          </Notice>
        )}
        {result?.libraryError && (
          <Notice tone="error">Token'lar okunamadı ({result.libraryError}). Bulgular listelenir ama öneri yok.</Notice>
        )}

        {result === null || (scanning && total === 0) ? (
          <ScanProgress text={progress} />
        ) : total === 0 ? (
          applied === null && (
            <Notice tone="success">
              {where} yanlış ya da seçilmemiş değer yok. {result.scannedNodeCount} katman tarandı.
              {result.libraryFile && ' Kütüphane dosyasında yalnızca bileşenler taranır.'}
            </Notice>
          )
        ) : (
          applied === null && (
            <Notice>
              {where} {result.scannedNodeCount} katmanda {total} bulgu var. Koparılmış bileşen ve metin stilleri Detach
              Avcısı'nda.
              {result.libraryFile && ' Kütüphane dosyasında yalnızca bileşenler taranır.'}
            </Notice>
          )
        )}

        {hasGroups && !scanning && (
          <Segment<'grouped' | 'single'>
            options={[
              { value: 'grouped', label: 'Gruplu' },
              { value: 'single', label: 'Tek tek' }
            ]}
            value={view}
            onChange={setView}
          />
        )}
        {filterOptions.length > 1 && !scanning && (
          <Chips options={filterOptions} value={filter} onChange={(v) => setFilter(v as Filter | null)} />
        )}

        {GROUPS.map((group) => {
          const rows = findings.filter((f) => f.section === group.id)
          if (rows.length === 0) return null
          // Tekrar edenler grup kartı: aynı tür, aynı değer, aynı öneri tek kararla düzelir.
          const items = view === 'grouped' ? groupFindings(rows) : rows
          const limit = shown[group.id] ?? ROWS_PER_PAGE
          const groupFixable = rows.filter((f) => f.tokenKey !== null || isRemovable(f))
          const allChecked = groupFixable.every((f) => !unchecked.has(f.id))
          return (
            <div class="section" key={group.id}>
              <SectionTitle
                title={group.title}
                meta={String(rows.length)}
                metaFirst
                action={
                  groupFixable.length < 2
                    ? undefined
                    : {
                        label: allChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                        onClick: () => setAll(groupFixable, !allChecked),
                        disabled: applying
                      }
                }
              />
              {items.slice(0, limit).map((item) => ('group' in item ? renderGroup(item) : renderRow(item)))}
              {items.length > limit && (
                <Button kind="secondary" onClick={() => setShown({ ...shown, [group.id]: limit + ROWS_PER_PAGE })}>
                  {Math.min(ROWS_PER_PAGE, items.length - limit)} bulgu daha göster ({items.length - limit} kaldı)
                </Button>
              )}
            </div>
          )
        })}

        {ignoredRows.length > 0 && !scanning && (
          <div class="section">
            <SectionTitle
              title="Yok sayılan değerler"
              meta={String(ignoredRows.length)}
              metaFirst
              action={{ label: showIgnored ? 'Gizle' : 'Göster', onClick: () => setShowIgnored(!showIgnored) }}
            />
            <Collapse open={showIgnored} space="var(--space-md)">
              <div class="section">
                {ignoredRows.map((f) => (
                  <FindingRow
                    key={f.id}
                    title={f.title}
                    oldValue={f.before}
                    newValue={null}
                    location={f.location}
                    checked={false}
                    onLocate={() => emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)}
                    onUnignore={() => unignore(f)}
                    fixDisabled={applying}
                  />
                ))}
              </div>
            </Collapse>
          </div>
        )}

        {result?.typographyUnavailable && <Notice tone="error">{result.typographyUnavailable}</Notice>}
        {typography.length > 0 && (
          <div class="section">
            <SectionTitle
              title="Metin stili seçilmemiş"
              meta={String(typography.length)}
              metaFirst
              action={
                fixableTypes.length < 2
                  ? undefined
                  : {
                      label: selectedTypes.length === fixableTypes.length ? 'Seçimi Kaldır' : 'Tümünü Seç',
                      onClick: () =>
                        setCheckedTypes(
                          selectedTypes.length === fixableTypes.length ? new Set() : new Set(fixableTypes.map((t) => t.nodeId))
                        ),
                      disabled: applying
                    }
              }
            />
            {typography.slice(0, shown.typography ?? ROWS_PER_PAGE).map((t) => {
              const mine = fixing !== null && fixing.id === typeId(t)
              const fixable = t.styleKey !== undefined
              return (
                <Collapse key={t.nodeId} open={!(mine && fixing.phase === 'leaving')} space="var(--space-md)">
                  <FindingRow
                    title={t.title}
                    oldValue={t.spec}
                    newValue={t.styleName ?? null}
                    location={t.location}
                    note={
                      fixable
                        ? 'Tahmin: font ve punto tutuyor, satır yüksekliği ya da harf aralığı farklı'
                        : 'Bu değerlerde sistem metin stili yok'
                    }
                    checked={checkedTypes.has(t.nodeId)}
                    onCheck={fixable ? (v) => toggleType(t.nodeId, v) : undefined}
                    onLocate={() => emit<FocusNodeHandler>('FOCUS_NODE', t.nodeId)}
                    onFix={fixable ? () => apply([], [t], true) : undefined}
                    fixDisabled={scanning || applying || fixing !== null}
                    fixed={mine && fixing.phase !== 'pending'}
                  />
                </Collapse>
              )
            })}
            {typography.length > (shown.typography ?? ROWS_PER_PAGE) && (
              <Button
                kind="secondary"
                onClick={() => setShown({ ...shown, typography: (shown.typography ?? ROWS_PER_PAGE) + ROWS_PER_PAGE })}
              >
                {Math.min(ROWS_PER_PAGE, typography.length - (shown.typography ?? ROWS_PER_PAGE))} metin daha göster
              </Button>
            )}
          </div>
        )}
      </div>
      <Footer open={!(fixableRows.length + fixableTypes.length === 0 && result !== null && !scanning)}>
        <Button kind="secondary" onClick={onBack}>
          Vazgeç
        </Button>
        <Button disabled={selectedCount === 0 || scanning || applying} onClick={() => apply()}>
          {applying
            ? onlyRemovals
              ? 'Kaldırılıyor…'
              : 'Bağlanıyor…'
            : onlyRemovals
              ? `${selectedCount} değeri kaldır`
              : `${selectedCount} düzeltmeyi uygula`}
        </Button>
      </Footer>
    </div>
  )
}

/** Token karşılığı yok, değeri 0'a çekilebilir (gap, padding, köşe). */
const isRemovable = (f: TokenFinding) => f.tokenKey === null && f.removable === true

const IGNORE_SHOW_MS = 1800

