import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'

import { formatDmy, formatLong, fromIso, parseUserDate, rewrite, sequenceDates, targetStart, type SequenceOrder, type ShiftMode, type SimpleDate } from '../lib/dates'
import type {
  ApplyDatesHandler,
  DateEdit,
  DateFinding,
  DatesAppliedHandler,
  DatesApplyResult,
  DatesResultHandler,
  DatesScanResult,
  FocusNodeHandler,
  ScanDatesHandler,
  ScopeChangedHandler
} from '../types'
import { Button, DetailHeader, FindingRow, Footer, MentorBubble, Notice, SectionTitle, Segment, SelectLink } from './components'
import { Icon } from './icons'


type ModeKind = SequenceOrder | ShiftMode['kind']

const isSequence = (k: ModeKind): k is SequenceOrder => k === 'newest-first' || k === 'oldest-first'

interface ChangeRow {
  id: string
  nodeId: string
  title: string
  oldValue: string
  newValue: string
  location: string
}

/** Bulunan tarihler listesinde bir seferde çizilen satır. */
const ROWS_PER_PAGE = 60

export function DatesScreen({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<DatesScanResult | null>(null)
  const [scanning, setScanning] = useState(true)
  const [applying, setApplying] = useState(false)
  // Olay dinleyicisi ilk render'daki değeri görür; güncel değer için ref.
  const applyingRef = useRef(false)
  applyingRef.current = applying
  const [applied, setApplied] = useState<DatesApplyResult | null>(null)
  // Uygulanmak üzere gönderilen satırlar; sonuç gelince "Güncellenenler" listesi bundan kurulur.
  const [sent, setSent] = useState<ChangeRow[]>([])
  // Tasarım çıktısında en sık kullanılan: tarihler yeniden eskiye dizilir.
  const [modeKind, setModeKind] = useState<ModeKind>('newest-first')
  const [days, setDays] = useState(7)
  /** Elle gir alanı, kullanıcının yazdığı haliyle */
  const [manualText, setManualText] = useState('')
  /** Sıralı modlarda en yeni tarih, yazıldığı haliyle; null ise bugün */
  const [newestText, setNewestText] = useState<string | null>(null)
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  // Büyük sayfada yüzlerce bulgu çıkabilir; hepsini birden çizmek arayüzü kasar. Güncelleme yine hepsine uygulanır.
  const [shown, setShown] = useState(ROWS_PER_PAGE)

  // Güncelleme ve bilgi notları içeriğin en üstünde; kullanıcı aşağıdaki butondayken görsün diye yukarı kaydır.
  const contentRef = useRef<HTMLDivElement>(null)
  const scrollToTop = () => contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  const scan = () => {
    setScanning(true)
    emit<ScanDatesHandler>('SCAN_DATES')
  }

  useEffect(() => {
    const offResult = on<DatesResultHandler>('DATES_RESULT', (r) => {
      setResult(r)
      setUnchecked(new Set())
      setShown(ROWS_PER_PAGE)
      setScanning(false)
    })
    const offApplied = on<DatesAppliedHandler>('DATES_APPLIED', (r) => {
      setApplied(r)
      setApplying(false)
      scrollToTop()
      scan()
    })
    // Seçim ya da sayfa değişince yeni kapsamı tara. Eski kapsamın güncelleme sonucu artık geçersiz, temizlenir.
    // Hızlı ardışık seçimlerde yalnızca sonuncusu taransın diye kısa bekleme.
    let timer: number | undefined
    // Seçim tamamen kaldırılırsa eski seçimin sonucu yanıltıcı kalır: ana ekrana dön.
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', (hasSelection) => {
      if (applyingRef.current) return
      window.clearTimeout(timer)
      if (!hasSelection) {
        onBackRef.current()
        return
      }
      timer = window.setTimeout(() => {
        setApplied(null)
        setSent([])
        scrollToTop()
        scan()
      }, 150)
    })
    scan()
    return () => {
      offResult()
      offApplied()
      offScope()
      window.clearTimeout(timer)
    }
  }, [])

  const today = result !== null ? fromIso(result.todayIso) : null
  const mode: ShiftMode | null = useMemo(() => {
    if (isSequence(modeKind)) return null
    if (modeKind === 'today') return { kind: 'today' }
    if (modeKind === 'plus') return Number.isFinite(days) && days >= 0 ? { kind: 'plus', days } : null
    const date = today === null ? null : parseUserDate(manualText, today)
    return date === null ? null : { kind: 'manual', date }
  }, [modeKind, days, manualText, result])

  const newest: SimpleDate | null = today === null ? null : newestText === null ? today : parseUserDate(newestText, today)

  const rows = useMemo(() => {
    if (result === null || today === null) return []
    if (isSequence(modeKind)) {
      // Bulgular okuma sırasında gelir. Dizi her ekranda yeniden başlar; işareti kaldırılan bulgu diziye girmez.
      if (newest === null) return result.findings.map((f) => ({ finding: f, newValue: null }))
      // Aralık anahtarı bulgunun ekrandaki sırası (işaretsizler dahil), katman kimliği değil:
      // aynı akışın desktop ve responsive ekranı aynı sırada aynı tarihleri alır.
      const groups = new Map<string, { f: DateFinding; pos: number }[]>()
      for (const f of result.findings) {
        const key = f.screenId ?? ''
        const list = groups.get(key) ?? []
        list.push({ f, pos: list.length })
        groups.set(key, list)
      }
      const dateOf = new Map<string, SimpleDate>()
      for (const all of Array.from(groups.values())) {
        const list = all.filter(({ f }) => !unchecked.has(f.id))
        const dates = sequenceDates(list.map(({ pos }) => `pos:${pos}`), newest, modeKind)
        list.forEach(({ f }, i) => dateOf.set(f.id, dates[i]))
      }
      return result.findings.map((f) => {
        const date = dateOf.get(f.id)
        return { finding: f, newValue: date === undefined ? null : rewrite(f.match, date, today) }
      })
    }
    const start = mode === null ? null : targetStart(mode, today)
    return result.findings.map((f) => ({ finding: f, newValue: start === null ? null : rewrite(f.match, start, today) }))
  }, [result, mode, modeKind, newestText, unchecked])

  const selected = rows.filter((r) => !unchecked.has(r.finding.id) && r.newValue !== null && r.newValue !== r.finding.match.text)

  const apply = () => {
    const byNode = new Map<string, DateEdit>()
    for (const { finding, newValue } of selected) {
      let edit = byNode.get(finding.nodeId)
      if (edit === undefined) {
        edit = { nodeId: finding.nodeId, expected: finding.characters, replacements: [] }
        byNode.set(finding.nodeId, edit)
      }
      edit.replacements.push({ start: finding.match.start, end: finding.match.end, text: newValue as string })
    }
    setSent(
      selected.map(({ finding, newValue }) => ({
        id: finding.id,
        nodeId: finding.nodeId,
        title: finding.title,
        oldValue: finding.match.text,
        newValue: newValue as string,
        location: finding.location
      }))
    )
    setApplied(null)
    setApplying(true)
    emit<ApplyDatesHandler>('APPLY_DATES', Array.from(byNode.values()))
  }

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(unchecked)
    if (checked) next.delete(id)
    else next.add(id)
    setUnchecked(next)
  }

  const skippedReason = new Map((applied?.skipped ?? []).map((x) => [x.nodeId, x.reason]))
  const doneRows = applied === null ? [] : sent.filter((r) => !skippedReason.has(r.nodeId))
  const skippedRows = applied === null ? [] : sent.filter((r) => skippedReason.has(r.nodeId))

  const where = result?.scope === 'selection' ? 'Seçtiğin alanda' : 'Bu sayfada'
  const count = result?.findings.length ?? 0

  return (
    <div class="screen">
      <DetailHeader title="Tarih Sayar" onBack={onBack} onRefresh={scan} refreshDisabled={scanning || applying} />
      <div class="content" ref={contentRef}>
        {result !== null && !scanning && result.scope === 'page' && count === 0 && (
          <MentorBubble line="dates" />
        )}
        {applied !== null && applied.updatedDates > 0 && (
          <Notice tone="success">
            {applied.updatedDates} tarih güncellendi. Geri almak için ⌘Z.
          </Notice>
        )}
        {applied !== null && skippedReason.size > 0 && (
          <Notice tone="error">{skippedRows.length} tarih güncellenemedi. Nedeni aşağıda yazıyor.</Notice>
        )}

        {result === null || today === null ? (
          <Notice>Taranıyor…</Notice>
        ) : count === 0 ? (
          applied === null && (
          <Notice tone="success">
            Bugün {formatLong(today)}. {where} geçmişte kalmış tarih yok. {result.scannedTextCount} metin katmanı tarandı.
          </Notice>
          )
        ) : (
          <Notice>
            Bugün {formatLong(today)}. {where} geçmişte kalmış {count} tarih var.
          </Notice>
        )}

        {count > 0 && today !== null && (
          <div class="section">
            <SectionTitle title="Yeni tarih ne olsun?" />
            <Segment<ModeKind>
              value={modeKind}
              onChange={setModeKind}
              options={[
                { value: 'newest-first', label: 'Yeniden eskiye' },
                { value: 'oldest-first', label: 'Eskiden yeniye' }
              ]}
            />
            {isSequence(modeKind) && (
              <Fragment>
                <DateField label="En yeni tarih" value={newestText ?? formatDmy(today)} onChange={setNewestText} today={today} />
                <span class="t-caption subtle">
                  {modeKind === 'newest-first'
                    ? 'Her ekranda en üstteki tarih bu olur. Aşağı indikçe tarihler birkaç gün arayla geriye gider.'
                    : 'Her ekranda en alttaki tarih bu olur. Yukarı çıktıkça tarihler birkaç gün arayla geriye gider.'}
                </span>
              </Fragment>
            )}
            <span class="t-caption subtler">Ya da hepsine aynı tarih</span>
            <Segment<ModeKind>
              value={modeKind}
              onChange={(v) => {
                setModeKind(v)
                if (v === 'manual' && manualText === '') setManualText(formatDmy(today))
              }}
              options={[
                { value: 'today', label: 'Bugüne çek' },
                { value: 'plus', label: `${days} gün sonra` },
                { value: 'manual', label: 'Elle gir' }
              ]}
            />
            {modeKind === 'plus' && (
              <label class="field">
                <span class="t-caption subtle">Bugünden kaç gün sonra?</span>
                <input
                  class="input t-body"
                  type="number"
                  min={0}
                  max={365}
                  value={days}
                  onInput={(e) => setDays(Math.max(0, Math.min(365, Math.floor(Number(e.currentTarget.value) || 0))))}
                />
              </label>
            )}
            {modeKind === 'manual' && (
              <DateField
                label="Yeni başlangıç tarihi. Aralıkların süresi korunur."
                value={manualText}
                onChange={setManualText}
                today={today}
              />
            )}
          </div>
        )}

        {count > 0 && (
          <div class="section">
            <SectionTitle title="Bulunan tarihler" meta={String(count)} />
            {rows.slice(0, shown).map(({ finding, newValue }) => (
              <FindingRow
                key={finding.id}
                title={finding.title}
                oldValue={finding.match.text}
                newValue={newValue}
                location={finding.location}
                checked={!unchecked.has(finding.id)}
                onCheck={(v) => toggle(finding.id, v)}
                onLocate={() => emit<FocusNodeHandler>('FOCUS_NODE', finding.nodeId)}
              />
            ))}
            {rows.length > shown && (
              <Button kind="secondary" onClick={() => setShown((n) => n + ROWS_PER_PAGE)}>
                {Math.min(ROWS_PER_PAGE, rows.length - shown)} tarih daha göster ({rows.length - shown} kaldı)
              </Button>
            )}
          </div>
        )}

        {skippedRows.length > 0 && (
          <div class="section">
            <SectionTitle title="Güncellenemeyenler" meta={String(skippedRows.length)} />
            {skippedRows.map((r) => (
              <ChangeItem key={r.id} row={r} reason={skippedReason.get(r.nodeId)} />
            ))}
          </div>
        )}

        {doneRows.length > 0 && (
          <div class="section">
            <SectionTitle title="Güncellenenler" meta={String(doneRows.length)} />
            {doneRows.map((r) => (
              <ChangeItem key={r.id} row={r} />
            ))}
          </div>
        )}
      </div>
      <Footer open={!(count === 0 && result !== null)}>
        <Button kind="secondary" onClick={onBack}>
          Vazgeç
        </Button>
        <Button disabled={selected.length === 0 || scanning || applying} onClick={apply}>
          {applying ? 'Güncelleniyor…' : `${selected.length} tarihi güncelle`}
        </Button>
      </Footer>
    </div>
  )
}

/** Sayfada geçmişte kalmış tarih yoksa (güncellemeyle ya da zaten) rehberin mesajı. */

function ChangeItem({ row, reason }: { row: ChangeRow; reason?: string }) {
  return (
    <div class={`done-row${reason ? ' done-row--skipped' : ''}`}>
      <div class="row-head">
        <span class="t-body-strong">{row.title}</span>
        <SelectLink location={row.location} onClick={() => emit<FocusNodeHandler>('FOCUS_NODE', row.nodeId)} />
      </div>
      <span class="finding-row__compare t-body-strong">
        <span class={reason ? 'subtle' : 'subtler'}>{row.oldValue}</span>
        <span class="subtler">
          <Icon name="arrow-right" size={14} />
        </span>
        <span class={reason ? 'subtler' : 'fg-success'}>{row.newValue}</span>
      </span>
      {reason && <span class="t-caption fg-error">{reason}</span>}
    </div>
  )
}

/**
 * Elle yazılan tarih. Takvim yok: kullanıcı yazar ya da yapıştırır, alandan çıkınca
 * gün.ay.yıl biçimine çevrilir (20/11/2026 → 20.11.2026). Okunamıyorsa altında ne yazacağı söylenir.
 */
function DateField(props: { label: string; value: string; onChange: (v: string) => void; today: SimpleDate }) {
  const parsed = parseUserDate(props.value, props.today)
  const invalid = props.value.trim() !== '' && parsed === null
  return (
    <label class="field">
      <span class="t-caption subtle">{props.label}</span>
      <input
        class={`input t-body${invalid ? ' input--invalid' : ''}`}
        type="text"
        inputMode="numeric"
        placeholder="GG.AA.YYYY"
        value={props.value}
        onInput={(e) => props.onChange(e.currentTarget.value)}
        onBlur={() => {
          if (parsed !== null) props.onChange(formatDmy(parsed))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && parsed !== null) props.onChange(formatDmy(parsed))
        }}
      />
      {invalid ? (
        <span class="t-caption fg-error">Tarihi okuyamadım. Gün.ay.yıl yaz, ör. 20.11.2026.</span>
      ) : (
        parsed !== null && <span class="t-caption subtler">{formatLong(parsed)}</span>
      )}
    </label>
  )
}
