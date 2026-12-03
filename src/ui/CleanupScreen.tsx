import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { kindLabel, type CleanupKind } from '../lib/cleanup'
import type {
  CleanupDeletedHandler,
  CleanupDeleteResult,
  CleanupFinding,
  CleanupProgressHandler,
  CleanupResultHandler,
  CleanupScanResult,
  DeleteCleanupHandler,
  FocusNodeHandler,
  ScanCleanupHandler,
  ScopeChangedHandler,
  SelectCleanupHandler
} from '../types'
import { Button, Checkbox, Collapse, DetailHeader, EmptyState, Footer, MentorBubble, Notice, ScanProgress, SectionTitle, SelectLink } from './components'

// OKB Birey (Dosya temizliği): gizli, boş, section dışında ve Figma adı taşıyan katmanlar tek listede.
// Satırda Seç ve Sil; onay kutularıyla çoklu seçim, Tümünü Seç, işaretlileri kanvasta seç ya da toplu sil (tek ⌘Z).
// Onay kutuları boş gelir: silme geri dönüşü olan ama yıkıcı bir iş, section dışındaki her öğe çöp değil.
// Tek satır silinince satır yerinde "Silindi" der ve kapanır. Seçim kalkınca ana ekrana dönmez, açık sayfayı tarar.
// Kanvasta elle silip Alfred'e dönünce (pencere odağı) liste sessizce yenilenir.

const ROWS_PER_PAGE = 60
const ORDER: CleanupKind[] = ['hidden', 'empty', 'outside', 'default-name']
const SUMMARY: Record<CleanupKind, string> = {
  hidden: 'gizli',
  empty: 'boş',
  outside: 'section dışında',
  'default-name': 'adsız'
}

const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

export function CleanupScreen({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<CleanupScanResult | null>(null)
  const [progress, setProgress] = useState('Taranıyor…')
  const [scanning, setScanning] = useState(true)
  const [shown, setShown] = useState(ROWS_PER_PAGE)
  /** Seç ile kanvasta seçilen satır: kalabalık listede kaybolmasın diye çerçeveyle işaretlenir. Kullanıcı kanvasta başka bir şey seçince kalkar. */
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const deletingRef = useRef(false)
  deletingRef.current = deleting
  const [deleted, setDeleted] = useState<CleanupDeleteResult | null>(null)
  /** Tek satır silme: yerinde "Silindi" → kapan → listeden çık. */
  const [removing, setRemoving] = useState<{ id: string; phase: 'pending' | 'done' | 'leaving' } | null>(null)
  const singleRef = useRef<string | null>(null)
  const timersRef = useRef<number[]>([])
  const contentRef = useRef<HTMLDivElement>(null)

  /** quiet: liste ekranda kalır, ilerleme kartı çıkmaz. */
  const scan = (quiet = false) => {
    if (!quiet) {
      setScanning(true)
      setShown(ROWS_PER_PAGE)
      contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    }
    emit<ScanCleanupHandler>('SCAN_CLEANUP')
  }

  useEffect(() => {
    const offProgress = on<CleanupProgressHandler>('CLEANUP_PROGRESS', setProgress)
    const offResult = on<CleanupResultHandler>('CLEANUP_RESULT', (r) => {
      setResult(r)
      // Hâlâ listede olan işaretler korunur.
      const ids = new Set(r.findings.map((f) => f.nodeId))
      setChecked((prev) => new Set(Array.from(prev).filter((id) => ids.has(id))))
      setScanning(false)
    })
    const offDeleted = on<CleanupDeletedHandler>('CLEANUP_DELETED', (r) => {
      const single = singleRef.current
      singleRef.current = null
      setDeleting(false)
      const gone = new Set(r.deleted)
      setChecked((prev) => new Set(Array.from(prev).filter((id) => !gone.has(id))))
      if (single !== null && gone.has(single)) {
        setRemoving({ id: single, phase: 'done' })
        const later = (ms: number, fn: () => void) => timersRef.current.push(window.setTimeout(fn, ms))
        later(REDUCED ? 0 : 900, () => setRemoving({ id: single, phase: 'leaving' }))
        later(REDUCED ? 0 : 1260, () => {
          // Önce listeden çıkar: removing temizlenince Collapse yeniden açılıp satır bir an geri gelmesin.
          setResult((prev) =>
            prev === null ? prev : { ...prev, findings: prev.findings.filter((x) => !gone.has(x.nodeId)) }
          )
          setRemoving(null)
          // Üst katmanla birlikte giden alt satırlar da düşsün.
          scan(true)
        })
        return
      }
      setRemoving(null)
      setDeleted(r)
      scan()
    })
    let timer: number | undefined
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => {
      if (deletingRef.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setDeleted(null)
        scan()
      }, 150)
    })
    const onFocus = () => {
      if (!deletingRef.current) scan(true)
    }
    window.addEventListener('focus', onFocus)
    scan()
    return () => {
      offProgress()
      offResult()
      offDeleted()
      offScope()
      window.clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
      timersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const findings = result?.findings ?? []
  const selected = findings.filter((f) => checked.has(f.nodeId))
  const allChecked = findings.length > 0 && selected.length === findings.length
  const where = result?.scope === 'selection' ? 'Seçtiğin alanda' : 'Bu sayfada'
  const counts = ORDER.map((k) => [k, findings.filter((f) => f.kinds.includes(k)).length] as const).filter(([, n]) => n > 0)
  const busy = scanning || deleting || removing !== null

  const remove = (rows: CleanupFinding[], single = false) => {
    singleRef.current = single ? rows[0].nodeId : null
    if (single) setRemoving({ id: rows[0].nodeId, phase: 'pending' })
    else setDeleted(null)
    setDeleting(true)
    emit<DeleteCleanupHandler>(
      'DELETE_CLEANUP',
      rows.map((f) => f.nodeId)
    )
  }

  const toggle = (id: string, value: boolean) => {
    const next = new Set(checked)
    if (value) next.add(id)
    else next.delete(id)
    setChecked(next)
  }

  return (
    <div class="screen">
      <DetailHeader title="OKB Birey" onBack={onBack} onRefresh={() => scan()} refreshDisabled={busy} />
      <div class="content" ref={contentRef}>
        {result !== null && !scanning && findings.length === 0 && result.skippedPage === undefined && <MentorBubble line="cleanup" />}
        {deleted !== null && deleted.deleted.length > 0 && (
          <Notice tone="success">{deleted.deleted.length} katman silindi. Geri almak için ⌘Z.</Notice>
        )}
        {deleted !== null && deleted.skipped.length > 0 && (
          <Notice tone="error">
            {deleted.skipped.length} katman silinemedi: {deleted.skipped[0].reason}
          </Notice>
        )}

        {result === null || scanning ? (
          <ScanProgress text={progress} />
        ) : result.skippedPage !== undefined ? (
          <EmptyState
            icon="broom"
            title={result.skippedPage === 'cover' ? 'Kapak sayfası taranmaz' : 'Taslak sayfası taranmaz'}
            text="Buradaki katmanlar bilerek duruyor. Bir alan seçersen yalnızca orayı tarar."
          />
        ) : findings.length === 0 ? (
          <Notice tone="success">
            {where} toparlanacak katman yok. {result.scannedNodeCount} katman tarandı.
          </Notice>
        ) : (
          deleted === null && (
            <Notice>
              {where} {findings.length} katman: {counts.map(([k, n]) => `${n} ${SUMMARY[k]}`).join(' · ')}. Bileşenlerin
              içine bakılmadı.
            </Notice>
          )
        )}

        {!scanning && findings.length > 0 && (
          <div class="section">
            <SectionTitle
              title="Toparlanacaklar"
              meta={String(findings.length)}
              metaFirst
              action={
                findings.length < 2
                  ? undefined
                  : {
                      label: allChecked ? 'Seçimi Kaldır' : 'Tümünü Seç',
                      onClick: () => setChecked(allChecked ? new Set() : new Set(findings.map((f) => f.nodeId))),
                      disabled: busy
                    }
              }
            />
            {findings.slice(0, shown).map((f) => {
              const mine = removing !== null && removing.id === f.nodeId
              const gone = mine && removing.phase !== 'pending'
              return (
                <Collapse key={f.nodeId} open={!(mine && removing.phase === 'leaving')} space="var(--space-md)">
                  <div
                    class={`finding-row${gone ? ' finding-row--deleted' : ''}`}
                  >
                    {!gone && (
                      <Checkbox checked={checked.has(f.nodeId)} onChange={(v) => toggle(f.nodeId, v)} label={f.name} />
                    )}
                    <div class="finding-row__text">
                      <div class="row-head">
                        <span class="t-body-strong cleanup-name">{f.name}</span>
                        {gone ? (
                          <span class="deleted-tag t-caption">Silindi</span>
                        ) : (
                          <span class="row-actions">
                            <button class="select-link t-caption" onClick={() => remove([f], true)} disabled={busy}>
                              Sil
                            </button>
                            <SelectLink
                              location={f.location}
                              onClick={() => {
                                emit<FocusNodeHandler>('FOCUS_NODE', f.nodeId)
                              }}
                            />
                          </span>
                        )}
                      </div>
                      <span class="cleanup-tags">
                        {f.kinds.map((k) => (
                          <span key={k} class="pill pill--muted">
                            {kindLabel(k, f.type)}
                          </span>
                        ))}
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
      </div>
      <Footer open={selected.length > 0}>
        <Button
          kind="secondary"
          disabled={busy}
          onClick={() =>
            emit<SelectCleanupHandler>(
              'SELECT_CLEANUP',
              selected.map((f) => f.nodeId)
            )
          }
        >
          {selected.length} katmanı seç
        </Button>
        <Button disabled={busy} onClick={() => remove(selected)}>
          {deleting ? 'Siliniyor…' : `${selected.length} katmanı sil`}
        </Button>
      </Footer>
    </div>
  )
}

