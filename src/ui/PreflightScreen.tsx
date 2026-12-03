import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { FEATURES } from '../features'
import {
  orderTools,
  PREFLIGHT_TOOLS,
  stepMeta,
  stepStatus,
  summarize,
  type PreflightResults,
  type PreflightTool
} from '../lib/preflight'
import type {
  OpenFromPreflightHandler,
  PreflightDoneHandler,
  PreflightProgressHandler,
  PreflightStepHandler,
  ScanPreflightHandler,
  ScopeChangedHandler,
  StopPreflightHandler
} from '../types'
import { DetailHeader, Notice } from './components'
import { Icon } from './icons'

// Son Kontrol: teslimden önce mevcut araç taramalarını tek ekranda koşar. Satır = araç + bulgu sayısı; satıra
// basınca araç açılır, geri oku buraya döner ve yalnızca o araç yeniden taranır. Temiz araç da kendi satırında (1.16.1).
// Min-Max Testi yok (dosyayı değiştirir). Seçim varsa seçim, yoksa açık sayfa; seçim değişince baştan tarar.

/**
 * Araca gidip dönünce sayılar kaybolmasın diye son sonuçlar ekran kapalıyken de durur. Bu sırada seçim ya da sayfa
 * değişirse (stale) dönüşte her şey baştan taranır.
 */
const cache: { results: PreflightResults; scope: 'selection' | 'page' | null; stale: boolean } = {
  results: {},
  scope: null,
  stale: true
}
on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
  cache.stale = true
})

const feature = (tool: PreflightTool) => FEATURES.find((f) => f.id === tool)

/** `returnedFrom`: geri okuyla dönülen araç (yalnızca o yeniden taranır); ana ekrandan gelindiyse null. */
export function PreflightScreen(props: {
  returnedFrom: PreflightTool | null
  onOpen: (tool: PreflightTool) => void
  onBack: () => void
}) {
  const resume = props.returnedFrom !== null && !cache.stale
  const [results, setResults] = useState<PreflightResults>(resume ? cache.results : {})
  const [scope, setScope] = useState<'selection' | 'page' | null>(resume ? cache.scope : null)
  const [running, setRunning] = useState<PreflightTool | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const resultsRef = useRef(results)
  resultsRef.current = results

  const scan = (tools: readonly PreflightTool[]) => {
    const next: PreflightResults = { ...resultsRef.current }
    for (const t of tools) delete next[t]
    resultsRef.current = next
    cache.results = next
    cache.stale = false
    setResults(next)
    setRunning(null)
    setProgress(null)
    emit<ScanPreflightHandler>('SCAN_PREFLIGHT', [...tools])
  }

  useEffect(() => {
    const offProgress = on<PreflightProgressHandler>('PREFLIGHT_PROGRESS', (tool, text) => {
      setRunning(tool)
      setProgress(text)
    })
    const offStep = on<PreflightStepHandler>('PREFLIGHT_STEP', (tool, step) => {
      const next = { ...resultsRef.current, [tool]: step }
      resultsRef.current = next
      cache.results = next
      setResults(next)
    })
    const offDone = on<PreflightDoneHandler>('PREFLIGHT_DONE', (s) => {
      cache.scope = s
      setScope(s)
      setRunning(null)
      setProgress(null)
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => scan(PREFLIGHT_TOOLS), 150)
    })
    // Dönüşte: gidilen araç + giderken yarım kalanlar. İlk açılışta ya da kapsam değiştiyse hepsi.
    if (resume) scan(PREFLIGHT_TOOLS.filter((t) => t === props.returnedFrom || resultsRef.current[t] === undefined))
    else scan(PREFLIGHT_TOOLS)
    return () => {
      offProgress()
      offStep()
      offDone()
      offScope()
      window.clearTimeout(timer)
      emit<StopPreflightHandler>('STOP_PREFLIGHT')
    }
  }, [])

  const summary = summarize(results)
  const ordered = orderTools(results)
  const where = scope === 'selection' ? 'Seçtiğin alanda' : 'Bu sayfada'

  const open = (tool: PreflightTool) => {
    emit<OpenFromPreflightHandler>('OPEN_FROM_PREFLIGHT')
    props.onOpen(tool)
  }

  return (
    <div class="screen">
      <DetailHeader title="Son Kontrol" onBack={props.onBack} onRefresh={() => scan(PREFLIGHT_TOOLS)} refreshDisabled={!summary.finished} />
      <div class="content">
        {!summary.finished ? (
          <span class="progress-bar" role="status" aria-label="Taranıyor">
            <span class="progress-bar__fill progress-bar__fill--busy" />
          </span>
        ) : summary.clean ? (
          <Notice tone="success">{where} bulgu yok.</Notice>
        ) : summary.total > 0 ? (
          <Notice>
            {where} {summary.total} bulgu var.
          </Notice>
        ) : (
          <Notice>{where} bulgu yok, ama bazı kontroller eksik kaldı.</Notice>
        )}

        <div class="check-list">
          {ordered.map((tool) => {
            const step = results[tool]
            const status = stepStatus(step)
            const isRunning = step === undefined && running === tool
            const meta = isRunning ? (progress ?? 'Taranıyor…') : stepMeta(step)
            const f = feature(tool)
            return (
              <div key={tool} class="check-slot">
                <div class={`check-row check-row--${status}`}>
                  <button class="check-row__toggle" disabled={step === undefined} onClick={() => open(tool)}>
                    <span class="check-row__head">
                      <span class={`status-icon status-icon--${status}${isRunning ? ' status-icon--running' : ''}`}>
                        <Icon name={step === undefined ? 'clock' : status === 'ok' ? 'check-circle' : (f?.icon ?? 'info')} size={18} />
                      </span>
                      <span class="check-row__text">
                        <span class="t-body-strong">{f?.title ?? tool}</span>
                        <span class={`t-caption ${status === 'issue' ? 'fg-error' : 'subtle'}`}>{meta}</span>
                      </span>
                      {step !== undefined && (
                        <span class="check-row__chevron">
                          <Icon name="chevron-right" size={16} />
                        </span>
                      )}
                    </span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
