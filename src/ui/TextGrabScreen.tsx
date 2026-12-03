import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { createPortal } from 'preact/compat'
import { useEffect, useRef, useState } from 'preact/hooks'

import { cropBlob, joinOcrLines, OcrError, OcrLine, OcrProgress, recognizeImage, warmUpOcr } from '../lib/ocr'
import { type CropRect, dragToRect, type Point } from '../lib/ocr-crop'
import type {
  FinishOcrHandler,
  GetSelectedImageHandler,
  OcrFinishedHandler,
  ScopeChangedHandler,
  SelectedImageHandler
} from '../types'
import { Button, DetailHeader, Notice } from './components'
import { Icon } from './icons'

// Metin yakala: tasarımcı görseli sürükleyip bırakır, tıklayıp seçer ya da kanvasta görselli katmanı okutur;
// görsel büyük açılır, istenirse üstünde sürüklenip yalnızca bir bölüm seçilir; Alfred metni kopyalanabilir alana koyar.
// Kanvastan gelen görsel kanvasta görünen kesitiyle gelir (Crop / Fill). Okuma tasarımcının makinesinde
// (Tesseract.js, src/lib/ocr.ts); kesit orijinal çözünürlükten alınır.
// Hafıza yok: görsel ve metin yalnızca bu ekranın durumunda; ekrandan çıkınca silinir.
// Seçim kalkınca ana ekrana dönmez (araç seçimsiz de çalışır).

type Phase = 'idle' | 'pick' | 'working' | 'done' | 'error'

type Drag = { a: Point; b: Point }

let finishId = 0

/**
 * Okunan satırları main'e gönderir: sözlükle logo parçaları ayıklanır, eksik Türkçe harfler tamamlanır.
 * Main cevap vermezse (5 sn) satırlar olduğu gibi kullanılır.
 */
function finish(lines: OcrLine[]): Promise<string> {
  return new Promise((resolve) => {
    const id = ++finishId
    const done = (text: string) => {
      off()
      window.clearTimeout(timer)
      resolve(text)
    }
    const off = on<OcrFinishedHandler>('OCR_FINISHED', (rid, text) => {
      if (rid === id) done(text)
    })
    const timer = window.setTimeout(() => done(joinOcrLines(lines)), 5000)
    emit<FinishOcrHandler>('FINISH_OCR', id, lines)
  })
}

const ACCEPT = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp']

export function TextGrabScreen({ onBack }: { onBack: () => void }) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState<OcrProgress>({ stage: 'loading', progress: null })
  const [preview, setPreview] = useState<string | null>(null)
  // Bölüm seçilecek görsel: kaynak blob + önizleme adresi (ekrandan çıkana ya da yeni görsel gelene kadar).
  const [source, setSource] = useState<{ blob: Blob; url: string } | null>(null)
  const [selection, setSelection] = useState<CropRect | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [canvasImage, setCanvasImage] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const jobRef = useRef(0)
  const wantBytesRef = useRef(false)
  const dragDepth = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)

  /** Görsel geldi: hemen okunmaz, bölüm seçimi açılır. */
  const open = (blob: Blob) => {
    jobRef.current++
    setSource((old) => {
      if (old !== null) URL.revokeObjectURL(old.url)
      return { blob, url: URL.createObjectURL(blob) }
    })
    setNatural(null)
    setSelection(null)
    setDrag(null)
    setText('')
    setError('')
    setPhase('pick')
  }

  const run = async () => {
    if (source === null) return
    const job = ++jobRef.current
    const region = selection
    setText('')
    setError('')
    setPhase('working')
    // Önizleme okunan bölümü gösterir.
    const shown = region === null ? null : await cropBlob(source.blob, region).catch(() => null)
    if (job !== jobRef.current) return
    setPreview((old) => {
      if (old !== null) URL.revokeObjectURL(old)
      return shown === null ? null : URL.createObjectURL(shown)
    })
    try {
      const lines = await recognizeImage(
        source.blob,
        (p) => {
          if (job === jobRef.current) setProgress(p)
        },
        region
      )
      if (job !== jobRef.current) return
      const result = await finish(lines)
      if (job !== jobRef.current) return
      setText(result)
      setPhase('done')
    } catch (e) {
      if (job !== jobRef.current) return
      setError(
        !(e instanceof OcrError)
          ? 'Bu görsel okunamadı. PNG, JPG ya da WebP dene.'
          : e.kind === 'download'
            ? 'Okuma motoru indirilemedi. İnternet bağlantını kontrol edip yeniden dene.'
            : 'Okuma yarıda kaldı. Görseli yeniden bırak.'
      )
      setPhase('error')
    }
  }

  const takeFile = (file: File | undefined | null) => {
    if (file === undefined || file === null) return
    if (!ACCEPT.includes(file.type)) {
      setError('Bu dosya görsel değil. PNG, JPG ya da WebP bırak.')
      setPhase('error')
      return
    }
    open(file)
  }

  useEffect(() => {
    const offImage = on<SelectedImageHandler>('SELECTED_IMAGE', (image) => {
      setCanvasImage(image === null ? null : image.name)
      if (wantBytesRef.current && image !== null && image.bytes !== null) {
        wantBytesRef.current = false
        const blob = new Blob([image.bytes as BlobPart])
        // Kanvasta görünen kesit tek görsele çevrilir; seçim onun üstünde yapılır.
        if (image.region === null) open(blob)
        else void cropBlob(blob, image.region).then(open, () => open(blob))
      }
    })
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => emit<GetSelectedImageHandler>('GET_SELECTED_IMAGE', false))
    emit<GetSelectedImageHandler>('GET_SELECTED_IMAGE', false)
    // Motor (≈6 MB) araç açılır açılmaz inmeye başlar: görsel gelene kadar çoğu zaman hazır olur.
    warmUpOcr()
    return () => {
      offImage()
      offScope()
      jobRef.current++
    }
  }, [])

  // Ekrandan çıkınca önizleme belleği bırakılır.
  useEffect(() => () => {
    if (preview !== null) URL.revokeObjectURL(preview)
  }, [preview])
  useEffect(() => () => {
    if (source !== null) URL.revokeObjectURL(source.url)
  }, [source])

  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(t)
  }, [copied])

  const readCanvas = () => {
    wantBytesRef.current = true
    emit<GetSelectedImageHandler>('GET_SELECTED_IMAGE', true)
  }

  const clearPreview = () =>
    setPreview((old) => {
      if (old !== null) URL.revokeObjectURL(old)
      return null
    })

  const reset = () => {
    jobRef.current++
    setPhase('idle')
    setText('')
    setError('')
    setSelection(null)
    setDrag(null)
    clearPreview()
    setSource((old) => {
      if (old !== null) URL.revokeObjectURL(old.url)
      return null
    })
  }

  /** Okuma yarıda bırakıldı ya da başka bölüm istendi: aynı görselde seçime dön. */
  const backToPick = () => {
    jobRef.current++
    setText('')
    setError('')
    clearPreview()
    setPhase(source === null ? 'idle' : 'pick')
  }

  // Bölüm seçimi: önizlemede sürüklenen dikdörtgen (kutuya göre piksel).
  const pointAt = (e: PointerEvent): Point => {
    const box = stageRef.current?.getBoundingClientRect()
    return box === undefined ? { x: 0, y: 0 } : { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const pickProps = {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      const p = pointAt(e)
      setDrag({ a: p, b: p })
    },
    onPointerMove: (e: PointerEvent) => {
      if (drag === null) return
      setDrag({ a: drag.a, b: pointAt(e) })
    },
    onPointerUp: (e: PointerEvent) => {
      if (drag === null) return
      const box = stageRef.current?.getBoundingClientRect()
      setDrag(null)
      if (box === undefined || natural === null) return
      // Kısa sürükleme ya da tık seçimi kaldırır.
      setSelection(dragToRect(drag.a, pointAt(e), box.width, box.height, natural.width, natural.height))
    },
    onPointerCancel: () => setDrag(null)
  }

  /** Seçim çerçevesi yüzde olarak (görsel ölçüsünden bağımsız). */
  const selBox = (): { left: string; top: string; width: string; height: string } | null => {
    const box = stageRef.current?.getBoundingClientRect()
    if (drag !== null && box !== undefined && box.width > 0 && box.height > 0) {
      const cl = (v: number, max: number) => Math.min(max, Math.max(0, v))
      const x0 = cl(Math.min(drag.a.x, drag.b.x), box.width)
      const x1 = cl(Math.max(drag.a.x, drag.b.x), box.width)
      const y0 = cl(Math.min(drag.a.y, drag.b.y), box.height)
      const y1 = cl(Math.max(drag.a.y, drag.b.y), box.height)
      if (x1 - x0 < 2 && y1 - y0 < 2) return null
      const pct = (v: number, of: number) => `${(v / of) * 100}%`
      return { left: pct(x0, box.width), top: pct(y0, box.height), width: pct(x1 - x0, box.width), height: pct(y1 - y0, box.height) }
    }
    if (selection === null || natural === null) return null
    const pct = (v: number, of: number) => `${(v / of) * 100}%`
    return {
      left: pct(selection.x, natural.width),
      top: pct(selection.y, natural.height),
      width: pct(selection.width, natural.width),
      height: pct(selection.height, natural.height)
    }
  }

  const copy = () => {
    const el = areaRef.current
    if (el === null) return
    // Plugin iframe'inde navigator.clipboard engelli olabiliyor; eski yol güvenilir.
    el.select()
    document.execCommand('copy')
    el.setSelectionRange(el.value.length, el.value.length)
    el.blur()
    setCopied(true)
  }

  // Görsel ekranın her yerine bırakılabilir (sonuç görünürken de: yeni görsel okunur).
  const dragProps = {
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
      takeFile(e.dataTransfer?.files[0])
    }
  }

  const percent = progress.progress === null ? null : Math.round(progress.progress * 100)

  return (
    <div class="screen">
      <DetailHeader title="Metni Ver" onBack={onBack} />
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT.join(',')}
        hidden
        onChange={(e) => {
          takeFile(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <div class={`content textgrab${dragging ? ' textgrab--dragging' : ''}`} {...dragProps}>
        {phase === 'idle' || phase === 'error' ? (
          <div class="textgrab__idle">
            {phase === 'error' && <Notice tone="error">{error}</Notice>}
            <button class="dropzone" onClick={() => inputRef.current?.click()}>
              <span class="dropzone__icon">
                <Icon name="scan" size={22} />
              </span>
              <span class="t-heading">Görseli buraya bırak</span>
              <span class="t-body subtler">ya da tıklayıp seç</span>
            </button>
            {canvasImage !== null && (
              <Button kind="secondary" onClick={readCanvas} title={canvasImage}>
                Seçili görseli oku
              </Button>
            )}
          </div>
        ) : phase === 'pick' && source !== null ? (
          <div class="textgrab__pick">
            <span class="t-caption subtler">Yalnızca bir bölümü okumak için görselin üstünde sürükle.</span>
            <div class="textgrab__frame">
              <div ref={stageRef} class="textgrab__stage" {...pickProps}>
                <img
                  src={source.url}
                  alt=""
                  draggable={false}
                  onLoad={(e) => setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
                  onError={() => {
                    setError('Bu görsel açılamadı. PNG, JPG ya da WebP dene.')
                    setPhase('error')
                  }}
                />
                {(() => {
                  const b = selBox()
                  return b === null ? null : <span class="textgrab__sel" style={b} />
                })()}
              </div>
            </div>
          </div>
        ) : (
          <div class="textgrab__result">
            {(preview ?? source?.url) !== undefined && <img class="textgrab__preview" src={preview ?? source?.url} alt="" />}
            {phase === 'working' ? (
              <div class="textgrab__progress" aria-live="polite">
                <span class="t-body-strong">
                  {progress.stage === 'loading' ? 'Okuma motoru hazırlanıyor…' : `Okunuyor · %${percent ?? 0}`}
                </span>
                <span class="progress-bar">
                  <span
                    class={`progress-bar__fill${percent === null ? ' progress-bar__fill--busy' : ''}`}
                    style={percent === null ? undefined : { width: `${percent}%` }}
                  />
                </span>
                {progress.stage === 'loading' && (
                  <span class="t-caption subtler">İlk kullanımda birkaç saniye sürer.</span>
                )}
              </div>
            ) : text === '' ? (
              <Notice tone="info">Görselde metin bulunamadı.</Notice>
            ) : (
              <textarea
                ref={areaRef}
                class="charcount__area textgrab__area t-body"
                value={text}
                spellcheck={false}
                onInput={(e) => setText(e.currentTarget.value)}
              />
            )}
          </div>
        )}
      </div>
      {phase === 'pick' && (
        <div class="footer">
          <Button kind="secondary" onClick={reset}>
            Başka görsel
          </Button>
          <Button onClick={() => void run()} disabled={natural === null}>
            {selection === null ? 'Tümünü oku' : 'Seçili bölümü oku'}
          </Button>
        </div>
      )}
      {phase === 'working' && (
        <div class="footer">
          <Button kind="secondary" onClick={backToPick}>
            Vazgeç
          </Button>
        </div>
      )}
      {phase === 'done' && (
        <div class="footer">
          <Button kind="secondary" onClick={backToPick}>
            Başka bölüm
          </Button>
          <Button onClick={copy} disabled={text === ''}>
            Kopyala
          </Button>
        </div>
      )}
      {copied &&
        createPortal(
          <div class="snackbar t-body-strong" role="status">
            <Icon name="check" size={16} />
            Kopyalandı
          </div>,
          document.body
        )}
    </div>
  )
}
