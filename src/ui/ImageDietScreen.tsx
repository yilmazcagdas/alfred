import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { createPortal } from 'preact/compat'
import { useEffect, useRef, useState } from 'preact/hooks'

import { formatBytes, layerName, outputFileName, savingPercent, worthIt } from '../lib/image-diet'
import type {
  CompressImagesHandler,
  FocusNodeHandler,
  FocusNodesHandler,
  ImageDietDoneHandler,
  ImageDietedHandler,
  ImageDietFinding,
  ImageDietOutcome,
  ImageDietScanResult,
  ImageEncodedHandler,
  ImageEncodeRequest,
  ImagesDownloadedHandler,
  ImagesPlacedHandler,
  ImagesProgressHandler,
  ImagesResultHandler,
  ImageToEncodeHandler,
  PlaceImagesHandler,
  ScanImagesHandler,
  ScopeChangedHandler,
  StopImagesHandler
} from '../types'
import { Button, Checkbox, Collapse, DetailHeader, Footer, MentorBubble, Notice, ScanProgress, SectionTitle, SelectLink } from './components'
import { Icon } from './icons'
import { encodeDropped, encodeImage, type DroppedImage } from './image-encode'

// Fit Görsel: ağır görselleri (≥50 KB) listeler; işaretlileri gösterildiği alanın 2 katına indirip sıkıştırır.
// Kurallar. Onay kutuları dolu gelir (iş geri alınabilir, kalite korunur).
// Taramadan sonra her görsel arka planda gerçekten yeniden yazılır (ön hesap): satır "1,1 MB → 240 KB · %78 tasarruf"
// der, küçült deyince aynı sonuç kullanılır. %10'dan az kazandıran satır kapanır. Sonunda en üstte özet not.
// Bilgisayardan bırakılan görsel (Metni Ver gibi ekranın her yerine): küçültülür, sonra indirilir ya da Figma'ya eklenir.

// Görseli yeniden yazma isteği ekrandan bağımsız dinlenir: kullanıcı iş sürerken geri dönse de iş takılmaz.
// Sonuç oturum boyu saklanır (görsel + hedef boyut); ön hesaptaki iş küçültmede tekrarlanmaz.
const encoded = new Map<string, Promise<Uint8Array | null>>()
/** Açık ekranın ön hesap dinleyicisi: görsel → yeni bayt sayısı (yazılamadıysa null). */
let onEstimate: ((hash: string, after: number | null) => void) | null = null

on<ImageToEncodeHandler>('IMAGE_TO_ENCODE', (request: ImageEncodeRequest) => {
  const key = `${request.hash}:${request.width}x${request.height}`
  let job = encoded.get(key)
  if (job === undefined) {
    job = encodeImage(request.bytes, request.kind, request.width, request.height)
    encoded.set(key, job)
  }
  void job.then((bytes) => {
    if (request.purpose === 'write') encoded.delete(key)
    else onEstimate?.(request.hash, bytes === null ? null : bytes.length)
    emit<ImageEncodedHandler>('IMAGE_ENCODED', request.id, bytes)
  })
})

const ROWS_PER_PAGE = 60
const DROP_ACCEPT = ['image/png', 'image/jpeg', 'image/webp']
/** Bir seferde en çok bu kadar dosya: hepsi sırayla tarayıcıda yazılır. */
const MAX_DROPS = 20

/** Bırakılan görsel; result undefined: küçültülüyor, null: okunamadı. */
type Drop = { id: number; name: string; before: number; result: DroppedImage | null | undefined }
let nextDropId = 0

function dropLine(d: Drop): string {
  const before = formatBytes(d.before)
  if (d.result === undefined) return `${before} · küçültülüyor…`
  if (d.result === null) return before
  if (d.result.kept) return `${before} · zaten hafif`
  const after = d.result.bytes.length
  return after < d.before ? `${before} → ${formatBytes(after)} · %${savingPercent(d.before, after)} tasarruf` : `${before} → ${formatBytes(after)}`
}

function download(d: Drop & { result: DroppedImage }) {
  const type = d.result.kind === 'png' ? 'image/png' : 'image/jpeg'
  const url = URL.createObjectURL(new Blob([d.result.bytes as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = outputFileName(d.name, d.result.kind)
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/** "1,1 MB → 240 KB · %78 tasarruf"; ön hesap sürerken "1,1 MB · hesaplanıyor…". */
function sizeLine(f: ImageDietFinding, after: number | null | undefined): string {
  if (after === undefined) return `${formatBytes(f.bytes)} · hesaplanıyor…`
  if (after === null) return formatBytes(f.bytes)
  return `${formatBytes(f.bytes)} → ${formatBytes(after)} · %${savingPercent(f.bytes, after)} tasarruf`
}

export function ImageDietScreen({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<ImageDietScanResult | null>(null)
  const [progress, setProgress] = useState('Taranıyor…')
  const [scanning, setScanning] = useState(true)
  const [shown, setShown] = useState(ROWS_PER_PAGE)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [running, setRunning] = useState<string[] | null>(null)
  const runningRef = useRef(false)
  runningRef.current = running !== null
  const [outcomes, setOutcomes] = useState<Map<string, ImageDietOutcome>>(new Map())
  /** Sonucu gösterilip kapanan satırlar */
  const [leaving, setLeaving] = useState<Set<string>>(new Set())
  const [summary, setSummary] = useState<ImageDietOutcome[] | null>(null)
  /** Ön hesap: görsel → yeni bayt sayısı (null: hesaplanamadı) */
  const [estimates, setEstimates] = useState<Map<string, number | null>>(new Map())
  const timersRef = useRef<number[]>([])
  const contentRef = useRef<HTMLDivElement>(null)
  // Bilgisayardan bırakılan görseller
  const [drops, setDrops] = useState<Drop[]>([])
  /** Temizle'de artar: temizlenmiş listenin sıradaki işleri atlanır. */
  const dropGenRef = useRef(0)
  const [rejected, setRejected] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [snack, setSnack] = useState<string | null>(null)
  const dragDepth = useRef(0)
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const inputRef = useRef<HTMLInputElement>(null)

  const scan = () => {
    setScanning(true)
    setShown(ROWS_PER_PAGE)
    contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    emit<ScanImagesHandler>('SCAN_IMAGES')
  }

  useEffect(() => {
    const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, REDUCED ? 0 : ms))
    onEstimate = (hash, after) => {
      setEstimates((prev) => new Map(prev).set(hash, after))
      if (after === null || runningRef.current) return
      const before = beforeRef.current.get(hash)
      if (before === undefined || worthIt(before, after)) return
      // %10'dan az kazandırıyor: satır kapanır, listeden çıkar.
      setLeaving((prev) => new Set(prev).add(hash))
      later(300, () => {
        setResult((prev) => (prev === null ? prev : { ...prev, findings: prev.findings.filter((f) => f.hash !== hash) }))
        setChecked((prev) => new Set(Array.from(prev).filter((h) => h !== hash)))
      })
    }
    const offProgress = on<ImagesProgressHandler>('IMAGES_PROGRESS', setProgress)
    const offResult = on<ImagesResultHandler>('IMAGES_RESULT', (r) => {
      setResult(r)
      setChecked(new Set(r.findings.map((f) => f.hash)))
      setOutcomes(new Map())
      setLeaving(new Set())
      setEstimates(new Map())
      setScanning(false)
    })
    const offOne = on<ImageDietedHandler>('IMAGE_DIETED', (o) => {
      setOutcomes((prev) => new Map(prev).set(o.hash, o))
      if (o.status === 'done') setEstimates((prev) => new Map(prev).set(o.hash, o.after))
      if (o.status === 'failed') return
      later(900, () => setLeaving((prev) => new Set(prev).add(o.hash)))
    })
    const offPlaced = on<ImagesPlacedHandler>('IMAGES_PLACED', (count) => {
      if (count > 0) setSnack(count === 1 ? 'Figma’ya eklendi' : `${count} görsel Figma’ya eklendi`)
    })
    const offDone = on<ImageDietDoneHandler>('IMAGE_DIET_DONE', (all) => {
      later(1260, () => {
        // Kapanan satırlar listeden çıkar; küçültülemeyen kalır.
        const gone = new Set(all.filter((o) => o.status !== 'failed').map((o) => o.hash))
        setResult((prev) => (prev === null ? prev : { ...prev, findings: prev.findings.filter((f) => !gone.has(f.hash)) }))
        setChecked((prev) => new Set(Array.from(prev).filter((hash) => !gone.has(hash))))
        setLeaving(new Set())
        setRunning(null)
        setSummary(all)
        contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      })
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      if (runningRef.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setSummary(null)
        scan()
      }, 150)
    })
    scan()
    return () => {
      onEstimate = null
      emit<StopImagesHandler>('STOP_IMAGES')
      offProgress()
      offResult()
      offOne()
      offDone()
      offPlaced()
      offScope()
      window.clearTimeout(timer)
      timersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  useEffect(() => {
    if (snack === null) return
    const t = window.setTimeout(() => setSnack(null), 2000)
    return () => window.clearTimeout(t)
  }, [snack])

  /** Bırakılan dosyalar sırayla (biri bitince öbürü) küçültülür; temizlenen satırın işi atlanır. */
  const takeFiles = (list: FileList | null | undefined) => {
    if (!list) return
    const files = Array.from(list)
    const ok = files.filter((f) => DROP_ACCEPT.includes(f.type)).slice(0, MAX_DROPS)
    setRejected(files.length - ok.length)
    if (ok.length === 0) return
    const added = ok.map((file) => ({ file, drop: { id: nextDropId++, name: file.name, before: file.size, result: undefined } as Drop }))
    setDrops((prev) => [...prev, ...added.map((a) => a.drop)])
    const gen = dropGenRef.current
    for (const { file, drop } of added) {
      queueRef.current = queueRef.current.then(async () => {
        if (gen !== dropGenRef.current) return
        const out = await encodeDropped(file)
        setDrops((prev) => prev.map((d) => (d.id === drop.id ? { ...d, result: out } : d)))
      })
    }
  }

  const dropProps = {
    onDragEnter: (e: DragEvent) => {
      e.preventDefault()
      dragDepth.current++
      setDragging(true)
    },
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragging(false)
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      takeFiles(e.dataTransfer?.files)
    }
  }

  const dropView = drops.length > 0
  const dropsWorking = drops.some((d) => d.result === undefined)
  const ready = drops.filter((d): d is Drop & { result: DroppedImage } => d.result !== undefined && d.result !== null)
  const dropBefore = ready.reduce((sum, d) => sum + d.before, 0)
  const dropAfter = ready.reduce((sum, d) => sum + d.result.bytes.length, 0)
  const dropFailed = drops.filter((d) => d.result === null).length

  const downloadAll = () => {
    ready.forEach((d, i) => window.setTimeout(() => download(d), i * 250))
    emit<ImagesDownloadedHandler>('IMAGES_DOWNLOADED')
    setSnack(ready.length === 1 ? 'İndirildi' : `${ready.length} görsel indirildi`)
  }

  const placeAll = () => {
    emit<PlaceImagesHandler>(
      'PLACE_IMAGES',
      ready.map((d) => ({ name: layerName(d.name), bytes: d.result.bytes, width: d.result.width, height: d.result.height }))
    )
  }

  const clearDrops = () => {
    dropGenRef.current++
    setDrops([])
    setRejected(0)
  }

  const findings = result?.findings ?? []
  const beforeRef = useRef(new Map<string, number>())
  beforeRef.current = new Map(findings.map((f) => [f.hash, f.bytes]))
  const estimated = findings.every((f) => typeof estimates.get(f.hash) === 'number')
  const totalAfter = findings.reduce((sum, f) => sum + (estimates.get(f.hash) ?? f.bytes), 0)
  const selected = findings.filter((f) => checked.has(f.hash))
  const allChecked = findings.length > 0 && selected.length === findings.length
  const where = result?.scope === 'selection' ? 'Seçtiğin alanda' : 'Bu sayfada'
  const total = findings.reduce((sum, f) => sum + f.bytes, 0)
  const busy = scanning || running !== null
  const finished = running === null ? 0 : running.filter((hash) => outcomes.has(hash)).length
  const current = running?.find((hash) => !outcomes.has(hash)) ?? null

  const start = () => {
    setSummary(null)
    setOutcomes(new Map())
    setRunning(selected.map((f) => f.hash))
    emit<CompressImagesHandler>('COMPRESS_IMAGES', selected)
  }

  const toggle = (hash: string, value: boolean) => {
    const next = new Set(checked)
    if (value) next.add(hash)
    else next.delete(hash)
    setChecked(next)
  }

  const done = summary?.filter((o) => o.status === 'done') ?? []
  const before = done.reduce((sum, o) => sum + o.before, 0)
  const after = done.reduce((sum, o) => sum + o.after, 0)
  const light = summary?.filter((o) => o.status === 'light').length ?? 0
  const failed = summary?.filter((o) => o.status === 'failed').length ?? 0
  /** Küçültme bitti, hata yok ve ağır görsel kalmadı: rehber tebrik eder. */
  const allFit = !dropView && summary !== null && done.length > 0 && failed === 0 && !scanning && findings.length === 0

  return (
    <div class="screen">
      <DetailHeader title="Fit Görsel" onBack={onBack} onRefresh={dropView ? undefined : () => scan()} refreshDisabled={busy} />
      <input
        ref={inputRef}
        type="file"
        accept={DROP_ACCEPT.join(',')}
        multiple
        hidden
        onChange={(e) => {
          takeFiles(e.currentTarget.files)
          e.currentTarget.value = ''
        }}
      />
      <div class={`content imagediet${dragging ? ' imagediet--dragging' : ''}`} ref={contentRef} {...dropProps}>
        {allFit && <MentorBubble line="imagediet" />}
        {rejected > 0 && (
          <Notice tone="error">
            {rejected === 1 ? 'Bir dosya' : `${rejected} dosya`} alınmadı: yalnızca PNG, JPG ya da WebP küçültülür.
          </Notice>
        )}
        {dropView ? (
          <Fragment>
            {!dropsWorking && ready.length > 0 && (
              <Notice>
                {ready.length} görsel · {formatBytes(dropBefore)} → {formatBytes(dropAfter)}
                {dropAfter < dropBefore ? ` (%${savingPercent(dropBefore, dropAfter)} tasarruf)` : ''}.
              </Notice>
            )}
            {!dropsWorking && dropFailed > 0 && (
              <Notice tone="error">{dropFailed === 1 ? 'Bir görsel' : `${dropFailed} görsel`} okunamadı.</Notice>
            )}
            <div class="section imagediet__drop-list">
              <SectionTitle
                title="Bıraktığın görseller"
                meta={String(drops.length)}
                metaFirst
                action={{ label: 'Temizle', onClick: clearDrops }}
              />
              {drops.map((d) => (
                <div key={d.id} class="finding-row">
                  <div class="finding-row__text">
                    <div class="row-head">
                      <span class="t-body-strong cleanup-name">{d.name}</span>
                      {d.result === null && <span class="deleted-tag t-caption">Okunamadı</span>}
                    </div>
                    <span class="t-caption subtle">{dropLine(d)}</span>
                  </div>
                </div>
              ))}
            </div>
          </Fragment>
        ) : (
          <button class="dropzone dropzone--compact" onClick={() => inputRef.current?.click()}>
            <span class="dropzone__icon">
              <Icon name="download" size={20} />
            </span>
            <span class="dropzone__text">
              <span class="t-body-strong">Bilgisayardaki görseli küçült</span>
              <span class="t-caption subtler">Buraya bırak ya da tıklayıp seç</span>
            </span>
          </button>
        )}
        {!dropView && (
          <Fragment>
        {summary !== null && done.length > 0 && (
          <Notice tone="success">
            {done.length} görsel hafifledi: {formatBytes(before)} → {formatBytes(after)} (%{savingPercent(before, after)}).
            {light > 0 ? ` ${light} görsel zaten hafifti.` : ''} Geri almak için ⌘Z.
          </Notice>
        )}
        {summary !== null && done.length === 0 && light > 0 && (
          <Notice>{light} görsel zaten hafif; küçültmek %10’dan az kazandırıyordu, olduğu gibi kaldı.</Notice>
        )}
        {summary !== null && failed > 0 && <Notice tone="error">{failed} görsel küçültülemedi.</Notice>}

        {result === null || scanning ? (
          <ScanProgress text={progress} />
        ) : findings.length === 0 ? (
          summary === null && <Notice tone="success">{where} ağır görsel yok.</Notice>
        ) : (
          summary === null &&
          running === null && (
            <Notice>
              {where} {findings.length} ağır görsel ·{' '}
              {estimated
                ? `${formatBytes(total)} → ${formatBytes(totalAfter)} (%${savingPercent(total, totalAfter)} tasarruf).`
                : `${formatBytes(total)}.`}{' '}
              Kütüphaneden gelen görsellere bakılmadı.
            </Notice>
          )
        )}

        {!scanning && findings.length > 0 && (
          <div class="section">
            <SectionTitle
              title="Görseller"
              meta={String(findings.length)}
              metaFirst
              action={
                findings.length < 2
                  ? undefined
                  : {
                      label: allChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                      onClick: () => setChecked(allChecked ? new Set() : new Set(findings.map((f) => f.hash))),
                      disabled: busy
                    }
              }
            />
            {findings.slice(0, shown).map((f) => {
              const outcome = outcomes.get(f.hash)
              const working = running !== null && running.includes(f.hash) && outcome === undefined
              const isDone = outcome?.status === 'done'
              return (
                <Collapse key={f.hash} open={!leaving.has(f.hash)} space="var(--space-md)">
                  <div class={`finding-row${isDone ? ' finding-row--fixed' : ''}`}>
                    {outcome === undefined && (
                      <Checkbox checked={checked.has(f.hash)} onChange={(v) => toggle(f.hash, v)} label={f.name} />
                    )}
                    <div class="finding-row__text">
                      <div class="row-head">
                        <span class="t-body-strong cleanup-name">{f.name}</span>
                        {isDone ? (
                          <span class="fixed-tag t-caption">
                            <Icon name="check" size={14} /> Küçültüldü
                          </span>
                        ) : outcome?.status === 'light' ? (
                          <span class="t-caption subtler">Zaten hafif</span>
                        ) : outcome?.status === 'failed' ? (
                          <span class="deleted-tag t-caption">Küçültülemedi</span>
                        ) : working ? (
                          <span class="t-caption subtler">{f.hash === current ? 'Küçültülüyor…' : 'Sırada'}</span>
                        ) : (
                          <span class="row-actions">
                            <SelectLink
                              location={f.location}
                              onClick={() => {
                                if (f.nodeIds.length === 1) emit<FocusNodeHandler>('FOCUS_NODE', f.nodeIds[0])
                                else emit<FocusNodesHandler>('FOCUS_NODES', f.nodeIds)
                              }}
                            />
                          </span>
                        )}
                      </div>
                      <span class="t-caption subtle">{sizeLine(f, estimates.get(f.hash))}</span>
                    </div>
                  </div>
                </Collapse>
              )
            })}
            {findings.length > shown && (
              <Button kind="secondary" onClick={() => setShown(shown + ROWS_PER_PAGE)}>
                {Math.min(ROWS_PER_PAGE, findings.length - shown)} görsel daha göster ({findings.length - shown} kaldı)
              </Button>
            )}
          </div>
        )}
          </Fragment>
        )}
      </div>
      {dropView ? (
        <Footer open={ready.length > 0}>
          <Button kind="secondary" disabled={dropsWorking} onClick={downloadAll}>
            İndir
          </Button>
          <Button disabled={dropsWorking} onClick={placeAll}>
            Figma’ya ekle
          </Button>
        </Footer>
      ) : (
        <Footer open={selected.length > 0 || running !== null}>
          <Button disabled={busy} onClick={start}>
            {running !== null ? `Küçültülüyor · ${finished} / ${running.length}` : `${selected.length} görseli küçült`}
          </Button>
        </Footer>
      )}
      {snack !== null &&
        createPortal(
          <div class="snackbar t-body-strong" role="status">
            <Icon name="check" size={16} />
            {snack}
          </div>,
          document.body
        )}
    </div>
  )
}

