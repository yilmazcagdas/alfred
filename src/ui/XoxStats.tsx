import { mentorFirstName } from '../team/roster'
import { Fragment, h } from 'preact'
import { useState } from 'preact/hooks'

import { rankScores, type TeamPair, type XoxPlayer, type XoxScores } from '../lib/xox'
import { personKey } from '../team/team'
import { ScoreRow } from './XoxScreen'
import { Avatar, EmptyState, SectionTitle, Segment } from './components'

// Kullanım · XoX (admin). İki sekme: Tek kişilik / Ekip arası. Sekmenin altında
// önce sıralama, sonra oyun istatistikleri (sayılar + sonuç çubuğu; ekipte en çok kapışan ikililer).
// Dönem ve kişi filtresi Kullanım ekranından gelir; sıra filtreden önce hesaplanır.

type Tab = 'mentor' | 'team'

/** Ekip sekmesinde gösterilen en fazla ikili. */
const PAIRS = 3

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name
const percent = (part: number, whole: number) => (whole === 0 ? '–' : `%${Math.round((part / whole) * 100)}`)

export function XoxStats(props: { scores: XoxScores | null; selected: string | null; pending: boolean }) {
  const [tab, setTab] = useState<Tab>('mentor')
  if (props.scores?.state !== 'ok') return null
  const { selected } = props
  const mine = (name: string) => selected === null || personKey(name) === personKey(selected)
  const ranked = (list: XoxPlayer[]) => rankScores(list).filter((p) => mine(p.name))
  const players = ranked(props.scores.players)
  const team = ranked(props.scores.team)
  if (props.scores.players.length === 0 && props.scores.team.length === 0) return null

  const list = tab === 'mentor' ? players : team
  const sum = (k: 'win' | 'draw' | 'loss' | 'games') => list.reduce((s, p) => s + p[k], 0)
  const pairs = props.scores.pairs.filter((p) => mine(p.aName) || mine(p.bName))
  const who = selected === null ? 'Ekip' : firstName(selected)

  let tiles: { label: string; value: string }[]
  let bar: { label: string; value: number; tone: 'win' | 'draw' | 'loss' }[]
  if (tab === 'mentor') {
    tiles = [
      { label: 'Oyun', value: String(sum('games')) },
      selected === null
        ? { label: 'Oyuncu', value: String(list.length) }
        : { label: 'Kazanma', value: percent(sum('win'), sum('games')) },
      { label: `${mentorFirstName()} kazandı`, value: percent(sum('loss'), sum('games')) }
    ]
    bar = [
      { label: who, value: sum('win'), tone: 'win' },
      { label: 'Berabere', value: sum('draw'), tone: 'draw' },
      { label: mentorFirstName(), value: sum('loss'), tone: 'loss' }
    ]
  } else if (selected === null) {
    // Canlı maçı iki oyuncu da yazar; maç sayısı ikililerden (çift sayılmaz).
    const games = pairs.reduce((s, p) => s + p.games, 0)
    const draws = pairs.reduce((s, p) => s + p.draws, 0)
    tiles = [
      { label: 'Maç', value: String(games) },
      { label: 'Oyuncu', value: String(list.length) },
      { label: 'Berabere', value: percent(draws, games) }
    ]
    bar = [
      { label: 'Kazananı olan', value: games - draws, tone: 'win' },
      { label: 'Berabere', value: draws, tone: 'draw' }
    ]
  } else {
    tiles = [
      { label: 'Maç', value: String(sum('games')) },
      { label: 'Kazanma', value: percent(sum('win'), sum('games')) },
      { label: 'Rakip', value: String(pairs.length) }
    ]
    bar = [
      { label: who, value: sum('win'), tone: 'win' },
      { label: 'Berabere', value: sum('draw'), tone: 'draw' },
      { label: 'Rakip', value: sum('loss'), tone: 'loss' }
    ]
  }
  const barTotal = bar.reduce((s, b) => s + b.value, 0)

  return (
    <div class="section">
      <SectionTitle title="XoX" />
      <Segment
        options={[
          { value: 'mentor', label: 'Tek kişilik' },
          { value: 'team', label: 'Ekip arası' }
        ]}
        value={tab}
        onChange={setTab}
      />
      {list.length === 0 ? (
        <EmptyState
          key={`${tab}-${selected ?? ''}`}
          compact
          icon="hash"
          title="Oyun yok"
          text={selected === null ? 'Bu dönemde kimse oynamadı.' : `${firstName(selected)} bu dönemde oynamadı.`}
        />
      ) : (
        <Fragment>
          <div class={`card usage-list${props.pending ? ' is-pending' : ''}`}>
            {list.map((p) => (
              <ScoreRow key={p.key} player={p} rank={p.rank} />
            ))}
          </div>
          <div class={`card xox-stats${props.pending ? ' is-pending' : ''}`}>
            <div class="xox-stats__tiles">
              {tiles.map((t) => (
                <div key={t.label} class="xox-stats__tile">
                  <span class="t-title">{t.value}</span>
                  <span class="t-caption subtle">{t.label}</span>
                </div>
              ))}
            </div>
            {barTotal > 0 && (
              <div class="xox-stats__result">
                <div class="xox-bar" aria-hidden="true">
                  {bar
                    .filter((b) => b.value > 0)
                    .map((b) => (
                      <span key={b.label} class={`xox-bar__part xox-bar__part--${b.tone}`} style={{ flexGrow: b.value }} />
                    ))}
                </div>
                <div class="xox-legend">
                  {bar.map((b) => (
                    <span key={b.label} class="xox-legend__item t-caption subtle">
                      <span class={`xox-legend__dot xox-bar__part--${b.tone}`} />
                      {b.label} <span class="t-body-strong xox-legend__value">{b.value}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {tab === 'team' && pairs.length > 0 && (
              <div class="xox-pairs">
                <span class="t-caption subtle">En çok kapışanlar</span>
                {pairs.slice(0, PAIRS).map((p) => (
                  <PairRow key={`${p.a}|${p.b}`} pair={p} />
                ))}
              </div>
            )}
          </div>
        </Fragment>
      )}
    </div>
  )
}

function PairRow(props: { pair: TeamPair }) {
  const p = props.pair
  return (
    <div class="xox-pair">
      <span class="xox-pair__who">
        <span class="usage-stack">
          <Avatar name={p.aName} />
          <Avatar name={p.bName} />
        </span>
        <span class="t-body">
          {firstName(p.aName)} – {firstName(p.bName)}
        </span>
      </span>
      <span class="t-caption subtle">
        {p.games} maç{p.draws > 0 ? ` · ${p.draws} berabere` : ''}
      </span>
    </div>
  )
}
