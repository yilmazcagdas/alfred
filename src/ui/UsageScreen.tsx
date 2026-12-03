import { emit, on } from '@create-figma-plugin/utilities'
import { Fragment, h } from 'preact'
import { useEffect, useState } from 'preact/hooks'

import { usageSentence } from '../lib/usage'
import type { UsageFeature, UsageResult } from '../lib/usage'
import { designers } from '../team/roster'
import { personKey } from '../team/team'
import type { XoxScores } from '../lib/xox'
import type { GetUsageHandler, GetXoxScoresHandler, UsageResultHandler, XoxScoresHandler } from '../types'
import { XoxStats } from './XoxStats'
import { Avatar, Button, DetailHeader, EmptyState, Notice, SectionTitle, Segment } from './components'

// Kullanım istatistikleri (yalnızca admin, src/lib/usage.ts ADMINS). Kullanım = araçta iş yapmak (bir ziyarette en fazla 1).
// Toplam "X kullanım" (açılış değil). Kişi seçiliyken satır cümle: "Sihirli Sayı Bulucu’yu" + sağda etiket "5 kez kullandı" (1.0.10).
// Derli toplu: dönem seçimi, tasarımcı filtresi (avatarlı chip), tek kart içinde
// araç satırları. Herkes seçiliyken satırda kullananların avatarları, kişi seçiliyken yalnızca onun sayısı.

type Range = '30' | 'all'

/** Herkes satırında gösterilen en fazla avatar; fazlası "+n". */
const STACK = 4

/** İstatistikte gösterilmeyecek kişiler (şimdilik yok). */
const HIDDEN: string[] = []

/** Chip ve notta yalnızca ad, soyad yok: "Ayla Çınar" → "Ayla". */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

export function UsageScreen(props: { onBack: () => void }) {
  const [range, setRange] = useState<Range>('30')
  const [person, setPerson] = useState<string | null>(null)
  const [result, setResult] = useState<UsageResult | null>(null)
  const [loading, setLoading] = useState(true)
  // XoX skorları aynı döneme uyar; araç kullanımına karışmaz.
  const [xox, setXox] = useState<XoxScores | null>(null)
  const days = (r: Range) => (r === '30' ? 30 : null)

  const load = (r: Range) => {
    setLoading(true)
    emit<GetUsageHandler>('GET_USAGE', days(r))
    emit<GetXoxScoresHandler>('GET_XOX_SCORES', days(r))
  }
  useEffect(
    () =>
      on<XoxScoresHandler>('XOX_SCORES', (scores, sinceDays) => {
        if (sinceDays === days(range)) setXox(scores)
      }),
    [range]
  )
  useEffect(
    () =>
      on<UsageResultHandler>('USAGE_RESULT', (res) => {
        setResult(res)
        setLoading(false)
      }),
    []
  )
  useEffect(() => load(range), [range])

  const features = result?.state === 'ok' ? result.features : []
  const people = designersOf(features)
  // Seçili kişi listede yoksa (ekip dışı, yeni dönemde kullanmamış) Herkes'e dön.
  const selected = person !== null && people.some((p) => p.name === person) ? person : null

  const rows = features
    .map((f) => {
      if (selected === null) return { feature: f.feature, title: f.title, count: f.total, people: f.people.map((p) => p.name) }
      const mine = f.people.find((p) => p.name === selected)
      return { feature: f.feature, title: f.title, count: mine?.count ?? 0, people: [] as string[] }
    })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'tr'))
  const total = rows.reduce((s, r) => s + r.count, 0)

  let body
  if (result === null) body = <span class="t-body subtle">Okunuyor…</span>
  else if (result.state === 'error')
    body = (
      <div class="section">
        <Notice tone="error">{result.message}</Notice>
        <Button kind="secondary" onClick={() => load(range)}>
          Yeniden dene
        </Button>
      </div>
    )
  else if (rows.length === 0) {
    const when = range === '30' ? 'Son 30 günde' : 'Henüz'
    body = (
      <EmptyState
        key={`${range}-${selected ?? ''}`}
        person={selected}
        icon="chart"
        badge="clock"
        title={selected === null ? 'Kullanım yok' : firstName(selected)}
        text={selected === null ? `${when} kimse Alfred'de iş yapmadı.` : `${when} Alfred'de iş yapmadı.`}
      />
    )
  }
  else
    body = (
      <div class="section">
        <SectionTitle title="Araçlar" meta={`${total} kullanım`} />
        <div class={`card usage-list${loading ? ' is-pending' : ''}`}>
          {rows.map((r) => (
            <div key={r.feature} class="usage-row">
              {selected === null ? (
                <span class="t-body">{r.title}</span>
              ) : (
                <Fragment>
                  <span class="t-body">{usageSentence(r.feature, r.count).object}</span>
                  <span class="pill pill--muted">{usageSentence(r.feature, r.count).rest}</span>
                </Fragment>
              )}
              {selected === null && <span class="usage-row__end">
                {r.people.length > 0 && (
                  <span class="usage-stack">
                    {r.people.slice(0, STACK).map((name) => (
                      <Avatar key={name} name={name} />
                    ))}
                    {r.people.length > STACK && <span class="t-caption subtle">+{r.people.length - STACK}</span>}
                  </span>
                )}
                <span class="t-body-strong usage-row__count">{r.count}</span>
              </span>}
            </div>
          ))}
        </div>
      </div>
    )

  return (
    <div class="screen">
      <DetailHeader title="Kullanım" onBack={props.onBack} onRefresh={() => load(range)} refreshDisabled={loading} />
      <div class="content">
        <Segment
          options={[
            { value: '30', label: 'Son 30 gün' },
            { value: 'all', label: 'Tümü' }
          ]}
          value={range}
          onChange={setRange}
        />
        {result?.state === 'ok' && (
          <div class="chips">
            <button class={`chip t-body${selected === null ? ' chip--selected' : ''}`} onClick={() => setPerson(null)}>
              Herkes
            </button>
            {people.map((p) => (
              <button
                key={p.name}
                class={`chip chip--image t-body${selected === p.name ? ' chip--selected' : ''}`}
                onClick={() => setPerson(p.name)}
              >
                <Avatar name={p.name} size="md" />
                {firstName(p.name)}
              </button>
            ))}
          </div>
        )}
        {body}
        <XoxStats scores={xox} selected={selected} pending={loading} />
      </div>
    </div>
  )
}

/**
 * Filtredeki tasarımcılar: dönemde kullananlar (çok kullanan önce), ardından ekipte olup hiç kullanmayanlar
 * (src/team/avatars.ts, ada göre). Ekip adı Türkçe harf/büyük harf farkıyla eşlenir.
 */
function designersOf(features: readonly UsageFeature[]): { name: string; count: number }[] {
  const totals = new Map<string, number>()
  for (const f of features) for (const p of f.people) totals.set(p.name, (totals.get(p.name) ?? 0) + p.count)
  const used = Array.from(totals, ([name, count]) => ({ name, count })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'tr')
  )
  const seen = new Set(used.map((p) => personKey(p.name)))
  const idle = designers().filter((d) => !seen.has(personKey(d.name)))
    .map((d) => ({ name: d.name, count: 0 }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
  return [...used, ...idle].filter((p) => !HIDDEN.includes(personKey(p.name)))
}
