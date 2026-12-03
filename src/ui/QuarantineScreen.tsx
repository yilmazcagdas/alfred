import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { chosenKinds, heldBackNote, quarantineParts, quarantineSummary, type QuarantineKind } from '../lib/quarantine'
import type {
  ApplyQuarantineHandler,
  FocusNodesHandler,
  QuarantineAppliedHandler,
  QuarantineApplyResult,
  QuarantineProgressHandler,
  QuarantineResultHandler,
  QuarantineScanResult,
  ScanQuarantineHandler,
  ScopeChangedHandler
} from '../types'
import { Button, DetailHeader, Footer, MentorBubble, Notice, ScanProgress, SectionTitle } from './components'
import { Icon, type IconName } from './icons'

// Karantina: seçimdeki sistem, yardımcı kütüphane  ve bileşen kütüphanesi dışından gelen stil, değişken ve bileşen kopyalarını koparır.
// Ayrıntı yok: türe göre sayılar tek kartta satır satır ve Kopar; Seç yok (1.20.2). Satırdaki
// anahtar açılıp kapanır (1.22.2), Kopar yalnızca açık türleri koparır (1.22.0). Yalnızca seçimde; seçim kalkınca "alan seç" der.
// Sistem listeleri okunamazsa hiçbir şeye dokunulmaz, nedeni yazar.

export function QuarantineScreen({ onBack, onConnect }: { onBack: () => void; onConnect: () => void }) {
  const [result, setResult] = useState<QuarantineScanResult | null>(null)
  const [progress, setProgress] = useState('Taranıyor…')
  const [scanning, setScanning] = useState(true)
  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  applyingRef.current = applying
  const [applied, setApplied] = useState<QuarantineApplyResult | null>(null)
  // Kapatılan kutucuklar. Kopar'dan sonra kalır (bırakılan tür yeniden taramada kapalı görünür); seçim değişince sıfırlanır.
  const [off, setOff] = useState<ReadonlySet<QuarantineKind>>(new Set())
  const contentRef = useRef<HTMLDivElement>(null)

  const scan = (quiet = false) => {
    if (!quiet) setScanning(true)
    emit<ScanQuarantineHandler>('SCAN_QUARANTINE')
  }

  useEffect(() => {
    const offProgress = on<QuarantineProgressHandler>('QUARANTINE_PROGRESS', setProgress)
    const offResult = on<QuarantineResultHandler>('QUARANTINE_RESULT', (r) => {
      setResult(r)
      setScanning(false)
    })
    const offApplied = on<QuarantineAppliedHandler>('QUARANTINE_APPLIED', (r) => {
      setApplying(false)
      setApplied(r)
      contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      scan()
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      if (applyingRef.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setApplied(null)
        setOff(new Set())
        scan()
      }, 150)
    })
    // Kanvasta elle değiştirip Alfred'e dönünce sayılar sessizce yenilenir.
    const onFocus = () => {
      if (!applyingRef.current) scan(true)
    }
    window.addEventListener('focus', onFocus)
    scan()
    return () => {
      offProgress()
      offResult()
      offApplied()
      offScope()
      window.clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  const summary = result !== null && result.state === 'ok' ? quarantineSummary(result) : ''
  const appliedSummary = applied !== null ? quarantineSummary(applied) : ''
  const heldNote = applied?.heldBack !== undefined ? heldBackNote(applied.heldBack) : ''
  const nested = result?.state === 'ok' ? result.nestedIds : []
  const noSelection = result?.scope === 'none'
  const ready = result !== null && !scanning
  const busy = scanning || applying
  const kinds = result !== null && result.state === 'ok' ? chosenKinds(result, off) : []
  const toggle = (kind: QuarantineKind) =>
    setOff((prev) => {
      const next = new Set(prev)
      if (next.has(kind)) next.delete(kind)
      else next.add(kind)
      return next
    })

  return (
    <div class="screen">
      <DetailHeader title="Karantina" onBack={onBack} onRefresh={() => scan()} refreshDisabled={busy || noSelection} />
      <div class="content" ref={contentRef}>
        {result !== null && !scanning && !applying && result.state === 'ok' && result.scope === 'selection' && summary === '' && nested.length === 0 && (
          <MentorBubble line="quarantine" />
        )}
        {appliedSummary !== '' && (
          <Notice tone="success">
            {appliedSummary} koparıldı. Geri almak için ⌘Z. Token’sız kalan değerleri Sihirli Sayı Bulucu ile
            sisteme bağlayabilirsin.
          </Notice>
        )}
        {heldNote !== '' && <Notice>{heldNote}</Notice>}
        {applied !== null && applied.error !== undefined && (
          <Notice tone="error">
            {applied.failed > 1 ? `${applied.failed} bağ koparılamadı: ` : 'Koparılamadı: '}
            {applied.error}
          </Notice>
        )}

        {result === null || scanning || applying ? (
          <ScanProgress text={applying ? 'Koparılıyor…' : progress} />
        ) : noSelection ? (
          <div class="select-hint">
            <span class="select-hint__icon">
              <Icon name="shield" size={22} />
            </span>
            <span class="t-heading">Taşıyacağın alanı seç</span>
            <span class="t-body subtle">
              Sisteme taşıyacağın frame’i veya bileşeni seç. Alfred sistem dışından gelen stil, değişken ve bileşen
              bağlarını koparır; sistem bağları kalır.
            </span>
          </div>
        ) : result.state === 'no-token' ? (
          <div class="section">
            <Notice>Sistem kütüphanelerinin listesi Figma bağlantısıyla okunur. Bağlantı olmadan hiçbir bağa dokunulmaz.</Notice>
            <Button kind="secondary" onClick={onConnect}>
              Bağlan
            </Button>
          </div>
        ) : result.state === 'error' ? (
          <Notice tone="error">{result.message} Liste okunmadan hiçbir bağa dokunulmaz.</Notice>
        ) : summary === '' && nested.length === 0 ? (
          applied === null && (
            <Notice tone="success">
              Seçtiğin alanda sistem dışı stil, değişken ya da bileşen yok. Kütüphaneye taşıyabilirsin.
            </Notice>
          )
        ) : (
          summary !== '' && (
            <div class="section">
              <SectionTitle title="Sistem dışından" />
              <QuarantineRows counts={result} off={off} onToggle={toggle} />
            </div>
          )
        )}

        {ready && !applying && nested.length > 0 && (
          <Notice tone="error">
            {nested.length} sistem dışı bileşen başka bir bileşenin içinde. Koparılırsa üstteki bileşen de kopar; sistemden bir
            bileşenle değiştir.{' '}
            <button class="select-link t-caption" onClick={() => emit<FocusNodesHandler>('FOCUS_NODES', nested)}>
              Seç
            </button>
          </Notice>
        )}
      </div>
      <Footer open={result !== null && !scanning && result.state === 'ok' && summary !== ''}>
        <Button
          disabled={busy || kinds.length === 0}
          onClick={() => {
            setApplied(null)
            setApplying(true)
            emit<ApplyQuarantineHandler>('APPLY_QUARANTINE', kinds)
          }}
        >
          {applying ? 'Koparılıyor…' : 'Kopar'}
        </Button>
      </Footer>
    </div>
  )
}

const KIND_VIEW: Record<QuarantineKind, { label: string; icon: IconName }> = {
  styles: { label: 'Stil', icon: 'pen' },
  variables: { label: 'Değişken', icon: 'hash' },
  modes: { label: 'Değişken modu', icon: 'key' },
  instances: { label: 'Bileşen', icon: 'stack' }
}

/** Türe göre tek kart: her tür bir satır (ikon, sayı, ad) ve sağda anahtar. Dokununca tür Kopar'a girer/çıkar.
 *  Kapalı satır soluklaşmaz (1.22.2, kullanıcı: "seçilmeyen disabled gibi görünüyor"); fark anahtarda ve ikon renginde. */
function QuarantineRows({
  counts,
  off,
  onToggle
}: {
  counts: Parameters<typeof quarantineParts>[0]
  off: ReadonlySet<QuarantineKind>
  onToggle: (kind: QuarantineKind) => void
}) {
  const parts = quarantineParts(counts)
  return (
    <div class="q-card">
      {parts.map((p, i) => {
        const on = !off.has(p.kind)
        return (
          <button
            key={p.kind}
            type="button"
            role="switch"
            aria-checked={on}
            class={`q-row${on ? ' q-row--on' : ''}`}
            style={{ animationDelay: `${i * 50}ms` }}
            onClick={() => onToggle(p.kind)}
          >
            <span class="q-row__icon">
              <Icon name={KIND_VIEW[p.kind].icon} size={18} />
            </span>
            <span class="q-row__text">
              <span class="q-row__count">{p.count}</span>
              <span class="t-caption subtle">{KIND_VIEW[p.kind].label}</span>
            </span>
            <span class="q-switch" aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}

