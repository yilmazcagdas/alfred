import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type {
  EndLongTextHandler,
  FocusNodeHandler,
  LongTextFinding,
  LongTextPeekedHandler,
  LongTextProgressHandler,
  LongTextResult,
  LongTextResultHandler,
  LongTextView,
  LongTextViewedHandler,
  PeekLongTextHandler,
  RunLongTextHandler,
  ScopeChangedHandler,
  ViewLongTextHandler
} from '../types'
import { Button, DetailHeader, FindingRow, Notice, ScanProgress, SectionTitle, Segment } from './components'
import { Icon } from './icons'

// Min-Max Testi (eski adı Uzun metin testi). Seçili alandaki her fiyat/sayı ve metin tek tek büyütülür,
// kırıldığı ilk değer bulunur: "99.999 TL'ye kadar sığıyor · 999.999 TL'de Ödemeye Geç dışına itiliyor".
// Test tasarımı değiştirmez: ölçüm bitince her şey asıl hâlinde. Asıl / Min / Max seçicisi kanvasta gösterir;
// Bitti ya da ekrandan çıkış asıl hâline döndürür. Fiyat Düzenleyici gibi yalnızca seçim.

const ROWS_PER_PAGE = 60

type Phase = 'setup' | 'running' | 'result'

function fitsText(f: LongTextFinding): string {
  if (f.fits === null) return 'Bu basamakta bile sığmıyor'
  if (f.kind === 'text') return `Sığan en uzun: ${f.fits} (şu an ${f.length})`
  return `Sığan en büyük: ${f.fits}`
}

export function LongTextScreen({ onBack }: { onBack: () => void }) {
  const [hasSelection, setHasSelection] = useState<boolean | null>(null)
  const [phase, setPhase] = useState<Phase>('setup')
  const phaseRef = useRef<Phase>('setup')
  phaseRef.current = phase
  const [progress, setProgress] = useState('Alanlar toplanıyor')
  const [result, setResult] = useState<LongTextResult | null>(null)
  const [viewMode, setViewMode] = useState<LongTextView>('original')
  const [showOk, setShowOk] = useState(false)
  const [shown, setShown] = useState(ROWS_PER_PAGE)
  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const offPeek = on<LongTextPeekedHandler>('LONG_TEXT_PEEKED', setHasSelection)
    const offProgress = on<LongTextProgressHandler>('LONG_TEXT_PROGRESS', setProgress)
    const offViewed = on<LongTextViewedHandler>('LONG_TEXT_VIEWED', (v) => setViewMode(v))
    const offResult = on<LongTextResultHandler>('LONG_TEXT_RESULT', (r) => {
      if (r.state === 'none') {
        setHasSelection(false)
        setPhase('setup')
        return
      }
      setResult(r)
      // Test bitince alanlar sığan en büyük hâlinde kalır (tasarımcı sonucu kanvasta görsün); Bitti asıl hâle döndürür.
      const view: LongTextView = r.state === 'done' && r.tested > 0 ? 'max' : 'original'
      setViewMode(view)
      if (view === 'max') emit<ViewLongTextHandler>('VIEW_LONG_TEXT', 'max')
      // Kırılan yoksa sonuçlar zaten "sorun yok" listesi: açık gelsin.
      setShowOk(r.findings.every((f) => !f.breaks))
      setShown(ROWS_PER_PAGE)
      setPhase('result')
      contentRef.current?.scrollTo({ top: 0 })
    })
    let timer: number | undefined
    // Test sürerken seçim değişmesi testi bozmaz. Sonuçtayken tasarımcı başka alan seçerse (Seç ile Alfred'in
    // kendi seçimi SCOPE_CHANGED göndermez) alanlar asıl hâline döner, ekran yeni seçim için başa gelir.
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      if (phaseRef.current === 'running') return
      if (phaseRef.current === 'result') {
        emit<EndLongTextHandler>('END_LONG_TEXT')
        setResult(null)
        setPhase('setup')
        phaseRef.current = 'setup'
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => emit<PeekLongTextHandler>('PEEK_LONG_TEXT'), 120)
    })
    emit<PeekLongTextHandler>('PEEK_LONG_TEXT')
    return () => {
      offPeek()
      offProgress()
      offViewed()
      offResult()
      offScope()
      window.clearTimeout(timer)
      emit<EndLongTextHandler>('END_LONG_TEXT')
    }
  }, [])

  const start = () => {
    setProgress('Alanlar toplanıyor')
    setPhase('running')
    emit<RunLongTextHandler>('RUN_LONG_TEXT')
  }

  const finish = () => {
    emit<EndLongTextHandler>('END_LONG_TEXT')
    setResult(null)
    setPhase('setup')
    emit<PeekLongTextHandler>('PEEK_LONG_TEXT')
  }

  const changeView = (v: LongTextView) => {
    setViewMode(v)
    emit<ViewLongTextHandler>('VIEW_LONG_TEXT', v)
  }

  const findings = result?.findings ?? []
  const breaking = findings.filter((f) => f.breaks)
  const fine = findings.filter((f) => !f.breaks)

  const row = (f: LongTextFinding) => (
    <FindingRow
      key={f.id}
      title={f.title}
      oldValue={f.breaks ? `${f.breakAt}: ${f.reason}` : fitsText(f)}
      oldTone={f.breaks ? 'error' : 'success'}
      newValue={null}
      note={f.breaks ? fitsText(f) : undefined}
      location={f.location}
      checked={false}
      onLocate={() => emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)}
    />
  )

  return (
    <div class="screen">
      <DetailHeader title="Min-Max Testi" onBack={onBack} />
      <div class="content" ref={contentRef}>
        {phase === 'running' ? (
          <ScanProgress text={progress} />
        ) : phase === 'result' && result !== null ? (
          <Fragment>
            {result.state === 'error' ? (
              <Notice tone="error">Test yarıda kaldı ({result.error}). Alanlar asıl hâline döndü.</Notice>
            ) : result.tested === 0 ? (
              <Notice>Seçtiğin alanda test edilecek fiyat ya da metin yok.</Notice>
            ) : breaking.length === 0 ? (
              <Notice tone="success">{result.tested} alan test edildi, hiçbiri kırılmıyor.</Notice>
            ) : (
              <Notice>
                {result.tested} alan test edildi, {breaking.length} alan bir noktada kırılıyor.
              </Notice>
            )}
            {(result.skipped > 0 || result.capped) && (
              <span class="t-caption subtle">
                {result.skipped > 0 && `${result.skipped} alan fontu eksik olduğu için test edilemedi.`}
                {result.capped && ' Alan çok büyük, ilk 150 metin test edildi.'}
              </span>
            )}
            {result.tested > 0 && (
              <div class="section">
                <SectionTitle title="Kanvasta göster" />
                <Segment<LongTextView>
                  options={[
                    { value: 'original', label: 'Asıl' },
                    { value: 'min', label: 'Min' },
                    { value: 'max', label: 'Max' }
                  ]}
                  value={viewMode}
                  onChange={changeView}
                />
                <span class="t-caption subtle">
                  {viewMode === 'min'
                    ? 'Fiyatlar 1 TL, metinler ilk kelimesi.'
                    : viewMode === 'max'
                      ? 'Her alan sığan en büyük hâlinde. Bitti deyince asıl hâline döner.'
                      : 'Tasarımın asıl hâli.'}
                </span>
              </div>
            )}
            {breaking.length > 0 && (
              <div class="section">
                <SectionTitle title="Kırılan alanlar" meta={String(breaking.length)} metaFirst />
                {breaking.slice(0, shown).map(row)}
                {breaking.length > shown && (
                  <Button kind="secondary" onClick={() => setShown(shown + ROWS_PER_PAGE)}>
                    {Math.min(ROWS_PER_PAGE, breaking.length - shown)} alan daha göster ({breaking.length - shown} kaldı)
                  </Button>
                )}
              </div>
            )}
            {fine.length > 0 && (
              <div class="section">
                <SectionTitle
                  title="Sorun olmayanlar"
                  meta={String(fine.length)}
                  metaFirst
                  action={{ label: showOk ? 'Gizle' : 'Göster', onClick: () => setShowOk(!showOk) }}
                />
                {showOk && fine.map(row)}
              </div>
            )}
          </Fragment>
        ) : hasSelection === false ? (
          <div class="select-hint">
            <span class="select-hint__icon">
              <Icon name="stretch" size={22} />
            </span>
            <span class="t-heading">Test edilecek alanı seç</span>
            <span class="t-body subtle">
              Bir kart, banner ya da sipariş özeti seç. Alfred her fiyatın ve metnin hangi değerde taştığını bulur.
            </span>
          </div>
        ) : (
          <div class="section">
            <div class="mm-hero" aria-hidden="true">
              <div class="mm-demo">
                <span class="mm-demo__bar" />
              </div>
              <span class="mm-demo__tag">Taştı</span>
            </div>
            <span class="t-body">Her fiyatı ve metni tek tek büyütür, ilk kırıldığı değeri bulur.</span>
            <div class="mm-facts">
              <div class="mm-fact">
                <Icon name="tag" size={18} />
                <span class="t-body-strong">Fiyat</span>
                <span class="t-body subtle">99.999.999 TL'ye kadar</span>
              </div>
              <div class="mm-fact">
                <Icon name="pen" size={18} />
                <span class="t-body-strong">Metin</span>
                <span class="t-body subtle">İki katı uzunluğa kadar</span>
              </div>
              <div class="mm-fact">
                <Icon name="refresh" size={18} />
                <span class="t-body-strong">Bitince</span>
                <span class="t-body subtle">Tasarım asıl hâline döner</span>
              </div>
            </div>
          </div>
        )}
      </div>
      <div class="footer">
        {phase === 'result' ? (
          <Fragment>
            <Button kind="secondary" onClick={start}>
              Yeniden test et
            </Button>
            <Button onClick={finish}>Bitti</Button>
          </Fragment>
        ) : phase === 'running' ? (
          <Button kind="secondary" onClick={finish}>
            Vazgeç
          </Button>
        ) : (
          <Button disabled={hasSelection !== true} onClick={start}>
            Testi başlat
          </Button>
        )}
      </div>
    </div>
  )
}
