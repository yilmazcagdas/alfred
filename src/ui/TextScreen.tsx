import { supabaseOn } from '../data/supabase'
import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { MEANING_TITLES, type MeaningFinding, type MeaningScreen } from '../lib/meaning'
import { groupTextFindings, type TextFindingGroup } from '../lib/text-groups'
import { ISSUE_INFO, ignoreKey } from '../lib/text-rules'
import { runMeaning } from './meaning-client'
import type {
  ApplyTextHandler,
  CollectMeaningHandler,
  MeaningScreensHandler,
  DateEdit,
  FocusNodeHandler,
  FocusNodesHandler,
  IgnoreWordHandler,
  ScanTextHandler,
  ScopeChangedHandler,
  TextAppliedHandler,
  TextApplyResult,
  TextFinding,
  TextProgressHandler,
  TextResultHandler,
  TextScanResult,
  UnignoreWordHandler
} from '../types'
import { Button, Collapse, DetailHeader, FindingRow, Footer, MentorBubble, Notice, ScanProgress, SectionTitle, Segment, SelectLink } from './components'
import { Icon } from './icons'

// Tarihler ekranıyla aynı kalıp: seçimi izler, onaylı düzeltmeler tek ⌘Z.

/** Bölüm başına bir seferde çizilen satır. */
const ROWS_PER_PAGE = 60

const GROUPS = [
  { id: 'spelling', title: 'Yazım hataları' },
  { id: 'rules', title: 'Kurala uymayan metinler' }
] as const

export function TextScreen({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<TextScanResult | null>(null)
  const [scanning, setScanning] = useState(true)
  const [progress, setProgress] = useState('Taranıyor…')
  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  applyingRef.current = applying
  /**
   * Tek satır düzeltmesi (Düzelt): liste yerinde kalır; satır yerinde yeşile döner ("Düzeltildi"), sonra kapanıp
   * listeden çıkar. Üstteki not ve Düzeltilenler yalnızca toplu uygulamada. Kaldırılan işaretler korunur.
   */
  const singleRef = useRef(false)
  /** Yerinde düzeltilen satır ya da grup kartı: `id` yeşile dönen kart, `rows` listeden çıkan bulgular. */
  const singleRowRef = useRef<{ id: string; rows: TextFinding[] } | null>(null)
  const [fixing, setFixing] = useState<{ id: string; phase: 'pending' | 'done' | 'leaving' } | null>(null)
  const timersRef = useRef<number[]>([])
  const uncheckedRef = useRef<Set<string>>(new Set())
  const seenRef = useRef<Set<string>>(new Set())
  const [applied, setApplied] = useState<TextApplyResult | null>(null)
  const [sent, setSent] = useState<TextFinding[]>([])
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  // Seç'e en son basılan satır; tasarımcı kanvasta kendisi başka bir şey seçince kalkar.
  const [shown, setShown] = useState<Record<string, number>>({})
  /** Yoksay'a basılan kelimeler: önce satır yerinde "Yok sayıldı" der (`ignoring`), sonra kapanır (`hiding`). */
  const [ignoring, setIgnoring] = useState<Set<string>>(new Set())
  const [hiding, setHiding] = useState<Set<string>>(new Set())
  const [showIgnored, setShowIgnored] = useState(false)
  /** Gruplu: aynı hata aynı düzeltmeyle tek kart. Tek tek: her bulgu kendi satırı. Ekran boyu kalır. */
  const [view, setView] = useState<'grouped' | 'single'>('grouped')
  /** Açılmış grup kartları ("Tek tek gör") */
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())

  /** İkinci göz (Beta): yalnızca düğmeyle; kapsam değişince ya da yenileyince sıfırlanır. */
  const [meaning, setMeaning] = useState<MeaningState>(MEANING_IDLE)
  const meaningAbortRef = useRef<AbortController | null>(null)
  /** Yerinde düzeltilen anlam bulgusu (kural satırlarıyla aynı yeşil → kapan akışı). */
  const meaningFixRef = useRef<{ id: string; rows: string[] } | null>(null)
  const [meaningFixing, setMeaningFixing] = useState<{ id: string; phase: 'pending' | 'done' | 'leaving' } | null>(null)
  const resetMeaning = () => {
    meaningAbortRef.current?.abort()
    meaningAbortRef.current = null
    meaningFixRef.current = null
    setMeaningFixing(null)
    setMeaning(MEANING_IDLE)
  }

  const contentRef = useRef<HTMLDivElement>(null)
  const scrollToTop = () => contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  const scan = () => {
    setScanning(true)
    emit<ScanTextHandler>('SCAN_TEXT')
  }

  useEffect(() => {
    const offProgress = on<TextProgressHandler>('TEXT_PROGRESS', setProgress)
    const offResult = on<TextResultHandler>('TEXT_RESULT', (r) => {
      // Tahminler (özel ad olabilecek kelimede harf önerisi) işaretsiz gelir. Tek düzeltmeden sonraki taramada
      // kullanıcının kaldırdığı işaretler korunur (konumlar kaydığı için kimlik katman + tür + kelimeyle eşlenir).
      const keep = singleRef.current
      singleRef.current = false
      const prevOff = new Set(Array.from(uncheckedRef.current))
      const seen = seenRef.current
      const next = new Set<string>()
      for (const f of r.findings) {
        const k = keyOf(f)
        if (keep ? prevOff.has(k) || (!seen.has(k) && f.unsure === true) : f.unsure === true) next.add(f.id)
      }
      seenRef.current = new Set(r.findings.map(keyOf))
      uncheckedRef.current = new Set(r.findings.filter((f) => next.has(f.id)).map(keyOf))
      setResult(r)
      setHiding(new Set())
      setUnchecked(next)
      if (!keep) {
        setShown({})
        setOpenGroups(new Set())
      }
      setScanning(false)
    })
    const offScreens = on<MeaningScreensHandler>('MEANING_SCREENS', (screens) => {
      const controller = meaningAbortRef.current
      if (controller === null || controller.signal.aborted) return
      if (screens.length === 0) {
        setMeaning({ phase: 'done', total: 0, done: 0, findings: [], failed: [] })
        return
      }
      setMeaning({ phase: 'asking', total: screens.length, done: 0, findings: [], failed: [] })
      void askAll(screens, controller)
    })
    const offApplied = on<TextAppliedHandler>('TEXT_APPLIED', (r) => {
      const meaningFix = meaningFixRef.current
      if (meaningFix !== null) {
        meaningFixRef.current = null
        setApplying(false)
        const meaningId = meaningFix.id
        if (r.updated > 0 && r.skipped.length === 0) {
          const gone = new Set(meaningFix.rows)
          setMeaningFixing({ id: meaningId, phase: 'done' })
          const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, ms))
          later(REDUCED ? 0 : 900, () => setMeaningFixing({ id: meaningId, phase: 'leaving' }))
          later(REDUCED ? 0 : 1260, () => {
            setMeaning((prev) => ({ ...prev, findings: prev.findings.filter((f) => !gone.has(f.id)) }))
            setMeaningFixing(null)
            scan()
          })
        } else {
          setMeaningFixing(null)
          setMeaning((prev) => ({ ...prev, fixError: r.skipped[0]?.reason ?? 'Düzeltme yapılamadı.' }))
        }
        return
      }
      const row = singleRowRef.current
      singleRowRef.current = null
      setApplying(false)
      if (singleRef.current && row !== null && r.updated > 0 && r.skipped.length === 0) {
        // Yerinde onay: yeşil → kapan → listeden çıkar, sonra yeniden tara (aynı katmandaki konumlar kaydı).
        setFixing({ id: row.id, phase: 'done' })
        const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, ms))
        later(REDUCED ? 0 : 900, () => setFixing({ id: row.id, phase: 'leaving' }))
        later(REDUCED ? 0 : 1260, () => {
          const gone = new Set(row.rows.map((f) => f.id))
          setResult((prev) => (prev === null ? prev : { ...prev, findings: prev.findings.filter((f) => !gone.has(f.id)) }))
          setFixing(null)
          scan()
        })
        return
      }
      setFixing(null)
      if (singleRef.current && row !== null) setSent(row.rows)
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
        resetMeaning()
        setFixing(null)
        setApplied(null)
        setSent([])
        scrollToTop()
        scan()
      }, 150)
    })
    scan()
    return () => {
      offProgress()
      offResult()
      offScreens()
      offApplied()
      offScope()
      meaningAbortRef.current?.abort()
      window.clearTimeout(timer)
      timersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  /** Ekranları Claude'a sorar; her ekran bitince liste büyür. */
  const askAll = async (screens: MeaningScreen[], controller: AbortController) => {
    const run = await runMeaning(screens, controller.signal, (done, found) => {
      if (!controller.signal.aborted) setMeaning((prev) => ({ ...prev, done, findings: found }))
    })
    if (controller.signal.aborted) return
    meaningAbortRef.current = null
    setMeaning((prev) => ({ ...prev, phase: 'done', findings: run.findings, failed: run.failed }))
  }

  const startMeaning = () => {
    resetMeaning()
    const controller = new AbortController()
    meaningAbortRef.current = controller
    setMeaning({ ...MEANING_IDLE, phase: 'collecting' })
    emit<CollectMeaningHandler>('COLLECT_MEANING')
  }

  const stopMeaning = () => {
    meaningAbortRef.current?.abort()
    meaningAbortRef.current = null
    setMeaning((prev) => ({ ...prev, phase: prev.findings.length > 0 ? 'done' : 'idle', stopped: true }))
  }

  /** Metni önerinin tamamıyla değiştirir (kural düzeltmeleriyle aynı yol, tek ⌘Z). */
  /** Tek satır ya da grup kartı (`id` = grup anahtarı): her katmanın metni önerinin tamamıyla değişir, tek ⌘Z. */
  const fixMeaning = (rows: MeaningFinding[], id = rows[0].id) => {
    const fixable = rows.filter((f) => f.suggestion !== null)
    if (fixable.length === 0) return
    meaningFixRef.current = { id, rows: fixable.map((f) => f.id) }
    setMeaningFixing({ id, phase: 'pending' })
    setMeaning((prev) => ({ ...prev, fixError: undefined }))
    setApplying(true)
    const byNode = new Map(fixable.map((f) => [f.nodeId, f]))
    emit<ApplyTextHandler>(
      'APPLY_TEXT',
      Array.from(byNode.values()).map((f) => ({
        nodeId: f.nodeId,
        expected: f.characters,
        replacements: [{ start: 0, end: f.characters.length, text: f.suggestion as string }]
      }))
    )
  }

  const refresh = () => {
    resetMeaning()
    scan()
  }

  const findings = result?.findings ?? []
  const selected = findings.filter((f) => f.replacement !== null && !unchecked.has(f.id))

  /** `single`: tek satır (true) ya da grup kartı (anahtarı) yerinde düzeltilir. */
  const apply = (rows: TextFinding[] = selected, single: boolean | string = false) => {
    const byNode = new Map<string, DateEdit>()
    for (const f of rows) {
      let edit = byNode.get(f.nodeId)
      if (edit === undefined) {
        edit = { nodeId: f.nodeId, expected: f.characters, replacements: [] }
        byNode.set(f.nodeId, edit)
      }
      edit.replacements.push({ start: f.start, end: f.end, text: f.replacement as string })
    }
    singleRef.current = single !== false
    if (single !== false) {
      const id = typeof single === 'string' ? single : rows[0].id
      singleRowRef.current = { id, rows }
      setFixing({ id, phase: 'pending' })
    } else {
      setSent(rows)
      setApplied(null)
    }
    setApplying(true)
    emit<ApplyTextHandler>('APPLY_TEXT', Array.from(byNode.values()))
  }

  /**
   * Kelimeyi yok sayar: aynı kelimenin bütün satırları yerinde kapanır, listeden çıkar. Yeniden taramaya gerek yok;
   * main kelimeyi tasarımcının ve dosyanın sözlüğüne yazar, sonraki taramalar bakmaz.
   */
  const ignore = (key: string) => {
    emit<IgnoreWordHandler>('IGNORE_WORD', key)
    const without = (prev: Set<string>) => {
      const next = new Set(prev)
      next.delete(key)
      return next
    }
    setIgnoring((prev) => new Set(prev).add(key))
    timersRef.current.push(
      window.setTimeout(() => setHiding((prev) => new Set(prev).add(key)), IGNORE_SHOW_MS),
      window.setTimeout(() => {
        setResult((prev) =>
          prev === null
            ? prev
            : {
                ...prev,
                findings: prev.findings.filter((f) => ignoreKey(f) !== key),
                ignored: Array.from(new Set([...prev.ignored, key])).sort((a, b) => a.localeCompare(b, 'tr'))
              }
        )
        setIgnoring(without)
        setHiding(without)
      }, IGNORE_SHOW_MS + (REDUCED ? 0 : 380))
    )
  }

  const unignore = (key: string) => {
    setResult((prev) => (prev === null ? prev : { ...prev, ignored: prev.ignored.filter((w) => w !== key) }))
    setScanning(true)
    emit<UnignoreWordHandler>('UNIGNORE_WORD', key)
  }

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(unchecked)
    if (checked) next.delete(id)
    else next.add(id)
    setUnchecked(next)
    uncheckedRef.current = new Set(findings.filter((f) => next.has(f.id)).map(keyOf))
  }

  /** Bölümdeki tüm düzeltilebilir satırları işaretler ya da işaretleri kaldırır (gösterilmeyenler dahil). */
  const setAll = (rows: TextFinding[], checked: boolean) => {
    const next = new Set(unchecked)
    for (const f of rows) {
      if (f.replacement === null) continue
      if (checked) next.delete(f.id)
      else next.add(f.id)
    }
    setUnchecked(next)
    uncheckedRef.current = new Set(findings.filter((f) => next.has(f.id)).map(keyOf))
  }

  const skippedReason = new Map((applied?.skipped ?? []).map((x) => [x.nodeId, x.reason]))
  const doneRows = applied === null ? [] : sent.filter((r) => !skippedReason.has(r.nodeId))
  const skippedRows = applied === null ? [] : sent.filter((r) => skippedReason.has(r.nodeId))

  const where = result?.scope === 'selection' ? 'Seçtiğin alanda' : 'Bu sayfada'
  const count = findings.length
  const fixable = findings.filter((f) => f.replacement !== null).length
  const hasGroups = GROUPS.some((g) =>
    groupTextFindings(findings.filter((f) => ISSUE_INFO[f.kind].group === g.id)).some((x) => 'group' in x)
  )

  const renderRow = (f: TextFinding) => {
    const mine = fixing !== null && fixing.id === f.id
    const key = ignoreKey(f)
    const hidden = key !== null && hiding.has(key)
    return (
      <Collapse key={f.id} open={!(mine && fixing.phase === 'leaving') && !hidden} space="var(--space-md)">
        <FindingRow
          title={ISSUE_INFO[f.kind].title}
          oldValue={f.before}
          newValue={f.after}
          location={f.location}
          checked={!unchecked.has(f.id)}
          onCheck={f.replacement === null ? undefined : (v) => toggle(f.id, v)}
          onLocate={() => {
            emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)
          }}
          onFix={f.replacement === null ? undefined : () => apply([f], true)}
          onIgnore={key === null ? undefined : () => ignore(key)}
          fixDisabled={scanning || applying || fixing !== null || (key !== null && ignoring.has(key))}
          fixed={mine && fixing.phase !== 'pending'}
          ignored={key !== null && ignoring.has(key)}
        />
      </Collapse>
    )
  }

  /** Grup kartı: Hepsini düzelt, Seç hepsini seçer, Yoksay kelimeyi bir kez yok sayar, Tek tek gör satırları açar. */
  const renderGroup = (g: TextFindingGroup<TextFinding>) => {
    const id = `group:${g.key}`
    const mine = fixing !== null && fixing.id === id
    const first = g.rows[0]
    const canFix = first.replacement !== null
    const key = ignoreKey(first)
    const hidden = key !== null && hiding.has(key)
    const done = mine && fixing.phase !== 'pending'
    const isIgnoring = key !== null && ignoring.has(key)
    const open = openGroups.has(g.key)
    const toggleOpen = () => {
      const next = new Set(openGroups)
      if (open) next.delete(g.key)
      else next.add(g.key)
      setOpenGroups(next)
    }
    return (
      <Collapse key={id} open={!(mine && fixing.phase === 'leaving') && !hidden} space="var(--space-md)">
        <FindingRow
          title={ISSUE_INFO[first.kind].title}
          count={g.rows.length}
          oldValue={g.before}
          newValue={g.after}
          location=""
          checked={g.rows.every((f) => !unchecked.has(f.id))}
          onCheck={canFix ? (v) => setAll(g.rows, v) : undefined}
          onLocate={() => {
            emit<FocusNodesHandler>('FOCUS_NODES', Array.from(new Set(g.rows.map((f) => f.nodeId))))
          }}
          onFix={canFix ? () => apply(g.rows, id) : undefined}
          fixLabel="Hepsini düzelt"
          onIgnore={key === null ? undefined : () => ignore(key)}
          fixDisabled={scanning || applying || fixing !== null || isIgnoring}
          fixed={done}
          ignored={isIgnoring}
          extra={
            !done &&
            !isIgnoring && (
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

  const meaningBusy = meaning.phase === 'collecting' || meaning.phase === 'asking'

  const renderMeaningRow = (f: MeaningFinding) => {
    const mine = meaningFixing !== null && meaningFixing.id === f.id
    return (
      <Collapse key={f.id} open={!(mine && meaningFixing.phase === 'leaving')} space="var(--space-md)">
        <FindingRow
          ai
          title={MEANING_TITLES[f.kind]}
          oldValue={f.characters}
          newValue={f.suggestion}
          location={f.screenName}
          note={f.problem}
          checked={false}
          onLocate={() => {
            emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)
          }}
          onFix={f.suggestion === null ? undefined : () => fixMeaning([f])}
          fixDisabled={scanning || applying || meaningFixing !== null || fixing !== null}
          fixed={mine && meaningFixing.phase !== 'pending'}
        />
      </Collapse>
    )
  }

  /** İkinci göz grup kartı: aynı tür + aynı metin + aynı öneri (A/R/D kopyaları, aynı tarih birçok ekranda). */
  const renderMeaningGroup = (g: TextFindingGroup<GroupedMeaning>) => {
    const id = `meaning:${g.key}`
    const mine = meaningFixing !== null && meaningFixing.id === id
    const done = mine && meaningFixing.phase !== 'pending'
    const open = openGroups.has(id)
    const toggleOpen = () => {
      const next = new Set(openGroups)
      if (open) next.delete(id)
      else next.add(id)
      setOpenGroups(next)
    }
    const first = g.rows[0]
    return (
      <Collapse key={id} open={!(mine && meaningFixing.phase === 'leaving')} space="var(--space-md)">
        <FindingRow
          ai
          title={MEANING_TITLES[first.kind]}
          count={g.rows.length}
          oldValue={first.characters}
          newValue={first.suggestion}
          location=""
          note={first.problem}
          checked={false}
          onLocate={() => {
            emit<FocusNodesHandler>('FOCUS_NODES', Array.from(new Set(g.rows.map((f) => f.nodeId))))
          }}
          onFix={first.suggestion === null ? undefined : () => fixMeaning(g.rows, id)}
          fixLabel="Hepsini düzelt"
          fixDisabled={scanning || applying || meaningFixing !== null || fixing !== null}
          fixed={done}
          extra={
            !done && (
              <Fragment>
                <button class="select-link group-toggle t-caption" onClick={toggleOpen}>
                  {open ? 'Gizle' : 'Tek tek gör'}
                </button>
                <Collapse open={open} space="var(--space-sm)">
                  <div class="group-rows">{open && g.rows.map(renderMeaningRow)}</div>
                </Collapse>
              </Fragment>
            )
          }
        />
      </Collapse>
    )
  }

  /** İkinci göz (Beta): sonuç notunun altında tek satırlık şerit; yalnızca düğmeyle çalışır. */
  // 1.7.7 (kullanıcı, C yönü): hap biçimi şerit; çalışırken kenarında lime ışık döner, yazının üstünden ışık geçer.
  // Sonuç tek satırda (N öneri · M ekran); hata ayrıntısı şeridin altında kırmızı küçük yazı. Öneriler hemen altında.
  const renderMeaning = () => {
    const done = meaning.phase === 'done'
    const readable = done && meaning.total > 0 && meaning.failed.length < meaning.total
    let status: { tone?: 'success' | 'error'; text: string }
    if (meaning.phase === 'collecting') status = { text: 'ekranlar toplanıyor' }
    else if (meaning.phase === 'asking') status = { text: `bakıyor · ${meaning.done}/${meaning.total} ekran` }
    else if (done && meaning.total === 0) status = { text: 'okunacak ekran metni yok' }
    else if (done && !readable) status = { tone: 'error', text: 'ekranlar okunamadı' }
    else if (done && meaning.findings.length === 0) status = { tone: 'success', text: `sorun bulmadı · ${meaning.total} ekran` }
    else if (done) status = { text: `${meaning.findings.length} öneri · ${meaning.total} ekran${meaning.stopped === true ? ' · durduruldu' : ''}` }
    else status = { text: meaning.stopped === true ? 'durduruldu' : 'yapay zekâ kontrolü' }
    const errors: string[] = []
    if (done && meaning.failed.length > 0) {
      const head = readable ? `${meaning.failed.length} ekran okunamadı.` : ''
      errors.push(`${head} ${Array.from(new Set(meaning.failed.map((x) => x.reason))).join(' ')}`.trim())
    }
    if (meaning.fixError !== undefined) errors.push(meaning.fixError)
    return (
      <div class="section">
        <div class={`ai-strip${meaningBusy ? ' ai-strip--busy' : ''}`} role="status" aria-live="polite">
          <span class={`ai-strip__eye${meaningBusy ? ' ai-strip__eye--busy' : ''}`}>
            <Icon name="eye" size={16} />
          </span>
          <span class="ai-strip__text">
            <span class="t-body-strong">İkinci göz</span>
            {!meaningBusy && !done && <span class="pill pill--muted ai-strip__beta">Beta</span>}
            <span
              class={`t-caption ${meaningBusy ? 'ai-strip__shimmer' : status.tone === undefined ? 'subtle' : `fg-${status.tone}`}`}
            >
              {status.text}
            </span>
          </span>
          {meaningBusy ? (
            <button class="ai-strip__action ai-strip__action--quiet" onClick={stopMeaning}>
              Durdur
            </button>
          ) : done ? (
            <button class="select-link t-caption ai-strip__again" disabled={scanning || applying} onClick={startMeaning}>
              Yeniden bak
            </button>
          ) : (
            <button class="ai-strip__action" disabled={scanning || applying} onClick={startMeaning}>
              Başlat
            </button>
          )}
        </div>
        {errors.map((e, i) => (
          <span class="t-caption fg-error ai-strip__error" key={i}>
            {e}
          </span>
        ))}
        {groupMeaningFindings(meaning.findings).map((item) =>
          'group' in item ? renderMeaningGroup(item) : renderMeaningRow(item)
        )}
      </div>
    )
  }

  return (
    <div class="screen">
      <DetailHeader title="obfedes" onBack={onBack} onRefresh={refresh} refreshDisabled={scanning || applying} />
      <div class="content" ref={contentRef}>
        {result !== null && !scanning && count === 0 && <MentorBubble line="text" />}
        {applied !== null && applied.updated > 0 && (
          <Notice tone="success">{applied.updated} düzeltme yapıldı. Geri almak için ⌘Z.</Notice>
        )}
        {applied !== null && skippedRows.length > 0 && (
          <Notice tone="error">{skippedRows.length} düzeltme yapılamadı. Nedeni aşağıda yazıyor.</Notice>
        )}

        {result === null || (scanning && count === 0) ? (
          <ScanProgress text={progress} />
        ) : count === 0 ? (
          applied === null && (
            <Notice tone="success">
              {where} sorunlu metin yok. {result.scannedTextCount} metin katmanı tarandı.
            </Notice>
          )
        ) : (
          applied === null && (
            <Notice>
              {where} {result.scannedTextCount} metin katmanında {count} sorun var.
            </Notice>
          )
        )}

        {/* İkinci göz sonuç notunun altında : önce kurallar hükmünü söyler, sonra ikinci göz. */}
        {supabaseOn() && result !== null && !(scanning && count === 0) && renderMeaning()}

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

        {GROUPS.map((group) => {
          const rows = findings.filter((f) => ISSUE_INFO[f.kind].group === group.id)
          if (rows.length === 0) return null
          // Tekrar edenler grup kartı: aynı hata, aynı düzeltme tek kararla.
          const items = view === 'grouped' ? groupTextFindings(rows) : rows
          const limit = shown[group.id] ?? ROWS_PER_PAGE
          const fixableRows = rows.filter((f) => f.replacement !== null)
          const allChecked = fixableRows.every((f) => !unchecked.has(f.id))
          return (
            <div class="section" key={group.id}>
              <SectionTitle
                title={group.title}
                meta={String(rows.length)}
                metaFirst
                action={
                  fixableRows.length < 2
                    ? undefined
                    : {
                        label: allChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                        onClick: () => setAll(fixableRows, !allChecked),
                        disabled: applying
                      }
                }
              />
              {items.slice(0, limit).map((item) => ('group' in item ? renderGroup(item) : renderRow(item)))}
              {items.length > limit && (
                <Button kind="secondary" onClick={() => setShown({ ...shown, [group.id]: limit + ROWS_PER_PAGE })}>
                  {Math.min(ROWS_PER_PAGE, items.length - limit)} sorun daha göster ({items.length - limit} kaldı)
                </Button>
              )}
            </div>
          )
        })}

        {result !== null && result.ignored.length > 0 && (
          <div class="section">
            <SectionTitle
              title="Yok sayılan kelimeler"
              meta={String(result.ignored.length)}
              metaFirst
              action={{ label: showIgnored ? 'Gizle' : 'Göster', onClick: () => setShowIgnored(!showIgnored) }}
            />
            <Collapse open={showIgnored} space="var(--space-md)">
              <div class="ignored-words">
                {result.ignored.map((w) => (
                  <span
                    class={`ignored-word t-caption${result.lockedIgnored.includes(w) ? ' ignored-word--locked' : ''}`}
                    key={w}
                    title={result.lockedIgnored.includes(w) ? 'Ekip sözlüğünde' : undefined}
                  >
                    {w}
                    {!result.lockedIgnored.includes(w) && (
                    <button
                      class="ignored-word__remove"
                      title="Yeniden denetle"
                      aria-label={`${w} kelimesini yeniden denetle`}
                      onClick={() => unignore(w)}
                      disabled={scanning || applying}
                    >
                      <Icon name="close" size={12} />
                    </button>
                    )}
                  </span>
                ))}
              </div>
            </Collapse>
          </div>
        )}

        {skippedRows.length > 0 && (
          <div class="section">
            <SectionTitle title="Düzeltilemeyenler" meta={String(skippedRows.length)} />
            {skippedRows.map((r) => (
              <ChangeItem key={r.id} row={r} reason={skippedReason.get(r.nodeId)} />
            ))}
          </div>
        )}

        {doneRows.length > 0 && (
          <div class="section">
            <SectionTitle title="Düzeltilenler" meta={String(doneRows.length)} />
            {doneRows.map((r) => (
              <ChangeItem key={r.id} row={r} />
            ))}
          </div>
        )}
      </div>
      <Footer open={!(fixable === 0 && result !== null)}>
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

/** Rehberden mesaj: taranan alanda hiç sorun yoksa, düzeltme yapılmış olsun olmasın. */

/** Yoksay onayı ekranda kalma süresi: Düzelt'ten (0,9 sn) uzun, çünkü okunacak bir cümle var. */
const IGNORE_SHOW_MS = 2200
const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

interface MeaningState {
  phase: 'idle' | 'collecting' | 'asking' | 'done'
  total: number
  done: number
  findings: MeaningFinding[]
  failed: { screen: string; reason: string }[]
  /** Tasarımcı Durdur'a bastı. */
  stopped?: boolean
  /** Düzelt yazılamadı (metin değişmiş, font yok). */
  fixError?: string
}
const MEANING_IDLE: MeaningState = { phase: 'idle', total: 0, done: 0, findings: [], failed: [] }

/** İkinci göz bulgusu, yazım bulgularının gruplama kalıbına uyarlanmış hâli. */
type GroupedMeaning = MeaningFinding & { before: string; after: string | null; replacement: string | null }
/** Aynı tür + aynı metin + aynı öneri tek grup kartı (yazım bulgularıyla aynı `groupTextFindings`). */
const groupMeaningFindings = (findings: MeaningFinding[]) =>
  groupTextFindings<GroupedMeaning>(
    findings.map((f) => ({ ...f, before: f.characters.trim(), after: f.suggestion, replacement: f.suggestion }))
  )

/** Tarama arasında aynı bulguyu tanımak için (konum düzeltmeden sonra kayar). */
const keyOf = (f: TextFinding) => `${f.nodeId}|${f.kind}|${f.before}`

function ChangeItem({ row, reason }: { row: TextFinding; reason?: string }) {
  return (
    <div class={`done-row${reason ? ' done-row--skipped' : ''}`}>
      <div class="row-head">
        <span class="t-body-strong">{ISSUE_INFO[row.kind].title}</span>
        <SelectLink location={row.location} onClick={() => emit<FocusNodeHandler>('FOCUS_NODE', row.nodeId)} />
      </div>
      <span class="finding-row__compare t-body-strong">
        <span class={`keep-space ${reason ? 'subtle' : 'subtler'}`}>{row.before}</span>
        <span class="subtler">
          <Icon name="arrow-right" size={14} />
        </span>
        <span class={`keep-space ${reason ? 'subtler' : 'fg-success'}`}>{row.after}</span>
      </span>
      {reason && <span class="t-caption fg-error">{reason}</span>}
    </div>
  )
}
